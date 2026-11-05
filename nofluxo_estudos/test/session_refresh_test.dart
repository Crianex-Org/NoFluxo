import 'dart:async';
import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';

String jwt(int expires) =>
    'e30.${base64Url.encode(utf8.encode(jsonEncode({'sub': 'account-a', 'role': 'authenticated', 'exp': expires}))).replaceAll('=', '')}.signature';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final state in ['expired', 'expiring', 'fresh', 'offline', 'revoked']) {
    test(
      'real Supabase gateway: $state session on foreground requests',
      () async {
        final now = DateTime.now().millisecondsSinceEpoch ~/ 1000;
        final old = jwt(
          now +
              (state == 'fresh'
                  ? 3600
                  : state == 'expiring'
                  ? 30
                  : -60),
        );
        final renewed = jwt(now + 7200);
        var refreshes = 0, sends = 0;
        final gate = Completer<void>();
        Map<String, dynamic> session(String token) => {
          'access_token': token,
          'refresh_token': 'synthetic-refresh',
          'token_type': 'bearer',
          'expires_in': 3600,
          'user': {
            'id': 'account-a',
            'aud': 'authenticated',
            'email': 'fixture@example.test',
            'created_at': '2026-11-01T00:00:00Z',
            'app_metadata': {'provider': 'email'},
            'user_metadata': {},
          },
        };
        final client = SupabaseClient(
          'https://fixture.supabase.co',
          'public-key',
          authOptions: const AuthClientOptions(autoRefreshToken: false),
          httpClient: MockClient((r) async {
            if (r.url.queryParameters['grant_type'] != 'refresh_token') {
              return http.Response(jsonEncode(session(old)), 200);
            }
            refreshes++;
            await gate.future;
            if (state == 'offline') {
              throw http.ClientException('offline fixture');
            }
            if (state == 'revoked') {
              return http.Response(
                '{"code":"refresh_token_not_found","msg":"Invalid refresh token"}',
                400,
              );
            }
            return http.Response(jsonEncode(session(renewed)), 200);
          }),
        );
        await client.auth.signInWithPassword(
          email: 'fixture@example.test',
          password: 'synthetic',
        );
        final auth = SupabaseAuthGateway(client);
        final api = StudyApi(
          Uri.parse('https://fixture.example'),
          auth,
          client: MockClient((r) async {
            sends++;
            expect(
              r.headers['Authorization'],
              'Bearer ${state == 'fresh' ? old : renewed}',
            );
            return http.Response('{}', 200);
          }),
        );
        final one = api.request('account-a', 'subjects');
        final two = api.request('account-a', 'activity');
        if (state == 'offline' || state == 'revoked') {
          final checks = [
            expectLater(
              one,
              throwsA(
                state == 'offline'
                    ? isA<ApiFailure>().having(
                        (e) => e.transient,
                        'transient',
                        true,
                      )
                    : isA<AccountChanged>(),
              ),
            ),
            expectLater(
              two,
              throwsA(
                state == 'offline' ? isA<ApiFailure>() : isA<AccountChanged>(),
              ),
            ),
          ];
          gate.complete();
          await Future.wait(checks);
          expect(sends, 0);
          expect(auth.account, state == 'offline' ? 'account-a' : null);
        } else {
          if (state != 'fresh') {
            await Future<void>.delayed(Duration.zero);
            expect(sends, 0, reason: 'No API call may overtake refresh');
          }
          gate.complete();
          await Future.wait([one, two]);
          expect(sends, 2);
        }
        // Offline transport retries belong to the SDK's bounded retry policy;
        // online concurrent callers still rotate exactly once.
        expect(
          refreshes,
          state == 'offline'
              ? greaterThanOrEqualTo(1)
              : state == 'fresh'
              ? 0
              : 1,
        );
        auth.dispose();
        api.close();
        await client.dispose();
      },
    );
  }
}
