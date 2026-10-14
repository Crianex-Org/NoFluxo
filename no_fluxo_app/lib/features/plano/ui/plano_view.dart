import 'package:flutter/foundation.dart' show mapEquals;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/services/auth_service.dart';
import '../../../core/services/periodo_letivo.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../../fluxograma/ui/fluxograma_conexoes.dart';
import '../../fluxograma/ui/fluxograma_screen.dart'
    show resultadoStatusProvider;
import '../data/plano_repository.dart';
import '../domain/plano_formatura.dart';

// Cores do MateriaPlanCard/SvelteFlowHeaderNode do site.
const _fundoCardPlano = Color(0xFF161625);
const _faixaRecomendado = Color(0xFF185FA5);
const _faixaEstimado = Color(0xFF475569);
const _corCritica = Color(0xFF993C1D);
const _corDesbloqueia = Color(0xFF5EEAD4);
const _corIntegralizado = Color(0xFF6EE7B7);
const _corCabecalho = Color(0xFF60A5FA);
const double _larguraColuna = 176;

/// Segmento "Plano" da aba Planejar: Plano de Formatura gerado pelo Motor 2,
/// desenhado como o PlannerSvelteFlow do site — uma coluna por semestre,
/// "Em curso" primeiro, e as setas de pré-requisito da matéria tocada.
class PlanoView extends ConsumerStatefulWidget {
  const PlanoView({super.key});

  @override
  ConsumerState<PlanoView> createState() => _PlanoViewState();
}

enum _Etapa { carregando, configurar, gerando, pronto, erro }

class _PlanoViewState extends ConsumerState<PlanoView> {
  _Etapa _etapa = _Etapa.carregando;
  PreferenciasPlano _prefs = const PreferenciasPlano();
  PlanoFormatura? _plano;
  String _periodo = '';
  String? _erro;
  String? _selecionada;
  double? _limiteArrastando;
  int? _idUserCarregado;

  final _stackKey = GlobalKey();
  final _chaves = <String, GlobalKey>{};
  Map<String, Rect> _rects = const {};

  int get _idUser => ref.read(authProvider).valueOrNull?.user?.idUser ?? 0;

  Future<void> _iniciar() async {
    setState(() => _etapa = _Etapa.carregando);
    final repo = ref.read(planoRepositoryProvider);
    final resultados = await Future.wait<Object>([
      repo.carregarPreferencias(_idUser),
      PeriodoLetivo.atual(),
    ]);
    if (!mounted) return;
    _prefs = resultados[0] as PreferenciasPlano;
    _periodo = resultados[1] as String;
    if (_prefs.onboardingConcluido) {
      await _gerar();
    } else {
      setState(() => _etapa = _Etapa.configurar);
    }
  }

  Future<void> _gerar({bool salvar = false}) async {
    final resolvido = ref.read(resultadoStatusProvider);
    final dados = resolvido?.dados;
    if (resolvido == null || dados == null) {
      setState(() {
        _etapa = _Etapa.erro;
        _erro =
            'Abra o seu fluxograma (com histórico importado) para gerar o '
            'plano.';
      });
      return;
    }
    setState(() {
      _etapa = _Etapa.gerando;
      _selecionada = null;
    });
    final repo = ref.read(planoRepositoryProvider);
    try {
      if (salvar) {
        // Falha ao salvar preferências não impede gerar o plano.
        try {
          await repo.salvarPreferencias(_idUser, _prefs);
        } catch (_) {}
      }
      final plano = await repo.gerarPlano(
        curriculoCompleto: resolvido.curso.matrizCurricular,
        codigosConcluidos: resolvido.resultado.codigosConcluidos.toList(),
        semestreAtual: dados.semestreAtual,
        preferencias: _prefs,
      );
      if (!mounted) return;
      setState(() {
        _plano = plano;
        _etapa = _Etapa.pronto;
        _rects = const {};
      });
    } on PlanoException catch (e) {
      if (!mounted) return;
      setState(() {
        _etapa = _Etapa.erro;
        _erro = e.mensagem;
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _etapa = _Etapa.erro;
        _erro = 'Não foi possível gerar o plano agora.';
      });
    }
  }

