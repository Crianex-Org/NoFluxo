import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:go_router/go_router.dart';
import '../data/controller.dart';
import '../data/rewards.dart';
import 'common.dart';
import 'marks.dart';
import 'theme.dart';

const _weekdays = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];
String weekdayLetter(String day) =>
    _weekdays[DateTime.parse('${day}T12:00:00Z').weekday - 1];

/// Ofensiva, XP today (with the goal ring) and level, as compact pills.
class StatPills extends StatelessWidget {
  const StatPills({super.key, required this.activity, required this.goal});
  final Activity activity;
  final int goal;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final number = t.titleSmall?.copyWith(
      fontWeight: FontWeight.w800,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    Widget pill({
      required Widget lead,
      required String text,
      required Color color,
      required String label,
    }) => Semantics(
      button: true,
      label: label,
      child: ExcludeSemantics(
        child: Material(
          color: s.surface,
          shape: StadiumBorder(
            side: BorderSide(color: p.lipNeutral, width: 1.5),
          ),
          clipBehavior: Clip.antiAlias,
          child: InkWell(
            onTap: () => context.push('/streak'),
            child: ConstrainedBox(
              constraints: const BoxConstraints(minHeight: 44),
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 12),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  spacing: 6,
                  children: [
                    lead,
                    Text(text, style: number?.copyWith(color: color)),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
    final streakText = activity.streakConfirmed ? '${activity.streak}' : '–';
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      children: [
        pill(
          lead: OfensivaMark(lit: activity.todayActive),
          text: streakText,
          color: activity.todayActive ? p.streakInk : s.onSurfaceVariant,
          label: activity.streakConfirmed
              ? 'Ofensiva: ${activity.streak} ${activity.streak == 1 ? 'dia' : 'dias'}${activity.todayActive ? '' : ', estude hoje para manter'}'
              : 'Ofensiva não confirmada sem conexão',
        ),
        pill(
          lead: SizedBox.square(
            dimension: 22,
            child: Stack(
              alignment: Alignment.center,
              children: [
                GoalRing(value: activity.xpToday / goal, size: 22, stroke: 3),
                const XpMark(size: 12),
              ],
            ),
          ),
          text: '${activity.xpToday} XP',
          color: p.xpInk,
          label: 'Hoje: ${activity.xpToday} de $goal XP da meta',
        ),
        pill(
          lead: const SizedBox.shrink(),
          text: 'NÍVEL ${activity.level}',
          color: p.brandInk,
          label: 'Nível ${activity.level}, ${activity.xpTotal} XP no total',
        ),
      ],
    );
  }
}

/// Ring that animates from the last shown value, never from zero.
class GoalRing extends StatefulWidget {
  const GoalRing({
    super.key,
    required this.value,
    this.size = 64,
    this.stroke = 7,
    this.onBrand = false,
  });
  final double value, size, stroke;
  final bool onBrand;
  @override
  State<GoalRing> createState() => _GoalRingState();
}

class _GoalRingState extends State<GoalRing> {
  /// Last value shown by this ring; a new mount starts at its value.
  double? shown;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final end = widget.value.clamp(0.0, 1.0);
    final from = shown ?? end;
    shown = end;
    return TweenAnimationBuilder<double>(
      tween: Tween(begin: from.clamp(0.0, 1.0), end: end),
      duration: MediaQuery.disableAnimationsOf(context)
          ? Duration.zero
          : const Duration(milliseconds: 600),
      curve: Curves.easeOutCubic,
      builder: (context, v, _) => CustomPaint(
        size: Size.square(widget.size),
        painter: _Ring(
          value: v,
          stroke: widget.stroke,
          track: widget.onBrand
              ? p.onBrand.withValues(alpha: .22)
              : s.surfaceContainerHighest,
          fill: v >= 1
              ? (widget.onBrand ? p.xpOnBrand : p.xp)
              : (widget.onBrand ? p.onBrand : p.brand),
        ),
      ),
    );
  }
}

class _Ring extends CustomPainter {
  const _Ring({
    required this.value,
    required this.stroke,
    required this.track,
    required this.fill,
  });
  final double value, stroke;
  final Color track, fill;
  @override
  void paint(Canvas canvas, Size size) {
    final rect = (Offset.zero & size).deflate(stroke / 2);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(rect, 0, math.pi * 2, false, paint..color = track);
    if (value > 0) {
      canvas.drawArc(
        rect,
        -math.pi / 2,
        math.pi * 2 * value,
        false,
        paint..color = fill,
      );
    }
  }

  @override
  bool shouldRepaint(_Ring old) =>
      old.value != value || old.fill != fill || old.track != track;
}

/// Purple hero: daily goal (gamification) or a plain "continue" (off),
/// always with the real next action.
class ContinueHero extends StatelessWidget {
  const ContinueHero({
    super.key,
    required this.subjectTitle,
    required this.onContinue,
    this.activity,
    this.goal = defaultGoal,
  });
  final String subjectTitle;
  final VoidCallback onContinue;
  final Activity? activity;
  final int goal;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final a = activity;
    final remaining = a == null ? 0 : math.max(0, goal - a.xpToday);
    return Padding(
      padding: const EdgeInsets.only(bottom: 20),
      child: DecoratedBox(
        decoration: ShapeDecoration(
          gradient: p.hero,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(24),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 6,
                      children: [
                        Text(
                          a == null ? 'SEU ESTUDO' : 'META DIÁRIA',
                          style: t.labelMedium?.copyWith(
                            color: p.onBrandMuted,
                            letterSpacing: 1.2,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          a == null
                              ? 'Continue de onde parou'
                              : remaining == 0
                              ? 'Meta de hoje concluída!'
                              : 'Faltam $remaining XP para a meta',
                          style: t.titleLarge?.copyWith(
                            color: p.onBrand,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (a == null)
                          Text(
                            'Percurso: $subjectTitle',
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: t.bodyMedium?.copyWith(
                              color: p.onBrandMuted,
                            ),
                          ),
                        if (a != null)
                          Text(
                            remaining == 0
                                ? '${a.xpToday} XP hoje · meta de $goal'
                                : '${a.xpToday} de $goal XP hoje',
                            style: t.bodyMedium?.copyWith(
                              color: p.onBrandMuted,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                      ],
                    ),
                  ),
                  if (a != null)
                    Semantics(
                      label:
                          'Meta diária ${(a.xpToday / goal * 100).clamp(0, 100).round()}%',
                      child: ExcludeSemantics(
                        child: SizedBox.square(
                          dimension: 64,
                          child: Stack(
                            alignment: Alignment.center,
                            children: [
                              GoalRing(
                                key: const ValueKey('home-goal'),
                                value: a.xpToday / goal,
                                onBrand: true,
                              ),
                              if (remaining == 0)
                                Icon(
                                  symbol(
                                    context,
                                    CupertinoIcons.checkmark_alt,
                                    Icons.check_rounded,
                                  ),
                                  color: p.xpOnBrand,
                                  size: 26,
                                )
                              else
                                const XpMark(size: 26, onBrand: true),
                            ],
                          ),
                        ),
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 18),
              ChunkyButton(
                buttonKey: const Key('home-continue'),
                tone: ChunkyTone.onBrand,
                onPressed: onContinue,
                child: Text(
                  a == null ? 'Continuar' : 'Continuar: $subjectTitle',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Seven days ending today: ofensiva marks on active days, today highlighted.
class WeekStrip extends StatelessWidget {
  const WeekStrip({super.key, required this.activity});
  final Activity activity;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final week = activity.week;
    final active = week.where((d) => d.active).length;
    return Semantics(
      label: '$active de 7 dias com estudo nesta semana',
      child: ExcludeSemantics(
        child: Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            for (final d in week)
              Column(
                spacing: 6,
                children: [
                  Text(
                    weekdayLetter(d.day),
                    style: t.labelMedium?.copyWith(
                      color: d.day == activity.today
                          ? p.brandInk
                          : s.onSurfaceVariant,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                  Container(
                    width: 36,
                    height: 36,
                    decoration: ShapeDecoration(
                      color: d.active ? p.brandSoft : s.surfaceContainerLow,
                      shape: CircleBorder(
                        side: d.day == activity.today
                            ? BorderSide(color: p.brand, width: 2)
                            : BorderSide.none,
                      ),
                    ),
                    alignment: Alignment.center,
                    child: d.active
                        ? const OfensivaMark(size: 20)
                        : Icon(
                            symbol(
                              context,
                              CupertinoIcons.circle,
                              Icons.circle_outlined,
                            ),
                            size: 10,
                            color: s.outlineVariant,
                          ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// One-shot burst for rare moments (perfect session, mastery, first goal of
/// the day). Never loops; Reduce Motion skips it entirely.
class ConfettiBurst extends StatefulWidget {
  const ConfettiBurst({super.key});
  @override
  State<ConfettiBurst> createState() => _ConfettiBurstState();
}

class _ConfettiBurstState extends State<ConfettiBurst>
    with SingleTickerProviderStateMixin {
  late final AnimationController controller;
  @override
  void initState() {
    super.initState();
    controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1400),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (!MediaQuery.disableAnimationsOf(context) &&
        !controller.isAnimating &&
        controller.value == 0) {
      controller.forward();
    }
  }

  final random = math.Random(7);
  late final pieces = List.generate(
    44,
    (i) => (
      angle: -math.pi / 2 + (random.nextDouble() - .5) * math.pi * 1.1,
      speed: .55 + random.nextDouble() * .6,
      spin: (random.nextDouble() - .5) * 10,
      tone: i % 3,
      size: 5 + random.nextDouble() * 5,
    ),
  );
  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (MediaQuery.disableAnimationsOf(context)) return const SizedBox.shrink();
    final p = StudyPalette.of(context);
    final colors = [p.xpOnBrand, p.onBrand, p.streakOnBrand];
    return ExcludeSemantics(
      child: IgnorePointer(
        child: AnimatedBuilder(
          animation: controller,
          builder: (context, _) => CustomPaint(
            size: Size.infinite,
            painter: _Confetti(
              t: controller.value,
              pieces: [
                for (final c in pieces)
                  (
                    angle: c.angle,
                    speed: c.speed,
                    spin: c.spin,
                    color: colors[c.tone],
                    size: c.size,
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Confetti extends CustomPainter {
  _Confetti({required this.t, required this.pieces});
  final double t;
  final List<
    ({double angle, double speed, double spin, Color color, double size})
  >
  pieces;
  @override
  void paint(Canvas canvas, Size size) {
    if (t >= 1) return;
    final origin = Offset(size.width / 2, size.height * .28);
    final reach = size.shortestSide * .9;
    final fade = t < .7 ? 1.0 : 1 - (t - .7) / .3;
    for (final c in pieces) {
      final d = reach * c.speed * Curves.easeOutCubic.transform(t);
      final pos =
          origin +
          Offset(math.cos(c.angle) * d, math.sin(c.angle) * d) +
          Offset(0, 260 * t * t);
      canvas.save();
      canvas.translate(pos.dx, pos.dy);
      canvas.rotate(c.spin * t);
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(
            center: Offset.zero,
            width: c.size,
            height: c.size * .55,
          ),
          const Radius.circular(1.5),
        ),
        Paint()..color = c.color.withValues(alpha: fade),
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_Confetti old) => old.t != t;
}

/// `/streak`: the ofensiva in full. Gamification off → neutral notice.
class StreakScreen extends StatefulWidget {
  const StreakScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<StreakScreen> createState() => _StreakScreenState();
}

class _StreakScreenState extends State<StreakScreen> {
  Activity? activity;
  bool loading = true;
  @override
  void initState() {
    super.initState();
    unawaited(widget.c.entered('progress'));
    unawaited(load());
  }

  Future<void> load() async {
    Activity? value;
    try {
      value = await widget.c.activity();
    } catch (_) {
      value = null;
    }
    if (mounted) {
      setState(() {
        activity = value;
        loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final a = activity;
    // The hero animates at most once a day, only for a lit, fresh ofensiva.
    final animateHero =
        a != null &&
        !a.fromCache &&
        a.todayActive &&
        widget.c.prefs.streakShownDay != a.today;
    if (animateHero) {
      final today = a.today;
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => widget.c.updatePrefs((p) => p.copyWith(streakShownDay: today)),
      );
    }
    return ListenableBuilder(
      listenable: widget.c,
      builder: (context, _) => StudyPage(
        title: 'Ofensiva',
        compact: true,
        children: [
          if (!widget.c.prefs.gamification)
            StudyEmptyState(
              title: 'Recompensas desativadas',
              description:
                  'Seus dias de estudo continuam sendo contados. Ative as recompensas em Conta para ver sua ofensiva.',
              icon: symbol(
                context,
                CupertinoIcons.calendar,
                Icons.calendar_month_rounded,
              ),
            )
          else if (loading)
            const Padding(
              padding: EdgeInsets.all(32),
              child: Center(child: CircularProgressIndicator.adaptive()),
            )
          else if (a == null)
            StudyEmptyState(
              title: 'Ofensiva indisponível agora',
              description:
                  'Não foi possível consultar seus dias de estudo. Tente novamente quando estiver online.',
              icon: symbol(
                context,
                CupertinoIcons.calendar,
                Icons.calendar_month_rounded,
              ),
            )
          else ...[
            DecoratedBox(
              decoration: ShapeDecoration(
                gradient: p.hero,
                shape: RoundedSuperellipseBorder(
                  borderRadius: BorderRadius.circular(24),
                ),
              ),
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        spacing: 4,
                        children: [
                          Text(
                            a.streakConfirmed ? '${a.streak}' : '–',
                            style: t.displayMedium?.copyWith(
                              color: p.onBrand,
                              fontWeight: FontWeight.w900,
                              fontFeatures: const [
                                FontFeature.tabularFigures(),
                              ],
                            ),
                          ),
                          Text(
                            a.streak == 1 ? 'dia de estudo' : 'dias de estudo',
                            style: t.titleMedium?.copyWith(color: p.onBrand),
                          ),
                          const SizedBox(height: 8),
                          DecoratedBox(
                            decoration: ShapeDecoration(
                              color: p.brandDeep,
                              shape: const StadiumBorder(),
                            ),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              child: Text(
                                'Recorde: ${a.longest} ${a.longest == 1 ? 'dia' : 'dias'}',
                                style: t.labelLarge?.copyWith(color: p.onBrand),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      width: 96,
                      height: 96,
                      decoration: ShapeDecoration(
                        color: p.brandDeep,
                        shape: const CircleBorder(),
                      ),
                      alignment: Alignment.center,
                      child: OfensivaIgnite(
                        days: a.streak,
                        size: 60,
                        caption: false,
                        animate: animateHero,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),
            Notice(
              a.fromCache
                  ? 'Sem conexão: mostrando o último valor salvo.'
                  : a.todayActive
                  ? 'Você já estudou hoje. Volte amanhã para continuar a ofensiva.'
                  : 'Estude hoje para manter seus dias seguidos.',
            ),
            const SectionLabel('Esta semana'),
            WeekStrip(activity: a),
            const SectionLabel('Últimas seis semanas'),
            StudyPanel(child: _Calendar(activity: a)),
            if (a.nextMilestone != null)
              StudyPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 10,
                  children: [
                    Text(
                      'Próxima marca: ${a.nextMilestone} dias',
                      style: t.titleMedium,
                    ),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(6),
                      child: LinearProgressIndicator(
                        value: a.streak / a.nextMilestone!,
                        minHeight: 10,
                        color: p.streak,
                        backgroundColor: s.surfaceContainerHighest,
                      ),
                    ),
                    Text(
                      'Faltam ${a.nextMilestone! - a.streak} ${a.nextMilestone! - a.streak == 1 ? 'dia' : 'dias'}.',
                      style: t.bodyMedium?.copyWith(color: s.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
            Notice(
              'Contam teoria, prática, revisões e simulado, no horário de Brasília. XP: ${XpRules.correct} por acerto, +${XpRules.completionBonus} ao concluir uma prática com ${XpRules.completionMinCorrect} acertos ou mais, +${XpRules.perfectBonus} se gabaritar e ${XpRules.firstTheoryRead} na primeira leitura de cada teoria.',
            ),
          ],
        ],
      ),
    );
  }
}

class _Calendar extends StatelessWidget {
  const _Calendar({required this.activity});
  final Activity activity;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final days = activity.days;
    // Pad so rows start on Monday.
    final first = DateTime.parse('${days.first.day}T12:00:00Z').weekday - 1;
    final cells = <ActivityDay?>[...List.filled(first, null), ...days];
    final rows = <List<ActivityDay?>>[
      for (var i = 0; i < cells.length; i += 7)
        cells.sublist(i, math.min(i + 7, cells.length)),
    ];
    final studied = days.where((d) => d.active).length;
    return Semantics(
      label: '$studied dias com estudo nas últimas seis semanas',
      child: ExcludeSemantics(
        child: Column(
          spacing: 6,
          children: [
            Row(
              children: [
                for (final l in _weekdays)
                  Expanded(
                    child: Center(
                      child: Text(
                        l,
                        style: t.labelSmall?.copyWith(
                          color: s.onSurfaceVariant,
                        ),
                      ),
                    ),
                  ),
              ],
            ),
            for (final row in rows)
              Row(
                children: [
                  for (var i = 0; i < 7; i++)
                    Expanded(
                      child: SizedBox(
                        height: 34,
                        child: () {
                          final d = i < row.length ? row[i] : null;
                          if (d == null) return const SizedBox();
                          final prev = i > 0 ? row[i - 1] : null;
                          final next = i + 1 < row.length ? row[i + 1] : null;
                          final joinLeft = d.active && (prev?.active ?? false);
                          final joinRight = d.active && (next?.active ?? false);
                          return Stack(
                            alignment: Alignment.center,
                            children: [
                              // Consecutive days read as one chain.
                              Row(
                                children: [
                                  for (final join in [joinLeft, joinRight])
                                    Expanded(
                                      child: Container(
                                        height: 30,
                                        color: join ? p.brandSoft : null,
                                      ),
                                    ),
                                ],
                              ),
                              Container(
                                width: 30,
                                height: 30,
                                decoration: ShapeDecoration(
                                  color: d.active ? p.brand : null,
                                  shape: CircleBorder(
                                    side: d.day == activity.today
                                        ? BorderSide(color: p.brand, width: 2)
                                        : BorderSide.none,
                                  ),
                                ),
                                alignment: Alignment.center,
                                child: Text(
                                  '${DateTime.parse('${d.day}T12:00:00Z').day}',
                                  style: t.labelMedium?.copyWith(
                                    color: d.active
                                        ? p.onBrand
                                        : s.onSurfaceVariant,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ],
                          );
                        }(),
                      ),
                    ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

/// Account identity on purple; with rewards: level badge, XP, ofensiva and
/// the last seven days of XP.
class ProfileHero extends StatelessWidget {
  const ProfileHero({super.key, required this.email, this.activity});
  final String? email;
  final Activity? activity;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final a = activity;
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
          spacing: 16,
          children: [
            Row(
              spacing: 14,
              children: [
                if (a != null) LevelPill(level: a.level, onBrand: true),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 4,
                    children: [
                      ProjectAgaveWordmark(
                        key: const Key('account-wordmark'),
                        size: 26,
                        color: p.onBrand,
                      ),
                      Text(
                        email ?? 'Minha conta',
                        style: t.bodyLarge?.copyWith(color: p.onBrandMuted),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (a != null) ...[
              Semantics(
                label:
                    'Nível ${a.level}: ${(Levels.progress(a.xpTotal) * 100).round()}% para o nível ${a.level + 1}',
                child: ExcludeSemantics(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 6,
                    children: [
                      ClipRRect(
                        borderRadius: BorderRadius.circular(6),
                        child: LinearProgressIndicator(
                          value: Levels.progress(a.xpTotal),
                          minHeight: 10,
                          color: p.xpOnBrand,
                          backgroundColor: p.onBrand.withValues(alpha: .2),
                        ),
                      ),
                      Text(
                        '${Levels.floor(a.level + 1) - a.xpTotal} XP para o nível ${a.level + 1}',
                        style: t.labelMedium?.copyWith(color: p.onBrandMuted),
                      ),
                    ],
                  ),
                ),
              ),
              Row(
                spacing: 10,
                children: [
                  Expanded(
                    child: BrandStatTileLite(
                      label: 'XP total',
                      value: '${a.xpTotal}',
                      icon: Icons.circle,
                      mark: const XpMark(onBrand: true),
                      iconColor: p.xpOnBrand,
                    ),
                  ),
                  Expanded(
                    child: BrandStatTileLite(
                      label: 'Ofensiva',
                      value: a.streakConfirmed ? '${a.streak}' : '–',
                      icon: Icons.circle,
                      mark: OfensivaMark(
                        lit: a.todayActive,
                        onBrand: true,
                        size: 18,
                      ),
                      iconColor: p.streakOnBrand,
                    ),
                  ),
                  Expanded(
                    child: BrandStatTileLite(
                      label: 'Recorde',
                      value: '${a.longest}',
                      icon: symbol(
                        context,
                        CupertinoIcons.arrow_up_right_circle_fill,
                        Icons.north_east_rounded,
                      ),
                      iconColor: p.xpOnBrand,
                    ),
                  ),
                ],
              ),
              WeekBars(activity: a),
            ],
          ],
        ),
      ),
    );
  }
}

class BrandStatTileLite extends StatelessWidget {
  const BrandStatTileLite({
    super.key,
    required this.label,
    required this.value,
    required this.icon,
    required this.iconColor,
    this.mark,
  });
  final String label, value;
  final IconData icon;

  /// A drawn mark replacing [icon] (XP, ofensiva).
  final Widget? mark;
  final Color iconColor;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    return Semantics(
      label: '$label: $value',
      child: ExcludeSemantics(
        child: DecoratedBox(
          decoration: ShapeDecoration(
            color: p.brandDeep.withValues(alpha: .55),
            shape: RoundedSuperellipseBorder(
              borderRadius: BorderRadius.circular(14),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              spacing: 4,
              children: [
                mark ?? Icon(icon, size: 18, color: iconColor),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    value,
                    style: t.titleLarge?.copyWith(
                      color: p.onBrand,
                      fontWeight: FontWeight.w800,
                      fontFeatures: const [FontFeature.tabularFigures()],
                    ),
                  ),
                ),
                Text(
                  label,
                  style: t.labelSmall?.copyWith(color: p.onBrandMuted),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// XP per day for the last week, today highlighted.
class WeekBars extends StatelessWidget {
  const WeekBars({super.key, required this.activity});
  final Activity activity;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final week = activity.week;
    final top = week.fold<int>(1, (m, d) => math.max(m, d.xp));
    final total = week.fold<int>(0, (m, d) => m + d.xp);
    return Semantics(
      label: '$total XP nos últimos sete dias',
      child: ExcludeSemantics(
        child: SizedBox(
          height: 84,
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            spacing: 8,
            children: [
              for (final d in week)
                Expanded(
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.end,
                    spacing: 4,
                    children: [
                      Container(
                        height: math.max(4, 56 * d.xp / top),
                        decoration: ShapeDecoration(
                          color: d.day == activity.today
                              ? p.xpOnBrand
                              : p.onBrand.withValues(alpha: d.xp > 0 ? .7 : .2),
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(4),
                          ),
                        ),
                      ),
                      Text(
                        weekdayLetter(d.day),
                        style: t.labelSmall?.copyWith(color: p.onBrandMuted),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Today's reviews on purple: the real due total and one action.
class ReviewHero extends StatelessWidget {
  const ReviewHero({
    super.key,
    required this.total,
    required this.complete,
    this.failed = false,
    this.onStart,
  });
  final int total;
  final bool complete;

  /// Some subject could not be checked: never claim "Tudo em dia".
  final bool failed;
  final VoidCallback? onStart;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final empty = complete && total == 0 && !failed;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: DecoratedBox(
        decoration: ShapeDecoration(
          gradient: p.hero,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(24),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 6,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 6,
                      children: [
                        Text(
                          'REVISÕES DE HOJE',
                          style: t.labelMedium?.copyWith(
                            color: p.onBrandMuted,
                            letterSpacing: 1.2,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                        Text(
                          empty
                              ? 'Tudo em dia!'
                              : failed && total == 0
                              ? 'Revisões indisponíveis'
                              : total == 0
                              ? 'Calculando…'
                              : '$total ${total == 1 ? 'questão' : 'questões'}${complete ? '' : ' até agora'}',
                          style: t.headlineSmall?.copyWith(
                            color: p.onBrand,
                            fontWeight: FontWeight.w800,
                            fontFeatures: const [FontFeature.tabularFigures()],
                          ),
                        ),
                        Text(
                          empty
                              ? 'Nenhuma revisão vencida. Pratique um conteúdo novo para alimentar suas próximas revisões.'
                              : failed
                              ? 'Não foi possível consultar todas as revisões. Tente novamente quando estiver online.'
                              : 'Revisar no momento certo ajuda a guardar o que você aprendeu.',
                          style: t.bodyMedium?.copyWith(color: p.onBrandMuted),
                        ),
                      ],
                    ),
                  ),
                  Container(
                    width: 64,
                    height: 64,
                    decoration: ShapeDecoration(
                      color: p.brandDeep,
                      shape: const CircleBorder(),
                    ),
                    child: Icon(
                      empty
                          ? symbol(
                              context,
                              CupertinoIcons.checkmark_seal_fill,
                              Icons.verified_rounded,
                            )
                          : symbol(
                              context,
                              CupertinoIcons.arrow_2_circlepath,
                              Icons.autorenew_rounded,
                            ),
                      color: empty ? p.xpOnBrand : p.onBrand,
                      size: 32,
                    ),
                  ),
                ],
              ),
              if (onStart != null) ...[
                const SizedBox(height: 10),
                ChunkyButton(
                  buttonKey: const Key('review-now'),
                  tone: ChunkyTone.onBrand,
                  onPressed: onStart,
                  child: const Text('Revisar agora'),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Daily goal picker for Conta: today's ring, four intensity cards drawn as
/// a ladder of nodes (the ofensiva's language) and the equivalent in correct
/// answers. Selection lights the ladder node by node; Reduce Motion makes
/// every change instant.
class DailyGoalPicker extends StatelessWidget {
  const DailyGoalPicker({
    super.key,
    required this.goal,
    required this.onChanged,
    this.xpToday,
  });
  final int goal;
  final int? xpToday;
  final ValueChanged<int> onChanged;

  static const _ms = Duration(milliseconds: 320);

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final scale = MediaQuery.textScalerOf(context).scale(1);
    final today = xpToday;
    final entries = dailyGoals.entries.toList();
    final cards = [
      for (final (i, g) in entries.indexed)
        _GoalCard(
          key: Key('goal-${g.key}'),
          name: g.value,
          xp: g.key,
          steps: i + 1,
          selected: g.key == goal,
          onTap: () {
            if (g.key == goal) return;
            HapticFeedback.selectionClick();
            onChanged(g.key);
          },
        ),
    ];
    final hits = (goal / XpRules.correct).ceil();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Row(
          spacing: 14,
          children: [
            if (today != null)
              Semantics(
                label: today >= goal
                    ? 'Meta de hoje concluída: $today de $goal XP'
                    : '$today de $goal XP hoje',
                child: ExcludeSemantics(
                  child: SizedBox.square(
                    dimension: 48,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        GoalRing(value: today / goal, size: 48, stroke: 5),
                        if (today >= goal)
                          Icon(
                            symbol(
                              context,
                              CupertinoIcons.checkmark_alt,
                              Icons.check_rounded,
                            ),
                            size: 20,
                            color: p.xpInk,
                          )
                        else
                          const XpMark(size: 16),
                      ],
                    ),
                  ),
                ),
              ),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 2,
                children: [
                  Text('Meta diária', style: t.titleMedium),
                  if (today != null)
                    TweenAnimationBuilder<double>(
                      tween: Tween(end: (goal - today).toDouble()),
                      duration: still ? Duration.zero : _ms,
                      curve: Curves.easeOutCubic,
                      builder: (context, v, _) => Text(
                        v <= 0
                            ? 'Concluída hoje: $today XP'
                            : 'Faltam ${v.round()} XP hoje',
                        style: t.bodyMedium?.copyWith(
                          color: s.onSurfaceVariant,
                        ),
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
        Semantics(
          container: true,
          label: 'Escolha a meta diária',
          child: scale > 1.3
              ? GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  mainAxisSpacing: 8,
                  crossAxisSpacing: 8,
                  childAspectRatio: 1.05,
                  children: cards,
                )
              : Row(
                  spacing: 8,
                  children: [for (final c in cards) Expanded(child: c)],
                ),
        ),
        AnimatedSwitcher(
          duration: still ? Duration.zero : _ms,
          transitionBuilder: (child, a) => FadeTransition(
            opacity: a,
            child: SlideTransition(
              position: Tween(
                begin: const Offset(0, .35),
                end: Offset.zero,
              ).animate(CurvedAnimation(parent: a, curve: Curves.easeOutCubic)),
              child: child,
            ),
          ),
          child: Text(
            '≈ $hits acertos por dia · $goal XP',
            key: ValueKey(goal),
            textAlign: TextAlign.center,
            style: t.labelLarge?.copyWith(color: p.brandInk),
          ),
        ),
      ],
    );
  }
}

class _GoalCard extends StatefulWidget {
  const _GoalCard({
    super.key,
    required this.name,
    required this.xp,
    required this.steps,
    required this.selected,
    required this.onTap,
  });
  final String name;
  final int xp, steps;
  final bool selected;
  final VoidCallback onTap;
  @override
  State<_GoalCard> createState() => _GoalCardState();
}

class _GoalCardState extends State<_GoalCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController light = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 520),
    value: widget.selected ? 1 : 0,
  );
  bool pressed = false;

  @override
  void didUpdateWidget(_GoalCard old) {
    super.didUpdateWidget(old);
    if (widget.selected == old.selected) return;
    if (MediaQuery.disableAnimationsOf(context)) {
      light.value = widget.selected ? 1 : 0;
    } else if (widget.selected) {
      light.forward(from: 0);
    } else {
      light.reverse();
    }
  }

  @override
  void dispose() {
    light.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final on = widget.selected;
    final ink = on ? p.onBrand : s.onSurface;
    return Semantics(
      button: true,
      selected: on,
      inMutuallyExclusiveGroup: true,
      label: '${widget.name}, ${widget.xp} XP por dia',
      excludeSemantics: true,
      onTap: widget.onTap,
      child: GestureDetector(
        onTapDown: (_) => setState(() => pressed = true),
        onTapCancel: () => setState(() => pressed = false),
        onTapUp: (_) => setState(() => pressed = false),
        onTap: widget.onTap,
        child: AnimatedScale(
          scale: pressed ? .94 : (on ? 1.0 : .97),
          duration: still ? Duration.zero : const Duration(milliseconds: 260),
          curve: on ? Curves.easeOutBack : Curves.easeOut,
          child: AnimatedContainer(
            duration: still ? Duration.zero : const Duration(milliseconds: 260),
            curve: Curves.easeOutCubic,
            padding: const EdgeInsets.fromLTRB(6, 12, 6, 10),
            decoration: ShapeDecoration(
              // Gradient on both sides: ShapeDecoration cannot lerp a color
              // into a gradient.
              gradient: on
                  ? p.hero
                  : LinearGradient(colors: [s.surface, s.surface]),
              shadows: on
                  ? [
                      BoxShadow(
                        color: p.brand.withValues(alpha: .28),
                        blurRadius: 14,
                        offset: const Offset(0, 6),
                      ),
                    ]
                  : const [],
              shape: RoundedSuperellipseBorder(
                borderRadius: BorderRadius.circular(14),
                side: BorderSide(
                  color: on ? Colors.transparent : s.outlineVariant,
                ),
              ),
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              spacing: 8,
              children: [
                AnimatedBuilder(
                  animation: light,
                  builder: (context, _) => CustomPaint(
                    size: const Size(44, 28),
                    painter: _LadderPainter(
                      steps: widget.steps,
                      lit: light.value,
                      on: on ? p.xpOnBrand : p.brand,
                      off: on
                          ? p.onBrand.withValues(alpha: .35)
                          : s.outlineVariant,
                    ),
                  ),
                ),
                // Scale down rather than truncate ("Intenso" in a quarter row).
                FittedBox(
                  fit: BoxFit.scaleDown,
                  child: Text(
                    widget.name,
                    maxLines: 1,
                    style: t.labelLarge?.copyWith(
                      color: ink,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
                Text(
                  '${widget.xp} XP',
                  maxLines: 1,
                  style: t.labelMedium?.copyWith(
                    color: on ? p.onBrandMuted : s.onSurfaceVariant,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// 1–4 rising nodes joined by square connectors; [lit] (0..1) fills them in
/// order, each popping slightly as it lights.
class _LadderPainter extends CustomPainter {
  const _LadderPainter({
    required this.steps,
    required this.lit,
    required this.on,
    required this.off,
  });
  final int steps;
  final double lit;
  final Color on, off;
  @override
  void paint(Canvas canvas, Size size) {
    const r = 4.0;
    final line = Paint()
      ..strokeWidth = 2
      ..style = PaintingStyle.stroke
      ..strokeCap = StrokeCap.round;
    final dot = Paint();
    // Four slots rise left to right; shorter ladders are centered, so the
    // height reached still reads as the intensity.
    final slot = (size.width - 2 * r) / 3;
    final left = r + slot * (4 - steps) / 2;
    Offset at(int i) => Offset(
      left + slot * i,
      size.height - r - (size.height - 2 * r) * i / 3,
    );

    for (var i = 0; i < steps; i++) {
      // Node i lights during its own slice of the animation.
      final f = ((lit * steps) - i).clamp(0.0, 1.0);
      final c = Color.lerp(off, on, f)!;
      if (i > 0) {
        final a = at(i - 1), b = at(i);
        canvas.drawPath(
          Path()
            ..moveTo(a.dx, a.dy)
            ..lineTo(b.dx, a.dy)
            ..lineTo(b.dx, b.dy),
          line..color = c,
        );
      }
      final pop = 1 + .35 * math.sin(f * math.pi);
      canvas.drawCircle(at(i), r * pop, dot..color = c);
    }
  }

  @override
  bool shouldRepaint(_LadderPainter old) =>
      old.lit != lit || old.steps != steps || old.on != on || old.off != off;
}
