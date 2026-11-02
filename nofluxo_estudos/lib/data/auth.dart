import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'social_identity.dart';
import 'study_setup.dart';

enum RegistrationResult { signedIn, confirmationRequired }

abstract class AuthGateway extends ChangeNotifier {
  String? get account;
  String? get token;

  /// API callers must await readiness instead of reading a possibly expired JWT.
  /// [rejectedToken] requests recovery after a 401; a newer token is reused.
  Future<String> accessToken({String? rejectedToken}) async {
    final value = token;
    if (value == null) throw AuthSessionMissingException();
    return value;
  }

  String? get email;
  bool get supportsStudySetup => false;
  StudySetup? get studySetup => null;
  Future<void> saveStudySetup(StudySetup value) =>
      throw UnsupportedError('Study setup unavailable');
  Future<void> login(String email, String password);
  Future<RegistrationResult> register(String email, String password) =>
      throw UnsupportedError('Registration unavailable');
  bool get socialBusy => false;
  String? get socialError => null;
  bool get usesApple => false;
  String? get deletionProtocol => null;
  String? get deletionAccount => null;
  Future<void> rememberDeletion(String protocol) =>
      throw UnsupportedError('Deletion storage unavailable');
  Future<void> clearDeletionProtocol() async {}
  Future<void> signInWithGoogle() =>
      throw UnsupportedError('Google sign-in unavailable');
  Future<void> signInWithApple() =>
      throw UnsupportedError('Apple sign-in unavailable');
  Future<String?> reauthenticateApple(String expectedAccount) =>
      throw UnsupportedError('Apple reauthentication unavailable');
  void observeAppleRevocations() {}
  Future<void> closeForDeletion() => logout();
  Future<void> checkProviderCredential() async {}
  Future<void> logout();
}

class SecureAuthStorage extends LocalStorage {
  const SecureAuthStorage();
  static const _storage = FlutterSecureStorage();
  static const _key = 'nofluxo_studies_local_auth_v1';
  static const _deletionKey = 'nofluxo_studies_pending_deletion_v1';
  static Future<Map<String, String>?> pendingDeletion() async {
    final raw = await _storage.read(key: _deletionKey);
    if (raw == null) return null;
    try {
      final record = (jsonDecode(raw) as Map).cast<String, String>();
      if (!RegExp(r'^[a-fA-F0-9-]{36}$').hasMatch(record['protocol'] ?? '') ||
          !RegExp(r'^[a-fA-F0-9-]{36}$').hasMatch(record['owner'] ?? '')) {
        return null;
      }
      return record;
    } catch (_) {
      return null;
    }
  }

  static Future<void> setPendingDeletion(String? protocol, {String? owner}) =>
      protocol == null
      ? _storage.delete(key: _deletionKey)
      : _storage.write(
          key: _deletionKey,
          value: jsonEncode({'protocol': protocol, 'owner': owner}),
        );
  static Future<String?> authMethod(String owner) =>
      _storage.read(key: 'auth-method:$owner');
  static Future<void> setAuthMethod(String owner, String method) =>
      _storage.write(key: 'auth-method:$owner', value: method);
  static Future<void> clearAuthMethod(String owner) =>
      _storage.delete(key: 'auth-method:$owner');
  static Future<String?> pendingProvider() async {
    final method = await _storage.read(key: 'pending-provider-v1');
    if ({'google', 'apple'}.contains(method)) return method;
    // Preserve an in-progress Google callback from an earlier development build.
    return await _storage.read(key: 'pending-google-v1') == 'true'
        ? 'google'
        : null;
  }

  static Future<void> setPendingProvider(String? method) async {
    if (method != null && !{'google', 'apple'}.contains(method)) {
      throw const FormatException('Invalid pending provider');
    }
    if (method == null) {
      await _storage.delete(key: 'pending-provider-v1');
      await _storage.delete(key: 'pending-google-v1');
    } else {
      await _storage.write(key: 'pending-provider-v1', value: method);
    }
  }

