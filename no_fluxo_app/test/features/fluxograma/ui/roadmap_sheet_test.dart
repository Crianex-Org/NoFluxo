import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/services/auth_service.dart';
import 'package:no_fluxo_app/features/fluxograma/data/fluxograma_repository.dart';
import 'package:no_fluxo_app/features/fluxograma/domain/status_resolver.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/fluxograma_screen.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/materia_details_sheet.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/roadmap_materia_sheet.dart';

// ── Fakes ────────────────────────────────────────────────────────────────────

class RepositorioFake implements FluxogramaRepository {
  RepositorioFake({
    this.cursos = const [],
    this.matrizes = const [],
    this.curso,
  });

  final List<CursoResumo> cursos;
  final List<MatrizResumo> matrizes;
  final CursoModel? curso;

  @override
  Future<List<CursoResumo>> buscarCursos() async => cursos;

  @override
  Future<List<MatrizResumo>> buscarMatrizes(int idCurso) async => matrizes;

  @override
  Future<MatrizResumo?> buscarMatrizPorCurriculo(
    String curriculoCompleto,
  ) async => matrizes.isEmpty ? null : matrizes.first;

  @override
  Future<CursoModel> buscarCursoDaMatriz(MatrizResumo matriz) async {
    final resultado = curso;
    if (resultado == null) throw Exception('sem curso no fake');
    return resultado;
  }
}

class AuthFake extends AuthNotifier {
  AuthFake(this._estado);

  final AuthState _estado;

  @override
  Future<AuthState> build() async => _estado;
}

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

PreRequisitoModel _linha({
  required int id,
  required int idMateria,
  required String requisito,
}) {
  return PreRequisitoModel(
    idPreRequisito: id,
    idMateria: idMateria,
    idMateriaRequisito: 0,
    codigoMateriaRequisito: requisito,
    nomeMateriaRequisito: requisito,
  );
}

/// APC (1º) libera OO (2º), que libera MDS2 (3º) — a cadeia do enunciado.
CursoModel _cursoFixture() {
  final curso = CursoModel(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    idCurso: 10,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: [
      _materia('FGA0003', 'APC', id: 1, nivel: 1),
      _materia('FGA0073', 'ORIENTAÇÃO A OBJETOS', id: 2, nivel: 2),
      _materia('FGA0208', 'MÉTODOS DE DESENVOLVIMENTO 2', id: 3, nivel: 3),
    ],
    semestres: 3,
    preRequisitos: [
      _linha(id: 1, idMateria: 2, requisito: 'FGA0003'),
      _linha(id: 2, idMateria: 3, requisito: 'FGA0073'),
    ],
  );
  curso.populatePrerequisites();
  return curso;
}

const _matrizFixture = MatrizResumo(
  idMatriz: 5,
  idCurso: 10,
  curriculoCompleto: '6360/2',
);

UserModel _usuario() {
  return UserModel(
    idUser: 1,
    email: 'aluno@unb.br',
    nomeCompleto: 'Aluno Teste',
    dadosFluxograma: DadosFluxogramaUser(
      nomeCurso: 'ENGENHARIA DE SOFTWARE',
      matrizCurricular: '6360/2',
      dadosFluxograma: [
        [DadosMateria(codigoMateria: 'FGA0003', status: 'APR', mencao: 'MS')],
      ],
    ),
  );
}

Widget _app(CursoModel curso) {
  return ProviderScope(
    overrides: [
      fluxogramaRepositoryProvider.overrideWithValue(
        RepositorioFake(matrizes: const [_matrizFixture], curso: curso),
      ),
      authProvider.overrideWith(() => AuthFake(AuthState.loggedIn(_usuario()))),
    ],
    child: const MaterialApp(home: FluxogramaScreen()),
  );
}

/// Só o que está DENTRO da folha do roadmap (a tela do fluxograma segue
/// montada atrás do modal e repete os mesmos códigos).
Finder _naFolha(Finder alvo) =>
    find.descendant(of: find.byType(RoadmapMateriaSheet), matching: alvo);

/// O card de [codigo] na faixa [secao] (`libera` ou `ate`).
Finder _card(String secao, String codigo) =>
    find.byKey(chaveCardRoadmap(secao, codigo));

/// Abre a folha do roadmap segurando o card de [codigo] no fluxograma.
Future<void> _segurarCard(WidgetTester tester, String codigo) async {
  await tester.pumpWidget(_app(_cursoFixture()));
  await tester.pumpAndSettle();
  await tester.longPress(find.text(codigo));
  await tester.pumpAndSettle();
}

// ── Testes ───────────────────────────────────────────────────────────────────

