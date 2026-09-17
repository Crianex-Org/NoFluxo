import 'dart:convert';

import '../../../core/utils/json_utils.dart';

/// Optativa que o aluno planeja cursar num semestre específico, escolhida no
/// sheet "Adicionar optativas" do fluxograma.
///
/// Guarda cópia de nome/créditos de propósito: a disciplina pode ter vindo da
/// busca geral (fora da matriz exibida) e não existir no `CursoModel` da tela
/// na próxima abertura.
class OptativaPlanejada {
  final String codigoMateria;
  final String nomeMateria;
  final int creditos;

  /// Coluna do fluxograma (1..n) onde o aluno quer encaixar a optativa.
  final int semestre;

  const OptativaPlanejada({
    required this.codigoMateria,
    required this.nomeMateria,
    required this.creditos,
    required this.semestre,
  });

  factory OptativaPlanejada.fromJson(Map<String, dynamic> json) {
    return OptativaPlanejada(
      codigoMateria: parseStringOr(json['codigo_materia']).trim().toUpperCase(),
      nomeMateria: parseStringOr(json['nome_materia']),
      creditos: parseIntOr(json['creditos']),
      semestre: parseIntOr(json['semestre'], 1),
    );
  }

  Map<String, dynamic> toJson() => {
    'codigo_materia': codigoMateria,
    'nome_materia': nomeMateria,
    'creditos': creditos,
    'semestre': semestre,
  };
}

String _norm(String codigo) => codigo.trim().toUpperCase();

/// Decodifica a lista persistida (JSON em texto). Texto nulo, corrompido ou
/// com shape inesperado vira lista vazia — planejamento é conveniência e
/// nunca pode derrubar a tela.
List<OptativaPlanejada> decodificarOptativasPlanejadas(String? texto) {
  if (texto == null || texto.trim().isEmpty) return const [];
  try {
    final planejadas = <OptativaPlanejada>[];
    for (final item in asListOr(jsonDecode(texto))) {
      final map = asMapOrNull(item);
      if (map == null) continue;
      final planejada = OptativaPlanejada.fromJson(map);
      if (planejada.codigoMateria.isEmpty || planejada.semestre < 1) continue;
      planejadas.add(planejada);
    }
    return planejadas;
  } catch (_) {
    return const [];
  }
}

String codificarOptativasPlanejadas(List<OptativaPlanejada> planejadas) =>
    jsonEncode([for (final planejada in planejadas) planejada.toJson()]);

/// Lista com a [nova] adicionada; código já planejado é ignorado (o sheet
/// desabilita a linha, mas a regra vive aqui para valer em qualquer caminho).
List<OptativaPlanejada> comOptativaAdicionada(
  List<OptativaPlanejada> planejadas,
  OptativaPlanejada nova,
) {
  final codigo = _norm(nova.codigoMateria);
  if (codigo.isEmpty) return planejadas;
  final jaExiste = planejadas.any(
    (planejada) => _norm(planejada.codigoMateria) == codigo,
  );
  if (jaExiste) return planejadas;
  return [...planejadas, nova];
}

/// Lista sem as entradas do [codigoMateria].
List<OptativaPlanejada> semOptativa(
  List<OptativaPlanejada> planejadas,
  String codigoMateria,
) {
  final codigo = _norm(codigoMateria);
  return [
    for (final planejada in planejadas)
      if (_norm(planejada.codigoMateria) != codigo) planejada,
  ];
}
