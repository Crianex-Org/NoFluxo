import 'dart:math' as math;
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'common.dart';
import 'path_ui.dart';
import 'theme.dart';

/// Path styles: matéria cards linked by fluxograma arrows ([cartoes]) is the
/// default; [fluxo] and [trilha] stay for comparison in the debug selector.
enum PathStyle { fluxo, trilha, cartoes }

PathStyle pathStyleFrom(String? value) => switch (value) {
  'fluxo' => PathStyle.fluxo,
  'trilha' => PathStyle.trilha,
  _ => PathStyle.cartoes,
};

/// Zigzag alignment (-1..1) for the i-th node of a trail, kept inside the
/// row: narrower below 360pt, a single column with large text.
double trailAlign(int i, double width, double textScale) {
  if (textScale > 1.3) return 0;
  const pattern = [0.0, -.55, -.85, -.55, 0, .55, .85, .55];
  // [width] is the content width (screen minus gutters): only very narrow
  // phones get a smaller swing.
  return pattern[i % pattern.length] * (width < 300 ? .6 : 1);
}

/// x of a node's center inside a row of [rowWidth] for a node of [nodeWidth].
double trailX(double align, double rowWidth, double nodeWidth) =>
    (rowWidth - nodeWidth) / 2 * (1 + align) + nodeWidth / 2;

const trailCircle = 64.0;
const trailCircleTop = 18.0;

/// Node width per style for a given row width.
double trailNodeWidth(PathStyle style, double rowWidth) =>
    style == PathStyle.cartoes ? math.max(200, rowWidth * .62) : 136;

/// One row of the trail. It paints only its own pieces of the fluxograma
/// arrows (UnB style: thin, square corners, filled triangle heads):
/// - incoming: from the row top straight down into the node's top, with a head;
/// - outgoing: out of the node's side toward the next node, across to its x,
///   then down to the row bottom (straight down when it is in the same column).
/// A unit header row instead carries the vertical through; the header's
/// opaque band covers it, so the arrow passes under the unit title.
class TrailRow extends StatelessWidget {
  const TrailRow({
    super.key,
    required this.style,
    required this.align,
    required this.child,
    this.nextAlign,
    this.incoming = false,
    this.header = false,
  });
  final PathStyle style;

  /// This node's alignment; for a header, the alignment of the arrow passing through.
  final double align;

  /// Where the arrow leaves for (null = trail ends here).
  final double? nextAlign;
  final bool incoming, header;
  final Widget child;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    return LayoutBuilder(
      builder: (context, box) {
        final w = box.maxWidth;
        final nodeW = trailNodeWidth(style, w);
        return CustomPaint(
          painter: _TrailPainter(
            color: s.outline,
            x: trailX(align, w, nodeW),
            nextX: nextAlign == null ? null : trailX(nextAlign!, w, nodeW),
            nodeHalf: style == PathStyle.cartoes ? nodeW / 2 : trailCircle / 2,
            nodeTop: style == PathStyle.cartoes ? 12 : trailCircleTop,
            exitY: style == PathStyle.cartoes
                ? 34
                : trailCircleTop + trailCircle / 2,
            incoming: incoming,
            header: header,
          ),
          child: header
              ? child
              : Padding(
                  padding: EdgeInsets.only(
                    top: style == PathStyle.cartoes ? 12 : trailCircleTop,
                    bottom: 22,
                  ),
                  child: Align(
                    alignment: Alignment(align, -1),
                    child: SizedBox(width: nodeW, child: child),
                  ),
                ),
        );
      },
    );
  }
}

class _TrailPainter extends CustomPainter {
  const _TrailPainter({
    required this.color,
    required this.x,
    required this.nextX,
    required this.nodeHalf,
    required this.nodeTop,
    required this.exitY,
    required this.incoming,
    required this.header,
  });
  final Color color;
  final double x, nodeHalf, nodeTop, exitY;
  final double? nextX;
  final bool incoming, header;
  static const head = 7.0;

  void arrowDown(Canvas canvas, Offset tip, Paint fill) => canvas.drawPath(
    Path()
      ..moveTo(tip.dx, tip.dy)
      ..lineTo(tip.dx - head * .7, tip.dy - head)
      ..lineTo(tip.dx + head * .7, tip.dy - head)
      ..close(),
    fill,
  );

  @override
  void paint(Canvas canvas, Size size) {
    final line = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.5;
    final fill = Paint()..color = color;
    if (header) {
      // Painted behind the header: its band hides the middle of this line.
      if (incoming && nextX != null) {
        canvas.drawLine(Offset(x, 0), Offset(x, size.height), line);
      }
      return;
    }
    if (incoming) {
      canvas.drawLine(Offset(x, 0), Offset(x, nodeTop - head), line);
      arrowDown(canvas, Offset(x, nodeTop), fill);
    }
    final nx = nextX;
    if (nx == null) return;
    // Leave from below the node's content (never through its title), turn a
    // square corner, run across to the next node's x, then down.
    final y = size.height - 11;
    canvas.drawPath(
      Path()
        ..moveTo(x, size.height - 20)
        ..lineTo(x, y)
        ..lineTo(nx, y)
        ..lineTo(nx, size.height),
      line,
    );
  }

