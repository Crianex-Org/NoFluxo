import 'dart:math' as math;
import 'dart:ui' show lerpDouble;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import 'common.dart';
import 'theme.dart';

const examSections = {
  'basic': 'Conhecimentos básicos',
  'complementary': 'Conhecimentos complementares',
  'specific': 'Conhecimentos específicos',
};

String examClock(Duration d) =>
    '${d.inHours.toString().padLeft(2, '0')}:${(d.inMinutes % 60).toString().padLeft(2, '0')}:${(d.inSeconds % 60).toString().padLeft(2, '0')}';

/// Pinned simulado header. Expanded it is a purple hero with the big clock and
/// the answered bar; scrolled (or on a question change) it folds into one row:
/// close · clock pill · n/N · index icon. Everything interpolates from the
/// fold fraction, so the clock is one widget that travels and shrinks.
class ExamHeaderDelegate extends SliverPersistentHeaderDelegate {
  ExamHeaderDelegate({
    required this.top,
    required this.remaining,
    required this.position,
    required this.total,
    required this.answered,
    required this.onClose,
    required this.onIndex,
    this.indexEnabled = true,
  });
  final double top;
  final Duration remaining;
  final int position, total, answered;
  final VoidCallback onClose, onIndex;
  final bool indexEnabled;

  static const bar = 56.0;
  static const hero = 150.0;
  @override
  double get minExtent => top + bar;
  @override
  double get maxExtent => top + bar + hero;

