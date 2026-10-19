import 'package:flutter/material.dart';

/// Original decorative study artwork; never represents completion or metrics.
class StudyArtwork extends StatelessWidget {
  const StudyArtwork({super.key, this.network = false, this.height = 150});
  final bool network;
  final double height;
  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      height: height,
      width: height * 1.25,
      child: CustomPaint(
        painter: _StudyArt(Theme.of(context).colorScheme, network),
      ),
    ),
  );
}

class _StudyArt extends CustomPainter {
  _StudyArt(this.scheme, this.network);
  final ColorScheme scheme;
  final bool network;
  @override
  void paint(Canvas canvas, Size size) {
    canvas.save();
    canvas.scale(size.width / 200, size.height / 160);
    final ink = Paint()
      ..color = scheme.onSurface.withValues(alpha: .65)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;
    final accent = Paint()
      ..color = scheme.primary
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2
      ..strokeCap = StrokeCap.round;
    void paper(Rect rect, Color color, [double radius = 12]) {
      final shape = RRect.fromRectAndRadius(rect, Radius.circular(radius));
      canvas.drawRRect(shape, Paint()..color = color);
      canvas.drawRRect(shape, ink);
    }

    // Offset page creates a material plane instead of a floating stock icon.
    paper(const Rect.fromLTWH(38, 24, 124, 120), scheme.surfaceContainerLow);
    paper(const Rect.fromLTWH(24, 12, 128, 122), scheme.surface);
    for (var i = 0; i < 6; i++) {
      canvas.drawLine(Offset(20, 30 + i * 16), Offset(31, 30 + i * 16), ink);
    }
    if (network) {
      // Substantial server rack with a real routing structure.
      for (var i = 0; i < 3; i++) {
        paper(
          Rect.fromLTWH(46, 30 + i * 26, 68, 20),
          scheme.surfaceContainerLow,
          5,
        );
        canvas.drawLine(Offset(57, 40 + i * 26), Offset(79, 40 + i * 26), ink);
        canvas.drawCircle(
          Offset(102, 40 + i * 26),
          2.5,
          Paint()..color = scheme.primary,
        );
      }
      canvas.drawPath(
        Path()
          ..moveTo(114, 67)
          ..lineTo(137, 67)
          ..lineTo(137, 110)
          ..lineTo(162, 110),
        accent,
      );
      paper(const Rect.fromLTWH(151, 92, 35, 34), scheme.primaryContainer, 8);
      canvas.drawLine(const Offset(161, 102), const Offset(176, 102), accent);
      canvas.drawLine(const Offset(161, 110), const Offset(172, 110), ink);
      canvas.drawLine(const Offset(165, 134), const Offset(177, 134), ink);
      canvas.drawLine(const Offset(171, 126), const Offset(171, 134), ink);
    } else {
      // Open pages, text and a question card explain theory and practice.
      final pages = Path()
        ..moveTo(46, 40)
        ..quadraticBezierTo(69, 29, 90, 40)
        ..quadraticBezierTo(111, 29, 134, 40)
        ..lineTo(134, 95)
        ..quadraticBezierTo(111, 83, 90, 95)
        ..quadraticBezierTo(69, 83, 46, 95)
        ..close();
      canvas.drawPath(pages, Paint()..color = scheme.primaryContainer);
      canvas.drawPath(pages, ink);
      canvas.drawLine(const Offset(90, 40), const Offset(90, 94), ink);
      for (var i = 0; i < 3; i++) {
        canvas.drawLine(Offset(55, 51 + i * 11), Offset(79, 51 + i * 11), ink);
        canvas.drawLine(
          Offset(102, 51 + i * 11),
          Offset(125, 51 + i * 11),
          ink,
        );
      }
      paper(const Rect.fromLTWH(126, 104, 54, 36), scheme.surface, 8);
      canvas.drawCircle(const Offset(138, 116), 3, accent);
      canvas.drawLine(const Offset(148, 116), const Offset(169, 116), ink);
      canvas.drawCircle(const Offset(138, 129), 3, ink);
      canvas.drawLine(const Offset(148, 129), const Offset(161, 129), ink);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_StudyArt old) =>
      old.scheme != scheme || old.network != network;
}
