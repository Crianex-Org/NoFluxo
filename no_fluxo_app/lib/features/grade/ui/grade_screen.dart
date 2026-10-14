import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/turma_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/utils/horario_slots.dart';
import '../../fluxograma/domain/status_resolver.dart';
import '../../fluxograma/ui/fluxograma_screen.dart'
    show resultadoStatusProvider;
import '../data/aula_notification_scheduler.dart';
import '../data/grade_repository.dart';
import '../domain/grade_builder.dart';
import '../domain/montagem_automatica.dart';
import '../providers/pedido_montagem.dart';
import '../../plano/ui/plano_view.dart';
import 'adicionar_turma_sheet.dart';

/// Cor da borda de bloco em conflito de horário.
const Color _corConflito = Color(0xFF991B1B);

/// Créditos assumidos quando a matéria não está na matriz carregada.
const int _creditosPadrao = 4;

/// Segmentos da aba Planejar.
enum _AbaPlanejar { plano, grade }

/// Aba Planejar: Plano de Formatura (em breve) e a grade horária semanal —
/// mobile-first, visão vertical por dia.
///
/// Fontes da grade: matérias MATR do fluxograma (automática) + turmas
/// adicionadas à mão (manual, persistida localmente, por cenário). Os avisos
/// de "aula começando" ficam no ícone de engrenagem.
class GradeScreen extends ConsumerStatefulWidget {
  const GradeScreen({super.key});

  @override
  ConsumerState<GradeScreen> createState() => _GradeScreenState();
}

class _GradeScreenState extends ConsumerState<GradeScreen> {
  bool _carregando = true;
  String? _erro;
  List<TurmaGrade> _turmas = const [];

  /// Grade montada uma vez por carga (não a cada build — montar e varrer a
  /// semana inteira em todo rebuild seria desperdício).
  GradeSemanal _grade = montarGradeSemanal(const []);
  ConfigNotificacaoAulas _config = const ConfigNotificacaoAulas();
  CenariosGrade _cenarios = CenariosGrade.padrao;
  _AbaPlanejar _aba = _AbaPlanejar.grade;
  bool _montando = false;
  AuthState? _authAtual;

  /// Fatia do auth que a grade de fato consome — recarregar só quando ela
  /// muda (e não em qualquer emissão do [authProvider]).
  ({AuthStatus status, int? idUser})? _chaveAuth;

  int get _idUser => _authAtual?.user?.idUser ?? 0;

