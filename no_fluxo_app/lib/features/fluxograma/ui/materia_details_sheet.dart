import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/rotas.dart';
import '../../../core/models/curso_model.dart';
import '../../../core/models/equivalencia_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/models/user_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/edicao_status_materia.dart';
import '../domain/status_resolver.dart';
import '../providers/edicao_status_controller.dart';
import '../providers/unidade_carga.dart';
import 'prerequisite_chain_dialog.dart';

/// Abas do sheet de matéria: a cadeia topológica (padrão do toque no card,
/// como na visualização mobile do site) e os detalhes (ementa etc.).
enum AbaMateria { cadeia, detalhes }

/// Abre o bottom sheet da matéria tocada no fluxograma.
Future<void> mostrarDetalhesMateria(
  BuildContext context, {
  required MateriaModel materia,
  required CursoModel curso,
  required ResultadoStatus resultado,
  DadosMateria? dadosUsuario,
  AbaMateria abaInicial = AbaMateria.detalhes,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => MateriaDetailsSheet(
      materia: materia,
      curso: curso,
      resultado: resultado,
      dadosUsuario: dadosUsuario,
      abaInicial: abaInicial,
    ),
  );
}

/// Atalho para abrir o sheet direto na aba "Cadeia" (roadmap topológico).
Future<void> mostrarCadeiaPreRequisitos(
  BuildContext context, {
  required MateriaModel materia,
  required CursoModel curso,
  required ResultadoStatus resultado,
  DadosMateria? dadosUsuario,
}) {
  return mostrarDetalhesMateria(
    context,
    materia: materia,
    curso: curso,
    resultado: resultado,
    dadosUsuario: dadosUsuario,
    abaInicial: AbaMateria.cadeia,
  );
}

/// Sheet da matéria em duas abas — "Cadeia" (banner pode-cursar + roadmap
/// topológico + dependentes + transitivos, porte do dialog mobile do site) e
/// "Detalhes" (ementa, status, pré-requisitos, equivalências, edição manual
/// de status e atalho para as turmas).
class MateriaDetailsSheet extends ConsumerStatefulWidget {
  final MateriaModel materia;
  final CursoModel curso;
  final ResultadoStatus resultado;
  final DadosMateria? dadosUsuario;
  final AbaMateria abaInicial;

  const MateriaDetailsSheet({
    super.key,
    required this.materia,
    required this.curso,
    required this.resultado,
    this.dadosUsuario,
    this.abaInicial = AbaMateria.detalhes,
  });

  @override
  ConsumerState<MateriaDetailsSheet> createState() =>
      _MateriaDetailsSheetState();
}

class _MateriaDetailsSheetState extends ConsumerState<MateriaDetailsSheet> {
  late AbaMateria _aba = widget.abaInicial;

  MateriaModel get materia => widget.materia;
  CursoModel get curso => widget.curso;
  ResultadoStatus get resultado => widget.resultado;
  DadosMateria? get dadosUsuario => widget.dadosUsuario;

  String _norm(String codigo) => codigo.trim().toUpperCase();

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    // statusComHistorico (e não statusDe): matéria do "Módulo livre" está
    // fora da matriz — sem o fallback o chip contradiria o card tocado.
    final status = resultado.statusComHistorico(materia.codigoMateria);

