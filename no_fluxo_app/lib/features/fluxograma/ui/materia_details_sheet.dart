import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/rotas.dart';
import '../../../core/models/curso_model.dart';
import '../../../core/models/equivalencia_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/models/user_model.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../domain/prerequisito_chain.dart';
import '../domain/status_resolver.dart';
import 'cadeia_prerequisitos_view.dart';

/// Abre o bottom sheet com os detalhes da matéria tocada no fluxograma.
///
/// [dados] é opcional: quando informado, o histórico do aluno também aparece
/// nas matérias visitadas pela cadeia de pré-requisitos (navegação interna do
/// modal), não só na matéria de origem.
Future<void> mostrarDetalhesMateria(
  BuildContext context, {
  required MateriaModel materia,
  required CursoModel curso,
  required ResultadoStatus resultado,
  DadosMateria? dadosUsuario,
  DadosFluxogramaUser? dados,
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
      dados: dados,
    ),
  );
}

/// Detalhes da matéria no modelo do site: cabeçalho (código, status, nome,
/// créditos e chips do histórico) + abas **Info | Pré-requisitos |
/// Equivalências | Turmas**.
///
/// A aba de pré-requisitos traz a CADEIA navegável: tocar numa matéria abre os
/// detalhes dela dentro do mesmo modal (pilha interna com botão "Voltar"), que
/// é como o mobile substitui as setas do fluxograma.
class MateriaDetailsSheet extends StatefulWidget {
  final MateriaModel materia;
  final CursoModel curso;
  final ResultadoStatus resultado;
  final DadosMateria? dadosUsuario;
  final DadosFluxogramaUser? dados;

  const MateriaDetailsSheet({
    super.key,
    required this.materia,
    required this.curso,
    required this.resultado,
    this.dadosUsuario,
    this.dados,
  });

  @override
  State<MateriaDetailsSheet> createState() => _MateriaDetailsSheetState();
}

class _MateriaDetailsSheetState extends State<MateriaDetailsSheet>
    with SingleTickerProviderStateMixin {
  static const _abas = ['Info', 'Pré-requisitos', 'Equivalências', 'Turmas'];

  late final TabController _tabs;

  /// Navegação interna da cadeia: vazia = matéria de origem.
  final List<MateriaModel> _pilha = [];

  /// Cadeias já montadas nesta sessão do modal (evita recalcular a cada aba).
  final Map<String, CadeiaPreRequisitos> _cadeias = {};

  ScrollController? _scroll;

  @override
  void initState() {
    super.initState();
    _tabs = TabController(length: _abas.length, vsync: this)
      ..addListener(() {
        if (!_tabs.indexIsChanging) setState(() {});
      });
  }

  @override
  void dispose() {
    _tabs.dispose();
    super.dispose();
  }

  MateriaModel get _materia => _pilha.isEmpty ? widget.materia : _pilha.last;

  DadosMateria? get _dadosUsuario => _pilha.isEmpty
      ? widget.dadosUsuario
      : encontrarDadosDaMateria(widget.dados, _materia.codigoMateria);

  CadeiaPreRequisitos get _cadeia => _cadeias.putIfAbsent(
    _materia.codigoMateria,
    () => montarCadeiaPreRequisitos(
      curso: widget.curso,
      codigoMateria: _materia.codigoMateria,
    ),
  );

  void _abrir(MateriaModel materia) {
    if (materia.codigoMateria == _materia.codigoMateria) return;
    setState(() => _pilha.add(materia));
    _voltarAoTopo();
  }

  void _voltar() {
    if (_pilha.isEmpty) return;
    setState(_pilha.removeLast);
    _voltarAoTopo();
  }

  void _voltarAoTopo() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final controlador = _scroll;
      if (controlador != null && controlador.hasClients) {
        controlador.jumpTo(0);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    // Fração da tela: o sheet nunca vira tela cheia e o conteúdo (cabeçalho +
    // abas + corpo) mora num ÚNICO ListView rolável — não há rodapé fixo que
    // possa ficar fora da viewport no mobile.
    return PopScope(
      canPop: _pilha.isEmpty,
      onPopInvokedWithResult: (didPop, _) {
        // Voltar do sistema percorre a pilha da cadeia; na raiz, fecha o modal.
        if (!didPop) _voltar();
      },
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.72,
        minChildSize: 0.45,
        maxChildSize: 0.94,
        builder: (context, scrollController) {
          _scroll = scrollController;
          return ListView(
            controller: scrollController,
            padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
            children: [
              const _Puxador(),
              if (_pilha.isNotEmpty)
                _BotaoVoltar(
                  onTap: _voltar,
                  destino:
                      (_pilha.length >= 2
                              ? _pilha[_pilha.length - 2]
                              : widget.materia)
                          .codigoMateria,
                ),
              _Cabecalho(
                materia: _materia,
                status: widget.resultado.statusDe(_materia.codigoMateria),
                dadosUsuario: _dadosUsuario,
              ),
              const SizedBox(height: 8),
              TabBar(
                controller: _tabs,
                isScrollable: true,
                tabAlignment: TabAlignment.start,
                labelColor: AppColors.accent,
                unselectedLabelColor: AppColors.mutedForeground,
                indicatorColor: AppColors.primary,
                dividerColor: AppColors.border,
                labelPadding: const EdgeInsets.symmetric(horizontal: 12),
                tabs: [for (final aba in _abas) Tab(text: aba)],
              ),
              const SizedBox(height: 16),
              _conteudoDaAba(context),
            ],
          );
        },
      ),
    );
  }

  Widget _conteudoDaAba(BuildContext context) {
    switch (_tabs.index) {
      case 1:
        return CadeiaPreRequisitosView(
          cadeia: _cadeia,
          resultado: widget.resultado,
          onAbrirMateria: _abrir,
        );
      case 2:
        return _AbaEquivalencias(
          curso: widget.curso,
          codigoMateria: _materia.codigoMateria,
        );
      case 3:
        return _AbaTurmas(codigoMateria: _materia.codigoMateria);
      default:
        return _AbaInfo(materia: _materia, dadosUsuario: _dadosUsuario);
    }
  }
}