  @override
  Widget build(BuildContext context, double shrinkOffset, bool overlaps) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final f = (shrinkOffset / (maxExtent - minExtent)).clamp(0.0, 1.0);
    final ease = Curves.easeInOutCubic.transform(f);
    final low = remaining > Duration.zero && remaining.inMinutes < 15;
    final ended = remaining == Duration.zero;
    final clockColor = low ? p.xpOnBrand : p.onBrand;
    final width = MediaQuery.sizeOf(context).width;
    final current = math.min(position + 1, total);
    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3,
      child: DecoratedBox(
        decoration: ShapeDecoration(
          gradient: p.hero,
          shadows: [
            BoxShadow(
              color: p.brandDeep.withValues(alpha: .25 * ease),
              blurRadius: 12,
              offset: const Offset(0, 4),
            ),
          ],
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.vertical(
              bottom: Radius.circular(lerpDouble(28, 18, ease)!),
            ),
          ),
        ),
        child: Stack(
          fit: StackFit.expand,
          children: [
            // Expanded-only details fade and lift away as the header folds.
            Positioned(
              left: 24,
              right: 24,
              top: top + bar - 6 - 20 * ease,
              child: Opacity(
                opacity: (1 - f * 1.6).clamp(0.0, 1.0),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'SIMULADO CGU · $total ITENS',
                      style: t.labelMedium?.copyWith(
                        color: p.onBrandMuted,
                        letterSpacing: 1.2,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 62),
                    Text(
                      ended
                          ? 'Prazo encerrado. Encerre para ver o resultado.'
                          : 'O prazo continua fora do app.',
                      style: t.bodyMedium?.copyWith(color: p.onBrandMuted),
                    ),
                    const SizedBox(height: 10),
                    _AnsweredBar(answered: answered, total: total),
                  ],
                ),
              ),
            ),
            // The clock: one widget travelling from the hero into a pill.
            Positioned(
              left: lerpDouble(20, (width - 128) / 2 - 34, ease),
              top: lerpDouble(top + bar + 14, top + 12, ease),
              child: Semantics(
                label: ended
                    ? 'Prazo encerrado'
                    : 'Tempo restante ${examClock(remaining)}',
                liveRegion: false,
                child: ExcludeSemantics(
                  child: DecoratedBox(
                    decoration: ShapeDecoration(
                      color: p.brandDeep.withValues(alpha: .55 * ease),
                      shape: const StadiumBorder(),
                    ),
                    child: Padding(
                      padding: EdgeInsets.symmetric(
                        horizontal: 12 * ease + 4,
                        vertical: 6 * ease,
                      ),
                      child: _PulsingClock(
                        remaining: remaining,
                        pulse:
                            remaining > Duration.zero &&
                            remaining.inMinutes < 5,
                        child: Text(
                          examClock(remaining),
                          key: const Key('exam-clock'),
                          style: TextStyle(
                            color: clockColor,
                            fontSize: lerpDouble(46, 17, ease),
                            fontWeight: FontWeight.w800,
                            letterSpacing: lerpDouble(-1, 0, ease),
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
            // "n/N" joins the clock pill once folded.
            Positioned(
              left: (width - 128) / 2 + 104,
              top: top + 18,
              child: Opacity(
                opacity: ((f - .55) / .45).clamp(0.0, 1.0),
                child: Text(
                  '$current/$total',
                  // Same size and line metrics as the folded clock, so the
                  // two sit on one line; only the color is quieter.
                  style: TextStyle(
                    color: p.onBrandMuted,
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              ),
            ),
            Positioned(
              left: 4,
              top: top + 4,
              child: IconButton(
                tooltip: 'Fechar',
                color: p.onBrand,
                onPressed: onClose,
                icon: Icon(
                  symbol(context, CupertinoIcons.xmark, Icons.close_rounded),
                ),
              ),
            ),
            Positioned(
              right: 4,
              top: top + 4,
              child: IconButton(
                key: const Key('exam-index'),
                tooltip: 'Ir para uma questão',
                color: p.onBrand,
                onPressed: indexEnabled ? onIndex : null,
                icon: Icon(
                  symbol(
                    context,
                    CupertinoIcons.square_grid_2x2,
                    Icons.grid_view_rounded,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  bool shouldRebuild(ExamHeaderDelegate old) =>
      old.remaining != remaining ||
      old.position != position ||
      old.answered != answered ||
      old.total != total ||
      old.top != top ||
      old.indexEnabled != indexEnabled;
}

class _AnsweredBar extends StatelessWidget {
  const _AnsweredBar({required this.answered, required this.total});
  final int answered, total;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final value = total == 0 ? 0.0 : answered / total;
    final still = MediaQuery.disableAnimationsOf(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 6,
      children: [
        ClipRRect(
          borderRadius: BorderRadius.circular(6),
          child: TweenAnimationBuilder<double>(
            tween: Tween(end: value),
            duration: still ? Duration.zero : const Duration(milliseconds: 420),
            curve: Curves.easeOutCubic,
            builder: (context, v, _) => LinearProgressIndicator(
              value: v,
              minHeight: 8,
              color: p.xpOnBrand,
              backgroundColor: p.onBrand.withValues(alpha: .22),
            ),
          ),
        ),
        Text(
          '$answered respondidas · ${total - answered} em branco',
          style: t.labelMedium?.copyWith(color: p.onBrandMuted),
        ),
      ],
    );
  }
}

/// Last five minutes: the clock beats once per second (instant when Reduce
/// Motion is on).
class _PulsingClock extends StatelessWidget {
  const _PulsingClock({
    required this.remaining,
    required this.pulse,
    required this.child,
  });
  final Duration remaining;
  final bool pulse;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    if (!pulse || MediaQuery.disableAnimationsOf(context)) return child;
    return TweenAnimationBuilder<double>(
      key: ValueKey(remaining.inSeconds),
      tween: Tween(begin: 1.08, end: 1),
      duration: const Duration(milliseconds: 420),
      curve: Curves.easeOutCubic,
      builder: (context, s, child) => Transform.scale(scale: s, child: child),
      child: child,
    );
  }
}

/// Index sheet: counts, legend and a grid of numbered tiles per section that
/// fades in with a short stagger. Returns the chosen position.
Future<int?> showExamIndex(
  BuildContext context, {
  required List<Json> slots,
  required int position,
}) => showModalBottomSheet<int>(
  context: context,
  showDragHandle: true,
  useSafeArea: true,
  isScrollControlled: true,
  builder: (context) => DraggableScrollableSheet(
    expand: false,
    initialChildSize: .72,
    maxChildSize: .94,
    minChildSize: .4,
    builder: (context, scroll) =>
        _ExamIndex(slots: slots, position: position, scroll: scroll),
  ),
);

class _ExamIndex extends StatelessWidget {
  const _ExamIndex({
    required this.slots,
    required this.position,
    required this.scroll,
  });
  final List<Json> slots;
  final int position;
  final ScrollController scroll;
  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    final s = Theme.of(context).colorScheme;
    final answered = slots.where((x) => x['answer'] != null).length;
    final groups = <String, List<int>>{};
    for (var i = 0; i < slots.length; i++) {
      groups.putIfAbsent(slots[i]['section'] as String? ?? '', () => []).add(i);
    }
    return ListView(
      controller: scroll,
      padding: const EdgeInsets.fromLTRB(20, 0, 20, 28),
      children: [
        Text('Questões', style: t.titleLarge),
        const SizedBox(height: 4),
        Text(
          '$answered respondidas · ${slots.length - answered} em branco',
          style: t.bodyMedium?.copyWith(color: s.onSurfaceVariant),
        ),
        const SizedBox(height: 12),
        const _Legend(),
        for (final g in groups.entries) ...[
          if (examSections[g.key] != null)
            Padding(
              padding: const EdgeInsets.only(top: 18, bottom: 10),
              child: Text(examSections[g.key]!, style: t.titleSmall),
            )
          else
            const SizedBox(height: 16),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final i in g.value)
                _IndexTile(
                  index: i,
                  answered: slots[i]['answer'] != null,
                  current: i == position,
                  delay: math.min(i, 24) * 14,
                ),
            ],
          ),
        ],
      ],
    );
  }
}

class _Legend extends StatelessWidget {
  const _Legend();
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    Widget item(Color fill, Color border, String label) => Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 6,
      children: [
        Container(
          width: 14,
          height: 14,
          decoration: ShapeDecoration(
            color: fill,
            shape: RoundedSuperellipseBorder(
              borderRadius: BorderRadius.circular(4),
              side: BorderSide(color: border, width: 1.5),
            ),
          ),
        ),
        Text(label, style: t.labelMedium),
      ],
    );
    return Wrap(
      spacing: 16,
      runSpacing: 6,
      children: [
        item(p.brand, p.brand, 'Respondida'),
        item(s.surface, s.outlineVariant, 'Em branco'),
        item(s.surface, p.brand, 'Atual'),
      ],
    );
  }
}

class _IndexTile extends StatelessWidget {
  const _IndexTile({
    required this.index,
    required this.answered,
    required this.current,
    required this.delay,
  });
  final int index, delay;
  final bool answered, current;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final state = current
        ? 'atual'
        : answered
        ? 'respondida'
        : 'em branco';
    final tile = Semantics(
      button: true,
      selected: current,
      label: 'Questão ${index + 1}, $state',
      excludeSemantics: true,
      child: Material(
        color: answered ? p.brand : s.surface,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(
            color: current
                ? (answered ? p.brandDeep : p.brand)
                : answered
                ? p.brand
                : s.outlineVariant,
            width: current ? 2.5 : 1,
          ),
        ),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          key: Key('exam-jump-$index'),
          onTap: () => Navigator.pop(context, index),
          child: SizedBox.square(
            dimension: 48,
            child: Center(
              child: Text(
                '${index + 1}',
                style: t.labelLarge?.copyWith(
                  color: answered ? p.onBrand : s.onSurface,
                  fontWeight: current ? FontWeight.w900 : FontWeight.w600,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ),
          ),
        ),
      ),
    );
    if (still) return tile;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: 0, end: 1),
      duration: Duration(milliseconds: 260 + delay),
      curve: Interval(delay / (260 + delay), 1, curve: Curves.easeOutBack),
      builder: (context, v, child) => Opacity(
        opacity: v.clamp(0.0, 1.0),
        child: Transform.scale(scale: .7 + .3 * v, child: child),
      ),
      child: tile,
    );
  }
}

/// Result hero: points counting up, the objective minima badge and three
/// tiles (correct, wrong, blank). The tile texts are exact sentences.
class ExamResultHero extends StatelessWidget {
  const ExamResultHero({super.key, required this.score});
  final Json score;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final correct = (score['correct'] as num).toInt();
    final total = (score['total'] as num).toInt();
    final blank = (score['unanswered'] as num).toInt();
    final wrong = math.max(0, total - correct - blank);
    final points = score['weighted_score'] as num?;
    final max = score['max_score'] as num?;
    final met = score['objective_minima_met'] as bool?;
    Widget tile(String text) => Expanded(
      child: DecoratedBox(
        decoration: ShapeDecoration(
          color: p.onBrand.withValues(alpha: .14),
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(14),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
          child: Center(
            child: Text(
              text,
              textAlign: TextAlign.center,
              style: t.labelLarge?.copyWith(
                color: p.onBrand,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
        ),
      ),
    );
    return DecoratedBox(
      decoration: ShapeDecoration(
        gradient: p.hero,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(24),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              'RESULTADO · TREINO OBJETIVO',
              style: t.labelMedium?.copyWith(
                color: p.onBrandMuted,
                letterSpacing: 1.2,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 10),
            if (points != null)
              Semantics(
                label: '$points de $max pontos',
                child: ExcludeSemantics(
                  child: TweenAnimationBuilder<double>(
                    tween: Tween(
                      begin: still ? points.toDouble() : 0,
                      end: points.toDouble(),
                    ),
                    duration: still
                        ? Duration.zero
                        : const Duration(milliseconds: 900),
                    curve: Curves.easeOutCubic,
                    builder: (context, v, _) => Text.rich(
                      TextSpan(
                        children: [
                          TextSpan(
                            text: '${v.round()}',
                            style: t.displaySmall?.copyWith(
                              color: p.onBrand,
                              fontWeight: FontWeight.w800,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                          TextSpan(
                            text: ' / $max pontos',
                            style: t.titleMedium?.copyWith(
                              color: p.onBrandMuted,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            if (met != null) ...[
              const SizedBox(height: 10),
              DecoratedBox(
                decoration: ShapeDecoration(
                  color: met ? p.xpOnBrand : p.brandDeep,
                  shape: const StadiumBorder(),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 12,
                    vertical: 5,
                  ),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    spacing: 6,
                    children: [
                      Icon(
                        met
                            ? symbol(
                                context,
                                CupertinoIcons.checkmark_seal_fill,
                                Icons.verified_rounded,
                              )
                            : symbol(
                                context,
                                CupertinoIcons.flag,
                                Icons.flag_outlined,
                              ),
                        size: 16,
                        color: met ? p.brandDeep : p.onBrand,
                      ),
                      Flexible(
                        child: Text(
                          met
                              ? 'Mínimos da prova objetiva atingidos'
                              : 'Mínimos ainda não atingidos',
                          style: t.labelMedium?.copyWith(
                            color: met ? p.brandDeep : p.onBrand,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ],
            const SizedBox(height: 16),
            // Equal heights: every tile stretches to the tallest one.
            IntrinsicHeight(
              child: Row(
                spacing: 8,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  tile('$correct/$total acertos'),
                  tile('$wrong erros'),
                  tile('$blank omissões'),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One block of the objective exam: points against its maximum, with the
/// minimum marked on the bar.
class ExamSectionCard extends StatelessWidget {
  const ExamSectionCard({super.key, required this.section});
  final Json section;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final score = (section['score'] as num).toDouble();
    final max = ((section['max_score'] as num?) ?? 1).toDouble();
    final min = ((section['minimum'] as num?) ?? 0).toDouble();
    final met = section['minimum_met'] == true || score >= min;
    final name =
        {
          'basic': 'Básicos',
          'complementary': 'Complementares',
          'specific': 'Específicos',
        }[section['id']] ??
        '${section['id']}';
    return StudyPanel(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          // Wraps under large text instead of overflowing; full width so
          // spaceBetween can push the second item to the right edge.
          SizedBox(
            width: double.infinity,
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 12,
              runSpacing: 4,
              children: [
                Text(name, style: t.titleMedium),
                Text(
                  '${score.round()} / ${max.round()} pontos',
                  style: t.labelLarge?.copyWith(
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              ],
            ),
          ),
          LayoutBuilder(
            builder: (context, box) => TweenAnimationBuilder<double>(
              tween: Tween(
                begin: still ? (score / max).clamp(0.0, 1.0) : 0,
                end: (score / max).clamp(0.0, 1.0),
              ),
              duration: still
                  ? Duration.zero
                  : const Duration(milliseconds: 700),
              curve: Curves.easeOutCubic,
              builder: (context, v, _) => SizedBox(
                height: 14,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Positioned.fill(
                      top: 3,
                      bottom: 3,
                      child: DecoratedBox(
                        decoration: ShapeDecoration(
                          color: s.surfaceContainerHighest,
                          shape: const StadiumBorder(),
                        ),
                      ),
                    ),
                    Positioned(
                      left: 0,
                      top: 3,
                      bottom: 3,
                      width: box.maxWidth * v,
                      child: DecoratedBox(
                        decoration: ShapeDecoration(
                          color: met ? p.success : p.brand,
                          shape: const StadiumBorder(),
                        ),
                      ),
                    ),
                    // Minimum marker.
                    Positioned(
                      left: (box.maxWidth * (min / max).clamp(0.0, 1.0) - 1)
                          .clamp(0.0, box.maxWidth - 2),
                      top: 0,
                      bottom: 0,
                      width: 2,
                      child: ColoredBox(color: s.onSurface),
                    ),
                  ],
                ),
              ),
            ),
          ),
          Text(
            '${section['correct'] ?? 0} acertos · ${section['wrong'] ?? 0} erros · ${section['unanswered'] ?? 0} em branco · mínimo ${min.round()} ${met ? '✓' : '✗'}',
            style: t.bodySmall?.copyWith(color: s.onSurfaceVariant),
          ),
        ],
      ),
    );
  }
}

/// One reviewed question of a finished exam.
class ExamReviewCard extends StatelessWidget {
  const ExamReviewCard({
    super.key,
    required this.number,
    required this.question,
    required this.stem,
    required this.correctOption,
    required this.explanation,
    this.actions = const [],
  });
  final int number;
  final Json question;
  final Widget stem, explanation;
  final Widget? correctOption;
  final List<Widget> actions;

  static String state(Json q) => q['answer'] == null
      ? (q['local_answer'] != null ? 'local' : 'blank')
      : q['correct'] == true
      ? 'correct'
      : 'wrong';

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final st = state(question);
    final (label, fg, bg) = switch (st) {
      'correct' => ('Correta', p.success, p.successSoft),
      'wrong' => ('Incorreta', p.danger, p.dangerSoft),
      'local' => (
        'Sem confirmação no prazo',
        s.onSurfaceVariant,
        s.surfaceContainerHighest,
      ),
      _ => ('Não respondida', s.onSurfaceVariant, s.surfaceContainerHighest),
    };
    String show(Object? a) => a is bool ? (a ? 'Certo' : 'Errado') : '$a';
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: StudyPanel(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 10,
          children: [
            // Wraps under large text instead of overflowing; full width so
            // spaceBetween can push the second item to the right edge.
            SizedBox(
              width: double.infinity,
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 12,
                runSpacing: 4,
                children: [
                  Text('Questão $number', style: t.titleSmall),
                  DecoratedBox(
                    decoration: ShapeDecoration(
                      color: bg,
                      shape: const StadiumBorder(),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 4,
                      ),
                      child: Text(
                        label,
                        style: t.labelMedium?.copyWith(
                          color: fg,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            stem,
            if (question['answer'] != null)
              Text(
                'Sua resposta: ${show(question['answer'])}',
                style: t.bodyMedium,
              ),
            Text(
              'Gabarito: ${show(question['correct_answer'])}',
              style: t.bodyMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
            ?correctOption,
            DecoratedBox(
              decoration: ShapeDecoration(
                color: p.brandSoft,
                shape: RoundedSuperellipseBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: explanation,
              ),
            ),
            if (actions.isNotEmpty) Wrap(spacing: 4, children: actions),
          ],
        ),
      ),
    );
  }
}
