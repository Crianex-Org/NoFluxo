import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../domain/optativas_planejadas.dart';

/// Persistência das optativas planejadas, com chave por usuário+curso.
///
/// Local (SharedPreferences) de propósito, e não em
/// `dados_users.fluxograma_atual`: o upload de histórico (site e app)
/// reescreve aquele JSON do zero, então uma chave extra seria descartada no
/// próximo envio — e a visão genérica de visitante nem tem linha em
/// `dados_users` para gravar. O site nem persiste (só memória); aqui a
/// escolha sobrevive ao fechamento do app.
class OptativasPlanejadasRepository {
  /// Chave por usuário+curso: logout/login não mistura planejamentos e o
  /// mesmo aluno pode planejar cursos diferentes ao explorar matrizes.
  static String chaveDe({int? idUser, required int idCurso}) =>
      'fluxograma_optativas_planejadas_v1_${idUser ?? 'anon'}_$idCurso';

  Future<List<OptativaPlanejada>> carregar({
    int? idUser,
    required int idCurso,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    return decodificarOptativasPlanejadas(
      prefs.getString(chaveDe(idUser: idUser, idCurso: idCurso)),
    );
  }

  Future<void> salvar({
    int? idUser,
    required int idCurso,
    required List<OptativaPlanejada> planejadas,
  }) async {
    final prefs = await SharedPreferences.getInstance();
    final chave = chaveDe(idUser: idUser, idCurso: idCurso);
    if (planejadas.isEmpty) {
      await prefs.remove(chave);
      return;
    }
    await prefs.setString(chave, codificarOptativasPlanejadas(planejadas));
  }
}

/// Repositório das optativas planejadas (override em testes com um fake).
final optativasPlanejadasRepositoryProvider =
    Provider<OptativasPlanejadasRepository>(
      (ref) => OptativasPlanejadasRepository(),
    );
