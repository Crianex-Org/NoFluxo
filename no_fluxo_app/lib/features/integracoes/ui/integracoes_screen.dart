import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../core/widgets/planner_presentation.dart';
import '../../home/data/home_controller.dart';
import '../../home/ui/academic_records_screen.dart';
import '../data/academic_record.dart';
import '../data/academic_sync.dart';
import '../data/portal_credentials.dart';
import '../data/portal_login.dart';
import '../data/portal_onboarding.dart';

class IntegracoesScreen extends ConsumerWidget {
  const IntegracoesScreen({super.key, this.firstRun = false});

  final bool firstRun;

  Future<void> _continue(
    BuildContext context,
    WidgetRef ref,
    HomeScope scope,
  ) async {
    await ref.read(portalOnboardingProvider.notifier).finish(scope);
    if (context.mounted && ref.read(homeScopeProvider) == scope) {
      context.go('/inicio');
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final scope = ref.watch(homeScopeProvider);
    final sync = scope == null ? null : ref.watch(academicSyncProvider(scope));
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(firstRun ? 'Primeiro acesso' : 'Integrações'),
        automaticallyImplyLeading: !firstRun,
        actions: [
          if (!firstRun)
            IconButton(
              tooltip: 'Sincronizar portais',
              onPressed: sync == null || sync.busy || !sync.anyConnected
                  ? null
                  : () => sync.refresh(force: true),
              icon: const Icon(Icons.sync),
            ),
        ],
      ),
      bottomNavigationBar: firstRun && scope != null
          ? SafeArea(
              top: false,
              minimum: const EdgeInsets.fromLTRB(16, 8, 16, 16),
              child: FilledButton(
                onPressed: () => _continue(context, ref, scope),
                child: Text(
                  sync?.anyConnected == true
                      ? 'Continuar'
                      : 'Configurar depois',
                ),
              ),
            )
          : null,
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
          children: [
            if (firstRun)
              const PlannerIntro(
                title: 'Conecte seus portais da UnB',
                description:
                    'Traga avisos, notas e atividades para o NoFluxo. Conecte os portais que você usa ou configure depois em Perfil → Integrações.',
              )
            else ...[
              Text('Contas da UnB', style: theme.textTheme.headlineSmall),
              const SizedBox(height: 8),
              Text(
                'Salve seus dados neste aparelho e teste o acesso a cada portal.',
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.onSurfaceVariant,
                ),
              ),
            ],
            const SizedBox(height: 16),
            if (!firstRun && sync?.busy == true)
              Semantics(
                liveRegion: true,
                label: 'Sincronizando dados acadêmicos',
                child: const LinearProgressIndicator(),
              ),
            if (scope == null)
              const Text('Aguarde o carregamento do seu perfil.')
            else
              for (final portal in AcademicPortal.values)
                _PortalCard(
                  key: ValueKey((scope.key, portal)),
                  scope: scope,
                  portal: portal,
                  firstRun: firstRun,
                ),
            if (!firstRun && sync?.anyConnected == true)
              Wrap(
                spacing: 8,
                children: [
                  for (final kind in const [
                    AcademicKind.grade,
                    AcademicKind.announcement,
                    AcademicKind.deadline,
                    AcademicKind.enrolledClass,
                    AcademicKind.course,
                  ])
                    ActionChip(
                      label: Text(academicTitle(kind)),
                      onPressed: () => context.push(academicPath(kind)),
                    ),
                ],
              ),
            const SizedBox(height: 8),
            ListTile(
              contentPadding: const EdgeInsets.symmetric(horizontal: 4),
              leading: const Icon(Icons.lock_outline),
              title: const Text('Dados guardados neste aparelho'),
              subtitle: Text(
                firstRun
                    ? 'Ao sincronizar, sua senha vai direto para o portal oficial.'
                    : 'A senha é enviada diretamente ao portal oficial durante o teste.',
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _PortalCard extends ConsumerStatefulWidget {
  const _PortalCard({
    super.key,
    required this.scope,
    required this.portal,
    required this.firstRun,
  });

  final HomeScope scope;
  final AcademicPortal portal;
  final bool firstRun;

  @override
  ConsumerState<_PortalCard> createState() => _PortalCardState();
}

class _PortalCardState extends ConsumerState<_PortalCard> {
  bool _loading = true;
  bool _saved = false;
  bool _busy = false;
  PortalLogin? _attempt;
  PortalLoginResult? _outcome;

  PortalVault get _vault => ref.read(portalVaultProvider);

  bool get _isCurrent =>
      mounted && ref.read(homeScopeProvider)?.key == widget.scope.key;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _attempt?.cancel();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final saved = await _vault.has(widget.scope.key, widget.portal);
      if (_isCurrent) setState(() => _saved = saved);
    } catch (_) {
      if (_isCurrent) setState(() => _outcome = PortalLoginResult.localError);
    } finally {
      if (_isCurrent) setState(() => _loading = false);
    }
  }

  Future<void> _edit() async {
    final credentials = await showModalBottomSheet<PortalCredentials>(
      context: context,
      useSafeArea: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) =>
          _CredentialEditor(portal: widget.portal, firstRun: widget.firstRun),
    );
    if (credentials == null ||
        !mounted ||
        ref.read(homeScopeProvider) != widget.scope) {
      return;
    }
    final syncProvider = academicSyncProvider(widget.scope);
    final sync = ref.read(syncProvider);
    // Keep the first import running if the student continues before it ends.
    final subscription = widget.firstRun
        ? ProviderScope.containerOf(
            context,
            listen: false,
          ).listen(syncProvider, (_, _) {})
        : null;
    try {
      await _withLocalStorage(() async {
        await sync.updateCredentials(widget.portal, credentials);
        if (_isCurrent) setState(() => _saved = sync.connected(widget.portal));
        if (subscription != null && sync.connected(widget.portal)) {
          await sync.refreshPortal(widget.portal, force: true);
          if (_isCurrent) setState(() => _outcome = sync.status(widget.portal));
        }
      });
    } finally {
      subscription?.close();
    }
  }

  Future<void> _remove() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog.adaptive(
        title: const Text('Remover dados de acesso?'),
        content: Text(
          'A conta de ${widget.portal.label} será removida deste aparelho.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancelar'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Remover'),
          ),
        ],
      ),
    );
    if (confirmed != true || !_isCurrent) return;
    final sync = ref.read(academicSyncProvider(widget.scope));
    await _withLocalStorage(() async {
      await sync.updateCredentials(widget.portal, null);
      if (_isCurrent) setState(() => _saved = sync.connected(widget.portal));
    });
  }

  Future<void> _withLocalStorage(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _outcome = null;
    });
    try {
      await action();
    } catch (_) {
      if (_isCurrent) setState(() => _outcome = PortalLoginResult.localError);
    } finally {
      if (_isCurrent) setState(() => _busy = false);
    }
  }

  Future<void> _test() async {
    final vault = _vault;
    final attempt = ref.read(portalLoginProvider)();
    _attempt = attempt;
    setState(() {
      _busy = true;
      _outcome = null;
    });
    int? lease;
    try {
      final credentials = await vault.read(widget.scope.key, widget.portal);
      if (!_isCurrent) return;
      if (credentials == null) {
        setState(() => _saved = false);
        return;
      }
      lease = await vault.beginTest();
      if (!_isCurrent) return;
      final outcome = await attempt.run(
        widget.portal,
        credentials,
        session: ref.read(portalSessionProvider(widget.portal)),
      );
      if (_isCurrent) setState(() => _outcome = outcome);
    } catch (_) {
      if (_isCurrent) setState(() => _outcome = PortalLoginResult.localError);
    } finally {
      attempt.cancel();
      _attempt = null;
      try {
        await vault.endTest(lease);
      } catch (_) {
        // The OS may already have ended the lease.
      }
      if (_isCurrent) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final portal = widget.portal;
    final outcome = _outcome;
    final disabled = _loading || _busy;
    final syncing =
        widget.firstRun &&
        ref.watch(
          academicSyncProvider(
            widget.scope,
          ).select((sync) => sync.isSyncing(portal)),
        );
    final running = _attempt != null || syncing;
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: Padding(
        padding: EdgeInsets.all(widget.firstRun ? 12 : 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: widget.firstRun ? 8 : 12,
          children: [
            ListTile(
              contentPadding: EdgeInsets.zero,
              visualDensity: widget.firstRun ? VisualDensity.compact : null,
              leading: Icon(
                portal == AcademicPortal.sigaa
                    ? Icons.school_outlined
                    : Icons.menu_book_outlined,
                color: theme.colorScheme.primary,
              ),
              title: Text(portal.label, style: theme.textTheme.titleMedium),
              subtitle: Text(
                _loading
                    ? 'Carregando…'
                    : _saved
                    ? 'Dados salvos'
                    : widget.firstRun
                    ? switch (portal) {
                        AcademicPortal.sigaa => 'Turmas, notas e faltas',
                        AcademicPortal.aprender3 =>
                          'Atividades, prazos e avisos',
                      }
                    : 'Sem dados salvos',
              ),
            ),
            if (running) ...[
              const LinearProgressIndicator(),
              Semantics(
                liveRegion: true,
                child: Text(syncing ? 'Buscando dados…' : 'Testando acesso…'),
              ),
            ],
            if (outcome != null)
              Semantics(
                liveRegion: true,
                child: Text(
                  _resultLabel(outcome),
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: outcome == PortalLoginResult.authenticated
                        ? theme.colorScheme.primary
                        : theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                if (_saved)
                  FilledButton(
                    onPressed: disabled ? null : _test,
                    child: const Text('Testar acesso'),
                  ),
                if (_saved)
                  OutlinedButton(
                    onPressed: disabled ? null : _edit,
                    child: const Text('Editar'),
                  )
                else if (widget.firstRun)
                  OutlinedButton(
                    onPressed: disabled ? null : _edit,
                    child: const Text('Conectar'),
                  )
                else
                  FilledButton(
                    onPressed: disabled ? null : _edit,
                    child: const Text('Configurar'),
                  ),
                if (_saved)
                  TextButton(
                    onPressed: disabled ? null : _remove,
                    child: const Text('Remover'),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  String _resultLabel(PortalLoginResult outcome) => switch (outcome) {
    PortalLoginResult.authenticated => 'Login confirmado pelo portal.',
    PortalLoginResult.rejected => 'O portal recusou o usuário ou a senha.',
    PortalLoginResult.needsInteraction =>
      'O portal pede uma etapa manual. Confira sua conta no site oficial.',
    PortalLoginResult.unexpectedPage =>
      'Recebemos uma página diferente da esperada. O login ficou sem confirmação.',
    PortalLoginResult.unavailable =>
      'Não foi possível acessar o portal agora. Confira sua conexão e tente novamente.',
    PortalLoginResult.timedOut =>
      'O portal demorou para responder. Tente novamente.',
    PortalLoginResult.cancelled => 'Teste cancelado.',
    PortalLoginResult.localError =>
      'Não foi possível acessar os dados salvos neste aparelho.',
  };
}

class _CredentialEditor extends StatefulWidget {
  const _CredentialEditor({required this.portal, required this.firstRun});

  final AcademicPortal portal;
  final bool firstRun;

  @override
  State<_CredentialEditor> createState() => _CredentialEditorState();
}

class _CredentialEditorState extends State<_CredentialEditor> {
  final _form = GlobalKey<FormState>();
  final _username = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    _username.dispose();
    _password.dispose();
    super.dispose();
  }

  void _save() {
    if (!_form.currentState!.validate()) return;
    Navigator.pop(
      context,
      PortalCredentials(
        username: _username.text.trim(),
        password: _password.text,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final portal = widget.portal;
    final theme = Theme.of(context);
    return SafeArea(
      top: false,
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          20,
          0,
          20,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: Form(
          key: _form,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 14,
            children: [
              Text(
                'Acesso ao ${portal.label}',
                style: theme.textTheme.titleLarge,
              ),
              Text('Serviço oficial: ${portal.signInHost}'),
              TextFormField(
                controller: _username,
                decoration: InputDecoration(labelText: portal.usernameLabel),
                keyboardType: portal == AcademicPortal.aprender3
                    ? TextInputType.number
                    : TextInputType.text,
                textInputAction: TextInputAction.next,
                autocorrect: false,
                enableSuggestions: false,
                validator: (value) => value?.trim().isNotEmpty == true
                    ? null
                    : 'Informe seu usuário.',
              ),
              TextFormField(
                controller: _password,
                decoration: const InputDecoration(labelText: 'Senha do portal'),
                obscureText: true,
                enableSuggestions: false,
                autocorrect: false,
                textInputAction: TextInputAction.done,
                onFieldSubmitted: (_) => _save(),
                validator: (value) =>
                    value?.isNotEmpty == true ? null : 'Informe sua senha.',
              ),
              FilledButton(
                onPressed: _save,
                child: Text(
                  widget.firstRun
                      ? 'Salvar e sincronizar'
                      : 'Salvar neste aparelho',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
