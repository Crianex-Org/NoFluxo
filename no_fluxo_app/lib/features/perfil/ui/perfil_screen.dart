import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../core/config/app_config.dart';
import '../../../core/config/release.dart';
import '../../../core/models/user_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../../../core/dev/dev_panel.dart';
import '../../../core/widgets/planner_presentation.dart';
import '../../../core/theme/theme_mode_provider.dart';
import '../../integracoes/routes.dart';
import '../../suporte/ui/suporte_screen.dart';
import '../data/perfil_repository.dart';
import '../domain/progresso_calculator.dart';
import 'carga_horaria_dashboard.dart';
import 'novidades_dialog.dart';

/// Tela de Perfil (mobile-first).
///
/// Logado: header com avatar/curso, cards de progresso por natureza, IRA,
/// semestre, contagens de matérias, card de estado do histórico (importar /
/// reenviar / ok) e seção de conta (suporte, novidades, sair). Visitante:
/// convite para entrar.
class PerfilScreen extends ConsumerWidget {
  const PerfilScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authProvider);
    final estado = auth.valueOrNull;

    final Widget corpo;
    if (estado == null) {
      // Boot do app: sessão ainda resolvendo.
      corpo = const Center(child: CircularProgressIndicator());
    } else if (estado.isLoggedIn && estado.user != null) {
      corpo = PerfilLogadoView(user: estado.user!);
    } else if (estado.isLoggedIn) {
      // Sessão válida mas perfil inacessível (boot offline) — NÃO é
      // visitante: mostra o estado real, com saída que remove o token push.
      corpo = const PerfilOfflineView();
    } else {
      corpo = const PerfilVisitanteView();
    }

    return Scaffold(
      appBar: AppBar(title: const Text('Perfil')),
      body: corpo,
    );
  }
}

// ─── Logado sem perfil (boot offline) ────────────────────────────────────────

/// Sessão Supabase válida, mas o perfil ainda não pôde ser carregado (sem
/// rede no boot). O retry automático do AuthNotifier resolve sozinho quando a
/// conexão volta; aqui só damos visibilidade e uma saída limpa.
class PerfilOfflineView extends ConsumerWidget {
  const PerfilOfflineView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              Icons.cloud_off_outlined,
              size: 40,
              color: context.plannerColors.onSurfaceVariant,
            ),
            const SizedBox(height: 12),
            Text(
              'Você está conectado, mas seu perfil ainda não pôde ser '
              'carregado. Verifique sua conexão — tentaremos de novo '
              'sozinhos.',
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 16),
            TextButton(
              // O unregister do push acontece dentro do logout (core).
              onPressed: () => ref.read(authProvider.notifier).logout(),
              child: const Text('Sair da conta'),
            ),
          ],
        ),
      ),
    );
  }
}

// ─── Logado ──────────────────────────────────────────────────────────────────

/// Conteúdo da tela para usuário logado. Recebe o [UserModel] pronto e busca o
/// progresso via [progressoPerfilProvider] (override nos testes).
///
/// Stateful pelo dialog de novidades: disparado uma única vez após o
/// primeiro frame (uma vez por usuário+release — ver novidades_dialog.dart).
class PerfilLogadoView extends ConsumerStatefulWidget {
  final UserModel user;

  const PerfilLogadoView({super.key, required this.user});

  @override
  ConsumerState<PerfilLogadoView> createState() => _PerfilLogadoViewState();
}

