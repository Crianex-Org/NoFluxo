import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/core/models/curso_model.dart';
import 'package:no_fluxo_app/core/models/equivalencia_model.dart';
import 'package:no_fluxo_app/core/models/materia_model.dart';
import 'package:no_fluxo_app/core/models/user_model.dart';
import 'package:no_fluxo_app/core/theme/app_theme.dart';
import 'package:no_fluxo_app/features/fluxograma/domain/status_resolver.dart';
import 'package:no_fluxo_app/features/fluxograma/ui/materia_details_sheet.dart';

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

/// CÁLCULO 1 ← CÁLCULO 2 ← MÉTODOS NUMÉRICOS, com uma equivalência para
/// CÁLCULO 2 e uma optativa que também depende de CÁLCULO 2.
CursoModel _cursoFixture() {
  final materias = [
    _materia('FGA0158', 'CÁLCULO 1', id: 1, nivel: 1),
    _materia('FGA0161', 'CÁLCULO 2', id: 2, nivel: 2),
    _materia('FGA0210', 'MÉTODOS NUMÉRICOS', id: 3, nivel: 3),
    _materia('FGA0999', 'TÓPICOS ESPECIAIS', id: 4, nivel: 0),
  ];
  final curso = CursoModel(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    idCurso: 10,
    totalCreditos: null,
    classificacao: '',
    tipoCurso: '',
    materias: materias,
    semestres: 3,
    equivalencias: [
      EquivalenciaModel(
        idEquivalencia: 1,
        codigoMateriaOrigem: 'FGA0161',
        nomeMateriaOrigem: 'CÁLCULO 2',
        codigoMateriaEquivalente: 'MAT0025',
        nomeMateriaEquivalente: 'CÁLCULO 2 (MAT)',
        expressao: 'MAT0025',
      ),
    ],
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
        idMateria: 3,
        idMateriaRequisito: 2,
        codigoMateriaRequisito: 'FGA0161',
        nomeMateriaRequisito: 'CÁLCULO 2',
      ),
      PreRequisitoModel(
        idPreRequisito: 3,
        idMateria: 4,
        idMateriaRequisito: 2,
        codigoMateriaRequisito: 'FGA0161',
        nomeMateriaRequisito: 'CÁLCULO 2',
      ),
    ],
  );
  curso.populatePrerequisites();
  return curso;
}

DadosFluxogramaUser _historico() {
  return DadosFluxogramaUser(
    nomeCurso: 'ENGENHARIA DE SOFTWARE',
    matrizCurricular: '6360/2',
    dadosFluxograma: [
      [
        DadosMateria(
          codigoMateria: 'FGA0158',
          status: 'APR',
          mencao: 'MS',
          professor: 'FULANO DE TAL',
          anoPeriodo: '2024.1',
        ),
      ],
    ],
  );
}

