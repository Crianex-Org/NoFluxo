import 'dart:async';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/social_identity.dart';
import 'package:nofluxo_estudos/ui/social_sign_in.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

const id = 'f1123c8b-dd88-4b7c-9672-aa0ac1291a11';
const identity = AppleIdentity(
  idToken: 'native-id-token',
  nonce: 'raw-nonce',
  authorizationCode: 'native-code',
  subject: 'apple-sub',
);

class SocialFake extends AuthGateway {
  int google = 0, apple = 0;
  @override
  String? get account => null;
  @override
  String? get email => null;
  @override
  String? get token => null;
  @override
  Future<void> login(String e, String p) async {}
  @override
  Future<void> logout() async {}
  @override
  Future<void> signInWithGoogle() async {
    google++;
  }

  @override
  Future<void> signInWithApple() async {
    apple++;
  }
}

SupabaseClient clientFor(
  String provider,
  Future<http.Response> Function(http.Request) profile,
) {
  final user = {
    'id': id,
    'aud': 'authenticated',
    'email': 'member@example.test',
    'created_at': '2026-10-30T00:00:00Z',
    'app_metadata': {'provider': provider},
    'user_metadata': {'full_name': 'Existing Name'},
    'identities': [
      {
        'id': 'apple-sub',
        'user_id': id,
        'provider': provider,
        'identity_data': {'sub': 'apple-sub'},
        'created_at': '2026-10-30T00:00:00Z',
      },
    ],
  };
  final jwt =
      'eyJhbGciOiJIUzI1NiJ9.${base64Url.encode(utf8.encode(jsonEncode({'sub': id, 'role': 'authenticated', 'exp': 4102444800}))).replaceAll('=', '')}.signature';
  return SupabaseClient(
    'https://test.supabase.co',
    'public-key',
    authOptions: const AuthClientOptions(
      autoRefreshToken: false,
      authFlowType: AuthFlowType.implicit,
    ),
    httpClient: MockClient((r) async {
      if (r.url.path == '/auth/v1/token') {
        return http.Response(
          jsonEncode({
            'access_token': jwt,
            'token_type': 'bearer',
            'expires_in': 3600,
            'refresh_token': 'test-refresh',
            'user': user,
          }),
          200,
          request: r,
        );
      }
      if (r.url.path == '/rest/v1/users') return profile(r);
      return http.Response('{}', 200, request: r);
    }),
  );
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  test(
    'PKCE verifier storage is separate from the persisted session and clears after exchange',
    () async {
      const pkce = SecurePkceStorage(), session = SecureAuthStorage();
      await session.persistSession('synthetic-session');
      await pkce.setItem(
        key: 'project-code-verifier',
        value: 'synthetic-verifier',
      );
      expect(
        await pkce.getItem(key: 'project-code-verifier'),
        'synthetic-verifier',
      );
      await pkce.removeItem(key: 'project-code-verifier');
      expect(await pkce.getItem(key: 'project-code-verifier'), isNull);
      expect(await session.accessToken(), 'synthetic-session');
    },
  );
  test(
    'Google launch cannot be duplicated and a closed browser does not leave busy state',
    () async {
      final launch = Completer<bool>();
      var calls = 0;
      final client = clientFor(
        'google',
        (r) async => http.Response('[]', 200, request: r),
      );
      final gateway = SupabaseAuthGateway(
        client,
        launchGoogle: () {
          calls++;
          return launch.future;
        },
      );
      final first = gateway.signInWithGoogle();
      await gateway.signInWithGoogle();
      expect(calls, 1);
      expect(gateway.socialBusy, true);
      launch.complete(false);
      await first;
      expect(gateway.socialBusy, false);
      expect(gateway.socialError, contains('Google'));
      expect(gateway.account, isNull);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'Google creates only the missing profile before exposing the study account',
    () async {
      final insert = Completer<void>();
      var created = false;
      final client = clientFor('google', (r) async {
        if (r.method == 'GET') return http.Response('[]', 200, request: r);
        expect(jsonDecode(r.body)['auth_id'], id);
        await insert.future;
        created = true;
        return http.Response('', 201, request: r);
      });
      final gateway = SupabaseAuthGateway(client);
      gateway.addListener(() {
        if (gateway.account != null) expect(created, true);
      });
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.google,
        idToken: 'mock',
      );
      expect(gateway.account, isNull);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      expect(gateway.socialBusy, true);
      insert.complete();
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(gateway.account, id);
      expect(await SecureAuthStorage.socialReady(id), true);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'existing Google profile is read without overwriting its name or data',
    () async {
      var writes = 0;
      final client = clientFor('google', (r) async {
        if (r.method != 'GET') writes++;
        return http.Response(jsonEncode({'auth_id': id}), 200, request: r);
      });
      final gateway = SupabaseAuthGateway(client);
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.google,
        idToken: 'mock',
      );
      await Future<void>.delayed(const Duration(milliseconds: 30));
      expect(gateway.account, id);
      expect(writes, 0);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'verified restored social session stays usable offline without a profile request',
    () async {
      var reads = 0;
      final client = clientFor('google', (r) async {
        reads++;
        throw http.ClientException('offline');
      });
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.google,
        idToken: 'mock',
      );
      final gateway = SupabaseAuthGateway(client, restoredProfileReady: true);
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(gateway.account, id);
      expect(reads, 0);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'Apple cancellation is quiet and does not create an Auth session',
    () async {
      final client = clientFor(
        'apple',
        (r) async => http.Response('[]', 200, request: r),
      );
      final gateway = SupabaseAuthGateway(
        client,
        requestApple: () async => null,
      );
      await gateway.signInWithApple();
      expect(gateway.account, isNull);
      expect(gateway.socialBusy, false);
      expect(gateway.socialError, isNull);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'Apple custody must finish before the profile and session become usable',
    () async {
      final custody = Completer<void>();
      var profileReads = 0;
      final client = clientFor('apple', (r) async {
        profileReads++;
        return http.Response(jsonEncode({'auth_id': id}), 200, request: r);
      });
      final gateway = SupabaseAuthGateway(
        client,
        requestApple: () async => identity,
        completeApple: (credential, token) async {
          expect(credential.authorizationCode, 'native-code');
          await custody.future;
        },
      );
      final login = gateway.signInWithApple();
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(gateway.account, isNull);
      expect(profileReads, 0);
      custody.complete();
      await login;
      expect(gateway.account, id);
      expect(profileReads, 1);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'Apple server failure never exposes the authenticated account',
    () async {
      final client = clientFor(
        'apple',
        (r) async => http.Response('{}', 200, request: r),
      );
      final gateway = SupabaseAuthGateway(
        client,
        requestApple: () async => identity,
        completeApple: (credential, token) async =>
            throw StateError('backend unavailable'),
      );
      await gateway.signInWithApple();
      expect(gateway.account, isNull);
      expect(gateway.token, isNull);
      expect(gateway.socialError, contains('Apple'));
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'revoked Apple login signs out even when Google created the shared account',
    () async {
      final client = clientFor(
        'google',
        (r) async => http.Response('{}', 200, request: r),
      );
      final gateway = SupabaseAuthGateway(
        client,
        requestApple: () async => identity,
        completeApple: (credential, token) async {},
      );
      await gateway.signInWithApple();
      expect(gateway.account, id);
      await gateway.appleCredentialRevoked();
      expect(gateway.account, isNull);
      gateway.dispose();
      await client.dispose();
    },
  );

  test(
    'email login stays valid after Apple revocation on an Apple-created account',
    () async {
      final client = clientFor(
        'apple',
        (r) async => http.Response('{}', 200, request: r),
      );
      final gateway = SupabaseAuthGateway(client);
      await gateway.login('member@example.test', 'synthetic-password');
      expect(gateway.account, id);
      expect(await SecureAuthStorage.authMethod(id), 'email');
      await gateway.appleCredentialRevoked();
      expect(gateway.account, id);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'restored Apple method gates and revokes a Google-created account',
    () async {
      final client = clientFor(
        'google',
        (r) async => http.Response('{}', 200, request: r),
      );
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.apple,
        idToken: 'synthetic',
      );
      final custody = Completer<void>();
      final gateway = SupabaseAuthGateway(
        client,
        restoredMethod: 'apple',
        verifyApple: (token) => custody.future,
      );
      expect(gateway.account, isNull);
      custody.complete();
      await Future<void>.delayed(const Duration(milliseconds: 40));
      expect(gateway.account, id);
      expect(await SecureAuthStorage.authMethod(id), 'apple');
      await gateway.appleCredentialRevoked();
      expect(gateway.account, isNull);
      gateway.dispose();
      await client.dispose();
    },
  );
  test(
    'cold Google callback cannot reuse an old profile-ready flag from email',
    () async {
      final write = Completer<void>();
      final client = clientFor('email', (r) async {
        if (r.method == 'GET') return http.Response('[]', 200, request: r);
        await write.future;
        return http.Response('', 201, request: r);
      });
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.google,
        idToken: 'synthetic',
      );
      final gateway = SupabaseAuthGateway(
        client,
        pendingGoogle: true,
        restoredMethod: 'email',
        restoredProfileReady: true,
      );
      expect(gateway.account, isNull);
      write.complete();
      await Future<void>.delayed(const Duration(milliseconds: 40));
      expect(gateway.account, id);
      expect(await SecureAuthStorage.authMethod(id), 'google');
      expect(await SecureAuthStorage.pendingGoogle(), false);
      gateway.dispose();
      await client.dispose();
    },
  );

  test(
    'interrupted native Apple login cannot reuse a ready Google session',
    () async {
      final client = clientFor(
        'google',
        (r) async => http.Response('{}', 200, request: r),
      );
      await client.auth.signInWithIdToken(
        provider: OAuthProvider.apple,
        idToken: 'synthetic',
      );
      final custody = Completer<void>();
      final gateway = SupabaseAuthGateway(
        client,
        pendingProvider: 'apple',
        restoredMethod: 'google',
        restoredProfileReady: true,
        verifyApple: (token) => custody.future,
      );
      expect(gateway.account, isNull);
      custody.complete();
      await Future<void>.delayed(const Duration(milliseconds: 40));
      expect(gateway.account, id);
      expect(await SecureAuthStorage.authMethod(id), 'apple');
      expect(await SecureAuthStorage.pendingProvider(), isNull);
      gateway.dispose();
      await client.dispose();
    },
  );

  test(
    'Apple reauthentication custody failure fences the replacement session',
    () async {
      final client = clientFor(
        'apple',
        (r) async => http.Response('{}', 200, request: r),
      );
      var completions = 0;
      final gateway = SupabaseAuthGateway(
        client,
        requestApple: () async => identity,
        completeApple: (credential, token) async {
          if (++completions > 1) throw StateError('custody unavailable');
        },
      );
      await gateway.signInWithApple();
      expect(gateway.account, id);
      await expectLater(
        gateway.reauthenticateApple(id),
        throwsA(isA<StateError>()),
      );
      expect(gateway.account, isNull);
      expect(gateway.token, isNull);
      gateway.dispose();
      await client.dispose();
    },
  );

  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    for (final brightness in Brightness.values) {
      testWidgets(
        'social entry and consent in $platform $brightness at 200% text',
        (tester) async {
          tester.view.physicalSize = const Size(390, 1000);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.resetPhysicalSize);
          addTearDown(tester.view.resetDevicePixelRatio);
          final gateway = SocialFake();
          await tester.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness).copyWith(platform: platform),
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(
                  context,
                ).copyWith(textScaler: const TextScaler.linear(2)),
                child: child!,
              ),
              home: Scaffold(
                body: ListView(
                  padding: const EdgeInsets.all(24),
                  children: [SocialSignIn(auth: gateway)],
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(find.byKey(const Key('google-sign-in')), findsOneWidget);
          expect(
            find.byKey(const Key('apple-sign-in')),
            platform == TargetPlatform.iOS ? findsOneWidget : findsNothing,
          );
          await tester.tap(find.byKey(const Key('google-sign-in')));
          await tester.pumpAndSettle();
          expect(gateway.google, 0);
          expect(find.text('Continuar no Project Agave'), findsOneWidget);
          final checkbox = find.descendant(
            of: find.byKey(const Key('social-consent')),
            matching: find.byType(Checkbox),
          );
          await Scrollable.ensureVisible(
            tester.element(checkbox),
            alignment: .5,
          );
          await tester.pumpAndSettle();
          await tester.tap(checkbox);
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const Key('social-continue')));
          await tester.pumpAndSettle();
          expect(gateway.google, 1);
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
          gateway.dispose();
        },
      );
    }
  }
}
