import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';

/// Cadeia recursiva de pré-requisitos por níveis — porte de `getPrereqLevels`
/// do site (PrerequisiteChainDialog.svelte): nível 1 são os pré-requisitos
/// diretos, nível 2 os pré-requisitos deles, e assim por diante. Uma matéria
/// já visitada não é expandida de novo (evita ciclo), mas pode aparecer em
/// mais de um nível quando ramos diferentes a alcançam em profundidades
/// distintas — mesmo comportamento do site.
List<List<MateriaModel>> montarNiveisPreRequisitos(
  CursoModel curso,
  String codigoMateria, [
  Set<String>? visitados,
]) {
  final vistos = visitados ?? <String>{};
  final codigo = codigoMateria.trim().toUpperCase();
  if (!vistos.add(codigo)) return const [];

  final diretos = curso.getDirectPrerequisites(codigoMateria);
  if (diretos.isEmpty) return const [];

  final niveis = <List<MateriaModel>>[List.of(diretos)];
  for (final preReq in diretos) {
    final subNiveis = montarNiveisPreRequisitos(
      curso,
      preReq.codigoMateria,
      vistos,
    );
    for (var i = 0; i < subNiveis.length; i++) {
      if (niveis.length <= i + 1) niveis.add([]);
      for (final sub in subNiveis[i]) {
        final jaNoNivel = niveis[i + 1].any(
          (m) => m.codigoMateria == sub.codigoMateria,
        );
        if (!jaNoNivel) niveis[i + 1].add(sub);
      }
    }
  }
  return niveis;
}

/// Matérias da matriz que têm [codigoMateria] como pré-requisito direto
/// (as "dependentes" do dialog do site), na ordem da matriz.
List<MateriaModel> materiasDependentes(CursoModel curso, String codigoMateria) {
  final alvo = codigoMateria.trim().toUpperCase();
  return curso.materias
      .where(
        (materia) => materia.preRequisitos.any(
          (preReq) => preReq.codigoMateria.trim().toUpperCase() == alvo,
        ),
      )
      .toList();
}
