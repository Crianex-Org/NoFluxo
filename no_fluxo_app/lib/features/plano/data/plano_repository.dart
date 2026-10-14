/// Repositório do Plano de Formatura.
///
/// - Geração: `POST /planejamento/gerar-plano` no backend Express (Motor 2),
///   autenticado, com o mesmo body que o site manda
///   (`plano-formatura.service.ts`).
/// - Preferências: `dados_users.preferencias_plano` no Supabase, o mesmo
///   campo do site. A gravação mescla os campos do app no JSON existente.
library;

import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/services/api_client.dart';
import '../../../core/services/supabase_service.dart';
import '../../../core/utils/json_utils.dart';
import '../domain/plano_formatura.dart';

/// Erro já com mensagem para exibir.
class PlanoException implements Exception {
  final String mensagem;
  const PlanoException(this.mensagem);

  @override
  String toString() => 'PlanoException: $mensagem';
}

abstract class PlanoRepository {
  Future<PlanoFormatura> gerarPlano({
    required String curriculoCompleto,
    required List<String> codigosConcluidos,
    required int semestreAtual,
    required PreferenciasPlano preferencias,
  });

  Future<PreferenciasPlano> carregarPreferencias(int idUser);

  Future<void> salvarPreferencias(int idUser, PreferenciasPlano preferencias);
}

class BackendPlanoRepository implements PlanoRepository {
  final ApiClient _api;

  /// O Motor 2 pode estimar dificuldade com IA na primeira vez de uma
  /// matéria; 60 s cobre esse caso sem deixar a tela presa para sempre.
  final Duration timeout;

  const BackendPlanoRepository(
    this._api, {
    this.timeout = const Duration(seconds: 60),
  });

  @override
  Future<PlanoFormatura> gerarPlano({
    required String curriculoCompleto,
    required List<String> codigosConcluidos,
    required int semestreAtual,
    required PreferenciasPlano preferencias,
  }) async {
    try {
      final json = await _api
          .postJson('/planejamento/gerar-plano', {
            'curriculo_completo': curriculoCompleto,
            'codigos_concluidos': codigosConcluidos,
            'semestre_atual': semestreAtual < 1 ? 1 : semestreAtual,
            'preferencias': {
              'limiteCreditos': preferencias.limiteCreditos,
              'objetivo': preferencias.objetivo.valorApi,
              'trabalha': preferencias.trabalha,
            },
            'restricoes': {'adiar': preferencias.adiar, 'priorizar': []},
          }, autenticado: true)
          .timeout(timeout);
      final mapa = asMapOrNull(json);
      if (mapa == null) {
        throw const PlanoException('O servidor devolveu um plano inválido.');
      }
      return PlanoFormatura.fromJson(mapa);
    } on TimeoutException {
      throw const PlanoException(
        'O plano está demorando para ser gerado. Tente de novo em instantes.',
      );
    } on ApiException catch (e) {
      throw PlanoException(
        e.statusCode == 401 || e.statusCode == 403
            ? 'Entre na sua conta de novo para gerar o plano.'
            : 'Não foi possível gerar o plano agora (erro ${e.statusCode}).',
      );
    }
  }

  @override
  Future<PreferenciasPlano> carregarPreferencias(int idUser) async {
    try {
      final row = await SupabaseService.client
          .from('dados_users')
          .select('preferencias_plano')
          .eq('id_user', idUser)
          .maybeSingle();
      return PreferenciasPlano.fromJson(
        asMapOrNull(row?['preferencias_plano']),
      );
    } catch (_) {
      return const PreferenciasPlano();
    }
  }

  @override
  Future<void> salvarPreferencias(
    int idUser,
    PreferenciasPlano preferencias,
  ) async {
    final row = await SupabaseService.client
        .from('dados_users')
        .select('preferencias_plano')
        .eq('id_user', idUser)
        .maybeSingle();
    final existente = asMapOrNull(row?['preferencias_plano']);
    await SupabaseService.client.from('dados_users').upsert({
      'id_user': idUser,
      'preferencias_plano': preferencias.mesclarEm(existente),
    }, onConflict: 'id_user');
  }
}

final planoRepositoryProvider = Provider<PlanoRepository>(
  (ref) => BackendPlanoRepository(ref.watch(apiClientProvider)),
);
