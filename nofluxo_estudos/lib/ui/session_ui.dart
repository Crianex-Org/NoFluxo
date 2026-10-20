import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import '../data/api.dart';
import 'common.dart';
import 'reader.dart';
import 'marks.dart';
import 'rewards_ui.dart';
import 'theme.dart';

/// One slice per question; the active slice fills on [StudyMotion.state].
class SegmentedProgress extends StatelessWidget {
  const SegmentedProgress({
    super.key,
    required this.total,
    required this.done,
    this.label,
  });
  final int total, done;
  final String? label;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    return Semantics(
      label: label ?? 'Questão ${math.min(done + 1, total)} de $total',
      child: ExcludeSemantics(
        child: SizedBox(
          height: 12,
          child: Row(
            spacing: 4,
            children: [
              for (var i = 0; i < total; i++)
                Expanded(
                  child: DecoratedBox(
                    decoration: ShapeDecoration(
                      color: s.surfaceContainerHighest,
                      shape: const StadiumBorder(),
                    ),
                    child: Align(
                      alignment: Alignment.centerLeft,
                      child: TweenAnimationBuilder<double>(
                        tween: Tween(end: i < done ? 1 : 0),
                        duration: StudyMotion.state(context),
                        curve: Curves.easeOutQuint,
                        builder: (context, v, _) => FractionallySizedBox(
                          widthFactor: v,
                          heightFactor: 1,
                          child: DecoratedBox(
                            decoration: ShapeDecoration(
                              color: p.brand,
                              shape: const StadiumBorder(),
                            ),
                            // Glossy top highlight, the bar's only ornament.
                            child: Align(
                              alignment: const Alignment(0, -.45),
                              child: FractionallySizedBox(
                                widthFactor: .82,
                                heightFactor: .22,
                                child: DecoratedBox(
                                  decoration: ShapeDecoration(
                                    color: p.onBrand.withValues(alpha: .32),
                                    shape: const StadiumBorder(),
                                  ),
                                ),
                              ),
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
    );
  }
}

const praise = [
  'Mandou bem!',
  'Isso aí!',
  'Perfeito!',
  'Excelente!',
  'Muito bom!',
  'Certinho!',
];

enum FeedbackKind { idle, pending, rejected, correct, incorrect }

/// Bottom action area of a question. It replaces the old inline verdict: the
/// panel tints only after a server ACK and never covers the scrolling body.
class FeedbackPanel extends StatelessWidget {
  const FeedbackPanel({
    super.key,
    required this.kind,
    required this.action,
    this.praiseIndex = 0,
    this.correctAnswer,
    this.trailing,
  });
  final FeedbackKind kind;
  final Widget action;
  final int praiseIndex;

  /// Already formatted ("Errado", "B"); shown only when incorrect.
  final String? correctAnswer;

  /// Session reward line (e.g. XP), shown in a graded panel.
  final Widget? trailing;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final graded =
        kind == FeedbackKind.correct || kind == FeedbackKind.incorrect;
    final tint = switch (kind) {
      FeedbackKind.correct => p.successSoft,
      FeedbackKind.incorrect => p.dangerSoft,
      _ => Theme.of(context).scaffoldBackgroundColor,
    };
    final accent = kind == FeedbackKind.correct ? p.success : p.danger;
    final maxHeight = MediaQuery.sizeOf(context).height * .48;
    Widget? header;
    if (graded) {
      header = Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 12,
        children: [
          _PopIn(
            child: Icon(
              kind == FeedbackKind.correct
                  ? symbol(
                      context,
                      CupertinoIcons.checkmark_circle_fill,
                      Icons.check_circle_rounded,
                    )
                  : symbol(
                      context,
                      CupertinoIcons.xmark_circle_fill,
                      Icons.cancel_rounded,
                    ),
              color: accent,
              size: 30,
            ),
          ),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                Text(
                  kind == FeedbackKind.correct
                      ? praise[praiseIndex % praise.length]
                      : 'Vamos rever esta questão',
                  style: t.titleLarge?.copyWith(
                    color: accent,
                    fontWeight: FontWeight.w800,
                  ),
                ),
                if (kind == FeedbackKind.incorrect && correctAnswer != null)
                  Text(
                    'Resposta correta: $correctAnswer.',
                    key: const Key('correct-answer-label'),
                    style: t.titleSmall?.copyWith(color: s.onSurface),
                  ),
              ],
            ),
          ),
          ?trailing,
        ],
      );
    } else if (kind == FeedbackKind.pending) {
      header = const Notice(
        'Resposta salva. A correção ficará disponível ao sincronizar.',
      );
    } else if (kind == FeedbackKind.rejected) {
      header = const Notice(
        'A resposta foi preservada, mas não pôde ser aceita. Prepare uma nova prática.',
        error: true,
      );
    }
    final content = Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (header != null) ...[
          _SlideUp(key: ValueKey(kind), child: header),
          const SizedBox(height: 14),
        ],
        action,
      ],
    );
    return Semantics(
      liveRegion: header != null,
      child: AnimatedContainer(
        duration: StudyMotion.state(context),
        curve: Curves.easeOutQuint,
        color: tint,
        child: SafeArea(
          top: false,
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: maxHeight),
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
              // Avoid a zero-duration size controller mutating its layout when
              // accessibility text size changes beneath an open reader sheet.
              child: MediaQuery.disableAnimationsOf(context)
                  ? content
                  : AnimatedSize(
                      duration: StudyMotion.state(context),
                      curve: Curves.easeOutQuint,
                      alignment: Alignment.bottomCenter,
                      child: content,
                    ),
            ),
          ),
        ),
      ),
    );
  }
}

