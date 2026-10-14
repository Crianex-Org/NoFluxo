import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:no_fluxo_app/features/fluxograma/domain/status_resolver.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/fluxograma_screen.dart';
import 'package:no_fluxo_app/features/plano/data/plano_repository.dart';
import 'package:no_fluxo_app/features/plano/domain/plano_formatura.dart';
import 'package:no_fluxo_app/features/plano/ui/plano_view.dart';

class _AuthFake extends AuthNotifier {
  final AuthState estado;
  _AuthFake(this.estado);

  @override
  Future<AuthState> build() async => estado;
}

class _PlanoRepoFake implements PlanoRepository {
  PreferenciasPlano prefs;
  PreferenciasPlano? salvas;
  int geracoes = 0;
  List<String>? ultimosConcluidos;

  _PlanoRepoFake(this.prefs);

  @override
  Future<PreferenciasPlano> carregarPreferencias(int idUser) async => prefs;

  @override
  Future<void> salvarPreferencias(
    int idUser,
    PreferenciasPlano preferencias,
  ) async => salvas = preferencias;

  @override
  Future<PlanoFormatura> gerarPlano({
    required String curriculoCompleto,
    required List<String> codigosConcluidos,
    required int semestreAtual,
    required PreferenciasPlano preferencias,
  }) async {
    geracoes++;
    ultimosConcluidos = codigosConcluidos;
    return const PlanoFormatura(
      semestresRestantes: 1,
      formaturaEstimada: '2027.1',
      emCurso: [
        MateriaEmCurso(codigo: 'FGA0161', nome: 'CÁLCULO 2', creditos: 4),
      ],
      semestres: [
        SemestrePlano(
          semestre: '2027.1',
          indice: 0,
          tipo: TipoSemestrePlano.recomendado,
          creditos: 4,
          itens: [
            MateriaPlano(
              codigo: 'FGA0170',
              nome: 'CÁLCULO 3',
              creditos: 4,
              critica: true,
              motivo: 'Libera o resto do curso',
            ),
          ],
        ),
      ],
      naoAlocadas: [],
    );
  }
}

MateriaModel _materia(String codigo, String nome, int id, int nivel) =>
    MateriaModel(
      ementa: '',
      idMateria: id,
      nomeMateria: nome,
      codigoMateria: codigo,
      nivel: nivel,
      creditos: 4,
    );

FluxogramaResolvido _resolvido() {
  final curso = CursoModel(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    idCurso: 10,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: [
      _materia('FGA0158', 'CÁLCULO 1', 1, 1),
      _materia('FGA0161', 'CÁLCULO 2', 2, 2),
      _materia('FGA0170', 'CÁLCULO 3', 3, 3),
    ],
    semestres: 3,
    preRequisitos: [
      PreRequisitoModel(
        idPreRequisito: 1,
        idMateria: 3,
        idMateriaRequisito: 2,
        codigoMateriaRequisito: 'FGA0161',
        nomeMateriaRequisito: 'CÁLCULO 2',
      ),
    ],
  )..populatePrerequisites();
  final dados = DadosFluxogramaUser(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    semestreAtual: 2,
    dadosFluxograma: [
      [
        DadosMateria(codigoMateria: 'FGA0158', status: 'APR', mencao: 'MS'),
        DadosMateria(codigoMateria: 'FGA0161', status: 'MATR', mencao: '-'),
      ],
    ],
  );
  return FluxogramaResolvido(
    curso: curso,
    dados: dados,
    resultado: resolverStatus(curso: curso, dados: dados),
    colunas: const [],
    optatorias: const {},
  );
}

Widget _app(_PlanoRepoFake repo) => ProviderScope(
  overrides: [
    authProvider.overrideWith(
      () => _AuthFake(
        AuthState.loggedIn(
          UserModel(idUser: 7, email: 'a@unb.br', nomeCompleto: 'Aluno'),
        ),
      ),
    ),
    planoRepositoryProvider.overrideWithValue(repo),
    resultadoStatusProvider.overrideWithValue(_resolvido()),
  ],
  child: const MaterialApp(
    home: Scaffold(body: SingleChildScrollView(child: PlanoView())),
  ),
);

void main() {
  testWidgets('primeira vez: configura e gera o plano salvando preferências', (
    tester,
  ) async {
    final repo = _PlanoRepoFake(const PreferenciasPlano());
    await tester.pumpWidget(_app(repo));
    await tester.pumpAndSettle();

    expect(find.text('Gerar meu plano'), findsOneWidget);
    await tester.tap(find.text('Velocidade'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Gerar meu plano'));
    await tester.pumpAndSettle();

    expect(repo.geracoes, 1);
    expect(repo.salvas?.onboardingConcluido, isTrue);
    expect(repo.salvas?.objetivo, ObjetivoPlano.velocidade);
    expect(repo.ultimosConcluidos, contains('FGA0158'));

    expect(find.text('2027.1'), findsWidgets);
    expect(find.text('FGA0170'), findsOneWidget);
    expect(find.text('Crítica'), findsOneWidget);
    expect(find.text('EM CURSO'), findsOneWidget);
    expect(find.text('RECOMENDADO'), findsOneWidget);
  });

  testWidgets('com preferências salvas gera direto; toque mostra ações', (
    tester,
  ) async {
    final repo = _PlanoRepoFake(
      const PreferenciasPlano(onboardingConcluido: true),
    );
    await tester.pumpWidget(_app(repo));
    await tester.pumpAndSettle();

    expect(find.text('Gerar meu plano'), findsNothing);
    expect(repo.geracoes, 1);

    await tester.tap(find.text('FGA0170'));
    await tester.pumpAndSettle();
    expect(find.text('Turmas'), findsOneWidget);
    expect(find.text('Adiar'), findsOneWidget);

    await tester.tap(find.text('Adiar'));
    await tester.pumpAndSettle();
    expect(repo.geracoes, 2);
    expect(repo.salvas?.adiar, ['FGA0170']);
  });
}
