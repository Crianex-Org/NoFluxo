import 'dart:async';
import 'package:flutter/cupertino.dart';
import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import 'package:uuid/uuid.dart';
import '../data/account_deletion.dart';
import '../data/controller.dart';
import '../data/links.dart';
import 'common.dart';

class AppleAccountDeletionScreen extends StatefulWidget {
  const AppleAccountDeletionScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<AppleAccountDeletionScreen> createState() =>
      _AppleAccountDeletionState();
}

class _AppleAccountDeletionState extends State<AppleAccountDeletionScreen> {
  final confirmation = TextEditingController();
  bool accepted = false, ready = false, busy = false, deleting = false;
  String? error;
  late final owner = widget.c.owner;
  late final api = AccountDeletionApi(
    widget.c.api.baseUrl,
    widget.c.auth,
    widget.c.api.client,
  );
  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  @override
  void dispose() {
    confirmation.dispose();
    super.dispose();
  }

  Future<void> load() async {
    setState(() {
      error = null;
      ready = false;
    });
    try {
      if (owner == null) throw const AccountDeletionFailure('CONTA_DIFERENTE');
      final result = await api.summary(owner!);
      if (result['bloqueio'] != null) {
        throw AccountDeletionFailure(result['bloqueio'].toString());
      }
      if (mounted) setState(() => ready = true);
    } catch (e) {
      if (mounted) setState(() => error = deletionErrorMessage(e));
    }
  }

