import 'package:flutter/material.dart';

import '../../../core/models/materia_model.dart';
import '../../../core/models/user_model.dart';
import '../domain/status_resolver.dart';

/// Etiquetas dos cards do fluxograma, na mesma semântica do site
/// (`components/fluxograma/cards/SubjectCard.svelte` +
/// `components/materia/MateriaNaturezaBadge.svelte`).
///
/// A decisão de "qual etiqueta esta matéria recebe" é a função pura
/// [decidirEtiquetas]; o widget [MateriaEtiquetas] só desenha o resultado.

// ── Modelo das etiquetas (puro, sem Flutter) ─────────────────────────────────

/// Natureza da matéria em relação à matriz. `obrigatoria` não rende etiqueta —
/// é o caso normal e poluiria todo card.
enum NaturezaMateria {
  /// Caso normal da matriz: sem etiqueta.
  obrigatoria,

  /// Optativa comum (`opt.`): conta para a carga horária optativa.
  optativa,

  /// Optativa que é pré-requisito de alguma obrigatória (`optatória`): na
  /// prática o aluno vai precisar dela.
  optatoria,

  /// Componente cursado FORA da matriz (`mód. livre`): monitoria, eletiva de
  /// outro curso — os itens "#" do SIGAA, sintetizados com id negativo.
  moduloLivre,
}

/// Como a matéria foi concluída, quando não foi cursando normalmente.
enum ConquistaMateria {
  /// `equiv.` — cumprida por equivalência (`tipoDado == 'equivalencia'`).
  equivalencia,

  /// `aprov.` — aproveitamento de estudos (`status == 'CUMP'` no SIGAA).
  aproveitamento,
}

extension NaturezaMateriaX on NaturezaMateria {
  /// Rótulo curto exibido no card; null para obrigatória (não rende nada).
  String? get rotulo => switch (this) {
    NaturezaMateria.obrigatoria => null,
    NaturezaMateria.optativa => 'opt.',
    NaturezaMateria.optatoria => 'optatória',
    NaturezaMateria.moduloLivre => 'mód. livre',
  };
}

extension ConquistaMateriaX on ConquistaMateria {
  String get rotulo => switch (this) {
    ConquistaMateria.equivalencia => 'equiv.',
    ConquistaMateria.aproveitamento => 'aprov.',
  };

  /// Texto completo (tooltip + Semantics) — o rótulo do card é abreviado.
  String get descricao => switch (this) {
    ConquistaMateria.equivalencia => 'Concluída por equivalência',
    ConquistaMateria.aproveitamento =>
      'Aproveitamento de estudos: componente ganho por disciplina de outra '
          'instituição/curso',
  };
}

/// O que o card de uma matéria deve exibir de etiquetas.
@immutable
class EtiquetasMateria {
  /// Etiqueta de natureza (canto inferior direito, em cima).
  final NaturezaMateria natureza;

  /// Etiqueta de conquista (canto inferior direito, embaixo); null quando a
  /// matéria não foi concluída por equivalência nem por aproveitamento.
  final ConquistaMateria? conquista;

  /// Rótulos das obrigatórias que exigem esta optativa — só preenchido para
  /// [NaturezaMateria.optatoria], para explicar a etiqueta no tooltip.
  final List<String> exigidaPor;

  /// Pré-requisitos cumpridos (`✓`) ou pendentes (`!`); null quando a matéria
  /// não tem pré-requisito ou não há histórico do aluno (visitante).
  final bool? preRequisitosCumpridos;

  /// Quantas matérias esta destrava ("libera N"); 0 = não exibe.
  final int dependentes;

  const EtiquetasMateria({
    this.natureza = NaturezaMateria.obrigatoria,
    this.conquista,
    this.exigidaPor = const [],
    this.preRequisitosCumpridos,
    this.dependentes = 0,
  });

  /// Há indicador de pré-requisito (canto inferior esquerdo)?
  bool get temIndicadorPreRequisito =>
      preRequisitosCumpridos != null || dependentes > 0;

