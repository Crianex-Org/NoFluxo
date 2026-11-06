import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import '../data/explanation.dart';
import 'common.dart';
import 'reader.dart';
import 'theme.dart';

/// Only constructed from acknowledged answers, never from question downloads.
class AnswerExplanationData {
  AnswerExplanationData({
    required Json question,
    required Json acknowledgment,
    this.selectedAnswer,
    this.section = 'practice',
  }) : question = Map.unmodifiable(question),
       acknowledgment = Map.unmodifiable(acknowledgment);

  final Json question;
  final Json acknowledgment;
  final Object? selectedAnswer;
  final String section;
  bool get available => acknowledgment['correct'] is bool;
  String get solution => acknowledgment['explanation'] is String
      ? acknowledgment['explanation'] as String
      : '';

  List<Json> get options {
    if (question['format'] == 'CE') {
      return const [
        {'id': true, 'text': 'Certo'},
        {'id': false, 'text': 'Errado'},
      ];
    }
    return [
      for (final option
          in (question['options'] is List
              ? question['options'] as List
              : const []))
        if (option is Map && option['id'] is String && option['text'] is String)
          {'id': option['id'], 'text': option['text']},
    ];
  }

  String? optionExplanation(Object id) {
    if (id == acknowledgment['correct_answer']) return solution;
    final explanations = acknowledgment['distractor_explanations'];
    final text = explanations is Map ? explanations[id] : null;
    return text is String && text.trim().isNotEmpty ? text : null;
  }
}

/// Keeps rapid taps from stacking drawers; dismissed without advancing a quiz.
class AnswerExplanationButton extends StatefulWidget {
  const AnswerExplanationButton({
    super.key,
    required this.data,
    this.load,
    this.buttonKey = const Key('open-explanation'),
  });
  final AnswerExplanationData data;
  final Future<AnswerExplanationData> Function()? load;
  final Key buttonKey;
  @override
  State<AnswerExplanationButton> createState() =>
      _AnswerExplanationButtonState();
}

class _AnswerExplanationButtonState extends State<AnswerExplanationButton> {
  bool opening = false;
  Future<void> open() async {
    if (opening || !widget.data.available) return;
    setState(() => opening = true);
    try {
      final data = widget.load == null ? widget.data : await widget.load!();
      if (!mounted) return;
      await showModalBottomSheet<void>(
        context: context,
        useRootNavigator: true,
        isScrollControlled: true,
        useSafeArea: true,
        showDragHandle: true,
        builder: (context) {
          final theme = Theme.of(context);
          return Theme(
            data: theme.copyWith(
              scaffoldBackgroundColor:
                  theme.bottomSheetTheme.backgroundColor ??
                  theme.colorScheme.surfaceContainerLow,
            ),
            child: ExplanationDrawer(data: data),
          );
        },
      );
    } catch (error) {
      if (mounted) {
        ScaffoldMessenger.of(
          context,
        ).showSnackBar(SnackBar(content: Text(friendlyError(error))));
      }
    } finally {
      if (mounted) setState(() => opening = false);
    }
  }

  @override
  Widget build(BuildContext context) => TextButton.icon(
    key: widget.buttonKey,
    onPressed: opening || !widget.data.available ? null : open,
    icon: Icon(symbol(context, CupertinoIcons.book, Icons.menu_book)),
    label: const Text('Ver explicação'),
    style: TextButton.styleFrom(minimumSize: const Size(48, 48)),
  );
}

class ExplanationDrawer extends StatefulWidget {
  const ExplanationDrawer({super.key, required this.data});
  final AnswerExplanationData data;
  @override
  State<ExplanationDrawer> createState() => _ExplanationDrawerState();
}

class _ExplanationDrawerState extends State<ExplanationDrawer> {
  bool alternatives = false;
  Object? option;
  final positions = <String, int>{};
  final reveal = ValueNotifier(0);
  ScrollController? scroll;
  String get selection => alternatives ? 'option-$option' : 'solution';
  int get position => positions[selection] ?? 0;
  List<Json> get options => widget.data.options;
  String? get source => alternatives
      ? widget.data.optionExplanation(option!)
      : widget.data.solution;
  ExplanationDocument get document => ExplanationDocument.parse(source ?? '');

  @override
  void initState() {
    super.initState();
    final chosen = widget.data.selectedAnswer;
    option = options.any((o) => o['id'] == chosen)
        ? chosen
        : options.firstOrNull?['id'];
  }

  @override
  void dispose() {
    reveal.dispose();
    super.dispose();
  }