  static Future<bool> pendingGoogle() async =>
      await pendingProvider() == 'google';
  static Future<void> setPendingGoogle(bool pending) =>
      setPendingProvider(pending ? 'google' : null);
  static Future<bool> socialReady(String account) async =>
      await _storage.read(key: 'social-ready:$account') == 'true';
  static Future<void> setSocialReady(String account) =>
      _storage.write(key: 'social-ready:$account', value: 'true');
  static Future<void> clearSocialReady(String account) =>
      _storage.delete(key: 'social-ready:$account');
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

/// OAuth's short-lived PKCE verifier shares the platform secure store, not preferences.
class SecurePkceStorage extends GotrueAsyncStorage {
  const SecurePkceStorage();
  static const _storage = FlutterSecureStorage();
  String _key(String key) => 'nofluxo_studies_pkce_v1/$key';
  @override
  Future<String?> getItem({required String key}) =>
      _storage.read(key: _key(key));
  @override
  Future<void> setItem({required String key, required String value}) =>
      _storage.write(key: _key(key), value: value);
  @override
  Future<void> removeItem({required String key}) =>
      _storage.delete(key: _key(key));
}

class SupabaseAuthGateway extends AuthGateway {
  SupabaseAuthGateway(
    this.client, {
    Future<bool> Function()? launchGoogle,
    Future<AppleIdentity?> Function()? requestApple,
    Future<void> Function(AppleIdentity, String)? completeApple,
    Future<void> Function(String)? verifyApple,
    bool restoredProfileReady = false,
    String? restoredMethod,
    bool pendingGoogle = false,
    String? pendingProvider,
    Map<String, String>? pendingDeletion,
  }) : _launchGoogle = launchGoogle,
       _requestApple = requestApple ?? requestNativeAppleIdentity,
       _completeApple = completeApple,
       _verifyApple = verifyApple {
    _deletionProtocol = pendingDeletion?['protocol'];
    _deletionAccount = pendingDeletion?['owner'];
    _subscription = client.auth.onAuthStateChange.listen(
      _onAuthState,
      onError: (Object _) {
        _socialError = 'Não foi possível concluir o login. Tente novamente.';
        _socialRequest = false;
        notifyListeners();
      },
    );
    final user = client.auth.currentUser;
    _observedAuthOwner = user?.id;
    _pendingProvider = {'google', 'apple'}.contains(pendingProvider)
        ? pendingProvider
        : (pendingGoogle ? 'google' : null);
    _sessionOwner = user?.id;
    _sessionMethod =
        _pendingProvider ??
        ({'email', 'google', 'apple'}.contains(restoredMethod)
            ? restoredMethod
            : null);
    // An OAuth callback may have created a new session during initialization.
    _readySocialUser = restoredProfileReady && _pendingProvider == null
        ? user?.id
        : null;
    if (user != null && _socialUser(user) && _readySocialUser != user.id) {
      _profilePending = true;
      unawaited(_completeSocial(user));
    }
  }
  static const googleRedirect =
      'com.crianex.nofluxoestudos.auth://login-callback';
  final SupabaseClient client;
  final Future<bool> Function()? _launchGoogle;
  final Future<AppleIdentity?> Function() _requestApple;
  final Future<void> Function(AppleIdentity, String)? _completeApple;
  final Future<void> Function(String)? _verifyApple;
  String? _sessionOwner, _sessionMethod;
  String? _pendingProvider;
  String _method(User user) {
    if (_sessionOwner == user.id && _sessionMethod != null) {
      return _sessionMethod!;
    }
    if (_pendingProvider != null) return _pendingProvider!;
    if (client.auth.currentSession?.providerToken != null) return 'google';
    return user.appMetadata['provider'] as String? ?? 'email';
  }

  String? _readySocialUser;
  String? _observedAuthOwner;
  int _identityGeneration = 0;
  String? _deletionProtocol;
  String? _deletionAccount;
  @override
  String? get deletionAccount => _deletionAccount;
  @override
  String? get deletionProtocol => _deletionProtocol;
  @override
  Future<void> rememberDeletion(String protocol) async {
    if (!RegExp(r'^[a-fA-F0-9-]{36}$').hasMatch(protocol)) {
      throw const FormatException('Invalid deletion protocol');
    }
    final owner = account;
    if (owner == null) throw const AuthException('Account required');
    await SecureAuthStorage.setPendingDeletion(protocol, owner: owner);
    _deletionAccount = owner;
    _deletionProtocol = protocol;
    _notify();
  }