  Future<void> _adiar(String codigo) async {
    _prefs = _prefs.copyWith(adiar: {..._prefs.adiar, codigo}.toList());
    await _gerar(salvar: true);
    if (mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('$codigo adiada. O plano foi recalculado.'),
          action: SnackBarAction(
            label: 'Desfazer',
            onPressed: () {
              _prefs = _prefs.copyWith(
                adiar: [
                  for (final c in _prefs.adiar)
                    if (c != codigo) c,
                ],
              );
              _gerar(salvar: true);
            },
          ),
        ),
      );
    }
  }

  void _medir() {
    if (!mounted) return;
    final stackBox = _stackKey.currentContext?.findRenderObject();
    if (stackBox is! RenderBox || !stackBox.hasSize) return;
    final novos = <String, Rect>{};
    _chaves.forEach((codigo, chave) {
      final box = chave.currentContext?.findRenderObject();
      if (box is! RenderBox || !box.attached || !box.hasSize) return;
      novos[codigo] =
          box.localToGlobal(Offset.zero, ancestor: stackBox) & box.size;
    });
    if (!mapEquals(novos, _rects)) setState(() => _rects = novos);
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authProvider).valueOrNull;
    if (auth == null || !auth.isLoggedIn) {
      return const _Aviso(
        icone: Icons.lock_outline,
        titulo: 'Entre na sua conta',
        texto:
            'O Plano de Formatura usa o seu histórico. Entre na conta para '
            'gerar o seu.',
      );
    }
    final idUser = auth.user?.idUser;
    if (idUser != _idUserCarregado) {
      _idUserCarregado = idUser;
      Future.microtask(() {
        if (mounted) _iniciar();
      });
    }

    return switch (_etapa) {
      _Etapa.carregando || _Etapa.gerando => const _Carregando(),
      _Etapa.configurar => _Configuracao(
        prefs: _prefs,
        onChanged: (p) => setState(() => _prefs = p),
        onGerar: () {
          _prefs = _prefs.copyWith(onboardingConcluido: true);
          _gerar(salvar: true);
        },
      ),
      _Etapa.erro => _Aviso(
        icone: Icons.error_outline,
        titulo: 'Plano indisponível',
        texto: _erro ?? '',
        acao: 'Tentar novamente',
        onAcao: _iniciar,
      ),
      _Etapa.pronto => _resultado(context),
    };
  }

  Widget _resultado(BuildContext context) {
    final plano = _plano!;
    final resolvido = ref.watch(resultadoStatusProvider);
    final tema = Theme.of(context).textTheme;
    final pcts = plano.percentuaisAcumulados();
    final limite = (_limiteArrastando ?? _prefs.limiteCreditos.toDouble())
        .round();
    final semestreAtual = resolvido?.dados?.semestreAtual ?? 0;

    // Só setas que avançam no tempo: o Motor 2 às vezes põe pré-requisito e
    // dependente no mesmo semestre, e a curva voltaria por cima do card.
    final arestas = resolvido == null
        ? const <ArestaConexao>[]
        : [
            for (final a in arestasDePreRequisito(resolvido.curso))
              if (_rects[a.de] case final de?)
                if (_rects[a.para] case final para?)
                  if (para.left > de.right) a,
          ];
    WidgetsBinding.instance.addPostFrameCallback((_) => _medir());

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _CardResumo(
          formatura: plano.formatura(_periodo),
          semestres: plano.semestres.length,
          limite: limite,
          criticas: plano.criticas,
          onArrastar: (v) => setState(() => _limiteArrastando = v),
          onSoltar: (v) {
            setState(() => _limiteArrastando = null);
            _prefs = _prefs.copyWith(limiteCreditos: v.round());
            _gerar(salvar: true);
          },
          onPreferencias: () => setState(() => _etapa = _Etapa.configurar),
          valorSlider: _limiteArrastando ?? _prefs.limiteCreditos.toDouble(),
        ),
        const SizedBox(height: 12),
        const _Legenda(),
        if (plano.naoAlocadas.isNotEmpty) ...[
          const SizedBox(height: 8),
          Text(
            '${plano.naoAlocadas.length} matéria(s) ficaram fora do plano: '
            '${plano.naoAlocadas.join(', ')}.',
            style: tema.bodySmall?.copyWith(color: const Color(0xFFFFD230)),
          ),
        ],
        const SizedBox(height: 12),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: Stack(
            key: _stackKey,
            children: [
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _Coluna(
                    titulo: semestreAtual > 0
                        ? '$semestreAtualº sem · $_periodo'
                        : _periodo,
                    tipo: 'Em curso',
                    icone: Icons.event_available,
                    pct: pcts.isNotEmpty ? pcts.first : null,
                    filhos: [
                      for (final m in plano.emCurso)
                        _CardPlano(
                          key: _chaves.putIfAbsent(m.codigo, GlobalKey.new),
                          codigo: m.codigo,
                          nome: m.nome,
                          creditos: m.creditos,
                          motivo: 'Você está cursando',
                          emCurso: true,
                          selecionada: _selecionada == m.codigo,
                          onTap: () => _alternar(m.codigo),
                          onTurmas: () =>
                              context.go('/turmas?codigo=${m.codigo}'),
                        ),
                    ],
                  ),
                  for (var i = 0; i < plano.semestres.length; i++)
                    _Coluna(
                      titulo:
                          '${semestreAtual > 0 ? '${semestreAtual + i + 1}º sem · ' : ''}'
                          '${plano.semestres[i].semestre ?? avancarPeriodo(_periodo, i + 1)}',
                      tipo: plano.semestres[i].tipo.rotulo,
                      icone: Icons.calendar_month,
                      pct: pcts.length > i + 1 ? pcts[i + 1] : null,
                      filhos: [
                        for (final item in plano.semestres[i].itens)
                          switch (item) {
                            MateriaPlano m => _CardPlano(
                              key: _chaves.putIfAbsent(m.codigo, GlobalKey.new),
                              codigo: m.codigo,
                              nome: m.nome,
                              creditos: m.creditos,
                              motivo: m.motivo,
                              critica: m.critica,
                              desbloqueia: m.desbloqueiaDireto,
                              optativa: m.optativa,
                              recomendado:
                                  plano.semestres[i].tipo ==
                                  TipoSemestrePlano.recomendado,
                              selecionada: _selecionada == m.codigo,
                              onTap: () => _alternar(m.codigo),
                              onTurmas: () =>
                                  context.go('/turmas?codigo=${m.codigo}'),
                              onAdiar: () => _adiar(m.codigo),
                            ),
                            SlotPlano s => _CardSlot(slot: s),
                          },
                      ],
                    ),
                ],
              ),
              Positioned.fill(
                child: IgnorePointer(
                  child: CustomPaint(
                    painter: ConexoesPainter(
                      modo: _selecionada == null
                          ? ModoConexoes.desligado
                          : ModoConexoes.direto,
                      selecionada: _selecionada,
                      arestas: arestas,
                      rects: _rects,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        Text(
          'Toque numa matéria para ver as setas e as ações. Arraste para o '
          'lado para ver os outros semestres.',
          textAlign: TextAlign.center,
          style: tema.bodySmall,
        ),
      ],
    );
  }

  void _alternar(String codigo) =>
      setState(() => _selecionada = _selecionada == codigo ? null : codigo);
}

// ── Widgets ──────────────────────────────────────────────────────────────────

class _CardResumo extends StatelessWidget {
  final String formatura;
  final int semestres;
  final int limite;
  final int criticas;
  final double valorSlider;
  final ValueChanged<double> onArrastar;
  final ValueChanged<double> onSoltar;
  final VoidCallback onPreferencias;

  const _CardResumo({
    required this.formatura,
    required this.semestres,
    required this.limite,
    required this.criticas,
    required this.valorSlider,
    required this.onArrastar,
    required this.onSoltar,
    required this.onPreferencias,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 8),
      decoration: BoxDecoration(
        gradient: LinearGradient(
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
          colors: [
            AppColors.primary.withValues(alpha: 0.22),
            AppColors.surface,
          ],
        ),
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.primary.withValues(alpha: 0.45)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'FORMATURA PREVISTA',
                      style: tema.labelSmall?.copyWith(
                        color: AppColors.accent,
                        letterSpacing: 1,
                      ),
                    ),
                    Text(formatura, style: tema.headlineMedium),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Text('$semestres semestres', style: tema.bodySmall),
                  Text(
                    '$limite cr/sem · ${limite * 15} h',
                    style: tema.bodySmall,
                  ),
                  if (criticas > 0)
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.local_fire_department,
                          size: 14,
                          color: Color(0xFFFCA5A5),
                        ),
                        Text(
                          '$criticas críticas',
                          style: tema.bodySmall?.copyWith(
                            color: const Color(0xFFFCA5A5),
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ],
          ),
          Slider(
            value: valorSlider.clamp(
              kLimiteCreditosMin.toDouble(),
              kLimiteCreditosMax.toDouble(),
            ),
            min: kLimiteCreditosMin.toDouble(),
            max: kLimiteCreditosMax.toDouble(),
            divisions: (kLimiteCreditosMax - kLimiteCreditosMin) ~/ 2,
            label: '$limite cr',
            onChanged: onArrastar,
            onChangeEnd: onSoltar,
          ),
          Row(
            children: [
              Expanded(
                child: Text(
                  'Solte o slider para recalcular.',
                  style: tema.bodySmall,
                ),
              ),
              TextButton.icon(
                onPressed: onPreferencias,
                icon: const Icon(Icons.tune, size: 18),
                label: const Text('Preferências'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _Legenda extends StatelessWidget {
  const _Legenda();

  @override
  Widget build(BuildContext context) {
    Widget item(Color fundo, Color faixa, String texto) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 12,
          height: 12,
          decoration: BoxDecoration(
            color: fundo,
            borderRadius: BorderRadius.circular(3),
            border: Border(left: BorderSide(color: faixa, width: 3)),
          ),
        ),
        const SizedBox(width: 5),
        Text(texto, style: Theme.of(context).textTheme.bodySmall),
      ],
    );
    return Wrap(
      spacing: 12,
      runSpacing: 6,
      children: [
        item(AppColors.materiaInProgress, const Color(0xFFC4B5FD), 'Em curso'),
        item(_fundoCardPlano, _faixaRecomendado, 'Recomendado'),
        item(_fundoCardPlano, _faixaEstimado, 'Estimado'),
      ],
    );
  }
}

class _Coluna extends StatelessWidget {
  final String titulo;
  final String tipo;
  final IconData icone;
  final int? pct;
  final List<Widget> filhos;

  const _Coluna({
    required this.titulo,
    required this.tipo,
    required this.icone,
    required this.pct,
    required this.filhos,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      width: _larguraColuna,
      margin: const EdgeInsets.only(right: 24),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: AppColors.border),
              gradient: LinearGradient(
                begin: Alignment.topCenter,
                end: Alignment.bottomCenter,
                colors: [
                  Colors.white.withValues(alpha: 0.06),
                  Colors.transparent,
                ],
              ),
            ),
            child: Column(
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Icon(icone, size: 15, color: _corCabecalho),
                    const SizedBox(width: 4),
                    Flexible(
                      child: Text(
                        titulo,
                        overflow: TextOverflow.ellipsis,
                        style: tema.titleSmall?.copyWith(fontSize: 12.5),
                      ),
                    ),
                  ],
                ),
                Text(
                  tipo.toUpperCase(),
                  style: tema.labelSmall?.copyWith(
                    letterSpacing: 0.8,
                    color: AppColors.mutedForeground,
                  ),
                ),
                if (pct != null)
                  Text(
                    '$pct% integralizado',
                    style: tema.labelSmall?.copyWith(color: _corIntegralizado),
                  ),
              ],
            ),
          ),
          const SizedBox(height: 10),
          for (final f in filhos) ...[f, const SizedBox(height: 10)],
        ],
      ),
    );
  }
}

