import 'dart:convert';
import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/ui/curriculum.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'review_test.dart' show ReviewAuth, RouterMemoryStore;

Json preparationTree() => {
  'subject': {'id': 'calculo', 'title': 'Cálculo 1', 'kind': 'university'},
  'release_id': 'release',
  'optional_preparation': {
    'unit_node_id': 'prep',
    'topic_revision_ids': ['p1', 'p2', 'p3', 'p4'],
  },
  'nodes': [
    {
      'id': 'root',
      'parent_id': null,
      'title': 'Cálculo 1',
      'position': 0,
      'topic_revision_id': null,
    },
    {
      'id': 'prep',
      'parent_id': 'root',
      'title': 'Pré-cálculo',
      'position': 0,
      'topic_revision_id': null,
    },
    for (var i = 1; i <= 4; i++)
      {
        'id': 'prep-$i',
        'parent_id': 'prep',
        'title': [
          'Álgebra e fatoração',
          'Equações, inequações e módulo',
          'Potências, radicais e logaritmos',
          'Trigonometria e geometria analítica',
        ][i - 1],
        'position': i,
        'topic_revision_id': 'p$i',
        'questions': 30,
        'theories': 1,
      },
    {
      'id': 'unit1',
      'parent_id': 'root',
      'title': 'Funções',
      'position': 1,
      'topic_revision_id': null,
    },
    {
      'id': 'function',
      'parent_id': 'unit1',
      'title': 'Funções reais',
      'position': 0,
      'topic_revision_id': 'f1',
      'questions': 30,
      'theories': 1,
    },
  ],
  'prerequisites': [],
};

class PreparationController extends StudyController {
  PreparationController(super.auth, super.api, super.store);
  final diagnosticRequests = <String>[];
  Map<String, Json> progress = {};
  Completer<Json>? delayedProgress;
  @override
  Future<Json> get(
    String path, {
    bool refresh = false,
    bool persist = true,
  }) async {
    if (path.endsWith('/tree')) return preparationTree();
    final pending = delayedProgress;
    delayedProgress = null;
    if (pending != null) return pending.future;
    return {'topics': owner == 'A' ? progress.values.toList() : []};
  }

