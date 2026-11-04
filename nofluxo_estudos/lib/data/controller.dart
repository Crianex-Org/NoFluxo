import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';
import 'auth.dart';
import 'rewards.dart';
import 'api.dart';
import 'store.dart';
import 'study_setup.dart';

class StudyController extends ChangeNotifier {
  StudyController(
    this.auth,
    this.api,
    this.store, {
    this.platform = 'android',
  }) {
    _owner = auth.account;
    auth.addListener(_authChanged);
    unawaited(_loadPrefs());
    _timer = Timer.periodic(const Duration(minutes: 3), (_) {
      unawaited(sync());
    });
  }
  final AuthGateway auth;
  final StudyApi api;
  final StudyStore store;
  final String platform;
  Timer? _timer;
  String? _owner;
  int epoch = 0;
  bool _disposed = false;
  bool syncing = false;
  bool cachedOffline = false;
  String? syncError;

  /// Metrics-only rejection (answers were sent); shown apart from [syncError].
  String? metricsError;
  String currentSection = 'subjects';
  StudyPrefs prefs = const StudyPrefs();
  bool _savingSetup = false;
  bool _finishingInitialSetup = false;
  int _prefsRevision = 0;
  bool get needsStudySetup =>
      owner != null &&
      auth.supportsStudySetup &&
      (auth.studySetup == null || _finishingInitialSetup);

  Future<void> completeStudySetup(StudySetup value) async {
    final account = owner, e = epoch;
    if (account == null) throw AccountChanged();
    if (_savingSetup) throw StateError('Setup already saving');
    final requiredAtStart = needsStudySetup;
    var succeeded = false;
    _savingSetup = true;
    _finishingInitialSetup = requiredAtStart;
    _notify();
    try {
      await auth.saveStudySetup(value);
      if (e != epoch || owner != account) throw AccountChanged();
      await updatePrefs((p) => p.copyWith(courseGroup: value.group));
      succeeded = true;
    } finally {
      if (e == epoch && owner == account) {
        _savingSetup = false;
        _finishingInitialSetup = requiredAtStart && !succeeded;
        _notify();
      }
    }
  }

  /// Bumped when the server accepts XP-bearing events, so reward surfaces
  /// kept alive in other tabs refetch instead of showing stale numbers.
  int rewardsVersion = 0;
  final resumeSignal = ValueNotifier<int>(0);
  Future<void>? _resumeFlight;
  int _readGeneration = 0;
  final _reads = <String, ({DateTime at, Json value})>{};
  final _readFlights = <String, Future<Json>>{};

  void _invalidateReads() {
    _readGeneration++;
    _reads.clear();
    _readFlights.clear();
    _activityLast = null;
    _activityFlight = null;
  }

  /// Only reusable study projections. Exams, sessions, moderation, consent and
  /// device controls must always consult their authoritative source.
  bool _reusable(String path) =>
      path == 'subjects' ||
      RegExp(
        r'^subjects/[^/?]+/(tree|progress|reviews|history)$',
      ).hasMatch(path) ||
      RegExp(r'^subjects/[^/?]+/topics/[^/?]+/download$').hasMatch(path);

  Json _copy(Json value) => jsonDecode(jsonEncode(value)) as Json;

  /// Native resume preserves the navigator and pending answer IDs. Requests
  /// themselves await auth readiness; failed page loaders can then recover.
  Future<void> resume() {
    return _resumeFlight ??= _resume().whenComplete(() => _resumeFlight = null);
  }

  Future<void> _resume() async {
    final account = owner, e = epoch;
    if (_disposed || account == null) return;
    _invalidateReads();
    await auth.checkProviderCredential();
    if (_disposed || owner != account || e != epoch) return;
    // Recover the visible page while a potentially long answer backlog syncs.
    resumeSignal.value++;
    await sync();
  }