  Future<void> _carregar(AuthState auth) async {
    setState(() {
      _carregando = true;
      _erro = null;
    });
    try {
      final repo = ref.read(gradeRepositoryProvider);
      final scheduler = ref.read(aulaNotificationSchedulerProvider);
      final turmas = await repo.carregarGrade(
        dados: auth.dados,
        idUser: auth.user?.idUser ?? 0,
      );
      final config = await scheduler.carregarConfig();
      final cenarios = await repo.carregarCenarios(
        idUser: auth.user?.idUser ?? 0,
      );
      if (!mounted) return;
      setState(() {
        _turmas = turmas;
        _grade = montarGradeSemanal(turmas);
        _config = config;
        _cenarios = cenarios;
        _carregando = false;
      });
      unawaited(scheduler.sincronizar(turmas));
      // Pedido do Darcy feito antes de a aba terminar de carregar.
      final pendente = ref.read(pedidoMontagemProvider);
      if (pendente != null) unawaited(_atenderPedido(pendente));
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _erro = 'Não foi possível carregar sua grade.';
        _carregando = false;
      });
    }
  }

  // ── Notificações ───────────────────────────────────────────────────────────

  Future<void> _alterarNotificacoes({
    bool? ativas,
    int? antecedenciaMin,
  }) async {
    final scheduler = ref.read(aulaNotificationSchedulerProvider);
    final nova = _config.copyWith(
      ativas: ativas,
      antecedenciaMin: antecedenciaMin,
    );

    // Ligar o toggle pede permissão/inicializa o plugin antes de gravar.
    if (ativas == true && !await scheduler.init()) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Não foi possível ativar as notificações.'),
        ),
      );
      return;
    }

    await scheduler.salvarConfig(nova);
    if (!mounted) return;
    setState(() => _config = nova);
    unawaited(scheduler.sincronizar(_turmas));
  }

  // ── Grade manual ───────────────────────────────────────────────────────────

  Future<void> _abrirAdicionarTurma() async {
    final turma = await showModalBottomSheet<TurmaModel>(
      context: context,
      isScrollControlled: true,
      // Sem useSafeArea o sheet expandido subia por baixo da barra de status
      // (título sobre o relógio/Dynamic Island).
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (_) => const AdicionarTurmaSheet(),
    );
    if (turma == null || !mounted) return;
    await _adicionarTurma(turma);
  }

  Future<void> _adicionarTurma(TurmaModel turma) async {
    try {
      // Aviso de conflito antes de gravar (a turma entra mesmo assim — o
      // conflito fica visível na grade, decisão do aluno).
      final maskNova = parseHorarioToMask(turma.horario);
      final conflita = _turmas.any(
        (t) => masksConflict(maskNova, parseHorarioToMask(t.turma.horario)),
      );

      await ref
          .read(gradeRepositoryProvider)
          .adicionarTurmaManual(idUser: _idUser, turma: turma);
      if (!mounted) return;
      if (conflita) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'Atenção: o horário conflita com outra turma da grade.',
            ),
          ),
        );
      }
      final auth = _authAtual;
      if (auth != null) await _carregar(auth);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Não foi possível adicionar a turma.')),
      );
    }
  }

  Future<void> _removerTurma(int idTurmas, String codigo) async {
    final confirmado = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Remover turma'),
        content: Text('Remover $codigo da sua grade?'),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(false),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(true),
            child: const Text('Remover'),
          ),
        ],
      ),
    );
    if (confirmado != true || !mounted) return;

    await ref
        .read(gradeRepositoryProvider)
        .removerTurmaManual(idUser: _idUser, idTurmas: idTurmas);
    if (!mounted) return;
    final auth = _authAtual;
    if (auth != null) await _carregar(auth);
  }

  Future<void> _recarregar() async {
    final auth = _authAtual;
    if (auth != null) await _carregar(auth);
  }

  void _avisar(String texto) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(texto)));
  }

  List<TurmaModel> get _manuais => [
    for (final t in _turmas)
      if (t.manual) t.turma,
  ];

  Set<int> get _travadas => {
    for (final t in _turmas)
      if (t.manual && t.travada) t.turma.idTurmas,
  };

  // ── Avisos de aula (engrenagem) ────────────────────────────────────────────

  Future<void> _abrirAjustes() async {
    await showModalBottomSheet<void>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (context) => StatefulBuilder(
        builder: (context, setSheet) => Padding(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Ajustes da grade',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 12),
              _CardConfiguracao(
                config: _config,
                onAtivasChanged: (v) async {
                  await _alterarNotificacoes(ativas: v);
                  setSheet(() {});
                },
                onAntecedenciaChanged: (min) async {
                  await _alterarNotificacoes(antecedenciaMin: min);
                  setSheet(() {});
                },
              ),
            ],
          ),
        ),
      ),
    );
  }

  // ── Cenários ───────────────────────────────────────────────────────────────

  Future<void> _salvarCenarios(CenariosGrade novos) async {
    await ref
        .read(gradeRepositoryProvider)
        .salvarCenarios(idUser: _idUser, cenarios: novos);
    await _recarregar();
  }

  Future<String?> _pedirNome({required String titulo, String inicial = ''}) {
    final controller = TextEditingController(text: inicial);
    return showDialog<String>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(titulo),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 24,
          decoration: const InputDecoration(hintText: 'Ex.: Leve, Com estágio'),
          onSubmitted: (v) => Navigator.of(context).pop(v),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(context).pop(),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.of(context).pop(controller.text),
            child: const Text('Salvar'),
          ),
        ],
      ),
    );
  }

  Future<void> _novoCenario() async {
    final sugestao = 'Cenário ${_cenarios.cenarios.length + 1}';
    final nome = await _pedirNome(titulo: 'Novo cenário', inicial: sugestao);
    if (nome == null || !mounted) return;
    final id =
        _cenarios.cenarios.map((c) => c.id).reduce((a, b) => a > b ? a : b) + 1;
    await _salvarCenarios(
      CenariosGrade(
        ativo: id,
        cenarios: [
          ..._cenarios.cenarios,
          CenarioGrade(id: id, nome: nome.trim().isEmpty ? sugestao : nome),
        ],
      ),
    );
  }

  Future<void> _opcoesCenario(CenarioGrade cenario) async {
    final acao = await showModalBottomSheet<String>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (context) => Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            leading: const Icon(Icons.edit_outlined),
            title: Text('Renomear "${cenario.nome}"'),
            onTap: () => Navigator.of(context).pop('renomear'),
          ),
          if (_cenarios.cenarios.length > 1)
            ListTile(
              leading: const Icon(Icons.delete_outline),
              title: Text('Excluir "${cenario.nome}"'),
              onTap: () => Navigator.of(context).pop('excluir'),
            ),
          const SizedBox(height: 16),
        ],
      ),
    );
    if (!mounted || acao == null) return;
    if (acao == 'renomear') {
      final nome = await _pedirNome(
        titulo: 'Renomear cenário',
        inicial: cenario.nome,
      );
      if (nome == null || nome.trim().isEmpty || !mounted) return;
      await _salvarCenarios(
        CenariosGrade(
          ativo: _cenarios.ativo,
          cenarios: [
            for (final c in _cenarios.cenarios)
              c.id == cenario.id ? CenarioGrade(id: c.id, nome: nome) : c,
          ],
        ),
      );
    } else if (acao == 'excluir') {
      final restantes = [
        for (final c in _cenarios.cenarios)
          if (c.id != cenario.id) c,
      ];
      await _salvarCenarios(
        CenariosGrade(
          ativo: _cenarios.ativo == cenario.id
              ? restantes.first.id
              : _cenarios.ativo,
          cenarios: restantes,
        ),
      );
    }
  }

  // ── Travar e trocar turma ──────────────────────────────────────────────────

  Future<void> _alternarTrava(int idTurmas) async {
    final travadas = {..._travadas};
    final travou = travadas.add(idTurmas);
    if (!travou) travadas.remove(idTurmas);
    await ref
        .read(gradeRepositoryProvider)
        .substituirTurmasManuais(
          idUser: _idUser,
          turmas: _manuais,
          travadas: travadas,
        );
    await _recarregar();
    if (mounted) {
      _avisar(
        travou
            ? 'Turma travada: a montagem automática não vai mexer nela.'
            : 'Turma destravada.',
      );
    }
  }

  Future<void> _trocarTurma(int idTurmas) async {
    final atual = _manuais.firstWhere((t) => t.idTurmas == idTurmas);
    final outras = [
      for (final t in _turmas)
        if (t.turma.idTurmas != idTurmas) parseHorarioToMask(t.turma.horario),
    ];
    final nova = await showModalBottomSheet<TurmaModel>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _TrocarTurmaSheet(atual: atual, ocupadas: outras),
    );
    if (nova == null || !mounted) return;
    final travadas = {..._travadas};
    if (travadas.remove(idTurmas)) travadas.add(nova.idTurmas);
    await ref
        .read(gradeRepositoryProvider)
        .substituirTurmasManuais(
          idUser: _idUser,
          turmas: [for (final t in _manuais) t.idTurmas == idTurmas ? nova : t],
          travadas: travadas,
        );
    await _recarregar();
    if (mounted) {
      _avisar(
        '${nova.codigoMateria ?? 'Matéria'} trocada para a T${nova.turma}.',
      );
    }
  }

  // ── Montar automaticamente ─────────────────────────────────────────────────

  Future<void> _montarAutomaticamente() async {
    final resolvido = ref.read(resultadoStatusProvider);
    if (resolvido == null || resolvido.dados == null) {
      _avisar(
        'Abra o seu fluxograma (com histórico importado) para montar a '
        'grade automaticamente.',
      );
      return;
    }
    final creditosPorCodigo = {
      for (final m in resolvido.curso.materias)
        m.codigoMateria.trim().toUpperCase(): m.creditos,
    };
    int creditosDe(TurmaModel t) =>
        creditosPorCodigo[(t.codigoMateria ?? '').trim().toUpperCase()] ??
        _creditosPadrao;

    final fixas = [
      for (final t in _turmas)
        if (!t.manual || t.travada) t.turma,
    ];
    final creditosFixos = fixas.fold<int>(0, (s, t) => s + creditosDe(t));

    final limite = await showModalBottomSheet<int>(
      context: context,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _OpcoesMontagemSheet(creditosFixos: creditosFixos),
    );
    if (limite == null || !mounted) return;

    final candidatas = <MateriaCandidata>[
      for (final m in resolvido.curso.materias)
        if (m.nivel > 0)
          if (resolvido.resultado.statusDe(m.codigoMateria)
              case StatusMateria.disponivel || StatusMateria.reprovada)
            MateriaCandidata(
              codigo: m.codigoMateria,
              creditos: m.creditos,
              // Reprovadas e semestres mais baixos primeiro (destravam o resto).
              peso:
                  (resolvido.resultado.statusDe(m.codigoMateria) ==
                          StatusMateria.reprovada
                      ? 100
                      : 0) +
                  (30 - m.nivel),
            ),
    ];
    if (candidatas.isEmpty) {
      _avisar('Nenhuma matéria disponível para encaixar agora.');
      return;
    }

    await _executarMontagem(
      candidatas: candidatas,
      fixas: fixas,
      creditosFixos: creditosFixos,
      limite: limite,
    );
  }

  /// Busca a oferta, roda o solver e grava no cenário ativo (mantendo as
  /// turmas travadas). [turnos] restringe a oferta (M/T/N; vazio = todos).
  Future<void> _executarMontagem({
    required List<MateriaCandidata> candidatas,
    required List<TurmaModel> fixas,
    required int creditosFixos,
    required int limite,
    Set<String> turnos = const {},
  }) async {
    setState(() => _montando = true);
    try {
      final todas = await ref.read(gradeRepositoryProvider).turmasDasMaterias([
        for (final c in candidatas) c.codigo,
      ]);
      final ofertas = turnos.isEmpty
          ? todas
          : [
              for (final t in todas)
                if (_turnosDaTurma(t).every(turnos.contains)) t,
            ];
      final resultado = montarGradeAutomatica(
        candidatas: candidatas,
        ofertas: ofertas,
        fixas: fixas,
        limiteCreditos: limite,
        creditosFixos: creditosFixos,
      );
      final travadas = _travadas;
      await ref
          .read(gradeRepositoryProvider)
          .substituirTurmasManuais(
            idUser: _idUser,
            turmas: [
              for (final t in _manuais)
                if (travadas.contains(t.idTurmas)) t,
              ...resultado.escolhidas,
            ],
            travadas: travadas,
          );
      await _recarregar();
      if (!mounted) return;
      final foraDeOferta = resultado.semOferta.length;
      final naoCouberam = resultado.naoCouberam.length;
      _avisar(
        'Grade montada: ${resultado.escolhidas.length} matérias, '
        '${resultado.creditos + creditosFixos} créditos no total.'
        '${naoCouberam > 0 ? ' $naoCouberam não couberam.' : ''}'
        '${foraDeOferta > 0 ? ' $foraDeOferta sem turma neste período.' : ''}',
      );
    } catch (e) {
      if (mounted) _avisar('Não foi possível montar a grade agora.');
    } finally {
      if (mounted) setState(() => _montando = false);
    }
  }

  /// Letras de turno do horário SIGAA ("35T23" → {T}).
  static Set<String> _turnosDaTurma(TurmaModel t) => {
    for (final m in RegExp(r'[MTN]').allMatches(t.horario ?? '')) m[0]!,
  };

  /// Pedido do Darcy ("Montar esta grade"): novo cenário só com as matérias
  /// sugeridas, sem mexer na grade que o aluno já tinha.
  Future<void> _atenderPedido(PedidoMontagem pedido) async {
    ref.read(pedidoMontagemProvider.notifier).state = null;
    setState(() => _aba = _AbaPlanejar.grade);
    final id =
        _cenarios.cenarios.map((c) => c.id).reduce((a, b) => a > b ? a : b) + 1;
    await ref
        .read(gradeRepositoryProvider)
        .salvarCenarios(
          idUser: _idUser,
          cenarios: CenariosGrade(
            ativo: id,
            cenarios: [
              ..._cenarios.cenarios,
              CenarioGrade(id: id, nome: 'Sugestão da Darcy'),
            ],
          ),
        );
    await _recarregar();
    if (!mounted) return;
    final curso = ref.read(resultadoStatusProvider)?.curso;
    final creditosPorCodigo = <String, int>{
      if (curso != null)
        for (final m in curso.materias)
          m.codigoMateria.trim().toUpperCase(): m.creditos,
    };
    final fixas = [
      for (final t in _turmas)
        if (!t.manual) t.turma,
    ];
    await _executarMontagem(
      candidatas: [
        for (final c in pedido.codigos)
          MateriaCandidata(
            codigo: c,
            creditos: creditosPorCodigo[c] ?? _creditosPadrao,
          ),
      ],
      fixas: fixas,
      creditosFixos: fixas.fold<int>(
        0,
        (s, t) =>
            s +
            (creditosPorCodigo[(t.codigoMateria ?? '').trim().toUpperCase()] ??
                _creditosPadrao),
      ),
      // A sugestão já foi dimensionada pelo Darcy: só o teto do sistema.
      limite: 32,
      turnos: pedido.turnos,
    );
  }

  // ── Build ──────────────────────────────────────────────────────────────────

  @override
  Widget build(BuildContext context) {
    ref.listen<PedidoMontagem?>(pedidoMontagemProvider, (_, pedido) {
      if (pedido != null && !_carregando) _atenderPedido(pedido);
    });
    final asyncAuth = ref.watch(authProvider);
    final auth = asyncAuth.valueOrNull;

    // Primeira carga (e recarga quando a fatia de auth que a grade consome
    // muda — status/usuário; outras emissões do provider não recarregam).
    if (auth != null) {
      _authAtual = auth;
      final chave = (status: auth.status, idUser: auth.user?.idUser);
      if (chave != _chaveAuth) {
        _chaveAuth = chave;
        Future.microtask(() {
          if (mounted) _carregar(auth);
        });
      }
    }

    return Scaffold(
      appBar: AppBar(
        title: const Text('Planejar'),
        actions: [
          IconButton(
            tooltip: 'Ajustes da grade',
            icon: const Icon(Icons.settings_outlined),
            onPressed: auth == null || _carregando ? null : _abrirAjustes,
          ),
        ],
      ),
      floatingActionButton: _aba == _AbaPlanejar.grade
          ? FloatingActionButton.extended(
              onPressed: auth == null ? null : _abrirAdicionarTurma,
              icon: const Icon(Icons.add),
              label: const Text('Turma'),
            )
          : null,
      body: auth == null || _carregando
          ? const Center(child: CircularProgressIndicator())
          : _erro != null
          ? _EstadoErro(
              mensagem: _erro!,
              onTentarNovamente: () => _carregar(auth),
            )
          : _corpo(auth),
    );
  }

  Widget _corpo(AuthState auth) {
    final grade = _grade;
    final destaque = aulaEmDestaque(grade, DateTime.now());

    return RefreshIndicator(
      onRefresh: () => _carregar(auth),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 96),
        children: [
          SegmentedButton<_AbaPlanejar>(
            segments: const [
              ButtonSegment(
                value: _AbaPlanejar.plano,
                icon: Icon(Icons.flag_outlined),
                label: Text('Plano'),
              ),
              ButtonSegment(
                value: _AbaPlanejar.grade,
                icon: Icon(Icons.calendar_view_week_outlined),
                label: Text('Grade'),
              ),
            ],
            selected: {_aba},
            showSelectedIcon: false,
            onSelectionChanged: (v) => setState(() => _aba = v.first),
          ),
          const SizedBox(height: 16),
          if (_aba == _AbaPlanejar.plano)
            const PlanoView()
          else ...[
            _BarraCenarios(
              cenarios: _cenarios,
              onSelecionar: (id) => _salvarCenarios(
                CenariosGrade(ativo: id, cenarios: _cenarios.cenarios),
              ),
              onOpcoes: _opcoesCenario,
              onNovo: _novoCenario,
            ),
            const SizedBox(height: 12),
            OutlinedButton.icon(
              onPressed: _montando || auth.isVisitante
                  ? null
                  : _montarAutomaticamente,
              icon: _montando
                  ? const SizedBox(
                      width: 16,
                      height: 16,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.auto_awesome),
              label: Text(
                auth.isVisitante
                    ? 'Montar automaticamente (entre na conta)'
                    : 'Montar automaticamente',
              ),
            ),
            const SizedBox(height: 16),
            if (grade.vazia)
              _EstadoVazio(visitante: auth.isVisitante)
            else ...[
              for (final weekday in grade.diasComAula) ...[
                _CabecalhoDia(bloco: grade.blocosPorDia[weekday]!.first),
                for (final bloco in grade.blocosPorDia[weekday]!)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: _CardAula(
                      bloco: bloco,
                      emDestaque:
                          destaque != null && identical(destaque.bloco, bloco),
                      emAndamento:
                          destaque != null &&
                          identical(destaque.bloco, bloco) &&
                          destaque.emAndamento,
                      onRemover: bloco.manual
                          ? () => _removerTurma(bloco.idTurmas, bloco.codigo)
                          : null,
                      onAlternarTrava: bloco.manual
                          ? () => _alternarTrava(bloco.idTurmas)
                          : null,
                      onTrocar: bloco.manual && bloco.conflito
                          ? () => _trocarTurma(bloco.idTurmas)
                          : null,
                    ),
                  ),
                const SizedBox(height: 8),
              ],
              if (grade.semHorario.isNotEmpty)
                _SecaoSemHorario(
                  turmas: grade.semHorario,
                  onRemover: (t) => _removerTurma(
                    t.turma.idTurmas,
                    t.turma.codigoMateria ?? t.turma.turma,
                  ),
                ),
            ],
          ],
        ],
      ),
    );
  }
}

