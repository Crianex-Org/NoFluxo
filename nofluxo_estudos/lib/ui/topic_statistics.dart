import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import '../data/controller.dart';
import 'common.dart';
import 'statistics_charts.dart';

Json? occurrenceGroup(Json data, [String? relation]) {
  final history = data['past_exams'];
  if (history is! Map || history['groups'] is! Map) return null;
  final group = history['groups'][relation ?? history['default_relation']];
  return group is Map ? group.cast<String, dynamic>() : null;
}

Json? nodeOccurrence(Json? group, String id) {
  final value = group?['nodes']?[id];
  return value is Map ? value.cast<String, dynamic>() : null;
}

String occurrenceLabel(Json? stat) {
  if (stat == null || stat['percent'] == null) return 'Sem base de provas';
  final percent = (stat['percent'] as num)
      .toStringAsFixed(1)
      .replaceAll('.0', '')
      .replaceAll('.', ',');
  return '$percent% da base · ${stat['question_count']} questões';
}

Future<void> showTopicStatistics(
  BuildContext context,
  StudyController c, {
  required String subject,
  required String title,
  String? node,
  String? item,
}) {
  assert((node == null) != (item == null));
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (_) => DraggableScrollableSheet(
      initialChildSize: .82,
      minChildSize: .45,
      maxChildSize: 1,
      expand: false,
      builder: (context, scroll) => TopicStatisticsSheet(
        c: c,
        subject: subject,
        title: title,
        node: node,
        item: item,
        scroll: scroll,
      ),
    ),
  );
}

class TopicStatisticsSheet extends StatefulWidget {
  const TopicStatisticsSheet({
    super.key,
    required this.c,
    required this.subject,
    required this.title,
    this.node,
    this.item,
    this.scroll,
  });
  final StudyController c;
  final String subject, title;
  final String? node, item;
  final ScrollController? scroll;
  @override
  State<TopicStatisticsSheet> createState() => _TopicStatisticsSheetState();
}

class _TopicStatisticsSheetState extends State<TopicStatisticsSheet> {
  late Future<Json> future;
  late int epoch;
  bool exams = false;
  String? relation;
  String paper = 'all';
  @override
  void initState() {
    super.initState();
    epoch = widget.c.epoch;
    load();
    widget.c.addListener(accountChanged);
  }

  void load({bool refresh = false}) {
    final key = widget.node != null
        ? 'node_id=${Uri.encodeQueryComponent(widget.node!)}'
        : 'item_id=${Uri.encodeQueryComponent(widget.item!)}';
    future = widget.c.get(
      'subjects/${widget.subject}/topic-statistics?$key',
      refresh: refresh,
    );
  }

  void accountChanged() {
    if (epoch != widget.c.epoch && mounted) Navigator.of(context).pop();
  }

