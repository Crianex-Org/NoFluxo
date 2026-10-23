import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';

void main() {
  group('MateriaModel.ehOptativa — tipo_natureza tem prioridade', () {
    test('tipo_natureza 1 marca optativa MESMO com nível na matriz', () {
      // Caso real: Qualidade de Software 2 é optativa e tem nível 7. Pelo
      // nível sozinho ela passaria por obrigatória e ficaria sem "opt.".
      final m = MateriaModel.fromJson({
        'nivel': 7,
        'tipo_natureza': 1,
        'materias': {
          'id_materia': 1,
          'codigo_materia': 'FGA0210',
          'nome_materia': 'QUALIDADE DE SOFTWARE 2',
          'carga_horaria': 60,
        },
      });
      expect(m.nivel, 7);
      expect(m.tipoNatureza, 1);
      expect(m.ehOptativa, isTrue);
    });

    test('tipo_natureza 0 marca obrigatória mesmo com nível 0', () {
      final m = MateriaModel.fromJson({
        'nivel': 0,
        'tipo_natureza': 0,
        'materias': {
          'id_materia': 2,
          'codigo_materia': 'CIC0004',
          'nome_materia': 'ALGORITMOS',
          'carga_horaria': 90,
        },
      });
      expect(m.ehOptativa, isFalse);
    });

    test('sem tipo_natureza cai no fallback do nível (regra do site)', () {
      MateriaModel comNivel(int nivel) => MateriaModel.fromJson({
        'nivel': nivel,
        'materias': {
          'id_materia': 3,
          'codigo_materia': 'XXX0001',
          'nome_materia': 'X',
          'carga_horaria': 60,
        },
      });
      expect(comNivel(0).tipoNatureza, isNull);
      expect(comNivel(0).ehOptativa, isTrue);
      expect(comNivel(3).ehOptativa, isFalse);
    });
  });
}