// ── Widgets internos ─────────────────────────────────────────────────────────

/// Card do topo: toggle de aviso + antecedência (10/30/60 min).
class _CardConfiguracao extends StatelessWidget {
  final ConfigNotificacaoAulas config;
  final ValueChanged<bool> onAtivasChanged;
  final ValueChanged<int> onAntecedenciaChanged;

  const _CardConfiguracao({
    required this.config,
    required this.onAtivasChanged,
    required this.onAntecedenciaChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 8, 8, 12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.notifications_active_outlined,
                size: 20,
                color: AppColors.accent,
              ),
              const SizedBox(width: 8),
              const Expanded(child: Text('Avisar antes da aula')),
              Switch(value: config.ativas, onChanged: onAtivasChanged),
            ],
          ),
          Wrap(
            spacing: 8,
            children: [
              for (final min in const [10, 30, 60])
                ChoiceChip(
                  label: Text('$min min'),
                  selected: config.antecedenciaMin == min,
                  onSelected: config.ativas
                      ? (_) => onAntecedenciaChanged(min)
                      : null,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

/// Cabeçalho da seção de um dia ("Seg", "Ter"...).
class _CabecalhoDia extends StatelessWidget {
  final BlocoAula bloco;

  const _CabecalhoDia({required this.bloco});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8, top: 4),
      child: Text(
        bloco.diaLabel,
        style: Theme.of(context).textTheme.titleSmall?.copyWith(
          color: AppColors.accent,
          letterSpacing: 1,
        ),
      ),
    );
  }
}