  @override
  Future<void> clearDeletionProtocol() async {
    await SecureAuthStorage.setPendingDeletion(null);
    _deletionProtocol = null;
    _deletionAccount = null;
    _notify();
  }

  bool _registering = false,
      _profilePending = false,
      _profileFailed = false,
      _socialRequest = false;
  String? _socialError;
  Future<void>? _profileTask;
  String? _profileTaskOwner;
  int _profileEpoch = 0;
  late final StreamSubscription<AuthState> _subscription;
  bool _disposed = false, _observingApple = false;
  static const _appleChannel = MethodChannel(
    'com.crianex.nofluxoestudos/apple-session',
  );
  @override
  void observeAppleRevocations() {
    if (defaultTargetPlatform != TargetPlatform.iOS) return;
    _observingApple = true;
    _appleChannel.setMethodCallHandler((call) async {
      if (call.method == 'credentialRevoked') await appleCredentialRevoked();
    });
  }

  Future<void> appleCredentialRevoked() async {
    final user = client.auth.currentUser;
    if (user == null || _method(user) != 'apple') return;
    _profileFailed = true;
    _readySocialUser = null;
    _notify();
    try {
      await logout();
    } catch (_) {
      await const SecureAuthStorage().removePersistedSession();
    }
  }

  bool _socialUser(User user) => {'google', 'apple'}.contains(_method(user));
  void _notify() {
    if (!_disposed) notifyListeners();
  }

  void _onAuthState(AuthState state) {
    if (_observedAuthOwner != state.session?.user.id ||
        state.event == AuthChangeEvent.signedOut) {
      _observedAuthOwner = state.session?.user.id;
      _identityGeneration++;
    }
    if (_registering) return;
    final user = state.session?.user;
    if (user != null &&
        _socialUser(user) &&
        _readySocialUser != user.id &&
        {
          AuthChangeEvent.signedIn,
          AuthChangeEvent.initialSession,
        }.contains(state.event)) {
      _profilePending = true;
      _notify();
      unawaited(_completeSocial(user));
    } else {
      if (user == null && state.event == AuthChangeEvent.signedOut) {
        _readySocialUser = null;
        _profilePending = false;
        _socialRequest = false;
        _sessionOwner = null;
        _sessionMethod = null;
      }
      _notify();
    }
  }

  Future<void> _completeSocial(User user, {bool appleValidated = false}) {
    if (_profileTaskOwner == user.id && _profileTask != null) {
      return _profileTask!;
    }
    final generation = ++_profileEpoch;
    _profileTaskOwner = user.id;
    return _profileTask = _prepareSocial(user, generation, appleValidated)
        .whenComplete(() {
          if (generation == _profileEpoch) {
            _profileTask = null;
            _profileTaskOwner = null;
          }
        });
  }

  Future<void> _prepareSocial(
    User user,
    int generation,
    bool appleValidated,
  ) async {
    _profilePending = true;
    _profileFailed = false;
    try {
      if (_method(user) == 'apple' && !appleValidated) {
        if (_verifyApple == null) {
          throw const AuthException('Apple custody verification unavailable');
        }
        await _verifyApple(client.auth.currentSession!.accessToken);
      }
      await ensureSharedProfile(user);
      if (generation == _profileEpoch &&
          client.auth.currentUser?.id == user.id) {
        final method = _method(user);
        await SecureAuthStorage.setAuthMethod(user.id, method);
        await SecureAuthStorage.setSocialReady(user.id);
        _sessionOwner = user.id;
        _sessionMethod = method;
        _pendingProvider = null;
        await SecureAuthStorage.setPendingGoogle(false);
        _readySocialUser = user.id;
      }
      if (client.auth.currentUser?.id == user.id) _socialError = null;
    } catch (_) {
      if (client.auth.currentUser?.id == user.id) {
        _profileFailed = true;
        _socialError =
            'Seu acesso foi autenticado, mas não conseguimos concluir o perfil. Tente entrar novamente ou fale com contato@crianex.com.';
        try {
          await client.auth.signOut(scope: SignOutScope.local);
        } catch (_) {
          /* Keep access gated even if local cleanup fails. */
        }
      }
    } finally {
      if (generation == _profileEpoch) {
        _profilePending = false;
        _socialRequest = false;
        _notify();
      }
    }
  }

