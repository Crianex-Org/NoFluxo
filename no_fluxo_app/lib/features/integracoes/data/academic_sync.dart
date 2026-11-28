import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../home/data/home_controller.dart';
import '../../home/data/home_storage.dart';
import '../portal_config.dart';
import 'academic_record.dart';
import 'portal_credentials.dart';
import 'portal_login.dart';
import 'unb_calendar.dart';

final portalSessionProvider = Provider.family<PortalSession, AcademicPortal>((
  ref,
  portal,
) {
  ref.watch(homeScopeProvider.select((scope) => scope?.key));
  final session = PortalSession(portal);
  ref.onDispose(session.clear);
  return session;
});

final academicSyncProvider = ChangeNotifierProvider.autoDispose
    .family<AcademicSync, HomeScope>((ref, scope) {
      final sync = AcademicSync(
        scope: scope,
        active: () => ref.read(homeScopeProvider) == scope,
        storage: ref.watch(homeStorageProvider),
        vault: ref.watch(portalVaultProvider),
        session: (portal) => ref.read(portalSessionProvider(portal)),
        login: ref.read(portalLoginProvider),
        nativeClaims:
            portalSilentPushEnabled &&
            defaultTargetPlatform == TargetPlatform.android,
      );
      unawaited(sync.start());
      return sync;
    });

class AcademicSync extends ChangeNotifier {
  AcademicSync({
    required this.scope,
    required this.active,
    required this.storage,
    required this.vault,
    required this.session,
    required this.login,
    this.guardScope,
    this.nativeClaims = false,
  });

  final HomeScope scope;
  final Future<bool> Function()? guardScope;
  final bool nativeClaims;
  final bool Function() active;
  final HomeStorage storage;
  final PortalVault vault;
  final PortalSession Function(AcademicPortal) session;
  final PortalLogin Function() login;

  final _snapshots = <AcademicPortal, _PortalSnapshot>{};
  final _connected = <AcademicPortal>{};
  final _attempts = <AcademicPortal, PortalLogin>{};
  final _results = <AcademicPortal, PortalLoginResult>{};
  final _missing = <AcademicPortal, Set<AcademicKind>>{};
  final _lastAttempt = <AcademicPortal, DateTime>{};
  final _epochs = <AcademicPortal, int>{};
  final _writes = <AcademicPortal, Future<void>>{};
  List<AcademicRecord> _calendar = const [];
  DateTime? _calendarAt;
  bool _calendarBusy = false;
  bool calendarFailed = false;
  Future<void>? _initializing;
  bool loaded = false;
  bool _disposed = false;

  bool get _active => !_disposed && active();
  bool get busy => _attempts.isNotEmpty || _calendarBusy;
  bool connected(AcademicPortal portal) => _connected.contains(portal);
  bool get anyConnected => _connected.isNotEmpty;
  bool isSyncing(AcademicPortal portal) => _attempts.containsKey(portal);
  PortalLoginResult? status(AcademicPortal portal) => _results[portal];

  List<AcademicRecord> records(AcademicKind kind) {
    final records = [
      if (kind == AcademicKind.calendar) ..._calendar,
      for (final snapshot in _snapshots.values) ...?snapshot.groups[kind],
    ];
    if (kind != AcademicKind.grade) return records;

    final attendance = this.records(AcademicKind.attendance);
    final unmatched = {for (final row in attendance) row.key: row};
    return [
      for (final grade in records)
        _withAttendance(grade, attendance, unmatched),
      ...unmatched.values,
    ];
  }

  AcademicRecord _withAttendance(
    AcademicRecord grade,
    List<AcademicRecord> attendance,
    Map<String, AcademicRecord> unmatched,
  ) {
    final matches = attendance
        .where(
          (row) =>
              row.source == grade.source &&
              row.code == grade.code &&
              row.term == grade.term &&
              (grade.section == null ||
                  grade.section!.isEmpty ||
                  grade.section == row.section),
        )
        .toList();
    if (matches.length != 1) return grade;
    final row = matches.single;
    unmatched.remove(row.key);
    return grade.withClassAttendance(row);
  }

  DateTime? updated(AcademicKind kind) {
    DateTime? latest = kind == AcademicKind.calendar ? _calendarAt : null;
    for (final snapshot in _snapshots.values) {
      final times = [
        snapshot.updated[kind],
        if (kind == AcademicKind.grade)
          snapshot.updated[AcademicKind.attendance],
      ];
      for (final time in times.whereType<DateTime>()) {
        if (latest == null || time.isAfter(latest)) latest = time;
      }
    }
    return latest;
  }

