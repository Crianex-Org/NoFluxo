import 'dart:async';
import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import '../data/api.dart';
import '../data/controller.dart';
import '../data/rewards.dart';
import 'common.dart';
import 'marks.dart';
import 'rewards_ui.dart';
import 'theme.dart';

/// Topic states counted per discipline, best first.
enum TopicBand { mastered, learned, inProgress, notStarted }

/// Leaf topics grouped by discipline: the highest ancestor that is at most two
/// levels above its topics (a discipline holds units, which hold topics), so
/// "Conhecimentos básicos" groups and the specific branches both resolve to
/// their disciplines.
List<({String title, Map<TopicBand, int> bands})> disciplineBands(
  List<Json> nodes,
  Map<String, Json> progress,
) {
  final children = <String?, List<Json>>{};
  for (final n in nodes) {
    children.putIfAbsent(n['parent_id'] as String?, () => []).add(n);
  }
  final byId = {for (final n in nodes) n['id'] as String: n};
  final height = <String, int>{};
  int h(Json n) => height[n['id']] ??= (children[n['id']] ?? const [])
      .fold<int>(0, (m, c) => math.max(m, h(c) + 1));
  for (final n in nodes) {
    h(n);
  }
  final order = <String>[];
  final result = <String, Map<TopicBand, int>>{};
  final titles = <String, String>{};
  for (final leaf in nodes.where(
    (n) => n['topic_revision_id'] != null && (children[n['id']] ?? []).isEmpty,
  )) {
    final path = <Json>[];
    for (Json? x = leaf; x != null; x = byId[x['parent_id']]) {
      path.insert(0, x);
    }
    final candidates = path.skip(1).toList()..removeLast();
    // Units are titled "N Name" (or "Unidade N") in every branch: the
    // discipline is the parent of the top-most unit. Without units, fall
    // back to the highest ancestor at most two levels above its topics.
    final unit = candidates.indexWhere((x) => _unitTitle.hasMatch(x['title']));
    final discipline = unit > 0
        ? candidates[unit - 1]
        : candidates.where((x) => height[x['id']]! <= 2).firstOrNull ??
              (candidates.isEmpty ? path.first : candidates.last);
    final key = discipline['id'] as String;
    if (!result.containsKey(key)) {
      order.add(key);
      titles[key] = sentenceCase(discipline['title'] as String);
      result[key] = {for (final b in TopicBand.values) b: 0};
    }
    final t = progress[leaf['topic_revision_id']];
    final band = t == null
        ? TopicBand.notStarted
        : t['mastered'] == true
        ? TopicBand.mastered
        : t['learned'] == true
        ? TopicBand.learned
        : ((t['valid_attempts'] as num?) ?? 0) > 0 || t['theory_read'] == true
        ? TopicBand.inProgress
        : TopicBand.notStarted;
    result[key]![band] = result[key]![band]! + 1;
  }
  return [for (final k in order) (title: titles[k]!, bands: result[k]!)];
}

final _unitTitle = RegExp(r'^(\d+\s|unidade\s+\d+$)', caseSensitive: false);

/// "REDES, SISTEMAS E PLATAFORMAS" → "Redes, sistemas e plataformas".
String sentenceCase(String title) {
  if (title != title.toUpperCase()) return title;
  final lower = title.toLowerCase();
  return lower.isEmpty ? lower : lower[0].toUpperCase() + lower.substring(1);
}

/// Correct-answer rate per day from the latest answers, oldest first.
List<({String day, int correct, int total})> dailyAccuracy(List<Json> items) {
  final days = <String, (int, int)>{};
  for (final a in items) {
    final at = DateTime.tryParse('${a['client_answered_at'] ?? ''}');
    if (at == null || a['correct'] is! bool) continue;
    final day = at.toLocal().toIso8601String().substring(0, 10);
    final (c, t) = days[day] ?? (0, 0);
    days[day] = (c + (a['correct'] == true ? 1 : 0), t + 1);
  }
  final keys = days.keys.toList()..sort();
  return [
    for (final k in keys) (day: k, correct: days[k]!.$1, total: days[k]!.$2),
  ];
}

