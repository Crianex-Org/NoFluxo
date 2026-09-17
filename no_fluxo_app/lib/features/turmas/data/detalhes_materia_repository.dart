import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/services/supabase_service.dart';
import '../../../core/utils/json_utils.dart';
import '../domain/expressao_logica.dart';

/// Linha da RPC `get_pre_requisitos_materia`.
class PreRequisitoDetalheModel {
  final int idPreRequisito;
  final String? expressaoOriginal;

  /// JSONB cru — formatos legado e recursivo (ver domain/expressao_logica.dart).
  final dynamic expressaoLogica;
  final String? codigoRequisito;
  final String? nomeRequisito;

  PreRequisitoDetalheModel({
    required this.idPreRequisito,
    this.expressaoOriginal,
    this.expressaoLogica,
    this.codigoRequisito,
    this.nomeRequisito,
  });

  factory PreRequisitoDetalheModel.fromJson(Map<String, dynamic> json) {
    return PreRequisitoDetalheModel(
      idPreRequisito: parseIntOr(json['id_pre_requisito']),
      expressaoOriginal: parseStringOrNull(json['expressao_original']),
      expressaoLogica: json['expressao_logica'],
      codigoRequisito: parseStringOrNull(json['codigo_requisito']),
      nomeRequisito: parseStringOrNull(json['nome_requisito']),
    );
  }

  /// Códigos citados na expressão lógica (para os chips).
  List<String> get codigosDaExpressao =>
      codigosDaExpressaoLogica(expressaoLogica);
}

/// Linha da RPC `get_equivalencias_materia`.
class EquivalenciaDetalheModel {
  final int idEquivalencia;
  final String? curriculo;
  final String? expressaoOriginal;

  /// JSONB cru — formatos legado e recursivo (ver domain/expressao_logica.dart).
  final dynamic expressaoLogica;

  EquivalenciaDetalheModel({
    required this.idEquivalencia,
    this.curriculo,
    this.expressaoOriginal,
    this.expressaoLogica,
  });

  factory EquivalenciaDetalheModel.fromJson(Map<String, dynamic> json) {
    return EquivalenciaDetalheModel(
      idEquivalencia: parseIntOr(json['id_equivalencia']),
      curriculo: parseStringOrNull(json['curriculo']),
      expressaoOriginal: parseStringOrNull(json['expressao_original']),
      expressaoLogica: json['expressao_logica'],
    );
  }

  /// Códigos citados na expressão lógica (para os chips).
  List<String> get codigosDaExpressao =>
      codigosDaExpressaoLogica(expressaoLogica);
}

/// Pré-requisitos e equivalências de uma matéria + nomes das matérias citadas
/// nas expressões (para os chips "código · nome", como na busca de
/// disciplinas do site).
class DetalhesMateriaModel {
  final List<PreRequisitoDetalheModel> preRequisitos;
  final List<EquivalenciaDetalheModel> equivalencias;

  /// Nome por código (chave em maiúsculas). Pode não cobrir todos os códigos
  /// — nesse caso o chip mostra só o código.
  final Map<String, String> nomePorCodigo;

  const DetalhesMateriaModel({
    required this.preRequisitos,
    required this.equivalencias,
    required this.nomePorCodigo,
  });

  /// Rótulo do chip: "código · nome" quando o nome é conhecido, senão só o
  /// código.
  String rotuloChip(String codigo) {
    final nome = nomePorCodigo[codigo.trim().toUpperCase()];
    if (nome == null || nome.isEmpty) return codigo;
    return '$codigo · $nome';
  }
}

/// Acesso às RPCs de detalhe de matéria (pré-requisitos e equivalências).
///
/// Interface abstrata para permitir fake nos testes de widget.
abstract class DetalhesMateriaRepository {
  /// Pré-requisitos e equivalências da matéria pelo código (ex.: "CIC0004").
  Future<DetalhesMateriaModel> detalhesDaMateria(String codigoMateria);
}

/// Implementação real sobre o Supabase — mesmas chamadas da página de
/// disciplinas do site (routes/disciplinas/+page.svelte).
class SupabaseDetalhesMateriaRepository implements DetalhesMateriaRepository {
  @override
  Future<DetalhesMateriaModel> detalhesDaMateria(String codigoMateria) async {
    final client = SupabaseService.client;
    final params = {'p_codigo': codigoMateria, 'p_nome': null};
    final resultados = await Future.wait([
      client.rpc('get_pre_requisitos_materia', params: params),
      client.rpc('get_equivalencias_materia', params: params),
    ]);

    final preRequisitos = asListOr(resultados[0])
        .map(
          (row) =>
              PreRequisitoDetalheModel.fromJson(asMapOrNull(row) ?? const {}),
        )
        .toList();
    final equivalencias = asListOr(resultados[1])
        .map(
          (row) =>
              EquivalenciaDetalheModel.fromJson(asMapOrNull(row) ?? const {}),
        )
        .toList();

    return DetalhesMateriaModel(
      preRequisitos: preRequisitos,
      equivalencias: equivalencias,
      nomePorCodigo: await _nomesDasMateriasCitadas(
        preRequisitos,
        equivalencias,
      ),
    );
  }

  /// Busca os nomes das matérias citadas nas expressões (chips
  /// "código · nome"). Falha aqui é cosmética: o chip cai para só o código.
  Future<Map<String, String>> _nomesDasMateriasCitadas(
    List<PreRequisitoDetalheModel> preRequisitos,
    List<EquivalenciaDetalheModel> equivalencias,
  ) async {
    final codigos = <String>{
      for (final pr in preRequisitos) ...pr.codigosDaExpressao,
      for (final eq in equivalencias) ...eq.codigosDaExpressao,
    };
    if (codigos.isEmpty) return const {};
    try {
      final rows = await SupabaseService.client
          .from('materias')
          .select('codigo_materia, nome_materia')
          .inFilter('codigo_materia', codigos.toList());
      return {
        for (final row in asListOr(rows))
          if (asMapOrNull(row) != null)
            parseStringOr(
              asMapOrNull(row)!['codigo_materia'],
            ).trim().toUpperCase(): parseStringOr(
              asMapOrNull(row)!['nome_materia'],
            ),
      };
    } catch (_) {
      return const {};
    }
  }
}

/// Repositório de detalhes de matéria — override nos testes com um fake.
final detalhesMateriaRepositoryProvider = Provider<DetalhesMateriaRepository>(
  (ref) => SupabaseDetalhesMateriaRepository(),
);