  @override
  bool shouldRepaint(_TrailPainter old) =>
      old.x != x ||
      old.nextX != nextX ||
      old.incoming != incoming ||
      old.header != header ||
      old.color != color;
}

/// Circle stop of the trail: topic code inside, status color plus a status
/// badge (never color alone), title below, "SUGERIDO" when suggested.
class TrailCircleNode extends StatelessWidget {
  const TrailCircleNode({
    super.key,
    required this.title,
    required this.state,
    required this.onTap,
    this.current = false,
  });
  final String title;
  final NodeState state;
  final bool current;
  final VoidCallback onTap;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    final (code, name) = topicCode(title);
    final done = state == NodeState.learned || state == NodeState.mastered;
    final face = done
        ? p.success
        : state == NodeState.inProgress || current
        ? p.brand
        : s.surface;
    final ink = done || state == NodeState.inProgress || current
        ? p.onBrand
        : s.onSurfaceVariant;
    final c = statusColors(context, state);
    return Semantics(
      button: true,
      label:
          '${code == null ? 'Tópico' : 'Tópico $code'}, $name, ${nodeStateLabel(state)}${current ? ', sugerido agora' : ''}',
      hint: 'Abre detalhes',
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        type: MaterialType.transparency,
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox.square(
                dimension: trailCircle,
                child: Stack(
                  clipBehavior: Clip.none,
                  children: [
                    Container(
                      decoration: ShapeDecoration(
                        color: face,
                        shape: CircleBorder(
                          side: BorderSide(
                            color: current
                                ? p.brandDeep
                                : done
                                ? p.success
                                : s.outline,
                            width: current ? 3 : 1.5,
                          ),
                        ),
                      ),
                      alignment: Alignment.center,
                      child: code == null
                          ? Icon(
                              statusIcon(context, state),
                              color: ink,
                              size: 26,
                            )
                          : Text(
                              code,
                              style: t.titleMedium?.copyWith(
                                color: ink,
                                fontWeight: FontWeight.w900,
                                fontFeatures: const [
                                  FontFeature.tabularFigures(),
                                ],
                              ),
                            ),
                    ),
                    // Status badge: the state is never carried by color alone.
                    Positioned(
                      right: -4,
                      bottom: -4,
                      child: Container(
                        width: 24,
                        height: 24,
                        decoration: ShapeDecoration(
                          color: s.surface,
                          shape: CircleBorder(
                            side: BorderSide(color: c.stripe, width: 1.5),
                          ),
                        ),
                        child: Icon(
                          statusIcon(context, state),
                          size: 14,
                          color: c.ink,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 8),
              Text(
                name,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.center,
                style: t.labelLarge?.copyWith(
                  color: s.onSurface,
                  fontWeight: current ? FontWeight.w800 : FontWeight.w600,
                ),
              ),
              if (current) ...[
                const SizedBox(height: 6),
                DecoratedBox(
                  decoration: ShapeDecoration(
                    color: p.brand,
                    shape: RoundedSuperellipseBorder(
                      borderRadius: BorderRadius.circular(6),
                    ),
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 8,
                      vertical: 2,
                    ),
                    child: Text(
                      'SUGERIDO',
                      style: t.labelSmall?.copyWith(
                        color: p.onBrand,
                        fontWeight: FontWeight.w800,
                        letterSpacing: .6,
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Header of a unit inside a trail: label and counter on an opaque band that
/// the arrow passes under (the row's painter draws behind it).
class TrailUnitHeader extends StatelessWidget {
  const TrailUnitHeader({
    super.key,
    required this.title,
    required this.learned,
    required this.total,
  });
  final String title;
  final int learned, total;
  @override
  Widget build(BuildContext context) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final label = isUnitLabel(title) ? title.toUpperCase() : title;
    return Semantics(
      header: true,
      label: '$title, $learned de $total aprendidos',
      excludeSemantics: true,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(0, 10, 0, 14),
        child: DecoratedBox(
          decoration: ShapeDecoration(
            color: p.brandSoft,
            shape: RoundedSuperellipseBorder(
              borderRadius: BorderRadius.circular(10),
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: Row(
              spacing: 8,
              children: [
                Expanded(
                  child: Text(
                    label,
                    style: t.labelMedium?.copyWith(
                      color: p.brandInk,
                      fontWeight: FontWeight.w800,
                      letterSpacing: 1.1,
                    ),
                  ),
                ),
                Text(
                  '$learned/$total',
                  style: t.labelMedium?.copyWith(
                    color: p.brandInk,
                    fontWeight: FontWeight.w700,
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

/// Legend line for the trail styles.
class TrailLegend extends StatelessWidget {
  const TrailLegend({super.key, this.byOccurrence = false});
  final bool byOccurrence;
  @override
  Widget build(BuildContext context) {
    final s = Theme.of(context).colorScheme;
    final t = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        spacing: 6,
        children: [
          Icon(
            symbol(context, CupertinoIcons.arrow_down, Icons.south_rounded),
            size: 14,
            color: s.outline,
          ),
          Expanded(
            child: Text(
              byOccurrence
                  ? 'Setas: maior ocorrência nas provas'
                  : 'Setas: ordem do programa',
              style: t.labelMedium?.copyWith(color: s.onSurfaceVariant),
            ),
          ),
        ],
      ),
    );
  }
}
