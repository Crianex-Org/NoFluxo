import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:timezone/timezone.dart' as tz;

import '../../../core/services/local_notifications.dart';
import '../../../core/services/auth_service.dart';
import '../../integracoes/data/academic_record.dart';
import '../../integracoes/data/academic_sync.dart';
import '../../integracoes/portal_config.dart';
import '../domain/home_reminders.dart';
import '../domain/home_state.dart';
import 'home_controller.dart';
import 'home_sources.dart';
import 'home_storage.dart';

final homeDeviceRemindersProvider = ChangeNotifierProvider.autoDispose
    .family<HomeDeviceReminders, HomeScope>((ref, scope) {
      final settings = HomeDeviceReminders(
        scope,
        ref.read(homeStorageProvider),
        ref.read(localNotificationsProvider),
      );
      unawaited(settings.load());
      return settings;
    });

class HomeDeviceReminders extends ChangeNotifier {
  HomeDeviceReminders(this.scope, this.storage, this.notifications);

  final HomeScope scope;
  final HomeStorage storage;
  final LocalNotifications notifications;
  Set<String>? enabled;
  int? previousClassLead;
  bool _disposed = false;
  Future<void> _writes = Future.value();

  Future<void> load() async {
    try {
      final value = await storage.read(scope.key, 'reminders-device-v1');
      if (_disposed) return;
      enabled = (value?['enabled'] as List? ?? const []).cast<String>().toSet();
      notifyListeners();
      try {
        final prefs = await SharedPreferences.getInstance();
        final minutes = prefs.getInt('grade_notif_antecedencia_min');
        if (!_disposed &&
            prefs.getBool('grade_notif_ativas') == true &&
            const [10, 30, 60].contains(minutes)) {
          previousClassLead = minutes;
          notifyListeners();
        }
      } catch (_) {
        // Older preferences are only offered when they can be read.
      }
    } catch (_) {
      // Preserve the native schedule if device preferences are unavailable.
    }
  }

  Future<bool> setEnabled(String id, bool value) {
    final write = _writes.then((_) async {
      if (enabled == null || _disposed) return false;
      if (value && !await notifications.requestPermission()) return false;
      if (_disposed) return false;
      final next = {...enabled!};
      value ? next.add(id) : next.remove(id);
      await storage.write(scope.key, 'reminders-device-v1', {
        'enabled': next.toList(),
      });
      if (_disposed) return false;
      enabled = next;
      notifyListeners();
      return true;
    });
    _writes = write.then<void>((_) {}, onError: (Object _, StackTrace _) {});
    return write;
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}

final homeDeviceZoneProvider = StateProvider<tz.Location?>((_) => null);

final homeReminderClockProvider = StateProvider<int>((_) => 0);

final homeNotificationSchedulerProvider = Provider<HomeNotificationScheduler>(
  (ref) => HomeNotificationScheduler(
    ref.read(homeStorageProvider),
    ref.read(localNotificationsProvider),
  ),
);

final homeReminderRuntimeProvider = Provider<void>((ref) {
  final scope = ref.watch(homeScopeProvider);
  final session = ref.watch(authProvider);
  ref.watch(homeReminderClockProvider);
  final deviceZone = ref.watch(homeDeviceZoneProvider);
  final scheduler = ref.read(homeNotificationSchedulerProvider);
  if (scope == null) {
    if (!session.isLoading) scheduler.reconcile(null, const []);
    return;
  }
  final controller = ref.watch(homeControllerProvider(scope));
  final sources = ref.watch(homeSourcesProvider(scope));
  final enabled = ref.watch(homeDeviceRemindersProvider(scope)).enabled;
  final academic = portalIntegrationsEnabled
      ? ref.watch(academicSyncProvider(scope))
      : null;
  final snapshot = controller.record?.visible;
  if (snapshot == null ||
      enabled == null ||
      !sources.loaded ||
      (academic != null && !academic.loaded)) {
    scheduler.retainOnly(scope.key);
    return;
  }
  scheduler.reconcile(
    scope.key,
    homeReminderRequests(
      snapshot: snapshot,
      enabled: enabled,
      now: DateTime.now(),
      grade: sources.grade,
      gradeUpdated: sources.gradeUpdated,
      unread: sources.unread,
      noticesUpdated: sources.noticesUpdated,
      deviceZone: deviceZone,
      gradeChangedAt: academic?.gradeChange,
      courseNoticesUpdated: academic?.updated(AcademicKind.announcement),
      courseNoticesUnread: academic?.unread ?? 0,
      portalDeadlines: academic?.records(AcademicKind.deadline) ?? const [],
      calendar: academic?.records(AcademicKind.calendar) ?? const [],
    ),
  );
});

class HomeNotificationScheduler {
  HomeNotificationScheduler(this.storage, this.notifications);

