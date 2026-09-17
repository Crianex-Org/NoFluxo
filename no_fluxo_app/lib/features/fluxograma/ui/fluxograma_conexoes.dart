import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/curso_model.dart';

/// Conexões de pré-requisito desenhadas sobre o fluxograma — porte mobile do
/// `PrerequisiteConnections.svelte` do site. Os modos são os mesmos de lá;
/// no celular o "hover" do modo direto vira o toque no card.
enum ModoConexoes {
  desligado('Desligadas', Icons.visibility_off_outlined),
  direto('Da matéria tocada', Icons.hub_outlined),
  todas('Todas as conexões', Icons.account_tree_outlined);

  final String label;
  final IconData icone;
  const ModoConexoes(this.label, this.icone);
}

/// Modo escolhido no menu "Exibição" (padrão desligado, como no site).
final modoConexoesProvider = StateProvider<ModoConexoes>(
  (ref) => ModoConexoes.desligado,
);

/// Código da matéria destacada no modo [ModoConexoes.direto] (equivalente ao
/// `hoveredSubjectCode` do site). Null = nenhuma, nada é desenhado.
final materiaConexoesProvider = StateProvider<String?>((ref) => null);

/// Aresta direta de pré-requisito: [de] precisa ser cursada antes de [para].
class ArestaConexao {
  final String de;
  final String para;

  const ArestaConexao({required this.de, required this.para});
}

/// Todas as arestas diretas da matriz, a partir de `materia.preRequisitos`
/// (mesma fonte que o site usa para desenhar as linhas).
List<ArestaConexao> arestasDePreRequisito(CursoModel curso) => [
  for (final materia in curso.materias)
    for (final preReq in materia.preRequisitos)
      ArestaConexao(de: preReq.codigoMateria, para: materia.codigoMateria),
];

/// Cores das linhas — as mesmas do svg do site.
const corConexaoPreRequisito = Color(0xFFA78BFA);
const corConexaoDependente = Color(0xFF2DD4BF);

/// Paleta harmônica do modo "todas" (uma cor por aresta, círculo cromático).
const paletaConexoesTodas = <Color>[
  Color(0xFFA78BFA), // violeta
  Color(0xFF38BDF8), // azul claro
  Color(0xFF2DD4BF), // teal
  Color(0xFF34D399), // esmeralda
  Color(0xFFA3E635), // lima
  Color(0xFFFACC15), // amarelo
  Color(0xFFFB923C), // laranja
  Color(0xFFF87171), // vermelho claro
  Color(0xFFF472B6), // rosa
  Color(0xFFC084FC), // violeta claro
  Color(0xFF818CF8), // índigo
  Color(0xFF22D3EE), // ciano
];

/// Pinta as curvas de pré-requisito por cima dos cards. Recebe as posições
/// já medidas ([rects], código → retângulo no espaço do diagrama); quem mede
/// é a tela, via GlobalKey/RenderBox após cada frame.
class ConexoesPainter extends CustomPainter {
  final ModoConexoes modo;
  final String? selecionada;
  final List<ArestaConexao> arestas;
  final Map<String, Rect> rects;

  const ConexoesPainter({
    required this.modo,
    required this.selecionada,
    required this.arestas,
    required this.rects,
  });

  /// Comprimento da ponta de seta (mesma proporção do marker 9×8 do site).
  static const double _seta = 9;

  @override
  void paint(Canvas canvas, Size size) {
    if (modo == ModoConexoes.desligado || rects.isEmpty) return;

    if (modo == ModoConexoes.direto) {
      final codigo = selecionada;
      if (codigo == null) return;
      for (final aresta in arestas) {
        if (aresta.para == codigo) {
          _desenharAresta(
            canvas,
            aresta,
            cor: corConexaoPreRequisito,
            largura: 2,
            opacidade: 0.85,
          );
        } else if (aresta.de == codigo) {
          _desenharAresta(
            canvas,
            aresta,
            cor: corConexaoDependente,
            largura: 2,
            opacidade: 0.85,
          );
        }
      }
      return;
    }

    // Modo "todas": uma cor da paleta por aresta, traço mais translúcido.
    for (var i = 0; i < arestas.length; i++) {
      _desenharAresta(
        canvas,
        arestas[i],
        cor: paletaConexoesTodas[i % paletaConexoesTodas.length],
        largura: 2.5,
        opacidade: 0.5,
      );
    }
  }

  void _desenharAresta(
    Canvas canvas,
    ArestaConexao aresta, {
    required Color cor,
    required double largura,
    required double opacidade,
  }) {
    final de = rects[aresta.de];
    final para = rects[aresta.para];
    if (de == null || para == null) return;

    // Borda direita do card de origem → borda esquerda do destino, com a
    // curva parando antes da ponta da seta.
    final x1 = de.right;
    final y1 = de.center.dy;
    final x2 = para.left;
    final y2 = para.center.dy;
    final xCurva = x2 - _seta;

    // Mesma bezier do `getPath` do site: controle a 40% da distância, mín 40.
    final dx = (x2 - x1).abs();
    final controle = dx * 0.4 < 40 ? 40.0 : dx * 0.4;

    final traco = Paint()
      ..color = cor.withValues(alpha: opacidade)
      ..style = PaintingStyle.stroke
      ..strokeWidth = largura
      ..strokeCap = StrokeCap.round;

    final caminho = Path()
      ..moveTo(x1, y1)
      ..cubicTo(x1 + controle, y1, xCurva - controle, y2, xCurva, y2);
    canvas.drawPath(caminho, traco);

    // Ponta de seta apontando para o card de destino (sempre no eixo +x,
    // como o marker `orient="auto"` do site nessa mesma bezier).
    final ponta = Path()
      ..moveTo(xCurva, y2 - 4)
      ..lineTo(x2, y2)
      ..lineTo(xCurva, y2 + 4)
      ..close();
    canvas.drawPath(ponta, Paint()..color = cor.withValues(alpha: opacidade));
  }

  @override
  bool shouldRepaint(ConexoesPainter anterior) =>
      anterior.modo != modo ||
      anterior.selecionada != selecionada ||
      !identical(anterior.arestas, arestas) ||
      !mapEquals(anterior.rects, rects);
}
