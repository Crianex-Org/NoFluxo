import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:supabase_flutter/supabase_flutter.dart'
    show AuthChangeEvent, FlutterAuthClientOptions, Supabase;

void main() {
  final binding = TestWidgetsFlutterBinding.ensureInitialized();
  final messenger = binding.defaultBinaryMessenger;
  const channel = MethodChannel('br.unb.nofluxo/oauth');
  late int tokenRequests;
  late AuthNotifier auth;

  setUp(() async {
    debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
    SharedPreferences.setMockInitialValues({});
    tokenRequests = 0;
    auth = AuthNotifier();
    await Supabase.initialize(
      url: 'https://example.test',
      publishableKey: 'test-key',
      authOptions: const FlutterAuthClientOptions(
        autoRefreshToken: false,
        detectSessionInUri: false,
      ),
      httpClient: MockClient((request) async {
        tokenRequests++;
        expect(request.url.path, '/auth/v1/token');
        expect(request.url.queryParameters['grant_type'], 'pkce');
        final payload = jsonDecode(request.body) as Map<String, dynamic>;
        expect(payload['auth_code'], 'one-time-code');
        expect(payload['code_verifier'], isNotEmpty);
        final expiry = DateTime.now().add(const Duration(hours: 1));
        final claims = base64Url.encode(
          utf8.encode(
            jsonEncode({'exp': expiry.millisecondsSinceEpoch ~/ 1000}),
          ),
        );
        return http.Response(
          jsonEncode({
            'access_token': 'e30.$claims.sample',
            'refresh_token': 'test-refresh-token',
            'token_type': 'bearer',
            'user': {
              'id': 'test-user',
              'app_metadata': {},
              'user_metadata': {},
            },
          }),
          200,
          headers: {'content-type': 'application/json'},
        );
      }),
    );
  });

  tearDown(() async {
    messenger.setMockMethodCallHandler(channel, null);
    await Supabase.instance.dispose();
    debugDefaultTargetPlatformOverride = null;
  });

  test(
    'iOS exchanges the callback once and creates the Supabase session',
    () async {
      final callback = Completer<String>();
      final opened = Completer<void>();
      messenger.setMockMethodCallHandler(channel, (call) {
        expect(call.method, 'authenticate');
        final url = Uri.parse(call.arguments as String);
        expect(url.host, 'example.test');
        expect(url.path, '/auth/v1/authorize');
        expect(url.queryParameters['provider'], 'google');
        expect(url.queryParameters['redirect_to'], kOAuthRedirectUri);
        expect(url.queryParameters['code_challenge'], isNotEmpty);
        opened.complete();
        return callback.future;
      });
      final supabaseAuth = Supabase.instance.client.auth;
      final signedIn = supabaseAuth.onAuthStateChange.firstWhere(
        (change) => change.event == AuthChangeEvent.signedIn,
      );

      final login = auth.loginComGoogle();
      await opened.future;
      expect(await auth.loginComGoogle(), isNull);
      callback.complete('$kOAuthRedirectUri?code=one-time-code');

      expect(await login, isNull);
      expect((await signedIn).session?.user.id, 'test-user');
      expect(tokenRequests, 1);
    },
  );

  test(
    'iOS cancellation can be retried and rejects the wrong callback',
    () async {
      messenger.setMockMethodCallHandler(channel, (_) async => null);
      expect(await auth.loginComGoogle(), isNull);

      messenger.setMockMethodCallHandler(
        channel,
        (_) async => 'nofluxo://wrong-callback?code=one-time-code',
      );
      expect(await auth.loginComGoogle(), contains('inválido'));
      expect(tokenRequests, 0);
      expect(Supabase.instance.client.auth.currentSession, isNull);
    },
  );
}
