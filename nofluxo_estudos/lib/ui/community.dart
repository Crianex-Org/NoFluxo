import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/cupertino.dart';
import 'package:flutter/semantics.dart';
import 'package:flutter/services.dart';
import 'package:uuid/uuid.dart';
import 'package:go_router/go_router.dart';
import '../data/api.dart';
import '../data/comment_filter.dart';
import '../data/controller.dart';
import '../data/links.dart';
import 'common.dart';
import 'exam_ui.dart';
import 'reader.dart';
import 'theme.dart';

// Texts shared with the site and the store notes: plan 2026-10-18, 8.5 / 3.6 / 6.4.
const commentTermsMessage =
    'Seu comentário tem palavras que não são permitidas nas Regras da comunidade. Reescreva sem ofensas.';
const commentContactMessage =
    'Para proteger você, comentários não podem ter email, telefone, CPF ou links fora de sites oficiais (gov.br, jus.br, leg.br, cebraspe.org.br).';
const _rateLimitMessage =
    'Você atingiu o limite de 50 comentários por dia. Tente amanhã.';
const _suspendedMessage =
    'Sua conta não pode comentar no momento. Fale com contato@crianex.com.';
const _replyMessage = 'Esse comentário não aceita mais respostas.';
const _ownTargetMessage =
    'Não é possível denunciar ou bloquear o próprio comentário.';
const _quotaMessage =
    'Você atingiu o limite de 20 bloqueios por dia. Tente amanhã.';
const _blockLimitMessage =
    'Você já bloqueou 500 autores. Desbloqueie alguém em Conta → Autores bloqueados.';
const _deletedMessage = 'Este comentário já foi apagado.';
const _goneMessage = 'Este comentário não está mais disponível.';
const _busyMessage = 'Tente de novo em instantes.';
const _disabledMessage = 'Os comentários estão indisponíveis no momento.';
const _reportedAbuse = 'Denúncia enviada. A moderação analisa em até 24 horas.';
const _reportedOther = 'Obrigado. A moderação vai revisar.';

/// Where an error from a comment route is shown (plan 6.4).
enum CommentSpot { field, snack, terms }

/// Pre-mapping of the comment errors, applied before [friendlyError] and before
/// `ApiFailure.transient` (which would call a 429 "Sem conexão").
({CommentSpot spot, String text})? commentFailure(Object error) {
  if (error is! ApiFailure) return null;
  return switch (error.code) {
    'INVALID_COMMENT_TERMS' => (
      spot: CommentSpot.field,
      text: commentTermsMessage,
    ),
    'INVALID_COMMENT_CONTACT' => (
      spot: CommentSpot.field,
      text: commentContactMessage,
    ),
    'COMMENT_RATE_LIMIT' => (spot: CommentSpot.field, text: _rateLimitMessage),
    'COMMENT_SUSPENDED' => (spot: CommentSpot.field, text: _suspendedMessage),
    'COMMENT_TERMS_REQUIRED' => (spot: CommentSpot.terms, text: ''),
    'INVALID_REPLY_PARENT' => (spot: CommentSpot.field, text: _replyMessage),
    'INVALID_OWN_COMMENT_TARGET' => (
      spot: CommentSpot.snack,
      text: _ownTargetMessage,
    ),
    'BLOCK_QUOTA_REACHED' => (spot: CommentSpot.snack, text: _quotaMessage),
    'BLOCK_LIMIT_REACHED' => (
      spot: CommentSpot.snack,
      text: _blockLimitMessage,
    ),
    'COMMENT_ALREADY_DELETED' => (
      spot: CommentSpot.snack,
      text: _deletedMessage,
    ),
    'NOT_FOUND' => (spot: CommentSpot.snack, text: _goneMessage),
    'COMMENT_BUSY' => (spot: CommentSpot.snack, text: _busyMessage),
    _ => null,
  };
}

bool isCommentsDisabled(Object error) =>
    error is ApiFailure && error.code == 'COMMENTS_DISABLED';

/// Shows [builder] only while the server says comments are on
/// (`GET community/status`); hidden while unknown, off or on error.
class CommentsGate extends StatefulWidget {
  const CommentsGate({super.key, required this.c, required this.builder});
  final StudyController c;
  final WidgetBuilder builder;
  @override
  State<CommentsGate> createState() => _CommentsGateState();
}

class _CommentsGateState extends State<CommentsGate> {
  bool on = false;
  @override
  void initState() {
    super.initState();
    widget.c.addListener(check);
    check();
  }

  @override
  void dispose() {
    widget.c.removeListener(check);
    super.dispose();
  }

  void check() {
    unawaited(
      widget.c.commentsEnabled().then((value) {
        if (mounted && value != on) setState(() => on = value);
      }),
    );
  }

  @override
  Widget build(BuildContext context) =>
      on ? widget.builder(context) : const SizedBox.shrink();
}

class _Choice {
  const _Choice(this.key, this.label, {this.destructive = false});
  final String key, label;
  final bool destructive;
}

/// Action sheet on iOS (HIG), modal bottom sheet on Android. Null = cancelled.
Future<String?> _choose(
  BuildContext context, {
  String? title,
  required List<_Choice> choices,
}) {
  if (ios(context)) {
    return showCupertinoModalPopup<String>(
      context: context,
      builder: (context) => CupertinoActionSheet(
        title: title == null ? null : Text(title),
        actions: [
          for (final choice in choices)
            CupertinoActionSheetAction(
              isDestructiveAction: choice.destructive,
              onPressed: () => Navigator.pop(context, choice.key),
              child: Text(choice.label),
            ),
        ],
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancelar'),
        ),
      ),
    );
  }
  return showModalBottomSheet<String>(
    context: context,
    showDragHandle: true,
    useSafeArea: true,
    isScrollControlled: true,
    builder: (context) => SingleChildScrollView(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (title != null)
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 0, 24, 8),
              child: Text(
                title,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
          for (final choice in choices)
            ListTile(
              title: Text(
                choice.label,
                style: choice.destructive
                    ? TextStyle(color: Theme.of(context).colorScheme.error)
                    : null,
              ),
              onTap: () => Navigator.pop(context, choice.key),
            ),
        ],
      ),
    ),
  );
}

/// Confirmation with a destructive primary action (plan 6.1).
Future<bool> confirmDestructive(
  BuildContext context, {
  required String title,
  required String message,
  required String action,
}) async {
  final answer = await showAdaptiveDialog<bool>(
    context: context,
    builder: (context) {
      final scheme = Theme.of(context).colorScheme;
      return AlertDialog.adaptive(
        title: Text(title),
        content: Text(message),
        actions: [
          if (ios(context)) ...[
            CupertinoDialogAction(
              isDefaultAction: true,
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancelar'),
            ),
            CupertinoDialogAction(
              isDestructiveAction: true,
              onPressed: () => Navigator.pop(context, true),
              child: Text(action),
            ),
          ] else ...[
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Cancelar'),
            ),
            FilledButton(
              style: FilledButton.styleFrom(
                backgroundColor: scheme.error,
                foregroundColor: scheme.onError,
              ),
              onPressed: () => Navigator.pop(context, true),
              child: Text(action),
            ),
          ],
        ],
      );
    },
  );
  return answer == true;
}

