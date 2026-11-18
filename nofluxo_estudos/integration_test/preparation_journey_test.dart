import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/testing.dart';
import 'package:http/http.dart' as http;
import 'package:integration_test/integration_test.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/ui/screens.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

class ReviewAuth extends AuthGateway {
  @override
  String? get account => 'preparation-ui-fixture';
  @override
  String? get token => 'synthetic';
  @override
  String? get email => 'ui@example.test';
  @override
  Future<void> login(String e, String p) async {}
  @override
  Future<void> logout() async {}
}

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
  @override
  Future<Json> get(
    String path, {
    bool refresh = false,
    bool persist = true,
  }) async => path.endsWith('/tree')
      ? preparationTree()
      : {'topics': progress.values.toList()};
  @override
  Future<Json> prepare(String subject, String? topic, String mode) async {
    diagnosticRequests.add('$subject/$topic/$mode');
    return {'id': 'diagnostic-session'};
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'native optional preparation skip restore and diagnostic journey',
    (tester) async {
      final store = await StudyStore.open(path: ':memory:');
      final auth = ReviewAuth();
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
            builder: (_, _) => TreeScreen(c: c, subject: 'calculo'),
          ),
          GoRoute(
            path: '/topic/:s/:t',
            builder: (_, s) => Scaffold(
              appBar: AppBar(title: const Text('Cálculo 1')),
              body: Center(
                child: Text('Funções reais · ${s.pathParameters['t']}'),
              ),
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
              appBar: AppBar(title: const Text('Diagnóstico por tópico')),
              body: const Center(
                child: Text('10 questões · 8 acertos para confirmar'),
              ),
            ),
          ),
        ],
      );
      Future<void> settle() async {
        for (var i = 0; i < 10; i++) {
          await tester.pump(const Duration(milliseconds: 100));
        }
        expect(tester.takeException(), isNull);
      }

      Future<void> host(String action, [String name = '']) async {
        if (!const bool.fromEnvironment('PREPARATION_CAPTURE')) return;
        final response = await http.post(
          Uri.parse('http://127.0.0.1:58436/$action'),
          headers: {'content-type': 'application/json'},
          body: jsonEncode({
            'name': name,
            'platform': Platform.isAndroid ? 'android' : 'ios',
          }),
        );
        expect(response.statusCode, 200);
      }

      Future<void> shot(String name) async {
        await settle();
        await host('shot', name);
      }

      Future<void> tapKey(String key) async {
        final finder = find.byKey(Key(key));
        if (finder.evaluate().isEmpty) {
          await tester.drag(
            find.byType(Scrollable).first,
            const Offset(0, 5000),
          );
          await settle();
          await tester.scrollUntilVisible(finder, 180);
        }
        await Scrollable.ensureVisible(tester.element(finder), alignment: .4);
        await settle();
        await tester.tap(finder);
        await settle();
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
        await shot('entry-light');
        await tapKey('test-preparation');
        await tester.ensureVisible(find.byKey(const Key('diagnose-p1')));
        await shot('diagnostics-light');
        await tapKey('diagnose-p1');
        expect(c.diagnosticRequests, ['calculo/p1/diagnostic']);
        await shot('diagnostic-route');
        c.progress = {
          'p1': {'topic_revision_id': 'p1', 'known': true, 'learned': true},
        };
        router.pop();
        await settle();
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
        await shot('confirmed-topic');
        await tapKey('skip-preparation');
        expect(find.text('Funções reais · f1'), findsOneWidget);
        expect(c.prefs.skippedPreparation, {'calculo'});
        await shot('course-after-skip');
        router.pop();
        await settle();
        await render(Brightness.dark);
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
        await shot('skipped-dark');
        await tapKey('restore-preparation');
        expect(c.prefs.skippedPreparation, isEmpty);
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
        await shot('restored-dark');
        await render(Brightness.light, scale: 2);
        await tester.drag(find.byType(Scrollable).first, const Offset(0, 5000));
        await shot('large-text');
        await tapKey('review-preparation');
        expect(find.text('Pré-cálculo, no seu ritmo'), findsOneWidget);
        await shot('review-route');
        router.pop();
        await settle();
        await render(Brightness.light);
        await host('stop');
      } finally {
        await tester.pumpWidget(const SizedBox.shrink());
        router.dispose();
        c.dispose();
        auth.dispose();
        client.close();
        await store.close();
      }
    },
  );
}