  String? get owner => auth.account;
  void _authChanged() {
    if (_owner != owner) {
      _owner = owner;
      epoch++;
      _invalidateReads();
      cachedOffline = false;
      syncError = null;
      metricsError = null;
      prefs = const StudyPrefs();
      _savingSetup = false;
      _finishingInitialSetup = false;
      _prefsRevision++;
      unawaited(_loadPrefs());
    }
    _notify();
    if (owner != null) unawaited(sync());
  }

  /// [persist] false keeps the answer off the device and never serves an older
  /// copy on a failure (the blocked-authors list may carry offensive excerpts).
  Future<Json> get(String path, {bool refresh = false, bool persist = true}) {
    final account = owner;
    if (account == null) return Future.error(AccountChanged());
    final reusable = persist && _reusable(path);
    final key = '$epoch/$_readGeneration/$path';
    if (reusable) {
      if (refresh) _reads.remove(path);
      final saved = _reads[path];
      if (!refresh &&
          saved != null &&
          DateTime.now().difference(saved.at) < const Duration(seconds: 30)) {
        return SynchronousFuture(_copy(saved.value));
      }
      final flight = _readFlights[key];
      if (flight != null) return flight.then(_copy);
    }
    final e = epoch, generation = _readGeneration;
    final request = _get(path, persist: persist).then((result) {
      final value = result.value;
      if (reusable &&
          e == epoch &&
          generation == _readGeneration &&
          result.fresh) {
        _reads.remove(path);
        _reads[path] = (at: DateTime.now(), value: _copy(value));
        // Large downloads are bounded rather than growing for an entire login.
        if (_reads.length > 24) _reads.remove(_reads.keys.first);
      }
      return value;
    });
    if (!reusable) return request;
    final tracked = request.whenComplete(() {
      _readFlights.remove(key);
    });
    _readFlights[key] = tracked;
    return tracked.then(_copy);
  }