const _rulesBullets = [
  'Não há tolerância para conteúdo ofensivo, discriminatório, sexual, violento, ameaças, assédio, spam ou dados pessoais seus ou de outras pessoas.',
  'Comentários que violem as regras são removidos, e quem os escreve perde o acesso aos comentários.',
  'Você pode denunciar comentários e bloquear autores. A moderação analisa denúncias em até 24 horas.',
];
const _rulesIntro =
    'Para ver e escrever comentários, você concorda com as Regras da comunidade do Project Agave:';

Future<void> _openRules(BuildContext context) async {
  final messenger = ScaffoldMessenger.maybeOf(context);
  var opened = false;
  try {
    opened = await openExternal(StudyLinks.rules);
  } catch (_) {}
  if (!opened) {
    messenger?.showSnackBar(
      SnackBar(
        content: Text(
          'Não foi possível abrir. Acesse ${StudyLinks.rules.host}.',
        ),
      ),
    );
  }
}

/// The rules sheet. True = "Concordo"; false/null = "Cancelar" or dismissed.
Future<bool?> showRulesSheet(BuildContext context) {
  if (ios(context)) {
    return showCupertinoModalPopup<bool>(
      context: context,
      barrierDismissible: false,
      builder: (context) => CupertinoActionSheet(
        title: const Text('Regras dos comentários'),
        message: Text(
          '$_rulesIntro\n\n${[for (final b in _rulesBullets) '• $b'].join('\n')}',
          textAlign: TextAlign.start,
        ),
        actions: [
          CupertinoActionSheetAction(
            isDefaultAction: true,
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Concordo'),
          ),
          CupertinoActionSheetAction(
            onPressed: () => unawaited(_openRules(context)),
            child: const Text('Ler as regras'),
          ),
        ],
        cancelButton: CupertinoActionSheetAction(
          onPressed: () => Navigator.pop(context, false),
          child: const Text('Cancelar'),
        ),
      ),
    );
  }
  return showModalBottomSheet<bool>(
    context: context,
    isDismissible: false,
    enableDrag: false,
    useSafeArea: true,
    isScrollControlled: true,
    builder: (context) => Padding(
      padding: const EdgeInsets.fromLTRB(24, 24, 24, 16),
      // The text scrolls; the three actions stay in reach under large type.
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 12,
        children: [
          Flexible(
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                spacing: 12,
                children: [
                  Text(
                    'Regras dos comentários',
                    style: Theme.of(context).textTheme.titleLarge,
                  ),
                  const Text(_rulesIntro),
                  for (final bullet in _rulesBullets) Text('• $bullet'),
                ],
              ),
            ),
          ),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 8,
            runSpacing: 8,
            children: [
              TextButton(
                onPressed: () => unawaited(_openRules(context)),
                child: const Text('Ler as regras'),
              ),
              TextButton(
                onPressed: () => Navigator.pop(context, false),
                child: const Text('Cancelar'),
              ),
              FilledButton(
                onPressed: () => Navigator.pop(context, true),
                child: const Text('Concordo'),
              ),
            ],
          ),
        ],
      ),
    ),
  );
}

void _snack(BuildContext context, String text, {SnackBarAction? action}) {
  final messenger = ScaffoldMessenger.maybeOf(context);
  messenger
    ?..hideCurrentSnackBar()
    ..showSnackBar(SnackBar(content: Text(text), action: action));
}

class CommentsScreen extends StatefulWidget {
  const CommentsScreen({
    super.key,
    required this.c,
    required this.subject,
    required this.item,
  });
  final StudyController c;
  final String subject, item;
  @override
  State<CommentsScreen> createState() => _CommentsScreenState();
}

class _CommentsScreenState extends State<CommentsScreen> {
  final text = TextEditingController();
  bool busy = false, reveal = false, disabled = false;
  String? reply, error, event, fieldError;
  Json? data;

  /// Set by [fail] when a send was refused for missing acceptance of the rules.
  bool needTerms = false, termsOpen = false;
  String get path =>
      'subjects/${widget.subject}/content/${widget.item}/comments';
  @override
  void initState() {
    super.initState();
    unawaited(load());
    unawaited(widget.c.entered('comments'));
  }

  @override
  void dispose() {
    text.dispose();
    super.dispose();
  }

  void announce(String message) {
    if (!mounted) return;
    unawaited(
      SemanticsService.sendAnnouncement(
        View.of(context),
        message,
        TextDirection.ltr,
      ),
    );
  }

  void failField(String message) {
    setState(() => fieldError = message);
    announce(message);
  }

  /// Shows [e] where plan 6.4 says: field, SnackBar or the rules sheet.
  /// [action] marks a write on one comment (NOT_FOUND also reloads the list).
  void fail(Object e, {bool field = false, bool action = false}) {
    if (!mounted) return;
    if (isCommentsDisabled(e)) {
      widget.c.markCommentsDisabled();
      setState(() => disabled = true);
      return;
    }
    final mapped = commentFailure(e);
    if (mapped != null &&
        (action || field || mapped.spot != CommentSpot.snack)) {
      switch (mapped.spot) {
        case CommentSpot.terms:
          needTerms = true;
        case CommentSpot.field when field:
          // Refused before anything was stored: the next try is a new event.
          if (e is ApiFailure && e.status == 400) event = null;
          failField(mapped.text);
        case CommentSpot.field:
          setState(() => error = mapped.text);
        case CommentSpot.snack:
          _snack(context, mapped.text);
          if (e is ApiFailure && e.code == 'NOT_FOUND') {
            unawaited(widget.c.evictComments().then((_) => load()));
          }
      }
      return;
    }
    setState(
      () => error = e is ApiFailure && e.code == 'ANSWER_OR_READ_REQUIRED'
          ? 'Responda esta versão da questão ou conclua a leitura antes de abrir os comentários.'
          : friendlyError(e),
    );
  }

  /// Runs [action] under the busy guard. Returns whether it finished.
  Future<bool> run(
    Future<void> Function() action, {
    bool field = false,
    bool write = false,
  }) async {
    if (busy) return false;
    setState(() {
      busy = true;
      error = null;
    });
    var ok = false;
    try {
      await action();
      ok = true;
    } catch (e) {
      fail(e, field: field, action: write);
    } finally {
      if (mounted) setState(() => busy = false);
    }
    return ok;
  }

  /// Reads the first page. [dropOnFailure] empties the screen when it fails, so
  /// a failed reload never leaves the comments the person just hid.
  Future<void> reload({bool dropOnFailure = false}) async {
    try {
      final result = await widget.c.get('$path?reveal=$reveal', refresh: true);
      if (mounted) setState(() => data = result);
    } catch (_) {
      if (dropOnFailure && mounted) setState(() => data = null);
      rethrow;
    }
  }