class _PerfilLogadoViewState extends ConsumerState<PerfilLogadoView> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted) mostrarNovidadesSeNecessario(context, ref);
    });
  }

  @override
  Widget build(BuildContext context) {
    final user = widget.user;
    final progresso = ref.watch(progressoPerfilProvider);
    final dados = user.dadosFluxograma;

    return ListView(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
      children: [
        _HeaderPerfil(user: user, dados: dados),
        const SizedBox(height: 20),
        progresso.when(
          loading: () => const Padding(
            padding: EdgeInsets.symmetric(vertical: 32),
            child: Center(child: CircularProgressIndicator()),
          ),
          error: (_, _) => const _CardMensagem(
            icone: Icons.cloud_off_outlined,
            texto:
                'Não foi possível carregar seu progresso. '
                'Verifique sua conexão e tente novamente.',
          ),
          data: (p) => p == null
              ? const SizedBox.shrink()
              : _SecaoProgresso(progresso: p, dados: dados),
        ),
        const SizedBox(height: 20),
        CardHistorico(dados: dados),
        const SizedBox(height: 20),
        const _SecaoPreferencias(),
        const _SecaoConta(),
        if (kDebugMode)
          ListTile(
            leading: const Icon(Icons.bug_report_outlined),
            title: const Text('Logs do app'),
            onTap: () => mostrarDevLogs(context),
          ),
        const SizedBox(height: 24),
        const _Rodape(),
      ],
    );
  }
}

/// Avatar com iniciais + nome, e-mail e curso/matriz.
class _HeaderPerfil extends StatelessWidget {
  final UserModel user;
  final DadosFluxogramaUser? dados;

  const _HeaderPerfil({required this.user, this.dados});

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final curso = dados?.nomeCurso ?? '';
    final matriz = dados?.matrizCurricular ?? '';

    final colors = context.plannerColors;
    return Card(
      color: colors.primaryContainer,
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: Column(
          spacing: 14,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.center,
              spacing: 14,
              children: [
                CircleAvatar(
                  radius: 27,
                  backgroundColor: colors.primary,
                  child: Text(
                    iniciaisDoNome(user.nomeCompleto),
                    style: tema.titleLarge?.copyWith(color: colors.onPrimary),
                  ),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 4,
                    children: [
                      Text(
                        user.nomeCompleto,
                        style: tema.headlineSmall?.copyWith(
                          color: colors.onPrimaryContainer,
                        ),
                      ),
                      Text(
                        user.email,
                        style: tema.bodySmall?.copyWith(
                          color: colors.onPrimaryContainer,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (curso.isNotEmpty)
              Text(
                matriz.isNotEmpty ? '$curso • $matriz' : curso,
                style: tema.labelMedium?.copyWith(
                  color: colors.onPrimaryContainer,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Cards de progresso: barras por natureza + IRA/semestre + matérias.
class _SecaoProgresso extends StatelessWidget {
  final ProgressoPerfil progresso;
  final DadosFluxogramaUser? dados;

  const _SecaoProgresso({required this.progresso, this.dados});

  @override
  Widget build(BuildContext context) {
    final iraTexto = _formatarIra(dados);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Progresso do curso',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 16),
                _BarraNatureza(
                  label: 'Total',
                  natureza: progresso.total,
                  cor: context.plannerColors.primary,
                ),
                const SizedBox(height: 14),
                _BarraNatureza(
                  label: 'Obrigatória',
                  natureza: progresso.obrigatoria,
                  cor: AppColors.destaqueEquivalencia,
                ),
                const SizedBox(height: 14),
                _BarraNatureza(
                  label: 'Optativa',
                  natureza: progresso.optativa,
                  cor: AppColors.destaqueOptativa,
                ),
                if (progresso.temComplementar) ...[
                  const SizedBox(height: 14),
                  _BarraNatureza(
                    label: 'Complementar',
                    natureza: progresso.complementar,
                    cor: AppColors.destaqueModuloLivre,
                  ),
                ],
              ],
            ),
          ),
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: _CardIndicador(
                titulo: 'IRA',
                valor: iraTexto,
                icone: Icons.speed_outlined,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: _CardIndicador(
                titulo: 'Semestre atual',
                valor: (dados?.semestreAtual ?? 0) > 0
                    ? '${dados!.semestreAtual}º'
                    : '—',
                icone: Icons.calendar_today_outlined,
              ),
            ),
          ],
        ),
        // Sem CH total exigida o dashboard não renderiza — evita gap duplo.
        if (progresso.total.temExigencia) ...[
          const SizedBox(height: 12),
          CargaHorariaDashboardCard(progresso: progresso),
        ],
        const SizedBox(height: 12),
        _CardMaterias(contagem: progresso.contagem),
      ],
    );
  }

  static String _formatarIra(DadosFluxogramaUser? dados) {
    if (dados == null) return '—';
    final texto = dados.iraTexto;
    if (texto != null && texto.isNotEmpty) return texto;
    if (dados.ira <= 0) return '—';
    return dados.ira.toStringAsFixed(4).replaceAll('.', ',');
  }
}

/// Barra de progresso de uma natureza, com "1.230/2.400h" e horas faltantes.
class _BarraNatureza extends StatelessWidget {
  final String label;
  final ProgressoNatureza natureza;
  final Color cor;

  const _BarraNatureza({
    required this.label,
    required this.natureza,
    required this.cor,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final temExigencia = natureza.temExigencia;
    final horas = temExigencia
        ? '${formatarHorasPtBr(natureza.realizado)}/'
              '${formatarHorasPtBr(natureza.exigido!)}h'
        : '${formatarHorasPtBr(natureza.realizado)}h';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label, style: tema.labelLarge),
            Text(
              horas,
              style: tema.labelMedium?.copyWith(
                color: context.plannerColors.onSurfaceVariant,
              ),
            ),
          ],
        ),
        const SizedBox(height: 6),
        PlannerProgress(value: natureza.percentual / 100, color: cor),
        if (temExigencia) ...[
          const SizedBox(height: 4),
          Text(
            natureza.faltam > 0
                ? '${natureza.percentual.toStringAsFixed(0)}% • faltam '
                      '${formatarHorasPtBr(natureza.faltam)}h'
                : 'Concluído!',
            style: tema.bodySmall?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
            ),
          ),
        ],
      ],
    );
  }
}