  final HomeStorage storage;
  final LocalNotifications notifications;
  Future<void> _serial = Future.value();
  int _generation = 0;
  String? _fingerprint;

  static const _installation = 'installation';
  static const _ledgerKey = 'planner-notifications-v1';

  void invalidateReadback() => _fingerprint = null;

  void retainOnly(String owner) => _submit(owner, null);
  void reconcile(String? owner, List<ReminderRequest> desired) =>
      _submit(owner, desired);

  void _submit(String? owner, List<ReminderRequest>? desired) {
    final fingerprint = '$owner/$desired';
    if (fingerprint == _fingerprint) return;
    _fingerprint = fingerprint;
    final generation = ++_generation;
    _serial = _serial.then((_) async {
      if (generation != _generation) return;
      try {
        await _apply(owner, desired, generation);
      } catch (error) {
        if (generation == _generation) _fingerprint = null;
        debugPrint('Lembretes do planejador: $error');
      }
    });
  }

  Future<void> _apply(
    String? owner,
    List<ReminderRequest>? desired,
    int generation,
  ) async {
    final stored = await storage.read(_installation, _ledgerKey) ?? const {};
    final current = Json.from(stored['ids'] as Map? ?? const {});
    if (generation != _generation) return;
    await notifications.initialize();
    final plugin = notifications.plugin;
    final native = await plugin.pendingNotificationRequests();
    if (generation != _generation) return;

    // Older builds left weekly requests without a payload or owner. Identify
    // only their exact title/body pattern before the first cutover.
    if (stored['legacy_cleared'] != true) {
      for (final item in native) {
        if (generation != _generation) return;
        if (item.payload == null &&
            item.id % 8 == 0 &&
            RegExp(
              r'^\S+ começa em (10|30|60) min$',
            ).hasMatch(item.title ?? '') &&
            RegExp(r' · \d\d:\d\d–\d\d:\d\d · ').hasMatch(item.body ?? '')) {
          await plugin.cancel(id: item.id);
        }
      }
    }

    final sameOwner = owner != null && stored['owner'] == owner;
    final next = sameOwner && desired == null
        ? Json.from(current)
        : <String, dynamic>{};
    final reserved = current.values.cast<int>().toSet();
    final pending = native.map((item) => item.id).toSet();
    final retired = (stored['retired'] as List? ?? const [])
        .cast<int>()
        .toSet();
    reserved.addAll(retired);
    reserved.addAll(pending);
    var nextId = 0x40000000;
    for (final item in desired ?? const <ReminderRequest>[]) {
      final existing = sameOwner ? current[item.key] as int? : null;
      if (existing != null) {
        next[item.key] = existing;
      } else {
        while (reserved.contains(nextId)) {
          nextId++;
        }
        next[item.key] = nextId;
        reserved.add(nextId++);
      }
    }
    retired.addAll(
      current.values.cast<int>().where((id) => !next.containsValue(id)),
    );
    if (generation != _generation) return;
    await storage.write(_installation, _ledgerKey, {
      'owner': owner,
      'ids': next,
      'retired': retired.toList(),
      'legacy_cleared': true,
    });
    for (final id in retired) {
      if (generation != _generation) return;
      await plugin.cancel(id: id);
    }
    for (final item in desired ?? const <ReminderRequest>[]) {
      if (generation != _generation) return;
      final id = next[item.key] as int;
      if (pending.contains(id) || !item.when.isAfter(DateTime.now())) continue;
      await plugin.zonedSchedule(
        id: id,
        title: item.title,
        body: 'Abra o NoFluxo para ver os detalhes.',
        scheduledDate: item.when is tz.TZDateTime
            ? item.when as tz.TZDateTime
            : tz.TZDateTime.from(item.when, tz.UTC),
        matchDateTimeComponents: switch (item.repeat) {
          ReminderRepeat.once => null,
          ReminderRepeat.daily => DateTimeComponents.time,
          ReminderRepeat.weekly => DateTimeComponents.dayOfWeekAndTime,
        },
        notificationDetails: const NotificationDetails(
          android: AndroidNotificationDetails('planejador', 'Planejador'),
          iOS: DarwinNotificationDetails(),
        ),
        payload: jsonEncode({'owner': owner, 'route': item.route}),
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
      );
    }
    if (generation != _generation) return;
    await storage.write(_installation, _ledgerKey, {
      'owner': owner,
      'ids': next,
      'legacy_cleared': true,
    });
  }
}