class _Puxador extends StatelessWidget {
  const _Puxador();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        width: 36,
        height: 4,
        margin: const EdgeInsets.only(bottom: 12),
        decoration: BoxDecoration(
          color: AppColors.border,
          borderRadius: BorderRadius.circular(2),
        ),
      ),
    );
  }
}

/// Volta um passo na cadeia (a pilha interna do modal).
class _BotaoVoltar extends StatelessWidget {
  final VoidCallback onTap;

  /// Código da matéria para onde o "voltar" leva (o passo anterior da cadeia).
  final String destino;

  const _BotaoVoltar({required this.onTap, required this.destino});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: TextButton.icon(
        onPressed: onTap,
        icon: const Icon(Icons.arrow_back, size: 18),
        label: Text('Voltar para $destino'),
        style: TextButton.styleFrom(
          foregroundColor: AppColors.accent,
          padding: const EdgeInsets.symmetric(horizontal: 8),
          visualDensity: VisualDensity.compact,
        ),
      ),
    );
  }
}

/// Cabeçalho no modelo do site: código + bolinha de status, nome, créditos e
/// os chips do histórico (Status SIGAA, semestre cursado, menção, professor).
class _Cabecalho extends StatelessWidget {
  final MateriaModel materia;
  final StatusMateria status;
  final DadosMateria? dadosUsuario;

  const _Cabecalho({
    required this.materia,
    required this.status,
    this.dadosUsuario,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final dados = dadosUsuario;

    String? valor(String? bruto) {
      final texto = (bruto ?? '').trim();
      return (texto.isEmpty || texto == '-') ? null : texto;
    }

    final chips = <String>[
      if (dados != null) ...[
        if (valor(dados.status) != null)
          'Status (SIGAA): ${dados.status.trim()}',
        if (valor(dados.anoPeriodo) != null)
          'Semestre cursado: ${dados.anoPeriodo!.trim()}',
        if (valor(dados.mencao) != null) 'Menção: ${dados.mencao.trim()}',
        if (valor(dados.professor) != null) 'Prof: ${dados.professor.trim()}',
      ],
    ];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Text(
              materia.codigoMateria,
              style: AppTheme.codigoMateriaStyle(
                fontSize: 13,
                color: AppColors.accent,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(width: 10),
            Container(
              width: 8,
              height: 8,
              decoration: BoxDecoration(
                color: status.cor,
                shape: BoxShape.circle,
                border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
              ),
            ),
            const SizedBox(width: 6),
            Text(
              status.label,
              style: tema.labelSmall?.copyWith(
                color: AppColors.mutedForeground,
              ),
            ),
          ],
        ),
        const SizedBox(height: 4),
        Text(materia.nomeMateria, style: tema.titleLarge),
        const SizedBox(height: 4),
        Text(
          materia.creditos > 0
              ? '${materia.creditos} créditos'
              : 'Créditos não informados',
          style: tema.bodySmall?.copyWith(color: AppColors.mutedForeground),
        ),
        if (chips.isNotEmpty) ...[
          const SizedBox(height: 10),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [for (final chip in chips) _Chip(texto: chip)],
          ),
        ],
      ],
    );
  }
}

/// Aba Info: ementa, semestre/créditos e o histórico do aluno.
class _AbaInfo extends StatelessWidget {
  final MateriaModel materia;
  final DadosMateria? dadosUsuario;

