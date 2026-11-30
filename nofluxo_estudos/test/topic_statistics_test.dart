import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/ui/path_ui.dart';
import 'package:nofluxo_estudos/ui/topic_statistics.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'fixtures/topic_statistics.dart';

class StatisticsAuth extends AuthGateway {
  @override
  String get email => 'statistics@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  String get account => 'fixture-user';
  @override
  String get token => 'fixture-token';
  @override
  Future<void> logout() async {}
}

void main() {
  test('sort changes sibling order and keeps each unit with its topics', () {
    final nodes = (statisticsTree['nodes'] as List).cast<Json>();
    final group = occurrenceGroup(statisticsTree)!;
    final entries = pathEntries(
      nodes,
      'root',
      compare: (a, b) =>
          (nodeOccurrence(group, b['id'])!['question_count'] as num).compareTo(
            nodeOccurrence(group, a['id'])!['question_count'] as num,
          ),
    );
    expect(entries.map((e) => e.node['id']), [
      'chemistry',
      'b',
      'physics',
      'a',
    ]);
    expect(pathEntries(nodes, 'root').map((e) => e.node['id']), [
      'physics',
      'a',
      'chemistry',
      'b',
    ]);
    final prefs = StudyPrefs.fromJson(
      const StudyPrefs(unitOrder: {'perito': 'occurrence'}).toJson(),
    );
    expect(prefs.unitOrder, {'perito': 'occurrence'});
    expect(
      StudyPrefs.fromJson({
        'unit_order': {'perito': 'bad', 'cgu': 'program'},
      }).unitOrder,
      {'cgu': 'program'},
    );
  });
  testWidgets(
    'short tabs, anonymous sample states, per-exam filter and large text scroll',
    (t) async {
      await t.runAsync(() async {
        sqfliteFfiInit();
        final store = await StudyStore.open(
          factory: databaseFactoryFfi,
          path: ':memory:',
        );
        final auth = StatisticsAuth();
        var requests = 0;
        final client = MockClient((r) async {
          requests++;
          return http.Response(
            jsonEncode(statisticsFixture),
            200,
            headers: {'content-type': 'application/json; charset=utf-8'},
          );
        });
        final c = StudyController(
          auth,
          StudyApi(Uri.parse('http://127.0.0.1'), auth, client: client),
          store,
        );
        await t.pumpWidget(
          MaterialApp(
            theme: studyTheme(Brightness.dark),
            home: Scaffold(
              body: MediaQuery(
                data: const MediaQueryData(
                  size: Size(390, 844),
                  textScaler: TextScaler.linear(1.4),
                ),
                child: TopicStatisticsSheet(
                  c: c,
                  subject: 'perito',
                  title: 'Estatísticas dos tópicos',
                  node: 'root',
                ),
              ),
            ),
          ),
        );
        await t.pumpAndSettle();
        expect(find.text('No app'), findsOneWidget);
        expect(find.text('Nas provas'), findsOneWidget);
        expect(find.text('50 respostas na prática'), findsOneWidget);
        await t.tap(find.text('Nas provas'));
        await t.pumpAndSettle();
        expect(find.text('Provas relacionadas'), findsOneWidget);
        await t.tap(find.text('Todas as provas'));
        await t.pumpAndSettle();
        await t.tap(find.text('PCPE 2016 · Física').last);
        await t.pumpAndSettle();
        expect(find.textContaining('de 12 questões'), findsWidgets);
        await t.drag(find.byType(ListView), const Offset(0, -1800));
        await t.pumpAndSettle();
        expect(t.takeException(), isNull);
        expect(requests, 1);
        await t.pumpWidget(const SizedBox());
        c.dispose();
        await store.db.close();
        client.close();
      });
    },
  );
}
