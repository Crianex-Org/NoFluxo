import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/topic_statistics.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import '../test/fixtures/topic_statistics.dart';

class GraphAuth extends AuthGateway {
  @override
  String get account => 'graph-fixture';
  @override
  String get token => 'fixture';
  @override
  String get email => 'graph-fixture@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  testWidgets(
    'interactive graphs, paper selection, heatmap and difficulty at large text',
    (t) async {
      final fixture = jsonDecode(jsonEncode(statisticsFixture)) as Json;
      fixture['app_usage']['overall'] = {
        'status': 'available',
        'answers': 50,
        'correct_percent': 68.0,
      };
      fixture['app_usage']['topics'][1] = {
        'topic': 'tb',
        'status': 'available',
        'answers': 20,
        'correct_percent': 50.0,
      };
      final auth = GraphAuth(), store = await StudyStore.open(path: ':memory:');
      var requests = 0;
      final client = MockClient((r) async {
        if (r.url.path.contains('topic-statistics')) requests++;
        return http.Response(
          jsonEncode(r.url.path.contains('topic-statistics') ? fixture : {}),
          200,
          headers: {'content-type': 'application/json; charset=utf-8'},
        );
      });
      final c = StudyController(
        auth,
        StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
        store,
      );
      var dark = true, large = false, converted = false;
      Future<void> settle() async {
        for (var i = 0; i < 8; i++) {
          await t.pump(const Duration(milliseconds: 100));
        }
        expect(t.takeException(), isNull);
      }

      Future<void> app() async {
        await t.pumpWidget(
          MaterialApp(
            theme: studyTheme(dark ? Brightness.dark : Brightness.light),
            builder: (context, child) => MediaQuery(
              data: MediaQuery.of(
                context,
              ).copyWith(textScaler: TextScaler.linear(large ? 2 : 1)),
              child: child!,
            ),
            home: Builder(
              builder: (context) => Scaffold(
                body: Center(
                  child: TextButton(
                    key: const Key('open-graphs'),
                    onPressed: () => showTopicStatistics(
                      context,
                      c,
                      subject: 'perito',
                      title: 'Física e Química',
                      node: 'root',
                    ),
                    child: const Text('Ver estatísticas'),
                  ),
                ),
              ),
            ),
          ),
        );
        await settle();
      }

      Future<void> shot(String name) async {
        if (Platform.isAndroid && !converted) {
          await binding.convertFlutterSurfaceToImage();
          converted = true;
          await t.pump();
        }
        await binding.takeScreenshot(name);
      }

      Future<void> reveal(Finder target) async {
        final scroller = find
            .descendant(
              of: find.byType(ListView).last,
              matching: find.byType(Scrollable),
            )
            .first;
        await t.scrollUntilVisible(
          target,
          250,
          scrollable: scroller,
          maxScrolls: 40,
        );
        await settle();
      }

      await app();
      await t.tap(find.byKey(const Key('open-graphs')));
      await settle();
      expect(find.byKey(const Key('accuracy-ring')), findsOneWidget);
      await shot('graphs-app-ring-dark');
      await reveal(find.text('Onde há mais erros'));
      await shot('graphs-app-difficulty-dark');
      await t.tap(find.text('Nas provas'));
      await settle();
      await reveal(find.byKey(const Key('exam-comparison')));
      await shot('graphs-exam-bars-dark');
      await t.tap(find.byKey(const ValueKey('exam-bar-p1')));
      await settle();
      await shot('graphs-exam-bars-selected');
      await reveal(find.byKey(const Key('topic-exam-heatmap')));
      await shot('graphs-heatmap-dark');
      await reveal(find.byKey(const Key('frequency-difficulty')));
      await shot('graphs-scatter-dark');
      await reveal(find.byKey(const ValueKey('scatter-ta')));
      await t.tap(find.byKey(const ValueKey('scatter-ta')));
      await settle();
      await reveal(find.textContaining('de erros em 30 respostas no app'));
      await shot('graphs-scatter-detail');
      expect(requests, 1);
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      dark = false;
      large = true;
      await app();
      await t.tap(find.byKey(const Key('open-graphs')));
      await settle();
      await shot('graphs-app-light-large');
      await t.tap(find.text('Nas provas'));
      await settle();
      await reveal(find.byKey(const Key('topic-exam-heatmap')));
      await shot('graphs-heatmap-light-large');
      await reveal(find.byKey(const Key('frequency-difficulty')));
      await shot('graphs-scatter-light-large');
      await reveal(find.text('Provas na base'));
      await shot('graphs-bottom-light-large');
      await t.tap(find.byTooltip('Fechar estatísticas'));
      await settle();
      await t.pumpWidget(const SizedBox());
      c.dispose();
      await store.db.close();
      client.close();
    },
  );
}
