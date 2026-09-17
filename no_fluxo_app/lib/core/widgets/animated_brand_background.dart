import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../theme/app_colors.dart';

/// Fundo animado da marca: manchas de gradiente roxo/rosa que derivam
/// lentamente sobre o fundo escuro. Minimalista e barato de renderizar
/// (gradientes radiais, sem blur de shader).
class AnimatedBrandBackground extends StatefulWidget {
  const AnimatedBrandBackground({super.key, this.child});

  final Widget? child;

  @override
  State<AnimatedBrandBackground> createState() =>
      _AnimatedBrandBackgroundState();
}

class _AnimatedBrandBackgroundState extends State<AnimatedBrandBackground>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 24),
  )..repeat();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        const ColoredBox(color: AppColors.background),
        AnimatedBuilder(
          animation: _controller,
          builder: (context, _) =>
              CustomPaint(painter: _BlobsPainter(_controller.value)),
        ),
        if (widget.child != null) widget.child!,
      ],
    );
  }
}

class _BlobsPainter extends CustomPainter {
  _BlobsPainter(this.t);

  /// Progresso do ciclo, 0..1.
  final double t;

  static const _blobs = [
    _Blob(AppColors.primary, 0.55, Offset(0.15, 0.12), 0.10, 0.0),
    _Blob(Color(0xFFEC4899), 0.50, Offset(0.90, 0.30), 0.08, 2.1),
    _Blob(AppColors.accent, 0.40, Offset(0.55, 0.95), 0.07, 4.2),
  ];

  @override
  void paint(Canvas canvas, Size size) {
    final angle = 2 * math.pi * t;
    for (final blob in _blobs) {
      final center = Offset(
        (blob.origin.dx + blob.drift * math.cos(angle + blob.phase)) *
            size.width,
        (blob.origin.dy + blob.drift * math.sin(angle + blob.phase)) *
            size.height,
      );
      final radius = blob.scale * size.shortestSide;
      final paint = Paint()
        ..shader = RadialGradient(
          colors: [
            blob.color.withValues(alpha: 0.22),
            blob.color.withValues(alpha: 0.0),
          ],
        ).createShader(Rect.fromCircle(center: center, radius: radius));
      canvas.drawCircle(center, radius, paint);
    }
  }

  @override
  bool shouldRepaint(_BlobsPainter oldDelegate) => oldDelegate.t != t;
}

class _Blob {
  const _Blob(this.color, this.scale, this.origin, this.drift, this.phase);

  final Color color;

  /// Raio como fração do menor lado da tela.
  final double scale;

  /// Posição base em coordenadas relativas (0..1).
  final Offset origin;

  /// Amplitude do movimento circular, relativa ao tamanho da tela.
  final double drift;

  /// Defasagem para os blobs não se moverem em sincronia.
  final double phase;
}
