import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/auth.dart';
import 'package:nofluxo_estudos/data/controller.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/data/store.dart';
import 'package:nofluxo_estudos/main.dart';
import 'package:nofluxo_estudos/ui/path_ui.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'package:nofluxo_estudos/ui/trail_ui.dart';

class TrailAuth extends AuthGateway {
  @override
  String? get account => 'A';
  @override
  String? get token => 'token-A';
  @override
  String? get email => 'a@example.test';
  @override
  Future<void> login(String email, String password) async {}
  @override
  Future<void> logout() async {}
}

class TrailStore extends StudyStore {
  TrailStore(super.db, this.style);
  final String style;
  final values = <String, Json>{};
  @override
  Future<void> cache(String owner, String key, Json value) async {
    values['$owner/$key'] = value;
  }

  @override
  Future<Json?> cached(String owner, String key) async => values['$owner/$key'];
  @override
  Future<Json?> prefs(String owner) async => {'path_style': style};
  @override
  Future<void> setPrefs(String owner, Json value) async {}
  @override
  Future<List<Json>> sessions(String owner) async => [];
  @override
  Future<List<Json>> exams(String owner) async => [];
  @override
  Future<List<Json>> pending(String owner) async => [];
  @override
  Future<void> record(
    String owner,
    String section,
    String code, {
    int durationMs = 0,
  }) async {}
  @override
  Future<void> freezeTelemetry(String owner, String platform) async {}
  @override
  Future<List<Json>> telemetry(String owner) async => [];
}

Json node(
  String id,
  String? parent,
  int position,
  String title, {
  String? topic,
}) => {
  'id': id,
  'parent_id': parent,
  'position': position,
  'title': title,
  'topic_revision_id': topic,
  'questions': 20,
  'theories': 1,
};

final tree = {
  'subject': {'id': 's', 'title': 'Assunto'},
  'nodes': [
    node('u1', null, 0, 'Unidade 1'),
    node('t1', 'u1', 0, '1.1 Primeiro tópico com um título longo', topic: 'T1'),
    node('u2', null, 1, 'Unidade 2'),
    node('t2', 'u2', 0, '2.1 Segundo tópico', topic: 'T2'),
    node('t3', 'u2', 1, '2.2 Terceiro tópico', topic: 'T3'),
    node('t4', null, 2, '3 Tópico direto', topic: 'T4'),
  ],
  'prerequisites': [],
};

