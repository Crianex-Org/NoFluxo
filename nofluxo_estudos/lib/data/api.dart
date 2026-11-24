import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'auth.dart';

typedef Json = Map<String, dynamic>;

class ApiFailure implements Exception {
  const ApiFailure(this.status, this.code);
  final int status;
  final String code;
  bool get transient => status == 0 || status >= 500 || status == 429;
  @override
  String toString() => 'ApiFailure($status, $code)';
}

class AccountChanged implements Exception {}

class StudyApi {
  StudyApi(this.baseUrl, this.auth, {http.Client? client})
    : client = client ?? http.Client();
  final Uri baseUrl;
  final AuthGateway auth;
  final http.Client client;
  Future<Json> request(String owner, String path, {Json? body}) async {
    void checkOwner() {
      if (auth.account != owner) throw AccountChanged();
    }

    checkOwner();
    final uri = baseUrl.resolve('/studies/$path');
    try {
      Future<String> credential({String? rejected}) async {
        try {
          final value = await auth.accessToken(rejectedToken: rejected);
          checkOwner();
          return value;
        } on AuthException catch (error) {
          checkOwner();
          throw ApiFailure(
            error is AuthRetryableFetchException ? 0 : 401,
            error is AuthRetryableFetchException
                ? 'NETWORK'
                : 'SESSION_EXPIRED',
          );
        }
      }

      Future<http.Response> send(String token) {
        checkOwner();
        return (body == null
                ? client.get(uri, headers: {'Authorization': 'Bearer $token'})
                : client.post(
                    uri,
                    headers: {
                      'Authorization': 'Bearer $token',
                      'Content-Type': 'application/json',
                    },
                    body: jsonEncode(body),
                  ))
            .timeout(const Duration(seconds: 12));
      }

      final token = await credential();
      var response = await send(token);
      checkOwner();
      // Auth middleware rejects before a mutation runs. Retry only that 401,
      // with the identical body/event id; never retry timeouts or server errors.
      if (response.statusCode == 401) {
        final renewed = await credential(rejected: token);
        response = await send(renewed);
        checkOwner();
      }
      Json decoded;
      try {
        final raw = jsonDecode(response.body);
        // A few routes answer with a bare array (community/blocks): keep the
        // `Json` contract by exposing it as `items`.
        decoded = raw is List
            ? <String, dynamic>{'items': raw}
            : (raw as Map).cast<String, dynamic>();
      } catch (_) {
        throw ApiFailure(
          response.statusCode >= 400 ? response.statusCode : 502,
          'INVALID_RESPONSE',
        );
      }
      if (response.statusCode >= 400) {
        throw ApiFailure(
          response.statusCode,
          decoded['code']?.toString() ??
              decoded['error']?.toString() ??
              'REQUEST_FAILED',
        );
      }
      return decoded;
    } on TimeoutException {
      checkOwner();
      throw const ApiFailure(0, 'TIMEOUT');
    } on http.ClientException {
      checkOwner();
      throw const ApiFailure(0, 'NETWORK');
    }
  }

  void close() => client.close();
}
