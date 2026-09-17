import 'dart:math' as math;

import 'package:flutter/material.dart';

/// Logo NOFLX UNB em neon com energia circulando o anel.
///
/// A logo é empilhada em duas camadas (anel e texto). Sobre o anel roda um
/// [SweepGradient] com dois setores brilhantes, aplicado via [ShaderMask] em
/// `BlendMode.modulate`: as regiões fora do brilho ficam levemente roxas e o
/// setor iluminado mantém o branco original — parece um raio percorrendo a
/// borda. O texto fica estático por cima.
class NeonLogo extends StatefulWidget {
  const NeonLogo({super.key, this.width = 280});

  final double width;

  @override
  State<NeonLogo> createState() => _NeonLogoState();
}

class _NeonLogoState extends State<NeonLogo>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: const Duration(seconds: 4),
  )..repeat();

  // Tom base das partes "apagadas" do anel durante o ciclo. Claro o
  // suficiente para o anel continuar legível, escuro o bastante para o
  // setor iluminado se destacar.
  static const _dim = Color(0xFFB07BE8);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ring = Image.asset('assets/images/noflx_logo_ring.png');
    final text = Image.asset('assets/images/noflx_logo_text.png');

    return SizedBox(
      width: widget.width,
      child: Stack(
        children: [
          AnimatedBuilder(
            animation: _controller,
            builder: (context, child) => ShaderMask(
              shaderCallback: (bounds) => SweepGradient(
                center: Alignment.center,
                transform: GradientRotation(2 * math.pi * _controller.value),
                colors: const [
                  Colors.white,
                  _dim,
                  _dim,
                  Colors.white,
                  _dim,
                  _dim,
                  Colors.white,
                ],
                stops: const [0.0, 0.12, 0.38, 0.5, 0.62, 0.88, 1.0],
              ).createShader(bounds),
              blendMode: BlendMode.modulate,
              child: child,
            ),
            child: ring,
          ),
          text,
        ],
      ),
    );
  }
}