  Future<({Json value, bool fresh})> _get(
    String path, {
    required bool persist,
  }) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    final e = epoch;
    final watch = Stopwatch()..start();
    try {
      final value = await api.request(account, path);
      if (e != epoch) throw AccountChanged();
      if (persist) await store.cache(account, path, value);
      if (e != epoch) throw AccountChanged();
      cachedOffline = false;
      return (value: value, fresh: true);
    } on ApiFailure catch (error) {
      if (e != epoch) throw AccountChanged();
      await store.record(
        account,
        _section(path),
        error.code == 'TIMEOUT' ? 'timeout' : 'network',
      );
      final value = persist ? await store.cached(account, path) : null;
      if (e != epoch) throw AccountChanged();
      if (error.transient && value != null) {
        cachedOffline = true;
        return (value: value, fresh: false);
      }
      rethrow;
    } finally {
      if (e == epoch) {
        unawaited(
          report(_section(path), 'load', durationMs: watch.elapsedMilliseconds),
        );
      }
    }
  }

  String _section(String path) => path.startsWith('exams')
      ? 'simulado'
      : path.startsWith('community/') ||
            path.startsWith('comments/') ||
            path.contains('/comments')
      ? 'comments'
      : path.startsWith('telemetry/devices')
      ? 'settings'
      : path.endsWith('/download')
      ? 'download'
      : path.endsWith('/tree')
      ? 'tree'
      : path.endsWith('/progress')
      ? 'progress'
      : path.endsWith('/history')
      ? 'history'
      : path.endsWith('/reviews')
      ? 'review'
      : 'subjects';

  /// Forgets the comment pages stored for the current account.
  Future<void> evictComments() async {
    final account = owner;
    if (account != null) await store.evictComments(account);
  }

  bool? _commentsOn;
  int _commentsEpoch = -1;
  DateTime _commentsAt = DateTime.fromMillisecondsSinceEpoch(0);
  Future<bool>? _commentsFlight;

  /// Whether the server currently serves comments (`GET community/status`).
  /// Only in memory, never in the cache. An error counts as "off" so the entry
  /// points stay hidden instead of leading to a broken screen (addendum API3);
  /// a "yes" is trusted for 5 minutes, a "no" or an error only for 30 seconds.
  Future<bool> commentsEnabled() {
    final known = _commentsOn;
    if (known != null && _commentsEpoch == epoch) {
      final ttl = known
          ? const Duration(minutes: 5)
          : const Duration(seconds: 30);
      if (DateTime.now().difference(_commentsAt) < ttl) {
        return Future.value(known);
      }
    }
    final running = _commentsFlight;
    if (running != null) return running;
    final e = epoch;
    final request = () async {
      var on = false;
      try {
        // Straight to the API: no cache, no telemetry, no local database.
        final account = owner;
        if (account == null) throw AccountChanged();
        final status = await api.request(account, 'community/status');
        on = status['comments'] == true;
      } catch (_) {
        on = false;
      }
      if (e == epoch) {
        final changed = _commentsOn != on;
        _commentsOn = on;
        _commentsEpoch = e;
        _commentsAt = DateTime.now();
        if (changed) _notify();
      }
      return on;
    }();
    _commentsFlight = request;
    return request.whenComplete(() {
      if (identical(_commentsFlight, request)) _commentsFlight = null;
    });
  }

  /// A comment route answered 404 COMMENTS_DISABLED: hide the entry points now.
  void markCommentsDisabled() {
    final changed = _commentsOn != false;
    _commentsOn = false;
    _commentsEpoch = epoch;
    _commentsAt = DateTime.now();
    if (changed) _notify();
  }

  Future<Json> prepare(String subject, String? topic, String mode) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    final e = epoch;
    void checkAccount() {
      if (e != epoch || owner != account) throw AccountChanged();
    }

    bool nonEmptyString(Object? value) => value is String && value.isNotEmpty;

    bool usableSlot(Object? value) {
      if (value is! Json ||
          !nonEmptyString(value['id']) ||
          value['question'] is! Json) {
        return false;
      }
      final question = value['question'] as Json;
      if (question['stem'] is! String || !nonEmptyString(question['format'])) {
        return false;
      }
      if (question['format'] != 'CE') {
        final options = question['options'];
        if (options is! List ||
            options.isEmpty ||
            options.any(
              (option) =>
                  option is! Json ||
                  !nonEmptyString(option['id']) ||
                  option['text'] is! String,
            )) {
          return false;
        }
      }
      final ack = value['ack'];
      return ack == null ||
          (ack is Json &&
              nonEmptyString(ack['event_id']) &&
              ack['correct'] is bool &&
              ack['explanation'] is String);
    }

    void validateSession(Json value, {String? expectedId}) {
      final slots = value['slots'];
      if (!nonEmptyString(value['id']) ||
          (expectedId != null && value['id'] != expectedId) ||
          value['subject_id'] != subject ||
          value['topic_revision_id'] != topic ||
          value['mode'] != mode ||
          !nonEmptyString(value['release_id']) ||
          slots is! List ||
          slots.isEmpty ||
          !slots.every(usableSlot)) {
        throw const ApiFailure(502, 'INVALID_RESPONSE');
      }
    }

    Future<bool> hasUnansweredSlot(Json session) async {
      for (final slot in (session['slots'] as List).cast<Json>()) {
        if (slot['ack'] != null) continue;
        final saved = await store.forSlot(account, slot['id']);
        checkAccount();
        if (saved == null) return true;
      }
      return false;
    }

    final sessions = await store.sessions(account);
    checkAccount();
    for (final session in sessions.reversed) {
      if (session['subject_id'] != subject ||
          session['topic_revision_id'] != topic ||
          session['mode'] != mode ||
          !await hasUnansweredSlot(session)) {
        continue;
      }
      Json fresh;
      try {
        fresh = await api.request(account, 'sessions/${session['id']}');
      } on ApiFailure catch (error) {
        checkAccount();
        if (!error.transient || error.code == 'INVALID_RESPONSE') rethrow;
        cachedOffline = true;
        return session;
      }
      checkAccount();
      validateSession(fresh, expectedId: session['id']);
      await store.cache(account, 'session/${session['id']}', fresh);
      checkAccount();
      cachedOffline = false;
      // Release IDs may differ after metadata-only edits. Check the server's
      // current evidence for every unacknowledged slot instead of discarding
      // compatible sessions, pending answers or immutable historical receipts.
      final outstanding = (fresh['slots'] as List).cast<Json>().where(
        (slot) => slot['ack'] == null,
      );
      if (outstanding.every((slot) => slot['current_evidence_valid'] == true) &&
          await hasUnansweredSlot(fresh)) {
        checkAccount();
        return fresh;
      }
    }
    final value = await api.request(
      account,
      'sessions',
      body: {'subject_id': subject, 'topic_revision_id': ?topic, 'mode': mode},
    );
    checkAccount();
    validateSession(value);
    await store.cache(account, 'session/${value['id']}', value);
    checkAccount();
    cachedOffline = false;
    return value;
  }

  Future<Json> answer(Json session, Json slot, Object answer) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    final e = epoch;
    final row = await store.enqueue(account, 'attempt', {
      'event_id': const Uuid().v4(),
      'session_id': session['id'],
      'slot_id': slot['id'],
      'answer': answer,
      'client_answered_at': DateTime.now().toUtc().toIso8601String(),
    }, slot: slot['id']);
    if (e != epoch) throw AccountChanged();
    await sync();
    return (await store.forSlot(account, slot['id'])) ?? row;
  }

  Future<void> readTheory(String subject, Json theory) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    await store.enqueue(account, 'theory', {
      'event_id': const Uuid().v4(),
      'subject_id': subject,
      'item_id': theory['item_id'],
      'revision_id': theory['revision_id'],
      'client_read_at': DateTime.now().toUtc().toIso8601String(),
    });
    await sync();
  }

  Future<Json> post(String path, Json body) async {
    final account = owner;
    final e = epoch;
    if (account == null) throw AccountChanged();
    final watch = Stopwatch()..start();
    try {
      final result = await api.request(account, path, body: body);
      if (e != epoch || owner != account) throw AccountChanged();
      _invalidateReads();
      await store.record(
        account,
        _section(path),
        'load',
        durationMs: watch.elapsedMilliseconds,
      );
      return result;
    } on ApiFailure catch (failure) {
      if (e == epoch && owner == account) {
        await store.record(
          account,
          _section(path),
          failure.code == 'TIMEOUT'
              ? 'timeout'
              : failure.transient
              ? 'network'
              : 'unexpected',
        );
      }
      rethrow;
    }
  }

  Future<Json> prepareExam(String subject) async {
    final account = owner;
    final e = epoch;
    if (account == null) throw AccountChanged();
    const fixture = bool.fromEnvironment('STUDY_EXAM_FIXTURE');
    final preset = fixture
        ? 'infra_training_v1'
        : 'cgu_2026_infra_objective_v1';
    final key = 'exam-start/$subject/$preset';
    final previous = await store.cached(account, key);
    Json body =
        previous ??
        {
          'event_id': const Uuid().v4(),
          'subject_id': subject,
          'preset': preset,
        };
    if (previous != null) {
      final old = await store.cached(account, 'exams/${previous['event_id']}');
      if (old?['finished_at'] != null ||
          (old != null &&
              DateTime.parse(
                old['deadline'],
              ).isBefore(DateTime.now().toUtc()))) {
        body = {
          'event_id': const Uuid().v4(),
          'subject_id': subject,
          'preset': preset,
        };
      }
    }
    if (e != epoch || owner != account) throw AccountChanged();
    await store.cache(account, key, body);
    if (e != epoch || owner != account) throw AccountChanged();
    final result = await post('exams', body);
    if (e != epoch) throw AccountChanged();
    result['server_offset_ms'] =
        DateTime.parse(result['server_now']).millisecondsSinceEpoch -
        DateTime.now().millisecondsSinceEpoch;
    await store.cache(account, 'exams/${result['id']}', result);
    return result;
  }

  Future<Json> answerExam(Json exam, Json slot, Object? answer) async {
    final account = owner;
    final e = epoch;
    if (account == null) throw AccountChanged();
    final existing = await store.forSlot(account, slot['id']);
    if (e != epoch || owner != account) throw AccountChanged();
    final expected = existing?['state'] == 'queued'
        ? existing!['event_id']
        : slot['event_id'] ??
              (existing?['state'] == 'acked' ? existing!['event_id'] : null);
    if (existing != null &&
        existing['body']['answer'] == answer &&
        (existing['state'] == 'queued' ||
            (existing['state'] == 'acked' &&
                expected == existing['event_id']))) {
      return existing;
    }
    final row = await store.enqueue(account, 'exam', {
      'event_id': const Uuid().v4(),
      'session_id': exam['id'],
      'slot_id': slot['id'],
      'answer': answer,
      'expected_event_id': expected,
    }, slot: slot['id']);
    if (e != epoch) throw AccountChanged();
    await sync();
    if (e != epoch || owner != account) throw AccountChanged();
    return (await store.forSlot(account, slot['id'])) ?? row;
  }

  Future<void> examFeedback(
    String session,
    String event,
    String classification,
  ) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    final feedbackEpoch = epoch;
    final row = await store.enqueue(account, 'exam_feedback', {
      'event_id': const Uuid().v4(),
      'session_id': session,
      'exam_answer_event_id': event,
      'classification': classification,
    });
    await sync();
    if (owner != account || epoch != feedbackEpoch) throw AccountChanged();
    final result = await store.forEvent(account, row['event_id']);
    if (result == null || result['state'] != 'acked') {
      throw StateError(
        result?['state'] == 'rejected'
            ? 'FEEDBACK_REJECTED'
            : 'FEEDBACK_PENDING',
      );
    }
  }

  Future<void> feedback(String event, String classification) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    await store.enqueue(account, 'feedback', {
      'event_id': const Uuid().v4(),
      'attempt_event_id': event,
      'classification': classification,
    });
    await sync();
  }

  Future<void> _loadPrefs() async {
    final account = owner;
    if (account == null) return;
    final e = epoch;
    final revision = _prefsRevision;
    StudyPrefs value;
    try {
      final saved = await store.prefs(account);
      value = StudyPrefs.fromJson(saved);
      if (saved == null && auth.studySetup != null) {
        value = value.copyWith(courseGroup: auth.studySetup!.group);
      }
    } catch (_) {
      value = const StudyPrefs();
    }
    if (e != epoch ||
        owner != account ||
        _disposed ||
        revision != _prefsRevision) {
      return;
    }
    prefs = value;
    _notify();
  }

  /// Updates this account's preferences; screens listen to the controller.
  Future<void> updatePrefs(StudyPrefs Function(StudyPrefs) change) async {
    final account = owner;
    if (account == null) return;
    final e = epoch;
    _prefsRevision++;
    prefs = change(prefs);
    _notify();
    try {
      await store.setPrefs(account, prefs.toJson());
    } catch (_) {
      /* Preferences are a convenience; the in-memory value still applies. */
    }
    // Another account may have loaded its own prefs meanwhile: leave them.
    if (e != epoch) return;
  }

  /// Server XP/ofensiva, never computed locally. A transient failure falls
  /// back to the last value with day rollover applied; anything else → null.
  Future<Activity?>? _activityFlight;
  ({int epoch, int version, DateTime at, Activity? value})? _activityLast;

  /// Coalesces concurrent callers and reuses a fresh answer for 2 s, so tabs
  /// kept alive in the shell do not multiply requests per accepted answer.
  Future<Activity?> activity() {
    final last = _activityLast;
    if (last != null &&
        last.epoch == epoch &&
        last.version == rewardsVersion &&
        DateTime.now().difference(last.at) < const Duration(seconds: 2)) {
      return Future.value(last.value);
    }
    final flight = _activityFlight;
    if (flight != null) return flight;
    final e = epoch, version = rewardsVersion;
    final request = _fetchActivity().then((value) {
      if (e == epoch) {
        _activityLast = (
          epoch: e,
          version: version,
          at: DateTime.now(),
          value: value,
        );
      }
      return value;
    });
    _activityFlight = request;
    return request.whenComplete(() {
      if (identical(_activityFlight, request)) _activityFlight = null;
    });
  }

  Future<Activity?> _fetchActivity() async {
    final account = owner;
    if (account == null) throw AccountChanged();
    final e = epoch;
    final watch = Stopwatch()..start();
    try {
      final value = await api.request(account, 'activity');
      if (e != epoch || owner != account) throw AccountChanged();
      final parsed = Activity.tryParse(value);
      if (parsed != null) {
        await store.cache(account, 'activity', {
          ...value,
          'fetched_at': DateTime.now().toUtc().toIso8601String(),
        });
      }
      if (e != epoch || owner != account) throw AccountChanged();
      try {
        await store.record(
          account,
          'subjects',
          'load',
          durationMs: watch.elapsedMilliseconds,
        );
      } catch (_) {
        /* Instrumentation cannot interrupt studying. */
      }
      if (e != epoch || owner != account) throw AccountChanged();
      return parsed;
    } on ApiFailure catch (error) {
      if (e != epoch || owner != account) throw AccountChanged();
      if (!error.transient) return null;
      final cached = Activity.tryParse(await store.cached(account, 'activity'));
      if (e != epoch || owner != account) throw AccountChanged();
      return cached?.asCachedOn(saoPauloDay());
    }
  }

  Future<void> sync() async {
    final account = owner;
    if (_disposed || account == null || syncing) return;
    final e = epoch;
    syncing = true;
    syncError = null;
    metricsError = null;
    var metricsPhase = false;
    _notify();
    try {
      for (final op in await store.pending(account)) {
        if (e != epoch) throw AccountChanged();
        try {
          final body = op['body'] as Json;
          final path = op['kind'] == 'exam_feedback'
              ? 'exams/${body['session_id']}/answers/${body['exam_answer_event_id']}/feedback'
              : op['kind'] == 'exam'
              ? 'exams/${body['session_id']}/answers'
              : op['kind'] == 'attempt'
              ? 'attempts'
              : op['kind'] == 'theory'
              ? 'theory-reads'
              : 'attempts/${body['attempt_event_id']}/feedback';
          final payload = op['kind'] == 'exam_feedback'
              ? <String, dynamic>{'classification': body['classification']}
              : op['kind'] == 'exam'
              ? <String, dynamic>{
                  'event_id': body['event_id'],
                  'slot_id': body['slot_id'],
                  'answer': body['answer'],
                  if (body.containsKey('expected_event_id'))
                    'expected_event_id': body['expected_event_id'],
                }
              : op['kind'] == 'feedback'
              ? <String, dynamic>{'classification': body['classification']}
              : body;
          final ack = await api.request(account, path, body: payload);
          if (e != epoch) throw AccountChanged();
          if (op['kind'] == 'attempt' &&
              (ack['correct'] is! bool || ack['explanation'] is! String)) {
            throw StateError('INVALID_ATTEMPT_ACK');
          }
          if ((op['kind'] == 'theory' || op['kind'] == 'exam') &&
              ack['accepted'] != true) {
            throw StateError('INVALID_THEORY_ACK');
          }
          if ((op['kind'] == 'feedback' || op['kind'] == 'exam_feedback') &&
              ack['classification'] != body['classification']) {
            throw StateError('INVALID_FEEDBACK_ACK');
          }
          if (const {'attempt', 'theory', 'exam'}.contains(op['kind'])) {
            rewardsVersion++;
            _invalidateReads();
          }
          await store.acknowledge(
            account,
            op['event_id'],
            ack,
            expectedAckEventId: op['kind'] == 'exam_feedback'
                ? body['exam_answer_event_id']
                : op['kind'] == 'feedback'
                ? body['attempt_event_id']
                : null,
          );
        } on ApiFailure catch (error) {
          if (error.status == 409 ||
              error.status == 400 ||
              error.status == 404) {
            await store.reject(account, op['event_id'], error.code);
            await store.record(account, 'sync', 'sync_conflict');
            continue;
          }
          rethrow;
        }
      }
      // Every answer above was acknowledged or rejected; only metrics remain.
      metricsPhase = true;
      await store.freezeTelemetry(account, platform);
      for (final batch in await store.telemetry(account)) {
        if (e != epoch) throw AccountChanged();
        final ack = await api.request(
          account,
          'telemetry/batches',
          body: batch,
        );
        if (e != epoch) throw AccountChanged();
        await store.ackTelemetry(account, batch, ack);
      }
      cachedOffline = false;
    } on AccountChanged {
      /* No new account may adopt another account's response. */
    } on ApiFailure catch (error) {
      if (e == epoch) {
        cachedOffline = error.transient;
        await report(
          'sync',
          error.code == 'TIMEOUT'
              ? 'timeout'
              : error.transient
              ? 'network'
              : 'unexpected',
        );
        if (metricsPhase && !error.transient && error.status != 401) {
          // A permanent metrics rejection: the answers are already sent.
          metricsError = error.code == 'TELEMETRY_DEVICE_LIMIT'
              ? 'Limite de 8 aparelhos atingido: as métricas deste aparelho estão pausadas.'
              : 'As métricas deste aparelho não puderam ser enviadas.';
        } else {
          syncError = error.status == 401
              ? 'Entre novamente para sincronizar.'
              : error.transient
              ? 'Sem conexão. Suas respostas continuam salvas.'
              : 'Não foi possível sincronizar agora. Suas respostas continuam salvas.';
        }
      }
    } catch (_) {
      if (e == epoch) {
        syncError = 'Não foi possível sincronizar. Tente novamente.';
      }
    } finally {
      syncing = false;
      _notify();
    }
  }

  Future<Json> history(String subject, {bool refresh = false}) async {
    final account = owner;
    if (account == null) throw AccountChanged();
    try {
      return await get('subjects/$subject/history', refresh: refresh);
    } on ApiFailure catch (error) {
      if (!error.transient) rethrow;
      final sessions = await store.sessions(account);
      final selected = {
        for (final session in sessions.where((s) => s['subject_id'] == subject))
          session['id']: session,
      };
      final rows = await store.history(account);
      final result = <Json>[];
      for (final row in rows) {
        final body = row['body'] as Json;
        final session = selected[body['session_id']];
        if (session != null && row['state'] == 'acked') {
          final slot = (session['slots'] as List).cast<Json>().firstWhere(
            (s) => s['id'] == body['slot_id'],
          );
          result.add({
            ...row['ack'] as Json,
            'stem': slot['question']['stem'],
            'question': slot['question'],
            'answer': body['answer'],
            'slot_id': slot['id'],
          });
        }
      }
      return {'attempts': result};
    }
  }

  Future<void> report(String section, String code, {int durationMs = 0}) async {
    final account = owner;
    if (account == null || _disposed) return;
    try {
      await store.record(account, section, code, durationMs: durationMs);
    } catch (_) {
      /* Instrumentation cannot interrupt studying. */
    }
  }

  Future<void> entered(String section) async {
    currentSection = section;
    final account = owner;
    if (account != null) await store.record(account, section, 'open');
  }

  void _notify() {
    if (!_disposed) {
      notifyListeners();
    }
  }

  @override
  void dispose() {
    _disposed = true;
    epoch++;
    _timer?.cancel();
    _reads.clear();
    _readFlights.clear();
    resumeSignal.dispose();
    auth.removeListener(_authChanged);
    super.dispose();
  }
}
