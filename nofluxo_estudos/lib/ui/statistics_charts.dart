import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../data/api.dart';
import 'common.dart';

String chartPercent(num value) =>
    '${value.toStringAsFixed(1).replaceFirst(RegExp(r'\.0$'), '').replaceAll('.', ',')}%';

bool appChartAvailable(Json? row) {
  final rate = row?['correct_percent'], count = row?['answers'];
  return row?['status'] == 'available' &&
      rate is num &&
      rate.isFinite &&
      rate >= 0 &&
      rate <= 100 &&
      count is int &&
      count >= 20;
}

class TopicChartValue {
  const TopicChartValue(
    this.id,
    this.title,
    this.percent,
    this.count,
    this.total,
  );
  final String id, title;
  final double percent;
  final int count, total;
}

/// Missing/withheld cells stay unknown. A documented zero is a real value.
TopicChartValue? examChartValue(
  String id,
  String title,
  Json? stat,
  Json group,
  String paper,
) {
  if (stat == null) return null;
  final papers = (group['papers'] as List).cast<Json>();
  final selected = papers.where((p) => p['id'] == paper).firstOrNull;
  if (paper != 'all' && selected == null) return null;
  final cell = (stat['by_exam'] as List?)
      ?.cast<Json>()
      .where((p) => p['paper_id'] == paper)
      .firstOrNull;
  final n = paper == 'all' ? stat['question_count'] : cell?['question_count'];
  final d = paper == 'all'
      ? group['mapped_question_count']
      : selected?['mapped_questions'];
  if (n is! int || d is! int || d <= 0 || n < 0 || n > d) return null;
  return TopicChartValue(id, title, 100 * n / d, n, d);
}

List<TopicChartValue> examTopicValues(
  List<Json> topics,
  Json group,
  String paper,
) => [
  for (final topic in topics)
    ?examChartValue(
      topic['id'],
      topic['title'],
      (group['nodes']?[topic['node_id']] as Map?)?.cast<String, dynamic>(),
      group,
      paper,
    ),
];

List<TopicChartValue> appTopicValues(List<Json> topics, Json usage) {
  final values = <TopicChartValue>[];
  for (final topic in topics) {
    final row = (usage['topics'] as List)
        .cast<Json>()
        .where((r) => r['topic'] == topic['id'])
        .firstOrNull;
    final rate = row?['correct_percent'];
    final answers = row?['answers'];
    if (row?['status'] != 'available' ||
        rate is! num ||
        !rate.isFinite ||
        rate < 0 ||
        rate > 100 ||
        answers is! int ||
        answers < 20) {
      continue;
    }
    values.add(
      TopicChartValue(
        topic['id'],
        topic['title'],
        100 - rate.toDouble(),
        0,
        answers,
      ),
    );
  }
  return values;
}

class ChartPanel extends StatelessWidget {
  const ChartPanel({
    super.key,
    required this.title,
    required this.caption,
    required this.child,
  });
  final String title, caption;
  final Widget child;
  @override
  Widget build(BuildContext context) => StudyPanel(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(title, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 6),
        Text(caption, style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 20),
        child,
      ],
    ),
  );
}

class AppAccuracyRing extends StatelessWidget {
  const AppAccuracyRing({super.key, required this.row});
  final Json row;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme, t = Theme.of(context).textTheme;
    final percent = (row['correct_percent'] as num).toDouble();
    final scale = MediaQuery.textScalerOf(context).scale(1);
    Widget ring(double diameter) => Semantics(
      label:
          '${chartPercent(percent)} de acertos, ${chartPercent(100 - percent)} de erros',
      child: SizedBox.square(
        dimension: diameter,
        child: CustomPaint(
          painter: _AccuracyRing(percent / 100, s.primary, s.outlineVariant),
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(chartPercent(percent), style: t.headlineMedium),
                Text('acertos', style: t.labelLarge),
              ],
            ),
          ),
        ),
      ),
    );
    final legend = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('${chartPercent(percent)} acertos', style: t.titleSmall),
        const SizedBox(height: 8),
        Text(
          '${chartPercent(100 - percent)} erros',
          style: t.bodyMedium?.copyWith(color: s.onSurfaceVariant),
        ),
        const SizedBox(height: 16),
        Text('${row['answers']} respostas na prática', style: t.bodySmall),
      ],
    );
    return ChartPanel(
      key: const Key('accuracy-ring'),
      title: 'Como as pessoas estão indo',
      caption: 'Todos os tópicos selecionados · últimos 90 dias',
      child: LayoutBuilder(
        builder: (context, box) => scale > 1.3 || box.maxWidth < 280
            ? Column(
                children: [
                  ring(math.min(box.maxWidth, 160 * scale)),
                  const SizedBox(height: 16),
                  legend,
                ],
              )
            : Row(
                children: [
                  ring(140),
                  const SizedBox(width: 20),
                  Expanded(child: legend),
                ],
              ),
      ),
    );
  }
}

