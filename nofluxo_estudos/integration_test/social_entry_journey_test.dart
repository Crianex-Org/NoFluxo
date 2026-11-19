import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/common.dart';

/// Native navigation/layout fixture only. No real provider, account or production request.
class FixtureSocialAuth extends AuthGateway {
  String? value;
  bool cancel = true;
  int googleCalls = 0, appleCalls = 0;
  @override
  String? get account => value;
  @override
  String? get email => value == null ? null : 'native-fixture@example.test';
  @override
  String? get token => value == null ? null : 'synthetic-token';
  @override
  Future<void> login(String e, String p) async {
    value = 'native-social-fixture';
    notifyListeners();
  }

  @override
  Future<void> signInWithGoogle() async {
    googleCalls++;
    if (!cancel) {
      value = 'native-social-fixture';
      notifyListeners();
    }
  }

  @override
  Future<void> signInWithApple() async {
    appleCalls++;
    if (!cancel) {
      value = 'native-social-fixture';
      notifyListeners();
    }
  }

  @override
  Future<void> logout() async {
    value = null;
    notifyListeners();
  }
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('social account entry native layout and navigation', (
    tester,
  ) async {
    final auth = FixtureSocialAuth(),
        store = await StudyStore.open(path: ':memory:');
    final client = MockClient(
      (r) async => http.Response(
        jsonEncode(
          r.url.path.endsWith('/subjects')
              ? {
                  'subjects': [
                    {
                      'id': 'calculo',
                      'title': 'Cálculo 1',
                      'kind': 'university',
                    },
                  ],
                }
              : {},
        ),
        200,
        headers: {'content-type': 'application/json'},
      ),
    );
    final c = StudyController(
      auth,
      StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
      store,
      platform: Platform.isIOS ? 'ios' : 'android',
    );
    await tester.pumpWidget(StudyApp(controller: c));
    Future<void> settle() async {
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(tester.takeException(), isNull);
    }

    Future<void> show(String key) async {
      final finder = find.byKey(Key(key));
      await tester.scrollUntilVisible(
        finder,
        160,
        scrollable: find.byType(Scrollable).first,
      );
      await settle();
    }

    Future<void> tap(String key) async {
      await show(key);
      await tester.tap(find.byKey(Key(key)));
      await settle();
    }

    Future<void> shot(String name) async {
      await settle();
      await binding.takeScreenshot(
        '${Platform.isIOS ? 'ios' : 'android'}-$name',
      );
    }

    Future<void> consent({required bool accept}) async {
      expect(find.text('Continuar no Project Agave'), findsOneWidget);
      if (!accept) {
        await tester.tap(find.text('Cancelar'));
        await settle();
        return;
      }
      final box = find.descendant(
        of: find.byKey(const Key('social-consent')),
        matching: find.byType(Checkbox),
      );
      await Scrollable.ensureVisible(tester.element(box), alignment: .5);
      await settle();
      await tester.tap(box);
      await settle();
      await tester.tap(find.byKey(const Key('social-continue')));
      await settle();
    }

    if (Platform.isAndroid) {
      await binding.convertFlutterSurfaceToImage();
      await tester.pump();
    }
    await settle();
    expect(find.byType(ProjectAgaveWordmark), findsOneWidget);
    expect(find.text('NOFLX'), findsNothing);
    await shot('login-light');
    await tap('google-sign-in');
    await shot('consent');
    await consent(accept: false);
    expect(auth.googleCalls, 0);
    await tap('login-register');
    await shot('register-light');
    final registrationContext = tester.element(
      find.text('Seu próximo passo começa aqui.'),
    );
    GoRouter.of(registrationContext).pop();
    await settle();
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
    await settle();
    await shot('login-dark');
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    await show('google-sign-in');
    await shot('login-large-text');
    if (Platform.isIOS) {
      await tap('apple-sign-in');
      await consent(accept: true);
      expect(auth.appleCalls, 1);
      expect(auth.account, isNull);
    }
    tester.platformDispatcher.textScaleFactorTestValue = 1;
    await tap('google-sign-in');
    await consent(accept: true);
    expect(auth.googleCalls, 1);
    expect(auth.account, isNull);
    auth.cancel = false;
    await tap('google-sign-in');
    await consent(accept: true);
    expect(auth.account, isNotNull);
    // Native SQLite and route loading complete independently of frame pumps.
    // Assert the loaded banner: lazy course rows may be below a smaller viewport.
    // Wait for the observable screen instead of assuming a fixed 1.2s budget.
    final readyDeadline = DateTime.now().add(const Duration(seconds: 30));
    while (find.text('Percurso: Cálculo 1').evaluate().isEmpty &&
        DateTime.now().isBefore(readyDeadline)) {
      await tester.runAsync(
        () => Future<void>.delayed(const Duration(milliseconds: 100)),
      );
      await tester.pump(const Duration(milliseconds: 100));
      expect(tester.takeException(), isNull);
    }
    await shot('study-after-sign-in');
    expect(find.text('Percurso: Cálculo 1'), findsOneWidget);
    final context = tester.element(find.text('Percurso: Cálculo 1'));
    expect(await Navigator.of(context).maybePop(), false);
    await settle();
    expect(find.byKey(const Key('login-email')), findsNothing);
    GoRouter.of(context).go('/account');
    await settle();
    expect(find.byKey(const Key('account-wordmark')), findsOneWidget);
    expect(find.byType(ProjectAgaveWordmark), findsOneWidget);
    await shot('account-dark');
    tester.platformDispatcher.platformBrightnessTestValue = Brightness.light;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    await settle();
    await shot('account-light-large');
    tester.platformDispatcher.textScaleFactorTestValue = 1;
    await auth.logout();
    await settle();
    expect(find.byKey(const Key('login-email')), findsOneWidget);
    await shot('logout');
    tester.platformDispatcher.clearPlatformBrightnessTestValue();
    tester.platformDispatcher.clearTextScaleFactorTestValue();
    await tester.pumpWidget(const SizedBox());
    c.dispose();
    auth.dispose();
    await store.close();
  });
}
