import 'package:flutter/material.dart';

import '../../../core/models/materia_model.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/prerequisito_chain.dart';
import '../domain/status_resolver.dart';

/// Aba "Pré-requisitos" do modal: a cadeia navegável que, no mobile,
/// substitui as setas do fluxograma.
///
/// Cada matéria é tocável — [onAbrirMateria] troca o conteúdo do modal para
/// ela (o modal mantém uma pilha interna com botão de voltar), então o aluno
/// percorre a cadeia matéria a matéria sem sair do sheet.
class CadeiaPreRequisitosView extends StatelessWidget {
  final CadeiaPreRequisitos cadeia;
  final ResultadoStatus resultado;

  /// Chamado ao tocar numa matéria da cadeia ou dos dependentes.
  final void Function(MateriaModel materia) onAbrirMateria;

  const CadeiaPreRequisitosView({
    super.key,
    required this.cadeia,
    required this.resultado,
    required this.onAbrirMateria,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final temAlternativas = cadeia.regrasDiretas.any(
      (regra) => regra.temAlternativas,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (cadeia.vazia)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 12),
            child: Text(
              'Esta matéria não tem pré-requisitos.',
              style: tema.bodySmall?.copyWith(color: AppColors.mutedForeground),
            ),
          )
        else ...[
          if (temAlternativas) ...[
            _Aviso(
              icone: Icons.alt_route,
              cor: AppColors.destaqueEquivalencia,
              texto:
                  'Alguns pré-requisitos são alternativos: basta cumprir uma '
                  'das opções (marcadas como "opção").',
            ),
            const SizedBox(height: 12),
          ],
          if (cadeia.temCiclo) ...[
            _Aviso(
              icone: Icons.warning_amber_rounded,
              cor: AppColors.materiaAvailable,
              texto:
                  'A matriz registra um ciclo de pré-requisitos entre estas '
                  'matérias — confira no SIGAA antes de se planejar.',
            ),
            const SizedBox(height: 12),
          ],
          for (final camada in cadeia.camadas) ...[
            _TituloCamada(nivel: camada.nivel),
            const SizedBox(height: 6),
            for (final no in camada.materias)
              _ItemCadeia(
                codigo: no.codigo,
                nome: no.nome,
                status: resultado.statusDe(no.codigo),
                alternativa: !no.obrigatorio,
                emCiclo: no.emCiclo,
                onTap: no.materia == null
                    ? null
                    : () => onAbrirMateria(no.materia!),
              ),
            const SizedBox(height: 14),
          ],
          for (final regra in cadeia.regrasDiretas)
            if ((regra.expressaoOriginal ?? '').trim().isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Text(
                  'Regra do SIGAA: ${regra.expressaoOriginal!.trim()}',
                  style: AppTheme.codigoMateriaStyle(fontSize: 11),
                ),
              ),
        ],
        const SizedBox(height: 4),
        Text(
          cadeia.dependentesDiretos.isEmpty
              ? 'Não é pré-requisito de nenhuma matéria da matriz.'
              : 'Libera ${cadeia.dependentesDiretos.length} '
                    '${cadeia.dependentesDiretos.length == 1 ? "matéria" : "matérias"}',
          style: tema.titleSmall,
        ),
        const SizedBox(height: 6),
        for (final dependente in cadeia.dependentesDiretos)
          _ItemCadeia(
            codigo: dependente.codigoMateria,
            nome: dependente.nomeMateria,
            status: resultado.statusDe(dependente.codigoMateria),
            alternativa: false,
            emCiclo: false,
            liberada: true,
            onTap: () => onAbrirMateria(dependente),
          ),
      ],
    );
  }
}

class _TituloCamada extends StatelessWidget {
  final int nivel;

  const _TituloCamada({required this.nivel});

  @override
  Widget build(BuildContext context) {
    final rotulo = nivel == 1
        ? 'Pré-requisitos diretos'
        : 'Antes disso (nível $nivel)';
    return Row(
      children: [
        Container(
          padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
          decoration: BoxDecoration(
            color: AppColors.primary.withValues(alpha: 0.18),
            borderRadius: BorderRadius.circular(6),
          ),
          child: Text(
            'Nível $nivel',
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: AppColors.accent),
          ),
        ),
        const SizedBox(width: 8),
        Expanded(
          child: Text(rotulo, style: Theme.of(context).textTheme.titleSmall),
        ),
      ],
    );
  }
}

/// Linha tocável de uma matéria da cadeia (ou dos dependentes).
class _ItemCadeia extends StatelessWidget {
  final String codigo;
  final String nome;
  final StatusMateria status;
  final bool alternativa;
  final bool emCiclo;
  final bool liberada;
  final VoidCallback? onTap;

  const _ItemCadeia({
    required this.codigo,
    required this.nome,
    required this.status,
    required this.alternativa,
    required this.emCiclo,
    this.liberada = false,
    this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final cor = liberada
        ? AppColors.destaqueModuloLivre
        : AppColors.destaqueEquivalencia;

    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Material(
        color: AppColors.secondary,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(AppTheme.radius),
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppTheme.radius),
              border: Border.all(color: cor.withValues(alpha: 0.35)),
            ),
            child: Row(
              children: [
                Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    color: status.cor,
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: Colors.white.withValues(alpha: 0.15),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        codigo,
                        style: AppTheme.codigoMateriaStyle(
                          fontSize: 11,
                          color: cor,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        nome,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: tema.bodySmall,
                      ),
                      const SizedBox(height: 2),
                      Wrap(
                        spacing: 6,
                        runSpacing: 2,
                        children: [
                          Text(
                            status.label,
                            style: tema.labelSmall?.copyWith(
                              color: AppColors.mutedForeground,
                            ),
                          ),
                          if (alternativa)
                            Text(
                              '· opção',
                              style: tema.labelSmall?.copyWith(
                                color: AppColors.destaqueEquivalencia,
                              ),
                            ),
                          if (emCiclo)
                            Text(
                              '· ciclo',
                              style: tema.labelSmall?.copyWith(
                                color: AppColors.materiaAvailable,
                              ),
                            ),
                        ],
                      ),
                    ],
                  ),
                ),
                if (onTap != null)
                  const Icon(
                    Icons.chevron_right,
                    size: 18,
                    color: AppColors.mutedForeground,
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _Aviso extends StatelessWidget {
  final IconData icone;
  final Color cor;
  final String texto;

  const _Aviso({required this.icone, required this.cor, required this.texto});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: cor.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: cor.withValues(alpha: 0.35)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icone, size: 16, color: cor),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              texto,
              style: Theme.of(
                context,
              ).textTheme.labelSmall?.copyWith(height: 1.4),
            ),
          ),
        ],
      ),
    );
  }
}
