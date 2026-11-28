import 'package:flutter/material.dart';

import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/progresso_calculator.dart';

/// Card expansível "Carga horária (SIGAA)" — paridade com o
/// CargaHorariaDashboard.svelte do site.
///
/// Fechado mostra o resumo (% total + realizado/exigido); expandido detalha
/// cada componente exigido/realizado/faltante e a projeção "+Xh se aprovado"
/// nas matérias em curso (MATR).
class CargaHorariaDashboardCard extends StatelessWidget {
  final ProgressoPerfil progresso;

  const CargaHorariaDashboardCard({super.key, required this.progresso});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final total = progresso.total;

    // Sem exigência total conhecida não há o que detalhar (matriz sem dado).
    if (!total.temExigencia) return const SizedBox.shrink();

    final simulacao = progresso.simulacaoMatr;

    return Card(
      clipBehavior: Clip.antiAlias,
      child: Theme(
        // Remove os divisores padrão do ExpansionTile (visual dos cards).
        data: Theme.of(context).copyWith(dividerColor: Colors.transparent),
        child: ExpansionTile(
          leading: Icon(
            Icons.school_outlined,
            color: context.plannerColors.tertiary,
            size: 22,
          ),
          title: Text('Carga horária (SIGAA)', style: tema.titleSmall),
          subtitle: Text(
            '${total.percentual.toStringAsFixed(0)}% • '
            '${formatarHorasPtBr(total.realizado)}h de '
            '${formatarHorasPtBr(total.exigido!)}h',
            style: tema.bodySmall?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
            ),
          ),
          childrenPadding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
          children: [
            _LinhaComponente(
              label: 'Obrigatória',
              natureza: progresso.obrigatoria,
              cor: AppColors.destaqueEquivalencia,
            ),
            const SizedBox(height: 12),
            _LinhaComponente(
              label: 'Optativa',
              natureza: progresso.optativa,
              cor: AppColors.destaqueOptativa,
            ),
            if (progresso.temComplementar) ...[
              const SizedBox(height: 12),
              _LinhaComponente(
                label: 'Complementar',
                natureza: progresso.complementar,
                cor: AppColors.destaqueModuloLivre,
              ),
            ],
            const SizedBox(height: 12),
            _LinhaComponente(
              label: 'Total',
              natureza: total,
              cor: context.plannerColors.primary,
            ),
            if (simulacao != null) ...[
              const SizedBox(height: 14),
              _ProjecaoMatr(simulacao: simulacao),
            ],
          ],
        ),
      ),
    );
  }
}

/// Linha de um componente curricular: exigido/realizado/faltam + % .
class _LinhaComponente extends StatelessWidget {
  final String label;
  final ProgressoNatureza natureza;
  final Color cor;

  const _LinhaComponente({
    required this.label,
    required this.natureza,
    required this.cor,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final temExigencia = natureza.temExigencia;

    final String detalhe;
    if (!temExigencia) {
      detalhe =
          'Realizado ${formatarHorasPtBr(natureza.realizado)}h • '
          'matriz não informa exigência';
    } else if (natureza.faltam > 0) {
      detalhe =
          'Realizado ${formatarHorasPtBr(natureza.realizado)}h • '
          'Exigido ${formatarHorasPtBr(natureza.exigido!)}h • '
          'Faltam ${formatarHorasPtBr(natureza.faltam)}h';
    } else {
      detalhe =
          'Realizado ${formatarHorasPtBr(natureza.realizado)}h • '
          'Exigido ${formatarHorasPtBr(natureza.exigido!)}h • Completo';
    }

    return Row(
      children: [
        Container(
          width: 44,
          height: 44,
          alignment: Alignment.center,
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            border: Border.all(color: cor.withValues(alpha: 0.6), width: 2),
            color: cor.withValues(alpha: 0.12),
          ),
          child: Text(
            temExigencia ? '${natureza.percentual.toStringAsFixed(0)}%' : '—',
            style: tema.labelMedium,
          ),
        ),
        const SizedBox(width: 12),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(label, style: tema.labelLarge),
              const SizedBox(height: 2),
              Text(
                detalhe,
                style: tema.bodySmall?.copyWith(
                  color: context.plannerColors.onSurfaceVariant,
                  height: 1.3,
                ),
              ),
            ],
          ),
        ),
      ],
    );
  }
}

/// Projeção "+Xh se aprovado": mesmo texto do site.
class _ProjecaoMatr extends StatelessWidget {
  final SimulacaoMatr simulacao;

  const _ProjecaoMatr({required this.simulacao});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.plannerColors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: context.plannerColors.outlineVariant),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(
            Icons.trending_up,
            size: 18,
            color: AppColors.destaqueModuloLivre,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text.rich(
              TextSpan(
                style: tema.bodySmall?.copyWith(
                  color: context.plannerColors.onSurfaceVariant,
                  height: 1.4,
                ),
                children: [
                  const TextSpan(
                    text: 'Se aprovar em todas as matérias em curso ',
                  ),
                  TextSpan(
                    text: '(+${formatarHorasPtBr(simulacao.chMatriculadas)}h)',
                    style: const TextStyle(
                      color: AppColors.destaqueModuloLivre,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const TextSpan(text: ', você fica com '),
                  TextSpan(
                    text: '${simulacao.percentualProjetado}%',
                    style: const TextStyle(
                      color: AppColors.destaqueModuloLivre,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  const TextSpan(text: ' integralizado no próximo semestre.'),
                ],
              ),
            ),
          ),
        ],
      ),
    );
  }
}
