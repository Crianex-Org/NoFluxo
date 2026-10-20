import 'package:flutter/material.dart';
import '../data/api.dart';
import 'common.dart';
import 'curriculum.dart';

/// Optional preparation is a navigation choice; only server diagnostics can
/// confirm previous knowledge. Each topic has its own 10-question diagnostic.
class PreparationCard extends StatefulWidget {
  const PreparationCard({
    super.key,
    required this.preparation,
    required this.progress,
    required this.skipped,
    required this.busy,
    required this.onReview,
    required this.onSkip,
    required this.onRestore,
    required this.onDiagnose,
  });
  final OptionalPreparation preparation;
  final Map<String, Json> progress;
  final bool skipped, busy;
  final VoidCallback onReview, onSkip, onRestore;
  final void Function(Json) onDiagnose;
  @override
  State<PreparationCard> createState() => _PreparationCardState();
}

class _PreparationCardState extends State<PreparationCard> {
  bool diagnostics = false;
  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final topics = widget.preparation.topics;
    final known = topics
        .where((t) => widget.progress[t['topic_revision_id']]?['known'] == true)
        .length;
    return StudyPanel(
      key: const Key('optional-preparation'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          Text(
            'ANTES DE CÁLCULO 1 · OPCIONAL',
            style: theme.textTheme.labelLarge?.copyWith(
              color: theme.colorScheme.primary,
            ),
          ),
          Text('Pré-cálculo, no seu ritmo', style: theme.textTheme.titleLarge),
          Text(
            widget.skipped
                ? 'Você optou por seguir direto ao curso. A revisão continua disponível quando precisar.'
                : 'Retome álgebra, equações, potências e trigonometria antes de começar. Você pode revisar, testar o que já sabe ou seguir direto ao curso.',
          ),
          if (known > 0)
            Text(
              '$known de ${topics.length} tópicos com conhecimento prévio confirmado.',
              key: const Key('preparation-confirmed'),
            ),
          OutlinedButton(
            key: const Key('review-preparation'),
            onPressed: widget.busy ? null : widget.onReview,
            child: const Text('Revisar pré-cálculo'),
          ),
          OutlinedButton(
            key: const Key('test-preparation'),
            onPressed: widget.busy
                ? null
                : () => setState(() => diagnostics = !diagnostics),
            child: Text(
              diagnostics ? 'Fechar diagnósticos' : 'Testar meus conhecimentos',
            ),
          ),
          if (diagnostics) ...[
            const Text(
              'Um diagnóstico por tópico: 10 questões, com pelo menos 8 acertos para confirmar conhecimento prévio. Se não atingir a meta, revise e tente de novo. O curso permanece aberto.',
            ),
            for (final topic in topics)
              StudyTile(
                key: Key('diagnose-${topic['topic_revision_id']}'),
                title: topic['title'],
                subtitle:
                    widget.progress[topic['topic_revision_id']]?['known'] ==
                        true
                    ? 'Conhecimento prévio confirmado · refazer diagnóstico'
                    : 'Fazer diagnóstico · 10 questões',
                onTap: widget.busy ? null : () => widget.onDiagnose(topic),
              ),
          ],
          TextButton(
            key: const Key('skip-preparation'),
            onPressed: widget.busy ? null : widget.onSkip,
            child: const Text('Ir direto ao curso'),
          ),
          if (widget.skipped)
            TextButton(
              key: const Key('restore-preparation'),
              onPressed: widget.busy ? null : widget.onRestore,
              child: const Text('Incluir pré-cálculo no percurso'),
            ),
          Text(
            'Pular não registra aprendizado nem concede XP. Sua escolha fica salva nesta conta, neste aparelho.',
            style: theme.textTheme.bodySmall?.copyWith(
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}