void main() {
  sqfliteFfiInit();

  test('path style preference falls back to cartoes', () {
    expect(pathStyleFrom(null), PathStyle.cartoes);
    expect(pathStyleFrom('bogus'), PathStyle.cartoes);
    expect(pathStyleFrom('fluxo'), PathStyle.fluxo);
    expect(pathStyleFrom('trilha'), PathStyle.trilha);
    expect(StudyPrefs.fromJson({'path_style': 'x'}).pathStyle, 'cartoes');
    expect(const StudyPrefs().pathStyle, 'cartoes');
    expect(
      StudyPrefs.fromJson(
        const StudyPrefs().copyWith(pathStyle: 'fluxo').toJson(),
      ).pathStyle,
      'fluxo',
    );
  });

  test('trail geometry stays inside the row', () {
    expect(trailAlign(0, 400, 1), 0);
    expect(trailAlign(2, 400, 1), -.85);
    expect(trailAlign(2, 280, 1), closeTo(-.51, .001));
    expect(trailAlign(2, 354, 1), -.85);
    expect(trailAlign(2, 400, 2), 0);
    // Extreme left node: left edge at 0, center at half the node.
    expect(trailX(-1, 400, 136), 68);
    expect(trailX(1, 400, 136), 400 - 68);
  });

  late Directory dir;
  late StudyStore db;
  setUp(() async {
    dir = await Directory.systemTemp.createTemp('nofluxo-trail-');
    db = await StudyStore.open(
      factory: databaseFactoryFfi,
      path: '${dir.path}/t.db',
    );
  });
  tearDown(() async {
    await db.close();
    await dir.delete(recursive: true);
  });

  for (final style in ['trilha', 'cartoes', 'fluxo']) {
    for (final (size, scale) in [
      (const Size(400, 900), 1.0),
      (const Size(320, 640), 2.0),
    ]) {
      testWidgets(
        '$style at ${size.width}pt/${scale}x: node-<id> opens the card',
        (tester) async {
          tester.view.physicalSize = size;
          tester.view.devicePixelRatio = 1;
          addTearDown(tester.view.reset);
          final auth = TrailAuth();
          final c = StudyController(
            auth,
            StudyApi(
              Uri.parse('http://127.0.0.1:58433'),
              auth,
              client: MockClient((r) async {
                if (r.url.path.endsWith('/tree')) {
                  return http.Response(jsonEncode(tree), 200);
                }
                if (r.url.path.endsWith('/progress')) {
                  return http.Response(
                    jsonEncode({
                      'topics': [
                        {
                          'topic_revision_id': 'T1',
                          'learned': true,
                          'valid_attempts': 10,
                          'last10_correct': 9,
                        },
                      ],
                    }),
                    200,
                  );
                }
                return http.Response('{"subjects":[]}', 200);
              }),
            ),
            TrailStore(db.db, style),
          );
          await tester.pumpWidget(
            MediaQuery(
              data: MediaQueryData(
                size: size,
                textScaler: TextScaler.linear(scale),
              ),
              child: StudyApp(controller: c),
            ),
          );
          await tester.pumpAndSettle();
          GoRouter.of(
            tester.element(find.byType(StudyShell)),
          ).push('/subject/s');
          await tester.pumpAndSettle();
          expect(tester.takeException(), isNull);
          if (style != 'fluxo') {
            // Start at the top so the legend is discoverable even when large
            // text leaves every lazy topic row below the initial viewport.
            tester
                .state<ScrollableState>(find.byType(Scrollable).last)
                .position
                .jumpTo(0);
            await tester.pumpAndSettle();
            await tester.scrollUntilVisible(
              find.text('Setas: ordem do programa'),
              150,
              scrollable: find.byType(Scrollable).last,
            );
            expect(find.text('Setas: ordem do programa'), findsOneWidget);
            // Unit titles sit on an opaque band painted over the arrow:
            // the row paints behind its child, never in the foreground.
            await tester.scrollUntilVisible(
              find.byWidgetPredicate(
                (w) => w is TrailUnitHeader && w.title == 'Unidade 1',
              ),
              100,
              scrollable: find.byType(Scrollable).last,
            );
            expect(find.byType(TrailRow), findsWidgets);
            final header = find.byType(TrailUnitHeader).first;
            final band = find.descendant(
              of: header,
              matching: find.byType(DecoratedBox),
            );
            final decoration =
                tester.widget<DecoratedBox>(band.first).decoration
                    as ShapeDecoration;
            expect(
              decoration.color,
              StudyPalette.of(tester.element(header)).brandSoft,
            );
            final row = tester.widget<CustomPaint>(
              find
                  .ancestor(of: header, matching: find.byType(CustomPaint))
                  .first,
            );
            expect(row.painter, isNotNull);
            expect(row.foregroundPainter, isNull);
          }
          // Integration journeys tap the unit, then the topic, at their centers.
          for (final id in ['u2', 't2']) {
            final f = find.byKey(Key('node-$id'));
            await tester.scrollUntilVisible(
              f,
              150,
              scrollable: find.byType(Scrollable).last,
            );
            await tester.pumpAndSettle();
            await tester.tap(f);
            await tester.pumpAndSettle();
          }
          expect(find.text('Estudar este conteúdo'), findsOneWidget);
          expect(tester.takeException(), isNull);
          await tester.pumpWidget(const SizedBox());
          c.dispose();
        },
      );
    }
  }

  testWidgets('circle node exposes state in semantics, not color alone', (
    tester,
  ) async {
    final handle = tester.ensureSemantics();
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Center(
            child: TrailCircleNode(
              title: '1.1 Primeiro',
              state: NodeState.learned,
              current: true,
              onTap: () {},
            ),
          ),
        ),
      ),
    );
    expect(
      find.bySemanticsLabel('Tópico 1.1, Primeiro, Aprendido, sugerido agora'),
      findsOneWidget,
    );
    expect(find.text('1.1'), findsOneWidget);
    handle.dispose();
  });
}
