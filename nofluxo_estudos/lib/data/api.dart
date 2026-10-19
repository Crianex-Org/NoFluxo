import 'dart:async';
import 'dart:convert';
import 'package:http/http.dart' as http;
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
    if (auth.account != owner || auth.token == null) throw AccountChanged();
    final token = auth.token!;
    final uri = baseUrl.resolve('/studies/$path');
    try {
      final response =
          await (body == null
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
      if (auth.account != owner) throw AccountChanged();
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
      throw const ApiFailure(0, 'TIMEOUT');
    } on http.ClientException {
      throw const ApiFailure(0, 'NETWORK');
    }
  }

  void close() => client.close();
}