  Future<void> load() async {
    await run(reload);
    if (mounted && data?['terms_required'] == true) await askTerms();
  }

  /// Acceptance of the rules on opening: "Cancelar" closes the screen.
  Future<bool> askTerms() async {
    if (termsOpen) return false;
    termsOpen = true;
    try {
      final agreed = await showRulesSheet(context);
      if (!mounted) return false;
      if (agreed != true) {
        unawaited(Navigator.of(context).maybePop());
        return false;
      }
      final accepted = await run(() async {
        final version =
            data?['terms_version'] ??
            (await widget.c.get('community/terms', persist: false))['version'];
        await widget.c.post('community/terms', {'version': version});
        await widget.c.evictComments();
        await reload();
      });
      if (accepted && data?['terms_required'] == true && mounted) {
        setState(
          () => error = 'Não foi possível registrar o aceite. Tente novamente.',
        );
        return false;
      }
      return accepted;
    } finally {
      termsOpen = false;
    }
  }

  Future<void> send() async {
    final body = text.text.trim();
    if (busy || body.isEmpty) return;
    final check = checkComment(body);
    if (check.verdict != CommentVerdict.ok) {
      failField(
        check.verdict == CommentVerdict.terms
            ? commentTermsMessage
            : commentContactMessage,
      );
      return;
    }
    setState(() => fieldError = null);
    event ??= const Uuid().v4();
    needTerms = false;
    await submit(body);
    if (needTerms && mounted) {
      needTerms = false;
      // Same event_id: the server decides whether the first try was recorded.
      if (await askTerms()) await submit(body);
      needTerms = false;
    }
  }

  Future<bool> submit(String body) => run(() async {
    await widget.c.post(path, {
      'event_id': event,
      'parent_id': reply,
      'body': body,
      'spoiler': true,
    });
    text.clear();
    event = null;
    reply = null;
    await reload();
  }, field: true);

  Future<void> openMenu(Json comment) async {
    final own = comment['own'] == true;
    final choice = await _choose(
      context,
      choices: own
          ? const [_Choice('delete', 'Apagar comentário', destructive: true)]
          : const [
              _Choice('report', 'Denunciar…'),
              _Choice('block', 'Bloquear autor', destructive: true),
            ],
    );
    if (choice == null || !mounted) return;
    switch (choice) {
      case 'delete':
        await deleteOwn(comment);
      case 'report':
        await report(comment);
      case 'block':
        await block(comment);
    }
  }

  void hideLocally(Object? id) {
    final current = data;
    if (current == null) return;
    setState(
      () => data = {
        ...current,
        'items': [
          for (final item in (current['items'] as List).cast<Json>())
            if (item['id'] != id) item,
        ],
      },
    );
  }

  Future<void> deleteOwn(Json comment) async {
    final confirmed = await confirmDestructive(
      context,
      title: 'Apagar comentário?',
      message:
          'Ele some para todos e não pode ser recuperado. Respostas de outras pessoas continuam visíveis.',
      action: 'Apagar',
    );
    if (!confirmed || !mounted) return;
    var done = false;
    await run(() async {
      await widget.c.post('comments/${comment['id']}/delete', {});
      done = true;
      await widget.c.evictComments();
      hideLocally(comment['id']);
      await reload();
    }, write: true);
    if (done && mounted) _snack(context, 'Comentário apagado.');
  }

  Future<void> report(Json comment) async {
    final reason = await _choose(
      context,
      title: 'Por que você está denunciando?',
      choices: const [
        _Choice('spoiler', 'Spoiler'),
        _Choice('factual', 'Erro de conteúdo'),
        _Choice('abuse', 'Abuso'),
        _Choice('spam', 'Spam'),
        _Choice('other', 'Outro motivo'),
        _Choice('mail', 'Escrever para a moderação'),
      ],
    );
    if (reason == null || !mounted) return;
    if (reason == 'mail') {
      var opened = false;
      try {
        opened = await openExternal(StudyLinks.reportMail('${comment['id']}'));
      } catch (_) {}
      if (!opened && mounted) {
        _snack(
          context,
          'Não foi possível abrir o email. Escreva para ${StudyLinks.contactAddress}.',
        );
      }
      return;
    }
    // abuse, spam and other hide the comment for the reporter right away.
    final hides = reason == 'abuse' || reason == 'spam' || reason == 'other';
    var done = false;
    await run(() async {
      await widget.c.post('$path/${comment['id']}/report', {'reason': reason});
      done = true;
      await widget.c.evictComments();
      if (hides) hideLocally(comment['id']);
      await reload(dropOnFailure: hides);
    }, write: true);
    if (done && mounted) {
      _snack(context, hides ? _reportedAbuse : _reportedOther);
    }
  }

  Future<void> block(Json comment) async {
    final confirmed = await confirmDestructive(
      context,
      title: 'Bloquear este autor?',
      message:
          'Você deixa de ver os comentários e respostas dele em todo o app. Ele não é avisado. Você pode desbloquear em Conta → Autores bloqueados.',
      action: 'Bloquear',
    );
    if (!confirmed || !mounted) return;
    var done = false;
    await run(() async {
      await widget.c.post('$path/${comment['id']}/block', {});
      done = true;
      await widget.c.evictComments();
      hideLocally(comment['id']);
      await reload(dropOnFailure: true);
    }, write: true);
    if (done && mounted) {
      _snack(
        context,
        'Autor bloqueado.',
        action: SnackBarAction(label: 'Desfazer', onPressed: undoBlock),
      );
    }
  }

  /// The block answer carries no id (it would reveal authorship), so the newest
  /// entry of the blocked list is the one just made.
  void undoBlock() {
    unawaited(() async {
      try {
        final list = await widget.c.get('community/blocks', persist: false);
        final items = ((list['items'] ?? list['blocks']) as List? ?? const [])
            .cast<Json>();
        if (items.isEmpty) return;
        final newest = items.reduce(
          (a, b) =>
              '${a['created_at']}'.compareTo('${b['created_at']}') >= 0 ? a : b,
        );
        await widget.c.post('community/blocks/${newest['id']}/unblock', {});
        await widget.c.evictComments();
        if (mounted) {
          await run(reload);
          if (mounted) _snack(context, 'Bloqueio desfeito.');
        }
      } catch (e) {
        if (mounted) fail(e, action: true);
      }
    }());
  }