  @override
  Future<Json> prepare(String subject, String? topic, String mode) async {
    diagnosticRequests.add('$subject/$topic/$mode');
    return {'id': 'diagnostic-session'};
  }
}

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
    'explicit preparation subtree controls navigation only, preserves unit1 and source',
    () {
      final tree = preparationTree(), before = jsonEncode(preparationTree());
      final prep = OptionalPreparation.fromTree(tree)!;
      expect(prep.topics.map((t) => t['topic_revision_id']), [
        'p1',
        'p2',
        'p3',
        'p4',
      ]);
      final without = prep.withoutPreparation(
        (tree['nodes'] as List).cast<Json>(),
      );
      expect(firstStudyTopic(without)?['topic_revision_id'], 'f1');
      expect(jsonEncode(tree), before);
      expect(
        OptionalPreparation.fromTree({
          ...tree,
          'optional_preparation': {
            'unit_node_id': 'prep',
            'topic_revision_ids': ['f1'],
          },
        }),
        isNull,
      );
      expect(
        OptionalPreparation.fromTree({...tree, 'optional_preparation': null}),
        isNull,
      );
    },
  );
  test('client rejects duplicate and nonstring preparation topic IDs', () {
    final tree = preparationTree();
    for (final topicIds in [
      ['p1', 'p2', 'p3', 'p4', 'p4'],
      ['p1', 'p2', 'p3', 'p4', 4],
    ]) {
      expect(
        OptionalPreparation.fromTree({
          ...tree,
          'optional_preparation': {
            'unit_node_id': 'prep',
            'topic_revision_ids': topicIds,
          },
        }),
        isNull,
      );
    }
  });
  test('skip preference round trips without changing learning or rewards', () {
    final prefs = StudyPrefs.fromJson({
      'skipped_preparation': ['calculo', 3],
      'goal': 80,
      'gamification': false,
    });
    expect(prefs.skippedPreparation, {'calculo'});
    expect(StudyPrefs.fromJson(prefs.toJson()).skippedPreparation, {'calculo'});
    expect(prefs.copyWith(goal: 120).skippedPreparation, {'calculo'});
    expect(prefs.toJson().containsKey('known'), false);
    expect(prefs.toJson().containsKey('xp'), false);
  });
  testWidgets(
    'home offers optional preparation before a topic, then respects explicit skip',
    (tester) async {
      final store = RouterMemoryStore(db), auth = ReviewAuth();
      final client = MockClient((_) async => http.Response('{}', 200));
      final c = PreparationController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        store,
      );
      final router = GoRouter(
        routes: [
          GoRoute(
            path: '/',
            builder: (_, _) => Scaffold(
              body: HomeStudyEntry(c: c, subject: preparationTree()['subject']),
            ),
          ),
          GoRoute(
            path: '/subject/:id',
            builder: (_, _) =>
                const Scaffold(body: Text('preparation choices')),
          ),
          GoRoute(
            path: '/topic/:s/:t',
            builder: (_, s) =>
                Scaffold(body: Text('topic:${s.pathParameters['t']}')),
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
        expect(find.text('Pré-cálculo (opcional)'), findsOneWidget);
        await tester.tap(find.byKey(const Key('home-study-next')));
        await tester.pumpAndSettle();
        expect(find.text('preparation choices'), findsOneWidget);
        router.pop();
        await tester.pumpAndSettle();
        await c.updatePrefs((p) => p.copyWith(skippedPreparation: {'calculo'}));
        router.go('/subject/calculo');
        await tester.pumpAndSettle();
        router.go('/');
        await tester.pumpAndSettle();
        expect(find.text('Funções reais'), findsOneWidget);
        await tester.tap(find.byKey(const Key('home-study-next')));
        await tester.pumpAndSettle();
        expect(find.text('topic:f1'), findsOneWidget);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
  testWidgets(
    'old progress response cannot restore A evidence after A to B to A',
    (tester) async {
      final store = RouterMemoryStore(db), auth = ReviewAuth();
      final client = MockClient((_) async => http.Response('{}', 200));
      final c = PreparationController(
        auth,
        StudyApi(Uri.parse('http://localhost'), auth, client: client),
        store,
      );
      final oldProgress = Completer<Json>();
      c.delayedProgress = oldProgress;
      try {
        await tester.pumpWidget(
          MaterialApp(
            theme: studyTheme(Brightness.light),
            home: TreeScreen(c: c, subject: 'calculo'),
          ),
        );
        await tester.pumpAndSettle();
        auth.change('B');
        await tester.pumpAndSettle();
        auth.change('A');
        await tester.pumpAndSettle();
        oldProgress.complete({
          'topics': [
            {'topic_revision_id': 'p1', 'known': true},
          ],
        });
        await tester.pumpAndSettle();
        expect(find.byKey(const Key('preparation-confirmed')), findsNothing);
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        c.dispose();
        auth.dispose();
        client.close();
      }
    },
  );
  for (final brightness in Brightness.values) {
    testWidgets(
      'skip, restore and per-topic diagnostics at 320px 200% $brightness',
      (tester) async {
        tester.view.physicalSize = const Size(320, 900);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.resetPhysicalSize);
        addTearDown(tester.view.resetDevicePixelRatio);
        final store = RouterMemoryStore(db), auth = ReviewAuth();
        var writes = 0;
        final client = MockClient((r) async {
          if (r.method != 'GET') writes++;
          return http.Response('{}', 200);
        });
        final c = PreparationController(
          auth,
          StudyApi(Uri.parse('http://localhost'), auth, client: client),
          store,
        );
        final router = GoRouter(
          routes: [
            GoRoute(
              path: '/',
              builder: (_, _) => TreeScreen(c: c, subject: 'calculo'),
            ),
            GoRoute(
              path: '/topic/:s/:t',
              builder: (_, s) => Scaffold(
                appBar: AppBar(title: const Text('Conteúdo')),
                body: Text('topic:${s.pathParameters['t']}'),
              ),
            ),
            GoRoute(
              path: '/subject/:s/node/:n',
              builder: (_, s) => TreeScreen(
                c: c,
                subject: 'calculo',
                node: s.pathParameters['n'],
              ),
            ),
            GoRoute(
              path: '/session/:id',
              builder: (_, _) => Scaffold(
                appBar: AppBar(title: const Text('Diagnóstico')),
                body: const Text('diagnostic-session'),
              ),
            ),
          ],
        );
        Future<void> tapKey(String key) async {
          final f = find.byKey(Key(key));
          await tester.scrollUntilVisible(f, 180);
          await tester.ensureVisible(f);
          await tester.pumpAndSettle();
          await tester.tap(f);
          if (key == 'skip-preparation') await tester.tap(f);
          await tester.pumpAndSettle();
        }

        try {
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
          expect(find.text('Pré-cálculo, no seu ritmo'), findsOneWidget);
          expect(find.text('Simulado CGU'), findsNothing);
          await tapKey('skip-preparation');
          expect(find.text('topic:f1'), findsOneWidget);
          expect(c.prefs.skippedPreparation, {'calculo'});
          expect(store.prefsByOwner['A']?['skipped_preparation'], ['calculo']);
          expect(c.diagnosticRequests, isEmpty);
          expect(writes, 0);
          router.pop();
          await tester.pumpAndSettle();
          await tapKey('restore-preparation');
          expect(c.prefs.skippedPreparation, isEmpty);
          await tapKey('test-preparation');
          await tapKey('diagnose-p3');
          expect(c.diagnosticRequests, ['calculo/p3/diagnostic']);
          expect(find.text('diagnostic-session'), findsOneWidget);
          c.progress = {
            'p3': {'topic_revision_id': 'p3', 'known': true, 'learned': true},
          };
          router.pop();
          await tester.pumpAndSettle();
          expect(
            find.text('1 de 4 tópicos com conhecimento prévio confirmado.'),
            findsOneWidget,
          );
          expect(c.prefs.skippedPreparation, isEmpty);
          expect(tester.takeException(), isNull);
          await c.updatePrefs(
            (p) => p.copyWith(skippedPreparation: {'calculo'}),
          );
          auth.change('B');
          await tester.pumpAndSettle();
          expect(c.prefs.skippedPreparation, isEmpty);
          expect(find.byKey(const Key('preparation-confirmed')), findsNothing);
          auth.change('A');
          await tester.pumpAndSettle();
          expect(c.prefs.skippedPreparation, {'calculo'});
        } finally {
          await tester.pumpWidget(const SizedBox.shrink());
          router.dispose();
          c.dispose();
          auth.dispose();
          client.close();
        }
      },
    );
  }
}