class _AccuracyRing extends CustomPainter {
  const _AccuracyRing(this.value, this.fill, this.track);
  final double value;
  final Color fill, track;
  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(8);
    final p = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 12;
    canvas.drawCircle(rect.center, rect.width / 2, p..color = track);
    canvas.drawArc(
      rect,
      -math.pi / 2,
      2 * math.pi * value,
      false,
      p
        ..color = fill
        ..strokeCap = StrokeCap.round,
    );
  }

  @override
  bool shouldRepaint(_AccuracyRing old) =>
      value != old.value || fill != old.fill || track != old.track;
}

/// One fixed 0–100 axis for all rows. Selecting a row reveals its exact sample.
class TopicComparisonChart extends StatefulWidget {
  const TopicComparisonChart({
    super.key,
    required this.values,
    this.errors = false,
  });
  final List<TopicChartValue> values;
  final bool errors;
  @override
  State<TopicComparisonChart> createState() => _TopicComparisonChartState();
}

class _TopicComparisonChartState extends State<TopicComparisonChart> {
  String? selected;
  @override
  Widget build(BuildContext context) {
    final values = [...widget.values]
      ..sort((a, b) {
        final c = b.percent.compareTo(a.percent);
        return c != 0 ? c : a.id.compareTo(b.id);
      });
    final shown = values.take(8).toList();
    final s = Theme.of(context).colorScheme;
    final current = shown.where((v) => v.id == selected).firstOrNull;
    return ChartPanel(
      title: widget.errors ? 'Onde há mais erros' : 'Conteúdos mais presentes',
      caption: widget.errors
          ? 'Taxa de erros por tópico · toque para ver a amostra.'
          : 'Participação na base selecionada · toque para ver a contagem.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text('0%', style: Theme.of(context).textTheme.labelSmall),
              Text('100%', style: Theme.of(context).textTheme.labelSmall),
            ],
          ),
          for (final v in shown)
            Semantics(
              button: true,
              selected: selected == v.id,
              label:
                  '${v.title}, ${chartPercent(v.percent)} ${widget.errors ? 'de erros, ${v.total} respostas' : 'da base, ${v.count} de ${v.total} questões'}',
              child: InkWell(
                key: ValueKey('chart-topic-${widget.errors}-${v.id}'),
                onTap: () => setState(() => selected = v.id),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 10),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        v.title,
                        style: Theme.of(context).textTheme.labelLarge,
                      ),
                      const SizedBox(height: 6),
                      Row(
                        children: [
                          Expanded(
                            child: ClipRRect(
                              borderRadius: BorderRadius.circular(4),
                              child: LinearProgressIndicator(
                                value: v.percent / 100,
                                minHeight: 10,
                                color: s.primary,
                                backgroundColor: s.surfaceContainerHighest,
                              ),
                            ),
                          ),
                          const SizedBox(width: 12),
                          Text(
                            chartPercent(v.percent),
                            style: Theme.of(context).textTheme.labelLarge,
                          ),
                        ],
                      ),
                    ],
                  ),
                ),
              ),
            ),
          if (current != null)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                widget.errors
                    ? '${current.title}: ${current.total} respostas; ${chartPercent(current.percent)} de erros.'
                    : '${current.title}: ${current.count} de ${current.total} questões (${chartPercent(current.percent)}).',
              ),
            ),
          if (values.length > 8)
            Padding(
              padding: const EdgeInsets.only(top: 12),
              child: Text(
                '8 de ${values.length} tópicos. A lista completa está nos detalhes abaixo.',
              ),
            ),
        ],
      ),
    );
  }
}

