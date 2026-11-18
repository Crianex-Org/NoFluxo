import 'dart:async';
import 'dart:convert';
import 'package:nofluxo_estudos/main.dart' show StudyShell;
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'review_test.dart' show ReviewAuth, RouterMemoryStore;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/ui/common.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class DeferredTreeController extends StudyController {
  DeferredTreeController(super.auth, super.api, super.store);
  final requests = <String, List<Completer<Json>>>{};
  @override
  Future<Json> get(String path, {bool refresh = false, bool persist = true}) {
    final request = Completer<Json>();
    requests.putIfAbsent(path, () => []).add(request);
    return request.future;
  }
}

void main() {
  setUpAll(sqfliteFfiInit);
  late Database database;
  setUp(() async {
    database = await databaseFactoryFfi.openDatabase(inMemoryDatabasePath);
  });
  tearDown(() async {
    await database.close();
  });

  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    testWidgets(
      'loading error retry keep destination identity and back on $platform',
      (tester) async {
        var request = Completer<Json>();
        final navigator = GlobalKey<NavigatorState>();
        await tester.pumpWidget(
          MaterialApp(
            navigatorKey: navigator,
            theme: studyTheme(Brightness.light).copyWith(platform: platform),
            home: const Scaffold(body: Text('Parent')),
          ),
        );
        navigator.currentState!.push(
          MaterialPageRoute<void>(
            builder: (_) => StatefulBuilder(
              builder: (context, update) => LoadView(
                title: 'Percurso',
                compact: true,
                future: request.future,
                retry: () => update(() => request = Completer<Json>()),
                builder: (_) => const StudyPage(
                  title: 'Percurso',
                  compact: true,
                  children: [Text('Ready contents')],
                ),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        expect(find.text('Percurso'), findsOneWidget);
        expect(find.byType(StudyLoadingShape), findsOneWidget);
        expect(navigator.currentState!.canPop(), true);
        request.completeError(const ApiFailure(503, 'UNAVAILABLE'));
        await tester.pumpAndSettle();
        expect(find.text('Percurso'), findsOneWidget);
        expect(find.text('Tentar novamente'), findsOneWidget);
        await tester.tap(find.text('Tentar novamente'));
        await tester.pumpAndSettle();
        expect(find.text('Percurso'), findsOneWidget);
        navigator.currentState!.pop();
        await tester.pumpAndSettle();
        request.complete({'ready': true});
        await tester.pumpAndSettle();
        expect(find.text('Parent'), findsOneWidget);
        expect(find.text('Ready contents'), findsNothing);
        expect(tester.takeException(), isNull);
      },
    );
  }
  testWidgets('selection and known incorrect verdict have different markers', (
    tester,
  ) async {
    Widget scene(bool? verdict) => MaterialApp(
      theme: studyTheme(
        Brightness.light,
      ).copyWith(platform: TargetPlatform.iOS),
      home: Scaffold(
        body: AnswerChoice(
          text: 'Resposta escolhida',
          selected: true,
          verdict: verdict,
          revealsVerdict: verdict != null,
          onTap: () => {},
        ),
      ),
    );
    await tester.pumpWidget(scene(null));
    expect(find.byIcon(CupertinoIcons.largecircle_fill_circle), findsOneWidget);
    expect(find.byIcon(CupertinoIcons.checkmark_circle_fill), findsNothing);
    await tester.pumpWidget(scene(false));
    expect(find.byIcon(CupertinoIcons.xmark_circle_fill), findsOneWidget);
    expect(find.byIcon(CupertinoIcons.checkmark_circle_fill), findsNothing);
    await tester.pumpWidget(scene(true));
    expect(find.byIcon(CupertinoIcons.checkmark_circle_fill), findsOneWidget);
  });
  for (final brightness in Brightness.values) {
    testWidgets(
      'new learning artwork and direct study intent remain usable at narrow large type in $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 1100);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        var direct = 0;
        await tester.pumpWidget(
          MaterialApp(
            theme: studyTheme(brightness),
            home: MediaQuery(
              data: const MediaQueryData(textScaler: TextScaler.linear(2)),
              child: StudyPage(
                title: 'Estudar',
                children: [
                  CourseCard(
                    title: 'CGU — Infraestrutura de tecnologia da informação',
                    studyTitle: 'Modelos TCP/IP e arquitetura de redes',
                    onTap: () async {},
                    onStudy: () async {
                      direct++;
                    },
                  ),
                ],
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('home-study-next')),
          180,
        );
        await tester.ensureVisible(find.byKey(const Key('home-study-next')));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('home-study-next')));
        expect(direct, 1);
        expect(tester.takeException(), isNull);
      },
    );
  }
  testWidgets(
    'home first-topic entry rejects obsolete subject and account results',
    (tester) async {
      final db = database;
      final auth = ReviewAuth();
      final client = MockClient((_) async => http.Response('{}', 200));
      final c = DeferredTreeController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        RouterMemoryStore(db),
      );
      var subject = <String, dynamic>{'id': 'a', 'title': 'Subject A'};
      late StateSetter update;
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => StatefulBuilder(
              builder: (context, setState) {
                update = setState;
                return Scaffold(
                  body: HomeStudyEntry(c: c, subject: subject),
                );
              },
            ),
          ),
          GoRoute(
            path: '/topic/:subject/:topic',
            builder: (_, state) => Scaffold(
              body: Text(
                'Opened ${state.pathParameters['subject']}/${state.pathParameters['topic']}',
              ),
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
        update(() => subject = {'id': 'b', 'title': 'Subject B'});
        await tester.pumpAndSettle();
        c.requests['subjects/a/tree']!.single.complete({
          'subject': {'id': 'a'},
          'nodes': [
            {
              'id': 'old',
              'parent_id': null,
              'position': 0,
              'title': 'OLD PRIVATE TOPIC',
              'topic_revision_id': 'old-topic',
            },
          ],
        });
        await tester.pumpAndSettle();
        expect(find.text('OLD PRIVATE TOPIC'), findsNothing);
        expect(
          tester
              .widget<FilledButton>(find.byKey(const Key('home-study-next')))
              .onPressed,
          isNull,
        );
        auth.change('B');
        update(() => {});
        await tester.pumpAndSettle();
        c.requests['subjects/b/tree']!.first.complete({
          'subject': {'id': 'b'},
          'nodes': [
            {
              'id': 'stale',
              'parent_id': null,
              'position': 0,
              'title': 'STALE OWNER TOPIC',
              'topic_revision_id': 'stale',
            },
          ],
        });
        await tester.pumpAndSettle();
        expect(find.text('STALE OWNER TOPIC'), findsNothing);
        c.requests['subjects/b/tree']!.last.complete({
          'subject': {'id': 'b'},
          'nodes': [
            {
              'id': 'fresh',
              'parent_id': null,
              'position': 0,
              'title': 'Current topic',
              'topic_revision_id': 'current',
            },
          ],
        });
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const Key('home-study-next')));
        await tester.pumpAndSettle();
        expect(find.text('Opened b/current'), findsOneWidget);
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
  testWidgets(
    'progress filters preserve full-bank counts and reject mismatched chapter context',
    (tester) async {
      final db = database;
      final auth = ReviewAuth();
      final store = RouterMemoryStore(db);
      store.values['A/subjects/course/tree'] = {
        'release_id': 'new',
        'nodes': [
          {'id': 'root', 'title': 'WRONG RELEASE CHAPTER', 'parent_id': null},
          {'id': 'leaf', 'parent_id': 'root', 'topic_revision_id': 'mastered'},
        ],
      };
      final client = MockClient(
        (_) async => http.Response(
          '{"release_id":"old","topics":[{"topic_revision_id":"mastered","title":"Mastered topic","mastered":true,"learned":true},{"topic_revision_id":"active","title":"Active topic","valid_attempts":2,"last10_correct":2},{"topic_revision_id":"new","title":"New topic"}]}',
          200,
          headers: {'content-type': 'application/json'},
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
            builder: (_, _) => ProgressScreen(c: c, subject: 'course'),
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
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 30)),
        );
        await tester.pumpAndSettle();
        expect(find.text('WRONG RELEASE CHAPTER'), findsNothing);
        expect(
          tester
              .widget<MasteryOverview>(find.byType(MasteryOverview))
              .topics
              .length,
          3,
        );
        await tester.tap(find.widgetWithText(ChoiceChip, 'Dominados'));
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('progress-mastered')),
          120,
        );
        expect(find.byKey(const Key('progress-mastered')), findsOneWidget);
        expect(find.byKey(const Key('progress-active')), findsNothing);
        expect(
          tester
              .widget<MasteryOverview>(find.byType(MasteryOverview))
              .topics
              .length,
          3,
        );
        await tester.tap(find.widgetWithText(ChoiceChip, 'Todos'));
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('progress-active')),
          120,
        );
        expect(find.byKey(const Key('progress-active')), findsOneWidget);
        await tester.scrollUntilVisible(
          find.byKey(const Key('progress-mastered')),
          120,
        );
        await tester.ensureVisible(find.byKey(const Key('progress-mastered')));
        await tester.pumpAndSettle();
        expect(find.text('Dominado'), findsOneWidget);
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
  testWidgets(
    'utility action stacks and remains tappable at largest text and narrow width',
    (tester) async {
      tester.view.physicalSize = const Size(320, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      var tapped = false;
      var navigated = false;
      await tester.pumpWidget(
        MaterialApp(theme: studyTheme(Brightness.dark), home: const SizedBox()),
      );
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.dark),
          home: MediaQuery(
            data: const MediaQueryData(textScaler: TextScaler.linear(3.12)),
            child: StudyPage(
              title: 'Conta',
              children: [
                StudyTile(
                  title: 'Sincronização',
                  onTap: () => navigated = true,
                  subtitle: 'Sem atividades pendentes.',
                  icon: Icons.sync,
                  trailing: TextButton(
                    key: const Key('utility-sync'),
                    onPressed: () => tapped = true,
                    child: const Text('Sincronizar'),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.scrollUntilVisible(
        find.byKey(const Key('utility-sync')),
        180,
      );
      await tester.ensureVisible(find.byKey(const Key('utility-sync')));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('utility-sync')), findsOneWidget);
      expect(find.byIcon(Icons.sync), findsNothing);
      expect(
        MediaQuery.textScalerOf(
          tester.element(find.byKey(const Key('utility-sync'))),
        ).scale(1),
        3.12,
      );
      await tester.tap(find.byKey(const Key('utility-sync')));
      expect(tapped, true);
      expect(navigated, false);
      await tester.scrollUntilVisible(find.text('Sincronização'), -120);
      await tester.ensureVisible(find.text('Sincronização'));
      await tester.tap(find.text('Sincronização'));
      expect(navigated, true);
      expect(tester.takeException(), isNull);
    },
  );

  for (final scale in [1.25, 1.4]) {
    testWidgets('home two-line preview grows at intermediate scale $scale', (
      tester,
    ) async {
      tester.view.physicalSize = const Size(390, 1200);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.resetPhysicalSize);
      addTearDown(tester.view.resetDevicePixelRatio);
      const preview =
          'Organização político-administrativa e fundamentos da administração pública brasileira';
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(textScaler: TextScaler.linear(scale)),
            child: StudyPage(
              title: 'Estudar',
              children: [
                CourseCard(
                  title: 'CGU — Infraestrutura de TI',
                  kind: 'concurso',
                  studyTitle: preview,
                  onTap: () async {},
                  onStudy: () async {},
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      final text = tester.widget<Text>(find.text(preview));
      final painter = TextPainter(
        text: TextSpan(text: preview, style: text.style),
        textDirection: TextDirection.ltr,
        textScaler: TextScaler.linear(scale),
        maxLines: 2,
      )..layout(maxWidth: tester.getSize(find.text(preview)).width);
      expect(
        tester.getSize(find.text(preview)).height,
        greaterThanOrEqualTo(painter.height),
      );
      painter.dispose();
      await tester.ensureVisible(find.byKey(const Key('home-study-next')));
      await tester.tap(find.byKey(const Key('home-study-next')));
      expect(tester.takeException(), isNull);
    });
  }

  for (final platform in [TargetPlatform.iOS, TargetPlatform.android]) {
    testWidgets(
      'native tabs remain distinct at largest page text on $platform',
      (tester) async {
        tester.view.physicalSize = const Size(320, 900);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final router = GoRouter(
          routes: [
            StatefulShellRoute.indexedStack(
              builder: (_, _, shell) => StudyShell(shell: shell),
              branches: [
                for (final path in ['/study', '/reviews', '/account'])
                  StatefulShellBranch(
                    routes: [
                      GoRoute(
                        path: path,
                        builder: (_, _) => Scaffold(
                          body: SingleChildScrollView(
                            child: Text('Page $path', key: Key('page-$path')),
                          ),
                        ),
                      ),
                    ],
                  ),
              ],
            ),
          ],
          initialLocation: '/study',
        );
        try {
          await tester.pumpWidget(
            MaterialApp.router(
              theme: studyTheme(Brightness.dark).copyWith(platform: platform),
              routerConfig: router,
              builder: (context, child) => MediaQuery(
                data: MediaQuery.of(
                  context,
                ).copyWith(textScaler: const TextScaler.linear(3.12)),
                child: child!,
              ),
            ),
          );
          await tester.pumpAndSettle();
          for (final label in ['Estudar', 'Revisões', 'Conta']) {
            expect(
              tester.getSize(find.text(label)).width,
              lessThanOrEqualTo(320 / 3),
            );
          }
          await tester.tap(find.text('Conta'));
          await tester.pumpAndSettle();
          expect(find.byKey(const Key('page-/account')), findsOneWidget);
          expect(
            MediaQuery.textScalerOf(
              tester.element(find.byKey(const Key('page-/account'))),
            ).scale(1),
            3.12,
          );
          expect(tester.takeException(), isNull);
        } finally {
          await tester.pumpWidget(const SizedBox());
          router.dispose();
        }
      },
    );
  }

  testWidgets(
    'catalog searches long subject names and keeps their own destination',
    (tester) async {
      final auth = ReviewAuth();
      final subjects = [
        for (var i = 1; i <= 14; i++)
          {
            'id': 's$i',
            'title':
                'Curso $i — Métodos e fundamentos de infraestrutura de tecnologia',
            'kind': 'university',
          },
      ];
      final client = MockClient(
        (request) async => http.Response(
          request.url.path.endsWith('/subjects')
              ? jsonEncode({'subjects': subjects})
              : jsonEncode({'subject': subjects.first, 'nodes': <Json>[]}),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        ),
      );
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        RouterMemoryStore(database),
      );
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => SubjectsScreen(c: c),
          ),
          GoRoute(
            path: '/subject/:id',
            builder: (_, state) =>
                Scaffold(body: Text('Selected ${state.pathParameters['id']}')),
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
        await tester.runAsync(
          () => Future<void>.delayed(const Duration(milliseconds: 30)),
        );
        await tester.pumpAndSettle();
        await tester.scrollUntilVisible(
          find.byKey(const Key('subject-search')),
          160,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.enterText(
          find.byKey(const Key('subject-search')),
          'Curso 14',
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('subject-s2')), findsNothing);
        await tester.scrollUntilVisible(
          find.byKey(const Key('subject-s14')),
          120,
          scrollable: find.byType(Scrollable).first,
        );
        await tester.ensureVisible(find.byKey(const Key('subject-s14')));
        await tester.tap(find.byKey(const Key('subject-s14')));
        await tester.pumpAndSettle();
        expect(find.text('Selected s14'), findsOneWidget);
        expect(tester.takeException(), isNull);
      } finally {
        await tester.pumpWidget(const SizedBox());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );

  testWidgets('fullscreen study task closes without implying exam finish', (
    tester,
  ) async {
    final navigator = GlobalKey<NavigatorState>();
    await tester.pumpWidget(
      MaterialApp(
        navigatorKey: navigator,
        theme: studyTheme(
          Brightness.light,
        ).copyWith(platform: TargetPlatform.iOS),
        home: const Scaffold(body: Text('Percurso intacto')),
      ),
    );
    navigator.currentState!.push(
      MaterialPageRoute<void>(
        fullscreenDialog: true,
        builder: (_) => const StudyPage(
          title: 'Simulado CGU',
          compact: true,
          children: [Text('Prazo contínuo')],
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('Fechar'), findsOneWidget);
    expect(find.text('Cancelar'), findsNothing);
    await tester.tap(find.text('Fechar'));
    await tester.pumpAndSettle();
    expect(find.text('Percurso intacto'), findsOneWidget);
    expect(navigator.currentState!.canPop(), false);
    expect(tester.takeException(), isNull);
  });
}
