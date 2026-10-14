/// Repositório do Assistente IA (chat "Darcy") — fala com o backend Express.
///
/// Contrato (chat_controller.ts): `POST /chat/send` com o access token do
/// Supabase no header e body `{message, curriculoCompleto?}` → `{reply}`.
/// O histórico da conversa vive NO SERVIDOR (sessão keyed pelo token) — o
/// app manda só a mensagem nova, nunca o histórico.
///
/// Streaming: avaliado e descartado por ora. O único SSE do backend
/// (`POST /assistente/analyze-sabia-stream`) é de OUTRO fluxo — análise de
/// interesse por matéria, sem autenticação, sem SupabaseSession (não
/// persiste histórico) e com resposta em outro formato (ranking de
/// disciplinas, não o reply com marcadores). Adotá-lo aqui quebraria o
/// diferencial do app. Se um dia existir um `/chat/send-stream` (SSE
/// autenticado sobre o orquestrador + sessão), aí sim migrar este POST.
library;

import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/services/api_client.dart';
import '../../../core/utils/json_utils.dart';
import '../domain/cota_darcy.dart';

/// Erro do assistente já com mensagem amigável para exibir no chat.
class AssistenteException implements Exception {
  final String mensagem;

  const AssistenteException(this.mensagem);

  @override
  String toString() => 'AssistenteException: $mensagem';
}

/// A cota diária acabou (429 `COTA_DIARIA`).
class CotaEsgotadaException extends AssistenteException {
  final CotaDarcy? cota;
  const CotaEsgotadaException(super.mensagem, this.cota);
}

/// Envia mensagens ao orquestrador de chat do backend.
class AssistenteRepository {
  final ApiClient _api;

  /// Última cota conhecida (rodinha do chat). Atualizada a cada resposta,
  /// pelo 429 e por [carregarCota].
  final ValueNotifier<CotaDarcy?> cota = ValueNotifier(null);

  /// A resposta envolve LLM + tools no servidor — bem mais lenta que uma
  /// rota comum, daí o teto explícito de 90s.
  final Duration timeout;

  AssistenteRepository(this._api, {this.timeout = const Duration(seconds: 90)});

  /// Estado da cota ao abrir o chat (não consome pergunta). Falha → null.
  Future<CotaDarcy?> carregarCota() async {
    try {
      final json = await _api
          .getJson('/assistente/cota', autenticado: true)
          .timeout(const Duration(seconds: 15));
      final atual = CotaDarcy.fromJson(asMapOrNull(json)?['cota']);
      if (atual != null) cota.value = atual;
      return atual;
    } catch (_) {
      return null;
    }
  }

  /// Manda [mensagem] ao Darcy e devolve o reply (texto com marcadores —
  /// ver `domain/reply_parser.dart`).
  ///
  /// [curriculoCompleto] é a matriz curricular do aluno
  /// (`dados.matrizCurricular`), quando existir — dá contexto ao orquestrador.
  Future<String> enviarMensagem(
    String mensagem, {
    String? curriculoCompleto,
  }) async {
    final curriculo = curriculoCompleto?.trim() ?? '';
    try {
      final json = await _api
          .postJson('/chat/send', {
            'message': mensagem,
            if (curriculo.isNotEmpty) 'curriculoCompleto': curriculo,
          }, autenticado: true)
          .timeout(timeout);

      final novaCota = CotaDarcy.fromJson(asMapOrNull(json)?['cota']);
      if (novaCota != null) cota.value = novaCota;
      final reply = json is Map ? json['reply'] : null;
      if (reply is! String || reply.trim().isEmpty) {
        throw const AssistenteException(
          'O assistente respondeu em um formato inesperado. Tente de novo.',
        );
      }
      return reply;
    } on AssistenteException {
      rethrow;
    } on TimeoutException {
      throw const AssistenteException(
        'O assistente demorou demais para responder. Tente de novo.',
      );
    } on ApiException catch (e) {
      if (e.statusCode == 429) {
        final corpo = _corpoJson(e);
        final esgotada = CotaDarcy.fromJson(corpo?['cota']);
        if (esgotada != null) cota.value = esgotada;
        throw CotaEsgotadaException(
          (corpo?['error'] as String?) ??
              'Você usou suas perguntas de hoje. O limite renova à meia-noite.',
          esgotada,
        );
      }
      throw AssistenteException(_mensagemDeErro(e));
    } catch (_) {
      throw const AssistenteException(
        'Não foi possível conectar ao assistente. Verifique sua conexão.',
      );
    }
  }

  Map<String, dynamic>? _corpoJson(ApiException e) {
    try {
      return asMapOrNull(jsonDecode(e.message));
    } on FormatException {
      return null;
    }
  }

  /// Erros da API (`{"error": ...}`) → mensagem exibível no chat.
  String _mensagemDeErro(ApiException e) {
    switch (e.statusCode) {
      case 401:
        return 'Sua sessão expirou. Entre de novo para conversar com o Darcy.';
      case 503:
        return 'O assistente está indisponível no momento. Tente mais tarde.';
    }
    // 400/500: usa o campo `error` do corpo quando houver.
    try {
      final corpo = jsonDecode(e.message);
      final erro = corpo is Map ? corpo['error'] : null;
      if (erro is String && erro.trim().isNotEmpty) return erro;
    } on FormatException {
      // Corpo não-JSON: cai na mensagem genérica.
    }
    return 'O assistente encontrou um erro. Tente de novo.';
  }
}

/// Repositório do assistente, com o [ApiClient] compartilhado do app.
final assistenteRepositoryProvider = Provider<AssistenteRepository>((ref) {
  return AssistenteRepository(ref.watch(apiClientProvider));
});