/// Card de um bloco de aula. Borda roxa = aula atual/próxima; borda vermelha
/// escura = conflito de horário.
class _CardAula extends StatelessWidget {
  final BlocoAula bloco;
  final bool emDestaque;
  final bool emAndamento;
  final VoidCallback? onRemover;
  final VoidCallback? onAlternarTrava;
  final VoidCallback? onTrocar;

  const _CardAula({
    required this.bloco,
    required this.emDestaque,
    required this.emAndamento,
    this.onRemover,
    this.onAlternarTrava,
    this.onTrocar,
  });

  @override
  Widget build(BuildContext context) {
    final corBorda = bloco.conflito
        ? _corConflito
        : emDestaque
        ? AppColors.primary
        : AppColors.border;

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: corBorda,
          width: bloco.conflito || emDestaque ? 1.6 : 1,
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          // Coluna de horário.
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                bloco.inicio,
                style: const TextStyle(
                  fontFamily: 'monospace',
                  fontWeight: FontWeight.w600,
                ),
              ),
              Text(
                bloco.fim,
                style: const TextStyle(
                  fontFamily: 'monospace',
                  color: AppColors.mutedForeground,
                  fontSize: 12,
                ),
              ),
            ],
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      bloco.codigo,
                      style: const TextStyle(
                        fontFamily: 'monospace',
                        fontWeight: FontWeight.w700,
                        color: AppColors.accent,
                      ),
                    ),
                    const SizedBox(width: 6),
                    Text(
                      'T${bloco.turmaLabel}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.mutedForeground,
                      ),
                    ),
                    if (emDestaque) ...[
                      const SizedBox(width: 6),
                      _Etiqueta(
                        texto: emAndamento ? 'agora' : 'próxima',
                        cor: AppColors.primary,
                      ),
                    ],
                    if (bloco.conflito) ...[
                      const SizedBox(width: 6),
                      const _Etiqueta(texto: 'conflito', cor: _corConflito),
                    ],
                  ],
                ),
                const SizedBox(height: 2),
                Text(bloco.nome, maxLines: 2, overflow: TextOverflow.ellipsis),
                if ((bloco.local ?? '').trim().isNotEmpty)
                  Padding(
                    padding: const EdgeInsets.only(top: 2),
                    child: Row(
                      children: [
                        const Icon(
                          Icons.place_outlined,
                          size: 14,
                          color: AppColors.mutedForeground,
                        ),
                        const SizedBox(width: 4),
                        Flexible(
                          child: Text(
                            bloco.local!.trim(),
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.mutedForeground,
                            ),
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                      ],
                    ),
                  ),
                if (onTrocar != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 6),
                    child: OutlinedButton.icon(
                      onPressed: onTrocar,
                      icon: const Icon(Icons.swap_horiz, size: 18),
                      label: const Text('Trocar turma'),
                      style: OutlinedButton.styleFrom(
                        visualDensity: VisualDensity.compact,
                        foregroundColor: const Color(0xFFFCA5A5),
                        side: const BorderSide(color: _corConflito),
                      ),
                    ),
                  ),
              ],
            ),
          ),
          if (onAlternarTrava != null)
            IconButton(
              icon: Icon(
                bloco.travada ? Icons.lock : Icons.lock_open,
                size: 20,
                color: bloco.travada
                    ? AppColors.accent
                    : AppColors.mutedForeground,
              ),
              tooltip: bloco.travada ? 'Destravar turma' : 'Travar turma',
              onPressed: onAlternarTrava,
            ),
          if (onRemover != null)
            IconButton(
              icon: const Icon(
                Icons.delete_outline,
                size: 20,
                color: AppColors.mutedForeground,
              ),
              tooltip: 'Remover turma',
              onPressed: onRemover,
            ),
        ],
      ),
    );
  }
}