  bool incomplete(AcademicKind kind) {
    if (kind == AcademicKind.calendar) return calendarFailed;
    return _connected.any((portal) {
      if (kind == AcademicKind.deadline && portal == AcademicPortal.sigaa) {
        return false;
      }
      if (kind == AcademicKind.enrolledClass &&
          portal == AcademicPortal.aprender3) {
        return false;
      }
      final missing = _missing[portal];
      return missing?.contains(kind) == true ||
          (portal == AcademicPortal.sigaa &&
              kind == AcademicKind.grade &&
              missing?.contains(AcademicKind.attendance) == true);
    });
  }

  DateTime? get gradeChange {
    DateTime? latest;
    for (final snapshot in _snapshots.values) {
      final time = snapshot.gradeChange;
      if (time != null && (latest == null || time.isAfter(latest))) {
        latest = time;
      }
    }
    return latest;
  }

  bool isUnread(AcademicRecord notice) => _snapshots.values.any(
    (snapshot) =>
        snapshot.groups[AcademicKind.announcement]?.any(
          (item) => item.key == notice.key && !snapshot.read.contains(item.key),
        ) ==
        true,
  );

  int get unread => records(AcademicKind.announcement).where(isUnread).length;

  Future<void> start() => _initializing ??= _load();

  Future<void> _load() async {
    await Future.wait([
      for (final portal in AcademicPortal.values) _loadPortal(portal),
      _loadCalendar(),
    ]);
    if (!_active) return;
    loaded = true;
    notifyListeners();
  }

  Future<void> _loadPortal(AcademicPortal portal) async {
    try {
      if (!await vault.has(scope.key, portal) || !_active) return;
      _connected.add(portal);
      final raw = await vault.readSnapshot(scope.key, portal);
      if (_active && raw != null) {
        _snapshots[portal] = _PortalSnapshot.fromJson(
          jsonDecode(raw) as Map<String, dynamic>,
        );
      }
    } on Exception {
      // A protected storage read failure leaves the source available to retry.
    }
  }

  Future<void> _loadCalendar() async {
    try {
      final value = await storage.read(scope.key, 'unb-calendar-v1');
      if (!_active || value == null) return;
      _calendar = _records(value['items'] as List);
      _calendarAt = DateTime.tryParse(value['at'] as String);
    } on Exception {
      // Public data can be fetched again.
    }
  }

  Future<void> refresh({bool force = false}) async {
    await start();
    if (!_active) return;
    await Future.wait([
      for (final portal in AcademicPortal.values)
        refreshPortal(portal, force: force),
      refreshCalendar(force: force),
    ]);
  }

  Future<void> resume() async {
    await start();
    if (nativeClaims && _active) {
      for (final portal in AcademicPortal.values) {
        if (_connected.contains(portal) && !_attempts.containsKey(portal)) {
          await _serialized(portal, () => _readLatest(portal));
        }
      }
      if (_active) notifyListeners();
    }
    await refresh();
  }

  Future<void> _readLatest(AcademicPortal portal) async {
    try {
      final raw = await vault.readSnapshot(scope.key, portal);
      if (raw == null || !_active) return;
      final cached = _PortalSnapshot.fromJson(
        jsonDecode(raw) as Map<String, dynamic>,
      );
      final previous = _snapshots[portal];
      if (previous == null || !cached.checked.isBefore(previous.checked)) {
        _snapshots[portal] = cached;
      }
    } on Exception {
      // Preserve the last valid in-memory snapshot.
    }
  }

  Future<void> refreshConnectedInBackground({
    Duration? limit,
    required void Function(String) report,
  }) async {
    final elapsed = Stopwatch()..start();
    await start();
    final remaining = limit == null ? null : limit - elapsed.elapsed;
    if (remaining != null && remaining <= Duration.zero) {
      report('budget_exhausted');
      return;
    }
    await Future.wait([
      for (final portal in AcademicPortal.values)
        refreshPortal(portal, budget: remaining, report: report),
    ]);
  }

  Future<void> updateCredentials(
    AcademicPortal portal,
    PortalCredentials? credentials,
  ) async {
    await start();
    if (!_active) return;
    final epoch = (_epochs[portal] ?? 0) + 1;
    _epochs[portal] = epoch;
    _attempts.remove(portal)?.cancel();
    session(portal).clear();
    _snapshots.remove(portal);
    _missing.remove(portal);
    _results.remove(portal);
    _lastAttempt.remove(portal);
    _connected.remove(portal);
    notifyListeners();
    try {
      await _serialized(portal, () async {
        if (credentials == null) {
          await vault.remove(scope.key, portal);
        } else {
          await vault.save(scope.key, portal, credentials);
        }
        await vault.removeSnapshot(scope.key, portal);
      });
    } finally {
      if (_active && _epochs[portal] == epoch) {
        if (await vault.has(scope.key, portal) &&
            _active &&
            _epochs[portal] == epoch) {
          _connected.add(portal);
        }
        if (_active && _epochs[portal] == epoch) notifyListeners();
      }
    }
  }

