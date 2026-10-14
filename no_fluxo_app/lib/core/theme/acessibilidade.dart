/// Opções de acessibilidade — as mesmas cinco do menu do site
/// (`a11y-options.ts`): alto contraste, texto ampliado, fonte de leitura
/// Lexend, reduzir movimento e foco reforçado.
///
/// Persistidas no aparelho e lidas antes do runApp (como o tema), para o
/// primeiro frame já sair com a fonte e a escala certas.
library;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

enum OpcaoAcessibilidade {
  altoContraste(
    'a11y_alto_contraste',
    'Alto contraste',
    'Bordas e textos secundários mais fortes',
    Icons.contrast,
  ),
  textoAmpliado(
    'a11y_texto_ampliado',
    'Texto ampliado',
    '12,5% maior em todo o app',
    Icons.text_increase,
  ),
  fonteLeitura(
    'a11y_fonte_leitura',
    'Fonte de leitura Lexend',
    'Letras mais espaçadas, mais fáceis de ler',
    Icons.font_download_outlined,
  ),
  reduzirMovimento(
    'a11y_reduzir_movimento',
    'Reduzir movimento',
    'Sem animações nas trocas de tela',
    Icons.motion_photos_off_outlined,
  ),
  focoReforcado(
    'a11y_foco_reforcado',
    'Foco reforçado',
    'Destaque amarelo no item em foco ao navegar pelo teclado',
    Icons.center_focus_strong_outlined,
  );

  final String chave;
  final String titulo;
  final String descricao;
  final IconData icone;

  const OpcaoAcessibilidade(
    this.chave,
    this.titulo,
    this.descricao,
    this.icone,
  );
}

/// Conjunto de opções ligadas.
typedef OpcoesAcessibilidade = Set<OpcaoAcessibilidade>;

Future<OpcoesAcessibilidade> carregarAcessibilidadeSalva() async {
  final prefs = await SharedPreferences.getInstance();
  return {
    for (final o in OpcaoAcessibilidade.values)
      if (prefs.getBool(o.chave) ?? false) o,
  };
}

class AcessibilidadeNotifier extends Notifier<OpcoesAcessibilidade> {
  AcessibilidadeNotifier([this._inicial = const {}]);

  final OpcoesAcessibilidade _inicial;

  @override
  OpcoesAcessibilidade build() => _inicial;

  Future<void> definir(OpcaoAcessibilidade opcao, bool ligada) async {
    state = {
      for (final o in state)
        if (o != opcao) o,
      if (ligada) opcao,
    };
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(opcao.chave, ligada);
  }
}

final acessibilidadeProvider =
    NotifierProvider<AcessibilidadeNotifier, OpcoesAcessibilidade>(
      AcessibilidadeNotifier.new,
    );

/// Amarelo do foco reforçado (mesmo do site).
const kCorFocoReforcado = Color(0xFFFACC15);

/// Fator do "Texto ampliado" (+12,5%, como no site).
const double kFatorTextoAmpliado = 1.125;

/// Aplica as opções que dependem do tema.
ThemeData aplicarAcessibilidade(ThemeData tema, OpcoesAcessibilidade opcoes) {
  var resultado = tema;
  if (opcoes.contains(OpcaoAcessibilidade.fonteLeitura)) {
    resultado = resultado.copyWith(
      textTheme: GoogleFonts.lexendTextTheme(resultado.textTheme),
      primaryTextTheme: GoogleFonts.lexendTextTheme(resultado.primaryTextTheme),
    );
  }
  if (opcoes.contains(OpcaoAcessibilidade.altoContraste)) {
    final escuro = resultado.brightness == Brightness.dark;
    final forte = escuro ? Colors.white70 : Colors.black87;
    resultado = resultado.copyWith(
      colorScheme: resultado.colorScheme.copyWith(
        outline: forte,
        outlineVariant: forte,
        onSurfaceVariant: escuro ? Colors.white : Colors.black,
      ),
      dividerColor: forte,
    );
  }
  if (opcoes.contains(OpcaoAcessibilidade.focoReforcado)) {
    resultado = resultado.copyWith(
      focusColor: kCorFocoReforcado.withValues(alpha: 0.45),
      inputDecorationTheme: resultado.inputDecorationTheme.copyWith(
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
          borderSide: const BorderSide(color: kCorFocoReforcado, width: 3),
        ),
      ),
    );
  }
  if (opcoes.contains(OpcaoAcessibilidade.reduzirMovimento)) {
    resultado = resultado.copyWith(
      pageTransitionsTheme: const PageTransitionsTheme(
        builders: {
          TargetPlatform.android: _SemTransicao(),
          TargetPlatform.iOS: _SemTransicao(),
          TargetPlatform.macOS: _SemTransicao(),
        },
      ),
    );
  }
  return resultado;
}

/// Opções que dependem do MediaQuery (escala de texto, animações).
MediaQueryData aplicarAcessibilidadeMedia(
  MediaQueryData media,
  OpcoesAcessibilidade opcoes,
) {
  final ampliado = opcoes.contains(OpcaoAcessibilidade.textoAmpliado);
  return media.copyWith(
    textScaler: ampliado
        ? TextScaler.linear(media.textScaler.scale(1) * kFatorTextoAmpliado)
        : media.textScaler,
    disableAnimations:
        media.disableAnimations ||
        opcoes.contains(OpcaoAcessibilidade.reduzirMovimento),
    highContrast:
        media.highContrast ||
        opcoes.contains(OpcaoAcessibilidade.altoContraste),
  );
}

class _SemTransicao extends PageTransitionsBuilder {
  const _SemTransicao();

  @override
  Widget buildTransitions<T>(
    PageRoute<T> route,
    BuildContext context,
    Animation<double> animation,
    Animation<double> secondaryAnimation,
    Widget child,
  ) => child;
}
