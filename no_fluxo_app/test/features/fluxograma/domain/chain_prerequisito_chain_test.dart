import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/features/fluxograma/domain/prerequisito_chain.dart';

// ── Fixtures ─────────────────────────────────────────────────────────────────

MateriaModel _materia(String codigo, {required int id, int nivel = 1}) {
  return MateriaModel(
    ementa: 'Ementa de $codigo.',
    idMateria: id,
    nomeMateria: 'MATÉRIA $codigo',
    codigoMateria: codigo,
    nivel: nivel,
    creditos: 4,
  );
}

PreRequisitoModel _linha({
  required int id,
  required int idMateria,
  String requisito = '',
  String? expressaoOriginal,
  dynamic expressaoLogica,
}) {
  return PreRequisitoModel(
    idPreRequisito: id,
    idMateria: idMateria,
    idMateriaRequisito: 0,
    codigoMateriaRequisito: requisito,
    nomeMateriaRequisito: requisito,
    expressaoOriginal: expressaoOriginal,
    expressaoLogica: expressaoLogica,
  );
}

CursoModel _curso(
  List<MateriaModel> materias,
  List<PreRequisitoModel> preRequisitos,
) {
  final curso = CursoModel(
    nomeCurso: 'CURSO TESTE',
    matrizCurricular: '0000/1',
    idCurso: 1,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: materias,
    semestres: 4,
    preRequisitos: preRequisitos,
  );
  curso.populatePrerequisites();
  return curso;
}

/// Cadeia linear A ← B ← C (C exige B, que exige A).
CursoModel _cursoLinear() {
  return _curso(
    [
      _materia('AAA0001', id: 1, nivel: 1),
      _materia('BBB0002', id: 2, nivel: 2),
      _materia('CCC0003', id: 3, nivel: 3),
    ],
    [
      _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
      _linha(id: 2, idMateria: 3, requisito: 'BBB0002'),
    ],
  );
}

List<String> _codigosDaCamada(CadeiaPreRequisitos cadeia, int nivel) => cadeia
    .camadas
    .firstWhere((camada) => camada.nivel == nivel)
    .materias
    .map((no) => no.codigo)
    .toList();

// ── Testes ───────────────────────────────────────────────────────────────────

