import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/config/rotas.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/utils/horario_slots.dart';
import '../../grade/providers/pedido_montagem.dart';
import '../../suporte/data/suporte_repository.dart';
import '../../suporte/data/ticket_model.dart';
import '../data/assistente_repository.dart';
import '../domain/cota_darcy.dart';
import '../domain/reply_parser.dart';

/// Chat "Darcy" — Assistente IA do NoFluxo, tela cheia.
///
/// A conversa vive NO SERVIDOR (sessão keyed pelo token): o app manda só a
/// mensagem nova e a tela sempre começa limpa, com sugestões. Aberta via
/// `Navigator.push` a partir do FAB do fluxograma — sem rota própria.
class AssistenteScreen extends ConsumerStatefulWidget {
  const AssistenteScreen({super.key});

  @override
  ConsumerState<AssistenteScreen> createState() => _AssistenteScreenState();
}

/// Sugestões mostradas quando a conversa está vazia.
const List<String> _sugestoes = [
  'O que falta para eu me formar?',
  'Me recomenda optativas de IA',
  'Quais turmas de CIC0007 têm vaga?',
];

/// Um item da conversa.
sealed class _ItemChat {
  const _ItemChat();
}

class _ItemUsuario extends _ItemChat {
  final String texto;

  const _ItemUsuario(this.texto);
}

class _ItemDarcy extends _ItemChat {
  final List<BlocoChat> blocos;

  const _ItemDarcy(this.blocos);
}

/// Erro de envio, exibido como mensagem do sistema com "Tentar de novo".
class _ItemErro extends _ItemChat {
  final String mensagem;

  /// Texto do usuário cuja resposta falhou (para o retry).
  final String textoOriginal;

  const _ItemErro(this.mensagem, this.textoOriginal);
}

class _AssistenteScreenState extends ConsumerState<AssistenteScreen> {
  final List<_ItemChat> _mensagens = [];
  final TextEditingController _campo = TextEditingController();
  final ScrollController _scroll = ScrollController();
  bool _pensando = false;

  @override
  void initState() {
    super.initState();
    // Rodinha da cota ao abrir (não consome pergunta). Espera o auth: na
    // abertura ele ainda pode estar carregando.
    ref.listenManual<bool>(estaLogadoProvider, (_, logado) {
      if (logado) ref.read(assistenteRepositoryProvider).carregarCota();
    }, fireImmediately: true);
  }

  /// "Montar esta grade": leva a sugestão para Planejar › Grade.
  void _montarGrade(BlocoMontarGrade sugestao) {
    ref.read(pedidoMontagemProvider.notifier).state = PedidoMontagem(
      codigos: sugestao.codigos,
      turnos: sugestao.turnos,
    );
    final router = GoRouter.of(context);
    Navigator.of(context).maybePop();
    router.go('/grade');
  }