class ExamComparisonChart extends StatelessWidget {
  const ExamComparisonChart({
    super.key,
    required this.group,
    required this.stat,
    required this.selected,
    required this.onSelect,
  });
  final Json group;
  final Json? stat;
  final String selected;
  final ValueChanged<String> onSelect;
  @override
  Widget build(BuildContext context) {
    final papers = (group['papers'] as List).cast<Json>();
    final s = Theme.of(context).colorScheme;
    final values = [
      for (final p in papers)
        examChartValue(p['id'], p['title'], stat, group, p['id']),
    ];
    final scale = MediaQuery.textScalerOf(context).scale(1);
    return ChartPanel(
      key: const Key('exam-comparison'),
      title: 'Em quais provas apareceu',
      caption:
          'Percentual das questões mapeadas que abordam estes tópicos. Toque numa barra para filtrar.',
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: SizedBox(
          width: math.max(
            MediaQuery.sizeOf(context).width - 96,
            papers.length * 112 * scale,
          ),
          child: Column(
            children: [
              SizedBox(
                height: 170,
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    SizedBox(
                      width: math.max(32, 32 * scale),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          for (final label in ['100', '50', '0'])
                            Text(
                              label,
                              style: Theme.of(context).textTheme.labelSmall,
                            ),
                        ],
                      ),
                    ),
                    for (var i = 0; i < papers.length; i++)
                      Expanded(
                        child: InkWell(
                          key: ValueKey('exam-bar-${papers[i]['id']}'),
                          onTap: () => onSelect(papers[i]['id']),
                          child: Semantics(
                            button: true,
                            selected: selected == papers[i]['id'],
                            label:
                                '${papers[i]['title']}, ${values[i] == null ? 'sem dados' : chartPercent(values[i]!.percent)}',
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                              ),
                              child: Column(
                                children: [
                                  Text(
                                    values[i] == null
                                        ? '—'
                                        : chartPercent(values[i]!.percent),
                                    style: Theme.of(
                                      context,
                                    ).textTheme.labelLarge,
                                  ),
                                  const SizedBox(height: 8),
                                  Expanded(
                                    child: Align(
                                      alignment: Alignment.bottomCenter,
                                      child: FractionallySizedBox(
                                        heightFactor: values[i] == null
                                            ? 0
                                            : values[i]!.percent / 100,
                                        widthFactor: .65,
                                        child: DecoratedBox(
                                          decoration: ShapeDecoration(
                                            color:
                                                selected == 'all' ||
                                                    selected == papers[i]['id']
                                                ? s.primary
                                                : s.outlineVariant,
                                            shape:
                                                const RoundedSuperellipseBorder(
                                                  borderRadius:
                                                      BorderRadius.vertical(
                                                        top: Radius.circular(8),
                                                      ),
                                                ),
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  SizedBox(width: math.max(32, 32 * scale)),
                  for (var i = 0; i < papers.length; i++)
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.fromLTRB(8, 8, 8, 0),
                        child: Column(
                          children: [
                            Text(
                              papers[i]['title'],
                              maxLines: 3,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context).textTheme.labelSmall,
                              textAlign: TextAlign.center,
                            ),
                            const SizedBox(height: 4),
                            Text(
                              values[i] == null
                                  ? 'Sem dados'
                                  : '${values[i]!.count}/${values[i]!.total} questões',
                              style: Theme.of(context).textTheme.labelSmall,
                            ),
                          ],
                        ),
                      ),
                    ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class TopicExamHeatmap extends StatelessWidget {
  const TopicExamHeatmap({
    super.key,
    required this.topics,
    required this.group,
    required this.selected,
    required this.onSelect,
  });
  final List<Json> topics;
  final Json group;
  final String selected;
  final ValueChanged<String> onSelect;
  @override
  Widget build(BuildContext context) {
    final papers = (group['papers'] as List).cast<Json>();
    final s = Theme.of(context).colorScheme;
    final ranked = examTopicValues(topics, group, 'all')
      ..sort((a, b) => b.percent.compareTo(a.percent));
    final shown = ranked.take(8).toList();
    final scale = MediaQuery.textScalerOf(context).scale(1);
    final labelWidth = math.min(144.0, MediaQuery.sizeOf(context).width * .30),
        cellWidth = math.max(92.0, 84 * scale);
    return ChartPanel(
      key: const Key('topic-exam-heatmap'),
      title: 'Mapa de cobrança',
      caption:
          'Tópicos × provas. Mais cor significa maior ocorrência naquela prova. Toque em uma célula para filtrar.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Table(
              defaultVerticalAlignment: TableCellVerticalAlignment.middle,
              columnWidths: {
                0: FixedColumnWidth(labelWidth),
                for (var i = 0; i < papers.length; i++)
                  i + 1: FixedColumnWidth(cellWidth),
              },
              children: [
                TableRow(
                  children: [
                    const Padding(
                      padding: EdgeInsets.all(8),
                      child: Text('Tópico'),
                    ),
                    for (final p in papers)
                      Padding(
                        padding: const EdgeInsets.all(8),
                        child: Tooltip(
                          message: p['title'],
                          child: Text(
                            p['title'],
                            maxLines: 3,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                        ),
                      ),
                  ],
                ),
                for (final topic in shown)
                  TableRow(
                    children: [
                      Padding(
                        padding: const EdgeInsets.all(8),
                        child: Tooltip(
                          message: topic.title,
                          child: Text(
                            topic.title,
                            maxLines: 3,
                            overflow: TextOverflow.ellipsis,
                            style: Theme.of(context).textTheme.labelMedium,
                          ),
                        ),
                      ),
                      for (final p in papers)
                        Builder(
                          builder: (context) {
                            final original = topics.firstWhere(
                              (t) => t['id'] == topic.id,
                            );
                            final value = examChartValue(
                              topic.id,
                              topic.title,
                              (group['nodes']?[original['node_id']] as Map?)
                                  ?.cast<String, dynamic>(),
                              group,
                              p['id'],
                            );
                            return Padding(
                              padding: const EdgeInsets.all(4),
                              child: Semantics(
                                button: true,
                                selected: selected == p['id'],
                                label:
                                    '${topic.title}, ${p['title']}, ${value == null ? 'sem dados' : '${chartPercent(value.percent)}, ${value.count} de ${value.total} questões'}',
                                child: Material(
                                  color: value == null
                                      ? s.surfaceContainerLow
                                      : Color.lerp(
                                          s.surfaceContainerLow,
                                          s.primaryContainer,
                                          value.percent / 100,
                                        ),
                                  shape: RoundedSuperellipseBorder(
                                    borderRadius: BorderRadius.circular(8),
                                    side: BorderSide(
                                      color: selected == p['id']
                                          ? s.primary
                                          : s.outlineVariant,
                                    ),
                                  ),
                                  child: InkWell(
                                    onTap: value == null
                                        ? null
                                        : () => onSelect(p['id']),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                        vertical: 12,
                                      ),
                                      child: Column(
                                        children: [
                                          Text(
                                            value == null
                                                ? '—'
                                                : chartPercent(value.percent),
                                            style: Theme.of(
                                              context,
                                            ).textTheme.labelLarge,
                                          ),
                                          if (value != null)
                                            Text(
                                              '${value.count}/${value.total}',
                                              style: Theme.of(
                                                context,
                                              ).textTheme.labelSmall,
                                            ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                    ],
                  ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          const Text(
            '0% = não apareceu na amostra · — = sem dados. Deslize para comparar mais provas.',
          ),
          if (ranked.length > 8)
            Text('Mostrando os 8 tópicos mais presentes de ${ranked.length}.'),
        ],
      ),
    );
  }
}

class FrequencyDifficultyChart extends StatefulWidget {
  const FrequencyDifficultyChart({
    super.key,
    required this.frequency,
    required this.errors,
  });
  final List<TopicChartValue> frequency, errors;
  @override
  State<FrequencyDifficultyChart> createState() =>
      _FrequencyDifficultyChartState();
}

class _FrequencyDifficultyChartState extends State<FrequencyDifficultyChart> {
  String? selected;
  @override
  Widget build(BuildContext context) {
    final eligible =
        widget.frequency
            .where((f) => widget.errors.any((e) => e.id == f.id))
            .toList()
          ..sort((a, b) {
            final c = b.percent.compareTo(a.percent);
            return c != 0 ? c : a.id.compareTo(b.id);
          });
    final points = eligible.take(8).toList();
    if (points.length < 2) return const SizedBox.shrink();
    final id = points.any((p) => p.id == selected) ? selected : points.first.id;
    final current = points.firstWhere((p) => p.id == id),
        error = widget.errors.firstWhere((e) => e.id == id);
    final s = Theme.of(context).colorScheme;
    return ChartPanel(
      key: const Key('frequency-difficulty'),
      title: 'Frequência × dificuldade',
      caption:
          'À direita: mais ocorrência na base selecionada. Acima: mais erros no app. Toque num ponto ou nome.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Erros no app (%) ↑',
            style: Theme.of(context).textTheme.labelSmall,
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              SizedBox(
                width: math.max(
                  42,
                  32 * MediaQuery.textScalerOf(context).scale(1),
                ),
                height: 230,
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    for (final label in ['100', '50', '0'])
                      Text(
                        label,
                        style: Theme.of(context).textTheme.labelSmall,
                      ),
                  ],
                ),
              ),
              Expanded(
                child: SizedBox(
                  height: 230,
                  child: LayoutBuilder(
                    builder: (context, box) => CustomPaint(
                      painter: _Grid(s.outlineVariant),
                      child: Stack(
                        children: [
                          for (final p in [
                            ...points.where((p) => p.id != id),
                            ...points.where((p) => p.id == id),
                          ])
                            Positioned(
                              left: p.percent / 100 * (box.maxWidth - 44),
                              top:
                                  (1 -
                                      widget.errors
                                              .firstWhere((e) => e.id == p.id)
                                              .percent /
                                          100) *
                                  (230 - 44),
                              child: Semantics(
                                button: true,
                                selected: p.id == id,
                                label:
                                    '${p.title}, ${chartPercent(p.percent)} de ocorrência, ${chartPercent(widget.errors.firstWhere((e) => e.id == p.id).percent)} de erros',
                                child: IconButton(
                                  key: ValueKey('scatter-${p.id}'),
                                  tooltip: p.title,
                                  onPressed: () =>
                                      setState(() => selected = p.id),
                                  style: IconButton.styleFrom(
                                    minimumSize: const Size(44, 44),
                                    padding: EdgeInsets.zero,
                                    fixedSize: const Size(44, 44),
                                  ),
                                  icon: Container(
                                    width: 28,
                                    height: 28,
                                    alignment: Alignment.center,
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: p.id == id
                                          ? s.primary
                                          : s.surfaceContainerHighest,
                                      border: Border.all(
                                        color: s.primary,
                                        width: 2,
                                      ),
                                    ),
                                    child: Text(
                                      '${points.indexOf(p) + 1}',
                                      style: Theme.of(context)
                                          .textTheme
                                          .labelMedium
                                          ?.copyWith(
                                            color: p.id == id
                                                ? s.onPrimary
                                                : s.onSurface,
                                          ),
                                    ),
                                  ),
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
          Padding(
            padding: EdgeInsets.only(left: 58, right: 20),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                for (final label in ['0', '50', '100'])
                  Text(label, style: Theme.of(context).textTheme.labelSmall),
              ],
            ),
          ),
          Text(
            'Ocorrência nas provas (%) →',
            textAlign: TextAlign.end,
            style: Theme.of(context).textTheme.labelSmall,
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 6,
            runSpacing: 4,
            children: [
              for (var i = 0; i < points.length; i++)
                ChoiceChip(
                  label: Text('${i + 1}. ${points[i].title}'),
                  selected: points[i].id == id,
                  onSelected: (_) => setState(() => selected = points[i].id),
                ),
            ],
          ),
          const SizedBox(height: 12),
          Text(
            '${current.title}: ${chartPercent(current.percent)} de ocorrência (${current.count}/${current.total} questões) e ${chartPercent(error.percent)} de erros em ${error.total} respostas no app.',
          ),
          if (eligible.length > 8)
            Text('8 de ${eligible.length} tópicos com amostra suficiente.'),
          const SizedBox(height: 8),
          const Text(
            'Comparação coletiva; não mede seu domínio nem prevê a próxima prova.',
          ),
        ],
      ),
    );
  }
}

class _Grid extends CustomPainter {
  const _Grid(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()
      ..color = color
      ..strokeWidth = 1;
    final rect = (Offset.zero & size).deflate(22);
    for (final v in [0.0, .5, 1.0]) {
      canvas.drawLine(
        Offset(rect.left, rect.top + rect.height * v),
        Offset(rect.right, rect.top + rect.height * v),
        p,
      );
      canvas.drawLine(
        Offset(rect.left + rect.width * v, rect.top),
        Offset(rect.left + rect.width * v, rect.bottom),
        p,
      );
    }
  }

  @override
  bool shouldRepaint(_Grid old) => color != old.color;
}
