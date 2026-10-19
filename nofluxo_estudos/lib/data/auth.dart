import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

abstract class AuthGateway extends ChangeNotifier {
  String? get account;
  String? get token;
  String? get email;
  Future<void> login(String email, String password);
  Future<void> logout();
}

class SecureAuthStorage extends LocalStorage {
  const SecureAuthStorage();
  static const _storage = FlutterSecureStorage();
  static const _key = 'nofluxo_studies_local_auth_v1';
  @override
  Future<void> initialize() async {}
  @override
  Future<bool> hasAccessToken() => _storage.containsKey(key: _key);
  @override
  Future<String?> accessToken() => _storage.read(key: _key);
  @override
  Future<void> persistSession(String value) =>
      _storage.write(key: _key, value: value);
  @override
  Future<void> removePersistedSession() => _storage.delete(key: _key);
}

class SupabaseAuthGateway extends AuthGateway {
  SupabaseAuthGateway(this.client) {
    _subscription = client.auth.onAuthStateChange.listen(
      (_) => notifyListeners(),
      onError: (Object _) {
        notifyListeners();
      },
    );
  }
  final SupabaseClient client;
  late final StreamSubscription<AuthState> _subscription;
  @override
  String? get account => client.auth.currentUser?.id;
  @override
  String? get email => client.auth.currentUser?.email;
  @override
  String? get token => client.auth.currentSession?.accessToken;
  @override
  Future<void> login(String email, String password) async {
    await client.auth.signInWithPassword(
      email: email.trim(),
      password: password,
    );
  }

  @override
  Future<void> logout() async {
    try {
      await client.auth
          .signOut(scope: SignOutScope.local)
          .timeout(const Duration(seconds: 8));
    } on AuthRetryableFetchException {
      if (client.auth.currentUser != null) rethrow;
    } on TimeoutException {
      if (client.auth.currentUser != null) rethrow;
    }
    await const SecureAuthStorage().removePersistedSession();
  }

  @override
  void dispose() {
    unawaited(_subscription.cancel());
    super.dispose();
  }
}
