import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:share_plus/share_plus.dart';

/// Exportar o fluxograma como imagem — porte mobile do `screenshot.ts` do
/// site (lá: html2canvas + download; aqui: RepaintBoundary + share sheet).
///
/// O boundary vive dentro do InteractiveViewer, então a captura sai sempre
/// em escala 1 e com o diagrama INTEIRO, independente de zoom/pan.

/// Chave do RepaintBoundary que envolve o diagrama. Top-level porque quem
/// captura é a AppBar e quem monta o boundary é a árvore do fluxograma
/// (só existe uma FluxogramaScreen por vez).
final fluxogramaDiagramaKey = GlobalKey();

/// Margem em volta da captura e raio dos cantos — valores do site
/// (`PADDING`/`BORDER_RADIUS` de screenshot.ts).
const double _margem = 32;
const double _raioCantos = 12;

/// Fator de nitidez da captura (o site também usa scale 2).
const double _escalaCaptura = 2;

/// Nome de arquivo amigável: `fluxograma-<curso-slug>-<aaaa-mm-dd>.png`.
String nomeArquivoFluxograma(String nomeCurso, {DateTime? agora}) {
  const acentos = {
    'á': 'a',
    'à': 'a',
    'â': 'a',
    'ã': 'a',
    'ä': 'a',
    'é': 'e',
    'ê': 'e',
    'è': 'e',
    'ë': 'e',
    'í': 'i',
    'î': 'i',
    'ì': 'i',
    'ï': 'i',
    'ó': 'o',
    'ô': 'o',
    'õ': 'o',
    'ò': 'o',
    'ö': 'o',
    'ú': 'u',
    'û': 'u',
    'ù': 'u',
    'ü': 'u',
    'ç': 'c',
    'ñ': 'n',
  };
  var slug = nomeCurso.trim().toLowerCase();
  acentos.forEach((de, para) => slug = slug.replaceAll(de, para));
  slug = slug
      .replaceAll(RegExp(r'[^a-z0-9]+'), '-')
      .replaceAll(RegExp(r'^-+|-+$'), '');
  if (slug.isEmpty) slug = 'curso';

  final data = agora ?? DateTime.now();
  final mes = data.month.toString().padLeft(2, '0');
  final dia = data.day.toString().padLeft(2, '0');
  return 'fluxograma-$slug-${data.year}-$mes-$dia.png';
}

/// Captura o diagrama, aplica a moldura (fundo + margem + cantos
/// arredondados) e abre o share sheet nativo.
///
/// Retorna null em sucesso ou uma mensagem de erro para exibir ao usuário.
Future<String?> exportarFluxogramaComoImagem({
  required String nomeCurso,
  required Color corFundo,
}) async {
  try {
    final renderObject = fluxogramaDiagramaKey.currentContext
        ?.findRenderObject();
    if (renderObject is! RenderRepaintBoundary) {
      return 'Fluxograma ainda não está visível para exportar.';
    }

    final captura = await renderObject.toImage(pixelRatio: _escalaCaptura);
    final png = await _emoldurarComoPng(captura, corFundo);
    captura.dispose();
    if (png == null) {
      return 'Não foi possível gerar a imagem do fluxograma.';
    }

    final resultado = await SharePlus.instance.share(
      ShareParams(
        files: [XFile.fromData(png, mimeType: 'image/png')],
        fileNameOverrides: [nomeArquivoFluxograma(nomeCurso)],
        subject: 'Fluxograma — $nomeCurso',
        text: 'Fluxograma de $nomeCurso (NoFluxo)',
      ),
    );
    if (resultado.status == ShareResultStatus.unavailable) {
      return 'Compartilhamento indisponível neste aparelho.';
    }
    return null;
  } catch (_) {
    return 'Não foi possível capturar a imagem do fluxograma.';
  }
}

/// Desenha a captura sobre um retângulo arredondado com margem — o mesmo
/// acabamento do `addPaddingAndRoundedCorners` do site.
Future<Uint8List?> _emoldurarComoPng(ui.Image origem, Color corFundo) async {
  const margem = _margem * _escalaCaptura;
  const raio = _raioCantos * _escalaCaptura;
  final largura = origem.width + margem * 2;
  final altura = origem.height + margem * 2;

  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRRect(
    RRect.fromRectAndRadius(
      Rect.fromLTWH(0, 0, largura, altura),
      const Radius.circular(raio),
    ),
    Paint()..color = corFundo,
  );
  canvas.drawImage(origem, const Offset(margem, margem), Paint());

  final imagem = await recorder.endRecording().toImage(
    largura.round(),
    altura.round(),
  );
  final bytes = await imagem.toByteData(format: ui.ImageByteFormat.png);
  imagem.dispose();
  return bytes?.buffer.asUint8List();
}
