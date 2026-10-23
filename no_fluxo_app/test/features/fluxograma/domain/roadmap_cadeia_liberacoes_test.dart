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
    semestres: 6,
    preRequisitos: preRequisitos,
  );
  curso.populatePrerequisites();
  return curso;
}

List<String> _codigosDaCamada(CadeiaLiberacoes cadeia, int nivel) => cadeia
    .camadas
    .firstWhere((camada) => camada.nivel == nivel)
    .materias
    .map((no) => no.codigo)
    .toList();

NoLiberacao _no(CadeiaLiberacoes cadeia, String codigo) =>
    cadeia.todosOsNos.firstWhere((no) => no.codigo == codigo);

// ── Testes ───────────────────────────────────────────────────────────────────

void main() {
  group('cadeia para frente linear (APC → OO → MD2)', () {
    test('A libera B que libera C rende duas camadas em ordem', () {
      final curso = _curso(
        [
          _materia('APC0001', id: 1, nivel: 1),
          _materia('OOO0002', id: 2, nivel: 2),
          _materia('MDS0003', id: 3, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'APC0001'),
          _linha(id: 2, idMateria: 3, requisito: 'OOO0002'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'APC0001',
      );

      expect(cadeia.camadas.map((c) => c.nivel), [1, 2]);
      expect(_codigosDaCamada(cadeia, 1), ['OOO0002']);
      expect(_codigosDaCamada(cadeia, 2), ['MDS0003']);
      expect(cadeia.totalMaterias, 2);
      expect(cadeia.vazia, isFalse);
      expect(cadeia.temCiclo, isFalse);
      // Toda a cadeia é de arestas obrigatórias.
      expect(cadeia.todosOsNos.every((no) => no.obrigatorio), isTrue);
      expect(cadeia.todosOsNos.every((no) => no.apenasOpcao), isFalse);
    });

    test('o alvo e o modelo da matriz vêm preenchidos', () {
      final curso = _curso(
        [
          _materia('APC0001', id: 1, nivel: 1),
          _materia('OOO0002', id: 2, nivel: 2),
        ],
        [_linha(id: 1, idMateria: 2, requisito: 'APC0001')],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: '  apc0001 ',
      );

      expect(cadeia.codigoAlvo, 'APC0001');
      expect(cadeia.alvo?.nomeMateria, 'MATÉRIA APC0001');
      expect(_no(cadeia, 'OOO0002').materia, isNotNull);
      expect(_no(cadeia, 'OOO0002').nome, 'MATÉRIA OOO0002');
    });
  });

  group('ramificação e convergência', () {
    test('A libera B e C: as duas ficam na camada 1, ordenadas', () {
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

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.camadas, hasLength(1));
      // Ordem: semestre da matriz e depois código (CCC é do 2º, BBB do 3º).
      expect(_codigosDaCamada(cadeia, 1), ['CCC0003', 'BBB0002']);
    });

    test('B e C liberam D: D cai na camada mais profunda, nunca antes', () {
      // A libera B e C; B e C liberam D → D é camada 2, não 1.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
          _materia('CCC0003', id: 3, nivel: 2),
          _materia('DDD0004', id: 4, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 3, requisito: 'AAA0001'),
          _linha(id: 3, idMateria: 4, requisito: 'BBB0002'),
          _linha(id: 4, idMateria: 4, requisito: 'CCC0003'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(_codigosDaCamada(cadeia, 1), ['BBB0002', 'CCC0003']);
      expect(_codigosDaCamada(cadeia, 2), ['DDD0004']);
      expect(cadeia.totalMaterias, 3);
    });

    test('atalho direto não puxa a matéria para a camada rasa', () {
      // A libera B e também D direto; B libera D → D continua na camada 2.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
          _materia('DDD0004', id: 4, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 4, requisito: 'AAA0001'),
          _linha(id: 3, idMateria: 4, requisito: 'BBB0002'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(_codigosDaCamada(cadeia, 1), ['BBB0002']);
      expect(_codigosDaCamada(cadeia, 2), ['DDD0004']);
    });
  });

  group('regras E/OU', () {
    test('aresta que vem de um grupo OU é marcada como opção', () {
      // C exige "A OU B": cumprir A não garante C sozinho.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 1),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [_linha(id: 1, idMateria: 3, expressaoLogica: 'AAA0001 OU BBB0002')],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(_codigosDaCamada(cadeia, 1), ['CCC0003']);
      final no = _no(cadeia, 'CCC0003');
      expect(no.apenasOpcao, isTrue, reason: 'A é só uma das opções de C');
      expect(no.obrigatorio, isFalse);
      expect(cadeia.temOpcoes, isTrue);
    });

    test('aresta dentro de um "E" continua obrigatória', () {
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
            expressaoLogica: {
              'operador': 'E',
              'condicoes': ['AAA0001', 'BBB0002'],
            },
          ),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      final no = _no(cadeia, 'CCC0003');
      expect(no.apenasOpcao, isFalse);
      expect(no.obrigatorio, isTrue);
      expect(cadeia.temOpcoes, isFalse);
    });

    test('opção no meio contamina o resto da cadeia (não promete demais)', () {
      // A é opção para B ("A OU X"); B é pré-requisito duro de C.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('XXX0009', id: 9, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
          _materia('CCC0003', id: 3, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, expressaoLogica: 'AAA0001 OU XXX0009'),
          _linha(id: 2, idMateria: 3, requisito: 'BBB0002'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(_no(cadeia, 'BBB0002').apenasOpcao, isTrue);
      expect(_no(cadeia, 'BBB0002').obrigatorio, isFalse);
      // A aresta B→C é dura, mas o caminho desde A não é garantido.
      expect(_no(cadeia, 'CCC0003').apenasOpcao, isFalse);
      expect(_no(cadeia, 'CCC0003').obrigatorio, isFalse);
    });

    test('citada como opção numa regra e obrigatória noutra vale a dura', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 1),
          _materia('CCC0003', id: 3, nivel: 2),
        ],
        [
          _linha(id: 1, idMateria: 3, expressaoLogica: 'AAA0001 OU BBB0002'),
          _linha(id: 2, idMateria: 3, requisito: 'AAA0001'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(_no(cadeia, 'CCC0003').apenasOpcao, isFalse);
      expect(_no(cadeia, 'CCC0003').obrigatorio, isTrue);
    });
  });

  group('estados vazios', () {
    test('matéria que não libera ninguém devolve cadeia vazia', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
        ],
        [_linha(id: 1, idMateria: 2, requisito: 'AAA0001')],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'BBB0002',
      );

      expect(cadeia.vazia, isTrue);
      expect(cadeia.camadas, isEmpty);
      expect(cadeia.totalMaterias, 0);
    });

    test('código vazio ou fora da matriz não explode', () {
      final curso = _curso([_materia('AAA0001', id: 1)], const []);

      final vazio = montarCadeiaLiberacoes(curso: curso, codigoMateria: '  ');
      expect(vazio.vazia, isTrue);
      expect(vazio.codigoAlvo, '');
      expect(vazio.alvo, isNull);

      final fora = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'ZZZ9999',
      );
      expect(fora.vazia, isTrue);
      expect(fora.alvo, isNull);
    });
  });

  group('ciclos', () {
    test('ciclo A ↔ B não trava e é sinalizado', () {
      final curso = _curso(
        [_materia('AAA0001', id: 1), _materia('BBB0002', id: 2)],
        [
          _linha(id: 1, idMateria: 1, requisito: 'BBB0002'),
          _linha(id: 2, idMateria: 2, requisito: 'AAA0001'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.temCiclo, isTrue);
      expect(cadeia.ciclos.single, ['AAA0001', 'BBB0002']);
      expect(cadeia.totalMaterias, 1);
      expect(_no(cadeia, 'BBB0002').emCiclo, isTrue);
      expect(_no(cadeia, 'BBB0002').nivel, 1);
    });

    test('ciclo de três no meio da cadeia vira uma camada só', () {
      // A libera B; B ↔ C ↔ D formam um ciclo.
      final curso = _curso(
        [
          _materia('AAA0001', id: 1),
          _materia('BBB0002', id: 2),
          _materia('CCC0003', id: 3),
          _materia('DDD0004', id: 4),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 3, requisito: 'BBB0002'),
          _linha(id: 3, idMateria: 4, requisito: 'CCC0003'),
          _linha(id: 4, idMateria: 2, requisito: 'DDD0004'),
        ],
      );

      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(cadeia.temCiclo, isTrue);
      expect(cadeia.camadas, hasLength(1));
      expect(_codigosDaCamada(cadeia, 1), ['BBB0002', 'CCC0003', 'DDD0004']);
      expect(cadeia.todosOsNos.every((no) => no.emCiclo), isTrue);
    });

    test('auto-referência (A exige A) é ignorada', () {
      final curso = _curso(
        [_materia('AAA0001', id: 1)],
        [_linha(id: 1, idMateria: 1, requisito: 'AAA0001')],
      );

      final cadeia = montarCadeiaLiberacoes(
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

      final cadeia = montarCadeiaLiberacoes(
        curso: _curso(materias, linhas),
        codigoMateria: 'MAT0001',
      );

      expect(cadeia.camadas, hasLength(199));
      expect(cadeia.totalMaterias, 199);
    });
  });

  group('coerência com a cadeia para trás', () {
    test('camada 1 é subconjunto dos dependentes diretos', () {
      final curso = _curso(
        [
          _materia('AAA0001', id: 1, nivel: 1),
          _materia('BBB0002', id: 2, nivel: 2),
          _materia('DDD0004', id: 4, nivel: 3),
        ],
        [
          _linha(id: 1, idMateria: 2, requisito: 'AAA0001'),
          _linha(id: 2, idMateria: 4, requisito: 'AAA0001'),
          _linha(id: 3, idMateria: 4, requisito: 'BBB0002'),
        ],
      );

      final diretos = dependentesDiretos(
        curso,
        'AAA0001',
      ).map((m) => m.codigoMateria).toSet();
      final cadeia = montarCadeiaLiberacoes(
        curso: curso,
        codigoMateria: 'AAA0001',
      );

      expect(diretos, {'BBB0002', 'DDD0004'});
      expect(_codigosDaCamada(cadeia, 1).toSet().difference(diretos), isEmpty);
    });
  });
}