class _Etiqueta extends StatelessWidget {
  final String texto;
  final Color cor;

  const _Etiqueta({required this.texto, required this.cor});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 1),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: cor),
      ),
      child: Text(texto, style: TextStyle(fontSize: 10, color: cor)),
    );
  }
}

/// Turmas EAD / sem horário definido (não entram nos blocos por dia).
class _SecaoSemHorario extends StatelessWidget {
  final List<TurmaGrade> turmas;
  final ValueChanged<TurmaGrade> onRemover;

  const _SecaoSemHorario({required this.turmas, required this.onRemover});

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(top: 4, bottom: 8),
          child: Text(
            'Sem horário definido',
            style: Theme.of(
              context,
            ).textTheme.titleSmall?.copyWith(color: AppColors.mutedForeground),
          ),
        ),
        for (final t in turmas)
          ListTile(
            contentPadding: EdgeInsets.zero,
            dense: true,
            title: Text(
              '${t.turma.codigoMateria ?? '—'} · Turma ${t.turma.turma}',
              style: const TextStyle(fontFamily: 'monospace'),
            ),
            subtitle: Text(t.turma.nomeMateria ?? 'Horário a definir / EAD'),
            trailing: t.manual
                ? IconButton(
                    icon: const Icon(Icons.delete_outline, size: 20),
                    onPressed: () => onRemover(t),
                  )
                : null,
          ),
      ],
    );
  }
}