  Future<void> refreshPortal(
    AcademicPortal portal, {
    bool force = false,
    Duration? budget,
    void Function(String)? report,
  }) async {
    void receipt(String status) => report?.call('${portal.name}_$status');
    await start();
    if (!_active || (await guardScope?.call()) == false) return;
    if (!_connected.contains(portal) || _attempts.containsKey(portal)) {
      receipt('skipped');
      return;
    }
    final epoch = _epochs[portal];
    final attempt = login();
    _attempts[portal] = attempt;
    bool current() => _active && _epochs[portal] == epoch;
    String? claim;
    int? lease;
    try {
      if (nativeClaims) {
        claim = await vault.claimRefresh(scope.key, portal);
        if (claim == null || !current()) {
          receipt('skipped');
          return;
        }
        await _readLatest(portal);
      }
      if (!current() || (await guardScope?.call()) == false) return;
      final now = DateTime.now();
      final last = _lastAttempt[portal];
      final snapshot = _snapshots[portal];
      if (!force &&
          (_results[portal] == PortalLoginResult.rejected ||
              (last != null &&
                  now.difference(last) < const Duration(minutes: 15)) ||
              (snapshot != null &&
                  now.difference(snapshot.checked) <
                      const Duration(hours: 20)))) {
        receipt('fresh_or_throttled');
        return;
      }
      _lastAttempt[portal] = now;
      notifyListeners();
      if (budget == null) lease = await vault.beginTest();
      if (!current()) return;
      receipt('reading');
      final read = attempt.read(portal, () async {
        if (!current() || (await guardScope?.call()) == false) return null;
        return vault.read(scope.key, portal);
      }, session: session(portal));
      final result = await (budget == null
          ? read
          : read.timeout(
              budget,
              onTimeout: () {
                attempt.cancel();
                return const PortalReadResult(PortalLoginResult.timedOut, {});
              },
            ));
      if (!current() || (await guardScope?.call()) == false) return;
      _results[portal] = result.login;
      _missing[portal] = {
        ...result.partial,
        for (final kind in AcademicKind.values)
          if (!result.groups.containsKey(kind)) kind,
      };
      if (result.groups.isEmpty) {
        receipt(result.login.name);
        return;
      }
      await _serialized(portal, () async {
        if (!current() || (await guardScope?.call()) == false) return;
        await _readLatest(portal);
        if (!current() || (await guardScope?.call()) == false) return;
        final next = (_snapshots[portal] ?? _PortalSnapshot()).merge(
          result.groups,
        );
        final payload = jsonEncode(next.toJson());
        if (claim case final version?) {
          if (!await vault.replaceSnapshotIfCurrent(
            scope.key,
            portal,
            version,
            payload,
          )) {
            receipt('superseded');
            return;
          }
        } else {
          await vault.writeSnapshot(scope.key, portal, payload);
        }
        if (current()) {
          _snapshots[portal] = next;
          receipt('updated');
        }
      });
    } on Exception {
      if (current()) _results[portal] = PortalLoginResult.localError;
      receipt('local_error');
    } finally {
      attempt.cancel();
      if (_attempts[portal] == attempt) _attempts.remove(portal);
      try {
        if (claim != null) await vault.releaseRefresh(scope.key, portal);
        if (lease != null) await vault.endTest(lease);
      } on Exception {
        // The OS may already have released the worker or the foreground lease.
      }
      if (_active) notifyListeners();
    }
  }

  Future<void> refreshCalendar({bool force = false}) async {
    await start();
    final at = _calendarAt;
    if (!_active ||
        _calendarBusy ||
        (!force &&
            at != null &&
            DateTime.now().difference(at) < const Duration(hours: 24))) {
      return;
    }
    _calendarBusy = true;
    notifyListeners();
    try {
      final result = await const UnbCalendar().read().timeout(
        const Duration(seconds: 25),
      );
      if (!_active) return;
      final now = DateTime.now();
      final data = {
        for (final row in _calendar) row.key: row,
        for (final row in result) row.key: row,
      };
      final cutoff = now.subtract(const Duration(days: 400));
      final items = data.values
          .where((row) => row.date?.isAfter(cutoff) == true)
          .toList();
      await storage.write(scope.key, 'unb-calendar-v1', {
        'at': now.toIso8601String(),
        'items': items.map((row) => row.toJson()).toList(),
      });
      if (!_active) return;
      _calendar = items;
      _calendarAt = now;
      calendarFailed = false;
    } on Exception {
      calendarFailed = true;
    } finally {
      _calendarBusy = false;
      if (_active) notifyListeners();
    }
  }