  Future<void> _pedirMaisPerguntas() async {
    final enviado = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      backgroundColor: AppColors.surface,
      builder: (_) => _PedidoMaisPerguntasSheet(
        cota: ref.read(assistenteRepositoryProvider).cota.value,
      ),
    );
    if (enviado == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text(
            'Pedido enviado. A resposta chega em Perfil › Suporte e feedback.',
          ),
        ),
      );
    }
  }

  @override
  void dispose() {
    _campo.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _rolarParaOFim() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        _scroll.position.maxScrollExtent,
        duration: const Duration(milliseconds: 200),
        curve: Curves.easeOut,
      );
    });
  }

  /// Envia [texto] como nova mensagem do usuário.
  Future<void> _enviar(String texto) async {
    final msg = texto.trim();
    if (msg.isEmpty || _pensando) return;
    _campo.clear();
    setState(() => _mensagens.add(_ItemUsuario(msg)));
    await _processar(msg);
  }

  /// Retry de [item]: some com o erro e reenvia o mesmo texto, sem duplicar
  /// a bolha do usuário (que continua no histórico).
  Future<void> _tentarDeNovo(_ItemErro item) async {
    if (_pensando) return;
    setState(() => _mensagens.remove(item));
    await _processar(item.textoOriginal);
  }

  Future<void> _processar(String msg) async {
    setState(() => _pensando = true);
    _rolarParaOFim();

    // Matriz curricular do histórico do aluno, quando existir — contexto
    // para o orquestrador no backend.
    final curriculo = ref
        .read(authProvider)
        .valueOrNull
        ?.dados
        ?.matrizCurricular;

    try {
      final reply = await ref
          .read(assistenteRepositoryProvider)
          .enviarMensagem(msg, curriculoCompleto: curriculo);
      if (!mounted) return;
      setState(() {
        _pensando = false;
        _mensagens.add(_ItemDarcy(parseReply(reply)));
      });
    } on AssistenteException catch (e) {
      if (!mounted) return;
      setState(() {
        _pensando = false;
        _mensagens.add(_ItemErro(e.mensagem, msg));
      });
    }
    _rolarParaOFim();
  }

  /// Badge tocado: fecha o chat (quando empilhado) e abre a busca de turmas.
  void _abrirTurmas(String codigo) {
    final destino = rotaTurmas(codigo: codigo);
    // Captura o router antes do pop — o context deixa de estar montado
    // depois que a tela empilhada fecha.
    final router = GoRouter.of(context);
    Navigator.of(context).maybePop();
    router.go(destino);
  }

  @override
  Widget build(BuildContext context) {
    final estaLogado = ref.watch(estaLogadoProvider);

    final cota = ref.watch(assistenteRepositoryProvider).cota;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Darcy'),
        actions: [
          if (estaLogado)
            ValueListenableBuilder<CotaDarcy?>(
              valueListenable: cota,
              builder: (context, atual, _) => atual == null
                  ? const SizedBox.shrink()
                  : _RodinhaCota(cota: atual),
            ),
        ],
      ),
      body: !estaLogado
          ? const _PedirLoginView()
          : SafeArea(
              child: Column(
                children: [
                  Expanded(
                    child: _mensagens.isEmpty && !_pensando
                        ? _SugestoesView(onEnviar: _enviar)
                        : _ListaMensagens(
                            mensagens: _mensagens,
                            pensando: _pensando,
                            scroll: _scroll,
                            onEnviar: _enviar,
                            onTentarDeNovo: _tentarDeNovo,
                            onAbrirTurmas: _abrirTurmas,
                            onMontarGrade: _montarGrade,
                          ),
                  ),
                  ValueListenableBuilder<CotaDarcy?>(
                    valueListenable: cota,
                    builder: (context, atual, _) => atual?.esgotada == true
                        ? _CardLimite(
                            cota: atual!,
                            onPedir: _pedirMaisPerguntas,
                          )
                        : _CampoDeMensagem(
                            controller: _campo,
                            enviando: _pensando,
                            onEnviar: _enviar,
                          ),
                  ),
                ],
              ),
            ),
    );
  }
}

// ── Visitante ────────────────────────────────────────────────────────────────

