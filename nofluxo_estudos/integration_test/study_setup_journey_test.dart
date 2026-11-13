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
import 'package:nofluxo_estudos/data/study_setup.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/study_setup.dart';

// Native navigation/layout acceptance with synthetic accounts. No provider,
// production account, network write or private credential is used here.
class NativeSetupAuth extends AuthGateway {
  String? id;
  final choices = <String, StudySetup>{};
  @override
  String? get account => id;
  @override
  String? get email => id == null ? null : 'onboarding-fixture@example.test';
  @override
  String? get token => id == null ? null : 'fixture';
  @override
  bool get supportsStudySetup => true;
  @override
  StudySetup? get studySetup => choices[id];
  @override
  Future<void> saveStudySetup(StudySetup value) async {
    choices[id!] = value;
    notifyListeners();
  }

  @override
  Future<void> login(String email, String password) async {
    id = email;
    notifyListeners();
  }

  @override
  Future<void> logout() async {
    id = null;
    notifyListeners();
  }
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'first login, CGU, faculty, edit and dark large-text native journey',
    (t) async {
      final auth = NativeSetupAuth();
      final store = await StudyStore.open(path: ':memory:');
      var productionCatalog = false;
      final client = MockClient(
        (r) async => http.Response(
          jsonEncode(
            r.url.path.endsWith('/subjects')
                ? {
                    'subjects': [
                      if (!productionCatalog)
                        {
                          'id': 'cgu',
                          'title': 'CGU · Infraestrutura de TI — Prévia',
                          'kind': 'concurso',
                        },
                      {
                        'id': 'calculo',
                        'title': 'Cálculo 1',
                        'kind': 'university',
                      },
                      if (!productionCatalog)
                        {
                          'id': 'algebra',
                          'title': 'Álgebra linear',
                          'kind': 'university_course',
                        },
                    ],
                  }
                : {},
          ),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      );
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
        store,
        platform: Platform.isIOS ? 'ios' : 'android',
      );
      await t.pumpWidget(StudyApp(controller: c));
      Future<void> settle() async {
        for (var i = 0; i < 8; i++) {
          await t.pump(const Duration(milliseconds: 100));
        }
        expect(t.takeException(), isNull);
      }

      Future<void> tap(String key) async {
        final finder = find.byKey(Key(key));
        await t.ensureVisible(finder);
        await t.tap(finder);
        await settle();
      }

      var surfaceConverted = false;
      Future<void> shot(String name) async {
        await settle();
        if (Platform.isAndroid && !surfaceConverted) {
          await binding.convertFlutterSurfaceToImage();
          surfaceConverted = true;
          await t.pump();
        }
        await binding.takeScreenshot(name);
        await t.pump(const Duration(seconds: 1));
      }

      await settle();
      await auth.login('first-account', 'synthetic');
      await settle();
      await shot('setup-01-goal');
      await tap('goal-concursos');
      await shot('setup-02-concursos');
      await tap('setup-continue');
      await tap('subject-cgu');
      await shot('setup-03-cgu');
      await tap('setup-continue');
      expect(auth.studySetup!.subjectIds, {'cgu'});
      expect(find.byType(StudySetupScreen), findsNothing);
      await shot('setup-04-home');
      var router = GoRouter.of(t.element(find.byType(Scaffold).first));
      unawaitedPush(router, '/study-preferences');
      await settle();
      await tap('goal-university');
      await tap('setup-continue');
      await tap('subject-calculo');
      await tap('subject-algebra');
      await shot('setup-05-faculdade');
      await tap('setup-continue');
      expect(auth.studySetup!.subjectIds, {'calculo', 'algebra'});
      await auth.logout();
      await settle();
      await auth.login('second-account', 'synthetic');
      await settle();
      expect(find.byType(StudySetupScreen), findsOneWidget);
      t.platformDispatcher.platformBrightnessTestValue = Brightness.dark;
      await settle();
      await shot('setup-06-dark');
      await tap('goal-university');
      await tap('setup-continue');
      t.platformDispatcher.textScaleFactorTestValue = 2;
      await settle();
      await tap('subject-calculo');
      await shot('setup-07-large-text');
      await tap('setup-later');
      expect(auth.studySetup!.subjectIds, isEmpty);
      t.platformDispatcher.clearAllTestValues();
      // Repeat with the catalog freshly observed in production: Cálculo 1 only.
      // The earlier CGU/Álgebra screens demonstrate a synthetic future catalog.
      productionCatalog = true;
      await auth.logout();
      await settle();
      await auth.login('live-catalog-fixture', 'synthetic');
      await settle();
      await tap('goal-concursos');
      await tap('setup-continue');
      expect(
        find.text('Ainda não há concursos publicados nesta área.'),
        findsOneWidget,
      );
      await shot('setup-08-current-cgu-empty');
      await t.tap(find.byTooltip('Voltar'));
      await settle();
      await tap('goal-university');
      await tap('setup-continue');
      await tap('subject-calculo');
      expect(find.text('Álgebra linear'), findsNothing);
      await shot('setup-09-current-faculdade');
      await t.pumpWidget(const SizedBox());
      await settle();
      c.dispose();
      auth.dispose();
      await store.close();
    },
  );
}

void unawaitedPush(GoRouter router, String route) {
  router.push<void>(route);
}