  /// Read before insert. Never replace an existing user's profile or account id.
  Future<void> ensureSharedProfile(User user) async {
    final existing = await client
        .from('users')
        .select('auth_id')
        .eq('auth_id', user.id)
        .maybeSingle();
    if (existing != null) return;
    final address = user.email;
    if (address == null || address.isEmpty) {
      throw const AuthException('Email is required');
    }
    final metadataName =
        user.userMetadata?['full_name'] ?? user.userMetadata?['name'];
    try {
      await client.from('users').insert({
        'auth_id': user.id,
        'email': address,
        'nome_completo':
            metadataName is String && metadataName.trim().isNotEmpty
            ? metadataName.trim()
            : address.split('@').first,
      });
    } on PostgrestException catch (error) {
      if (error.code != '23505') rethrow;
      final raced = await client
          .from('users')
          .select('auth_id')
          .eq('auth_id', user.id)
          .maybeSingle();
      if (raced == null) rethrow;
    }
  }

  @override
  bool get socialBusy => _socialRequest || _profilePending;
  @override
  String? get socialError => _socialError;
  @override
  bool get usesApple =>
      client.auth.currentUser?.identities?.any((i) => i.provider == 'apple') ??
      false;
  @override
  String? get account {
    final user = client.auth.currentUser;
    if (_profilePending ||
        _profileFailed ||
        _registering ||
        (user != null && _socialUser(user) && _readySocialUser != user.id)) {
      return null;
    }
    return user?.id;
  }

  @override
  String? get token =>
      account == null ? null : client.auth.currentSession?.accessToken;
  @override
  Future<String> accessToken({String? rejectedToken}) async {
    final expected = account;
    final generation = _identityGeneration;
    final session = client.auth.currentSession;
    if (expected == null || session == null) {
      throw AuthSessionMissingException();
    }
    final expiresAt = session.expiresAt;
    final expiring =
        expiresAt == null ||
        expiresAt <= DateTime.now().millisecondsSinceEpoch ~/ 1000 + 60;
    if (expiring || rejectedToken == session.accessToken) {
      // The SDK coalesces refreshes for the same refresh token, including its
      // lifecycle timer. Never rotate independently or clear storage offline.
      await client.auth.refreshSession().timeout(const Duration(seconds: 12));
    }
    if (_disposed || expected != account || generation != _identityGeneration) {
      throw AuthSessionMissingException();
    }
    final value = token;
    if (value == null) throw AuthSessionMissingException();
    return value;
  }

  @override
  String? get email => client.auth.currentUser?.email;
  @override
  bool get supportsStudySetup => true;
  @override
  StudySetup? get studySetup => account == null
      ? null
      : StudySetup.tryParse(
          client.auth.currentUser?.userMetadata?[StudySetup.metadataKey],
        );
  @override
  Future<void> saveStudySetup(StudySetup value) async {
    final expected = account;
    final generation = _identityGeneration;
    if (expected == null) throw const AuthException('Account required');
    // Supabase merges this metadata key; name, provider and consent survive.
    final response = await client.auth.updateUser(
      UserAttributes(data: {StudySetup.metadataKey: value.toJson()}),
    );
    if (account != expected ||
        response.user?.id != expected ||
        generation != _identityGeneration) {
      throw const AuthException('Account changed');
    }
    final saved = StudySetup.tryParse(
      response.user?.userMetadata?[StudySetup.metadataKey],
    );
    if (saved == null ||
        saved.group != value.group ||
        saved.subjectIds.length != value.subjectIds.length ||
        !saved.subjectIds.containsAll(value.subjectIds)) {
      throw const AuthException('Study setup not saved');
    }
    _notify();
  }

  @override
  Future<void> login(String email, String password) async {
    if (socialBusy) throw const AuthException('Sign-in already in progress');
    _profileFailed = false;
    _socialError = null;
    _registering = true;
    _pendingProvider = null;
    try {
      await SecureAuthStorage.setPendingGoogle(false);
      final result = await client.auth.signInWithPassword(
        email: email.trim(),
        password: password,
      );
      _sessionOwner = result.user?.id;
      _sessionMethod = 'email';
      if (result.user != null) {
        await SecureAuthStorage.setAuthMethod(result.user!.id, 'email');
      }
    } finally {
      _registering = false;
      _notify();
    }
  }