/// Card pequeno de indicador (IRA, semestre atual).
class _CardIndicador extends StatelessWidget {
  final String titulo;
  final String valor;
  final IconData icone;

  const _CardIndicador({
    required this.titulo,
    required this.valor,
    required this.icone,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Icon(icone, size: 16, color: context.plannerColors.tertiary),
                const SizedBox(width: 6),
                Flexible(
                  child: Text(
                    titulo,
                    style: tema.labelMedium?.copyWith(
                      color: context.plannerColors.onSurfaceVariant,
                    ),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 8),
            Text(valor, style: tema.titleLarge),
          ],
        ),
      ),
    );
  }
}

/// Card com as contagens de matérias por status.
class _CardMaterias extends StatelessWidget {
  final ContagemMaterias contagem;

  const _CardMaterias({required this.contagem});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text('Matérias', style: Theme.of(context).textTheme.titleMedium),
            const SizedBox(height: 12),
            Row(
              children: [
                _ContadorMateria(
                  valor: contagem.concluidas,
                  label: 'Concluídas',
                  cor: AppColors.materiaCompleted,
                ),
                _ContadorMateria(
                  valor: contagem.emCurso,
                  label: 'Em curso',
                  cor: AppColors.materiaInProgress,
                ),
                _ContadorMateria(
                  valor: contagem.pendentes,
                  label: 'Pendentes',
                  cor: AppColors.materiaAvailable,
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ContadorMateria extends StatelessWidget {
  final int valor;
  final String label;
  final Color cor;

  const _ContadorMateria({
    required this.valor,
    required this.label,
    required this.cor,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    return Expanded(
      child: Column(
        children: [
          Container(
            width: 40,
            height: 40,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: cor.withValues(alpha: 0.22),
              shape: BoxShape.circle,
            ),
            child: Text('$valor', style: tema.titleMedium),
          ),
          const SizedBox(height: 6),
          Text(
            label,
            style: tema.bodySmall?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
            ),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }
}

/// Rota (do app) da importação de histórico.
const String _kRotaImportarHistorico = '/importar-historico';

/// Upload pelo site — alternativa sempre oferecida no [CardHistorico].
/// Domínio vem do [AppConfig] (o antigo `no-fluxo.com` não existe).
final Uri _kUrlUploadSite = Uri.parse('${AppConfig.siteUrl}/upload-historico');

/// Card de estado do histórico do aluno:
/// - sem dados → CTA de importação (desbloqueia fluxograma/progresso/grade);
/// - dados de schema antigo ([DadosFluxogramaUser.schemaVersion] <
///   [kFluxogramaSchemaVersion]) → aviso pedindo reenvio;
/// - dados atualizados → confirmação com reenvio discreto.
///
/// Em todos os estados há o link secundário para o upload pelo site.
class CardHistorico extends StatelessWidget {
  final DadosFluxogramaUser? dados;

  const CardHistorico({super.key, this.dados});

  /// Abre o upload do site no navegador. Erros são silenciosos (o card
  /// continua oferecendo o fluxo nativo).
  static Future<void> _abrirSite() async {
    try {
      await launchUrl(_kUrlUploadSite, mode: LaunchMode.externalApplication);
    } catch (e) {
      debugPrint('Não foi possível abrir o site de upload: $e');
    }
  }

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final d = dados;
    final desatualizado =
        d != null && (d.schemaVersion ?? 1) < kFluxogramaSchemaVersion;

    final IconData icone;
    final Color corIcone;
    final String texto;
    final Widget botao;
    if (d == null) {
      icone = Icons.upload_file_outlined;
      corIcone = context.plannerColors.tertiary;
      texto =
          'Importe seu histórico para desbloquear fluxograma, progresso '
          'e grade';
      botao = ElevatedButton.icon(
        onPressed: () => context.go(_kRotaImportarHistorico),
        icon: const Icon(Icons.upload_file_outlined, size: 18),
        label: const Text('Importar histórico'),
      );
    } else if (desatualizado) {
      icone = Icons.warning_amber_rounded;
      corIcone = Colors.amber;
      texto =
          'Seu histórico foi importado numa versão antiga — reenvie para '
          'ver equivalências e módulo livre';
      botao = OutlinedButton.icon(
        onPressed: () => context.go(_kRotaImportarHistorico),
        icon: const Icon(Icons.refresh, size: 18),
        label: const Text('Reenviar histórico'),
      );
    } else {
      icone = Icons.check_circle_outline;
      corIcone = AppColors.materiaCompleted;
      texto = 'Histórico importado';
      botao = TextButton(
        onPressed: () => context.go(_kRotaImportarHistorico),
        child: const Text('Reenviar histórico'),
      );
    }

    return Card(
      shape: desatualizado
          ? RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(12),
              side: BorderSide(color: Colors.amber.withValues(alpha: 0.45)),
            )
          : null,
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const SizedBox(width: 2),
                Icon(icone, size: 20, color: corIcone),
                const SizedBox(width: 12),
                Expanded(
                  child: Text(
                    texto,
                    style: tema.bodySmall?.copyWith(
                      color: context.plannerColors.onSurface,
                      height: 1.4,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
            botao,
            const SizedBox(height: 2),
            TextButton(
              onPressed: _abrirSite,
              style: TextButton.styleFrom(
                foregroundColor: context.plannerColors.onSurfaceVariant,
                textStyle: tema.bodySmall,
              ),
              child: Text('ou use o site ${AppConfig.siteHost}'),
            ),
          ],
        ),
      ),
    );
  }
}

/// Card genérico de mensagem informativa.
class _CardMensagem extends StatelessWidget {
  final IconData icone;
  final String texto;

  const _CardMensagem({required this.icone, required this.texto});

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Row(
          children: [
            const SizedBox(width: 2),
            Icon(icone, size: 20, color: context.plannerColors.tertiary),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                texto,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                  color: context.plannerColors.onSurfaceVariant,
                  height: 1.4,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Páginas legais do site — o app não tem versão nativa delas.
final Uri _kUrlTermos = Uri.parse('${AppConfig.siteUrl}/termos');
final Uri _kUrlPrivacidade = Uri.parse('${AppConfig.siteUrl}/privacidade');

/// Abre uma página do site no navegador. Erro vira aviso discreto (SnackBar).
Future<void> _abrirPaginaDoSite(BuildContext context, Uri url) async {
  try {
    await launchUrl(url, mode: LaunchMode.externalApplication);
  } catch (e) {
    debugPrint('Não foi possível abrir $url: $e');
    if (context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Não foi possível abrir a página.')),
      );
    }
  }
}

/// Seção "Preferências" do perfil. Hoje só o tema; novos itens entram no
/// mesmo Card separados por Divider.
class _SecaoPreferencias extends StatelessWidget {
  const _SecaoPreferencias();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.only(left: 4, bottom: 8),
          child: Text(
            'Preferências',
            style: Theme.of(context).textTheme.titleSmall,
          ),
        ),
        Card(
          child: Column(
            children: [
              const _SeletorTema(),
              if (portalIntegrationsEnabled) ...[
                const Divider(height: 1),
                ListTile(
                  leading: const Icon(Icons.link),
                  title: const Text('Integrações'),
                  subtitle: const Text('SIGAA e Aprender3'),
                  trailing: const Icon(Icons.chevron_right),
                  onTap: () => context.push(portalIntegrationsPath),
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 20),
      ],
    );
  }
}

/// Seletor de tema do app (claro/escuro/sistema), persistido no aparelho via
/// [themeModeProvider] — mesma semântica do seletor do site.
///
/// "Claro" e "Sistema" ficam DESABILITADOS até a migração das telas que ainda
/// usam a paleta dark hardcoded ([AppColors]) — com elas ativas, texto claro
/// cai sobre fundo claro (Perfil, Turmas, login...) e o app fica ilegível.
/// Reabilitar junto com a troca do padrão para ThemeMode.system (ver
/// comentário em theme_mode_provider.dart).
class _SeletorTema extends ConsumerWidget {
  const _SeletorTema();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final modo = ref.watch(themeModeProvider);
    final tema = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 14, 16, 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                Icons.brightness_6_outlined,
                color: tema.colorScheme.tertiary,
              ),
              const SizedBox(width: 16),
              Text('Tema', style: tema.textTheme.bodyLarge),
            ],
          ),
          const SizedBox(height: 12),
          SegmentedButton<ThemeMode>(
            segments: const [
              ButtonSegment(value: ThemeMode.light, label: Text('Claro')),
              ButtonSegment(value: ThemeMode.dark, label: Text('Escuro')),
              ButtonSegment(value: ThemeMode.system, label: Text('Sistema')),
            ],
            selected: {modo},
            showSelectedIcon: false,
            onSelectionChanged: (selecao) =>
                ref.read(themeModeProvider.notifier).definir(selecao.first),
          ),
        ],
      ),
    );
  }
}