  Future<void> markRead(AcademicRecord notice) async {
    if (!_active || !isUnread(notice)) return;
    final portal = AcademicPortal.values.firstWhere(
      (portal) => portal.label == notice.source,
    );
    final epoch = _epochs[portal];
    await _serialized(portal, () async {
      if (nativeClaims) await _readLatest(portal);
      final snapshot = _snapshots[portal];
      if (!_active || epoch != _epochs[portal] || snapshot == null) return;
      final next = snapshot.withRead(notice.key);
      await vault.writeSnapshot(scope.key, portal, jsonEncode(next.toJson()));
      if (!_active || epoch != _epochs[portal]) return;
      _snapshots[portal] = next;
      notifyListeners();
    });
  }

  Future<void> _serialized(
    AcademicPortal portal,
    Future<void> Function() action,
  ) {
    final write = (_writes[portal] ?? Future<void>.value()).then(
      (_) => action(),
    );
    _writes[portal] = write.then<void>(
      (_) {},
      onError: (Object _, StackTrace _) {},
    );
    return write;
  }

  @override
  void dispose() {
    _disposed = true;
    for (final attempt in _attempts.values) {
      attempt.cancel();
    }
    super.dispose();
  }
}

List<AcademicRecord> _records(List values) => values
    .map((row) => AcademicRecord.fromJson(row as Map<String, dynamic>))
    .toList();

class _PortalSnapshot {
  _PortalSnapshot({
    DateTime? checked,
    this.groups = const {},
    this.updated = const {},
    this.read = const {},
    this.gradeChange,
  }) : checked = checked ?? DateTime.fromMillisecondsSinceEpoch(0);

  final DateTime checked;
  final Map<AcademicKind, List<AcademicRecord>> groups;
  final Map<AcademicKind, DateTime> updated;
  final Set<String> read;
  final DateTime? gradeChange;

  _PortalSnapshot merge(Map<AcademicKind, List<AcademicRecord>> incoming) {
    final now = DateTime.now();
    final changed = [AcademicKind.grade, AcademicKind.attendance].any((kind) {
      final oldRows = groups[kind];
      final newRows = incoming[kind];
      if (oldRows == null || newRows == null) return false;
      final previous = {for (final item in oldRows) item.key: item};
      return newRows.any((item) {
        final old = previous[item.key];
        return (item.grade != null || item.absences != null) &&
            (item.grade != old?.grade || item.absences != old?.absences);
      });
    });
    final oldNotices = groups[AcademicKind.announcement];
    final newNotices = incoming[AcademicKind.announcement];
    final nextRead = {
      ...read,
      if (oldNotices == null && newNotices != null)
        ...newNotices.map((item) => item.key),
    };
    final nextGroups = {...groups};
    for (final entry in incoming.entries) {
      // Preserve state for historical grades and an incomplete course scan.
      // The current calendar response owns the window of upcoming deadlines.
      final old = entry.key == AcademicKind.deadline ? null : groups[entry.key];
      nextGroups[entry.key] = {
        for (final row in old ?? const <AcademicRecord>[]) row.key: row,
        for (final row in entry.value) row.key: row,
      }.values.toList();
    }
    return _PortalSnapshot(
      checked: now,
      groups: nextGroups,
      updated: {...updated, for (final key in incoming.keys) key: now},
      read: nextRead,
      gradeChange: changed ? now : gradeChange,
    );
  }

  _PortalSnapshot withRead(String key) => _PortalSnapshot(
    checked: checked,
    groups: groups,
    updated: updated,
    gradeChange: gradeChange,
    read: {...read, key},
  );

  Map<String, dynamic> toJson() => {
    'at': checked.toIso8601String(),
    'groups': {
      for (final item in groups.entries)
        item.key.name: item.value.map((row) => row.toJson()).toList(),
    },
    'updated': {
      for (final item in updated.entries)
        item.key.name: item.value.toIso8601String(),
    },
    'read': read.toList(),
    'gradeChange': ?gradeChange?.toIso8601String(),
  };

  factory _PortalSnapshot.fromJson(Map<String, dynamic> data) =>
      _PortalSnapshot(
        checked: DateTime.parse(data['at'] as String),
        groups: {
          for (final item in (data['groups'] as Map).entries)
            AcademicKind.values.byName(item.key as String): _records(
              item.value as List,
            ),
        },
        updated: {
          for (final item in (data['updated'] as Map).entries)
            AcademicKind.values.byName(item.key as String): DateTime.parse(
              item.value as String,
            ),
        },
        read: (data['read'] as List).cast<String>().toSet(),
        gradeChange: DateTime.tryParse(data['gradeChange'] as String? ?? ''),
      );
}