  /// Nada a desenhar — o card fica exatamente como era antes das etiquetas.
  bool get vazia =>
      natureza == NaturezaMateria.obrigatoria &&
      conquista == null &&
      !temIndicadorPreRequisito;

  /// Texto completo da etiqueta de natureza (tooltip + Semantics).
  String? get descricaoNatureza => switch (natureza) {
    NaturezaMateria.obrigatoria => null,
    NaturezaMateria.optativa =>
      'Optativa: não é exigida individualmente, mas conta para a carga '
          'horária optativa',
    NaturezaMateria.optatoria =>
      'Optatória: consta como optativa no SIGAA, mas é pré-requisito de '
          '${exigidaPor.join(', ')}. Na prática você vai precisar dela',
    NaturezaMateria.moduloLivre =>
      'Módulo livre: componente cursado fora da matriz do curso (monitoria, '
          'eletiva de outro curso). Conta para a carga horária de módulo livre',
  };

  /// Texto completo do indicador de pré-requisito (tooltip + Semantics).
  String? get descricaoPreRequisito {
    if (!temIndicadorPreRequisito) return null;
    final partes = <String>[
      if (preRequisitosCumpridos == true) 'Pré-requisitos cumpridos',
      if (preRequisitosCumpridos == false) 'Pré-requisitos pendentes',
      if (dependentes > 0)
        'libera $dependentes ${dependentes == 1 ? 'matéria' : 'matérias'}',
    ];
    return partes.join(' · ');
  }
}

/// Decide as etiquetas de uma matéria. Função PURA — é ela que os testes
/// cobrem; o widget não tem regra nenhuma.
///
/// Ordem das regras (idêntica ao `SubjectCard.svelte`):
/// 1. módulo livre vence tudo na natureza (id negativo = fora da matriz);
/// 2. optatória > optativa (optativa exigida por obrigatória);
/// 3. `equiv.` vence `aprov.` (equivalência é informação mais específica).
EtiquetasMateria decidirEtiquetas({
  required MateriaModel materia,
  required StatusMateria status,

  /// Registro do histórico do aluno para esta matéria (traz `tipoDado` e o
  /// `status` cru do SIGAA).
  DadosMateria? historico,

  /// Rótulos das obrigatórias que exigem esta matéria como pré-requisito.
  List<String> exigidaPor = const [],

  /// A matéria tem pré-requisitos na matriz?
  bool temPreRequisitos = false,

  /// Todos os pré-requisitos estão cumpridos?
  bool preRequisitosCumpridos = false,

  /// Quantas matérias esta destrava.
  int dependentes = 0,

  /// Há histórico do aluno (false = visitante: o site esconde o indicador de
  /// pré-requisito nesse caso, porque nada está cumprido ainda).
  bool comHistorico = false,
}) {
  final ehModuloLivre = materia.idMateria < 0;
  final ehOptativa = !ehModuloLivre && ehOptativaNaMatriz(materia);
  final ehOptatoria = ehOptativa && exigidaPor.isNotEmpty;

  final natureza = ehModuloLivre
      ? NaturezaMateria.moduloLivre
      : ehOptatoria
      ? NaturezaMateria.optatoria
      : ehOptativa
      ? NaturezaMateria.optativa
      : NaturezaMateria.obrigatoria;

  final concluida = status == StatusMateria.concluida;
  final porEquivalencia =
      concluida &&
      (historico?.tipoDado?.trim().toLowerCase()) == 'equivalencia';
  final porAproveitamento =
      concluida &&
      !porEquivalencia &&
      (historico?.status.trim().toUpperCase()) == 'CUMP';

  return EtiquetasMateria(
    natureza: natureza,
    conquista: porEquivalencia
        ? ConquistaMateria.equivalencia
        : porAproveitamento
        ? ConquistaMateria.aproveitamento
        : null,
    exigidaPor: ehOptatoria ? exigidaPor : const [],
    preRequisitosCumpridos: comHistorico && temPreRequisitos
        ? preRequisitosCumpridos
        : null,
    dependentes: comHistorico ? dependentes : 0,
  );
}