  @override
  Future<void> signInWithGoogle() async {
    if (socialBusy) return;
    _socialRequest = true;
    _socialError = null;
    _notify();
    try {
      _pendingProvider = 'google';
      await SecureAuthStorage.setPendingGoogle(true);
      final opened =
          await (_launchGoogle?.call() ??
              client.auth.signInWithOAuth(
                OAuthProvider.google,
                redirectTo: googleRedirect,
                authScreenLaunchMode: LaunchMode.externalApplication,
                queryParams: {'prompt': 'select_account'},
              ));
      if (!opened) throw const AuthException('Browser unavailable');
    } catch (_) {
      _pendingProvider = null;
      await SecureAuthStorage.setPendingGoogle(false);
      _socialError =
          'Não foi possível abrir o login do Google. Confira sua conexão e tente novamente.';
    } finally {
      _socialRequest = false;
      _notify();
    }
  }

  @override
  Future<void> signInWithApple() async {
    if (socialBusy) return;
    _socialRequest = true;
    _socialError = null;
    _notify();
    try {
      _pendingProvider = null;
      await SecureAuthStorage.setPendingGoogle(false);
      final credential = await _requestApple();
      if (credential == null) return;
      _pendingProvider = 'apple';
      await SecureAuthStorage.setPendingProvider('apple');
      // Suppress the SDK event until the shared profile is ready.
      _registering = true;
      final result = await client.auth.signInWithIdToken(
        provider: OAuthProvider.apple,
        idToken: credential.idToken,
        nonce: credential.nonce,
      );
      if (result.user == null || result.session == null) {
        throw const AuthException('Apple session unavailable');
      }
      _sessionOwner = result.user!.id;
      _sessionMethod = 'apple';
      if (_completeApple == null) {
        throw const AuthException('Apple token custody unavailable');
      }
      await _completeApple(credential, result.session!.accessToken);
      await _completeSocial(result.user!, appleValidated: true);
    } catch (_) {
      _profileFailed = true;
      _socialError =
          'Não foi possível concluir o login com a Apple. Tente novamente.';
      try {
        await client.auth.signOut(scope: SignOutScope.local);
      } catch (_) {
        /* Keep the failed session gated. */
      }
    } finally {
      _registering = false;
      _socialRequest = false;
      _notify();
    }
  }

  @override
  Future<String?> reauthenticateApple(String expectedAccount) async {
    if (account != expectedAccount || socialBusy) {
      throw const AuthException('Account changed');
    }
    _socialRequest = true;
    _notify();
    var exchangeStarted = false;
    try {
      final credential = await _requestApple();
      if (credential == null) return null;
      final expectedSubject = client.auth.currentUser?.identities
          ?.where((i) => i.provider == 'apple')
          .firstOrNull
          ?.identityData?['sub'];
      if (credential.subject.isEmpty || credential.subject != expectedSubject) {
        throw const AuthException('Account changed');
      }
      _pendingProvider = 'apple';
      await SecureAuthStorage.setPendingProvider('apple');
      _registering = true;
      exchangeStarted = true;
      final result = await client.auth.signInWithIdToken(
        provider: OAuthProvider.apple,
        idToken: credential.idToken,
        nonce: credential.nonce,
      );
      if (result.user?.id != expectedAccount) {
        await client.auth.signOut(scope: SignOutScope.local);
        throw const AuthException('Account changed');
      }
      _sessionOwner = result.user!.id;
      _sessionMethod = 'apple';
      if (_completeApple == null || result.session == null) {
        throw const AuthException('Apple token custody unavailable');
      }
      await _completeApple(credential, result.session!.accessToken);
      await SecureAuthStorage.setAuthMethod(result.user!.id, 'apple');
      _pendingProvider = null;
      await SecureAuthStorage.setPendingProvider(null);
      return credential.authorizationCode;
    } catch (_) {
      if (exchangeStarted) {
        // The SDK may have replaced the prior session before custody failed.
        _profileFailed = true;
        _readySocialUser = null;
        _notify();
        try {
          await logout();
        } catch (_) {
          /* Keep the replacement session gated if secure-store cleanup fails. */
        }
      }
      rethrow;
    } finally {
      _registering = false;
      _socialRequest = false;
      _notify();
    }
  }

