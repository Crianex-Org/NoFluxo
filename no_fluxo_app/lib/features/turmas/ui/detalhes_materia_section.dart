import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../data/detalhes_materia_repository.dart';
import '../data/turmas_providers.dart';

/// Pré-requisitos e equivalências da matéria no detalhe da tela de Turmas —
/// mesma informação da busca de disciplinas do site: expressão original do
/// SIGAA + chips "código · nome" das matérias resolvidas da expressão lógica.
class DetalhesMateriaSection extends ConsumerWidget {
  final String codigoMateria;

  const DetalhesMateriaSection({super.key, required this.codigoMateria});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detalhes = ref.watch(detalhesMateriaProvider(codigoMateria));

    return detalhes.when(
      loading: () => Padding(
        padding: EdgeInsets.symmetric(vertical: 12),
        child: Text(
          'Carregando pré-requisitos e equivalências...',
          style: TextStyle(
            color: context.plannerColors.onSurfaceVariant,
            fontSize: 12,
          ),
        ),
      ),
      error: (_, _) => Padding(
        padding: EdgeInsets.symmetric(vertical: 12),
        child: Text(
          'Não foi possível carregar pré-requisitos e equivalências.',
          style: TextStyle(
            color: context.plannerColors.onSurfaceVariant,
            fontSize: 12,
          ),
        ),
      ),
      data: (dados) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _TituloSecao(
            sigla: 'PR',
            titulo: 'Pré-requisitos',
            cor: context.plannerColors.tertiary,
          ),
          const SizedBox(height: 8),
          if (dados.preRequisitos.isEmpty)
            const _TextoVazio('Nenhum pré-requisito registrado.')
          else
            for (final pr in dados.preRequisitos) ...[
              _CardPreRequisito(preRequisito: pr, detalhes: dados),
              const SizedBox(height: 8),
            ],
          const SizedBox(height: 12),
          const _TituloSecao(
            sigla: 'EQ',
            titulo: 'Equivalências',
            cor: AppColors.destaqueEquivalencia,
          ),
          const SizedBox(height: 8),
          if (dados.equivalencias.isEmpty)
            const _TextoVazio('Nenhuma equivalência registrada.')
          else
            for (final eq in dados.equivalencias) ...[
              _CardEquivalencia(equivalencia: eq, detalhes: dados),
              const SizedBox(height: 8),
            ],
        ],
      ),
    );
  }
}

class _TituloSecao extends StatelessWidget {
  final String sigla;
  final String titulo;
  final Color cor;

  const _TituloSecao({
    required this.sigla,
    required this.titulo,
    required this.cor,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Container(
          width: 22,
          height: 22,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: cor.withValues(alpha: 0.15),
            shape: BoxShape.circle,
            border: Border.all(color: cor.withValues(alpha: 0.6)),
          ),
          child: Text(
            sigla,
            style: TextStyle(
              color: cor,
              fontSize: 9,
              fontWeight: FontWeight.w700,
            ),
          ),
        ),
        const SizedBox(width: 8),
        Text(
          titulo,
          style: TextStyle(
            color: context.plannerColors.onSurface,
            fontSize: 14,
            fontWeight: FontWeight.w700,
          ),
        ),
      ],
    );
  }
}

class _TextoVazio extends StatelessWidget {
  final String texto;

  const _TextoVazio(this.texto);

  @override
  Widget build(BuildContext context) {
    return Text(
      texto,
      style: TextStyle(
        color: context.plannerColors.onSurfaceVariant,
        fontSize: 12,
      ),
    );
  }
}

/// Card de uma linha de pré-requisito: expressão original do SIGAA + chips
/// das matérias da expressão lógica; sem expressão, cai para a matéria
/// requerida direta (mesmo fallback do site).
class _CardPreRequisito extends StatelessWidget {
  final PreRequisitoDetalheModel preRequisito;
  final DetalhesMateriaModel detalhes;

  const _CardPreRequisito({required this.preRequisito, required this.detalhes});

  @override
  Widget build(BuildContext context) {
    final codigos = preRequisito.codigosDaExpressao;
    final expressao = (preRequisito.expressaoOriginal ?? '').trim();
    final codigoRequisito = (preRequisito.codigoRequisito ?? '').trim();

    return _CardExpressao(
      cor: context.plannerColors.tertiary,
      children: [
        if (expressao.isNotEmpty) ...[
          _RotuloExpressao(
            texto: 'Expressão de pré-requisito',
            cor: context.plannerColors.tertiary,
          ),
          const SizedBox(height: 4),
          _TextoExpressao(expressao),
        ],
        if (codigos.isNotEmpty) ...[
          if (expressao.isNotEmpty) const SizedBox(height: 8),
          const _SubtituloChips('Matérias na expressão'),
          const SizedBox(height: 4),
          _ChipsMaterias(
            codigos: codigos,
            detalhes: detalhes,
            cor: context.plannerColors.tertiary,
          ),
        ] else if (codigoRequisito.isNotEmpty) ...[
          if (expressao.isNotEmpty) const SizedBox(height: 8),
          const _SubtituloChips('Matéria requerida'),
          const SizedBox(height: 4),
          _ChipsMaterias(
            codigos: [codigoRequisito],
            detalhes: detalhes,
            cor: context.plannerColors.tertiary,
            nomeDireto: preRequisito.nomeRequisito,
          ),
        ],
      ],
    );
  }
}