/// Atalho para a tela: extrai tudo o que [decidirEtiquetas] precisa do
/// [ResultadoStatus] já calculado.
EtiquetasMateria etiquetasDaMateria(
  MateriaModel materia,
  ResultadoStatus resultado,
) {
  final codigo = materia.codigoMateria;
  return decidirEtiquetas(
    materia: materia,
    status: resultado.statusDe(codigo),
    historico: resultado.historicoDe(codigo),
    // Tooltip com os NOMES das obrigatórias (o mapa guarda os códigos).
    exigidaPor: [
      for (final exigente in resultado.obrigatoriasQueExigem(codigo))
        resultado.nomeDe(exigente),
    ],
    temPreRequisitos: resultado.temPreRequisitos(codigo),
    preRequisitosCumpridos: resultado.preRequisitosCumpridos(codigo),
    dependentes: resultado.dependentesDe(codigo),
    comHistorico: resultado.temHistorico,
  );
}

// ── Widget ───────────────────────────────────────────────────────────────────

/// Cores espelhadas dos tokens Tailwind usados pelo site, para os dois
/// clientes mostrarem a mesma etiqueta com a mesma cor.
class _CoresEtiqueta {
  /// purple-500/90
  static const equivalencia = Color(0xE6A855F7);

  /// zinc-50/95 — branco DE PROPÓSITO: o verde-esmeralda sumia sobre o card
  /// verde de concluída.
  static const aproveitamento = Color(0xF2FAFAFA);

  /// emerald-900
  static const aproveitamentoTexto = Color(0xFF064E3B);

  /// teal-400/90
  static const moduloLivre = Color(0xE62DD4BF);

  /// amber-500/90
  static const optatoria = Color(0xE6F59E0B);

  /// blue-500/85
  static const optativa = Color(0xD93B82F6);

  /// green-500/72
  static const preRequisitoOk = Color(0xB822C55E);

  /// amber-500/72
  static const preRequisitoPendente = Color(0xB8F59E0B);
}

/// Faixa de etiquetas do rodapé do card: indicador de pré-requisito à
/// ESQUERDA, natureza + conquista empilhadas à DIREITA.
///
/// O card do app tem ~150px (contra ~220px do site), então tudo aqui é
/// dimensionado para caber: fonte 9, padding mínimo e cada lado limitado a
/// metade da largura (`Flexible` + `ellipsis`). Os rótulos abreviados são os
/// mesmos do site; o texto completo vai no tooltip/Semantics.
class MateriaEtiquetas extends StatelessWidget {
  final EtiquetasMateria etiquetas;

  const MateriaEtiquetas({super.key, required this.etiquetas});