class _SlideUp extends StatelessWidget {
  const _SlideUp({super.key, required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: 0, end: 1),
    duration: StudyMotion.state(context),
    curve: Curves.easeOutQuint,
    builder: (context, v, child) => Opacity(
      opacity: v,
      child: Transform.translate(offset: Offset(0, (1 - v) * 16), child: child),
    ),
    child: child,
  );
}

class _PopIn extends StatelessWidget {
  const _PopIn({required this.child});
  final Widget child;
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
    tween: Tween(begin: .9, end: 1),
    duration: StudyMotion.press(context),
    curve: Curves.easeOutBack,
    builder: (context, v, child) => Transform.scale(scale: v, child: child),
    child: child,
  );
}

/// What a finished session is made of, from server ACKs only.
class SessionTally {
  const SessionTally({
    required this.total,
    required this.correct,
    required this.graded,
    required this.pending,
  });
  final int total, correct, graded, pending;
  bool get allGraded => graded == total && pending == 0;
  double get accuracy => graded == 0 ? 0 : correct / graded;

  /// 1–3 stars at 60/80/100%, only when every answer is graded and the set
  /// is long enough for a percentage to mean something.
  int get stars => !allGraded || total < 5
      ? 0
      : accuracy >= 1
      ? 3
      : accuracy >= .8
      ? 2
      : accuracy >= .6
      ? 1
      : 0;
  String get headline => !allGraded
      ? 'Atividade concluída'
      : accuracy >= 1
      ? 'Gabaritou!'
      : accuracy >= .8
      ? 'Mandou muito bem!'
      : accuracy >= .5
      ? 'Bom progresso!'
      : 'Vamos revisar juntos?';
}

/// Topic state before → after a topic session (practice/diagnostic).
String? topicChange(Json? before, Json? after) {
  if (after == null) return null;
  bool flag(Json? t, String k) => t?[k] == true;
  if (flag(after, 'mastered') && !flag(before, 'mastered')) {
    return 'Tópico dominado';
  }
  if (flag(after, 'known') && !flag(before, 'known')) {
    return 'Conhecimento prévio reconhecido';
  }
  if (flag(after, 'learned') && !flag(before, 'learned')) {
    return 'Conteúdo aprendido';
  }
  return null;
}

String recentLabel(Json? topic) {
  final attempts = (topic?['valid_attempts'] as num?)?.toInt() ?? 0;
  final correct = (topic?['last10_correct'] as num?)?.toInt() ?? 0;
  return '$correct/${math.min(attempts, 10)}';
}

/// Full-bleed purple completion. [celebrate] is true only for the mount in
/// which the learner answered the last slot; a reopened session is static.
class SessionSummary extends StatelessWidget {
  const SessionSummary({
    super.key,
    required this.tally,
    required this.celebrate,
    required this.onProgress,
    required this.onBack,
    this.before,
    this.after,
    this.reward,
    this.stars = false,
    this.extra,
    this.confetti = false,
  });
  final SessionTally tally;
  final bool celebrate, stars, confetti;

  /// Below the stats (e.g. the ofensiva mark).
  final Widget? extra;
  final VoidCallback onProgress;
  final VoidCallback? onBack;
  final Json? before, after;

