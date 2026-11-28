import 'dart:async';

import 'package:firebase_core/firebase_core.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../home/data/home_storage.dart';
import '../portal_config.dart';
import 'academic_sync.dart';
import 'portal_credentials.dart';
import 'portal_login.dart';

const _activeScopeKey = 'nofluxo.portal_push.active_scope.v1';
const _work = MethodChannel('br.unb.nofluxo/portal_work');

class PortalRefreshSignal {
  const PortalRefreshSignal(this.requestedAt);

  final DateTime requestedAt;

  static PortalRefreshSignal? parse(
    Map<String, dynamic> data,
    DateTime now, {
    bool hasAlert = false,
  }) {
    if (hasAlert || data['type'] != portalRefreshType || data['v'] != '1') {
      return null;
    }
    final timestamp = data['requested_at'];
    if (timestamp is! String) return null;
    final requestedAt = DateTime.tryParse(timestamp);
    if (requestedAt == null || !requestedAt.isUtc) return null;
    final age = now.difference(requestedAt);
    if (age > const Duration(hours: 4) || age < -const Duration(minutes: 5)) {
      return null;
    }
    return PortalRefreshSignal(requestedAt);
  }
}

final _preferences = SharedPreferencesAsync();
Future<void> _changes = Future<void>.value();
String? _liveScope;
AcademicSync Function()? _liveSync;
Future<void> setPortalPushScope(
  String? scope, {
  AcademicSync Function()? sync,
}) {
  if (!portalSilentPushEnabled) return Future<void>.value();
  _liveScope = scope;
  _liveSync = sync;
  return _changes = _changes.catchError((Object _) {}).then((_) async {
    if (_liveScope != scope) return;
    if (scope == null) {
      await _preferences.remove(_activeScopeKey);
    } else {
      await _preferences.setString(_activeScopeKey, scope);
    }
  });
}

void registerApplePortalHandler() {
  if (kIsWeb || defaultTargetPlatform != TargetPlatform.iOS) return;
  _work.setMethodCallHandler((call) async {
    if (!portalSilentPushEnabled || call.method != 'refresh') return false;
    final arguments = Map<String, dynamic>.from(call.arguments as Map);
    if (PortalRefreshSignal.parse(arguments, DateTime.now()) == null) {
      return false;
    }
    final budget = int.tryParse(arguments['budget_ms'] as String? ?? '');
    if (budget == null || budget < 1000 || budget > 22000) return false;
    _receipt('received');
    try {
      return await _runRefresh(limit: Duration(milliseconds: budget));
    } on Exception {
      _receipt('runtime_error');
      return false;
    }
  });
  unawaited(
    _work
        .invokeMethod<void>('ready', {
          'register_for_remote_notifications': portalSilentPushEnabled,
        })
        .catchError((Object _) {}),
  );
}

Future<void> initializePortalPush() async {
  if (kIsWeb || !portalSilentPushEnabled) return;
  try {
    final options = _firebaseOptions();
    if (Firebase.apps.isEmpty) {
      await Firebase.initializeApp(options: options);
    }
  } on Exception {
    _receipt('provider_unavailable');
  }
}

FirebaseOptions? _firebaseOptions() {
  const project = String.fromEnvironment('NOFLUXO_FIREBASE_PROJECT_ID');
  const sender = String.fromEnvironment('NOFLUXO_FIREBASE_SENDER_ID');
  const appId = String.fromEnvironment('NOFLUXO_FIREBASE_APP_ID');
  const apiKey = String.fromEnvironment('NOFLUXO_FIREBASE_API_KEY');
  if ([project, sender, appId, apiKey].any((value) => value.isEmpty)) {
    return null;
  }
  return FirebaseOptions(
    apiKey: apiKey,
    appId: appId,
    messagingSenderId: sender,
    projectId: project,
    iosBundleId: defaultTargetPlatform == TargetPlatform.iOS
        ? 'br.unb.nofluxo.noFluxoApp'
        : null,
  );
}

/// Invoked by the Android worker after its network constraint is satisfied.
Future<void> handlePortalWorker() async {
  var complete = false;
  try {
    final data = await _work.invokeMapMethod<String, dynamic>('signal');
    if (data != null &&
        PortalRefreshSignal.parse(data, DateTime.now()) != null) {
      await _runRefresh();
    }
    complete = true;
  } on Exception {
    _receipt('runtime_error');
  } finally {
    await _work.invokeMethod<void>('finished', complete);
  }
}

Future<bool> _runRefresh({Duration? limit}) async {
  if (!portalSilentPushEnabled) return false;
  await _changes;
  final key = await _preferences.getString(_activeScopeKey);
  if (key == null) {
    _receipt('no_scope');
    return false;
  }
  final live = _liveScope == key ? _liveSync?.call() : null;
  final sessions = {
    for (final portal in AcademicPortal.values) portal: PortalSession(portal),
  };
  final sync =
      live ??
      AcademicSync(
        scope: (key: key, subject: null),
        active: () => true,
        storage: SqliteHomeStorage(),
        vault: const PortalVault(),
        session: (portal) => sessions[portal]!,
        login: PortalLogin.new,
        guardScope: () async =>
            await _preferences.getString(_activeScopeKey) == key,
        nativeClaims: defaultTargetPlatform == TargetPlatform.android,
      );
  try {
    _receipt('started');
    var updated = false;
    await sync.refreshConnectedInBackground(
      limit: limit,
      report: (event) {
        if (event.endsWith('_updated')) updated = true;
        _receipt(event);
      },
    );
    _receipt('finished');
    return updated;
  } finally {
    if (live == null) sync.dispose();
  }
}

void _receipt(String event) {
  // Status codes only. Never log a registration token, scope or portal data.
  if (const bool.fromEnvironment('NOFLUXO_PORTAL_PUSH_RECEIPTS')) {
    debugPrint('NOFLUXO_PORTAL_PUSH $event');
  }
}