class _PedirLoginView extends StatelessWidget {
  const _PedirLoginView();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(Icons.auto_awesome, size: 40, color: AppColors.accent),
            const SizedBox(height: 12),
            Text(
              'Entre para conversar com o Darcy',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium,
            ),
            const SizedBox(height: 6),
            Text(
              'O assistente usa o seu histórico para responder — '
              'é preciso estar logado.',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 16),
            ElevatedButton(
              onPressed: () {
                final router = GoRouter.of(context);
                Navigator.of(context).maybePop();
                router.go('/login');
              },
              child: const Text('Fazer login'),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Conversa vazia: saudação + sugestões ─────────────────────────────────────

class _SugestoesView extends StatelessWidget {
  final void Function(String) onEnviar;

  const _SugestoesView({required this.onEnviar});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Icon(Icons.auto_awesome, size: 44, color: AppColors.accent),
            const SizedBox(height: 12),
            Text(
              'Oi! Eu sou o Darcy',
              textAlign: TextAlign.center,
              style: tema.titleLarge,
            ),
            const SizedBox(height: 6),
            Text(
              'Pergunte sobre o seu curso, matérias e turmas.',
              textAlign: TextAlign.center,
              style: tema.bodySmall,
            ),
            const SizedBox(height: 20),
            for (final sugestao in _sugestoes)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: Material(
                  color: AppColors.surface,
                  borderRadius: BorderRadius.circular(AppTheme.radius),
                  child: InkWell(
                    borderRadius: BorderRadius.circular(AppTheme.radius),
                    onTap: () => onEnviar(sugestao),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        border: Border.all(color: AppColors.border),
                        borderRadius: BorderRadius.circular(AppTheme.radius),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.chat_bubble_outline,
                            size: 16,
                            color: AppColors.accent,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(sugestao, style: tema.bodyMedium),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

// ── Lista de mensagens ───────────────────────────────────────────────────────

class _ListaMensagens extends StatelessWidget {
  final List<_ItemChat> mensagens;
  final bool pensando;
  final ScrollController scroll;
  final void Function(String) onEnviar;
  final void Function(_ItemErro) onTentarDeNovo;
  final void Function(String) onAbrirTurmas;
  final void Function(BlocoMontarGrade) onMontarGrade;

  const _ListaMensagens({
    required this.mensagens,
    required this.pensando,
    required this.scroll,
    required this.onEnviar,
    required this.onTentarDeNovo,
    required this.onAbrirTurmas,
    required this.onMontarGrade,
  });

  @override
  Widget build(BuildContext context) {
    final total = mensagens.length + (pensando ? 1 : 0);
    return ListView.builder(
      controller: scroll,
      padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
      itemCount: total,
      itemBuilder: (context, index) {
        if (index >= mensagens.length) return const _PensandoIndicator();
        final item = mensagens[index];
        return Padding(
          padding: const EdgeInsets.only(bottom: 12),
          child: switch (item) {
            _ItemUsuario(:final texto) => _BolhaUsuario(texto: texto),
            _ItemDarcy(:final blocos) => _MensagemDarcy(
              blocos: blocos,
              onEnviar: onEnviar,
              onAbrirTurmas: onAbrirTurmas,
              onMontarGrade: onMontarGrade,
            ),
            final _ItemErro erro => _MensagemErro(
              item: erro,
              onTentarDeNovo: () => onTentarDeNovo(erro),
            ),
          },
        );
      },
    );
  }
}

class _BolhaUsuario extends StatelessWidget {
  final String texto;

  const _BolhaUsuario({required this.texto});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerRight,
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.8,
        ),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: const BoxDecoration(
          color: AppColors.primary,
          borderRadius: BorderRadius.only(
            topLeft: Radius.circular(AppTheme.radius),
            topRight: Radius.circular(AppTheme.radius),
            bottomLeft: Radius.circular(AppTheme.radius),
            bottomRight: Radius.circular(4),
          ),
        ),
        child: Text(
          texto,
          style: Theme.of(
            context,
          ).textTheme.bodyMedium?.copyWith(color: Colors.white, height: 1.35),
        ),
      ),
    );
  }
}

class _MensagemDarcy extends StatelessWidget {
  final List<BlocoChat> blocos;
  final void Function(String) onEnviar;
  final void Function(String) onAbrirTurmas;
  final void Function(BlocoMontarGrade) onMontarGrade;

  const _MensagemDarcy({
    required this.blocos,
    required this.onEnviar,
    required this.onAbrirTurmas,
    required this.onMontarGrade,
  });

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.88,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final bloco in blocos)
              Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: switch (bloco) {
                  BlocoBolha(:final segmentos) => _BolhaDarcy(
                    segmentos: segmentos,
                    onAbrirTurmas: onAbrirTurmas,
                  ),
                  BlocoTurma(:final turma) => _CardTurma(turma: turma),
                  BlocoBotoes(:final botoes) => Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      for (final botao in botoes)
                        OutlinedButton(
                          style: OutlinedButton.styleFrom(
                            minimumSize: const Size(0, 40),
                            padding: const EdgeInsets.symmetric(horizontal: 14),
                            foregroundColor: AppColors.accent,
                            side: BorderSide(
                              color: AppColors.accent.withValues(alpha: 0.45),
                            ),
                          ),
                          onPressed: () => onEnviar(botao.mensagem),
                          child: Text(botao.label),
                        ),
                    ],
                  ),
                  final BlocoMontarGrade sugestao => _CardMontarGrade(
                    sugestao: sugestao,
                    onMontar: () => onMontarGrade(sugestao),
                  ),
                },
              ),
          ],
        ),
      ),
    );
  }
}

class _BolhaDarcy extends StatelessWidget {
  final List<SegmentoChat> segmentos;
  final void Function(String) onAbrirTurmas;

  const _BolhaDarcy({required this.segmentos, required this.onAbrirTurmas});