  /// Gamified extras (XP tile, ofensiva), already filtered by the caller.
  final List<Widget>? reward;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final animate = celebrate && !MediaQuery.disableAnimationsOf(context);
    final change = topicChange(before, after);
    return Scaffold(
      backgroundColor: p.brandHeroEnd,
      appBar: AppBar(
        title: const Text(''),
        automaticallyImplyLeading: false,
        backgroundColor: p.brandHeroStart.withValues(alpha: 0),
        surfaceTintColor: p.brandHeroStart.withValues(alpha: 0),
        foregroundColor: p.onBrand,
        systemOverlayStyle: SystemUiOverlayStyle.light,
      ),
      extendBodyBehindAppBar: true,
      body: DecoratedBox(
        decoration: BoxDecoration(gradient: p.hero),
        child: Stack(
          children: [
            SafeArea(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(24, 32, 24, 24),
                children: [
                  Center(
                    child: _Entrance(
                      animate: animate,
                      child: _Badge(perfect: tally.stars == 3),
                    ),
                  ),
                  if (stars && tally.stars > 0) ...[
                    const SizedBox(height: 16),
                    _Stars(count: tally.stars, animate: animate),
                  ],
                  const SizedBox(height: 20),
                  Semantics(
                    liveRegion: celebrate,
                    header: true,
                    child: Text(
                      tally.headline,
                      textAlign: TextAlign.center,
                      style: t.headlineMedium?.copyWith(
                        color: p.onBrand,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  Text(
                    tally.pending > 0
                        ? '${tally.pending} ${tally.pending == 1 ? 'resposta aguarda' : 'respostas aguardam'} correção ao sincronizar.'
                        : 'Suas respostas foram corrigidas.',
                    textAlign: TextAlign.center,
                    style: t.bodyLarge?.copyWith(color: p.onBrandMuted),
                  ),
                  const SizedBox(height: 28),
                  Row(
                    spacing: 12,
                    children: [
                      Expanded(
                        child: _StatTile(
                          label: 'Acertos',
                          value: tally.correct,
                          suffix: ' de ${tally.graded}',
                          animate: animate,
                          icon: symbol(
                            context,
                            CupertinoIcons.checkmark_seal_fill,
                            Icons.verified_rounded,
                          ),
                        ),
                      ),
                      if (tally.graded > 0)
                        Expanded(
                          child: _StatTile(
                            label: 'Precisão',
                            value: (tally.accuracy * 100).round(),
                            suffix: '%',
                            animate: animate,
                            delay: 1,
                            icon: symbol(
                              context,
                              CupertinoIcons.scope,
                              Icons.track_changes_rounded,
                            ),
                          ),
                        ),
                      ...?reward,
                    ],
                  ),
                  if (after != null) ...[
                    const SizedBox(height: 16),
                    _TopicCard(before: before, after: after!, change: change),
                  ],
                  if (extra != null) ...[const SizedBox(height: 16), extra!],
                  const SizedBox(height: 32),
                  ChunkyButton(
                    buttonKey: const Key('session-done'),
                    tone: ChunkyTone.onBrand,
                    onPressed: onProgress,
                    child: const Text('Ver meu progresso'),
                  ),
                  if (onBack != null) ...[
                    const SizedBox(height: 4),
                    TextButton(
                      style: TextButton.styleFrom(
                        foregroundColor: p.onBrand,
                        minimumSize: const Size(48, 48),
                      ),
                      onPressed: onBack,
                      child: const Text('Voltar'),
                    ),
                  ],
                ],
              ),
            ),
            if (confetti && celebrate)
              const Positioned.fill(child: ConfettiBurst()),
          ],
        ),
      ),
    );
  }
}

class _Entrance extends StatelessWidget {
  const _Entrance({required this.animate, required this.child});
  final bool animate;
  final Widget child;
  @override
  Widget build(BuildContext context) => !animate
      ? child
      : TweenAnimationBuilder<double>(
          tween: Tween(begin: 0, end: 1),
          duration: const Duration(milliseconds: 500),
          curve: Curves.easeOutBack,
          builder: (context, v, child) => Opacity(
            opacity: v.clamp(0, 1),
            child: Transform.scale(scale: .6 + .4 * v, child: child),
          ),
          child: child,
        );
}

class _Badge extends StatelessWidget {
  const _Badge({required this.perfect});
  final bool perfect;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return ExcludeSemantics(
      child: Container(
        width: 112,
        height: 112,
        decoration: ShapeDecoration(
          color: p.onBrand.withValues(alpha: .14),
          shape: CircleBorder(
            side: BorderSide(
              color: perfect ? p.xpOnBrand : p.onBrand.withValues(alpha: .4),
              width: 3,
            ),
          ),
        ),
        alignment: Alignment.center,
        child: Container(
          width: 80,
          height: 80,
          decoration: ShapeDecoration(
            color: p.onBrand,
            shape: const CircleBorder(),
          ),
          alignment: Alignment.center,
          child: Icon(
            symbol(context, CupertinoIcons.checkmark_alt, Icons.check_rounded),
            size: 44,
            color: p.brandDeep,
          ),
        ),
      ),
    );
  }
}

