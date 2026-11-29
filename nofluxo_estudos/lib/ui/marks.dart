import 'dart:math' as math;
import 'package:flutter/material.dart';
import 'theme.dart';

/// NoFluxo's own reward marks, drawn as vectors (no third-party symbols).
/// They echo the fluxograma: nodes joined by rounded orthogonal connectors.

/// Ofensiva: three nodes on an elbow connector. [progress] 0..1 lights the
/// connector and the nodes in order; 1 = fully lit, `lit:false` = grey.
class OfensivaPainter extends CustomPainter {
  const OfensivaPainter({
    required this.on,
    required this.off,
    required this.progress,
    required this.lit,
  });
  final Color on, off;
  final double progress;
  final bool lit;

  static List<Offset> nodes(Size s) => [
    Offset(s.width * .2, s.height * .78),
    Offset(s.width * .5, s.height * .5),
    Offset(s.width * .8, s.height * .22),
  ];

  Path connector(Size s) {
    final n = nodes(s);
    final r = s.width * .12;
    // Up from node 0, rounded corner, right into node 1; same to node 2.
    return Path()
      ..moveTo(n[0].dx, n[0].dy)
      ..lineTo(n[0].dx, n[1].dy + r)
      ..quadraticBezierTo(n[0].dx, n[1].dy, n[0].dx + r, n[1].dy)
      ..lineTo(n[1].dx, n[1].dy)
      ..lineTo(n[1].dx, n[2].dy + r)
      ..quadraticBezierTo(n[1].dx, n[2].dy, n[1].dx + r, n[2].dy)
      ..lineTo(n[2].dx, n[2].dy);
  }

  @override
  void paint(Canvas canvas, Size size) {
    final stroke = math.max(2.0, size.width * .1);
    final line = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final path = connector(size);
    canvas.drawPath(path, line..color = off);
    final t = lit ? progress.clamp(0.0, 1.0) : 0.0;
    if (t > 0) {
      for (final metric in path.computeMetrics()) {
        canvas.drawPath(
          metric.extractPath(0, metric.length * t),
          line..color = on,
        );
      }
    }
    final radius = size.width * .13;
    final n = nodes(size);
    for (var i = 0; i < n.length; i++) {
      // Node i lights when the pulse reaches it (0, .5, 1 along the path).
      final reached = lit && t >= i / (n.length - 1) - .001;
      canvas.drawCircle(n[i], radius, Paint()..color = reached ? on : off);
    }
  }

  @override
  bool shouldRepaint(OfensivaPainter old) =>
      old.progress != progress ||
      old.lit != lit ||
      old.on != on ||
      old.off != off;
}

/// Static ofensiva mark (pills, week strip, calendar, profile).
class OfensivaMark extends StatelessWidget {
  const OfensivaMark({
    super.key,
    this.size = 22,
    this.lit = true,
    this.onBrand = false,
  });
  final double size;
  final bool lit, onBrand;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return ExcludeSemantics(
      child: CustomPaint(
        size: Size.square(size),
        painter: OfensivaPainter(
          on: onBrand ? p.streakOnBrand : p.streak,
          // Opaque so the connector and nodes never darken where they overlap.
          off: onBrand
              ? Color.alphaBlend(p.onBrand.withValues(alpha: .35), p.brandDeep)
              : Color.alphaBlend(
                  Theme.of(context).colorScheme.outline.withValues(alpha: .5),
                  Theme.of(context).colorScheme.surface,
                ),
          progress: 1,
          lit: lit,
        ),
      ),
    );
  }
}

/// Animated ofensiva for rare moments: the pulse runs along the connector
/// and the nodes light in order, once. Reduce Motion → final frame, no ticker.
class OfensivaIgnite extends StatefulWidget {
  const OfensivaIgnite({
    super.key,
    required this.days,
    this.animate = true,
    this.size = 96,
    this.caption = true,
  });
  final int days;
  final bool animate, caption;
  final double size;
  @override
  State<OfensivaIgnite> createState() => _OfensivaIgniteState();
}