  const _AbaInfo({required this.materia, this.dadosUsuario});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final dados = dadosUsuario;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text('Ementa', style: tema.titleSmall),
        const SizedBox(height: 6),
        Text(
          materia.ementa.trim().isEmpty
              ? 'Ementa não cadastrada.'
              : materia.ementa.trim(),
          style: tema.bodySmall?.copyWith(height: 1.5),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: _Caixa(
                rotulo: 'Semestre',
                valor: materia.nivel > 0 ? '${materia.nivel}º' : 'Optativa',
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _Caixa(
                rotulo: 'Créditos',
                valor: materia.creditos > 0 ? '${materia.creditos}' : '—',
              ),
            ),
          ],
        ),
        if (dados != null) ...[
          const SizedBox(height: 16),
          _InfoHistorico(dados: dados),
        ],
      ],
    );
  }
}

/// Aba Equivalências: as regras da matriz para esta matéria.
class _AbaEquivalencias extends StatelessWidget {
  final CursoModel curso;
  final String codigoMateria;

  const _AbaEquivalencias({required this.curso, required this.codigoMateria});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final alvo = codigoMateria.trim().toUpperCase();
    final equivalencias = curso.equivalencias
        .where((eq) => eq.codigoMateriaOrigem.trim().toUpperCase() == alvo)
        .toList();

    if (equivalencias.isEmpty) {
      return Text(
        'Nenhuma equivalência registrada.',
        style: tema.bodySmall?.copyWith(color: AppColors.mutedForeground),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Cursar qualquer uma das combinações abaixo cumpre esta matéria.',
          style: tema.labelSmall?.copyWith(color: AppColors.mutedForeground),
        ),
        const SizedBox(height: 10),
        for (final eq in equivalencias) _LinhaEquivalencia(equivalencia: eq),
      ],
    );
  }
}

class _LinhaEquivalencia extends StatelessWidget {
  final EquivalenciaModel equivalencia;

  const _LinhaEquivalencia({required this.equivalencia});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final especifica =
        equivalencia.idCurso != null ||
        (equivalencia.curriculo ?? '').trim().isNotEmpty;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.secondary,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          _Chip(
            texto: especifica ? 'Específica do currículo' : 'Geral',
            cor: especifica
                ? AppColors.materiaAvailable
                : AppColors.destaqueModuloLivre,
          ),
          const SizedBox(height: 8),
          Text(
            equivalencia.expressao.trim().isEmpty
                ? equivalencia.codigoMateriaEquivalente
                : equivalencia.expressao.trim(),
            style: AppTheme.codigoMateriaStyle(fontSize: 12),
          ),
          if ((equivalencia.curriculo ?? '').trim().isNotEmpty) ...[
            const SizedBox(height: 4),
            Text(
              'Currículo: ${equivalencia.curriculo!.trim()}',
              style: tema.labelSmall?.copyWith(
                color: AppColors.mutedForeground,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

/// Aba Turmas: mantém o atalho para `/turmas?codigo=X`.
class _AbaTurmas extends StatelessWidget {
  final String codigoMateria;

  const _AbaTurmas({required this.codigoMateria});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          'Veja as turmas ofertadas neste semestre, com horários e vagas.',
          style: Theme.of(
            context,
          ).textTheme.bodySmall?.copyWith(color: AppColors.mutedForeground),
        ),
        const SizedBox(height: 12),
        ElevatedButton.icon(
          icon: const Icon(Icons.groups_outlined, size: 20),
          label: const Text('Ver turmas'),
          onPressed: () {
            final destino = rotaTurmas(codigo: codigoMateria);
            // Captura o router antes do pop — o context do sheet deixa de
            // estar montado depois que ele fecha.
            final router = GoRouter.of(context);
            Navigator.of(context).pop();
            router.go(destino);
          },
        ),
      ],
    );
  }
}

class _Caixa extends StatelessWidget {
  final String rotulo;
  final String valor;

  const _Caixa({required this.rotulo, required this.valor});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.secondary,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            rotulo,
            style: tema.labelSmall?.copyWith(color: AppColors.mutedForeground),
          ),
          const SizedBox(height: 2),
          Text(valor, style: tema.titleSmall),
        ],
      ),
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
        color: cor?.withValues(alpha: 0.18) ?? AppColors.secondary,
        borderRadius: BorderRadius.circular(8),
        border: Border.all(
          color: cor?.withValues(alpha: 0.45) ?? AppColors.border,
        ),
      ),
      child: Text(
        texto,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: cor ?? AppColors.foreground,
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
    final linhas = <(String, String)>[
      if (dados.mencao.trim().isNotEmpty && dados.mencao.trim() != '-')
        ('Menção', dados.mencao.trim()),
      if ((dados.anoPeriodo ?? '').trim().isNotEmpty)
        ('Período', dados.anoPeriodo!.trim()),
      if (dados.professor.trim().isNotEmpty && dados.professor.trim() != '-')
        ('Professor(a)', dados.professor.trim()),
      if ((dados.codigoEquivalente ?? '').trim().isNotEmpty)
        ('Cumprida por equivalência', dados.codigoEquivalente!.trim()),
    ];
    if (linhas.isEmpty) return const SizedBox.shrink();

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.secondary,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: AppColors.border),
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
                      color: AppColors.mutedForeground,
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