/// Seção de conta: suporte, novidades, termos/privacidade e sair. Só aparece
/// para usuário logado (a view de visitante não a renderiza).
class _SecaoConta extends ConsumerWidget {
  const _SecaoConta();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Card(
          child: Column(
            children: [
              ListTile(
                leading: Icon(
                  Icons.support_agent_outlined,
                  color: context.plannerColors.tertiary,
                ),
                title: const Text('Suporte e feedback'),
                trailing: const Icon(Icons.chevron_right, size: 20),
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute(builder: (_) => const SuporteScreen()),
                ),
              ),
              const Divider(height: 1, indent: 16, endIndent: 16),
              ListTile(
                leading: Icon(
                  Icons.auto_awesome_outlined,
                  color: context.plannerColors.tertiary,
                ),
                title: const Text('Novidades'),
                trailing: const Icon(Icons.chevron_right, size: 20),
                // Reabre o dialog manualmente (fora da regra do "1x por
                // release").
                onTap: () => mostrarNovidades(context),
              ),
              const Divider(height: 1, indent: 16, endIndent: 16),
              ListTile(
                leading: Icon(
                  Icons.description_outlined,
                  color: context.plannerColors.tertiary,
                ),
                title: const Text('Termos de Uso'),
                trailing: const Icon(Icons.open_in_new, size: 18),
                onTap: () => _abrirPaginaDoSite(context, _kUrlTermos),
              ),
              const Divider(height: 1, indent: 16, endIndent: 16),
              ListTile(
                leading: Icon(
                  Icons.privacy_tip_outlined,
                  color: context.plannerColors.tertiary,
                ),
                title: const Text('Política de Privacidade'),
                trailing: const Icon(Icons.open_in_new, size: 18),
                onTap: () => _abrirPaginaDoSite(context, _kUrlPrivacidade),
              ),
              const Divider(height: 1, indent: 16, endIndent: 16),
              ListTile(
                leading: Icon(
                  Icons.person_remove_outlined,
                  color: context.plannerColors.error,
                ),
                title: const Text('Excluir conta'),
                subtitle: const Text('Solicitar a exclusão no site do NoFluxo'),
                trailing: const Icon(Icons.open_in_new, size: 18),
                onTap: () => _abrirPaginaDoSite(
                  context,
                  Uri.parse('${AppConfig.siteUrl}/excluir-conta'),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          // O unregister do push acontece dentro do logout (core).
          onPressed: () => ref.read(authProvider.notifier).logout(),
          icon: Icon(
            Icons.logout,
            size: 18,
            color: context.plannerColors.error,
          ),
          label: Text(
            'Sair da conta',
            style: TextStyle(color: context.plannerColors.error),
          ),
          style: OutlinedButton.styleFrom(
            side: BorderSide(
              color: context.plannerColors.error.withValues(alpha: 0.45),
            ),
          ),
          // Sucesso: o redirect do router leva para /login.
        ),
      ],
    );
  }
}