    // Abre já expandido: a cadeia (roadmap + dependentes + transitivos) só
    // faz sentido vista inteira; dá para arrastar para baixo mesmo assim.
    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.92,
      minChildSize: 0.4,
      maxChildSize: 0.92,
      builder: (context, scrollController) => Column(
        children: [
          const SizedBox(height: 12),
          Container(
            width: 36,
            height: 4,
            decoration: BoxDecoration(
              color: context.plannerColors.outlineVariant,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(20, 16, 20, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SizedBox(
                  width: double.infinity,
                  child: Text(
                    materia.codigoMateria,
                    style: AppTheme.codigoMateriaStyle(
                      fontSize: 13,
                      color: context.plannerColors.tertiary,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
                const SizedBox(height: 4),
                SizedBox(
                  width: double.infinity,
                  child: Text(materia.nomeMateria, style: tema.titleLarge),
                ),
              ],
            ),
          ),
          _TabsMateria(
            aba: _aba,
            onChanged: (aba) => setState(() => _aba = aba),
          ),
          const Divider(height: 1),
          Expanded(
            child: ListView(
              controller: scrollController,
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 24),
              children: _aba == AbaMateria.cadeia
                  ? [
                      CadeiaMateriaView(
                        materia: materia,
                        curso: curso,
                        resultado: resultado,
                      ),
                    ]
                  : _childrenDetalhes(context, status),
            ),
          ),
        ],
      ),
    );
  }

  List<Widget> _childrenDetalhes(BuildContext context, StatusMateria status) {
    final tema = Theme.of(context).textTheme;
    final preRequisitos = curso.getDirectPrerequisites(materia.codigoMateria);
    final equivalencias = curso.equivalencias
        .where(
          (eq) => _norm(eq.codigoMateriaOrigem) == _norm(materia.codigoMateria),
        )
        .toList();

    // Edição de status só quando o aluno está vendo o PRÓPRIO fluxograma:
    // logado com fluxograma salvo E o resultado desta abertura foi calculado
    // com o histórico dele — na visão genérica/manual (resolverStatus sem
    // dados) toda matéria da matriz cai em "não iniciada", então o status
    // diferente disso é o sinal de que o histórico foi aplicado.
    final temFluxogramaSalvo = ref.watch(
      authProvider.select(
        (auth) =>
            auth.valueOrNull?.user != null && auth.valueOrNull?.dados != null,
      ),
    );
    final podeEditar =
        temFluxogramaSalvo && status != StatusMateria.naoIniciada;

    return [
      Wrap(
        spacing: 8,
        runSpacing: 8,
        children: [
          _Chip(texto: status.label, cor: status.cor),
          // Acompanha o toggle créditos/horas do sheet "Exibição".
          _Chip(
            texto: ref.watch(unidadeCargaProvider) == UnidadeCarga.horas
                ? '${materia.creditos * 15} horas'
                : '${materia.creditos} créditos',
          ),
          _Chip(
            texto: materia.nivel > 0
                ? '${materia.nivel}º semestre'
                : 'Optativa',
          ),
        ],
      ),
      if (dadosUsuario != null) ...[
        const SizedBox(height: 16),
        _InfoHistorico(dados: dadosUsuario!),
      ],
      const SizedBox(height: 20),
      Text('Ementa', style: tema.titleSmall),
      const SizedBox(height: 6),
      Text(
        materia.ementa.trim().isEmpty
            ? 'Ementa não cadastrada.'
            : materia.ementa.trim(),
        style: tema.bodySmall?.copyWith(height: 1.5),
      ),
      const SizedBox(height: 20),
      Text('Pré-requisitos', style: tema.titleSmall),
      const SizedBox(height: 6),
      if (preRequisitos.isEmpty)
        Text('Sem pré-requisitos.', style: tema.bodySmall)
      else
        for (final preRequisito in preRequisitos)
          _LinhaPreRequisito(
            materia: preRequisito,
            status: resultado.statusDe(preRequisito.codigoMateria),
          ),
      const SizedBox(height: 20),
      Text('Equivalências', style: tema.titleSmall),
      const SizedBox(height: 6),
      _SecaoEquivalencias(
        equivalencias: equivalencias,
        dadosUsuario: dadosUsuario,
      ),
      if (podeEditar) ...[
        const SizedBox(height: 20),
        Text('Editar status', style: tema.titleSmall),
        const SizedBox(height: 8),
        _AcoesEdicaoStatus(materia: materia, status: status),
      ],
      const SizedBox(height: 24),
      ElevatedButton.icon(
        icon: const Icon(Icons.groups_outlined, size: 20),
        label: const Text('Ver turmas'),
        onPressed: () {
          final destino = rotaTurmas(codigo: materia.codigoMateria);
          // Captura o router antes do pop — o context do sheet deixa de
          // estar montado depois que ele fecha.
          final router = GoRouter.of(context);
          Navigator.of(context).pop();
          router.go(destino);
        },
      ),
    ];
  }
}