  void change(VoidCallback action) {
    setState(action);
    if (scroll?.hasClients == true) scroll!.jumpTo(0);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final p = StudyPalette.of(context);
    final doc = document;
    final index = position.clamp(
      0,
      doc.steps.isEmpty ? 0 : doc.steps.length - 1,
    );
    final currentOption = alternatives
        ? options.firstWhere((o) => o['id'] == option)
        : null;
    final correct = option == widget.data.acknowledgment['correct_answer'];
    final selected = option == widget.data.selectedAnswer;
    return DraggableScrollableSheet(
      initialChildSize: .9,
      minChildSize: .55,
      maxChildSize: .96,
      expand: false,
      builder: (context, controller) {
        scroll = controller;
        return Column(
          key: const Key('explanation-drawer'),
          children: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Row(
                children: [
                  Expanded(
                    child: Text(
                      'Explicação',
                      style: theme.textTheme.titleLarge,
                    ),
                  ),
                  IconButton(
                    key: const Key('close-explanation'),
                    tooltip: 'Fechar explicação',
                    onPressed: () => Navigator.of(context).pop(),
                    icon: Icon(
                      symbol(context, CupertinoIcons.xmark, Icons.close),
                    ),
                  ),
                ],
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 4, 24, 16),
              child: _ExplanationPagination(
                index: index,
                total: doc.steps.length,
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                key: const Key('explanation-scroll'),
                controller: controller,
                padding: const EdgeInsets.fromLTRB(24, 0, 24, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (options.length > 1)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 16),
                        child: SizedBox(
                          width: double.infinity,
                          child:
                              Theme.of(context).platform == TargetPlatform.iOS
                              ? CupertinoSlidingSegmentedControl<bool>(
                                  key: ValueKey(
                                    'explanation-segment-${theme.brightness}/${MediaQuery.textScalerOf(context).scale(1)}',
                                  ),
                                  groupValue: alternatives,
                                  children: const {
                                    false: Padding(
                                      padding: EdgeInsets.symmetric(
                                        vertical: 10,
                                      ),
                                      child: Text('Resolução'),
                                    ),
                                    true: Padding(
                                      padding: EdgeInsets.symmetric(
                                        vertical: 10,
                                      ),
                                      child: Text('Alternativas'),
                                    ),
                                  },
                                  onValueChanged: (value) {
                                    if (value != null) {
                                      change(() => alternatives = value);
                                    }
                                  },
                                )
                              : SegmentedButton<bool>(
                                  segments: const [
                                    ButtonSegment(
                                      value: false,
                                      label: Text('Resolução'),
                                    ),
                                    ButtonSegment(
                                      value: true,
                                      label: Text('Alternativas'),
                                    ),
                                  ],
                                  selected: {alternatives},
                                  showSelectedIcon: false,
                                  onSelectionChanged: (value) =>
                                      change(() => alternatives = value.single),
                                ),
                        ),
                      ),
                    if (doc.isStructured || doc.steps.isNotEmpty)
                      Align(
                        alignment: Alignment.center,
                        child: TextButton(
                          key: const Key('reveal-explanation'),
                          onPressed: () => reveal.value++,
                          child: const Text('Mostrar tudo neste passo'),
                        ),
                      ),
                    if (alternatives) ...[
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        children: [
                          for (final o in options)
                            SizedBox(
                              width: o['id'] is bool ? 104 : 48,
                              child: OutlinedButton(
                                key: Key('explain-option-${o['id']}'),
                                onPressed: () => change(() => option = o['id']),
                                style: OutlinedButton.styleFrom(
                                  padding: EdgeInsets.zero,
                                  minimumSize: const Size(48, 48),
                                  foregroundColor: option == o['id']
                                      ? theme.colorScheme.onPrimary
                                      : theme.colorScheme.onSurface,
                                  backgroundColor: option == o['id']
                                      ? theme.colorScheme.primary
                                      : theme.colorScheme.surface,
                                ),
                                child: Text(
                                  o['id'] is bool
                                      ? o['text'] as String
                                      : o['id'] as String,
                                ),
                              ),
                            ),
                        ],
                      ),
                      const SizedBox(height: 20),
                      Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 8,
                        children: [
                          Icon(
                            correct
                                ? symbol(
                                    context,
                                    CupertinoIcons.checkmark_circle_fill,
                                    Icons.check_circle,
                                  )
                                : symbol(
                                    context,
                                    CupertinoIcons.xmark_circle,
                                    Icons.cancel_outlined,
                                  ),
                            color: correct ? p.success : p.danger,
                            size: 20,
                          ),
                          Expanded(
                            child: Text(
                              '${option is bool ? currentOption!['text'] : 'Alternativa $option'} · ${correct ? 'Correta' : 'Incorreta'}${selected ? ' · Sua resposta' : ''}',
                              style: theme.textTheme.labelLarge,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 12),
                      RichStudyText(
                        currentOption!['text'],
                        section: widget.data.section,
                        renderMarkdown: true,
                      ),
                      const SizedBox(height: 24),
                    ],
                    if (doc.isEmpty)
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            alternatives
                                ? 'Esta alternativa ainda não tem uma explicação individual.'
                                : 'A explicação não está disponível neste aparelho.',
                            style: theme.textTheme.bodyLarge,
                          ),
                          const SizedBox(height: 12),
                          if (alternatives)
                            TextButton(
                              onPressed: () =>
                                  change(() => alternatives = false),
                              child: const Text('Consultar a resolução'),
                            ),
                        ],
                      )
                    else
                      KeyedSubtree(
                        key: ValueKey('$selection/$index'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            for (final block in doc.steps[index].blocks) ...[
                              if (block.isConcept)
                                _ConceptBlock(
                                  block: block,
                                  reveal: reveal,
                                  section: widget.data.section,
                                )
                              else
                                RichStudyText(
                                  block.body,
                                  section: widget.data.section,
                                  renderMarkdown: true,
                                  animateWriting: true,
                                  revealSignal: reveal,
                                ),
                              const SizedBox(height: 20),
                            ],
                          ],
                        ),
                      ),
                    if (widget.data.question['stem'] is String)
                      ExpansionTile(
                        key: ValueKey('explanation-context-$selection'),
                        tilePadding: EdgeInsets.zero,
                        title: const Text('Rever enunciado'),
                        children: [
                          RichStudyText(
                            widget.data.question['stem'],
                            section: widget.data.section,
                            renderMarkdown: true,
                          ),
                          const SizedBox(height: 16),
                        ],
                      ),
                  ],
                ),
              ),
            ),
            DecoratedBox(
              key: const Key('explanation-footer'),
              decoration: BoxDecoration(
                color: theme.scaffoldBackgroundColor,
                border: Border(
                  top: BorderSide(color: theme.colorScheme.outlineVariant),
                ),
              ),
              child: SafeArea(
                top: false,
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    maxHeight: MediaQuery.sizeOf(context).height * .30,
                  ),
                  child: SingleChildScrollView(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 12),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          Row(
                            spacing: 12,
                            children: [
                              IconButton.outlined(
                                key: const Key('explanation-previous'),
                                tooltip: 'Passo anterior',
                                onPressed: index > 0
                                    ? () => change(
                                        () => positions[selection] = index - 1,
                                      )
                                    : null,
                                style: IconButton.styleFrom(
                                  minimumSize: const Size(48, 48),
                                ),
                                icon: Icon(
                                  symbol(
                                    context,
                                    CupertinoIcons.arrow_left,
                                    Icons.arrow_back,
                                  ),
                                ),
                              ),
                              Expanded(
                                child: FilledButton.icon(
                                  key: const Key('explanation-next'),
                                  onPressed: index + 1 < doc.steps.length
                                      ? () => change(
                                          () =>
                                              positions[selection] = index + 1,
                                        )
                                      : () => Navigator.of(context).pop(),
                                  iconAlignment: IconAlignment.end,
                                  icon: Icon(
                                    index + 1 < doc.steps.length
                                        ? symbol(
                                            context,
                                            CupertinoIcons.arrow_right,
                                            Icons.arrow_forward,
                                          )
                                        : symbol(
                                            context,
                                            CupertinoIcons.checkmark,
                                            Icons.check,
                                          ),
                                  ),
                                  label: Text(
                                    index + 1 < doc.steps.length
                                        ? 'Próximo passo'
                                        : 'Fechar explicação',
                                  ),
                                  style: FilledButton.styleFrom(
                                    minimumSize: const Size(48, 48),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _ExplanationPagination extends StatelessWidget {
  const _ExplanationPagination({required this.index, required this.total});
  final int index, total;
  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 8,
    children: [
      Text(
        total == 0 ? 'Explicação' : 'Passo ${index + 1} de $total',
        key: const Key('explanation-page-indicator'),
        style: Theme.of(context).textTheme.labelMedium?.copyWith(
          color: Theme.of(context).colorScheme.onSurfaceVariant,
        ),
      ),
      Semantics(
        label: total == 0
            ? 'Sem passos disponíveis'
            : 'Passo ${index + 1} de $total',
        child: total <= 8
            ? Row(
                spacing: 6,
                children: [
                  for (var i = 0; i < total; i++)
                    Expanded(
                      child: DecoratedBox(
                        decoration: ShapeDecoration(
                          color: i <= index
                              ? Theme.of(context).colorScheme.primary
                              : Theme.of(
                                  context,
                                ).colorScheme.surfaceContainerHighest,
                          shape: const StadiumBorder(),
                        ),
                        child: const SizedBox(height: 4),
                      ),
                    ),
                ],
              )
            : LinearProgressIndicator(value: (index + 1) / total),
      ),
    ],
  );
}

class _ConceptBlock extends StatelessWidget {
  const _ConceptBlock({
    required this.block,
    required this.reveal,
    required this.section,
  });
  final String section;
  final ExplanationBlock block;
  final ValueNotifier<int> reveal;
  @override
  Widget build(BuildContext context) {
    final background = Theme.of(context).colorScheme.primaryContainer;
    return RichStudyText(
      '### ${block.title!}\n\n${block.body}',
      key: const Key('explanation-concept'),
      section: section,
      renderMarkdown: true,
      panelBackgroundColor: background,
      animateWriting: true,
      revealSignal: reveal,
    );
  }
}
