import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/ui/register.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

class RegistrationAuth extends AuthGateway {
  int calls = 0;
  Object? failure;
  RegistrationResult result = RegistrationResult.confirmationRequired;
  @override
  String? get account => null;
  @override
  String? get token => null;
  @override
  String? get email => null;
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
  @override
  Future<RegistrationResult> register(String email, String password) async {
    calls++;
    if (failure != null) throw failure!;
    return result;
  }
}

void main() {
  setUp(() => FlutterSecureStorage.setMockInitialValues({}));
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final brightness in Brightness.values) {
    testWidgets(
      'registration validates consent and password match in $brightness at 200% text',
      (tester) async {
        tester.view.physicalSize = const Size(390, 1100);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final auth = RegistrationAuth();
        final router = GoRouter(
          initialLocation: '/login/register',
          routes: [
            GoRoute(
              path: '/login',
              builder: (_, _) =>
                  const Scaffold(body: Text('Login destination')),
              routes: [
                GoRoute(
                  path: 'register',
                  builder: (_, _) => RegisterScreen(auth: auth),
                ),
              ],
            ),
          ],
        );
        await tester.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(brightness),
            routerConfig: router,
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: const TextScaler.linear(2)),
              child: child!,
            ),
          ),
        );
        await tester.pumpAndSettle();
        Future<void> tap(String key) async {
          final f = find.byKey(Key(key));
          await Scrollable.ensureVisible(tester.element(f), alignment: .5);
          await tester.pumpAndSettle();
          await tester.scrollUntilVisible(
            f,
            180,
            scrollable: find.byType(Scrollable).first,
          );
          await tester.pumpAndSettle();
          await tester.tap(f);
          await tester.pumpAndSettle();
        }

        await tester.enterText(
          find.byKey(const Key('register-email')),
          'new@example.test',
        );
        await tester.enterText(
          find.byKey(const Key('register-password')),
          'StrongTest8!',
        );
        await tester.enterText(
          find.byKey(const Key('register-confirmation')),
          'Mismatch8!',
        );
        await tap('register-submit');
        expect(auth.calls, 0);
        expect(find.text('As senhas precisam ser iguais.'), findsOneWidget);
        await tester.enterText(
          find.byKey(const Key('register-confirmation')),
          'StrongTest8!',
        );
        await tap('register-submit');
        expect(auth.calls, 0);
        expect(
          find.text('Leia e aceite os termos e as políticas para continuar.'),
          findsOneWidget,
        );
        await tap('register-terms');
        auth.failure = const AuthException('taken', code: 'email_exists');
        await tap('register-submit');
        expect(auth.calls, 1);
        expect(
          find.text(
            'Este email já tem uma conta. Volte para entrar ou recupere sua senha.',
          ),
          findsOneWidget,
        );
        auth.failure = null;
        await tap('register-submit');
        expect(auth.calls, 2);
        expect(find.text('Confira seu email'), findsOneWidget);
        expect(tester.takeException(), isNull);
        await tester.tap(find.text('Voltar para entrar'));
        await tester.pumpAndSettle();
        expect(find.text('Login destination'), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        auth.dispose();
      },
    );
  }
  test(
    'signup waits for shared profile before exposing auth notification',
    () async {
      var profileInserted = false;
      final user = {
        'id': 'f1123c8b-dd88-4b7c-9672-aa0ac1291a11',
        'aud': 'authenticated',
        'email': 'new@example.test',
        'created_at': '2026-10-30T00:00:00Z',
        'app_metadata': {},
        'user_metadata': {},
      };
      final client = SupabaseClient(
        'https://test.supabase.co',
        'public-key',
        authOptions: const AuthClientOptions(
          autoRefreshToken: false,
          authFlowType: AuthFlowType.implicit,
        ),
        httpClient: MockClient((r) async {
          if (r.url.path == '/auth/v1/signup') {
            return http.Response(
              jsonEncode({
                'access_token':
                    'eyJhbGciOiJIUzI1NiJ9.${base64Url.encode(utf8.encode(jsonEncode({'sub': user['id'], 'role': 'authenticated', 'exp': 4102444800}))).replaceAll('=', '')}.signature',
                'token_type': 'bearer',
                'expires_in': 3600,
                'refresh_token': 'test-refresh',
                'user': user,
              }),
              200,
            );
          }
          if (r.url.path == '/rest/v1/users') {
            final body = jsonDecode(r.body);
            expect(body['auth_id'], user['id']);
            expect(body['nome_completo'], 'new');
            profileInserted = true;
            return http.Response('', 201, request: r);
          }
          return http.Response('{}', 200, request: r);
        }),
      );
      final gateway = SupabaseAuthGateway(client);
      gateway.addListener(() {
        if (gateway.account != null) expect(profileInserted, true);
      });
      expect(
        await gateway.register(' new@example.test ', 'StrongTest8!'),
        RegistrationResult.signedIn,
      );
      expect(profileInserted, true);
      gateway.dispose();
      await client.dispose();
    },
  );
}
