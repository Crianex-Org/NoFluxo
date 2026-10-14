/// Montagem automática da grade ("Montar automaticamente" da aba Planejar).
///
/// Lógica pura: recebe as matérias candidatas, a oferta de turmas e o que já
/// está fixo na grade (MATR + turmas travadas) e devolve a melhor combinação
/// sem conflito de horário dentro do teto de créditos, usando o
/// [autoMontarGrade] (mesmo solver do montador do site).
library;

import '../../../core/models/turma_model.dart';
import '../../../core/utils/horario_slots.dart';

/// Matéria que o aluno pode cursar e que o montador tenta encaixar.
class MateriaCandidata {
  /// Código no SIGAA (ex.: "FGA0312").
  final String codigo;
  final int creditos;

  /// Prioridade: maior entra primeiro quando nem tudo cabe.
  final num peso;

  const MateriaCandidata({
    required this.codigo,
    required this.creditos,
    this.peso = 1,
  });
}

/// Resultado da montagem.
class ResultadoMontagem {
  /// Uma turma por matéria encaixada, sem conflito entre si nem com as fixas.
  final List<TurmaModel> escolhidas;

  /// Códigos que ficaram de fora: conflito de horário ou teto de créditos.
  final List<String> naoCouberam;

  /// Códigos sem nenhuma turma ofertada no período.
  final List<String> semOferta;

  /// Créditos das turmas escolhidas (sem contar as fixas).
  final int creditos;

  /// O solver parou no teto de busca: a grade é válida, mas pode não ser a
  /// melhor possível.
  final bool truncado;

  const ResultadoMontagem({
    required this.escolhidas,
    required this.naoCouberam,
    required this.semOferta,
    required this.creditos,
    required this.truncado,
  });
}

String _normalizar(String? codigo) => (codigo ?? '').trim().toUpperCase();

/// Monta a grade.
///
/// [fixas] ocupam horário que o solver não pode mexer nem sobrepor;
/// [creditosFixos] já gastam do [limiteCreditos]. Matérias já presentes em
/// [fixas] são ignoradas em [candidatas].
ResultadoMontagem montarGradeAutomatica({
  required List<MateriaCandidata> candidatas,
  required List<TurmaModel> ofertas,
  required List<TurmaModel> fixas,
  required int limiteCreditos,
  int creditosFixos = 0,
}) {
  final codigosFixos = {for (final t in fixas) _normalizar(t.codigoMateria)};
  var mascaraFixa = BigInt.zero;
  for (final t in fixas) {
    mascaraFixa |= parseHorarioToMask(t.horario);
  }

  final ofertasPorCodigo = <String, List<TurmaModel>>{};
  for (final t in ofertas) {
    ofertasPorCodigo.putIfAbsent(_normalizar(t.codigoMateria), () => []).add(t);
  }

  final semOferta = <String>[];
  final materias = <MateriaTurmas<TurmaModel>>[];
  final creditosPorCodigo = <String, int>{};
  for (final c in candidatas) {
    final codigo = _normalizar(c.codigo);
    if (codigo.isEmpty || codigosFixos.contains(codigo)) continue;
    if (creditosPorCodigo.containsKey(codigo)) continue;
    final turmas = ofertasPorCodigo[codigo] ?? const [];
    if (turmas.isEmpty) {
      semOferta.add(codigo);
      continue;
    }
    creditosPorCodigo[codigo] = c.creditos;
    materias.add(
      MateriaTurmas<TurmaModel>(
        chave: codigo,
        turmas: [
          for (final t in turmas)
            TurmaCandidata(mask: parseHorarioToMask(t.horario), turma: t),
        ],
        peso: c.peso,
        creditos: c.creditos,
      ),
    );
  }

  final orcamento = limiteCreditos - creditosFixos;
  final resultado = autoMontarGrade<TurmaModel>(
    materias,
    mascaraInicial: mascaraFixa,
    orcamentoCreditos: orcamento < 0 ? 0 : orcamento,
  );

  final escolhidas = [for (final t in resultado.selecao.values) t.turma];
  final creditos = resultado.selecao.keys.fold<int>(
    0,
    (soma, codigo) => soma + (creditosPorCodigo[codigo] ?? 0),
  );

  return ResultadoMontagem(
    escolhidas: escolhidas,
    naoCouberam: resultado.naoAlocadas,
    semOferta: semOferta,
    creditos: creditos,
    truncado: resultado.truncado,
  );
}
