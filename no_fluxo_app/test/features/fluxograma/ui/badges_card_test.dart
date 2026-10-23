import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:no_fluxo_app/features/fluxograma/data/fluxograma_repository.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/fluxograma_screen.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/materia_badges.dart';

/// As etiquetas chegam mesmo aos cards de 150px do fluxograma — e sem
/// estourar o layout (qualquer overflow falha o teste do Flutter).

// ── Fakes ────────────────────────────────────────────────────────────────────

class _RepositorioFake implements FluxogramaRepository {
  _RepositorioFake({required this.curso});

  final CursoModel curso;

  @override
  Future<List<CursoResumo>> buscarCursos() async => const [
    CursoResumo(idCurso: 10, nomeCurso: 'ENGENHARIA DE SOFTWARE'),
  ];

  @override
  Future<List<MatrizResumo>> buscarMatrizes(int idCurso) async => const [
    _matriz,
  ];

  @override
  Future<MatrizResumo?> buscarMatrizPorCurriculo(String curriculo) async =>
      _matriz;

  @override
  Future<CursoModel> buscarCursoDaMatriz(MatrizResumo matriz) async => curso;
}

class _AuthFake extends AuthNotifier {
  _AuthFake(this._estado);

  final AuthState _estado;

  @override
  Future<AuthState> build() async => _estado;
}

const _matriz = MatrizResumo(
  idMatriz: 5,
  idCurso: 10,
  curriculoCompleto: '6360/2',
);

// ── Fixtures ─────────────────────────────────────────────────────────────────

MateriaModel _materia(
  String codigo,
  String nome, {
  required int id,
  int nivel = 1,
}) {
  return MateriaModel(
    ementa: 'Ementa de $nome.',
    idMateria: id,
    nomeMateria: nome,
    codigoMateria: codigo,
    nivel: nivel,
    creditos: 4,
  );
}

/// Matriz com um caso de cada etiqueta:
/// - FGA0158: obrigatória sem pré-requisito que libera FGA0211;
/// - EQU0001: obrigatória concluída por equivalência (`equiv.`);
/// - CIC0197: optativa exigida por FGA0211 (`optatória`) e CUMP (`aprov.`);
/// - FGA0211: obrigatória com pré-requisitos cumpridos (✓).
CursoModel _cursoFixture() {
  final materias = [
    _materia('FGA0158', 'CÁLCULO 1', id: 1, nivel: 1),
    _materia('EQU0001', 'ENGENHARIA E AMBIENTE', id: 4, nivel: 1),
    _materia('CIC0197', 'OPTATIVA EXIGIDA', id: 7, nivel: 0),
    _materia('FGA0211', 'QUALIDADE DE SOFTWARE 2', id: 8, nivel: 2),
  ];
  return CursoModel(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    idCurso: 10,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: materias,
    semestres: 2,
    preRequisitos: [
      PreRequisitoModel(
        idPreRequisito: 1,
        idMateria: 8,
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

UserModel _usuario() {
  return UserModel(
    idUser: 1,
    email: 'aluno@unb.br',
    nomeCompleto: 'Aluno Teste',
    dadosFluxograma: DadosFluxogramaUser(
      nomeCurso: 'ENGENHARIA DE SOFTWARE',
      matrizCurricular: '6360/2',
      dadosFluxograma: [
        [
          DadosMateria(codigoMateria: 'FGA0158', status: 'APR', mencao: 'MS'),
          DadosMateria(
            codigoMateria: 'EQU0001',
            status: 'APR',
            tipoDado: 'equivalencia',
          ),
          DadosMateria(codigoMateria: 'CIC0197', status: 'CUMP'),
        ],
      ],
    ),
  );
}

Widget _app(AuthState auth) {
  return ProviderScope(
    overrides: [
      fluxogramaRepositoryProvider.overrideWithValue(
        _RepositorioFake(curso: _cursoFixture()),
      ),
      authProvider.overrideWith(() => _AuthFake(auth)),
    ],
    child: const MaterialApp(home: FluxogramaScreen()),
  );
}

void main() {
  testWidgets('cards do aluno mostram equiv., aprov., optatória e ✓/libera', (
    tester,
  ) async {
    await tester.pumpWidget(_app(AuthState.loggedIn(_usuario())));
    await tester.pumpAndSettle();

    // Conquista: equivalência e aproveitamento.
    expect(find.text('equiv.'), findsOneWidget);
    expect(find.text('aprov.'), findsOneWidget);

    // Natureza: a optativa é pré-requisito de uma obrigatória.
    expect(find.text('optatória'), findsOneWidget);
    expect(find.text('opt.'), findsNothing);

    // Indicador: FGA0158 e CIC0197 liberam FGA0211; FGA0211 já pode cursar.
    expect(find.text('libera 1'), findsNWidgets(2));
    expect(find.text('✓'), findsOneWidget);

    // A legenda existe, mas recolhida — o cabeçalho não gasta espaço com ela
    // (o conteúdo expandido é coberto por legenda_test.dart).
    expect(find.text('Legenda'), findsOneWidget);
  });

  testWidgets('etiqueta carrega o texto completo no tooltip/Semantics', (
    tester,
  ) async {
    await tester.pumpWidget(_app(AuthState.loggedIn(_usuario())));
    await tester.pumpAndSettle();

    final tooltips = tester
        .widgetList<Tooltip>(find.byType(Tooltip))
        .map((t) => t.message)
        .toList();

    expect(tooltips, contains('Concluída por equivalência'));
    expect(
      tooltips.any((m) => m?.startsWith('Aproveitamento de estudos') ?? false),
      isTrue,
    );
    expect(
      tooltips.any(
        (m) => m?.contains('pré-requisito de QUALIDADE DE SOFTWARE 2') ?? false,
      ),
      isTrue,
    );
  });

  testWidgets('pior caso cabe na largura útil do card (~130px)', (
    tester,
  ) async {
    // Card de 150px com padding 10 dos dois lados. Tudo junto: indicador
    // pendente com dois dígitos + optatória + aprov. Qualquer estouro de
    // layout falha o teste.
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Center(
            child: SizedBox(
              width: 130,
              child: MateriaEtiquetas(
                etiquetas: EtiquetasMateria(
                  natureza: NaturezaMateria.optatoria,
                  conquista: ConquistaMateria.aproveitamento,
                  exigidaPor: ['QUALIDADE DE SOFTWARE 2'],
                  preRequisitosCumpridos: false,
                  dependentes: 12,
                ),
              ),
            ),
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    expect(find.text('! libera 12'), findsOneWidget);
    expect(find.text('optatória'), findsOneWidget);
    expect(find.text('aprov.'), findsOneWidget);
  });

  testWidgets('visitante não vê conquista nem indicador de pré-requisito', (
    tester,
  ) async {
    await tester.pumpWidget(_app(const AuthState.anonymous()));
    await tester.pumpAndSettle();

    // Sem histórico salvo o visitante escolhe o curso no seletor.
    await tester.tap(find.text('ENGENHARIA DE SOFTWARE'));
    await tester.pumpAndSettle();
    expect(find.text('FGA0158'), findsOneWidget);

    // A natureza é estrutural e sobrevive sem histórico (coberto no teste de
    // unidade); aqui o que importa é que o card NÃO ganha conquista nem
    // indicador de pré-requisito — não há nada cumprido para indicar.
    expect(find.text('equiv.'), findsNothing);
    expect(find.text('aprov.'), findsNothing);
    expect(find.text('✓'), findsNothing);
    expect(find.textContaining('libera'), findsNothing);
  });
}
