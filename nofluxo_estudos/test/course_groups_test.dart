import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/course_groups.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/course_catalog.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'review_test.dart' show ReviewAuth, RouterMemoryStore;

const courses = <Json>[
  {'id': 'u1', 'title': 'Cálculo 1', 'kind': 'university'},
  {'id': 'c1', 'title': 'CGU — Infraestrutura de TI', 'kind': 'concurso'},
  {'id': 'u2', 'title': 'Álgebra linear', 'kind': 'university_course'},
  {'id': 'x1', 'title': 'Curso com tipo novo', 'kind': 'new_kind'},
];

void main() {
  setUpAll(sqfliteFfiInit);
  late Database db;
  setUp(() async {
    db = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
  });
  tearDown(() async {
    await db.close();
  });
  test(
    'published kinds group exactly once, in original order, without title guesses',
    () {
      expect(CourseGroup.university.courses(courses).map((c) => c['id']), [
        'u1',
        'u2',
      ]);
      expect(CourseGroup.concursos.courses(courses).map((c) => c['id']), [
        'c1',
      ]);
      expect(CourseGroup.other.courses(courses).map((c) => c['id']), ['x1']);
      expect(CourseGroup.forKind('exam'), CourseGroup.concursos);
      expect(CourseGroup.forKind(null), CourseGroup.other);
      expect(CourseGroup.other.includes({'title': 'Universidade CGU'}), true);
      expect(CourseGroup.all.courses(courses), courses);
    },
  );
  test('preferences migrate safely and round trip the selection', () {
    expect(StudyPrefs.fromJson(null).courseGroup, CourseGroup.all);
    for (final bad in [null, 'invalid', 42, {}, []]) {
      expect(
        StudyPrefs.fromJson({'course_group': bad}).courseGroup,
        CourseGroup.all,
      );
    }
    final prefs = const StudyPrefs().copyWith(
      courseGroup: CourseGroup.concursos,
    );
    expect(
      StudyPrefs.fromJson(prefs.toJson()).courseGroup,
      CourseGroup.concursos,
    );
    expect(prefs.copyWith(goal: 80).courseGroup, CourseGroup.concursos);
  });
  test(
    'an absent Other selection remains clearable after a catalog refresh',
    () {
      expect(
        CourseGroup.available([], CourseGroup.other),
        contains(CourseGroup.other),
      );
      expect(
        CourseGroup.available([], CourseGroup.all),
        isNot(contains(CourseGroup.other)),
      );
    },
  );

  for (final brightness in Brightness.values) {
    for (final scale in [1.0, 2.0]) {
      testWidgets(
        'catalog filters, opens and recovers from empty at 320px, $scale, $brightness',
        (tester) async {
          tester.view.physicalSize = const Size(320, 960);
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.reset);
          var selected = CourseGroup.all;
          String? opened;
          const fixture = <Json>[
            {
              'id': 'c1',
              'title':
                  'CGU — Infraestrutura, redes, segurança e tecnologia da informação',
              'kind': 'concurso',
            },
          ];
          await tester.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness),
              home: MediaQuery(
                data: MediaQueryData(
                  size: const Size(320, 960),
                  textScaler: TextScaler.linear(scale),
                  disableAnimations: true,
                ),
                child: StatefulBuilder(
                  builder: (context, setState) => StudyPage(
                    title: 'Estudar',
                    children: [
                      CourseGroupPicker(
                        courses: fixture,
                        selected: selected,
                        onSelected: (g) => setState(() => selected = g),
                      ),
                      ...courseCatalogEntries(
                        context: context,
                        courses: fixture,
                        selected: selected,
                        onOpen: (c) async => opened = c['id'],
                        onShowAll: () =>
                            setState(() => selected = CourseGroup.all),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          );
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          await tester.ensureVisible(find.byKey(const Key('subject-c1')));
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const Key('subject-c1')));
          await tester.pumpAndSettle();
          expect(opened, 'c1');
          await tester.scrollUntilVisible(
            find.byKey(const Key('course-filter-university')),
            -200,
          );
          await tester.ensureVisible(
            find.byKey(const Key('course-filter-university')),
          );
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const Key('course-filter-university')));
          await tester.pumpAndSettle();
          expect(find.byType(CourseCard), findsNothing);
          expect(
            find.textContaining('Nenhum percurso de universidade'),
            findsOneWidget,
          );
          await tester.ensureVisible(find.byKey(const Key('course-show-all')));
          await tester.pumpAndSettle();
          await tester.tap(find.byKey(const Key('course-show-all')));
          await tester.pumpAndSettle();
          expect(selected, CourseGroup.all);
          expect(find.byKey(const Key('subject-c1')), findsOneWidget);
          expect(tester.takeException(), isNull);
        },
      );
    }
  }

  testWidgets(
    'selection persists, scopes Continue, survives a push/pop and stays per account',
    (tester) async {
      final store = RouterMemoryStore(db);
      final auth = ReviewAuth();
      store.prefsByOwner['A'] = {'gamification': false, 'last_subject': 'c1'};
      final client = MockClient(
        (r) async => http.Response(
          jsonEncode(
            r.url.path.endsWith('subjects') ? {'subjects': courses} : {},
          ),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      );
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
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
              appBar: AppBar(),
              body: Text('Opened ${s.pathParameters['id']}'),
            ),
          ),
        ],
      );
      try {
        await tester.pumpWidget(
          MaterialApp.router(
            theme: studyTheme(Brightness.light),
            routerConfig: router,
          ),
        );
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('course-filter-university')),
          180,
        );
        await tester.ensureVisible(
          find.byKey(const Key('course-filter-university')),
        );
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('course-filter-university')));
        await tester.pumpAndSettle();
        expect(c.prefs.courseGroup, CourseGroup.university);
        expect(store.prefsByOwner['A']!['course_group'], 'university');
        expect(find.byKey(const Key('subject-c1')), findsNothing);
        expect(find.text('CGU — Infraestrutura de TI'), findsNothing);
        await tester.scrollUntilVisible(
          find.byKey(const Key('subject-u1')),
          180,
        );
        await tester.ensureVisible(find.byKey(const Key('subject-u1')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('subject-u1')));
        await tester.pumpAndSettle();
        expect(find.text('Opened u1'), findsOneWidget);
        router.pop();
        await tester.pumpAndSettle();
        expect(c.prefs.courseGroup, CourseGroup.university);
        auth.change('B');
        await tester.pumpAndSettle();
        expect(c.prefs.courseGroup, CourseGroup.all);
        auth.change('A');
        await tester.pumpAndSettle();
        expect(c.prefs.courseGroup, CourseGroup.university);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
}