class _CardPlano extends StatelessWidget {
  final String codigo;
  final String nome;
  final int creditos;
  final String motivo;
  final bool critica;
  final int desbloqueia;
  final bool optativa;
  final bool emCurso;
  final bool recomendado;
  final bool selecionada;
  final VoidCallback onTap;
  final VoidCallback onTurmas;
  final VoidCallback? onAdiar;

  const _CardPlano({
    super.key,
    required this.codigo,
    required this.nome,
    required this.creditos,
    required this.motivo,
    required this.selecionada,
    required this.onTap,
    required this.onTurmas,
    this.onAdiar,
    this.critica = false,
    this.desbloqueia = 0,
    this.optativa = false,
    this.emCurso = false,
    this.recomendado = false,
  });

  @override
  Widget build(BuildContext context) {
    final fundo = emCurso ? AppColors.materiaInProgress : _fundoCardPlano;
    final faixa = emCurso
        ? const Color(0xFFC4B5FD)
        : recomendado
        ? _faixaRecomendado
        : _faixaEstimado;
    // Faixa lateral como widget próprio: o Flutter não aceita borda de cores
    // diferentes junto com borderRadius.
    return Material(
      color: fundo,
      clipBehavior: Clip.antiAlias,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(10),
        side: BorderSide(
          color: selecionada
              ? AppColors.accent
              : Colors.white.withValues(alpha: 0.08),
          width: selecionada ? 1.5 : 1,
        ),
      ),
      child: InkWell(
        onTap: onTap,
        child: IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Container(width: 4, color: faixa),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(8, 9, 10, 9),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text(
                              codigo,
                              style: AppTheme.codigoMateriaStyle(
                                fontSize: 11,
                                color: Colors.white,
                              ).copyWith(fontWeight: FontWeight.w800),
                            ),
                          ),
                          if (optativa) ...[
                            const _Selo(
                              texto: 'opt.',
                              fundo: Color(0xD92B7FFF),
                              cor: Colors.white,
                            ),
                            const SizedBox(width: 4),
                          ],
                          _Selo(
                            texto: '${creditos}cr',
                            fundo: Colors.white.withValues(alpha: 0.10),
                            cor: Colors.white,
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        nome,
                        maxLines: 3,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                          height: 1.25,
                        ),
                      ),
                      if (motivo.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          motivo,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.labelSmall
                              ?.copyWith(
                                color: emCurso
                                    ? Colors.white.withValues(alpha: 0.8)
                                    : const Color(0xFF9CA3AF),
                              ),
                        ),
                      ],
                      if (critica || desbloqueia > 0) ...[
                        const SizedBox(height: 6),
                        Wrap(
                          spacing: 4,
                          runSpacing: 4,
                          children: [
                            if (critica)
                              const _Selo(
                                texto: 'Crítica',
                                icone: Icons.local_fire_department,
                                fundo: _corCritica,
                                cor: Colors.white,
                              ),
                            if (desbloqueia > 0)
                              _Selo(
                                texto: '$desbloqueia mat.',
                                icone: Icons.arrow_outward,
                                fundo: const Color(0x380D9488),
                                cor: _corDesbloqueia,
                              ),
                          ],
                        ),
                      ],
                      if (selecionada) ...[
                        const SizedBox(height: 8),
                        _AcoesRapidas(onTurmas: onTurmas, onAdiar: onAdiar),
                      ],
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AcoesRapidas extends StatelessWidget {
  final VoidCallback onTurmas;
  final VoidCallback? onAdiar;

  const _AcoesRapidas({required this.onTurmas, this.onAdiar});

  @override
  Widget build(BuildContext context) {
    Widget botao(IconData icone, String texto, VoidCallback onTap) => Expanded(
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 7),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icone, size: 14, color: AppColors.accent),
              const SizedBox(width: 3),
              Flexible(
                child: Text(
                  texto,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w700,
                    color: Colors.white,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
    return Container(
      clipBehavior: Clip.antiAlias,
      decoration: BoxDecoration(
        color: const Color(0xFF1E1E2D),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
      ),
      child: Row(
        children: [
          botao(Icons.groups_outlined, 'Turmas', onTurmas),
          if (onAdiar != null) ...[
            Container(
              width: 1,
              height: 20,
              color: Colors.white.withValues(alpha: 0.14),
            ),
            botao(Icons.schedule, 'Adiar', onAdiar!),
          ],
        ],
      ),
    );
  }
}

class _CardSlot extends StatelessWidget {
  final SlotPlano slot;

  const _CardSlot({required this.slot});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        borderRadius: BorderRadius.circular(10),
        border: Border.all(color: Colors.white.withValues(alpha: 0.18)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  slot.complementar ? 'COMPLEMENTAR' : 'OPTATIVA',
                  style: AppTheme.codigoMateriaStyle(
                    fontSize: 11,
                    color: AppColors.mutedForeground,
                  ),
                ),
              ),
              _Selo(
                texto: '${slot.horas}h',
                fundo: Colors.white.withValues(alpha: 0.08),
                cor: AppColors.mutedForeground,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            slot.descricao.isNotEmpty
                ? slot.descricao
                : slot.complementar
                ? 'Atividades complementares'
                : 'Optativa a escolher',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _Selo extends StatelessWidget {
  final String texto;
  final IconData? icone;
  final Color fundo;
  final Color cor;

  const _Selo({
    required this.texto,
    required this.fundo,
    required this.cor,
    this.icone,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: fundo,
        borderRadius: BorderRadius.circular(99),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icone != null) ...[
            Icon(icone, size: 11, color: cor),
            const SizedBox(width: 2),
          ],
          Text(
            texto,
            style: TextStyle(
              fontSize: 10,
              fontWeight: FontWeight.w700,
              color: cor,
            ),
          ),
        ],
      ),
    );
  }
}