class StatsScreen extends StatefulWidget {
  const StatsScreen({super.key, required this.c, required this.subject});
  final StudyController c;
  final String subject;
  @override
  State<StatsScreen> createState() => _StatsScreenState();
}

class _StatsScreenState extends State<StatsScreen> {
  Activity? activity;
  Json? progress, tree, history;
  bool loading = true;
  int? seenResume;

  @override
  void initState() {
    super.initState();
    unawaited(load());
    unawaited(widget.c.entered('progress'));
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final signal = context
        .dependOnInheritedWidgetOfExactType<StudyRecovery>()
        ?.notifier
        ?.value;
    if (seenResume != null &&
        signal != seenResume &&
        !loading &&
        activity == null &&
        progress == null) {
      loading = true;
      unawaited(load());
    }
    seenResume = signal;
  }

  /// Each source is independent: a failure hides only its own block.
  Future<void> load() async {
    final owner = widget.c.owner, epoch = widget.c.epoch;
    var remaining = 4;
    Future<void> reveal<T>(
      Future<T?> Function() f,
      void Function(T?) save,
    ) async {
      T? value;
      try {
        value = await f();
      } catch (_) {
        // The other blocks can still finish and render.
      }
      if (!mounted || owner != widget.c.owner || epoch != widget.c.epoch) {
        return;
      }
      setState(() {
        save(value);
        loading = --remaining > 0;
      });
    }

    final s = widget.subject;
    await Future.wait([
      reveal(() => widget.c.activity(), (v) => activity = v),
      reveal(() => widget.c.get('subjects/$s/progress'), (v) => progress = v),
      reveal(() => widget.c.get('subjects/$s/tree'), (v) => tree = v),
      reveal(() => widget.c.accuracy(s), (v) => history = v),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final rewards = widget.c.prefs.gamification;
    final a = activity;
    final topics = {
      for (final t in ((progress?['topics'] as List?) ?? const []).cast<Json>())
        t['topic_revision_id'] as String: t,
    };
    final bands = tree == null
        ? const <({String title, Map<TopicBand, int> bands})>[]
        : disciplineBands(
            ((tree!['nodes'] as List?) ?? const []).cast<Json>(),
            topics,
          );
    final accuracy = dailyAccuracy(
      ((history?['items'] as List?) ?? const []).cast<Json>(),
    );
    return StudyPage(
      title: 'Estatísticas',
      children: [
        if (loading)
          const Padding(
            padding: EdgeInsets.all(32),
            child: Center(child: CircularProgressIndicator.adaptive()),
          ),
        if (!loading && a == null && progress == null)
          const Notice(
            'Não foi possível carregar suas estatísticas. Tente novamente com conexão.',
          ),
        if (a != null) ...[
          _Summary(activity: a, rewards: rewards),
          if (rewards) ...[
            const SectionLabel('XP nos últimos 42 dias'),
            StudyPanel(
              child: XpBarsChart(days: a.days, goal: widget.c.prefs.goal),
            ),
          ],
        ],
        if (accuracy.length >= 2) ...[
          const SectionLabel('Acertos recentes'),
          StudyPanel(child: AccuracyLineChart(points: accuracy)),
        ],
        if (bands.isNotEmpty) ...[
          const SectionLabel('Conteúdos'),
          StudyPanel(child: ContentsChart(disciplines: bands)),
        ],
        if (a != null) ...[
          const SectionLabel('Ao longo do tempo'),
          _Counters(activity: a),
        ],
      ],
    );
  }
}

/// Runs a 0→1 animation once when first shown (instant with Reduce Motion).
class Reveal extends StatefulWidget {
  const Reveal({
    super.key,
    required this.builder,
    this.duration = const Duration(milliseconds: 900),
    this.curve = Curves.easeOutCubic,
  });
  final Widget Function(BuildContext context, double t) builder;
  final Duration duration;
  final Curve curve;
  @override
  State<Reveal> createState() => _RevealState();
}

class _RevealState extends State<Reveal> with SingleTickerProviderStateMixin {
  late final AnimationController ctrl = AnimationController(
    vsync: this,
    duration: widget.duration,
  );
  bool started = false;
  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (started) return;
    started = true;
    if (MediaQuery.disableAnimationsOf(context)) {
      ctrl.value = 1;
    } else {
      ctrl.forward();
    }
  }

  @override
  void dispose() {
    ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => AnimatedBuilder(
    animation: ctrl,
    builder: (context, _) =>
        widget.builder(context, widget.curve.transform(ctrl.value)),
  );
}

class _Summary extends StatelessWidget {
  const _Summary({required this.activity, required this.rewards});
  final Activity activity;
  final bool rewards;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final a = activity;
    final rate = a.answered == 0 ? null : a.correct / a.answered;
    final tiles = <Widget>[
      if (rewards) ...[
        _Tile(
          label: 'XP total',
          semantics: '${a.xpTotal} XP no total',
          mark: const XpMark(size: 18),
          value: (t) => '${(a.xpTotal * t).round()}',
        ),
        _Tile(
          label:
              '${(Levels.progress(a.xpTotal) * 100).round()}% até o nível ${a.level + 1}',
          semantics:
              'Nível ${a.level}, ${(Levels.progress(a.xpTotal) * 100).round()}% para o próximo',
          ring: Levels.progress(a.xpTotal),
          ringColor: p.brand,
          value: (t) => 'Nível ${a.level}',
        ),
        _Tile(
          label: 'Ofensiva · recorde ${a.longest}',
          semantics:
              'Ofensiva de ${a.streak} dias, recorde de ${a.longest} dias',
          mark: const OfensivaMark(size: 18),
          value: (t) => '${(a.streak * t).round()} dias',
        ),
      ],
      _Tile(
        label: 'Acerto geral · ${a.answered} respostas',
        semantics: rate == null
            ? 'Ainda sem respostas'
            : 'Acerto geral de ${(rate * 100).round()}% em ${a.answered} respostas',
        ring: rate ?? 0,
        ringColor: p.success,
        value: (t) => rate == null ? '—' : '${(rate * 100 * t).round()}%',
      ),
    ];
    return LayoutBuilder(
      builder: (context, box) {
        final cols = box.maxWidth < 330 ? 1 : 2;
        final w = (box.maxWidth - (cols - 1) * 10) / cols;
        return Wrap(
          spacing: 10,
          runSpacing: 10,
          children: [for (final t in tiles) SizedBox(width: w, child: t)],
        );
      },
    );
  }
}

class _Tile extends StatelessWidget {
  const _Tile({
    required this.label,
    required this.semantics,
    required this.value,
    this.mark,
    this.ring,
    this.ringColor,
  });
  final String label, semantics;
  final String Function(double t) value;
  final Widget? mark;
  final double? ring;
  final Color? ringColor;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    return Semantics(
      label: semantics,
      excludeSemantics: true,
      child: DecoratedBox(
        decoration: ShapeDecoration(
          color: s.surface,
          shape: RoundedSuperellipseBorder(
            borderRadius: BorderRadius.circular(16),
            side: BorderSide(color: s.outlineVariant),
          ),
        ),
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Reveal(
            builder: (context, v) => Row(
              spacing: 12,
              children: [
                if (ring != null)
                  SizedBox.square(
                    dimension: 40,
                    child: CustomPaint(
                      painter: _RingPainter(
                        value: ring! * v,
                        track: s.surfaceContainerHighest,
                        fill: ringColor ?? s.primary,
                      ),
                    ),
                  )
                else if (mark != null)
                  SizedBox.square(dimension: 40, child: Center(child: mark)),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 2,
                    children: [
                      Text(
                        value(v),
                        style: t.titleLarge?.copyWith(
                          fontWeight: FontWeight.w800,
                          fontFeatures: const [FontFeature.tabularFigures()],
                        ),
                      ),
                      Text(
                        label,
                        style: t.labelMedium?.copyWith(
                          color: s.onSurfaceVariant,
                        ),
                      ),
                    ],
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

class _RingPainter extends CustomPainter {
  const _RingPainter({
    required this.value,
    required this.track,
    required this.fill,
  });
  final double value;
  final Color track, fill;
  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 5.0;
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
        math.pi * 2 * value.clamp(0.0, 1.0),
        false,
        paint..color = fill,
      );
    }
  }

  @override
  bool shouldRepaint(_RingPainter old) =>
      old.value != value || old.fill != fill || old.track != track;
}

/// Daily XP bars growing left to right, the daily goal as a dashed line and
/// today highlighted. Tapping a bar shows that day.
class XpBarsChart extends StatefulWidget {
  const XpBarsChart({super.key, required this.days, required this.goal});
  final List<ActivityDay> days;
  final int goal;
  @override
  State<XpBarsChart> createState() => _XpBarsChartState();
}

class _XpBarsChartState extends State<XpBarsChart> {
  int? selected;
  static const height = 150.0;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final days = widget.days;
    final top = math.max(
      widget.goal * 1.25,
      days.fold<int>(0, (m, d) => math.max(m, d.xp)).toDouble(),
    );
    final active = days.where((d) => d.xp > 0).toList();
    final avg = active.isEmpty
        ? 0
        : active.fold<int>(0, (s, d) => s + d.xp) / active.length;
    final hit = days.where((d) => d.xp >= widget.goal).length;
    final pick = selected == null ? null : days[selected!];
    String label(String day) {
      final d = DateTime.parse('${day}T12:00:00Z');
      return '${weekdayLetter(day)} ${d.day.toString().padLeft(2, '0')}/${d.month.toString().padLeft(2, '0')}';
    }

    return Semantics(
      label:
          'XP por dia nos últimos ${days.length} dias: ${active.length} dias com XP, média de ${avg.round()} XP por dia ativo, meta de ${widget.goal} XP atingida em $hit dias.',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          AnimatedSwitcher(
            duration: const Duration(milliseconds: 180),
            child: Text(
              pick == null
                  ? 'Média de ${avg.round()} XP nos dias ativos · meta de ${widget.goal} XP atingida em $hit dias'
                  : '${label(pick.day)} · ${pick.xp} XP',
              key: ValueKey(selected),
              style: t.labelLarge?.copyWith(
                color: pick == null ? s.onSurfaceVariant : p.brandInk,
              ),
            ),
          ),
          LayoutBuilder(
            builder: (context, box) => GestureDetector(
              onTapDown: (d) {
                final i = (d.localPosition.dx / box.maxWidth * days.length)
                    .floor()
                    .clamp(0, days.length - 1);
                setState(() => selected = selected == i ? null : i);
              },
              child: Reveal(
                duration: const Duration(milliseconds: 1100),
                builder: (context, v) => CustomPaint(
                  size: Size(box.maxWidth, height),
                  painter: _BarsPainter(
                    values: [for (final d in days) d.xp / top],
                    goal: widget.goal / top,
                    t: v,
                    selected: selected,
                    bar: p.brand,
                    today: p.xp,
                    pick: p.brandDeep,
                    track: s.surfaceContainerHighest,
                    goalColor: p.xpInk,
                  ),
                ),
              ),
            ),
          ),
          Row(
            children: [
              Expanded(
                child: Text(
                  label(days.first.day),
                  style: t.labelSmall?.copyWith(color: s.onSurfaceVariant),
                ),
              ),
              Expanded(
                child: Text(
                  'hoje',
                  textAlign: TextAlign.end,
                  style: t.labelSmall?.copyWith(color: s.onSurfaceVariant),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BarsPainter extends CustomPainter {
  const _BarsPainter({
    required this.values,
    required this.goal,
    required this.t,
    required this.selected,
    required this.bar,
    required this.today,
    required this.pick,
    required this.track,
    required this.goalColor,
  });
  final List<double> values;
  final double goal, t;
  final int? selected;
  final Color bar, today, pick, track, goalColor;
  @override
  void paint(Canvas canvas, Size size) {
    final n = values.length;
    final slot = size.width / n;
    final w = math.max(2.0, slot * .62);
    for (var i = 0; i < n; i++) {
      // Each bar grows during its own slice, left to right.
      final start = i / n * .55;
      final f = ((t - start) / .45).clamp(0.0, 1.0);
      final h = math.max(
        values[i] * size.height * Curves.easeOutBack.transform(f),
        0.0,
      );
      final x = i * slot + (slot - w) / 2;
      final base = RRect.fromRectAndRadius(
        Rect.fromLTWH(x, size.height - 3, w, 3),
        const Radius.circular(2),
      );
      canvas.drawRRect(base, Paint()..color = track);
      if (h <= 0) continue;
      final color = i == selected
          ? pick
          : i == n - 1
          ? today
          : bar;
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromLTWH(x, size.height - h, w, h),
          Radius.circular(math.min(w / 2, 4)),
        ),
        Paint()..color = color,
      );
    }
    // Dashed goal line.
    final y = size.height - goal * size.height;
    final dash = Paint()
      ..color = goalColor.withValues(alpha: .85 * t)
      ..strokeWidth = 1.5;
    for (var x = 0.0; x < size.width; x += 8) {
      canvas.drawLine(
        Offset(x, y),
        Offset(math.min(x + 4, size.width), y),
        dash,
      );
    }
  }

  @override
  bool shouldRepaint(_BarsPainter old) =>
      old.t != t || old.selected != selected || old.values != values;
}

/// Daily correct-answer rate as a line that draws itself, with a soft area.
class AccuracyLineChart extends StatelessWidget {
  const AccuracyLineChart({super.key, required this.points});
  final List<({String day, int correct, int total})> points;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final shown = points.length > 14
        ? points.sublist(points.length - 14)
        : points;
    final rates = [for (final x in shown) x.correct / x.total];
    final answers = shown.fold<int>(0, (m, x) => m + x.total);
    final last = (rates.last * 100).round();
    final first = (rates.first * 100).round();
    String d(String day) => '${day.substring(8, 10)}/${day.substring(5, 7)}';
    return Semantics(
      label:
          'Acerto diário em ${shown.length} dias com respostas: de $first% em ${d(shown.first.day)} para $last% em ${d(shown.last.day)}.',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 10,
        children: [
          Text(
            'Último dia: $last% · com base nas últimas $answers respostas',
            style: t.labelLarge?.copyWith(color: s.onSurfaceVariant),
          ),
          LayoutBuilder(
            builder: (context, box) => Reveal(
              duration: const Duration(milliseconds: 1200),
              builder: (context, v) => CustomPaint(
                size: Size(box.maxWidth, 140),
                painter: _LinePainter(
                  rates: rates,
                  t: v,
                  line: p.success,
                  area: p.success.withValues(alpha: .14),
                  grid: s.outlineVariant,
                  dot: s.surface,
                ),
              ),
            ),
          ),
          Row(
            children: [
              Text(
                d(shown.first.day),
                style: t.labelSmall?.copyWith(color: s.onSurfaceVariant),
              ),
              const Spacer(),
              Text(
                d(shown.last.day),
                style: t.labelSmall?.copyWith(color: s.onSurfaceVariant),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _LinePainter extends CustomPainter {
  const _LinePainter({
    required this.rates,
    required this.t,
    required this.line,
    required this.area,
    required this.grid,
    required this.dot,
  });
  final List<double> rates;
  final double t;
  final Color line, area, grid, dot;
  @override
  void paint(Canvas canvas, Size size) {
    const pad = 6.0;
    final h = size.height - 2 * pad;
    final g = Paint()
      ..color = grid
      ..strokeWidth = 1;
    for (final y in [0.0, .5, 1.0]) {
      canvas.drawLine(
        Offset(0, pad + h * (1 - y)),
        Offset(size.width, pad + h * (1 - y)),
        g,
      );
    }
    final pts = [
      for (var i = 0; i < rates.length; i++)
        Offset(
          pad + (size.width - 2 * pad) * i / math.max(1, rates.length - 1),
          pad + h * (1 - rates[i]),
        ),
    ];
    final path = Path()..moveTo(pts.first.dx, pts.first.dy);
    for (var i = 1; i < pts.length; i++) {
      final a = pts[i - 1], b = pts[i];
      final mid = (a.dx + b.dx) / 2;
      path.cubicTo(mid, a.dy, mid, b.dy, b.dx, b.dy);
    }
    // Draw the first t of the path, then the area under what is drawn.
    final metric = path.computeMetrics().first;
    final drawn = metric.extractPath(0, metric.length * t);
    final end =
        metric.getTangentForOffset(metric.length * t)?.position ?? pts.first;
    final fill = Path.from(drawn)
      ..lineTo(end.dx, size.height - pad)
      ..lineTo(pts.first.dx, size.height - pad)
      ..close();
    canvas.drawPath(fill, Paint()..color = area);
    canvas.drawPath(
      drawn,
      Paint()
        ..color = line
        ..style = PaintingStyle.stroke
        ..strokeWidth = 3
        ..strokeCap = StrokeCap.round,
    );
    for (var i = 0; i < pts.length; i++) {
      final reached = rates.length == 1 || i / (rates.length - 1) <= t + 1e-6;
      if (!reached) continue;
      canvas.drawCircle(pts[i], 4.5, Paint()..color = dot);
      canvas.drawCircle(
        pts[i],
        4.5,
        Paint()
          ..color = line
          ..style = PaintingStyle.stroke
          ..strokeWidth = 2.5,
      );
    }
  }

  @override
  bool shouldRepaint(_LinePainter old) => old.t != t || old.rates != rates;
}

/// Overall donut plus one stacked bar per discipline.
class ContentsChart extends StatelessWidget {
  const ContentsChart({super.key, required this.disciplines});
  final List<({String title, Map<TopicBand, int> bands})> disciplines;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final colors = {
      TopicBand.mastered: p.success,
      TopicBand.learned: p.brand,
      TopicBand.inProgress: p.brandSoft,
      TopicBand.notStarted: s.surfaceContainerHighest,
    };
    const names = {
      TopicBand.mastered: 'Dominados',
      TopicBand.learned: 'Aprendidos',
      TopicBand.inProgress: 'Em andamento',
      TopicBand.notStarted: 'Não iniciados',
    };
    final totals = {
      for (final b in TopicBand.values)
        b: disciplines.fold<int>(0, (m, d) => m + d.bands[b]!),
    };
    final all = totals.values.fold<int>(0, (m, x) => m + x);
    final learned = totals[TopicBand.mastered]! + totals[TopicBand.learned]!;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        Semantics(
          label:
              '$learned de $all conteúdos aprendidos, ${totals[TopicBand.mastered]} dominados, ${totals[TopicBand.inProgress]} em andamento.',
          excludeSemantics: true,
          child: Row(
            spacing: 16,
            children: [
              SizedBox.square(
                dimension: 104,
                child: Reveal(
                  duration: const Duration(milliseconds: 1100),
                  builder: (context, v) => CustomPaint(
                    painter: _DonutPainter(
                      parts: [
                        for (final b in TopicBand.values)
                          (totals[b]! / math.max(1, all), colors[b]!),
                      ],
                      t: v,
                    ),
                    child: Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            '${(learned * v).round()}',
                            style: t.titleLarge?.copyWith(
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          Text(
                            'de $all',
                            style: t.labelSmall?.copyWith(
                              color: s.onSurfaceVariant,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 6,
                  children: [
                    for (final b in TopicBand.values)
                      Row(
                        spacing: 8,
                        children: [
                          Container(
                            width: 12,
                            height: 12,
                            decoration: ShapeDecoration(
                              color: colors[b],
                              shape: RoundedSuperellipseBorder(
                                borderRadius: BorderRadius.circular(3),
                                side: BorderSide(color: s.outlineVariant),
                              ),
                            ),
                          ),
                          Expanded(
                            child: Text(
                              '${names[b]} · ${totals[b]}',
                              style: t.labelMedium,
                            ),
                          ),
                        ],
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
        for (final (i, d) in disciplines.indexed)
          _DisciplineBar(
            title: d.title,
            bands: d.bands,
            colors: colors,
            delay: math.min(i, 12) * 70,
          ),
      ],
    );
  }
}

class _DisciplineBar extends StatelessWidget {
  const _DisciplineBar({
    required this.title,
    required this.bands,
    required this.colors,
    required this.delay,
  });
  final String title;
  final Map<TopicBand, int> bands;
  final Map<TopicBand, Color> colors;
  final int delay;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final total = bands.values.fold<int>(0, (m, x) => m + x);
    final learned = bands[TopicBand.mastered]! + bands[TopicBand.learned]!;
    return Semantics(
      label: '$title: $learned de $total aprendidos',
      excludeSemantics: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        spacing: 6,
        children: [
          Row(
            spacing: 8,
            children: [
              Expanded(
                child: Text(
                  title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: t.labelLarge,
                ),
              ),
              Text(
                '$learned/$total',
                style: t.labelLarge?.copyWith(
                  color: s.onSurfaceVariant,
                  fontFeatures: const [FontFeature.tabularFigures()],
                ),
              ),
            ],
          ),
          ClipRRect(
            borderRadius: BorderRadius.circular(6),
            child: SizedBox(
              height: 10,
              child: LayoutBuilder(
                builder: (context, box) => Reveal(
                  duration: Duration(milliseconds: 700 + delay),
                  curve: Interval(
                    delay / (700 + delay),
                    1,
                    curve: Curves.easeOutCubic,
                  ),
                  // Segments grow from the left over the "not started" track.
                  builder: (context, v) => ColoredBox(
                    color: colors[TopicBand.notStarted]!,
                    child: Row(
                      children: [
                        for (final b in TopicBand.values.take(3))
                          SizedBox(
                            width: total == 0
                                ? 0
                                : box.maxWidth * bands[b]! / total * v,
                            child: ColoredBox(color: colors[b]!),
                          ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _DonutPainter extends CustomPainter {
  const _DonutPainter({required this.parts, required this.t});
  final List<(double, Color)> parts;
  final double t;
  @override
  void paint(Canvas canvas, Size size) {
    const stroke = 12.0;
    final rect = (Offset.zero & size).deflate(stroke / 2);
    var start = -math.pi / 2;
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke;
    final sweepTotal = math.pi * 2 * t;
    var used = 0.0;
    for (final (share, color) in parts) {
      if (share <= 0) continue;
      final sweep = math.min(math.pi * 2 * share, sweepTotal - used);
      if (sweep <= 0) break;
      canvas.drawArc(rect, start, sweep, false, paint..color = color);
      start += sweep;
      used += sweep;
    }
  }

  @override
  bool shouldRepaint(_DonutPainter old) => old.t != t || old.parts != parts;
}

class _Counters extends StatelessWidget {
  const _Counters({required this.activity});
  final Activity activity;
  @override
  Widget build(BuildContext context) {
    final a = activity;
    return Column(
      children: [
        StudyTile(
          title: '${a.sessionsCompleted} sessões concluídas',
          subtitle: '${a.perfectSessions} sem erros',
          icon: symbol(
            context,
            CupertinoIcons.checkmark_circle,
            Icons.task_alt_rounded,
          ),
        ),
        StudyTile(
          title: '${a.theoryReads} teorias lidas',
          subtitle: 'Primeira leitura de cada teoria',
          icon: symbol(
            context,
            CupertinoIcons.doc_text,
            Icons.article_outlined,
          ),
        ),
      ],
    );
  }
}
