import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';

String _norm(String codigo) => codigo.trim().toUpperCase();

/// Porte de `getTopologicalPrerequisiteChain` (curriculum-graph.ts do site),
/// sem a parte de co-requisitos (o CursoModel ainda não os carrega): fecho
/// transitivo de pré-requisitos do alvo, ordenado topologicamente (Kahn) e
/// terminando no próprio alvo.
///
/// Retornos especiais, espelhando os `emptyKind` do site: lista vazia quando
/// a matéria está fora da grade carregada; null quando o grafo tem ciclo
/// (`topo_fail`).
List<MateriaModel>? ordemTopologicaAte(CursoModel curso, String codigoMateria) {
  final alvo = _norm(codigoMateria);
  final porCodigo = {
    for (final materia in curso.materias) _norm(materia.codigoMateria): materia,
  };
  if (!porCodigo.containsKey(alvo)) return const [];

  final (saidas, entradas) = _adjacencias(curso, porCodigo);

  // Fecho de ancestrais (inclui o alvo) por DFS reversa.
  final fecho = <String>{alvo};
  final pilha = [alvo];
  while (pilha.isNotEmpty) {
    for (final origem in entradas[pilha.removeLast()] ?? const <String>[]) {
      if (fecho.add(origem)) pilha.add(origem);
    }
  }

  // Kahn no subgrafo do fecho; empates saem em ordem de código.
  final grau = {for (final codigo in fecho) codigo: 0};
  for (final codigo in fecho) {
    for (final destino in saidas[codigo] ?? const <String>[]) {
      if (fecho.contains(destino)) grau[destino] = grau[destino]! + 1;
    }
  }
  final fila =
      grau.entries.where((e) => e.value == 0).map((e) => e.key).toList()
        ..sort();
  final ordem = <MateriaModel>[];
  while (fila.isNotEmpty) {
    final atual = fila.removeAt(0);
    ordem.add(porCodigo[atual]!);
    final liberados = <String>[];
    for (final destino in saidas[atual] ?? const <String>[]) {
      if (!fecho.contains(destino)) continue;
      grau[destino] = grau[destino]! - 1;
      if (grau[destino] == 0) liberados.add(destino);
    }
    liberados.sort();
    fila.addAll(liberados);
  }
  if (ordem.length != fecho.length) return null;
  return ordem;
}

/// Ancestrais transitivos (tudo que precisa vir antes), sem o alvo — os chips
/// "Precisa cursar antes" do site. DFS reversa: funciona mesmo com ciclo.
List<MateriaModel> ancestraisTransitivos(
  CursoModel curso,
  String codigoMateria,
) => _transitivos(curso, codigoMateria, reverso: true);

/// Descendentes transitivos (tudo que esta matéria desbloqueia), sem o alvo —
/// os chips "Desbloqueia depois" do site.
List<MateriaModel> dependentesTransitivos(
  CursoModel curso,
  String codigoMateria,
) => _transitivos(curso, codigoMateria, reverso: false);

List<MateriaModel> _transitivos(
  CursoModel curso,
  String codigoMateria, {
  required bool reverso,
}) {
  final alvo = _norm(codigoMateria);
  final porCodigo = {
    for (final materia in curso.materias) _norm(materia.codigoMateria): materia,
  };
  final (saidas, entradas) = _adjacencias(curso, porCodigo);
  final vizinhos = reverso ? entradas : saidas;

  final vistos = <String>{alvo};
  final pilha = [alvo];
  while (pilha.isNotEmpty) {
    for (final vizinho in vizinhos[pilha.removeLast()] ?? const <String>[]) {
      if (vistos.add(vizinho)) pilha.add(vizinho);
    }
  }
  vistos.remove(alvo);

  // Mesma ordenação dos chips do site: nível asc, empate por código.
  final materias = vistos.map((codigo) => porCodigo[codigo]!).toList()
    ..sort((a, b) {
      final porNivel = a.nivel.compareTo(b.nivel);
      return porNivel != 0
          ? porNivel
          : a.codigoMateria.compareTo(b.codigoMateria);
    });
  return materias;
}

/// Adjacência "u vem antes de v" restrita à grade (arestas de pré-requisito;
/// co-requisitos entrarão quando o model os expuser).
(Map<String, List<String>>, Map<String, List<String>>) _adjacencias(
  CursoModel curso,
  Map<String, MateriaModel> porCodigo,
) {
  final saidas = <String, List<String>>{};
  final entradas = <String, List<String>>{};
  for (final materia in curso.materias) {
    final destino = _norm(materia.codigoMateria);
    for (final preReq in materia.preRequisitos) {
      final origem = _norm(preReq.codigoMateria);
      if (origem == destino || !porCodigo.containsKey(origem)) continue;
      saidas.putIfAbsent(origem, () => []).add(destino);
      entradas.putIfAbsent(destino, () => []).add(origem);
    }
  }
  return (saidas, entradas);
}
