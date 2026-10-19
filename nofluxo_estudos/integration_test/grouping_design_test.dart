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
import 'package:nofluxo_estudos/data/course_groups.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

/// Synthetic catalog for native design verification only. No login, backend,
/// provider, or published content is used or changed by this journey.
class _DesignAuth extends AuthGateway {
  @override
  String? get account => 'grouping-design-fixture';
  @override
  String? get token => 'synthetic-design-token';
  @override
  String? get email => 'design@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets('course groups native design journey', (tester) async {
    final store = await StudyStore.open(path: ':memory:');
    final auth = _DesignAuth();
    await store.setPrefs(auth.account!, {'gamification': false});
    var catalog = <Json>[
      {'id': 'calculo', 'title': 'Cálculo 1', 'kind': 'university'},
      {'id': 'algebra', 'title': 'Álgebra linear', 'kind': 'university'},
      {'id': 'cgu', 'title': 'CGU — Infraestrutura de TI', 'kind': 'concurso'},
      {'id': 'direito', 'title': 'Direito constitucional', 'kind': 'concurso'},
      {
        'id': 'extra',
        'title': 'Introdução à programação',
        'kind': 'future_kind',
      },
    ];
    final client = MockClient(
      (r) async => http.Response(
        jsonEncode(
          r.url.path.endsWith('subjects') ? {'subjects': catalog} : {},
        ),
        200,
        headers: {'content-type': 'application/json; charset=utf-8'},
      ),
    );
    final c = StudyController(
      auth,
      StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
      store,
    );
    final router = GoRouter(
      routes: [
        GoRoute(
          path: '/',
          builder: (_, _) => SubjectsScreen(c: c),
        ),
        GoRoute(
          path: '/subject/:id',
          builder: (_, s) => Scaffold(
            appBar: AppBar(title: const Text('Percurso de demonstração')),
            body: Center(child: Text('Percurso ${s.pathParameters['id']}')),
          ),
        ),
      ],
    );
    final platform = Platform.isIOS ? 'ios' : 'android';
    Future<void> settle() async {
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(milliseconds: 100));
      }
      expect(tester.takeException(), isNull);
    }

    Future<void> host(String action, [String name = '']) async {
      if (!const bool.fromEnvironment('STUDY_GROUP_CAPTURE')) return;
      final r = await http.post(
        Uri.parse('http://127.0.0.1:58435/$action'),
        headers: {'Content-Type': 'application/json'},
        body: jsonEncode({'platform': platform, 'name': name}),
      );
      expect(r.statusCode, 200);
    }

    Future<void> tap(String key) async {
      final finder = find.byKey(Key(key));
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
      await settle();
      await tester.scrollUntilVisible(finder, 180);
      await tester.ensureVisible(finder);
      await settle();
      await tester.tap(finder);
      await settle();
    }

    Future<void> shot(String name) async {
      await settle();
      await host('shot', name);
    }

    Future<void> render(Brightness brightness, {double scale = 1}) async {
      await tester.pumpWidget(
        MaterialApp.router(
          theme: studyTheme(brightness),
          routerConfig: router,
          builder: (context, child) => MediaQuery(
            data: MediaQuery.of(
              context,
            ).copyWith(textScaler: TextScaler.linear(scale)),
            child: child!,
          ),
        ),
      );
      await settle();
    }

    try {
      await render(Brightness.light);
      await host('start');
      await tester.scrollUntilVisible(
        find.byKey(const Key('course-filter-all')),
        200,
      );
      await tester.ensureVisible(find.byKey(const Key('course-filter-all')));
      await settle();
      await shot('all');
      await tap('course-filter-university');
      expect(c.prefs.courseGroup, CourseGroup.university);
      expect(find.byKey(const Key('subject-cgu')), findsNothing);
      await shot('university');
      await tap('subject-calculo');
      expect(find.text('Percurso calculo'), findsOneWidget);
      router.pop();
      await settle();
      await tap('course-filter-concursos');
      await shot('concursos');
      await render(Brightness.dark);
      await shot('concursos-dark');
      await tap('course-filter-all');
      await tester.scrollUntilVisible(
        find.byKey(const Key('subject-extra')),
        200,
      );
      await tester.ensureVisible(find.byKey(const Key('subject-extra')));
      await settle();
      await shot('other-dark');
      await tap('course-filter-university');
      catalog = [
        for (final course in catalog)
          if (course['kind'] != 'university') course,
      ];
      // Refresh exercises a category becoming empty without silently switching it.
      await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
      await settle();
      await tester.ensureVisible(find.byTooltip('Atualizar'));
      await settle();
      await tester.tap(find.byTooltip('Atualizar'));
      await settle();
      await tester.scrollUntilVisible(
        find.byKey(const Key('course-show-all')),
        200,
      );
      await tester.ensureVisible(find.byKey(const Key('course-show-all')));
      await settle();
      await shot('empty-dark');
      await tap('course-show-all');
      await render(Brightness.light, scale: 2);
      await tap('course-filter-concursos');
      await tester.ensureVisible(find.byKey(const Key('subject-cgu')));
      await settle();
      await shot('large-text');
      await tap('course-filter-all');
      await render(Brightness.light);
      await host('stop');
    } finally {
      await tester.pumpWidget(const SizedBox());
      router.dispose();
      c.dispose();
      auth.dispose();
      client.close();
      await store.db.close();
    }
  });
}
