import 'dart:convert';
import 'package:crypto/crypto.dart';
import 'package:sign_in_with_apple/sign_in_with_apple.dart';
import 'package:supabase_flutter/supabase_flutter.dart';

/// Native credentials stay in memory; neither codes nor tokens are logged.
class AppleIdentity {
  const AppleIdentity({
    required this.idToken,
    required this.nonce,
    required this.authorizationCode,
    required this.subject,
  });
  final String idToken, nonce, authorizationCode, subject;
}

Future<AppleIdentity?> requestNativeAppleIdentity() async {
  final nonce = Supabase.instance.client.auth.generateRawNonce();
  try {
    final credential = await SignInWithApple.getAppleIDCredential(
      scopes: [AppleIDAuthorizationScopes.email],
      nonce: sha256.convert(utf8.encode(nonce)).toString(),
    );
    final token = credential.identityToken;
    if (token == null || token.isEmpty) {
      throw const AuthException('Apple returned no identity token');
    }
    return AppleIdentity(
      idToken: token,
      nonce: nonce,
      authorizationCode: credential.authorizationCode,
      subject: credential.userIdentifier ?? '',
    );
  } on SignInWithAppleAuthorizationException catch (error) {
    if (error.code == AuthorizationErrorCode.canceled) return null;
    rethrow;
  }
}

Future<bool> appleCredentialAuthorized(String subject) async =>
    await SignInWithApple.getCredentialState(subject) ==
    CredentialState.authorized;
