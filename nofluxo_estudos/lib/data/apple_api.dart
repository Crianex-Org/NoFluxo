import 'dart:convert';
import 'package:http/http.dart' as http;
import 'social_identity.dart';

/// Provider tokens never enter URLs or logs. Only the short-lived code leaves the native adapter.
class AppleAccountApi {
  AppleAccountApi(this.baseUrl, this.client);
  final Uri baseUrl;
  final http.Client client;
  Future<void> _post(
    String path,
    String token,
    Map<String, String> body,
  ) async {
    final response = await client
        .post(
          baseUrl.resolve('/conta/$path'),
          headers: {
            'Authorization': 'Bearer $token',
            'Content-Type': 'application/json',
          },
          body: jsonEncode(body),
        )
        .timeout(const Duration(seconds: 45));
    if (response.statusCode != 200) throw StateError('APPLE_AUTH_UNAVAILABLE');
  }

  Future<void> complete(AppleIdentity identity, String token) => _post(
    'apple-vincular',
    token,
    {'authorization_code': identity.authorizationCode},
  );
  Future<void> verify(String token) => _post('apple-validar', token, {});
}
