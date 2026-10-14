import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/turma_model.dart';
import 'package:no_fluxo_app/features/grade/domain/montagem_automatica.dart';

TurmaModel _turma(int id, String codigo, String horario) => TurmaModel(
  idTurmas: id,
  idMateria: id * 10,
  turma: '$id',
  horario: horario,
  anoPeriodo: '2026.2',
  codigoMateria: codigo,
);

void main() {
  test('escolhe turmas sem choque entre si nem com as fixas', () {
    final resultado = montarGradeAutomatica(
      candidatas: const [
        MateriaCandidata(codigo: 'FGA0312', creditos: 4),
        MateriaCandidata(codigo: 'FGA0108', creditos: 4),
      ],
      ofertas: [
        // FGA0312: T1 bate com a fixa (2M12), T2 não.
        _turma(1, 'FGA0312', '2M12'),
        _turma(2, 'FGA0312', '4M12'),
        // FGA0108: T3 bate com a T2 de FGA0312, T4 não.
        _turma(3, 'FGA0108', '4M12'),
        _turma(4, 'FGA0108', '3T23'),
      ],
      fixas: [_turma(9, 'MAT0026', '2M12')],
      limiteCreditos: 24,
      creditosFixos: 6,
    );

    expect(
      resultado.escolhidas.map((t) => t.idTurmas),
      unorderedEquals([2, 4]),
    );
    expect(resultado.naoCouberam, isEmpty);
    expect(resultado.creditos, 8);
  });

  test('respeita o teto de créditos e prioriza o maior peso', () {
    final resultado = montarGradeAutomatica(
      candidatas: const [
        MateriaCandidata(codigo: 'IFD0173', creditos: 4, peso: 100),
        MateriaCandidata(codigo: 'FGA0307', creditos: 4, peso: 10),
      ],
      ofertas: [_turma(1, 'IFD0173', '2M12'), _turma(2, 'FGA0307', '3M12')],
      fixas: const [],
      limiteCreditos: 20,
      creditosFixos: 16,
    );

    expect(resultado.escolhidas.single.codigoMateria, 'IFD0173');
    expect(resultado.naoCouberam, ['FGA0307']);
  });

  test('ignora matéria já fixa e separa a que não tem oferta', () {
    final resultado = montarGradeAutomatica(
      candidatas: const [
        MateriaCandidata(codigo: 'mat0026', creditos: 6),
        MateriaCandidata(codigo: 'FGA0303', creditos: 4),
      ],
      ofertas: [_turma(1, 'MAT0026', '2M12')],
      fixas: [_turma(9, 'MAT0026', '3M12')],
      limiteCreditos: 24,
    );

    expect(resultado.escolhidas, isEmpty);
    expect(resultado.semOferta, ['FGA0303']);
  });
}