/// Estado vazio: sem turmas na grade (visitante ou aluno sem MATR).
class _EstadoVazio extends StatelessWidget {
  final bool visitante;

  const _EstadoVazio({required this.visitante});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48, horizontal: 16),
      child: Column(
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              color: AppColors.surface,
              borderRadius: BorderRadius.circular(20),
              border: Border.all(color: AppColors.border),
            ),
            child: const Icon(
              Icons.calendar_view_week_outlined,
              size: 48,
              color: AppColors.accent,
            ),
          ),
          const SizedBox(height: 20),
          Text(
            'Sua grade está vazia',
            style: Theme.of(context).textTheme.titleLarge,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 8),
          Text(
            visitante
                ? 'No modo visitante a grade não é importada automaticamente. '
                      'Use o botão "+ Turma" para montar sua grade — ou entre na '
                      'sua conta e envie o histórico para preencher tudo sozinho.'
                : 'Envie seu histórico no fluxograma para importar as matérias '
                      'em curso, ou toque em "+ Turma" para adicionar turmas '
                      'manualmente.',
            textAlign: TextAlign.center,
            style: const TextStyle(color: AppColors.mutedForeground),
          ),
        ],
      ),
    );
  }
}

class _EstadoErro extends StatelessWidget {
  final String mensagem;
  final VoidCallback onTentarNovamente;