class _Configuracao extends StatelessWidget {
  final PreferenciasPlano prefs;
  final ValueChanged<PreferenciasPlano> onChanged;
  final VoidCallback onGerar;

  const _Configuracao({
    required this.prefs,
    required this.onChanged,
    required this.onGerar,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Plano de Formatura', style: tema.titleLarge),
        const SizedBox(height: 4),
        Text(
          'Um plano semestre a semestre até a sua formatura, calculado a '
          'partir do seu histórico. As mesmas preferências valem no site.',
          style: tema.bodySmall,
        ),
        const SizedBox(height: 16),
        Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppColors.surface,
            borderRadius: BorderRadius.circular(16),
            border: Border.all(color: AppColors.border),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('SEU OBJETIVO', style: tema.labelSmall),
              const SizedBox(height: 8),
              SegmentedButton<ObjetivoPlano>(
                segments: [
                  for (final o in ObjetivoPlano.values)
                    ButtonSegment(value: o, label: Text(o.rotulo)),
                ],
                selected: {prefs.objetivo},
                showSelectedIcon: false,
                onSelectionChanged: (v) =>
                    onChanged(prefs.copyWith(objetivo: v.first)),
              ),
              const SizedBox(height: 16),
              Row(
                children: [
                  const Expanded(child: Text('Créditos por semestre')),
                  Text(
                    '${prefs.limiteCreditos} cr · '
                    '${prefs.limiteCreditos * 15} h',
                    style: tema.labelLarge?.copyWith(color: AppColors.accent),
                  ),
                ],
              ),
              Slider(
                value: prefs.limiteCreditos.toDouble(),
                min: kLimiteCreditosMin.toDouble(),
                max: kLimiteCreditosMax.toDouble(),
                divisions: (kLimiteCreditosMax - kLimiteCreditosMin) ~/ 2,
                label: '${prefs.limiteCreditos} cr',
                onChanged: (v) =>
                    onChanged(prefs.copyWith(limiteCreditos: v.round())),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Material(
          color: AppColors.surface,
          clipBehavior: Clip.antiAlias,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(16),
            side: const BorderSide(color: AppColors.border),
          ),
          child: SwitchListTile(
            secondary: const Icon(Icons.work_outline, color: AppColors.accent),
            title: const Text('Trabalho ou estágio'),
            subtitle: const Text('Considera menos tempo livre por semestre'),
            value: prefs.trabalha,
            onChanged: (v) => onChanged(prefs.copyWith(trabalha: v)),
          ),
        ),
        const SizedBox(height: 16),
        FilledButton.icon(
          onPressed: onGerar,
          icon: const Icon(Icons.auto_awesome),
          label: const Text('Gerar meu plano'),
        ),
      ],
    );
  }
}

class _Carregando extends StatelessWidget {
  const _Carregando();

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 48),
      child: Column(
        children: [
          const CircularProgressIndicator(),
          const SizedBox(height: 16),
          Text(
            'Calculando seu plano…',
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
    );
  }
}

class _Aviso extends StatelessWidget {
  final IconData icone;
  final String titulo;
  final String texto;
  final String? acao;
  final VoidCallback? onAcao;

  const _Aviso({
    required this.icone,
    required this.titulo,
    required this.texto,
    this.acao,
    this.onAcao,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: AppColors.border),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icone, color: AppColors.accent, size: 32),
          const SizedBox(height: 12),
          Text(titulo, style: tema.titleMedium),
          const SizedBox(height: 6),
          Text(texto, style: tema.bodySmall),
          if (acao != null) ...[
            const SizedBox(height: 12),
            OutlinedButton(onPressed: onAcao, child: Text(acao!)),
          ],
        ],
      ),
    );
  }
}