class _OfensivaIgniteState extends State<OfensivaIgnite>
    with SingleTickerProviderStateMixin {
  late final AnimationController controller;
  @override
  void initState() {
    super.initState();
    controller = AnimationController(
      vsync: this,
      // Includes a short lead-in; the delay lives in the curves (no timers).
      duration: const Duration(milliseconds: 1450),
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final still = !widget.animate || MediaQuery.disableAnimationsOf(context);
    if (still) {
      controller.value = 1;
    } else if (controller.value == 0 && !controller.isAnimating) {
      controller.forward();
    }
  }

  @override
  void dispose() {
    controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final pulse = CurvedAnimation(
      parent: controller,
      curve: const Interval(.24, .82, curve: Curves.easeInOutCubic),
    );
    final roll = CurvedAnimation(
      parent: controller,
      curve: const Interval(.66, 1, curve: Curves.easeOutCubic),
    );
    final style = t.headlineMedium?.copyWith(
      color: p.onBrand,
      fontWeight: FontWeight.w900,
      fontFeatures: const [FontFeature.tabularFigures()],
    );
    return Semantics(
      label: '${widget.days} ${widget.days == 1 ? 'dia' : 'dias'} de ofensiva',
      child: ExcludeSemantics(
        child: AnimatedBuilder(
          animation: controller,
          builder: (context, _) => Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CustomPaint(
                size: Size.square(widget.size),
                painter: OfensivaPainter(
                  on: p.streakOnBrand,
                  off: Color.alphaBlend(
                    p.onBrand.withValues(alpha: .3),
                    p.brandDeep,
                  ),
                  progress: pulse.value,
                  lit: true,
                ),
              ),
              if (widget.caption) ...[
                const SizedBox(height: 6),
                ClipRect(
                  child: SizedBox(
                    height: 40,
                    child: Stack(
                      alignment: Alignment.center,
                      children: [
                        for (final (n, shift) in [
                          (widget.days - 1, -roll.value),
                          (widget.days, 1 - roll.value),
                        ])
                          if (n >= 0)
                            FractionalTranslation(
                              translation: Offset(0, shift),
                              child: Text('$n', style: style),
                            ),
                      ],
                    ),
                  ),
                ),
                Text(
                  'dias de estudo',
                  style: t.labelMedium?.copyWith(color: p.onBrandMuted),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// XP token: a node with an outgoing rounded connector (the fluxograma's
/// "libera" link), in gold. Always shown next to a number.
class XpMark extends StatelessWidget {
  const XpMark({super.key, this.size = 18, this.onBrand = false});
  final double size;
  final bool onBrand;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    return ExcludeSemantics(
      child: CustomPaint(
        size: Size.square(size),
        painter: _XpPainter(onBrand ? p.xpOnBrand : p.xp),
      ),
    );
  }
}

class _XpPainter extends CustomPainter {
  const _XpPainter(this.color);
  final Color color;
  @override
  void paint(Canvas canvas, Size s) {
    final stroke = math.max(2.0, s.width * .13);
    final paint = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = stroke
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    // Square node (a tiny matéria card) …
    final card = RRect.fromRectAndRadius(
      Rect.fromLTWH(s.width * .1, s.height * .1, s.width * .46, s.height * .46),
      Radius.circular(s.width * .1),
    );
    canvas.drawRRect(card, paint..style = PaintingStyle.fill);
    paint.style = PaintingStyle.stroke;
    // … releasing a connector down and right into a filled dot.
    final r = s.width * .14;
    final x = s.width * .33, end = Offset(s.width * .82, s.height * .8);
    canvas.drawPath(
      Path()
        ..moveTo(x, s.height * .56)
        ..lineTo(x, end.dy - r)
        ..quadraticBezierTo(x, end.dy, x + r, end.dy)
        ..lineTo(end.dx - s.width * .1, end.dy),
      paint,
    );
    canvas.drawCircle(end, s.width * .12, paint..style = PaintingStyle.fill);
  }

  @override
  bool shouldRepaint(_XpPainter old) => old.color != color;
}

/// "NÍVEL n" pill in the fluxograma's "SEMESTRE n" header style.
class LevelPill extends StatelessWidget {
  const LevelPill({super.key, required this.level, this.onBrand = false});
  final int level;
  final bool onBrand;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    return Semantics(
      label: 'Nível $level',
      child: ExcludeSemantics(
        child: DecoratedBox(
          decoration: ShapeDecoration(
            color: onBrand ? p.brandDeep : p.brandSoft,
            shape: RoundedSuperellipseBorder(
              borderRadius: BorderRadius.circular(10),
              side: BorderSide(
                color: onBrand ? p.xpOnBrand : p.brand.withValues(alpha: .35),
                width: onBrand ? 2 : 1,
              ),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            child: Text(
              'NÍVEL $level',
              style: t.labelLarge?.copyWith(
                color: onBrand ? p.onBrand : p.brandInk,
                fontWeight: FontWeight.w800,
                letterSpacing: 1,
              ),
            ),
          ),
        ),
      ),
    );
  }
}