  const _EstadoErro({required this.mensagem, required this.onTentarNovamente});

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(mensagem),
          const SizedBox(height: 12),
          OutlinedButton(
            onPressed: onTentarNovamente,
            child: const Text('Tentar novamente'),
          ),
        ],
      ),
    );
  }
}

/// Chips de cenário: toque ativa, toque longo abre renomear/excluir.
class _BarraCenarios extends StatelessWidget {
  final CenariosGrade cenarios;
  final ValueChanged<int> onSelecionar;
  final ValueChanged<CenarioGrade> onOpcoes;
  final VoidCallback onNovo;

  const _BarraCenarios({
    required this.cenarios,
    required this.onSelecionar,
    required this.onOpcoes,
    required this.onNovo,
  });

  @override
  Widget build(BuildContext context) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          for (final c in cenarios.cenarios) ...[
            GestureDetector(
              onLongPress: () => onOpcoes(c),
              child: ChoiceChip(
                label: Text(c.nome),
                selected: c.id == cenarios.ativo,
                onSelected: (_) {
                  if (c.id == cenarios.ativo) {
                    onOpcoes(c);
                  } else {
                    onSelecionar(c.id);
                  }
                },
              ),
            ),
            const SizedBox(width: 8),
          ],
          ActionChip(
            avatar: const Icon(Icons.add, size: 18),
            label: const Text('Cenário'),
            tooltip: 'Novo cenário',
            onPressed: onNovo,
          ),
        ],
      ),
    );
  }
}

