import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:no_fluxo_app/features/fluxograma/data/fluxograma_repository.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/fluxograma_screen.dart';

/// Repositório fake mínimo: só o necessário para a tela renderizar o
/// fluxograma (e, com ele, o cabeçalho com a legenda).
class _RepoFake implements FluxogramaRepository {
  @override
  Future<List<CursoResumo>> buscarCursos() async => const [];

  @override
  Future<List<MatrizResumo>> buscarMatrizes(int idCurso) async => const [
    _matriz,
  ];

  @override
  Future<MatrizResumo?> buscarMatrizPorCurriculo(String c) async => _matriz;

  @override
  Future<CursoModel> buscarCursoDaMatriz(MatrizResumo matriz) async => _curso();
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

CursoModel _curso() {
  final curso = CursoModel(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    idCurso: 10,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: [
      MateriaModel(
        ementa: '',
        idMateria: 1,
        nomeMateria: 'CÁLCULO 1',
        codigoMateria: 'FGA0158',
        nivel: 1,
        creditos: 6,
      ),
    ],
    semestres: 1,
  );
  return curso;
}

Widget _app() => ProviderScope(
  overrides: [
    fluxogramaRepositoryProvider.overrideWithValue(_RepoFake()),
    authProvider.overrideWith(
      () => _AuthFake(
        AuthState.loggedIn(
          UserModel(
            idUser: 1,
            email: 'a@unb.br',
            nomeCompleto: 'Aluno',
            dadosFluxograma: DadosFluxogramaUser(
              nomeCurso: 'ENGENHARIA DE SOFTWARE',
              matrizCurricular: '6360/2',
              dadosFluxograma: const [],
            ),
          ),
        ),
      ),
    ),
  ],
  child: const MaterialApp(home: FluxogramaScreen()),
);

void main() {
  testWidgets('legenda começa recolhida — só o rótulo aparece', (tester) async {
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    expect(find.text('Legenda'), findsOneWidget);
    // Conteúdo escondido: nem status nem etiquetas ocupam o cabeçalho.
    expect(find.text('Concluída'), findsNothing);
    expect(find.text('por equivalência'), findsNothing);
    expect(find.byIcon(Icons.chevron_right), findsOneWidget);
  });

  testWidgets('tocar expande e mostra status + etiquetas reais', (
    tester,
  ) async {
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Legenda'));
    await tester.pumpAndSettle();

    expect(find.byIcon(Icons.expand_more), findsOneWidget);
    // Status
    expect(find.text('Concluída'), findsOneWidget);
    expect(find.text('Bloqueada'), findsOneWidget);
    // Etiquetas: a amostra real ao lado da explicação
    expect(find.text('opt.'), findsOneWidget);
    expect(find.text('optativa'), findsOneWidget);
    expect(find.text('equiv.'), findsOneWidget);
    expect(find.text('por equivalência'), findsOneWidget);
    expect(find.text('aprov.'), findsOneWidget);
    expect(find.text('mód. livre'), findsOneWidget);
    // Indicadores
    expect(find.textContaining('libera N'), findsOneWidget);
  });

  testWidgets('tocar de novo recolhe', (tester) async {
    await tester.pumpWidget(_app());
    await tester.pumpAndSettle();

    await tester.tap(find.text('Legenda'));
    await tester.pumpAndSettle();
    expect(find.text('Concluída'), findsOneWidget);

    await tester.tap(find.text('Legenda'));
    await tester.pumpAndSettle();
    expect(find.text('Concluída'), findsNothing);
  });
}
