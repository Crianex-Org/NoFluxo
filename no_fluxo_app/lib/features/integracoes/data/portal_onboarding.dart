import 'dart:convert';

import 'package:crypto/crypto.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../home/data/home_controller.dart';
import 'portal_credentials.dart';

final portalOnboardingProvider = AsyncNotifierProvider<PortalOnboarding, bool>(
  PortalOnboarding.new,
);

/// The setup decision belongs to one NoFluxo profile on this device.
class PortalOnboarding extends AsyncNotifier<bool> {
  static const _localTimeout = Duration(seconds: 2);

  @override
  Future<bool> build() async {
    final scope = ref.watch(homeScopeProvider);
    if (scope == null || scope.subject == null) return false;

    final vault = ref.watch(portalVaultProvider);
    try {
      final prefs = await SharedPreferences.getInstance().timeout(
        _localTimeout,
      );
      if (prefs.getBool(_key(scope)) == true) return false;

      // Existing installations with both portals already configured can
      // proceed without an extra setup screen.
      final connected = await Future.wait([
        for (final portal in AcademicPortal.values)
          vault.has(scope.key, portal),
      ]).timeout(_localTimeout);
      return connected.contains(false);
    } on Exception {
      return false; // Optional setup must not block entry.
    }
  }

  Future<void> finish(HomeScope scope) async {
    if (ref.read(homeScopeProvider) != scope || scope.subject == null) return;
    state = const AsyncData(false);
    try {
      final prefs = await SharedPreferences.getInstance().timeout(
        _localTimeout,
      );
      await prefs.setBool(_key(scope), true).timeout(_localTimeout);
    } on Exception {
      // The decision still applies for this session if local storage fails.
    }
  }

  String _key(HomeScope scope) {
    final account = sha256.convert(utf8.encode(scope.key));
    return 'nofluxo.portal-onboarding.v1.$account';
  }
}
