import 'dart:convert';

import '../../../core/utils/json_utils.dart';

/// Ação de edição manual de status de uma matéria no fluxograma do aluno.
enum EdicaoStatusMateria {
  /// Marca como concluída (status SIGAA `APR`).
  marcarConcluida,

  /// Marca como em curso (status SIGAA `MATR`).
  marcarEmCurso,

  /// Remove os registros da matéria do fluxograma salvo.
  removerStatus,
}

String _norm(String codigo) => codigo.trim().toUpperCase();

/// Código da matéria numa entrada crua de `dados_fluxograma` — mesmas chaves
/// aceitas por `DadosMateria.fromJson` (o site grava `codigo`).
String _codigoDaEntrada(Map<String, dynamic> entrada) => _norm(
  parseStringOr(
    entrada['codigo'] ?? entrada['codigo_materia'] ?? entrada['codigoMateria'],
  ),
);

/// Aplica uma edição manual de status sobre o JSON CRU salvo em
/// `dados_users.fluxograma_atual`, preservando todas as demais chaves do
/// schema (`equivalencias_pdf`, `ira_texto`, `schema_version`, ...).
///
/// Trabalhar no JSON cru (e não no `DadosFluxogramaUser` parseado) é
/// proposital: reserializar o model descartaria campos que ele não modela,
/// quebrando a compatibilidade com o site.
///
/// - marcar concluída/em curso: atualiza o status de TODAS as entradas da
///   matéria (histórico pode ter tentativas repetidas) ou insere uma entrada
///   nova no 1º semestre com `is_manual: true` — o mesmo shape de
///   `dadosMateriaParaJson`;
/// - remover: apaga todas as entradas da matéria.
///
/// Retorna uma cópia profunda; o mapa de entrada não é alterado.
Map<String, dynamic> aplicarEdicaoStatus(
  Map<String, dynamic> fluxogramaJson, {
  required String codigoMateria,
  required EdicaoStatusMateria edicao,
  String? nomeMateria,
  int? creditos,
  int? nivel,
}) {
  // Cópia profunda: o JSON veio (ou vai) do banco, nada aqui pode vazar
  // mutação para quem chamou.
  final copia = Map<String, dynamic>.from(
    jsonDecode(jsonEncode(fluxogramaJson)) as Map,
  );
  final alvo = _norm(codigoMateria);

  final semestres = <List<Map<String, dynamic>>>[];
  for (final semestre in asListOr(copia['dados_fluxograma'])) {
    final materias = <Map<String, dynamic>>[];
    for (final materia in asListOr(semestre)) {
      final map = asMapOrNull(materia);
      if (map != null) materias.add(map);
    }
    semestres.add(materias);
  }

  switch (edicao) {
    case EdicaoStatusMateria.removerStatus:
      for (final semestre in semestres) {
        semestre.removeWhere((entrada) => _codigoDaEntrada(entrada) == alvo);
      }
    case EdicaoStatusMateria.marcarConcluida:
    case EdicaoStatusMateria.marcarEmCurso:
      final status = edicao == EdicaoStatusMateria.marcarConcluida
          ? 'APR'
          : 'MATR';
      var encontrou = false;
      for (final semestre in semestres) {
        for (final entrada in semestre) {
          if (_codigoDaEntrada(entrada) != alvo) continue;
          encontrou = true;
          entrada['status'] = status;
          entrada['is_manual'] = true;
        }
      }
      if (!encontrou) {
        if (semestres.isEmpty) semestres.add([]);
        semestres.first.add({
          'codigo': alvo,
          'mencao': '-',
          'professor': '',
          'status': status,
          'is_manual': true,
          'nivel': ?nivel,
          if (nomeMateria != null && nomeMateria.trim().isNotEmpty)
            'nome_materia': nomeMateria,
          'creditos': ?creditos,
        });
      }
  }

  copia['dados_fluxograma'] = semestres;
  return copia;
}