/// Rodapé discreto da tela.
class _Rodape extends StatelessWidget {
  const _Rodape();

  @override
  Widget build(BuildContext context) {
    return Text(
      'NoFluxoUNB • dados do SIGAA via importação de histórico',
      textAlign: TextAlign.center,
      style: Theme.of(context).textTheme.bodySmall?.copyWith(
        color: context.plannerColors.onSurfaceVariant,
      ),
    );
  }
}

// ─── Visitante ───────────────────────────────────────────────────────────────

/// Tela para visitante (modo anônimo): convite para entrar.
class PerfilVisitanteView extends ConsumerWidget {
  const PerfilVisitanteView({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        children: [
          const Spacer(),
          CircleAvatar(
            radius: 36,
            backgroundColor: context.plannerColors.surfaceContainerHighest,
            child: Icon(
              Icons.person_outline,
              size: 36,
              color: context.plannerColors.onSurfaceVariant,
            ),
          ),
          const SizedBox(height: 20),
          Text(
            'Você está no modo visitante',
            style: tema.titleLarge,
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 8),
          Text(
            'Entre na sua conta para ver seu progresso no curso, IRA, '
            'carga horária e suas matérias.',
            style: tema.bodyMedium?.copyWith(
              color: context.plannerColors.onSurfaceVariant,
              height: 1.5,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 24),
          ElevatedButton(
            // Sair do modo visitante: o redirect do router leva para /login.
            onPressed: () => ref.read(authProvider.notifier).logout(),
            child: const Text('Entrar ou criar conta'),
          ),
          if (portalIntegrationsEnabled)
            TextButton.icon(
              onPressed: () => context.push(portalIntegrationsPath),
              icon: const Icon(Icons.link),
              label: const Text('Integrações'),
            ),
          const Spacer(),
          const _Rodape(),
        ],
      ),
    );
  }
}