  @override
  void dispose() {
    widget.c.removeListener(accountChanged);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => SafeArea(
    top: false,
    child: Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(24, 0, 12, 8),
          child: Row(
            children: [
              Expanded(
                child: Text(
                  'Estatísticas',
                  style: Theme.of(context).textTheme.titleLarge,
                ),
              ),
              IconButton(
                tooltip: 'Fechar estatísticas',
                onPressed: () => Navigator.pop(context),
                icon: Icon(
                  symbol(context, CupertinoIcons.xmark, Icons.close_rounded),
                ),
              ),
            ],
          ),
        ),
        Expanded(
          child: FutureBuilder<Json>(
            future: future,
            builder: (context, snapshot) {
              if (snapshot.hasError) {
                return ListView(
                  controller: widget.scroll,
                  padding: const EdgeInsets.all(24),
                  children: [
                    const Notice(
                      'Não foi possível carregar as estatísticas.',
                      error: true,
                    ),
                    TextButton(
                      onPressed: () => setState(() => load(refresh: true)),
                      child: const Text('Tentar novamente'),
                    ),
                  ],
                );
              }
              if (!snapshot.hasData) {
                return const Center(
                  child: CircularProgressIndicator.adaptive(),
                );
              }
              final data = snapshot.data!;
              final concurso = data['subject']?['kind'] == 'concurso';
              return Column(
                children: [
                  if (concurso)
                    Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 24,
                        vertical: 8,
                      ),
                      child: SegmentedButton<bool>(
                        showSelectedIcon: false,
                        segments: const [
                          ButtonSegment(value: false, label: Text('No app')),
                          ButtonSegment(value: true, label: Text('Nas provas')),
                        ],
                        selected: {exams},
                        onSelectionChanged: (value) =>
                            setState(() => exams = value.single),
                      ),
                    ),
                  Expanded(
                    child: ListView(
                      controller: widget.scroll,
                      padding: const EdgeInsets.fromLTRB(24, 12, 24, 32),
                      children: [
                        Text(
                          widget.title,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 16),
                        if (exams && concurso)
                          ...examContent(data)
                        else
                          ...appContent(data),
                      ],
                    ),
                  ),
                ],
              );
            },
          ),
        ),
      ],
    ),
  );

  List<Widget> appContent(Json data) {
    final usage = data['app_usage'] as Json;
    final topics = (data['topics'] as List).cast<Json>();
    final stats = (usage['topics'] as List).cast<Json>();
    Widget card(String title, Json? row) => StudyPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleSmall),
          const SizedBox(height: 8),
          if (appChartAvailable(row)) ...[
            Text(
              '${row!['correct_percent'].toString().replaceAll('.', ',')}% de acertos',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            Text('${row['answers']} respostas na prática'),
          ] else
            const Text(
              'Ainda não há uso suficiente para mostrar estatísticas.',
            ),
        ],
      ),
    );
    return [
      const Text(
        'Desempenho de quem estudou estes tópicos no app nos últimos 90 dias.',
      ),
      const SizedBox(height: 16),
      if (appChartAvailable(usage['overall'] as Json?))
        AppAccuracyRing(row: usage['overall'] as Json)
      else
        card('Todos os tópicos selecionados', usage['overall'] as Json?),
      if (appTopicValues(topics, usage).isNotEmpty) ...[
        const SizedBox(height: 16),
        TopicComparisonChart(
          values: appTopicValues(topics, usage),
          errors: true,
        ),
      ],
      const SizedBox(height: 16),
      Text(
        'Detalhes por tópico',
        style: Theme.of(context).textTheme.titleSmall,
      ),
      for (final topic in topics) ...[
        const SizedBox(height: 12),
        card(
          topic['title'],
          stats.where((r) => r['topic'] == topic['id']).firstOrNull,
        ),
      ],
      const SizedBox(height: 16),
      const Text(
        'Dados agregados de prática, diagnóstico e revisão. Cada bloco exige ao menos 5 pessoas e 20 respostas. '
        'Só entram respostas aceitas de versões atuais; simulados e tentativas antigas de versões substituídas ficam fora. '
        'Uma resposta pode envolver mais de um tópico.',
      ),
    ];
  }

  List<Widget> examContent(Json data) {
    final group = occurrenceGroup(data, relation);
    if (group == null || group['status'] != 'available') {
      return [
        const Text(
          'Ainda não há provas mapeadas para estes tópicos neste concurso.',
        ),
        const SizedBox(height: 12),
        const Text(
          'Sem base não significa que o conteúdo nunca caiu. As estatísticas aparecerão conforme as provas forem catalogadas.',
        ),
      ];
    }
    final history = data['past_exams'] as Json;
    final related =
        (relation ?? history['default_relation']) == 'related_concurso';
    final papers = (group['papers'] as List).cast<Json>();
    final selected = papers.where((p) => p['id'] == paper).firstOrNull;
    final topics = (data['topics'] as List).cast<Json>();
    final denominator =
        selected?['mapped_questions'] ?? group['mapped_question_count'];
    int count(Json? stat) => selected == null
        ? (stat?['question_count'] as num? ?? 0).toInt()
        : ((stat?['by_exam'] as List?)
                          ?.cast<Json>()
                          .where((p) => p['paper_id'] == paper)
                          .firstOrNull?['question_count']
                      as num? ??
                  0)
              .toInt();
    Widget frequency(String title, Json? stat) {
      final n = count(stat);
      final percent = denominator == 0 ? null : n / (denominator as num) * 100;
      return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(title, style: Theme.of(context).textTheme.titleSmall),
            const SizedBox(height: 6),
            Text(
              percent == null
                  ? 'Sem questões mapeadas'
                  : '${percent.toStringAsFixed(1).replaceAll('.', ',')}% · $n de $denominator questões',
            ),
            const SizedBox(height: 8),
            LinearProgressIndicator(value: percent == null ? 0 : percent / 100),
          ],
        ),
      );
    }

    return [
      Text(
        related ? 'Provas relacionadas' : 'Provas deste concurso',
        style: Theme.of(context).textTheme.titleSmall,
      ),
      const SizedBox(height: 8),
      if (related)
        const Text(
          'Referências de outros concursos. Esses números não representam provas do concurso-alvo.',
        ),
      const SizedBox(height: 12),
      if ((history['groups'] as Map).values
              .whereType<Map>()
              .where((g) => g['status'] == 'available')
              .length >
          1)
        DropdownButtonFormField<String>(
          initialValue: relation ?? history['default_relation'],
          isExpanded: true,
          decoration: const InputDecoration(labelText: 'Base de provas'),
          items: const [
            DropdownMenuItem(
              value: 'same_concurso',
              child: Text('Mesmo concurso'),
            ),
            DropdownMenuItem(
              value: 'related_concurso',
              child: Text('Concursos relacionados'),
            ),
          ],
          onChanged: (v) => setState(() {
            relation = v;
            paper = 'all';
          }),
        ),
      DropdownButtonFormField<String>(
        key: ValueKey(relation),
        initialValue: selected == null ? 'all' : paper,
        isExpanded: true,
        itemHeight: null,
        selectedItemBuilder: (context) => [
          const Text('Todas as provas', maxLines: 1),
          for (final p in papers)
            Tooltip(
              message: p['title'],
              child: Text(
                p['title'],
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
            ),
        ],
        decoration: const InputDecoration(labelText: 'Prova'),
        items: [
          const DropdownMenuItem(value: 'all', child: Text('Todas as provas')),
          for (final p in papers)
            DropdownMenuItem(
              value: p['id'],
              child: Text(
                p['title'],
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ),
        ],
        onChanged: (v) => setState(() => paper = v ?? 'all'),
      ),
      const SizedBox(height: 20),
      frequency(
        'Todos os tópicos selecionados',
        nodeOccurrence(group, data['selection_node_id'] ?? widget.node ?? ''),
      ),
      ExamComparisonChart(
        group: group,
        stat: nodeOccurrence(
          group,
          data['selection_node_id'] ?? widget.node ?? '',
        ),
        selected: paper,
        onSelect: (value) => setState(() => paper = value),
      ),
      const SizedBox(height: 16),
      TopicComparisonChart(values: examTopicValues(topics, group, paper)),
      if (topics.length > 1 && papers.length > 1) ...[
        const SizedBox(height: 16),
        TopicExamHeatmap(
          topics: topics,
          group: group,
          selected: paper,
          onSelect: (value) => setState(() => paper = value),
        ),
      ],
      const SizedBox(height: 16),
      FrequencyDifficultyChart(
        frequency: examTopicValues(topics, group, paper),
        errors: appTopicValues(topics, data['app_usage'] as Json),
      ),
      const SizedBox(height: 16),
      ExpansionTile(
        tilePadding: EdgeInsets.zero,
        title: const Text('Detalhes de todos os tópicos'),
        children: [
          for (final t in topics)
            frequency(t['title'], nodeOccurrence(group, t['node_id'])),
        ],
      ),
      const SizedBox(height: 16),
      Text(
        group['partial'] == true
            ? 'Base parcial: percentuais calculados sobre as questões já mapeadas, não sobre o total de todas as provas.'
            : 'Percentuais calculados sobre as questões mapeadas da base.',
      ),
      const SizedBox(height: 8),
      const Text(
        'Questões anuladas ficam fora. Uma questão pode abordar vários tópicos; os percentuais não somam necessariamente 100%. '
        'Ocorrência passada não é previsão da próxima prova.',
      ),
      const SizedBox(height: 20),
      Text('Provas na base', style: Theme.of(context).textTheme.titleSmall),
      for (final p in papers)
        ListTile(
          contentPadding: EdgeInsets.zero,
          title: Text(p['title']),
          subtitle: Text(
            '${p['board']} · ${p['mapped_questions']} questões mapeadas\n${p['coverage_note']}',
          ),
          onTap: () => setState(() => paper = p['id']),
        ),
    ];
  }
}