  @override
  Widget build(BuildContext context) {
    if (etiquetas.vazia) return const SizedBox.shrink();

    final natureza = etiquetas.natureza;
    final conquista = etiquetas.conquista;

    return Padding(
      padding: const EdgeInsets.only(top: 6),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          // Esquerda: ✓ / ! e "libera N".
          Flexible(
            child: etiquetas.temIndicadorPreRequisito
                ? _IndicadorPreRequisito(etiquetas: etiquetas)
                : const SizedBox.shrink(),
          ),
          // Direita: natureza em cima, conquista embaixo.
          Flexible(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (natureza.rotulo != null)
                  _Etiqueta(
                    texto: natureza.rotulo!,
                    descricao: etiquetas.descricaoNatureza!,
                    fundo: switch (natureza) {
                      NaturezaMateria.moduloLivre => _CoresEtiqueta.moduloLivre,
                      NaturezaMateria.optatoria => _CoresEtiqueta.optatoria,
                      _ => _CoresEtiqueta.optativa,
                    },
                    corTexto: natureza == NaturezaMateria.optativa
                        ? Colors.white
                        : Colors.black,
                  ),
                if (conquista != null) ...[
                  if (natureza.rotulo != null) const SizedBox(height: 2),
                  _Etiqueta(
                    texto: conquista.rotulo,
                    descricao: conquista.descricao,
                    fundo: conquista == ConquistaMateria.equivalencia
                        ? _CoresEtiqueta.equivalencia
                        : _CoresEtiqueta.aproveitamento,
                    corTexto: conquista == ConquistaMateria.equivalencia
                        ? Colors.white
                        : _CoresEtiqueta.aproveitamentoTexto,
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// Chip de etiqueta: rótulo curto visível, texto completo no tooltip (que já
/// vira label de acessibilidade) e `ellipsis` para nunca quebrar o card.
/// Amostra de uma etiqueta para a legenda — mesma aparência da etiqueta real
/// do card, para o aluno reconhecer o que vê no fluxograma. Passe [natureza]
/// OU [conquista].
class EtiquetaExemplo extends StatelessWidget {
  final NaturezaMateria? natureza;
  final ConquistaMateria? conquista;

  const EtiquetaExemplo({super.key, this.natureza, this.conquista})
    : assert(
        natureza != null || conquista != null,
        'informe natureza ou conquista',
      );

  @override
  Widget build(BuildContext context) {
    if (conquista != null) {
      return _Etiqueta(
        texto: conquista!.rotulo,
        descricao: conquista!.descricao,
        fundo: conquista == ConquistaMateria.equivalencia
            ? _CoresEtiqueta.equivalencia
            : _CoresEtiqueta.aproveitamento,
        corTexto: conquista == ConquistaMateria.equivalencia
            ? Colors.white
            : _CoresEtiqueta.aproveitamentoTexto,
      );
    }
    return _Etiqueta(
      texto: natureza!.rotulo ?? '',
      descricao: natureza!.rotulo ?? '',
      fundo: switch (natureza!) {
        NaturezaMateria.moduloLivre => _CoresEtiqueta.moduloLivre,
        NaturezaMateria.optatoria => _CoresEtiqueta.optatoria,
        NaturezaMateria.optativa => _CoresEtiqueta.optativa,
        NaturezaMateria.obrigatoria => Colors.transparent,
      },
      corTexto: natureza == NaturezaMateria.optativa
          ? Colors.white
          : Colors.black,
    );
  }
}

class _Etiqueta extends StatelessWidget {
  final String texto;
  final String descricao;
  final Color fundo;
  final Color corTexto;

  const _Etiqueta({
    required this.texto,
    required this.descricao,
    required this.fundo,
    required this.corTexto,
  });

  @override
  Widget build(BuildContext context) {
    return Tooltip(
      message: descricao,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 1),
        decoration: BoxDecoration(
          color: fundo,
          borderRadius: BorderRadius.circular(4),
        ),
        child: Text(
          texto,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: TextStyle(
            fontSize: 9,
            height: 1.2,
            fontWeight: FontWeight.w600,
            color: corTexto,
          ),
        ),
      ),
    );
  }
}

/// `✓` / `!` + "libera N" no canto inferior esquerdo.
class _IndicadorPreRequisito extends StatelessWidget {
  final EtiquetasMateria etiquetas;

  const _IndicadorPreRequisito({required this.etiquetas});

  @override
  Widget build(BuildContext context) {
    final cumpridos = etiquetas.preRequisitosCumpridos;
    final texto = [
      if (cumpridos == true) '✓',
      if (cumpridos == false) '!',
      if (etiquetas.dependentes > 0) 'libera ${etiquetas.dependentes}',
    ].join(' ');

    return Tooltip(
      message: etiquetas.descricaoPreRequisito!,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
        decoration: BoxDecoration(
          color: cumpridos == false
              ? _CoresEtiqueta.preRequisitoPendente
              : _CoresEtiqueta.preRequisitoOk,
          borderRadius: BorderRadius.circular(8),
        ),
        child: Text(
          texto,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(
            fontSize: 9,
            height: 1.2,
            fontWeight: FontWeight.w700,
            color: Colors.white,
          ),
        ),
      ),
    );
  }
}