/// Sheet de opções antes de montar: teto de créditos do semestre.
class _OpcoesMontagemSheet extends StatefulWidget {
  final int creditosFixos;

  const _OpcoesMontagemSheet({required this.creditosFixos});

  @override
  State<_OpcoesMontagemSheet> createState() => _OpcoesMontagemSheetState();
}

class _OpcoesMontagemSheetState extends State<_OpcoesMontagemSheet> {
  double _limite = 24;

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final limite = _limite.round();
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('Montar automaticamente', style: tema.titleMedium),
          const SizedBox(height: 4),
          Text(
            'Encaixa as matérias que você pode cursar, sem choque de horário. '
            'Matérias em curso e turmas travadas ficam como estão.',
            style: tema.bodySmall,
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              const Expanded(child: Text('Créditos no semestre')),
              Text(
                '$limite cr · ${limite * 15} h',
                style: tema.labelLarge?.copyWith(color: AppColors.accent),
              ),
            ],
          ),
          Slider(
            value: _limite,
            min: 12,
            max: 32,
            divisions: 10,
            label: '$limite cr',
            onChanged: (v) => setState(() => _limite = v),
          ),
          if (widget.creditosFixos > 0)
            Text(
              '${widget.creditosFixos} créditos já ocupados por matérias em '
              'curso e turmas travadas.',
              style: tema.bodySmall,
            ),
          const SizedBox(height: 16),
          SizedBox(
            width: double.infinity,
            child: FilledButton.icon(
              onPressed: () => Navigator.of(context).pop(limite),
              icon: const Icon(Icons.auto_awesome),
              label: const Text('Montar grade'),
            ),
          ),
        ],
      ),
    );
  }
}

/// Outras turmas da mesma matéria, marcando as que batem com a grade.
class _TrocarTurmaSheet extends ConsumerWidget {
  final TurmaModel atual;
  final List<BigInt> ocupadas;

  const _TrocarTurmaSheet({required this.atual, required this.ocupadas});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 0, 16, 16),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('Trocar turma', style: tema.titleMedium),
                    Text(
                      '${atual.codigoMateria ?? ''} · ${atual.nomeMateria ?? ''}',
                      style: tema.bodySmall,
                    ),
                  ],
                ),
              ),
              IconButton(
                tooltip: 'Fechar',
                icon: const Icon(Icons.close),
                onPressed: () => Navigator.of(context).pop(),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Flexible(
            child: FutureBuilder<List<TurmaModel>>(
              future: ref
                  .read(gradeRepositoryProvider)
                  .turmasDaMateria(atual.idMateria),
              builder: (context, snap) {
                if (snap.connectionState != ConnectionState.done) {
                  return const Padding(
                    padding: EdgeInsets.all(24),
                    child: Center(child: CircularProgressIndicator()),
                  );
                }
                final turmas = snap.data ?? const <TurmaModel>[];
                if (turmas.length <= 1) {
                  return const Padding(
                    padding: EdgeInsets.symmetric(vertical: 24),
                    child: Text('Não há outra turma desta matéria no período.'),
                  );
                }
                return ListView(
                  shrinkWrap: true,
                  children: [
                    for (final t in turmas)
                      Builder(
                        builder: (context) {
                          final eAtual = t.idTurmas == atual.idTurmas;
                          final mask = parseHorarioToMask(t.horario);
                          final choca = ocupadas.any(
                            (o) => masksConflict(o, mask),
                          );
                          return ListTile(
                            contentPadding: EdgeInsets.zero,
                            enabled: !eAtual,
                            leading: Icon(
                              eAtual || choca
                                  ? Icons.warning_amber_rounded
                                  : Icons.schedule,
                              color: eAtual || choca
                                  ? const Color(0xFFFCA5A5)
                                  : AppColors.accent,
                            ),
                            title: Text(
                              'T${t.turma} · ${t.horario ?? 'a definir'}',
                            ),
                            subtitle: Text(
                              eAtual
                                  ? 'Atual · em choque'
                                  : [
                                      if (choca) 'Também bate com outra aula',
                                      if (t.docente?.trim().isNotEmpty == true)
                                        t.docente!.trim(),
                                      if (t.vagasSobrando != null)
                                        '${t.vagasSobrando} vagas',
                                    ].join(' · '),
                            ),
                            trailing: eAtual
                                ? null
                                : const Icon(Icons.chevron_right),
                            onTap: eAtual
                                ? null
                                : () => Navigator.of(context).pop(t),
                          );
                        },
                      ),
                  ],
                );
              },
            ),
          ),
        ],
      ),
    );
  }
}