/// Sobe o sheet direto (sem a tela do fluxograma) numa surface de celular.
Future<void> _abrirSheet(
  WidgetTester tester, {
  required String codigo,
  bool comHistorico = true,
}) async {
  final curso = _cursoFixture();
  final dados = comHistorico ? _historico() : null;
  final resultado = resolverStatus(curso: curso, dados: dados);
  final materia = curso.materias.firstWhere((m) => m.codigoMateria == codigo);

  await tester.pumpWidget(
    MaterialApp(
      theme: AppTheme.dark(),
      home: Scaffold(
        body: MateriaDetailsSheet(
          materia: materia,
          curso: curso,
          resultado: resultado,
          dadosUsuario: encontrarDadosDaMateria(dados, codigo),
          dados: dados,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Future<void> _tocarAba(WidgetTester tester, String aba) async {
  await tester.tap(find.widgetWithText(Tab, aba));
  await tester.pumpAndSettle();
}

void main() {
  setUp(() {
    // Tela de celular: garante que cabeçalho + abas não comem o conteúdo.
    TestWidgetsFlutterBinding.ensureInitialized();
  });

  testWidgets('cabeçalho traz código, status, nome e créditos', (tester) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await _abrirSheet(tester, codigo: 'FGA0161');

    expect(find.text('FGA0161'), findsOneWidget);
    expect(find.text('CÁLCULO 2'), findsOneWidget);
    expect(find.text('4 créditos'), findsOneWidget);
    expect(find.text('Disponível'), findsWidgets);
  });

  testWidgets('as 4 abas aparecem e a Info abre por padrão', (tester) async {
    await _abrirSheet(tester, codigo: 'FGA0161');

    for (final aba in ['Info', 'Pré-requisitos', 'Equivalências', 'Turmas']) {
      expect(find.widgetWithText(Tab, aba), findsOneWidget);
    }

    // Info é a aba inicial.
    expect(find.text('Ementa'), findsOneWidget);
    expect(find.text('Ementa de CÁLCULO 2.'), findsOneWidget);
    expect(find.text('Semestre'), findsOneWidget);
  });

  testWidgets('chips do histórico aparecem no cabeçalho', (tester) async {
    await _abrirSheet(tester, codigo: 'FGA0158');

    expect(find.text('Status (SIGAA): APR'), findsOneWidget);
    expect(find.text('Semestre cursado: 2024.1'), findsOneWidget);
    expect(find.text('Menção: MS'), findsOneWidget);
    expect(find.text('Prof: FULANO DE TAL'), findsOneWidget);
  });

  testWidgets('aba Pré-requisitos lista a cadeia em camadas com status', (
    tester,
  ) async {
    await _abrirSheet(tester, codigo: 'FGA0210');
    await _tocarAba(tester, 'Pré-requisitos');

    // Nível 1 = pré-requisito direto; nível 2 = pré-requisito dele.
    expect(find.text('Nível 1'), findsOneWidget);
    expect(find.text('Pré-requisitos diretos'), findsOneWidget);
    expect(find.text('Nível 2'), findsOneWidget);
    expect(find.text('Antes disso (nível 2)'), findsOneWidget);

    expect(find.text('CÁLCULO 2'), findsOneWidget);
    expect(find.text('CÁLCULO 1'), findsOneWidget);
    // Status de cada matéria da cadeia (CÁLCULO 1 aprovada no histórico).
    expect(find.text('Concluída'), findsWidgets);
  });

  testWidgets('matéria sem pré-requisito explica e mostra o que libera', (
    tester,
  ) async {
    await _abrirSheet(tester, codigo: 'FGA0158');
    await _tocarAba(tester, 'Pré-requisitos');

    expect(find.text('Esta matéria não tem pré-requisitos.'), findsOneWidget);
    expect(find.text('Libera 1 matéria'), findsOneWidget);
    expect(find.text('CÁLCULO 2'), findsOneWidget);
  });

  testWidgets('"Libera N matérias" lista os dependentes diretos', (
    tester,
  ) async {
    await _abrirSheet(tester, codigo: 'FGA0161');
    await _tocarAba(tester, 'Pré-requisitos');

    expect(find.text('Libera 2 matérias'), findsOneWidget);
    expect(find.text('MÉTODOS NUMÉRICOS'), findsOneWidget);
    expect(find.text('TÓPICOS ESPECIAIS'), findsOneWidget);
  });

  testWidgets('tocar numa matéria da cadeia navega e "Voltar" retorna', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390, 844);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await _abrirSheet(tester, codigo: 'FGA0210');
    await _tocarAba(tester, 'Pré-requisitos');

    // Entra em CÁLCULO 2 (pré-requisito direto) sem sair do modal.
    await tester.tap(find.text('CÁLCULO 2'));
    await tester.pumpAndSettle();

    expect(find.text('FGA0161'), findsOneWidget);
    expect(find.text('Voltar para FGA0210'), findsOneWidget);
    // Continua na aba de pré-requisitos, agora com a cadeia da nova matéria.
    expect(find.text('CÁLCULO 1'), findsWidgets);

    // Segundo salto: percorre a cadeia matéria a matéria.
    await tester.tap(find.text('CÁLCULO 1').first);
    await tester.pumpAndSettle();
    expect(find.text('Voltar para FGA0161'), findsOneWidget);

    // E volta, passo a passo, até a matéria de origem.
    await tester.tap(find.text('Voltar para FGA0161'));
    await tester.pumpAndSettle();
    expect(find.text('Voltar para FGA0210'), findsOneWidget);

    await tester.tap(find.text('Voltar para FGA0210'));
    await tester.pumpAndSettle();
    expect(find.textContaining('Voltar para'), findsNothing);
    expect(find.text('MÉTODOS NUMÉRICOS'), findsOneWidget);
  });

  testWidgets('navegar na cadeia traz o histórico da matéria visitada', (
    tester,
  ) async {
    await _abrirSheet(tester, codigo: 'FGA0161');
    await _tocarAba(tester, 'Pré-requisitos');

    await tester.tap(find.text('CÁLCULO 1'));
    await tester.pumpAndSettle();

    expect(find.text('Menção: MS'), findsOneWidget);
  });

  testWidgets('aba Equivalências mostra as regras da matéria', (tester) async {
    await _abrirSheet(tester, codigo: 'FGA0161');
    await _tocarAba(tester, 'Equivalências');

    expect(find.text('MAT0025'), findsOneWidget);
    expect(find.text('Geral'), findsOneWidget);
  });

  testWidgets('aba Equivalências sem regras explica o vazio', (tester) async {
    await _abrirSheet(tester, codigo: 'FGA0158');
    await _tocarAba(tester, 'Equivalências');

    expect(find.text('Nenhuma equivalência registrada.'), findsOneWidget);
  });

  testWidgets('aba Turmas mantém o botão "Ver turmas"', (tester) async {
    await _abrirSheet(tester, codigo: 'FGA0161');
    await _tocarAba(tester, 'Turmas');

    expect(find.text('Ver turmas'), findsOneWidget);
  });

  testWidgets('em tela pequena o conteúdo da aba continua alcançável', (
    tester,
  ) async {
    // Regressão do bug de rodapé sumindo no mobile: cabeçalho + TabBar não
    // podem empurrar o conteúdo para fora — tudo mora no mesmo scroll.
    tester.view.physicalSize = const Size(320, 568);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.reset);

    await _abrirSheet(tester, codigo: 'FGA0210');
    await _tocarAba(tester, 'Pré-requisitos');

    await tester.scrollUntilVisible(
      find.text('Não é pré-requisito de nenhuma matéria da matriz.'),
      120,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('CÁLCULO 1'), findsWidgets);
  });
}
