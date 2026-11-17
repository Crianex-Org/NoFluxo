import 'dart:convert';
import 'package:http/http.dart' as http;
import 'auth.dart';

class AccountDeletionFailure implements Exception {
  const AccountDeletionFailure(this.code);
  final String code;
}

class AccountDeletionApi {
  AccountDeletionApi(this.baseUrl, this.auth, this.client);
  final Uri baseUrl;
  final AuthGateway auth;
  final http.Client client;
  Future<Map<String, dynamic>> _request(
    String path, {
    String? owner,
    Map<String, dynamic>? body,
  }) async {
    if (owner != null && (auth.account != owner || auth.token == null)) {
      throw const AccountDeletionFailure('CONTA_DIFERENTE');
    }
    final headers = {
      'Content-Type': 'application/json',
      if (owner != null) 'Authorization': 'Bearer ${auth.token}',
    };
    final uri = baseUrl.resolve('/conta/$path');
    final response =
        await (body == null
                ? client.get(uri, headers: headers)
                : client.post(uri, headers: headers, body: jsonEncode(body)))
            .timeout(const Duration(seconds: 90));
    final value = (jsonDecode(response.body) as Map).cast<String, dynamic>();
    if (response.statusCode >= 400) {
      throw AccountDeletionFailure(value['codigo']?.toString() ?? 'UNKNOWN');
    }
    return value;
  }

  Future<Map<String, dynamic>> summary(String owner) =>
      _request('exclusao-resumo', owner: owner);
  Future<Map<String, dynamic>> delete(String owner, String protocol) =>
      _request(
        'excluir',
        owner: owner,
        body: {
          'pedido_id': protocol,
          'user_id_esperado': owner,
          'confirmacao': 'EXCLUIR',
        },
      );
  Future<Map<String, dynamic>> status(String protocol) =>
      _request('exclusao-status', body: {'pedido_id': protocol});
}

String deletionErrorMessage(Object error) {
  if (error is AccountDeletionFailure) {
    switch (error.code) {
      case 'CONTA_ADMIN':
      case 'CONTA_COM_AUTORIA_EDITORIAL':
        return 'Esta conta precisa de atendimento para exclusão. Fale com contato@crianex.com.';
      case 'CONTA_DIFERENTE':
        return 'A conta mudou. Volte e confira qual conta deseja excluir.';
      case 'REAUTENTICACAO_NECESSARIA':
        return 'Confirme sua identidade novamente e tente outra vez.';
      case 'EXCLUSAO_INDISPONIVEL':
      case 'APPLE_REVOGACAO_INDISPONIVEL':
        return 'A exclusão está temporariamente indisponível. Tente novamente ou fale com contato@crianex.com.';
      case 'NADA_APAGADO':
        return 'A solicitação não teve efeito. Seus dados foram preservados. Tente novamente mais tarde.';
    }
  }
  return 'Não foi possível confirmar a situação. Verifique a conexão e tente novamente.';
}