void main() {
  testWidgets('segurar um card abre a folha do roadmap', (tester) async {
    await _segurarCard(tester, 'FGA0003');

    expect(find.byType(RoadmapMateriaSheet), findsOneWidget);
    expect(find.text('O que esta matéria libera'), findsOneWidget);
    expect(find.text('Até esta matéria'), findsOneWidget);
    // O toque simples continua abrindo os detalhes: nada de sheet de detalhes.
    expect(find.byType(MateriaDetailsSheet), findsNothing);
  });

  testWidgets('o toque simples segue abrindo o modal de detalhes', (
    tester,
  ) async {
    await tester.pumpWidget(_app(_cursoFixture()));
    await tester.pumpAndSettle();

    await tester.tap(find.text('FGA0003'));
    await tester.pumpAndSettle();

    expect(find.byType(MateriaDetailsSheet), findsOneWidget);
    expect(find.byType(RoadmapMateriaSheet), findsNothing);
  });

  testWidgets('arrastar as colunas do fluxograma não abre o roadmap', (
    tester,
  ) async {
    await tester.pumpWidget(_app(_cursoFixture()));
    await tester.pumpAndSettle();

    // O fluxograma rola na horizontal: um arrasto que começa em cima do card
    // vence o long-press na arena de gestos e não deve abrir nada.
    await tester.drag(find.text('FGA0003'), const Offset(-150, 0));
    await tester.pumpAndSettle();

    expect(find.byType(RoadmapMateriaSheet), findsNothing);
    expect(find.byType(MateriaDetailsSheet), findsNothing);
  });

  testWidgets('a seção "libera" mostra SÓ o nível direto', (tester) async {
    await _segurarCard(tester, 'FGA0003');

    // Origem destacada + o que ela destrava direto (OO).
    expect(_naFolha(find.text('Você está aqui')), findsOneWidget);
    expect(_card('libera', 'FGA0003'), findsOneWidget);
    expect(_card('libera', 'FGA0073'), findsOneWidget);

    // MDS2 é liberada por OO, não por APC: NÃO entra nesta folha — a cadeia
    // transitiva enchia a tela. Percorre-se tocando no card (teste abaixo).
    expect(_card('libera', 'FGA0208'), findsNothing);

    // Ordem da esquerda para a direita: origem → direta.
    double x(String codigo) => tester.getCenter(_card('libera', codigo)).dx;
    expect(x('FGA0003'), lessThan(x('FGA0073')));

    // A matéria de origem não tem pré-requisitos: estado vazio honesto.
    expect(find.text('Esta matéria não tem pré-requisitos.'), findsOneWidget);
  });

  testWidgets('tocar numa matéria liberada abre o roadmap DELA (percorre a '
      'corrente um passo por vez)', (tester) async {
    await _segurarCard(tester, 'FGA0003');
    expect(_card('libera', 'FGA0208'), findsNothing);

    // Toca em OO: abre o roadmap de OO, onde MDS2 aparece como direta.
    await tester.tap(_card('libera', 'FGA0073'));
    await tester.pumpAndSettle();

    expect(_card('libera', 'FGA0073'), findsWidgets);
    expect(_card('libera', 'FGA0208'), findsOneWidget);
  });

  testWidgets('a seção "até esta matéria" termina na própria matéria', (
    tester,
  ) async {
    await _segurarCard(tester, 'FGA0208');

    expect(
      find.text('Esta matéria não é pré-requisito de nenhuma outra.'),
      findsOneWidget,
    );

    // Cadeia para trás: APC → OO → MDS2 (a origem por último).
    double x(String codigo) => tester.getCenter(_card('ate', codigo)).dx;
    expect(x('FGA0003'), lessThan(x('FGA0073')));
    expect(x('FGA0073'), lessThan(x('FGA0208')));
  });

  testWidgets('tocar no card da PRÓPRIA matéria abre os detalhes dela', (
    tester,
  ) async {
    await _segurarCard(tester, 'FGA0003');

    // O card de origem ("Você está aqui") é o atalho para os detalhes; os
    // demais levam ao roadmap daquela matéria.
    await tester.tap(_card('libera', 'FGA0003'));
    await tester.pumpAndSettle();

    expect(find.byType(MateriaDetailsSheet), findsOneWidget);
  });

  testWidgets('cadeia "OU" marca a ligação como uma das opções', (
    tester,
  ) async {
    final curso = CursoModel(
      nomeCurso: 'ENGENHARIA DE SOFTWARE',
      matrizCurricular: '6360/2',
      idCurso: 10,
      totalCreditos: null,
      classificacao: '',
      tipoCurso: '',
      materias: [
        _materia('FGA0003', 'APC', id: 1, nivel: 1),
        _materia('FGA0004', 'ALGORITMOS', id: 2, nivel: 1),
        _materia('FGA0073', 'ORIENTAÇÃO A OBJETOS', id: 3, nivel: 2),
      ],
      semestres: 2,
      preRequisitos: [
        PreRequisitoModel(
          idPreRequisito: 1,
          idMateria: 3,
          idMateriaRequisito: 0,
          codigoMateriaRequisito: '',
          nomeMateriaRequisito: '',
          expressaoLogica: 'FGA0003 OU FGA0004',
        ),
      ],
    );
    curso.populatePrerequisites();

    await tester.pumpWidget(_app(curso));
    await tester.pumpAndSettle();
    await tester.longPress(find.text('FGA0003'));
    await tester.pumpAndSettle();

    expect(_naFolha(find.text('uma das opções')), findsOneWidget);
    expect(
      find.textContaining('Seta pontilhada'),
      findsOneWidget,
      reason: 'a legenda explica a ligação parcial',
    );
  });

  testWidgets('cabe numa tela pequena (320x568) sem estourar o layout', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await _segurarCard(tester, 'FGA0073');

    expect(find.byType(RoadmapMateriaSheet), findsOneWidget);
    expect(_card('libera', 'FGA0208'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('a folha não some ao rolar o roadmap na horizontal', (
    tester,
  ) async {
    await _segurarCard(tester, 'FGA0003');

    final faixa = find
        .descendant(
          of: find.byType(RoadmapMateriaSheet),
          matching: find.byType(SingleChildScrollView),
        )
        .first;

    await tester.drag(faixa, const Offset(-120, 0));
    await tester.pumpAndSettle();

    // Arrastar de lado percorre o roadmap; a folha continua aberta.
    expect(find.byType(RoadmapMateriaSheet), findsOneWidget);
  });

  testWidgets('status da matéria colore o card do roadmap', (tester) async {
    await _segurarCard(tester, 'FGA0003');

    // APC está aprovada no histórico do fake.
    expect(_naFolha(find.text(StatusMateria.concluida.label)), findsWidgets);
  });
}
