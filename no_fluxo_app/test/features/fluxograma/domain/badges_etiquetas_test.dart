import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/features/fluxograma/domain/status_resolver.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/materia_badges.dart';

/// Cobertura da função PURA que decide as etiquetas dos cards, espelhando o
/// `SubjectCard.svelte` do site: natureza (opt./optatória/mód. livre),
/// conquista (equiv./aprov.) e o indicador de pré-requisito (✓/! + libera N).

MateriaModel _materia(
  String codigo, {
  required int id,
  int nivel = 1,
  String nome = 'MATÉRIA',
}) {
  return MateriaModel(
    ementa: '',
    idMateria: id,
    nomeMateria: nome,
    codigoMateria: codigo,
    nivel: nivel,
    creditos: 4,
  );
}

void main() {
  group('decidirEtiquetas — conquista', () {
    test('concluída por equivalência ganha "equiv."', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0158', id: 1),
        status: StatusMateria.concluida,
        historico: DadosMateria(
          codigoMateria: 'FGA0158',
          status: 'APR',
          tipoDado: 'equivalencia',
        ),
      );

      expect(etiquetas.conquista, ConquistaMateria.equivalencia);
      expect(etiquetas.conquista!.rotulo, 'equiv.');
      expect(etiquetas.conquista!.descricao, 'Concluída por equivalência');
      expect(etiquetas.natureza, NaturezaMateria.obrigatoria);
    });

    test('CUMP sem equivalência ganha "aprov." (aproveitamento)', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('CIC0004', id: 2),
        status: StatusMateria.concluida,
        historico: DadosMateria(codigoMateria: 'CIC0004', status: 'CUMP'),
      );

      expect(etiquetas.conquista, ConquistaMateria.aproveitamento);
      expect(etiquetas.conquista!.rotulo, 'aprov.');
    });

    test('equivalência vence CUMP quando os dois batem', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('CIC0004', id: 2),
        status: StatusMateria.concluida,
        historico: DadosMateria(
          codigoMateria: 'CIC0004',
          status: 'CUMP',
          tipoDado: 'equivalencia',
        ),
      );

      expect(etiquetas.conquista, ConquistaMateria.equivalencia);
    });

    test('APR normal não ganha etiqueta de conquista', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0158', id: 1),
        status: StatusMateria.concluida,
        historico: DadosMateria(codigoMateria: 'FGA0158', status: 'APR'),
      );

      expect(etiquetas.conquista, isNull);
    });

    test('CUMP sem estar concluída não ganha "aprov."', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0158', id: 1),
        status: StatusMateria.disponivel,
        historico: DadosMateria(codigoMateria: 'FGA0158', status: 'CUMP'),
      );

      expect(etiquetas.conquista, isNull);
    });
  });

  group('decidirEtiquetas — natureza', () {
    test('id negativo é módulo livre, mesmo com nível 0', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('MON0001', id: -3, nivel: 0),
        status: StatusMateria.concluida,
      );

      expect(etiquetas.natureza, NaturezaMateria.moduloLivre);
      expect(etiquetas.natureza.rotulo, 'mód. livre');
      expect(etiquetas.descricaoNatureza, contains('Módulo livre'));
    });

    test('optativa comum (nível 0, ninguém exige) ganha "opt."', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('CIC0197', id: 7, nivel: 0),
        status: StatusMateria.concluida,
      );

      expect(etiquetas.natureza, NaturezaMateria.optativa);
      expect(etiquetas.natureza.rotulo, 'opt.');
      expect(etiquetas.exigidaPor, isEmpty);
    });

    test('optativa exigida por obrigatória vira "optatória" com os nomes', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('CIC0197', id: 7, nivel: 0),
        status: StatusMateria.disponivel,
        exigidaPor: const ['QUALIDADE DE SOFTWARE 2'],
      );

      expect(etiquetas.natureza, NaturezaMateria.optatoria);
      expect(etiquetas.natureza.rotulo, 'optatória');
      expect(etiquetas.descricaoNatureza, contains('QUALIDADE DE SOFTWARE 2'));
    });

    test('obrigatória comum não recebe etiqueta nenhuma', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0158', id: 1),
        status: StatusMateria.disponivel,
      );

      expect(etiquetas.natureza, NaturezaMateria.obrigatoria);
      expect(etiquetas.natureza.rotulo, isNull);
      expect(etiquetas.conquista, isNull);
      expect(etiquetas.vazia, isTrue);
    });

    test('natureza e conquista convivem no mesmo card', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('CIC0197', id: 7, nivel: 0),
        status: StatusMateria.concluida,
        historico: DadosMateria(codigoMateria: 'CIC0197', status: 'CUMP'),
        exigidaPor: const ['QUALIDADE DE SOFTWARE 2'],
      );

      expect(etiquetas.natureza, NaturezaMateria.optatoria);
      expect(etiquetas.conquista, ConquistaMateria.aproveitamento);
      expect(etiquetas.vazia, isFalse);
    });
  });

  group('decidirEtiquetas — indicador de pré-requisito', () {
    test('pré-requisitos cumpridos = ✓ e libera N', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0161', id: 2),
        status: StatusMateria.disponivel,
        temPreRequisitos: true,
        preRequisitosCumpridos: true,
        dependentes: 3,
        comHistorico: true,
      );

      expect(etiquetas.preRequisitosCumpridos, isTrue);
      expect(etiquetas.dependentes, 3);
      expect(
        etiquetas.descricaoPreRequisito,
        'Pré-requisitos cumpridos · libera 3 matérias',
      );
    });

    test('pré-requisitos pendentes = !', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0161', id: 2),
        status: StatusMateria.bloqueada,
        temPreRequisitos: true,
        comHistorico: true,
      );

      expect(etiquetas.preRequisitosCumpridos, isFalse);
      expect(etiquetas.descricaoPreRequisito, 'Pré-requisitos pendentes');
    });

    test('sem pré-requisito só mostra "libera N"', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0158', id: 1),
        status: StatusMateria.concluida,
        dependentes: 1,
        comHistorico: true,
      );

      expect(etiquetas.preRequisitosCumpridos, isNull);
      expect(etiquetas.temIndicadorPreRequisito, isTrue);
      expect(etiquetas.descricaoPreRequisito, 'libera 1 matéria');
    });

    test('visitante (sem histórico) não vê indicador de pré-requisito', () {
      final etiquetas = decidirEtiquetas(
        materia: _materia('FGA0161', id: 2),
        status: StatusMateria.naoIniciada,
        temPreRequisitos: true,
        preRequisitosCumpridos: true,
        dependentes: 3,
      );

      expect(etiquetas.temIndicadorPreRequisito, isFalse);
      expect(etiquetas.vazia, isTrue);
    });
  });

  group('etiquetasDaMateria — integração com o ResultadoStatus', () {
    /// Matriz: CIC0197 é optativa e pré-requisito de FGA0211 (obrigatória),
    /// logo é "optatória"; FGA0158 libera FGA0161.
    CursoModel cursoFixture() {
      final materias = [
        _materia('FGA0158', id: 1, nivel: 1, nome: 'CÁLCULO 1'),
        _materia('FGA0161', id: 2, nivel: 2, nome: 'CÁLCULO 2'),
        _materia('CIC0197', id: 7, nivel: 0, nome: 'OPTATIVA EXIGIDA'),
        _materia('FGA0211', id: 8, nivel: 3, nome: 'QUALIDADE DE SOFTWARE 2'),
      ];
      return CursoModel(
        nomeCurso: 'ENGENHARIA DE SOFTWARE',
        matrizCurricular: '6360/2',
        idCurso: 10,
        totalCreditos: null,
        classificacao: '',
        tipoCurso: '',
        materias: materias,
        semestres: 3,
        preRequisitos: [
          PreRequisitoModel(
            idPreRequisito: 1,
            idMateria: 2,
            idMateriaRequisito: 1,
            codigoMateriaRequisito: 'FGA0158',
            nomeMateriaRequisito: 'CÁLCULO 1',
          ),
          PreRequisitoModel(
            idPreRequisito: 2,
            idMateria: 8,
            idMateriaRequisito: 7,
            codigoMateriaRequisito: 'CIC0197',
            nomeMateriaRequisito: 'OPTATIVA EXIGIDA',
          ),
        ],
      );
    }

    test('resolve optatória, aproveitamento e "libera N" do curso real', () {
      final curso = cursoFixture();
      final resultado = resolverStatus(
        curso: curso,
        dados: DadosFluxogramaUser(
          nomeCurso: 'ENGENHARIA DE SOFTWARE',
          matrizCurricular: '6360/2',
          dadosFluxograma: [
            [
              DadosMateria(codigoMateria: 'FGA0158', status: 'APR'),
              DadosMateria(codigoMateria: 'CIC0197', status: 'CUMP'),
            ],
          ],
        ),
      );

      // A optativa exigida por uma obrigatória é "optatória" e o tooltip cita
      // o NOME da obrigatória, não o código.
      final optatoria = etiquetasDaMateria(curso.materias[2], resultado);
      expect(optatoria.natureza, NaturezaMateria.optatoria);
      expect(optatoria.exigidaPor, ['QUALIDADE DE SOFTWARE 2']);
      expect(optatoria.conquista, ConquistaMateria.aproveitamento);
      expect(optatoria.dependentes, 1);

      // FGA0158 não tem pré-requisito, mas libera FGA0161.
      final calculo1 = etiquetasDaMateria(curso.materias[0], resultado);
      expect(calculo1.preRequisitosCumpridos, isNull);
      expect(calculo1.dependentes, 1);

      // FGA0161 tem pré-requisito cumprido (FGA0158 aprovada).
      final calculo2 = etiquetasDaMateria(curso.materias[1], resultado);
      expect(calculo2.preRequisitosCumpridos, isTrue);

      // FGA0211 exige a optativa, que está CUMP → cumprido.
      final qualidade = etiquetasDaMateria(curso.materias[3], resultado);
      expect(qualidade.preRequisitosCumpridos, isTrue);
      expect(qualidade.natureza, NaturezaMateria.obrigatoria);
    });

    test('visitante mantém a natureza mas perde o indicador', () {
      final curso = cursoFixture();
      final resultado = resolverStatus(curso: curso);

      final optatoria = etiquetasDaMateria(curso.materias[2], resultado);
      expect(optatoria.natureza, NaturezaMateria.optatoria);
      expect(optatoria.conquista, isNull);
      expect(optatoria.temIndicadorPreRequisito, isFalse);
    });

    test('optatória também sai de pré-requisito por expressão E/OU', () {
      final curso = cursoFixture();
      // Formato novo do banco: sem id_materia_requisito, a regra vive na
      // expressão. Sem ler a expressão, nenhuma optatória seria detectada.
      curso.preRequisitos = [
        PreRequisitoModel(
          idPreRequisito: 3,
          idMateria: 8,
          idMateriaRequisito: 0,
          codigoMateriaRequisito: '',
          nomeMateriaRequisito: '',
          expressaoOriginal: '( CIC0197 OU FGA0158 )',
        ),
      ];
      final resultado = resolverStatus(curso: curso);

      expect(resultado.obrigatoriasQueExigem('CIC0197'), ['FGA0211']);
      expect(resultado.dependentesDe('CIC0197'), 1);
      expect(resultado.dependentesDe('FGA0158'), 1);
    });

    test('pré-requisito pendente marca ! na matéria bloqueada', () {
      final curso = cursoFixture();
      final resultado = resolverStatus(
        curso: curso,
        dados: DadosFluxogramaUser(
          nomeCurso: 'ENGENHARIA DE SOFTWARE',
          matrizCurricular: '6360/2',
          dadosFluxograma: const [],
        ),
      );

      final calculo2 = etiquetasDaMateria(curso.materias[1], resultado);
      expect(calculo2.preRequisitosCumpridos, isFalse);
    });
  });
}