/// Abas do sheet no estilo das tabs do `SubjectDetailsModal.svelte`: ativa
/// com filete inferior violeta e texto lilás, inativa apagada.
class _TabsMateria extends StatelessWidget {
  final AbaMateria aba;
  final ValueChanged<AbaMateria> onChanged;

  const _TabsMateria({required this.aba, required this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        for (final opcao in AbaMateria.values)
          Expanded(
            child: InkWell(
              onTap: () => onChanged(opcao),
              child: Container(
                padding: const EdgeInsets.symmetric(vertical: 10),
                decoration: BoxDecoration(
                  border: Border(
                    bottom: BorderSide(
                      color: aba == opcao
                          ? const Color(0xFFC27AFF)
                          : Colors.transparent,
                      width: 2,
                    ),
                  ),
                ),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(
                      opcao == AbaMateria.cadeia
                          ? Icons.account_tree_outlined
                          : Icons.menu_book_outlined,
                      size: 16,
                      color: aba == opcao
                          ? const Color(0xFFDAB2FF)
                          : Colors.white.withValues(alpha: 0.50),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      opcao == AbaMateria.cadeia ? 'Cadeia' : 'Detalhes',
                      style: Theme.of(context).textTheme.labelMedium?.copyWith(
                        fontWeight: FontWeight.w600,
                        color: aba == opcao
                            ? const Color(0xFFDAB2FF)
                            : Colors.white.withValues(alpha: 0.50),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _Chip extends StatelessWidget {
  final String texto;
  final Color? cor;

  const _Chip({required this.texto, this.cor});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: cor ?? context.plannerColors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: Colors.white.withValues(alpha: 0.10)),
      ),
      child: Text(
        texto,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: cor != null ? Colors.white : context.plannerColors.onSurface,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// Dados do histórico do aluno para esta matéria (menção, professor, período).
class _InfoHistorico extends StatelessWidget {
  final DadosMateria dados;

  const _InfoHistorico({required this.dados});

  @override
  Widget build(BuildContext context) {
    final cursadaComo = [
      (dados.codigoEquivalente ?? '').trim(),
      (dados.nomeEquivalente ?? '').trim(),
    ].where((parte) => parte.isNotEmpty).join(' — ');
    final linhas = <(String, String)>[
      if (dados.mencao.trim().isNotEmpty && dados.mencao.trim() != '-')
        ('Menção', dados.mencao.trim()),
      if ((dados.anoPeriodo ?? '').trim().isNotEmpty)
        ('Período', dados.anoPeriodo!.trim()),
      if (dados.professor.trim().isNotEmpty && dados.professor.trim() != '-')
        ('Professor(a)', dados.professor.trim()),
      if (cursadaComo.isNotEmpty) ('Cumprida por equivalência', cursadaComo),
      if (dados.isManual) ('Origem', 'Marcada manualmente'),
    ];
    if (linhas.isEmpty) return const SizedBox.shrink();

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: context.plannerColors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: context.plannerColors.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          for (final (rotulo, valor) in linhas)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 2),
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '$rotulo: ',
                    style: Theme.of(context).textTheme.labelSmall?.copyWith(
                      color: context.plannerColors.onSurfaceVariant,
                    ),
                  ),
                  Expanded(
                    child: Text(
                      valor,
                      style: Theme.of(context).textTheme.labelSmall,
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class _LinhaPreRequisito extends StatelessWidget {
  final MateriaModel materia;
  final StatusMateria status;

  const _LinhaPreRequisito({required this.materia, required this.status});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        children: [
          Container(
            width: 10,
            height: 10,
            decoration: BoxDecoration(
              color: status.cor,
              shape: BoxShape.circle,
              border: Border.all(color: Colors.white.withValues(alpha: 0.15)),
            ),
          ),
          const SizedBox(width: 8),
          Text(
            materia.codigoMateria,
            style: AppTheme.codigoMateriaStyle(fontSize: 11.5),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              materia.nomeMateria,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ),
          const SizedBox(width: 8),
          Text(
            status.label,
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
            ),
          ),
        ],
      ),
    );
  }
}

/// Seção "Equivalências" — espelho da aba homônima do
/// `SubjectDetailsModal.svelte`: regras da matriz (expressão + escopo) e,
/// quando a matéria foi concluída por equivalência, qual matéria cursada
/// cumpriu.
class _SecaoEquivalencias extends StatelessWidget {
  final List<EquivalenciaModel> equivalencias;
  final DadosMateria? dadosUsuario;

  const _SecaoEquivalencias({
    required this.equivalencias,
    required this.dadosUsuario,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final dados = dadosUsuario;
    final cumpridaPorEquivalencia =
        dados != null &&
        (dados.tipoDado == 'equivalencia' ||
            (dados.codigoEquivalente ?? '').trim().isNotEmpty);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (cumpridaPorEquivalencia) ...[
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            margin: const EdgeInsets.only(bottom: 8),
            decoration: BoxDecoration(
              color: AppColors.destaqueEquivalencia.withValues(alpha: 0.12),
              borderRadius: BorderRadius.circular(AppTheme.radius),
              border: Border.all(
                color: AppColors.destaqueEquivalencia.withValues(alpha: 0.4),
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Concluída por equivalência',
                  style: tema.labelSmall?.copyWith(
                    color: AppColors.destaqueEquivalencia,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                if ((dados.codigoEquivalente ?? '').trim().isNotEmpty ||
                    (dados.nomeEquivalente ?? '').trim().isNotEmpty) ...[
                  const SizedBox(height: 2),
                  Text(
                    'Cursada como: '
                    '${(dados.codigoEquivalente ?? '').trim()}'
                    '${(dados.nomeEquivalente ?? '').trim().isNotEmpty ? ' — ${dados.nomeEquivalente!.trim()}' : ''}',
                    style: tema.bodySmall,
                  ),
                ],
                if ((dados.anoPeriodo ?? '').trim().isNotEmpty)
                  Text(
                    'Período: ${dados.anoPeriodo!.trim()}',
                    style: tema.labelSmall?.copyWith(
                      color: context.plannerColors.onSurfaceVariant,
                    ),
                  ),
              ],
            ),
          ),
        ],
        if (equivalencias.isEmpty)
          Text('Nenhuma equivalência registrada.', style: tema.bodySmall)
        else
          for (final equivalencia in equivalencias)
            _CardEquivalencia(equivalencia: equivalencia),
      ],
    );
  }
}

class _CardEquivalencia extends StatelessWidget {
  final EquivalenciaModel equivalencia;

  const _CardEquivalencia({required this.equivalencia});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    // Mesmo critério do site: com curso/currículo é regra específica da
    // matriz do aluno; sem nada, vale para qualquer curso.
    final especifica =
        equivalencia.idCurso != null ||
        (equivalencia.curriculo ?? '').trim().isNotEmpty;
    final corEscopo = especifica
        ? AppColors.destaqueOptativa
        : AppColors.destaqueModuloLivre;

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      margin: const EdgeInsets.only(bottom: 6),
      decoration: BoxDecoration(
        color: context.plannerColors.surfaceContainerHighest,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: context.plannerColors.outlineVariant),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              color: corEscopo.withValues(alpha: 0.18),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              especifica ? 'Específica do seu currículo' : 'Geral',
              style: tema.labelSmall?.copyWith(
                color: corEscopo,
                fontSize: 10,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          if (equivalencia.expressao.trim().isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Expressão: ${equivalencia.expressao.trim()}',
              style: AppTheme.codigoMateriaStyle(
                fontSize: 11,
                color: context.plannerColors.tertiary,
              ),
            ),
          ],
          if ((equivalencia.curriculo ?? '').trim().isNotEmpty) ...[
            const SizedBox(height: 2),
            Text(
              'Currículo: ${equivalencia.curriculo!.trim()}',
              style: tema.labelSmall?.copyWith(
                color: context.plannerColors.onSurfaceVariant,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Botões de edição manual de status ("Preencha manualmente" da importação).
/// Persistem via [edicaoStatusControllerProvider]; ao salvar, o sheet fecha —
/// o fluxograma atrás dele já recarrega com o status novo.
class _AcoesEdicaoStatus extends ConsumerWidget {
  final MateriaModel materia;
  final StatusMateria status;

  const _AcoesEdicaoStatus({required this.materia, required this.status});

  Future<void> _aplicar(
    BuildContext context,
    WidgetRef ref,
    EdicaoStatusMateria edicao,
    String mensagemSucesso,
  ) async {
    // Captura antes do await: o sheet pode ser fechado durante o salvamento.
    final navigator = Navigator.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final errorColor = context.plannerColors.error;

    final erro = await ref
        .read(edicaoStatusControllerProvider.notifier)
        .aplicar(materia: materia, edicao: edicao);

    if (erro != null) {
      messenger.showSnackBar(
        SnackBar(content: Text(erro), backgroundColor: errorColor),
      );
      return;
    }
    navigator.pop();
    messenger.showSnackBar(SnackBar(content: Text(mensagemSucesso)));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final salvando = ref.watch(edicaoStatusControllerProvider);

    // Há registro do aluno para remover? Qualquer status vindo do histórico
    // (concluída/em curso/reprovada) indica que sim.
    final temRegistro = switch (status) {
      StatusMateria.concluida ||
      StatusMateria.emCurso ||
      StatusMateria.reprovada => true,
      _ => false,
    };

    final botoes = <Widget>[
      if (status != StatusMateria.concluida)
        OutlinedButton.icon(
          icon: const Icon(Icons.check_circle_outline, size: 18),
          label: const Text('Marcar como concluída'),
          onPressed: salvando
              ? null
              : () => _aplicar(
                  context,
                  ref,
                  EdicaoStatusMateria.marcarConcluida,
                  '${materia.codigoMateria} marcada como concluída.',
                ),
        ),
      if (status != StatusMateria.emCurso)
        OutlinedButton.icon(
          icon: const Icon(Icons.play_circle_outline, size: 18),
          label: const Text('Marcar como em curso'),
          onPressed: salvando
              ? null
              : () => _aplicar(
                  context,
                  ref,
                  EdicaoStatusMateria.marcarEmCurso,
                  '${materia.codigoMateria} marcada como em curso.',
                ),
        ),
      if (temRegistro)
        OutlinedButton.icon(
          style: OutlinedButton.styleFrom(
            foregroundColor: context.plannerColors.error,
          ),
          icon: const Icon(Icons.remove_circle_outline, size: 18),
          label: const Text('Remover status'),
          onPressed: salvando
              ? null
              : () => _aplicar(
                  context,
                  ref,
                  EdicaoStatusMateria.removerStatus,
                  'Status de ${materia.codigoMateria} removido.',
                ),
        ),
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(spacing: 8, runSpacing: 8, children: botoes),
        if (salvando) ...[
          const SizedBox(height: 8),
          Row(
            children: [
              const SizedBox(
                width: 14,
                height: 14,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
              const SizedBox(width: 8),
              Text(
                'Salvando...',
                style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: context.plannerColors.onSurfaceVariant,
                ),
              ),
            ],
          ),
        ],
      ],
    );
  }
}
