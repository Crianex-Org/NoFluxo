import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/data/rewards.dart';
import 'package:nofluxo_estudos/ui/stats_ui.dart';
import 'package:nofluxo_estudos/ui/theme.dart';

Json node(String id, String? parent, String title, {String? topic}) => {
  'id': id,
  'parent_id': parent,
  'title': title,
  'topic_revision_id': topic,
};

/// root → "Conhecimentos básicos" → discipline → unit → topics, and a
/// specific branch root → DISCIPLINE → unit → topics (one level shallower).
final nodes = [
  node('root', null, 'CGU'),
  node('basic', 'root', 'Conhecimentos básicos'),
  node('estado', 'basic', 'Estado, democracia'),
  node('u1', 'estado', '1 Estado e legitimidade'),
  node('t1', 'u1', '1.1 Estado', topic: 'T1'),
  node('t2', 'u1', '1.2 Governo', topic: 'T2'),
  node('redes', 'root', 'REDES, SISTEMAS E DADOS'),
  node('r1', 'redes', '1 Redes'),
  node('t3', 'r1', '1.1 TCP/IP', topic: 'T3'),
  node('t4', 'r1', '1.2 DNS', topic: 'T4'),
  // A refined topic: one level deeper must still count under REDES.
  node('t5', 'r1', '1.3 Roteamento', topic: 'T5'),
  node('t5a', 't5', 'Roteamento estático', topic: 'T5A'),
];

void main() {
  test('topics group by discipline at either depth, with their bands', () {
    final bands = disciplineBands(nodes, {
      'T1': {'mastered': true, 'learned': true},
      'T2': {'learned': false, 'valid_attempts': 3},
      'T3': {'learned': true},
    });
    expect(
      [for (final b in bands) b.title],
      ['Estado, democracia', 'Redes, sistemas e dados'],
    );
    expect(bands[0].bands[TopicBand.mastered], 1);
    expect(bands[0].bands[TopicBand.inProgress], 1);
    expect(bands[1].bands[TopicBand.learned], 1);
    expect(bands[1].bands[TopicBand.notStarted], 2);
    expect(bands, hasLength(2));
  });

  test('daily accuracy counts only graded answers, oldest day first', () {
    final points = dailyAccuracy([
      {'correct': true, 'client_answered_at': '2026-10-16T12:00:00Z'},
      {'correct': false, 'client_answered_at': '2026-10-16T13:00:00Z'},
      {'correct': true, 'client_answered_at': '2026-10-15T12:00:00Z'},
      {'correct': null, 'client_answered_at': '2026-10-15T12:00:00Z'},
      {'correct': true},
    ]);
    expect(points.map((p) => p.day), ['2026-10-15', '2026-10-16']);
    expect(points.last.correct, 1);
    expect(points.last.total, 2);
  });

  test('activity reads the lifetime counters and tolerates their absence', () {
    final json = {
      'rules': 'xp-v1',
      'today': '2026-10-16',
      'xp': {'total': 10, 'today': 10},
      'streak': {'current': 1, 'longest': 1, 'today_active': true},
      'days': [
        {'day': '2026-10-16', 'xp': 10, 'active': true},
      ],
      'counts': {
        'answered': 40,
        'correct': 30,
        'theory_reads': 3,
        'sessions_completed': 4,
        'perfect_sessions': 1,
      },
    };
    final a = Activity.tryParse(json)!;
    expect(
      (a.answered, a.correct, a.sessionsCompleted, a.perfectSessions),
      (40, 30, 4, 1),
    );
    (json['counts'] as Map).removeWhere((k, _) => k != 'theory_reads');
    expect(Activity.tryParse(json)!.answered, 0);
  });

  for (final (size, scale, still) in [
    (const Size(402, 900), 1.0, false),
    (const Size(320, 640), 2.0, true),
  ]) {
    testWidgets('charts render, animate and fit (${size.width}pt, ${scale}x, '
        'reduce motion $still)', (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final days = [
        for (var i = 0; i < 42; i++)
          ActivityDay(
            DateTime.utc(
              2026,
              9,
              5,
            ).add(Duration(days: i)).toIso8601String().substring(0, 10),
            i.isEven ? 60 : 0,
            i.isEven,
          ),
      ];
      await tester.pumpWidget(
        MaterialApp(
          theme: studyTheme(Brightness.light),
          home: MediaQuery(
            data: MediaQueryData(
              size: size,
              textScaler: TextScaler.linear(scale),
              disableAnimations: still,
            ),
            child: Scaffold(
              body: ListView(
                children: [
                  XpBarsChart(days: days, goal: 50),
                  const AccuracyLineChart(
                    points: [
                      (day: '2026-10-14', correct: 5, total: 10),
                      (day: '2026-10-15', correct: 8, total: 10),
                    ],
                  ),
                  ContentsChart(disciplines: disciplineBands(nodes, {})),
                ],
              ),
            ),
          ),
        ),
      );
      await tester.pump(const Duration(milliseconds: 1500));
      expect(tester.takeException(), isNull);
      expect(find.textContaining('atingida em 21 dias'), findsOneWidget);
      // Tapping the last bar shows that day and its XP.
      final chart = tester.getRect(find.byType(CustomPaint).at(1));
      await tester.tapAt(Offset(chart.right - 2, chart.center.dy));
      await tester.pump(const Duration(milliseconds: 300));
      expect(find.textContaining('· 0 XP'), findsOneWidget);
      expect(find.textContaining('Último dia: 80%'), findsOneWidget);
      await tester.scrollUntilVisible(
        find.text('Não iniciados · 5'),
        200,
        scrollable: find.byType(Scrollable).first,
      );
      await tester.pump(const Duration(milliseconds: 1500));
      expect(find.text('Não iniciados · 5'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }
}