class _Stars extends StatelessWidget {
  const _Stars({required this.count, required this.animate});
  final int count;
  final bool animate;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return Semantics(
      label: '$count de 3 estrelas',
      child: ExcludeSemantics(
        child: Row(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 8,
          children: [
            for (var i = 0; i < 3; i++)
              _DelayedPop(
                animate: animate,
                delay: Duration(milliseconds: 350 + 150 * i),
                child: Icon(
                  symbol(context, CupertinoIcons.star_fill, Icons.star_rounded),
                  size: i == 1 ? 40 : 32,
                  color: i < count
                      ? p.xpOnBrand
                      : p.onBrand.withValues(alpha: .28),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _DelayedPop extends StatefulWidget {
  const _DelayedPop({
    required this.animate,
    required this.delay,
    required this.child,
  });
  final bool animate;
  final Duration delay;
  final Widget child;
  @override
  State<_DelayedPop> createState() => _DelayedPopState();
}

class _DelayedPopState extends State<_DelayedPop>
    with SingleTickerProviderStateMixin {
  // The stagger delay lives in the curve's interval: no timers to outlive us.
  late final controller = AnimationController(
    vsync: this,
    duration: widget.delay + const Duration(milliseconds: 300),
  );
  @override
  void initState() {
    super.initState();
    if (!widget.animate) {
      controller.value = 1;
    } else {
      controller.forward();
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => ScaleTransition(
    scale: CurvedAnimation(
      parent: controller,
      curve: Interval(
        widget.delay.inMilliseconds / (widget.delay.inMilliseconds + 300),
        1,
        curve: Curves.easeOutBack,
      ),
    ),
    child: widget.child,
  );
}

class _StatTile extends StatelessWidget {
  const _StatTile({
    required this.label,
    required this.value,
    required this.icon,
    required this.animate,
    this.suffix = '',
    this.delay = 0,
  });
  final String label, suffix;
  final int value, delay;
  final IconData icon;
  final bool animate;
  @override
  Widget build(BuildContext context) => BrandStatTile(
    label: label,
    icon: icon,
    value: value,
    suffix: suffix,
    animate: animate,
    delay: delay,
  );
}

/// Translucent tile on purple used by completion and heroes. Counts up once.
class BrandStatTile extends StatelessWidget {
  const BrandStatTile({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    this.animate = false,
    this.suffix = '',
    this.delay = 0,
    this.iconColor,
    this.prefix = '',
    this.mark,
  });

  /// A drawn mark replacing [icon] (XP).
  final Widget? mark;
  final String label, suffix, prefix;
  final int value, delay;
  final IconData icon;
  final bool animate;
  final Color? iconColor;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final number = t.headlineSmall?.copyWith(
      color: p.onBrand,
      fontWeight: FontWeight.w800,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    return Semantics(
      label: '$label: $value$suffix',
      child: ExcludeSemantics(
        child: DecoratedBox(
          decoration: ShapeDecoration(
            color: p.brandDeep.withValues(alpha: .55),
            shape: RoundedSuperellipseBorder(
              borderRadius: BorderRadius.circular(16),
              side: BorderSide(color: p.onBrand.withValues(alpha: .18)),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 6,
              children: [
                Row(
                  spacing: 6,
                  children: [
                    mark ??
                        Icon(
                          icon,
                          size: 18,
                          color: iconColor ?? p.onBrandMuted,
                        ),
                    Flexible(
                      child: Text(
                        label,
                        style: t.labelMedium?.copyWith(color: p.onBrandMuted),
                      ),
                    ),
                  ],
                ),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: animate
                      ? TweenAnimationBuilder<double>(
                          tween: Tween(begin: 0, end: value.toDouble()),
                          duration: Duration(milliseconds: 600 + 120 * delay),
                          curve: Curves.easeOutCubic,
                          builder: (context, v, _) =>
                              Text('$prefix${v.round()}$suffix', style: number),
                        )
                      : Text('$prefix$value$suffix', style: number),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _TopicCard extends StatelessWidget {
  const _TopicCard({required this.before, required this.after, this.change});
  final Json? before;
  final Json after;
  final String? change;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final mastered = change == 'Tópico dominado';
    return DecoratedBox(
      decoration: ShapeDecoration(
        color: p.onBrand,
        shape: RoundedSuperellipseBorder(
          borderRadius: BorderRadius.circular(16),
          side: mastered
              ? BorderSide(color: p.xpOnBrand, width: 2)
              : BorderSide.none,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          spacing: 14,
          children: [
            Icon(
              mastered
                  ? symbol(
                      context,
                      CupertinoIcons.checkmark_seal_fill,
                      Icons.verified_rounded,
                    )
                  : symbol(
                      context,
                      CupertinoIcons.chart_bar_alt_fill,
                      Icons.insights_rounded,
                    ),
              color: mastered ? p.xpInk : p.brandDeep,
              size: 30,
            ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text(
                    change ?? (after['title'] ?? 'Este conteúdo').toString(),
                    style: t.titleMedium?.copyWith(color: p.brandDeep),
                  ),
                  Text(
                    before == null
                        ? 'Acertos recentes: ${recentLabel(after)}'
                        : 'Acertos recentes: ${recentLabel(before)} → ${recentLabel(after)}',
                    style: t.bodyMedium?.copyWith(
                      color: p.brandDeep,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// The question body with no verdict UI; verdicts live in [FeedbackPanel].
class QuestionStem extends StatelessWidget {
  const QuestionStem({super.key, required this.stem, required this.section});
  final String stem, section;
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 20),
    child: RichStudyText(
      stem,
      section: section,
      style: Theme.of(context).textTheme.bodyLarge?.copyWith(fontSize: 18),
    ),
  );
}

/// Session XP in the top bar; the number swaps with a short roll.
class SessionXpCounter extends StatelessWidget {
  const SessionXpCounter({super.key, required this.xp});
  final int xp;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return Semantics(
      label: '$xp XP nesta sessão',
      child: ExcludeSemantics(
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 2,
          children: [
            const XpMark(size: 18),
            AnimatedSwitcher(
              duration: StudyMotion.press(context),
              transitionBuilder: (child, animation) => SlideTransition(
                position: Tween(
                  begin: const Offset(0, .6),
                  end: Offset.zero,
                ).animate(animation),
                child: FadeTransition(opacity: animation, child: child),
              ),
              child: Text(
                '$xp',
                key: ValueKey(xp),
                style: Theme.of(context).textTheme.titleSmall?.copyWith(
                  color: p.xpInk,
                  fontWeight: FontWeight.w800,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// "+10 XP" next to the praise of a correct answer.
class XpChip extends StatelessWidget {
  const XpChip({super.key, required this.xp});
  final int xp;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return DecoratedBox(
      decoration: ShapeDecoration(
        color: Theme.of(context).colorScheme.surface,
        shape: StadiumBorder(side: BorderSide(color: p.lipNeutral)),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          spacing: 2,
          children: [
            const XpMark(size: 14),
            Text(
              '+$xp XP',
              style: Theme.of(context).textTheme.labelLarge?.copyWith(
                color: p.xpInk,
                fontWeight: FontWeight.w800,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// "SEQUÊNCIA ×N" from 3 consecutive correct answers; at 5 and 10 it stamps
/// in once (scale + tilt), staying in the top area, never over the text.
class ComboBadge extends StatelessWidget {
  const ComboBadge({
    super.key,
    required this.count,
    this.stamp = true,
    this.onStamped,
  });
  final int count;

  /// False once this count's stamp played (remounts stay still).
  final bool stamp;
  final VoidCallback? onStamped;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final milestone = count == 5 || count == 10;
    final badge = DecoratedBox(
      decoration: ShapeDecoration(
        color: p.brandSoft,
        shape: StadiumBorder(
          side: BorderSide(color: milestone ? p.xp : p.brand, width: 1.5),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        child: Text(
          'SEQUÊNCIA ×$count',
          style: Theme.of(context).textTheme.labelMedium?.copyWith(
            color: p.brandInk,
            fontWeight: FontWeight.w800,
            letterSpacing: .6,
          ),
        ),
      ),
    );
    if (!milestone || !stamp || MediaQuery.disableAnimationsOf(context)) {
      return Semantics(label: '$count acertos seguidos', child: badge);
    }
    onStamped?.call();
    return Semantics(
      label: '$count acertos seguidos',
      child: TweenAnimationBuilder<double>(
        key: ValueKey(count),
        tween: Tween(begin: 0, end: 1),
        duration: const Duration(milliseconds: 600),
        curve: Curves.easeOutBack,
        builder: (context, v, child) => Transform.rotate(
          angle: (1 - v) * -.14,
          child: Transform.scale(scale: .6 + .4 * v, child: child),
        ),
        child: badge,
      ),
    );
  }
}
