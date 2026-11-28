import 'dart:async';

import 'package:collection/collection.dart';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/config/app_config.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/services/supabase_service.dart';
import '../domain/home_state.dart';
import 'home_storage.dart';
import 'home_transport.dart';

typedef HomeScope = ({String key, String? subject});

final homeScopeProvider = Provider<HomeScope?>((ref) {
  final session = ref.watch(authProvider);
  final auth = session.valueOrNull;
  if (auth?.status == AuthStatus.loggedOut || session.hasError) return null;
  if (auth?.isVisitante == true) {
    return (key: '${AppConfig.supabaseUrl}:guest', subject: null);
  }
  final subject = _restoredSubject();
  return subject == null
      ? null
      : (key: '${AppConfig.supabaseUrl}:account:$subject', subject: subject);
});

String? _restoredSubject() {
  try {
    return SupabaseService.currentAuthUser?.id;
  } on AssertionError {
    // Widget fixtures can mount the planner without initializing Supabase.
    return null;
  }
}

final homeStorageProvider = Provider<HomeStorage>((_) => SqliteHomeStorage());
final homeTransportProvider = Provider<HomeTransport>(
  (_) => SupabaseHomeTransport(),
);

final homeControllerProvider = ChangeNotifierProvider.autoDispose
    .family<HomeController, HomeScope>((ref, scope) {
      final controller = HomeController(
        scope: scope,
        storage: ref.watch(homeStorageProvider),
        transport: ref.watch(homeTransportProvider),
      );
      if (scope.subject != null) {
        final subscription = Connectivity().onConnectivityChanged.listen((
          results,
        ) {
          if (results.any((result) => result != ConnectivityResult.none)) {
            unawaited(controller.refresh());
          }
        }, onError: (Object _) {});
        ref.onDispose(() => unawaited(subscription.cancel()));
      }
      unawaited(controller.start());
      return controller;
    });

class HomeController extends ChangeNotifier {
  HomeController({
    required this.scope,
    required this.storage,
    required this.transport,
  });

  final HomeScope scope;
  final HomeStorage storage;
  final HomeTransport transport;

  static const _stateKey = 'home-v1';
  Future<void> _localWrites = Future.value();
  Future<void>? _initializing;
  Future<void>? _refreshing;
  bool _disposed = false;
  bool _refreshRequested = false;

  HomeRecord? record;
  bool localError = false;
  bool syncError = false;
  HomeEdit? conflict;

  bool get _active =>
      !_disposed &&
      (scope.subject == null || transport.isActive(scope.subject!));

  Future<void> start() => _initializing ??= _load();

  Future<void> _load() async {
    try {
      final saved = await storage.read(scope.key, _stateKey);
      if (!_active) return;
      record = saved == null ? const HomeRecord() : HomeRecord.fromJson(saved);
      _notify();
      unawaited(refresh());
    } catch (_) {
      if (!_active) return;
      localError = true;
      _notify();
    }
  }

  Future<void> retry() async {
    if (localError) {
      _initializing = null;
      localError = false;
      _notify();
      await start();
    } else {
      await refresh();
    }
  }

  Future<T> _serial<T>(Future<T> Function() operation) {
    final result = _localWrites.then((_) => operation());
    _localWrites = result.then<void>(
      (_) {},
      onError: (Object _, StackTrace _) {},
    );
    return result;
  }

  Future<void> _write(HomeRecord next) async {
    if (!_active) return;
    await storage.write(scope.key, _stateKey, next.toJson());
    if (!_active) return;
    record = next;
    _notify();
  }

  Future<void> edit(HomeEdit intent) async {
    await start();
    await _serial(() async {
      final current = record;
      if (current == null || !_active) return;
      if (scope.subject == null) {
        final next = intent.apply(current.visible, force: true);
        if (next != null) await _write(HomeRecord(confirmed: next));
      } else {
        await _write(
          HomeRecord(
            confirmed: current.confirmed,
            pending: [...current.pending, intent],
          ),
        );
      }
    });
    unawaited(refresh());
  }

  Future<void> resolveConflict({required bool keepMine}) async {
    await _serial(() async {
      final current = record;
      final blocked = conflict;
      if (current == null || blocked == null || !_active) return;
      final forced = keepMine
          ? blocked.apply(current.confirmed, force: true)
          : null;
      final remaining = current.pending.where((edit) => edit.id != blocked.id);
      final rebased = forced == null
          ? null
          : _rebase(blocked, current.confirmed);
      conflict = null;
      await _write(
        HomeRecord(
          confirmed: current.confirmed,
          pending: [?rebased, ...remaining],
        ),
      );
    });
    unawaited(refresh());
  }

  bool get canKeepConflict =>
      record != null && conflict?.apply(record!.confirmed, force: true) != null;

  HomeEdit _rebase(HomeEdit edit, HomeSnapshot against) {
    final card = against.cards.firstWhereOrNull(
      (card) => card.id == edit.target,
    );
    final deadline = against.deadlines.firstWhereOrNull(
      (deadline) => deadline.id == edit.target,
    );
    final before = switch (edit.type) {
      'remove' => card?.toJson(),
      'reminder' => card?.settings['reminder'],
      'class_rule' => against.classRule,
      'deadline_patch' || 'deadline_delete' => deadline?.fields,
      _ => edit.before,
    };
    final after =
        edit.type == 'move' &&
            !against.cards.any((card) => card.id == edit.after)
        ? null
        : edit.after;
    return HomeEdit(edit.type, edit.target, before, after);
  }

  Future<void> refresh() async {
    if (!_active || scope.subject == null || record == null) return;
    if (_refreshing case final running?) {
      _refreshRequested = true;
      return running;
    }
    final running = _synchronize(scope.subject!);
    _refreshing = running;
    await running;
    _refreshing = null;
    if (_refreshRequested && _active) {
      _refreshRequested = false;
      await refresh();
    }
  }

  Future<void> _synchronize(String subject) async {
    try {
      // A bounded loop prevents a tight retry if another device is writing.
      for (var attempt = 0; attempt < 32 && _active; attempt++) {
        final known = record!;
        final remote = await transport.fetch(
          subject,
          known.pending.take(100).map((edit) => edit.id).toList(),
        );
        final current = await _serial(() async {
          if (!_active) return null;
          final latest = record!;
          if (remote.snapshot.revision < latest.confirmed.revision) {
            return latest;
          }
          final pending = latest.pending
              .where((edit) => !remote.acknowledged.contains(edit.id))
              .toList();
          final next = HomeRecord(confirmed: remote.snapshot, pending: pending);
          final recovered = syncError;
          syncError = false;
          if (remote.snapshot.revision != latest.confirmed.revision ||
              pending.length != latest.pending.length) {
            await _write(next);
          } else if (recovered) {
            _notify();
          }
          return next;
        });
        if (current == null || !_active) return;
        final intent = current.pending.firstOrNull;
        if (intent == null) {
          if (conflict != null) {
            conflict = null;
            _notify();
          }
          return;
        }
        final next = intent.apply(current.confirmed);
        if (next == null) {
          conflict = intent;
          _notify();
          return;
        }
        if (conflict != null) {
          conflict = null;
          _notify();
        }
        final changed = !const DeepCollectionEquality().equals(
          current.confirmed.toJson(),
          next.toJson(),
        );
        await transport.save(
          subject,
          current.confirmed.revision,
          intent,
          changed ? intent.changeFor(next) : {'type': 'noop'},
        );
      }
      if (_active) {
        syncError = true;
        _notify();
      }
    } catch (_) {
      if (!_active) return;
      syncError = true;
      _notify();
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