  Future<void> submit() async {
    if (busy ||
        !ready ||
        !accepted ||
        confirmation.text.trim().toUpperCase() != 'EXCLUIR' ||
        owner == null) {
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final code = await widget.c.auth.reauthenticateApple(owner!);
      if (code == null || !mounted) return;
      if (widget.c.owner != owner) {
        throw const AccountDeletionFailure('CONTA_DIFERENTE');
      }
      final protocol = const Uuid().v4();
      await widget.c.auth.rememberDeletion(protocol);
      if (!mounted) return;
      setState(() => deleting = true);
      var acceptedByServer = false;
      try {
        final result = await api.delete(owner!, protocol);
        if (result['status'] == 'concluida' ||
            result['status'] == 'em_andamento') {
          acceptedByServer = true;
        }
      } on AccountDeletionFailure catch (e) {
        if ({
          'NADA_APAGADO',
          'CONTA_DIFERENTE',
          'CONTA_ADMIN',
          'CONTA_COM_AUTORIA_EDITORIAL',
          'REAUTENTICACAO_NECESSARIA',
          'EXCLUSAO_INDISPONIVEL',
          'APPLE_REVOGACAO_INDISPONIVEL',
          'CONFIRMACAO_INVALIDA',
          'PEDIDO_ID_INVALIDO',
          'CONTA_BLOQUEADA',
        }.contains(e.code)) {
          await widget.c.auth.clearDeletionProtocol();
          rethrow;
        }
        // Unknown outcomes must be checked by protocol, never retried as a new deletion.
      } catch (_) {
        /* The saved protocol lets the status page resolve an uncertain response. */
      }
      try {
        await widget.c.auth.closeForDeletion();
      } catch (_) {
        /* Status uses a public protocol, even after ban. */
      }
      if (acceptedByServer) await widget.c.store.removeAccount(owner!);
      if (mounted) context.go('/deletion-status');
    } catch (e) {
      if (mounted) setState(() => error = deletionErrorMessage(e));
    } finally {
      if (mounted) {
        setState(() {
          busy = false;
          deleting = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) => PopScope(
    canPop: !deleting,
    child: Scaffold(
      appBar: ios(context)
          ? const CupertinoNavigationBar(middle: Text('Excluir conta'))
          : AppBar(title: const Text('Excluir conta')),
      body: SafeArea(
        top: false,
        child: ListView(
          padding: const EdgeInsets.all(24),
          children: [
            Text(
              'Excluir sua conta Project Agave',
              style: Theme.of(context).textTheme.headlineSmall,
            ),
            const SizedBox(height: 16),
            SelectableText(widget.c.auth.email ?? ''),
            const SizedBox(height: 16),
            const Text(
              'A conta é compartilhada com o serviço de planejamento acadêmico da Crianex. A exclusão remove seu perfil, planejamento acadêmico, atividades de estudo, comentários e anexos. É permanente e não pode ser desfeita.',
            ),
            const SizedBox(height: 12),
            const Text(
              'Respostas de outras pessoas aos seus comentários permanecem sem o original. Dados de aparelhos ainda conectados são apagados em até cerca de 1 h 10 min. Os prazos de backups e registros legais estão na política de privacidade.',
            ),
            TextButton(
              onPressed: () => openExternal(StudyLinks.deletion),
              child: const Text('Ver detalhes e prazos'),
            ),
            if (!ready && error == null)
              const Center(child: CircularProgressIndicator.adaptive()),
            if (error != null) Notice(error!, error: true),
            if (!ready && error != null)
              TextButton(
                onPressed: load,
                child: const Text('Tentar novamente'),
              ),
            const SizedBox(height: 12),
            CheckboxListTile.adaptive(
              key: const Key('delete-understood'),
              contentPadding: EdgeInsets.zero,
              value: accepted,
              onChanged: busy
                  ? null
                  : (value) => setState(() => accepted = value ?? false),
              title: const Text(
                'Entendi que vou perder esta conta e os dados dela, no site e no app.',
              ),
            ),
            TextField(
              key: const Key('delete-confirmation'),
              controller: confirmation,
              enabled: !busy,
              autocorrect: false,
              decoration: const InputDecoration(
                labelText: 'Digite EXCLUIR para confirmar',
              ),
              onChanged: (_) => setState(() {}),
            ),
            const SizedBox(height: 24),
            FilledButton(
              key: const Key('delete-account-submit'),
              style: FilledButton.styleFrom(
                backgroundColor: Theme.of(context).colorScheme.error,
                foregroundColor: Theme.of(context).colorScheme.onError,
              ),
              onPressed:
                  ready &&
                      !busy &&
                      accepted &&
                      confirmation.text.trim().toUpperCase() == 'EXCLUIR'
                  ? submit
                  : null,
              child: Text(
                busy ? 'Confirmando solicitação…' : 'Excluir definitivamente',
              ),
            ),
            const SizedBox(height: 12),
            const Text(
              'Antes de excluir, a Apple vai confirmar sua identidade. Cancelar essa confirmação preserva sua conta.',
            ),
          ],
        ),
      ),
    ),
  );
}

class DeletionStatusScreen extends StatefulWidget {
  const DeletionStatusScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<DeletionStatusScreen> createState() => _DeletionStatusState();
}

class _DeletionStatusState extends State<DeletionStatusScreen> {
  Timer? timer;
  String? status, error;
  bool busy = false;
  late final protocol = widget.c.auth.deletionProtocol;
  late final deletionOwner = widget.c.auth.deletionAccount;
  late final api = AccountDeletionApi(
    widget.c.api.baseUrl,
    widget.c.auth,
    widget.c.api.client,
  );
  @override
  void initState() {
    super.initState();
    unawaited(check());
  }

  @override
  void dispose() {
    timer?.cancel();
    super.dispose();
  }

  Future<void> check() async {
    if (busy || protocol == null) return;
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final result = await api.status(protocol!);
      if (result['status'] == 'concluida' && deletionOwner != null) {
        await widget.c.store.removeAccount(deletionOwner!);
      }
      if (mounted) setState(() => status = result['status']?.toString());
      if (status == 'em_andamento') {
        timer = Timer(const Duration(seconds: 5), check);
      }
    } catch (e) {
      if (mounted) setState(() => error = deletionErrorMessage(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => Scaffold(
    appBar: ios(context)
        ? const CupertinoNavigationBar(middle: Text('Solicitação de exclusão'))
        : AppBar(title: const Text('Solicitação de exclusão')),
    body: SafeArea(
      top: false,
      child: ListView(
        padding: const EdgeInsets.all(24),
        children: [
          Text(
            status == 'concluida'
                ? 'Sua conta foi excluída'
                : status == 'falhou_sem_efeito'
                ? 'A solicitação não teve efeito'
                : 'Acompanhar sua solicitação',
            style: Theme.of(context).textTheme.headlineSmall,
          ),
          const SizedBox(height: 16),
          Text(
            status == 'concluida'
                ? 'O acesso foi removido. A varredura de dados enviados por aparelhos ainda conectados e os prazos de retenção seguem a política de privacidade.'
                : status == 'falhou_sem_efeito'
                ? 'Os dados da conta no servidor foram preservados. Você pode entrar novamente.'
                : 'Aguarde a confirmação antes de iniciar outro pedido. Você pode fechar e reabrir o app: o protocolo fica guardado neste aparelho.',
          ),
          if (status == 'concluida')
            const Padding(
              padding: EdgeInsets.only(top: 16),
              child: Text(
                'Se a autorização deste app ainda aparecer em Ajustes > sua Conta Apple > Início de Sessão com Apple, selecione Parar de usar para removê-la.',
              ),
            ),
          const SizedBox(height: 16),
          if (protocol != null) SelectableText('Protocolo: $protocol'),
          if (error != null) Notice(error!, error: true),
          if (busy) const Center(child: CircularProgressIndicator.adaptive()),
          TextButton(
            onPressed: busy ? null : check,
            child: const Text('Verificar situação'),
          ),
          TextButton(
            onPressed: () async {
              if (status == 'concluida' || status == 'falhou_sem_efeito') {
                await widget.c.auth.clearDeletionProtocol();
              }
              if (context.mounted) context.go('/login');
            },
            child: const Text('Voltar para entrar'),
          ),
        ],
      ),
    ),
  );
}