void main() {
  group('cadeia linear', () {
    test(
      'A ← B ← C rende duas camadas, a mais profunda primeiro na leitura',
      () {
        final cadeia = montarCadeiaPreRequisitos(
          curso: _cursoLinear(),
          codigoMateria: 'CCC0003',
        );

        expect(cadeia.camadas.map((c) => c.nivel), [1, 2]);
        expect(_codigosDaCamada(cadeia, 1), ['BBB0002']);
        expect(_codigosDaCamada(cadeia, 2), ['AAA0001']);
        expect(cadeia.totalMaterias, 2);
        expect(cadeia.temCiclo, isFalse);
        // Cadeia sem alternativas: tudo obrigatório.
        expect(cadeia.todosOsNos.every((no) => no.obrigatorio), isTrue);
      },
    );

    test('a matéria da cadeia carrega o modelo da matriz (nome e nível)', () {
      final cadeia = montarCadeiaPreRequisitos(
        curso: _cursoLinear(),
        codigoMateria: 'CCC0003',
      );

      final no = cadeia.todosOsNos.first;
      expect(no.materia, isNotNull);
      expect(no.nome, 'MATÉRIA BBB0002');
    });

    test('código com espaços/minúsculas é normalizado', () {
      final cadeia = montarCadeiaPreRequisitos(
        curso: _cursoLinear(),
        codigoMateria: '  ccc0003 ',
      );

      expect(cadeia.codigoAlvo, 'CCC0003');
      expect(cadeia.totalMaterias, 2);
    });

    test('matéria repetida em dois caminhos fica na camada mais profunda', () {
      // C exige B e A; B exige A → A precisa vir antes de B (camada 2).
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
          _materia('CCC0003', id: 3, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 3, requisito: 'BBB0002'),
          _linha(id: 3, idMateria: 3, requisito: 'AAA0001'),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'CCC0003',
      );

      expect(_codigosDaCamada(cadeia, 1), ['BBB0002']);
      expect(_codigosDaCamada(cadeia, 2), ['AAA0001']);
      expect(cadeia.totalMaterias, 2);
    });
  });

  group('expressão E/OU', () {
    test('"A ou B" libera C: as duas viram alternativas na camada 1', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 1),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [
          _linha(
            id: 1,
            idMateria: 3,
            expressaoOriginal: 'AAA0001 OU BBB0002',
            expressaoLogica: 'AAA0001 OU BBB0002',
          ),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'CCC0003',
      );

      expect(_codigosDaCamada(cadeia, 1), ['AAA0001', 'BBB0002']);
      // Nenhuma é obrigatória: são opções.
      expect(cadeia.todosOsNos.every((no) => no.obrigatorio), isFalse);
      expect(cadeia.regrasDiretas, hasLength(1));
      expect(cadeia.regrasDiretas.single.temAlternativas, isTrue);
      expect(cadeia.regrasDiretas.single.opcoes, [
        ['AAA0001'],
        ['BBB0002'],
      ]);
    });

    test('"( A E B ) OU C" vira duas opções, com o E dentro do bloco', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3),
          _materia('DDD0004', id: 4, nivel: 2),
        ],
        [
          _linha(
            id: 1,
            idMateria: 4,
            expressaoLogica: '( AAA0001 E BBB0002 ) OU CCC0003',
          ),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'DDD0004',
      );

      expect(cadeia.regrasDiretas.single.opcoes, [
        ['AAA0001', 'BBB0002'],
        ['CCC0003'],
      ]);
      expect(_codigosDaCamada(cadeia, 1), ['AAA0001', 'BBB0002', 'CCC0003']);
    });

    test('regra com opção única mantém os códigos obrigatórios', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [
          _linha(
            id: 1,
            idMateria: 3,
            expressaoLogica: {
              'operador': 'E',
              'condicoes': ['AAA0001', 'BBB0002'],
            },
          ),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'CCC0003',
      );

      expect(cadeia.regrasDiretas.single.temAlternativas, isFalse);
      expect(cadeia.todosOsNos.every((no) => no.obrigatorio), isTrue);
    });

    test('a mesma expressão repetida em várias linhas não vira "E"', () {
      // O backend expande "A OU B" em duas linhas com o MESMO idPreRequisito.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [
          _linha(id: 7, idMateria: 3, expressaoLogica: 'AAA0001 OU BBB0002'),
          _linha(id: 7, idMateria: 3, expressaoLogica: 'AAA0001 OU BBB0002'),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'CCC0003',
      );

      expect(cadeia.regrasDiretas, hasLength(1));
      expect(cadeia.regrasDiretas.single.temAlternativas, isTrue);
    });

    test('código citado fora da matriz aparece na cadeia sem modelo', () {
      final curso = _curso(
        [_materia('CCC0003', id: 3, nivel: 2)],
        [_linha(id: 1, idMateria: 3, expressaoLogica: 'ZZZ9999')],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'CCC0003',
      );

      final no = cadeia.todosOsNos.single;
      expect(no.codigo, 'ZZZ9999');
      expect(no.materia, isNull);
      expect(no.nome, 'ZZZ9999');
    });
  });

  group('sem pré-requisitos', () {
    test('matéria livre devolve cadeia vazia', () {
      final cadeia = montarCadeiaPreRequisitos(
        curso: _cursoLinear(),
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.vazia, isTrue);
      expect(cadeia.camadas, isEmpty);
      expect(cadeia.regrasDiretas, isEmpty);
      expect(cadeia.temCiclo, isFalse);
    });

    test('código inexistente no curso não explode', () {
      final cadeia = montarCadeiaPreRequisitos(
        curso: _cursoLinear(),
        codigoMateria: 'XXX0000',
      );

      expect(cadeia.alvo, isNull);
      expect(cadeia.vazia, isTrue);
      expect(cadeia.dependentesDiretos, isEmpty);
    });

    test('código vazio devolve cadeia vazia', () {
      final cadeia = montarCadeiaPreRequisitos(
        curso: _cursoLinear(),
        codigoMateria: '   ',
      );

      expect(cadeia.vazia, isTrue);
      expect(cadeia.codigoAlvo, '');
    });
  });

  group('ciclos', () {
    test('ciclo A ↔ B termina, sinaliza e não repete matérias', () {
      final curso = _curso(
        [_materia('AAA0001', id: 1), _materia('BBB0002', id: 2)],
        [
          _linha(id: 1, idMateria: 1, requisito: 'BBB0002'),
          _linha(id: 2, idMateria: 2, requisito: 'AAA0001'),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.temCiclo, isTrue);
      expect(cadeia.ciclos.single, ['AAA0001', 'BBB0002']);
      expect(cadeia.totalMaterias, 1);
      expect(cadeia.todosOsNos.single.codigo, 'BBB0002');
      expect(cadeia.todosOsNos.single.emCiclo, isTrue);
    });

    test('ciclo de três matérias no meio da cadeia não trava', () {
      // D ← C, e C ↔ B ↔ A formam um ciclo.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3),
          _materia('DDD0004', id: 4, nivel: 4),
        ],
        [
          _linha(id: 1, idMateria: 4, requisito: 'CCC0003'),
          _linha(id: 2, idMateria: 3, requisito: 'BBB0002'),
          _linha(id: 3, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 4, idMateria: 1, requisito: 'CCC0003'),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'DDD0004',
      );

      expect(cadeia.temCiclo, isTrue);
      expect(cadeia.ciclos.single, ['AAA0001', 'BBB0002', 'CCC0003']);
      // As três colapsam numa camada só, sem duplicar.
      expect(cadeia.camadas, hasLength(1));
      expect(_codigosDaCamada(cadeia, 1), ['AAA0001', 'BBB0002', 'CCC0003']);
      expect(cadeia.todosOsNos.every((no) => no.emCiclo), isTrue);
    });

    test('auto-referência (A exige A) é ignorada', () {
      final curso = _curso(
        [_materia('AAA0001', id: 1)],
        [_linha(id: 1, idMateria: 1, requisito: 'AAA0001')],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.vazia, isTrue);
      expect(cadeia.temCiclo, isFalse);
    });

    test('cadeia longa (200 níveis) não estoura a pilha', () {
      final materias = <MateriaModel>[];
      final linhas = <PreRequisitoModel>[];
      for (var i = 1; i <= 200; i++) {
        materias.add(
          _materia('MAT${i.toString().padLeft(4, '0')}', id: i, nivel: 1),
        );
        if (i > 1) {
          linhas.add(
            _linha(
              id: i,
              idMateria: i,
              requisito: 'MAT${(i - 1).toString().padLeft(4, '0')}',
            ),
          );
        }
      }

      final cadeia = montarCadeiaPreRequisitos(
        curso: _curso(materias, linhas),
        codigoMateria: 'MAT0200',
      );

      expect(cadeia.camadas, hasLength(199));
      expect(cadeia.totalMaterias, 199);
    });
  });

  group('dependentes diretos', () {
    test('lista quem a matéria libera, ordenado por semestre', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 3),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 3, requisito: 'AAA0001'),
        ],
      );

      final cadeia = montarCadeiaPreRequisitos(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.dependentesDiretos.map((m) => m.codigoMateria), [
        'CCC0003',
        'BBB0002',
      ]);
    });

    test('conta também quem cita a matéria dentro de um grupo OU', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [_linha(id: 1, idMateria: 3, expressaoLogica: 'AAA0001 OU BBB0002')],
      );

      expect(dependentesDiretos(curso, 'BBB0002').map((m) => m.codigoMateria), [
        'CCC0003',
      ]);
    });

    test('folha da matriz não libera ninguém', () {
      expect(dependentesDiretos(_cursoLinear(), 'CCC0003'), isEmpty);
    });
  });
}