/// Card de uma linha de equivalência: currículo específico (quando houver),
/// expressão original e chips das matérias equivalentes resolvidas.
class _CardEquivalencia extends StatelessWidget {
  final EquivalenciaDetalheModel equivalencia;
  final DetalhesMateriaModel detalhes;

  const _CardEquivalencia({required this.equivalencia, required this.detalhes});

  @override
  Widget build(BuildContext context) {
    final codigos = equivalencia.codigosDaExpressao;
    final expressao = (equivalencia.expressaoOriginal ?? '').trim();
    final curriculo = (equivalencia.curriculo ?? '').trim();

    return _CardExpressao(
      cor: AppColors.destaqueEquivalencia,
      children: [
        if (curriculo.isNotEmpty) ...[
          _RotuloExpressao(
            texto: 'Currículo específico: $curriculo',
            cor: AppColors.destaqueOptativa,
          ),
          const SizedBox(height: 6),
        ],
        if (expressao.isNotEmpty) ...[
          const _RotuloExpressao(
            texto: 'Expressão de equivalência',
            cor: AppColors.destaqueEquivalencia,
          ),
          const SizedBox(height: 4),
          _TextoExpressao(expressao),
        ],
        if (codigos.isNotEmpty) ...[
          if (expressao.isNotEmpty || curriculo.isNotEmpty)
            const SizedBox(height: 8),
          const _SubtituloChips('Matérias na equivalência'),
          const SizedBox(height: 4),
          _ChipsMaterias(
            codigos: codigos,
            detalhes: detalhes,
            cor: AppColors.destaqueEquivalencia,
          ),
        ],
      ],
    );
  }
}

class _CardExpressao extends StatelessWidget {
  final Color cor;
  final List<Widget> children;

  const _CardExpressao({required this.cor, required this.children});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.plannerColors.surfaceContainerLow,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: cor.withValues(alpha: 0.25)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: children,
      ),
    );
  }
}

class _RotuloExpressao extends StatelessWidget {
  final String texto;
  final Color cor;

  const _RotuloExpressao({required this.texto, required this.cor});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: cor.withValues(alpha: 0.15),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Text(
        texto,
        style: TextStyle(
          color: cor,
          fontSize: 10,
          fontWeight: FontWeight.w700,
          letterSpacing: 0.4,
        ),
      ),
    );
  }
}

class _TextoExpressao extends StatelessWidget {
  final String expressao;

  const _TextoExpressao(this.expressao);

  @override
  Widget build(BuildContext context) {
    return Text(
      expressao,
      style: TextStyle(color: context.plannerColors.onSurface, fontSize: 12.5),
    );
  }
}

class _SubtituloChips extends StatelessWidget {
  final String texto;

  const _SubtituloChips(this.texto);

  @override
  Widget build(BuildContext context) {
    return Text(
      texto,
      style: TextStyle(
        color: context.plannerColors.onSurfaceVariant,
        fontSize: 11,
        fontWeight: FontWeight.w600,
      ),
    );
  }
}

/// Chips "código · nome" das matérias resolvidas de uma expressão.
class _ChipsMaterias extends StatelessWidget {
  final List<String> codigos;
  final DetalhesMateriaModel detalhes;
  final Color cor;

  /// Nome já conhecido da linha da RPC (fallback da matéria requerida direta,
  /// que pode não estar em [DetalhesMateriaModel.nomePorCodigo]).
  final String? nomeDireto;

  const _ChipsMaterias({
    required this.codigos,
    required this.detalhes,
    required this.cor,
    this.nomeDireto,
  });

  String _rotulo(String codigo) {
    final resolvido = detalhes.rotuloChip(codigo);
    if (resolvido != codigo) return resolvido;
    final nome = (nomeDireto ?? '').trim();
    return nome.isEmpty ? codigo : '$codigo · $nome';
  }

  @override
  Widget build(BuildContext context) {
    return Wrap(
      spacing: 6,
      runSpacing: 6,
      children: [
        for (final codigo in codigos)
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: cor.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(999),
              border: Border.all(color: cor.withValues(alpha: 0.4)),
            ),
            child: Text(
              _rotulo(codigo),
              style: TextStyle(
                color: context.plannerColors.onSurface,
                fontSize: 11,
              ),
            ),
          ),
      ],
    );
  }
}