  Widget badge(BuildContext context, String label, IconData icon) {
    final scheme = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: DecoratedBox(
        decoration: ShapeDecoration(
          color: scheme.surfaceContainerHighest,
          shape: const StadiumBorder(),
        ),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(icon, size: 14, color: scheme.onSurfaceVariant),
              const SizedBox(width: 6),
              Flexible(
                child: Text(
                  label,
                  style: Theme.of(context).textTheme.labelMedium,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Future<void> toggleLike(Json comment) => run(() async {
    final liked = comment['liked'] == true;
    final likes = (comment['likes'] as num?)?.toInt() ?? 0;
    final desired = !liked;
    final optimistic = (likes + (desired ? 1 : -1)).clamp(0, 1 << 31);
    setState(() {
      comment['liked'] = desired;
      comment['likes'] = optimistic;
    });
    try {
      final receipt = await widget.c.post('$path/${comment['id']}/like', {
        'liked': desired,
      });
      if (mounted) {
        setState(() {
          comment['liked'] = receipt['liked'] is bool
              ? receipt['liked']
              : desired;
          comment['likes'] = receipt['likes'] is num
              ? receipt['likes']
              : optimistic;
        });
      }
    } catch (_) {
      if (mounted) {
        setState(() {
          comment['liked'] = liked;
          comment['likes'] = likes;
        });
      }
      rethrow;
    }
  }, write: true);

  Widget commentCard(BuildContext context, Json comment) {
    final theme = Theme.of(context);
    final status = comment['status'];
    final live = status == null || status == 'visible';
    return Card(
      key: ValueKey('comment-${comment['id']}'),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 8, 4, 8),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.only(top: 8),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        if (comment['parent_id'] != null)
                          Text(
                            'Em resposta a um comentário anterior',
                            style: theme.textTheme.labelMedium,
                          ),
                        Text(
                          comment['own'] == true ? 'Você' : 'Participante',
                          style: theme.textTheme.labelMedium,
                        ),
                      ],
                    ),
                  ),
                ),
                IconButton(
                  tooltip: 'Mais ações do comentário',
                  onPressed: busy ? null : () => openMenu(comment),
                  icon: Icon(
                    symbol(context, CupertinoIcons.ellipsis, Icons.more_vert),
                  ),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.only(right: 12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (comment['own'] == true && status == 'held')
                    badge(
                      context,
                      'Em análise pela moderação',
                      symbol(context, CupertinoIcons.clock, Icons.schedule),
                    ),
                  if (comment['own'] == true && status == 'hidden')
                    badge(
                      context,
                      'Ocultado pela moderação',
                      symbol(
                        context,
                        CupertinoIcons.eye_slash,
                        Icons.visibility_off_outlined,
                      ),
                    ),
                  Text(comment['body'] ?? 'Spoiler oculto'),
                  if (live)
                    Wrap(
                      children: [
                        TextButton(
                          onPressed: busy ? null : () => toggleLike(comment),
                          child: Text(
                            '${comment['liked'] == true ? 'Curtido' : 'Curtir'} · ${comment['likes']}',
                          ),
                        ),
                        TextButton(
                          onPressed: busy
                              ? null
                              : () => setState(() => reply = comment['id']),
                          child: const Text('Responder'),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (disabled) {
      return const StudyPage(
        title: 'Comentários',
        children: [Notice(_disabledMessage)],
      );
    }
    final items = ((data?['items'] as List?) ?? const []).cast<Json>();
    final termsPending = data?['terms_required'] == true;
    final hidden = data?['hidden_by_you'] == true;
    final still = MediaQuery.disableAnimationsOf(context);
    final list = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (items.isEmpty && !hidden)
          const Notice(
            'Ainda não há comentários aqui. Seja o primeiro a comentar.',
          ),
        for (final comment in items) commentCard(context, comment),
      ],
    );
    return StudyPage(
      title: 'Comentários',
      children: [
        SwitchListTile.adaptive(
          title: const Text('Mostrar spoilers'),
          value: reveal,
          onChanged: busy
              ? null
              : (value) {
                  setState(() => reveal = value);
                  unawaited(load());
                },
        ),
        if (error != null) Notice(error!, error: true),
        if (busy) const LinearProgressIndicator(),
        if (data != null && !termsPending) ...[
          // Reduce Motion: a plain column. (AnimatedSize with a zero duration
          // re-dirties its own layout in this Flutter version.)
          if (still)
            list
          else
            AnimatedSize(
              duration: const Duration(milliseconds: 180),
              alignment: Alignment.topCenter,
              child: list,
            ),
          if (hidden)
            const Notice(
              'Alguns comentários estão ocultos porque você bloqueou o autor ou denunciou o comentário.',
            ),
          if (data!['next_before'] != null)
            TextButton(
              onPressed: busy
                  ? null
                  : () => run(() async {
                      final result = await widget.c.get(
                        '$path?reveal=$reveal&before=${Uri.encodeComponent(data!['next_before'])}',
                        refresh: true,
                      );
                      if (mounted) {
                        setState(
                          () => data = {
                            ...data!,
                            'items': [...data!['items'], ...result['items']],
                            'next_before': result['next_before'],
                            'hidden_by_you':
                                data!['hidden_by_you'] == true ||
                                result['hidden_by_you'] == true,
                          },
                        );
                      }
                    }),
              child: const Text('Carregar mais'),
            ),
          if (reply != null)
            Row(
              children: [
                const Expanded(
                  child: Text('Respondendo ao comentário selecionado'),
                ),
                TextButton(
                  onPressed: () => setState(() => reply = null),
                  child: const Text('Cancelar'),
                ),
              ],
            ),
          TextField(
            key: const Key('comment-text'),
            readOnly: busy,
            controller: text,
            maxLength: 2000,
            maxLines: 4,
            onChanged: (_) {
              if (fieldError != null) setState(() => fieldError = null);
            },
            decoration: InputDecoration(
              labelText: 'Seu comentário',
              errorText: fieldError,
              errorMaxLines: 6,
            ),
          ),
          FilledButton(
            key: const Key('comment-send'),
            onPressed: busy ? null : send,
            child: const Text('Enviar comentário'),
          ),
          const Notice(
            'É necessário internet para enviar. O texto permanece nesta tela se o envio falhar.',
          ),
        ],
        OutlinedButton(
          onPressed: busy ? null : load,
          child: const Text('Atualizar'),
        ),
      ],
    );
  }
}

/// Conta → Comunidade → Autores bloqueados (route `/blocked`).
class BlockedAuthorsScreen extends StatefulWidget {
  const BlockedAuthorsScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<BlockedAuthorsScreen> createState() => _BlockedAuthorsScreenState();
}

class _BlockedAuthorsScreenState extends State<BlockedAuthorsScreen> {
  List<Json>? items;
  final excerpts = <String, String?>{};
  final shown = <String>{};
  String? error;
  bool busy = false;

  @override
  void initState() {
    super.initState();
    unawaited(load());
    unawaited(widget.c.entered('settings'));
  }

  List<Json> rows(Json value) =>
      ((value['items'] ?? value['blocks']) as List? ?? const []).cast<Json>();

  Future<void> load() async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      // Never persisted: the answer may carry offensive excerpts.
      final value = await widget.c.get('community/blocks', persist: false);
      if (mounted) setState(() => items = rows(value));
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> showExcerpt(String id) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final value = await widget.c.get(
        'community/blocks?reveal=true',
        persist: false,
      );
      for (final row in rows(value)) {
        final excerpt = row['excerpt'] ?? row['body'];
        excerpts['${row['id']}'] = excerpt is String && excerpt.isNotEmpty
            ? excerpt
            : null;
      }
      if (mounted) setState(() => shown.add(id));
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> unblock(String id) async {
    setState(() {
      busy = true;
      error = null;
    });
    try {
      await widget.c.post('community/blocks/$id/unblock', {});
      await widget.c.evictComments();
      if (mounted) {
        setState(() => items = [...?items]..removeWhere((r) => r['id'] == id));
        _snack(context, 'Autor desbloqueado.');
      }
    } catch (e) {
      if (mounted) {
        if (isCommentsDisabled(e)) widget.c.markCommentsDisabled();
        final mapped = commentFailure(e);
        setState(() => error = mapped?.text ?? friendlyError(e));
      }
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  String when(Object? iso) {
    final date = DateTime.tryParse('$iso')?.toLocal();
    return date == null
        ? ''
        : '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return StudyPage(
      title: 'Autores bloqueados',
      children: [
        const Notice(
          'Você não vê os comentários de autores bloqueados. Eles não são avisados.',
        ),
        if (error != null) Notice(error!, error: true),
        if (busy) const LinearProgressIndicator(),
        if (items != null && items!.isEmpty)
          const StudyPanel(child: Text('Você não bloqueou ninguém.')),
        for (final row in items ?? const <Json>[])
          Card(
            key: ValueKey('block-${row['id']}'),
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('Autor bloqueado', style: theme.textTheme.titleMedium),
                  Text(
                    [
                      if (when(row['created_at']).isNotEmpty)
                        'Bloqueado em ${when(row['created_at'])}',
                      if (row['kind'] == 'question')
                        'em um comentário de questão'
                      else if (row['kind'] == 'theory')
                        'em um comentário de teoria',
                    ].join(' '),
                    style: theme.textTheme.bodyMedium?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                  if (row['has_excerpt'] != true)
                    const Padding(
                      padding: EdgeInsets.only(top: 8),
                      child: Text('Comentário indisponível'),
                    )
                  else if (shown.contains(row['id']))
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: Text(
                        excerpts['${row['id']}'] ?? 'Comentário indisponível',
                      ),
                    ),
                  Wrap(
                    spacing: 8,
                    children: [
                      if (row['has_excerpt'] == true &&
                          !shown.contains(row['id']))
                        TextButton(
                          onPressed: busy ? null : () => showExcerpt(row['id']),
                          child: const Text('Mostrar trecho'),
                        ),
                      TextButton(
                        onPressed: busy ? null : () => unblock(row['id']),
                        child: const Text('Desbloquear'),
                      ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        OutlinedButton(
          onPressed: busy ? null : load,
          child: const Text('Atualizar'),
        ),
      ],
    );
  }
}

Duration examRemaining(Json exam, DateTime now) {
  final deadline = DateTime.parse(exam['deadline']).millisecondsSinceEpoch;
  final offset = (exam['server_offset_ms'] as num?)?.toInt() ?? 0;
  return Duration(
    milliseconds: (deadline - now.millisecondsSinceEpoch - offset).clamp(
      0,
      86400000,
    ),
  );
}

class ExamScreen extends StatefulWidget {
  const ExamScreen({
    super.key,
    required this.c,
    required this.id,
    this.prepared,
  });
  final StudyController c;
  final String id;
  final Json? prepared;
  @override
  State<ExamScreen> createState() => _ExamScreenState();
}

class _ExamScreenState extends State<ExamScreen> {
  Json? data;
  final confirmed = <String, ({Object? answer, Object? event})>{};
  final settling = <String, Json>{};
  List<Json>? refreshing;
  bool busy = false;
  String? error;
  int position = 0;
  Object? selected;
  Timer? timer;
  Duration remaining = Duration.zero;
  final elapsed = Stopwatch();
  Duration? anchor;
  final scroll = ScrollController();

  /// Result review filter: all, wrong or blank.
  String reviewFilter = 'all';

  /// Direction of the last move, so the next question slides in from it.
  bool forward = true;
  bool get done => data?['score'] != null;

  /// Moves to [to] and folds the header so the clock rides at the top.
  void goTo(int to) {
    setState(() {
      forward = to >= position;
      position = to;
      selected = null;
    });
    WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(fold()));
  }

  /// True while [fold] drives the scroll, so [snap] leaves it alone.
  bool folding = false;
  Future<void> fold() async {
    if (!scroll.hasClients || !mounted) return;
    double target() => ExamHeaderDelegate.hero
        .clamp(0.0, scroll.position.maxScrollExtent)
        .toDouble();
    if (scroll.offset >= target()) return;
    if (MediaQuery.disableAnimationsOf(context)) {
      scroll.jumpTo(target());
      return;
    }
    folding = true;
    try {
      await scroll.animateTo(
        target(),
        duration: const Duration(milliseconds: 360),
        curve: Curves.easeInOutCubic,
      );
      // A layout change mid-way (question transition) can cut it short.
      if (mounted && scroll.hasClients && scroll.offset < target()) {
        scroll.jumpTo(target());
      }
    } finally {
      folding = false;
    }
  }

  /// Released mid-fold: settle on the nearer state instead of stopping half-way.
  bool snap(ScrollEndNotification n) {
    if (folding) return false;
    final o = n.metrics.pixels;
    const h = ExamHeaderDelegate.hero;
    if (o > 0 && o < h && n.metrics.axis == Axis.vertical) {
      final target = o < h / 2 ? 0.0 : h;
      Future.microtask(() {
        if (!scroll.hasClients || !mounted) return;
        if (MediaQuery.disableAnimationsOf(context)) {
          scroll.jumpTo(target);
        } else {
          unawaited(
            scroll.animateTo(
              target,
              duration: const Duration(milliseconds: 240),
              curve: Curves.easeOutCubic,
            ),
          );
        }
      });
    }
    return false;
  }

  @override
  void initState() {
    super.initState();
    widget.c.operationResult.addListener(onOperationResult);
    unawaited(load(prepared: widget.prepared));
    timer = Timer.periodic(const Duration(seconds: 1), (_) {
      if (mounted && anchor != null) {
        setState(
          () => remaining = anchor! - elapsed.elapsed < Duration.zero
              ? Duration.zero
              : anchor! - elapsed.elapsed,
        );
      }
    });
    unawaited(widget.c.entered('simulado'));
  }

  @override
  void dispose() {
    widget.c.operationResult.removeListener(onOperationResult);
    timer?.cancel();
    scroll.dispose();
    super.dispose();
  }

  Future<void> load({Json? prepared}) async {
    final accountAtStart = widget.c.owner;
    final epochAtStart = widget.c.epoch;
    final duringLoad = <Json>[];
    refreshing = duringLoad;
    try {
      final result = prepared == null
          ? await widget.c.get('exams/${widget.id}', refresh: true)
          : {
              ...prepared,
              'slots': [
                for (final slot in (prepared['slots'] as List).cast<Json>())
                  {...slot},
              ],
            };
      if (widget.c.owner != accountAtStart || widget.c.epoch != epochAtStart) {
        throw AccountChanged();
      }
      final offline = prepared == null && widget.c.cachedOffline;
      if (prepared == null && !offline) {
        result['server_offset_ms'] =
            DateTime.parse(result['server_now']).millisecondsSinceEpoch -
            DateTime.now().millisecondsSinceEpoch;
      }
      final account = widget.c.owner;
      final choices = <String, ({Object? answer, Object? event})>{};
      if (account != null) {
        // Persist only server choices. Optimistic edits are rebuilt from the durable queue.
        if (prepared == null) {
          await widget.c.store.cache(account, 'exams/${widget.id}', result);
        }
        final slots = (result['slots'] as List).cast<Json>();
        final ids = slots.map((slot) => slot['id'] as String).toList();
        final local = result['score'] != null
            ? <String, List<Json>>{}
            : await widget.c.store.examOperations(account, ids);
        for (final slot in slots) {
          final id = slot['id'] as String;
          final operations = local[id] ?? const <Json>[];
          final operation = operations.lastOrNull;
          // Only replay confirmed edits that follow the cached server choice.
          // A newer choice from another device wins over an unrelated receipt.
          if (offline) {
            for (final edit in operations) {
              if (edit['state'] == 'acked' &&
                  edit['body']['expected_event_id'] == slot['event_id']) {
                slot['answer'] = edit['body']['answer'];
                slot['event_id'] = edit['event_id'];
              }
            }
          }
          choices[id] = (answer: slot['answer'], event: slot['event_id']);
          if (operation?['state'] == 'queued') {
            slot['local_state'] = 'queued';
            slot['answer'] = operation!['body']['answer'];
            slot['event_id'] = operation['event_id'];
          }
        }
        if (widget.c.owner != accountAtStart ||
            widget.c.epoch != epochAtStart) {
          throw AccountChanged();
        }
      }
      if (mounted && identical(refreshing, duringLoad)) {
        setState(() {
          data = result;
          confirmed
            ..clear()
            ..addAll(choices);
          anchor = examRemaining(result, DateTime.now());
          remaining = anchor!;
          elapsed
            ..reset()
            ..start();
        });
        if (!done) {
          for (final receipt in duringLoad) {
            updateExamSlot(receipt);
          }
        }
      }
    } catch (e) {
      if (mounted && identical(refreshing, duringLoad)) {
        setState(() => error = friendlyError(e));
      }
    } finally {
      if (identical(refreshing, duringLoad)) refreshing = null;
    }
  }

  void onOperationResult() {
    final operation = widget.c.operationResult.value;
    if (operation?['kind'] != 'exam' ||
        operation?['body']['session_id'] != widget.id ||
        done) {
      return;
    }
    final receipt = operation!;
    refreshing?.add(receipt);
    updateExamSlot(receipt);
  }

  void updateExamSlot(Json operation) {
    if (data == null) return;
    final id = operation['slot_id'] as String;
    final slots = (data!['slots'] as List).cast<Json>();
    for (final slot in slots.where((slot) => slot['id'] == id)) {
      if (busy && slot['event_id'] != operation['event_id']) {
        settling[id] = operation;
      }
      applyOperation(slot, operation);
    }
  }

  void applyOperation(Json slot, Json operation) {
    final id = slot['id'] as String;
    final event = operation['event_id'];
    final state = operation['state'];
    final expected = operation['body']['expected_event_id'];
    if (state == 'acked' &&
        (confirmed[id]?.event == expected || slot['event_id'] == event)) {
      confirmed[id] = (answer: operation['body']['answer'], event: event);
    }
    // A preceding edit may settle while a newer edit of the same slot waits.
    if (slot['event_id'] != event) {
      if (state == 'acked' && slot['event_id'] == expected) {
        setState(() {
          slot['answer'] = operation['body']['answer'];
          slot['event_id'] = event;
          slot['local_state'] = state;
        });
      }
      return;
    }
    setState(() {
      slot['local_state'] = state;
      if (state == 'rejected') {
        final saved = confirmed[id];
        slot['answer'] = saved?.answer;
        slot['event_id'] = saved?.event;
        error = friendlyError(ApiFailure(409, operation['ack']['code']));
      }
    });
  }

  Future<void> answer(Json slot, {bool clear = false}) async {
    if (busy || (!clear && selected == null) || remaining == Duration.zero) {
      return;
    }
    setState(() {
      busy = true;
      error = null;
    });
    try {
      final operation = await widget.c.answerExam(
        data!,
        slot,
        clear ? null : selected,
      );
      if (mounted && !done) {
        final visibleSlots = (data!['slots'] as List).cast<Json>();
        final current = visibleSlots.firstWhere((s) => s['id'] == slot['id']);
        setState(() {
          current['answer'] = operation['body']['answer'];
          current['local_state'] = operation['state'];
          current['event_id'] = operation['event_id'];
          selected = null;
          forward = true;
          position++;
        });
        final settled = settling[slot['id']];
        if (settled != null) applyOperation(current, settled);
        WidgetsBinding.instance.addPostFrameCallback((_) => unawaited(fold()));
      }
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      settling.clear();
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> finish() async {
    if (busy) return;
    final confirmation = await showAdaptiveDialog<bool>(
      context: context,
      builder: (context) => AlertDialog.adaptive(
        title: const Text('Encerrar simulado?'),
        content: const Text(
          'As respostas ainda sem confirmação do servidor e as omissões não entram na nota. O prazo continua correndo até encerrar.',
        ),
        actions: [
          if (ios(context)) ...[
            CupertinoDialogAction(
              isDefaultAction: true,
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Continuar'),
            ),
            CupertinoDialogAction(
              isDestructiveAction: true,
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Encerrar'),
            ),
          ] else ...[
            TextButton(
              onPressed: () => Navigator.pop(context, false),
              child: const Text('Continuar'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(context, true),
              child: const Text('Encerrar'),
            ),
          ],
        ],
      ),
    );
    if (confirmation != true) return;
    final accountAtStart = widget.c.owner;
    final epochAtStart = widget.c.epoch;
    setState(() => busy = true);
    try {
      await widget.c.syncAnswers();
      if (widget.c.owner != accountAtStart || widget.c.epoch != epochAtStart) {
        throw AccountChanged();
      }
      final result = await widget.c.post('exams/${widget.id}/finish', {});
      final account = widget.c.owner;
      if (widget.c.owner != accountAtStart || widget.c.epoch != epochAtStart) {
        throw AccountChanged();
      }
      if (account != null) {
        await widget.c.store.cache(account, 'exams/${widget.id}', result);
        if (widget.c.owner != accountAtStart ||
            widget.c.epoch != epochAtStart) {
          throw AccountChanged();
        }
      }
      if (mounted) setState(() => data = result);
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  Future<void> feedback(Json question) async {
    final choice = await showModalBottomSheet<String>(
      context: context,
      showDragHandle: true,
      useSafeArea: true,
      builder: (context) => ListView(
        shrinkWrap: true,
        children: [
          for (final e in {
            'content_gap': 'Ainda não aprendi este conteúdo',
            'misread': 'Interpretei o enunciado errado',
            'calculation': 'Errei o cálculo',
            'memory': 'Não lembrei na hora',
            'uncertain': 'Fiquei em dúvida',
          }.entries)
            ListTile(
              title: Text(e.value),
              onTap: () => Navigator.pop(context, e.key),
            ),
        ],
      ),
    );
    if (choice != null) {
      try {
        await widget.c.examFeedback(widget.id, question['event_id'], choice);
        if (mounted) {
          setState(() => question['feedback_classification'] = choice);
        }
      } catch (e) {
        if (mounted) setState(() => error = friendlyError(e));
      }
    }
  }

  Widget inProgress(BuildContext context, List<Json> slots, Json? slot) {
    final p = StudyPalette.of(context);
    final t = Theme.of(context).textTheme;
    final cs = Theme.of(context).colorScheme;
    final still = MediaQuery.disableAnimationsOf(context);
    final answered = slots.where((x) => x['answer'] != null).length;
    final gutter = MediaQuery.sizeOf(context).width < 360 ? 16.0 : 24.0;
    final question = slot == null
        ? Column(
            key: const ValueKey('exam-end'),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              StudyPanel(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 6,
                  children: [
                    Text('Você chegou ao fim', style: t.titleLarge),
                    Text(
                      '$answered respondidas · ${slots.length - answered} em branco. Revise as omissões ou encerre para ver o resultado.',
                      style: t.bodyMedium?.copyWith(color: cs.onSurfaceVariant),
                    ),
                  ],
                ),
              ),
              TextButton(
                onPressed: () => goTo(0),
                child: const Text('Revisar respostas / omissões'),
              ),
            ],
          )
        : Column(
            key: ValueKey('exam-q-$position'),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              // Wraps under large text instead of overflowing.
              Wrap(
                spacing: 10,
                runSpacing: 6,
                crossAxisAlignment: WrapCrossAlignment.center,
                children: [
                  if (examSections[slot['section']] != null)
                    DecoratedBox(
                      decoration: ShapeDecoration(
                        color: p.brandSoft,
                        shape: const StadiumBorder(),
                      ),
                      child: Padding(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 4,
                        ),
                        child: Text(
                          examSections[slot['section']]!,
                          overflow: TextOverflow.ellipsis,
                          style: t.labelMedium?.copyWith(
                            color: p.brandInk,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  Text(
                    'Questão ${position + 1} de ${slots.length}',
                    style: t.labelLarge?.copyWith(color: cs.onSurfaceVariant),
                  ),
                ],
              ),
              const SizedBox(height: 14),
              StudyPanel(
                child: RichStudyText(
                  slot['stem'],
                  section: 'simulado',
                  style: t.bodyLarge?.copyWith(fontSize: 18),
                ),
              ),
              for (final option
                  in slot['format'] == 'CE'
                      ? [
                          {'id': true, 'text': 'Certo'},
                          {'id': false, 'text': 'Errado'},
                        ]
                      : slot['options'] as List)
                AnswerChoice(
                  section: 'simulado',
                  revealsVerdict: false,
                  key: Key('exam-answer-${option['id']}'),
                  text: slot['format'] == 'CE'
                      ? option['text']
                      : "${option['id']}. ${option['text']}",
                  selected: (selected ?? slot['answer']) == option['id'],
                  onTap: busy || remaining == Duration.zero
                      ? null
                      : () => setState(() => selected = option['id']),
                ),
              if (slot['answer'] != null)
                const Notice(
                  'Você pode alterar ou limpar esta resposta até encerrar o simulado.',
                ),
              const SizedBox(height: 6),
              FilledButton(
                key: const Key('exam-confirm'),
                onPressed:
                    busy || selected == null || remaining == Duration.zero
                    ? null
                    : () => answer(slot),
                child: const Text('Confirmar resposta'),
              ),
              Row(
                children: [
                  if (slot['answer'] != null)
                    Expanded(
                      child: TextButton(
                        key: const Key('exam-clear'),
                        onPressed: busy || remaining == Duration.zero
                            ? null
                            : () => answer(slot, clear: true),
                        child: const Text('Limpar e deixar em branco'),
                      ),
                    ),
                  Expanded(
                    child: TextButton(
                      onPressed: busy ? null : () => goTo(position + 1),
                      child: const Text('Pular por enquanto'),
                    ),
                  ),
                ],
              ),
            ],
          );
    // The purple header runs under the status bar: keep its icons light.
    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: SystemUiOverlayStyle.light,
      child: Scaffold(
        body: NotificationListener<ScrollEndNotification>(
          onNotification: snap,
          child: CustomScrollView(
            controller: scroll,
            slivers: [
              SliverPersistentHeader(
                pinned: true,
                delegate: ExamHeaderDelegate(
                  top: MediaQuery.paddingOf(context).top,
                  remaining: remaining,
                  position: position,
                  total: slots.length,
                  answered: answered,
                  indexEnabled: !busy,
                  onClose: () => Navigator.of(context).maybePop(),
                  onIndex: () async {
                    final choice = await showExamIndex(
                      context,
                      slots: slots,
                      position: position,
                    );
                    if (choice != null && mounted) goTo(choice);
                  },
                ),
              ),
              SliverPadding(
                padding: EdgeInsets.fromLTRB(
                  gutter,
                  20,
                  gutter,
                  24 + MediaQuery.paddingOf(context).bottom,
                ),
                sliver: SliverList.list(
                  children: [
                    Notice(data!['label']),
                    if (error != null)
                      Notice(error!, error: true)
                    else if (slots.any(
                      (slot) => slot['local_state'] == 'queued',
                    ))
                      const Notice(
                        'Respostas salvas neste aparelho. Aguardando confirmação do servidor.',
                      ),
                    if (remaining == Duration.zero)
                      const Notice(
                        'Prazo encerrado. Atualize ou encerre para ver o resultado quando houver internet.',
                      ),
                    const SizedBox(height: 8),
                    AnimatedSwitcher(
                      duration: still
                          ? Duration.zero
                          : const Duration(milliseconds: 300),
                      switchInCurve: Curves.easeOutCubic,
                      switchOutCurve: Curves.easeInCubic,
                      layoutBuilder: (current, previous) => Stack(
                        alignment: Alignment.topCenter,
                        children: [...previous, ?current],
                      ),
                      transitionBuilder: (child, a) {
                        final incoming = child.key == question.key;
                        final dx = (forward ? .18 : -.18) * (incoming ? 1 : -1);
                        return FadeTransition(
                          opacity: a,
                          child: SlideTransition(
                            position: Tween(
                              begin: Offset(dx, 0),
                              end: Offset.zero,
                            ).animate(a),
                            child: child,
                          ),
                        );
                      },
                      child: question,
                    ),
                    const SizedBox(height: 20),
                    OutlinedButton(
                      key: const Key('exam-finish'),
                      onPressed: busy ? null : finish,
                      child: const Text('Encerrar e ver resultado'),
                    ),
                    TextButton(
                      onPressed: busy ? null : load,
                      child: const Text('Atualizar prazo / retomar'),
                    ),
                  ],
                ),
              ),
              // Short questions still leave room to fold the header: pad only
              // up to one viewport plus the fold distance, never more.
              SliverLayoutBuilder(
                builder: (context, c) => SliverToBoxAdapter(
                  child: SizedBox(
                    height:
                        (c.viewportMainAxisExtent +
                                ExamHeaderDelegate.hero -
                                c.precedingScrollExtent)
                            .clamp(0.0, double.infinity),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (data == null) {
      return StudyPage(
        title: 'Simulado',
        children: [
          if (error != null)
            Notice(error!, error: true)
          else
            const CircularProgressIndicator.adaptive(),
          TextButton(onPressed: load, child: const Text('Tentar novamente')),
        ],
      );
    }
    final slots = (data!['slots'] as List).cast<Json>();
    final slot = position < slots.length ? slots[position] : null;
    if (!done) return inProgress(context, slots, slot);
    final score = data!['score'] as Json;
    bool shown(Json q) => switch (reviewFilter) {
      'wrong' => ExamReviewCard.state(q) == 'wrong',
      'blank' =>
        ExamReviewCard.state(q) != 'correct' &&
            ExamReviewCard.state(q) != 'wrong',
      _ => true,
    };
    final visible = [
      for (var i = 0; i < slots.length; i++)
        if (shown(slots[i])) i,
    ];
    return StudyPage(
      key: ValueKey('exam-${widget.id}-$done'),
      title: 'Resultado do simulado',
      children: [
        ExamResultHero(score: score),
        const SizedBox(height: 12),
        Notice(data!['label']),
        if (error != null) Notice(error!, error: true),
        if (score['sections'] is List) ...[
          const SectionLabel('Por bloco'),
          for (final section in (score['sections'] as List).cast<Json>())
            ExamSectionCard(section: section),
        ],
        const Notice(
          'A prova discursiva e a classificação oficial não fazem parte deste resultado.',
        ),
        const SectionLabel('Revisão das questões'),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            for (final (id, label) in [
              ('all', 'Todas'),
              ('wrong', 'Erradas'),
              ('blank', 'Em branco'),
            ])
              ChoiceChip(
                key: Key('exam-filter-$id'),
                label: Text(label),
                selected: reviewFilter == id,
                showCheckmark: false,
                onSelected: (_) => setState(() => reviewFilter = id),
              ),
          ],
        ),
        const SizedBox(height: 14),
        AnimatedSwitcher(
          duration: MediaQuery.disableAnimationsOf(context)
              ? Duration.zero
              : const Duration(milliseconds: 220),
          child: Column(
            key: ValueKey(reviewFilter),
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (visible.isEmpty)
                Notice(
                  reviewFilter == 'wrong'
                      ? 'Nenhuma questão errada.'
                      : 'Nenhuma questão em branco.',
                ),
              for (final i in visible)
                ExamReviewCard(
                  number: i + 1,
                  question: slots[i],
                  stem: RichStudyText(slots[i]['stem'], section: 'simulado'),
                  correctOption: slots[i]['correct_answer'] is String
                      ? Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            for (final option
                                in (slots[i]['options'] as List)
                                    .cast<Json>()
                                    .where(
                                      (o) =>
                                          o['id'] == slots[i]['correct_answer'],
                                    ))
                              RichStudyText(
                                "${option['id']}. ${option['text']}",
                                section: 'simulado',
                              ),
                          ],
                        )
                      : null,
                  explanation: RichStudyText(
                    slots[i]['explanation'],
                    section: 'simulado',
                  ),
                  actions: [
                    if (slots[i]['answer'] != null &&
                        slots[i]['correct'] == false &&
                        slots[i]['feedback_classification'] == null)
                      TextButton(
                        key: ValueKey('exam-feedback-${slots[i]['id']}'),
                        onPressed: () => feedback(slots[i]),
                        child: const Text('O que eu errei?'),
                      ),
                    CommentsGate(
                      c: widget.c,
                      builder: (context) => TextButton(
                        onPressed: () => context.push(
                          '/comments/${data!['subject_id']}/${slots[i]['item_id']}',
                        ),
                        child: const Text('Comentários'),
                      ),
                    ),
                  ],
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class DevicesScreen extends StatefulWidget {
  const DevicesScreen({super.key, required this.c});
  final StudyController c;
  @override
  State<DevicesScreen> createState() => _DevicesScreenState();
}

class _DevicesScreenState extends State<DevicesScreen> {
  Json? data;
  String? current, error;
  bool busy = false;
  @override
  void initState() {
    super.initState();
    unawaited(load());
  }

  Future<void> load() async {
    try {
      current = await widget.c.store.device();
      final value = await widget.c.get('telemetry/devices', refresh: true);
      if (mounted) setState(() => data = value);
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    }
  }

  Future<void> retire(String id) async {
    setState(() => busy = true);
    try {
      await widget.c.post('telemetry/devices/$id/retire', {});
      await load();
    } catch (e) {
      if (mounted) setState(() => error = friendlyError(e));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }

  @override
  Widget build(BuildContext context) => StudyPage(
    title: 'Dispositivos',
    children: [
      const Notice(
        'Até 8 aparelhos ativos por conta. Ao retirar um aparelho antigo, ele deixa de enviar métricas; mantemos apenas uma marca compacta para impedir duplicação. O aparelho atual permanece ativo.',
      ),
      if (error != null) Notice(error!, error: true),
      if (data != null)
        for (final d in data!['items'] as List)
          ListTile(
            title: Text(
              d['device_id'] == current
                  ? 'Este aparelho'
                  : 'Aparelho ${d['device_id'].toString().substring(0, 8)}',
            ),
            subtitle: Text(
              d['retired_at'] != null
                  ? 'Retirado'
                  : d['last_seen_at'].toString(),
            ),
            trailing: d['retired_at'] == null && d['device_id'] != current
                ? TextButton(
                    onPressed: busy ? null : () => retire(d['device_id']),
                    child: const Text('Retirar'),
                  )
                : null,
          ),
      TextButton(onPressed: load, child: const Text('Atualizar')),
    ],
  );
}
