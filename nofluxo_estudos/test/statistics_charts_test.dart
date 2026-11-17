import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:nofluxo_estudos/data/api.dart';
import 'package:nofluxo_estudos/ui/statistics_charts.dart';
import 'package:nofluxo_estudos/ui/theme.dart';
import 'fixtures/topic_statistics.dart';

Json graphFixture() {
  final data = jsonDecode(jsonEncode(statisticsFixture)) as Json;
  final usage = data['app_usage'] as Json;
  usage['overall'] = {
    'status': 'available',
    'answers': 50,
    'correct_percent': 68.0,
  };
  (usage['topics'] as List)[1] = {
    'topic': 'tb',
    'status': 'available',
    'answers': 20,
    'correct_percent': 50.0,
  };
  return data;
}

void main() {
  test(
    'normalize each exam by its own mapped sample, preserve zero versus unknown',
    () {
      final d = graphFixture(),
          g = d['past_exams']['groups']['related_concurso'] as Json;
      final stat = g['nodes']['b'] as Json;
      expect(examChartValue('b', 'B', stat, g, 'all')!.percent, 50);
      expect(
        examChartValue('b', 'B', stat, g, 'p1')!.percent,
        closeTo(100 / 3, 1e-9),
      );
      expect(examChartValue('b', 'B', stat, g, 'p2')!.percent, 75);
      expect(examChartValue('b', 'B', stat, g, 'absent'), isNull);
      expect(
        examChartValue(
          'b',
          'B',
          {
            'question_count': 0,
            'by_exam': [
              {'paper_id': 'p1', 'question_count': 0},
            ],
          },
          g,
          'p1',
        )!.percent,
        0,
      );
      expect(
        examChartValue('b', 'B', {'question_count': 0, 'by_exam': []}, g, 'p1'),
        isNull,
      );
      expect(
        examChartValue('b', 'B', {'question_count': 21}, g, 'all'),
        isNull,
      );
    },
  );
  test(
    'withheld, malformed and insufficient samples never become plotted difficulty',
    () {
      final topics = (statisticsFixture['topics'] as List).cast<Json>();
      final usage =
          jsonDecode(jsonEncode(statisticsFixture['app_usage'])) as Json;
      expect(appTopicValues(topics, usage).map((v) => v.id), ['ta']);
      (usage['topics'] as List)[1] = {
        'topic': 'tb',
        'status': 'insufficient_sample',
        'answers': 999,
        'correct_percent': 50,
      };
      expect(appTopicValues(topics, usage).map((v) => v.id), ['ta']);
      for (final rate in [-1, 101, double.nan, double.infinity]) {
        expect(
          appChartAvailable({
            'status': 'available',
            'answers': 50,
            'correct_percent': rate,
          }),
          isFalse,
        );
      }
      expect(
        appChartAvailable({
          'status': 'available',
          'answers': 19,
          'correct_percent': 50,
        }),
        isFalse,
      );
    },
  );
  for (final brightness in Brightness.values) {
    testWidgets(
      'graphs fit 320pt at 200%, expose exact values and paper selections ($brightness)',
      (t) async {
        final previous = FlutterError.onError;
        FlutterError.onError = (details) {
          debugPrint(details.toString());
          previous?.call(details);
        };
        addTearDown(() => FlutterError.onError = previous);
        t.view.physicalSize = const Size(640, 1600);
        t.view.devicePixelRatio = 2;
        addTearDown(t.view.resetPhysicalSize);
        addTearDown(t.view.resetDevicePixelRatio);
        final d = graphFixture(),
            g = d['past_exams']['groups']['related_concurso'] as Json;
        final topics = (d['topics'] as List).cast<Json>(),
            usage = d['app_usage'] as Json;
        final historical = examTopicValues(topics, g, 'all'),
            errors = appTopicValues(topics, usage);
        String? selected;
        Future<void> show(Widget child) async {
          await t.pumpWidget(
            MaterialApp(
              theme: studyTheme(brightness),
              home: Scaffold(
                body: MediaQuery(
                  data: const MediaQueryData(
                    size: Size(320, 800),
                    textScaler: TextScaler.linear(2),
                  ),
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(16),
                    child: child,
                  ),
                ),
              ),
            ),
          );
          await t.pumpAndSettle();
          expect(t.takeException(), isNull);
        }

        await show(AppAccuracyRing(row: usage['overall'] as Json));
        expect(find.text('68%'), findsOneWidget);
        expect(find.text('32% erros'), findsOneWidget);
        await show(TopicComparisonChart(values: historical));
        await t.ensureVisible(
          find.byKey(const ValueKey('chart-topic-false-tb')),
        );
        await t.tap(find.byKey(const ValueKey('chart-topic-false-tb')));
        await t.pumpAndSettle();
        expect(find.textContaining('10 de 20 questões'), findsOneWidget);
        await show(
          ExamComparisonChart(
            group: g,
            stat: g['nodes']['selection'] as Json,
            selected: 'all',
            onSelect: (v) => selected = v,
          ),
        );
        await t.tap(find.byKey(const ValueKey('exam-bar-p1')));
        expect(selected, 'p1');
        await show(
          TopicExamHeatmap(
            topics: topics,
            group: g,
            selected: 'all',
            onSelect: (v) => selected = v,
          ),
        );
        expect(find.text('33,3%'), findsOneWidget);
        expect(find.text('75%'), findsOneWidget);
        await show(
          FrequencyDifficultyChart(frequency: historical, errors: errors),
        );
        await t.ensureVisible(find.byKey(const ValueKey('scatter-ta')));
        await t.tap(find.byKey(const ValueKey('scatter-ta')));
        await t.pumpAndSettle();
        expect(
          find.textContaining(
            '20% de ocorrência (4/20 questões) e 20% de erros em 30 respostas',
          ),
          findsOneWidget,
        );
        expect(t.takeException(), isNull);
      },
    );
  }
  testWidgets(
    'scatter stays hidden when only one topic clears the privacy sample',
    (t) async {
      await t.pumpWidget(
        MaterialApp(
          home: FrequencyDifficultyChart(
            frequency: const [TopicChartValue('a', 'A', 40, 4, 10)],
            errors: const [TopicChartValue('a', 'A', 20, 0, 30)],
          ),
        ),
      );
      expect(find.byKey(const Key('frequency-difficulty')), findsNothing);
    },
  );
}