  @override
  Widget build(BuildContext context) {
    final estilo = Theme.of(
      context,
    ).textTheme.bodyMedium?.copyWith(height: 1.4);
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: const BorderRadius.only(
          topLeft: Radius.circular(AppTheme.radius),
          topRight: Radius.circular(AppTheme.radius),
          bottomLeft: Radius.circular(4),
          bottomRight: Radius.circular(AppTheme.radius),
        ),
      ),
      child: Text.rich(
        TextSpan(
          style: estilo,
          children: [
            for (final segmento in segmentos)
              switch (segmento) {
                SegmentoTexto(:final valor) => TextSpan(text: valor),
                SegmentoNegrito(:final valor) => TextSpan(
                  text: valor,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                SegmentoBadge(:final codigo) => WidgetSpan(
                  alignment: PlaceholderAlignment.middle,
                  child: _BadgeMateria(
                    codigo: codigo,
                    onTap: () => onAbrirTurmas(codigo),
                  ),
                ),
              },
          ],
        ),
      ),
    );
  }
}

/// Código de matéria tocável — abre `/turmas?codigo=X`.
class _BadgeMateria extends StatelessWidget {
  final String codigo;
  final VoidCallback onTap;

  const _BadgeMateria({required this.codigo, required this.onTap});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 2),
      child: Material(
        color: AppColors.primary.withValues(alpha: 0.18),
        borderRadius: BorderRadius.circular(6),
        child: InkWell(
          borderRadius: BorderRadius.circular(6),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
            decoration: BoxDecoration(
              border: Border.all(
                color: AppColors.accent.withValues(alpha: 0.5),
              ),
              borderRadius: BorderRadius.circular(6),
            ),
            child: Text(
              codigo,
              style: AppTheme.codigoMateriaStyle(
                fontSize: 12,
                color: AppColors.accent,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Card de turma sugerida (`[TURMA|...]`).
class _CardTurma extends StatelessWidget {
  final TurmaChat turma;

  const _CardTurma({required this.turma});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    // Horário humanizado; EAD / "A DEFINIR" não casa e cai no texto cru.
    final horario = describeHorario(turma.horario);
    final periodo = turma.periodo;

    Widget linha(IconData icone, String texto) => Padding(
      padding: const EdgeInsets.only(top: 4),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icone, size: 14, color: AppColors.mutedForeground),
          const SizedBox(width: 8),
          Expanded(child: Text(texto, style: tema.bodySmall)),
        ],
      ),
    );

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.surface,
        border: Border.all(color: AppColors.border),
        borderRadius: BorderRadius.circular(AppTheme.radius),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              const Icon(
                Icons.groups_outlined,
                size: 16,
                color: AppColors.accent,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text('Turma ${turma.turma}', style: tema.titleSmall),
              ),
              if (periodo != null && periodo.isNotEmpty)
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: AppColors.secondary,
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(periodo, style: tema.labelSmall),
                ),
            ],
          ),
          linha(Icons.person_outline, turma.professor),
          linha(Icons.schedule, horario.isEmpty ? turma.horario : horario),
          linha(Icons.place_outlined, turma.local),
          linha(Icons.event_seat_outlined, '${turma.vagas} vagas'),
        ],
      ),
    );
  }
}

class _MensagemErro extends StatelessWidget {
  final _ItemErro item;
  final VoidCallback onTentarDeNovo;