  @override
  Future<RegistrationResult> register(String email, String password) async {
    if (socialBusy) throw const AuthException('Sign-in already in progress');
    _profileFailed = false;
    _registering = true;
    try {
      final result = await client.auth.signUp(
        email: email.trim(),
        password: password,
      );
      if (result.session == null) {
        return RegistrationResult.confirmationRequired;
      }
      // The website uses this same profile. Create it with the caller's session
      // and normal RLS; privileged credentials never enter the app.
      final user = result.user!;
      try {
        await client.from('users').insert({
          'auth_id': user.id,
          'email': user.email,
          'nome_completo': user.email!.split('@').first,
        });
      } catch (_) {
        // Auth creation is not rolled back by signing out. Tell the user how
        // to recover instead of claiming that no account was created.
        await client.auth.signOut(scope: SignOutScope.local);
        throw const RegistrationProfileException();
      }
      _sessionOwner = user.id;
      _sessionMethod = 'email';
      await SecureAuthStorage.setAuthMethod(user.id, 'email');
      return RegistrationResult.signedIn;
    } finally {
      _registering = false;
      notifyListeners();
    }
  }

  @override
  Future<void> checkProviderCredential() async {
    final user = client.auth.currentUser;
    if (defaultTargetPlatform != TargetPlatform.iOS ||
        (user == null || _method(user) != 'apple')) {
      return;
    }
    final subject = user.identities
        ?.where((i) => i.provider == 'apple')
        .firstOrNull
        ?.identityData?['sub'];
    if (subject is! String) return;
    try {
      final authorized = await appleCredentialAuthorized(subject);
      if (!authorized && client.auth.currentUser?.id == user.id) {
        await appleCredentialRevoked();
      }
    } catch (_) {
      /* Retain verified offline access when the OS cannot reach Apple. */
    }
  }

  @override
  Future<void> closeForDeletion() async {
    _profileFailed = true;
    _readySocialUser = null;
    _notify();
    try {
      await logout();
    } finally {
      await const SecureAuthStorage().removePersistedSession();
    }
  }

  @override
  Future<void> logout() async {
    final previous = client.auth.currentUser?.id;
    try {
      await client.auth
          .signOut(scope: SignOutScope.local)
          .timeout(const Duration(seconds: 8));
    } on AuthRetryableFetchException {
      if (client.auth.currentUser != null) rethrow;
    } on TimeoutException {
      if (client.auth.currentUser != null) rethrow;
    }
    if (previous != null) {
      await SecureAuthStorage.clearSocialReady(previous);
      await SecureAuthStorage.clearAuthMethod(previous);
    }
    _pendingProvider = null;
    await SecureAuthStorage.setPendingGoogle(false);
    await const SecureAuthStorage().removePersistedSession();
  }

  @override
  void dispose() {
    _disposed = true;
    if (_observingApple) _appleChannel.setMethodCallHandler(null);
    unawaited(_subscription.cancel());
    super.dispose();
  }
}

class RegistrationProfileException implements Exception {
  const RegistrationProfileException();
}

String registrationErrorMessage(Object error) {
  if (error is RegistrationProfileException) {
    return 'Seu acesso foi criado, mas não conseguimos concluir o perfil. '
        'Não crie outra conta. Fale com contato@crianex.com para concluir o cadastro.';
  }
  if (error is AuthException) {
    switch (error.code) {
      case 'user_already_exists':
      case 'email_exists':
        return 'Este email já tem uma conta. Volte para entrar ou recupere sua senha.';
      case 'over_email_send_rate_limit':
      case 'over_request_rate_limit':
        return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
      case 'weak_password':
        return 'Escolha uma senha mais forte e tente novamente.';
      case 'email_address_invalid':
        return 'Confira o endereço de email e tente novamente.';
      case 'signup_disabled':
        return 'O cadastro está temporariamente indisponível. Tente novamente mais tarde.';
    }
  }
  return 'Não foi possível concluir o cadastro. Confira sua conexão e tente novamente.';
}