  const _MensagemErro({required this.item, required this.onTentarDeNovo});

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        constraints: BoxConstraints(
          maxWidth: MediaQuery.sizeOf(context).width * 0.88,
        ),
        padding: const EdgeInsets.fromLTRB(14, 10, 14, 4),
        decoration: BoxDecoration(
          color: AppColors.destructive.withValues(alpha: 0.08),
          border: Border.all(
            color: AppColors.destructive.withValues(alpha: 0.4),
          ),
          borderRadius: BorderRadius.circular(AppTheme.radius),
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(
                  Icons.error_outline,
                  size: 16,
                  color: AppColors.destructive,
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    item.mensagem,
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      color: AppColors.foreground,
                    ),
                  ),
                ),
              ],
            ),
            Align(
              alignment: Alignment.centerRight,
              child: TextButton(
                onPressed: onTentarDeNovo,
                child: const Text('Tentar de novo'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Etapas de espera exibidas conforme o tempo passa: (segundos, texto).
///
/// O backend não expõe streaming para `POST /chat/send` (o único SSE que
/// existe, `/assistente/analyze-sabia-stream`, é de outro fluxo — análise de
/// interesse sem autenticação nem histórico). As etapas aqui são estimadas
/// pelo tempo decorrido, só para a espera de até 90s não parecer travada.
const List<(int, String)> _etapasDeEspera = [
  (0, 'O Darcy está pensando…'),
  (6, 'Consultando seus dados…'),
  (18, 'Cruzando matérias e turmas…'),
  (40, 'Escrevendo a resposta — pode levar mais de um minuto…'),
];

/// Spinner + etapa de espera que avança sozinha com o tempo.
class _PensandoIndicator extends StatefulWidget {
  const _PensandoIndicator();

  @override
  State<_PensandoIndicator> createState() => _PensandoIndicatorState();
}

class _PensandoIndicatorState extends State<_PensandoIndicator> {
  Timer? _timer;
  int _segundos = 0;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted) setState(() => _segundos++);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  String get _texto {
    var texto = _etapasDeEspera.first.$2;
    for (final (inicio, etapa) in _etapasDeEspera) {
      if (_segundos >= inicio) texto = etapa;
    }
    return texto;
  }

  @override
  Widget build(BuildContext context) {
    return Align(
      alignment: Alignment.centerLeft,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
        decoration: BoxDecoration(
          color: AppColors.surface,
          border: Border.all(color: AppColors.border),
          borderRadius: BorderRadius.circular(AppTheme.radius),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(
              width: 14,
              height: 14,
              child: CircularProgressIndicator(
                strokeWidth: 2,
                color: AppColors.accent,
              ),
            ),
            const SizedBox(width: 10),
            // Flexible: a etapa mais longa precisa quebrar linha em telas
            // estreitas em vez de estourar o Row.
            Flexible(
              child: AnimatedSwitcher(
                duration: const Duration(milliseconds: 250),
                child: Text(
                  _texto,
                  key: ValueKey(_texto),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ── Campo de digitação ───────────────────────────────────────────────────────

class _CampoDeMensagem extends StatelessWidget {
  final TextEditingController controller;
  final bool enviando;
  final void Function(String) onEnviar;

  const _CampoDeMensagem({
    required this.controller,
    required this.enviando,
    required this.onEnviar,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.fromLTRB(12, 8, 8, 8),
      decoration: const BoxDecoration(
        color: AppColors.background,
        border: Border(top: BorderSide(color: AppColors.border)),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: TextField(
              key: const Key('chat-campo'),
              controller: controller,
              minLines: 1,
              maxLines: 4,
              textInputAction: TextInputAction.send,
              onSubmitted: onEnviar,
              decoration: const InputDecoration(hintText: 'Pergunte ao Darcy…'),
            ),
          ),
          const SizedBox(width: 6),
          IconButton(
            key: const Key('chat-enviar'),
            tooltip: 'Enviar',
            icon: Icon(
              Icons.send_rounded,
              color: enviando ? AppColors.mutedForeground : AppColors.accent,
            ),
            onPressed: enviando ? null : () => onEnviar(controller.text),
          ),
        ],
      ),
    );
  }
}

// ── Cota e sugestão de grade ─────────────────────────────────────────────────

/// Rodinha da cota no AppBar: azul, âmbar perto do fim, vermelha esgotada.
class _RodinhaCota extends StatelessWidget {
  final CotaDarcy cota;

  const _RodinhaCota({required this.cota});

  @override
  Widget build(BuildContext context) {
    final cor = cota.esgotada
        ? const Color(0xFFF87171)
        : cota.perto
        ? const Color(0xFFFBBF24)
        : AppColors.accent;
    return Tooltip(
      message: cota.rotulo,
      child: Semantics(
        label: cota.rotulo,
        child: Padding(
          padding: const EdgeInsets.only(right: 12),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              SizedBox(
                width: 20,
                height: 20,
                child: CircularProgressIndicator(
                  value: cota.fracao,
                  strokeWidth: 3,
                  color: cor,
                  backgroundColor: AppColors.secondary,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                '${cota.usadas}/${cota.limite}',
                style: Theme.of(context).textTheme.labelMedium?.copyWith(
                  color: AppColors.mutedForeground,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Substitui o campo de texto quando a cota do dia acabou.
class _CardLimite extends StatelessWidget {
  final CotaDarcy cota;
  final VoidCallback onPedir;

  const _CardLimite({required this.cota, required this.onPedir});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Container(
      margin: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFF991B1B).withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFF991B1B)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'Você usou suas ${cota.limite} perguntas de hoje',
            style: tema.titleSmall,
          ),
          const SizedBox(height: 4),
          Text('O limite renova à meia-noite.', style: tema.bodySmall),
          const SizedBox(height: 10),
          OutlinedButton.icon(
            onPressed: onPedir,
            icon: const Icon(Icons.add_comment_outlined),
            label: const Text('Pedir mais perguntas'),
          ),
        ],
      ),
    );
  }
}

/// Cartão do `[MONTAR_GRADE|...]`: matérias sugeridas + "Montar esta grade".
class _CardMontarGrade extends StatelessWidget {
  final BlocoMontarGrade sugestao;
  final VoidCallback onMontar;

  const _CardMontarGrade({required this.sugestao, required this.onMontar});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    const nomesTurno = {'M': 'manhã', 'T': 'tarde', 'N': 'noite'};
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: AppColors.primary.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(AppTheme.radius),
        border: Border.all(color: AppColors.primary),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            'GRADE SUGERIDA',
            style: tema.labelSmall?.copyWith(
              color: AppColors.accent,
              letterSpacing: 1,
            ),
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 6,
            runSpacing: 6,
            children: [
              for (final c in sugestao.codigos)
                Chip(
                  label: Text(c, style: AppTheme.codigoMateriaStyle()),
                  visualDensity: VisualDensity.compact,
                ),
            ],
          ),
          if (sugestao.turnos.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Só ${[for (final t in sugestao.turnos) nomesTurno[t]].join(', ')}',
              style: tema.bodySmall,
            ),
          ],
          const SizedBox(height: 10),
          FilledButton.icon(
            onPressed: onMontar,
            icon: const Icon(Icons.auto_awesome),
            label: const Text('Montar esta grade'),
          ),
        ],
      ),
    );
  }
}

/// Pedido de mais perguntas: vira um chamado de suporte, como no site.
class _PedidoMaisPerguntasSheet extends ConsumerStatefulWidget {
  final CotaDarcy? cota;

  const _PedidoMaisPerguntasSheet({required this.cota});

  @override
  ConsumerState<_PedidoMaisPerguntasSheet> createState() =>
      _PedidoMaisPerguntasSheetState();
}

class _PedidoMaisPerguntasSheetState
    extends ConsumerState<_PedidoMaisPerguntasSheet> {
  static const _minMotivo = 10;
  final _motivo = TextEditingController();
  OpcaoPedidoDarcy _opcao = OpcaoPedidoDarcy.hoje;
  bool _enviando = false;
  String? _erro;

  @override
  void dispose() {
    _motivo.dispose();
    super.dispose();
  }

  Future<void> _enviar() async {
    setState(() {
      _enviando = true;
      _erro = null;
    });
    final pedido = montarPedidoMaisPerguntas(_motivo.text, _opcao, widget.cota);
    try {
      await ref
          .read(suporteRepositoryProvider)
          .criarTicket(
            title: pedido.titulo,
            description: pedido.descricao,
            categoria: TicketCategoria.duvida,
            metadataExtra: pedido.metadata,
          );
      if (mounted) Navigator.of(context).pop(true);
    } catch (_) {
      if (mounted) {
        setState(() {
          _enviando = false;
          _erro = 'Não foi possível enviar o pedido. Tente de novo.';
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final valido = _motivo.text.trim().length >= _minMotivo;
    return Padding(
      padding: EdgeInsets.fromLTRB(
        16,
        0,
        16,
        16 + MediaQuery.viewInsetsOf(context).bottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Pedir mais perguntas', style: tema.titleMedium),
          const SizedBox(height: 4),
          Text(
            'O pedido vai para a equipe como um chamado de suporte. A '
            'resposta aparece em Perfil › Suporte e feedback.',
            style: tema.bodySmall,
          ),
          const SizedBox(height: 12),
          Wrap(
            spacing: 8,
            children: [
              for (final o in OpcaoPedidoDarcy.values)
                ChoiceChip(
                  label: Text(o.rotulo),
                  selected: _opcao == o,
                  onSelected: (_) => setState(() => _opcao = o),
                ),
            ],
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _motivo,
            minLines: 3,
            maxLines: 5,
            onChanged: (_) => setState(() {}),
            decoration: const InputDecoration(
              hintText: 'Para que você precisa de mais perguntas?',
            ),
          ),
          if (_erro != null) ...[
            const SizedBox(height: 8),
            Text(_erro!, style: tema.bodySmall?.copyWith(color: Colors.red)),
          ],
          const SizedBox(height: 12),
          FilledButton(
            onPressed: valido && !_enviando ? _enviar : null,
            child: Text(_enviando ? 'Enviando…' : 'Enviar pedido'),
          ),
        ],
      ),
    );
  }
}
