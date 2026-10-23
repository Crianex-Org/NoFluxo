import 'dart:math' as math;

import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/utils/json_utils.dart';

/// Cadeia de pré-requisitos em camadas topológicas — lógica pura, sem Flutter.
///
/// Porte de `getTopologicalPrerequisiteChain` (site:
/// `src/lib/utils/curriculum-graph.ts`) para o app. No mobile a cadeia
/// substitui as setas do fluxograma: em vez de desenhar o grafo numa tela
/// pequena, o usuário percorre a cadeia matéria a matéria dentro do modal.
///
/// Diferenças em relação ao site, todas intencionais:
/// - o [CursoModel] do app não carrega co-requisitos, então o grafo é só de
///   pré-requisitos (no site os co-requisitos entravam como arestas mútuas e
///   caíam no mesmo SCC);
/// - as camadas são numeradas a partir do ALVO (nível 1 = pré-requisitos
///   diretos, nível 2 = pré-requisitos deles…), que é como a UI mobile
///   apresenta a cadeia — o site numera da raiz para o alvo;
/// - expressões E/OU viram [RegraPreRequisito] em forma disjuntiva, para a UI
///   mostrar os grupos "OU" como ALTERNATIVAS e não como obrigatórios
///   encadeados (espelho de `getLogicalCodeGroups` do site).
///
/// Ciclos: o grafo é condensado por SCC (Tarjan iterativo) antes de calcular
/// as camadas, então uma matriz com ciclo (dado sujo do SIGAA) nunca entra em
/// laço infinito — o ciclo vira uma única camada e é sinalizado em
/// [CadeiaPreRequisitos.ciclos].

// ── Modelos ─────────────────────────────────────────────────────────────────

/// Uma linha de pré-requisito já normalizada em forma disjuntiva: [opcoes] são
/// ligadas por OU e os códigos dentro de cada opção, por E.
///
/// Ex.: `( CIC0001 E MAT0025 ) OU CIC0002` →
/// `opcoes = [[CIC0001, MAT0025], [CIC0002]]`.
class RegraPreRequisito {
  /// Texto SIGAA original, quando o banco trouxe (para exibir a regra crua).
  final String? expressaoOriginal;

  /// Blocos alternativos (OU entre blocos, E dentro do bloco).
  final List<List<String>> opcoes;

  const RegraPreRequisito({required this.opcoes, this.expressaoOriginal});

  /// Mais de um bloco = o aluno escolhe uma das opções.
  bool get temAlternativas => opcoes.length > 1;

  /// Todos os códigos citados na regra (união das opções), sem repetir.
  List<String> get todosCodigos {
    final vistos = <String>{};
    final saida = <String>[];
    for (final opcao in opcoes) {
      for (final codigo in opcao) {
        if (vistos.add(codigo)) saida.add(codigo);
      }
    }
    return saida;
  }

  /// Códigos que a regra torna OBRIGATÓRIOS: só quando há uma única opção
  /// (com alternativas, nenhum código isolado é obrigatório).
  List<String> get codigosObrigatorios =>
      opcoes.length == 1 ? opcoes.single : const [];
}

/// Uma matéria dentro da cadeia.
class NoCadeia {
  /// Código normalizado (maiúsculas, sem espaços).
  final String codigo;

  /// A matéria da matriz, quando o código existe nela. Null para códigos
  /// citados em expressões mas fora do curso (ex.: requisito de outro curso).
  final MateriaModel? materia;

  /// Camada: 1 = pré-requisito direto do alvo, 2 = pré-requisito deles, etc.
  final int nivel;

  /// Falso quando a matéria só aparece dentro de um grupo "OU" — é uma
  /// alternativa, não uma exigência.
  final bool obrigatorio;

  /// Verdadeiro quando a matéria faz parte de um ciclo de pré-requisitos.
  final bool emCiclo;

  const NoCadeia({
    required this.codigo,
    required this.materia,
    required this.nivel,
    required this.obrigatorio,
    required this.emCiclo,
  });

  /// Nome da matéria; cai no código quando ela não está na matriz.
  String get nome => materia?.nomeMateria ?? codigo;
}

/// Uma camada topológica da cadeia (todas as matérias do mesmo nível).
class CamadaCadeia {
  final int nivel;
  final List<NoCadeia> materias;

  const CamadaCadeia({required this.nivel, required this.materias});
}

/// Resultado de [montarCadeiaPreRequisitos].
class CadeiaPreRequisitos {
  /// Código normalizado da matéria em foco.
  final String codigoAlvo;

  /// A matéria em foco, quando está na matriz.
  final MateriaModel? alvo;

  /// Regras diretas do alvo (para exibir "Opção 1 / Opção 2" como no site).
  final List<RegraPreRequisito> regrasDiretas;

  /// Camadas em ordem crescente de nível (1 = pré-requisitos diretos).
  final List<CamadaCadeia> camadas;

  /// Matérias da matriz que têm o alvo como pré-requisito direto — o que ele
  /// "libera". Ordenadas por semestre e código.
  final List<MateriaModel> dependentesDiretos;

  /// Ciclos encontrados (SCCs com mais de uma matéria), já normalizados.
  final List<List<String>> ciclos;

  const CadeiaPreRequisitos({
    required this.codigoAlvo,
    required this.alvo,
    required this.regrasDiretas,
    required this.camadas,
    required this.dependentesDiretos,
    required this.ciclos,
  });

  /// Sem nenhum pré-requisito (direto ou transitivo).
  bool get vazia => camadas.isEmpty;

  /// Existe pelo menos um ciclo na cadeia (dado inconsistente na matriz).
  bool get temCiclo => ciclos.isNotEmpty;

  /// Total de matérias na cadeia (soma das camadas).
  int get totalMaterias =>
      camadas.fold(0, (soma, camada) => soma + camada.materias.length);

  /// Todos os nós da cadeia, das camadas mais rasas para as mais profundas.
  List<NoCadeia> get todosOsNos => [
    for (final camada in camadas) ...camada.materias,
  ];
}

/// Uma matéria dentro da cadeia PARA FRENTE (o que o alvo libera).
class NoLiberacao {
  /// Código normalizado (maiúsculas, sem espaços).
  final String codigo;

  /// A matéria da matriz. Sempre preenchida: só entra na cadeia para frente
  /// quem tem uma linha de pré-requisito na matriz do curso.
  final MateriaModel? materia;

  /// Camada: 1 = liberada direto pelo alvo, 2 = liberada por quem ele libera…
  final int nivel;

  /// Verdadeiro quando existe um caminho de arestas OBRIGATÓRIAS do alvo até
  /// aqui — cumprir o alvo é mesmo necessário para chegar nesta matéria.
  final bool obrigatorio;

  /// Verdadeiro quando TODA aresta que chega nesta matéria (dentro da cadeia)
  /// nasce de um grupo "OU": o alvo é só UMA DAS OPÇÕES para destravá-la, e a
  /// UI deve mostrar a ligação como parcial (seta pontilhada / "uma das
  /// opções") em vez de prometer que cumprir o alvo libera esta matéria.
  final bool apenasOpcao;

  /// Verdadeiro quando a matéria faz parte de um ciclo de pré-requisitos.
  final bool emCiclo;

  const NoLiberacao({
    required this.codigo,
    required this.materia,
    required this.nivel,
    required this.obrigatorio,
    required this.apenasOpcao,
    required this.emCiclo,
  });

  /// Nome da matéria; cai no código quando ela não está na matriz.
  String get nome => materia?.nomeMateria ?? codigo;
}

/// Uma camada da cadeia para frente (todas as matérias liberadas no mesmo
/// passo).
class CamadaLiberacao {
  final int nivel;
  final List<NoLiberacao> materias;

  const CamadaLiberacao({required this.nivel, required this.materias});

  /// A camada inteira é alcançada só por grupos "OU" — a UI pode desenhar a
  /// seta que chega nela como pontilhada.
  bool get somenteOpcoes =>
      materias.isNotEmpty && materias.every((no) => no.apenasOpcao);
}

/// Resultado de [montarCadeiaLiberacoes]: o que a matéria libera, em camadas.
class CadeiaLiberacoes {
  /// Código normalizado da matéria em foco.
  final String codigoAlvo;

  /// A matéria em foco, quando está na matriz.
  final MateriaModel? alvo;

  /// Camadas em ordem crescente (1 = liberadas diretamente pelo alvo).
  final List<CamadaLiberacao> camadas;

  /// Ciclos encontrados (SCCs com mais de uma matéria), já normalizados.
  final List<List<String>> ciclos;

  const CadeiaLiberacoes({
    required this.codigoAlvo,
    required this.alvo,
    required this.camadas,
    required this.ciclos,
  });

  /// A matéria não é pré-requisito de nenhuma outra.
  bool get vazia => camadas.isEmpty;

  /// Existe pelo menos um ciclo na cadeia (dado inconsistente na matriz).
  bool get temCiclo => ciclos.isNotEmpty;

  /// Alguma matéria é alcançada só por grupo "OU" (liberação parcial).
  bool get temOpcoes => todosOsNos.any((no) => no.apenasOpcao);

  /// Total de matérias liberadas (soma das camadas).
  int get totalMaterias =>
      camadas.fold(0, (soma, camada) => soma + camada.materias.length);

  /// Todos os nós, das camadas mais rasas para as mais profundas.
  List<NoLiberacao> get todosOsNos => [
    for (final camada in camadas) ...camada.materias,
  ];
}

// ── API pública ─────────────────────────────────────────────────────────────

/// Monta a cadeia de pré-requisitos de [codigoMateria] dentro de [curso].
///
/// A camada 1 traz os pré-requisitos diretos; a 2, os pré-requisitos deles, e
/// assim por diante. Uma matéria que aparece em mais de um caminho fica na
/// camada MAIS PROFUNDA (caminho mais longo), garantindo que ela sempre
/// apareça antes de quem depende dela na leitura de baixo para cima.
CadeiaPreRequisitos montarCadeiaPreRequisitos({
  required CursoModel curso,
  required String codigoMateria,
}) {
  final alvo = _norm(codigoMateria);
  final materiaPorCodigo = <String, MateriaModel>{
    for (final materia in curso.materias) _norm(materia.codigoMateria): materia,
  };
  final regrasPorCodigo = regrasPreRequisitoDoCurso(curso);

  if (alvo.isEmpty) {
    return CadeiaPreRequisitos(
      codigoAlvo: alvo,
      alvo: null,
      regrasDiretas: const [],
      camadas: const [],
      dependentesDiretos: const [],
      ciclos: const [],
    );
  }

  final regrasDiretas = regrasPorCodigo[alvo] ?? const <RegraPreRequisito>[];

  // ── Fecho de pré-requisitos (DFS iterativo; `visitados` corta ciclos) ─────
  final noGrafo = <String>{alvo};
  final pilha = <String>[alvo];
  while (pilha.isNotEmpty) {
    final atual = pilha.removeLast();
    for (final codigo in _preRequisitosDe(regrasPorCodigo, atual)) {
      if (noGrafo.add(codigo)) pilha.add(codigo);
    }
  }

  // Adjacência restrita ao subgrafo (matéria → seus pré-requisitos).
  final adjacencia = <String, Set<String>>{
    for (final codigo in noGrafo)
      codigo: _preRequisitosDe(
        regrasPorCodigo,
        codigo,
      ).where(noGrafo.contains).toSet(),
  };

  // ── Condensação por SCC: ciclos viram um único vértice ────────────────────
  final componentes = _tarjanScc(noGrafo, adjacencia);
  final idDoComponente = <String, int>{};
  for (var i = 0; i < componentes.length; i++) {
    for (final codigo in componentes[i]) {
      idDoComponente[codigo] = i;
    }
  }

  final arestas = <int, Set<int>>{
    for (var i = 0; i < componentes.length; i++) i: <int>{},
  };
  final grauEntrada = List<int>.filled(componentes.length, 0);
  for (final origem in noGrafo) {
    final co = idDoComponente[origem]!;
    for (final destino in adjacencia[origem]!) {
      final cd = idDoComponente[destino]!;
      if (co == cd) continue;
      if (arestas[co]!.add(cd)) grauEntrada[cd]++;
    }
  }

  // Nível = maior caminho desde o componente do alvo (Kahn sobre o DAG
  // condensado — sempre termina, mesmo com dado sujo).
  final nivelDoComponente = List<int>.filled(componentes.length, 0);
  final fila = <int>[
    for (var i = 0; i < componentes.length; i++)
      if (grauEntrada[i] == 0) i,
  ];
  var cabeca = 0;
  while (cabeca < fila.length) {
    final atual = fila[cabeca++];
    for (final vizinho in arestas[atual]!) {
      nivelDoComponente[vizinho] = math.max(
        nivelDoComponente[vizinho],
        nivelDoComponente[atual] + 1,
      );
      if (--grauEntrada[vizinho] == 0) fila.add(vizinho);
    }
  }

  // ── Obrigatoriedade: propaga só por regras sem alternativas ───────────────
  final obrigatorios = <String>{alvo};
  final aVisitar = <String>[alvo];
  while (aVisitar.isNotEmpty) {
    final atual = aVisitar.removeLast();
    for (final regra in regrasPorCodigo[atual] ?? const <RegraPreRequisito>[]) {
      for (final codigo in regra.codigosObrigatorios) {
        if (noGrafo.contains(codigo) && obrigatorios.add(codigo)) {
          aVisitar.add(codigo);
        }
      }
    }
  }

  final emCiclo = <String>{};
  final ciclos = <List<String>>[];
  for (final componente in componentes) {
    if (componente.length < 2) continue;
    final ordenado = [...componente]..sort();
    ciclos.add(ordenado);
    emCiclo.addAll(componente);
  }

  // ── Camadas ───────────────────────────────────────────────────────────────
  final componenteDoAlvo = idDoComponente[alvo]!;
  final porNivel = <int, List<NoCadeia>>{};
  for (final codigo in noGrafo) {
    if (codigo == alvo) continue;
    // Matéria no MESMO ciclo do alvo: é pré-requisito dele e dependente ao
    // mesmo tempo (dado inconsistente). Entra como camada 1, sinalizada.
    final nivel = idDoComponente[codigo] == componenteDoAlvo
        ? 1
        : nivelDoComponente[idDoComponente[codigo]!];
    if (nivel <= 0) continue; // defensivo: só o alvo deveria cair aqui
    porNivel
        .putIfAbsent(nivel, () => [])
        .add(
          NoCadeia(
            codigo: codigo,
            materia: materiaPorCodigo[codigo],
            nivel: nivel,
            obrigatorio: obrigatorios.contains(codigo),
            emCiclo: emCiclo.contains(codigo),
          ),
        );
  }

  final niveis = porNivel.keys.toList()..sort();
  final camadas = [
    for (final nivel in niveis)
      CamadaCadeia(
        nivel: nivel,
        materias: porNivel[nivel]!..sort(_compararNos),
      ),
  ];

  return CadeiaPreRequisitos(
    codigoAlvo: alvo,
    alvo: materiaPorCodigo[alvo],
    regrasDiretas: regrasDiretas,
    camadas: camadas,
    dependentesDiretos: _dependentes(curso, alvo, regrasPorCodigo),
    ciclos: ciclos,
  );
}

/// Matérias da matriz que têm [codigoMateria] como pré-requisito direto —
/// "o que esta matéria libera". Espelho de `getDirectDependentCodes` do site,
/// mas devolvendo as matérias já ordenadas (semestre, depois código).
List<MateriaModel> dependentesDiretos(CursoModel curso, String codigoMateria) {
  final alvo = _norm(codigoMateria);
  if (alvo.isEmpty) return const [];
  return _dependentes(curso, alvo, regrasPreRequisitoDoCurso(curso));
}

/// Monta a cadeia PARA FRENTE de [codigoMateria]: o que ela libera, camada a
/// camada e de forma TRANSITIVA (ex.: APC → OO → MDS2).
///
/// Camada 1 = quem o alvo libera direto; camada 2 = quem aqueles liberam, e
/// assim por diante. Vale a mesma regra de profundidade da cadeia para trás:
/// uma matéria alcançada por dois caminhos fica na camada MAIS PROFUNDA, para
/// nunca aparecer antes de quem a destrava (se A libera B e D, e B também
/// libera D, D é camada 2).
///
/// Regras E/OU: a aresta "X libera Y" só é OBRIGATÓRIA quando alguma regra de
/// Y exige X sem alternativa. Quando X aparece apenas dentro de grupos "OU",
/// a aresta é parcial — [NoLiberacao.apenasOpcao] marca isso para a UI dizer
/// "uma das opções" em vez de prometer que cumprir X libera Y.
///
/// Ciclos: mesmo tratamento da cadeia para trás — condensação por SCC (Tarjan
/// iterativo) antes das camadas, então dado sujo do SIGAA nunca trava nem
/// estoura a pilha; o ciclo vira uma camada só e aparece em
/// [CadeiaLiberacoes.ciclos].
CadeiaLiberacoes montarCadeiaLiberacoes({
  required CursoModel curso,
  required String codigoMateria,
}) {
  final alvo = _norm(codigoMateria);
  final materiaPorCodigo = <String, MateriaModel>{
    for (final materia in curso.materias) _norm(materia.codigoMateria): materia,
  };

  if (alvo.isEmpty) {
    return CadeiaLiberacoes(
      codigoAlvo: alvo,
      alvo: null,
      camadas: const [],
      ciclos: const [],
    );
  }

  final (:duras, :opcionais) = _grafoDeLiberacao(curso);

  Set<String> liberadasPor(String codigo) => <String>{
    ...?duras[codigo],
    ...?opcionais[codigo],
  };

  // ── Fecho para frente (DFS iterativo; `visitados` corta ciclos) ───────────
  final noGrafo = <String>{alvo};
  final pilha = <String>[alvo];
  while (pilha.isNotEmpty) {
    final atual = pilha.removeLast();
    for (final codigo in liberadasPor(atual)) {
      if (noGrafo.add(codigo)) pilha.add(codigo);
    }
  }

  if (noGrafo.length == 1) {
    return CadeiaLiberacoes(
      codigoAlvo: alvo,
      alvo: materiaPorCodigo[alvo],
      camadas: const [],
      ciclos: const [],
    );
  }

  // Adjacência restrita ao subgrafo (matéria → quem ela libera).
  final adjacencia = <String, Set<String>>{
    for (final codigo in noGrafo)
      codigo: liberadasPor(codigo).where(noGrafo.contains).toSet(),
  };

  // ── Condensação por SCC: ciclos viram um único vértice ────────────────────
  final componentes = _tarjanScc(noGrafo, adjacencia);
  final idDoComponente = <String, int>{};
  for (var i = 0; i < componentes.length; i++) {
    for (final codigo in componentes[i]) {
      idDoComponente[codigo] = i;
    }
  }

  final arestas = <int, Set<int>>{
    for (var i = 0; i < componentes.length; i++) i: <int>{},
  };
  final grauEntrada = List<int>.filled(componentes.length, 0);
  for (final origem in noGrafo) {
    final co = idDoComponente[origem]!;
    for (final destino in adjacencia[origem]!) {
      final cd = idDoComponente[destino]!;
      if (co == cd) continue;
      if (arestas[co]!.add(cd)) grauEntrada[cd]++;
    }
  }

  // Nível = maior caminho desde o componente do alvo (Kahn sobre o DAG
  // condensado — sempre termina, mesmo com dado sujo).
  final nivelDoComponente = List<int>.filled(componentes.length, 0);
  final fila = <int>[
    for (var i = 0; i < componentes.length; i++)
      if (grauEntrada[i] == 0) i,
  ];
  var cabeca = 0;
  while (cabeca < fila.length) {
    final atual = fila[cabeca++];
    for (final vizinho in arestas[atual]!) {
      nivelDoComponente[vizinho] = math.max(
        nivelDoComponente[vizinho],
        nivelDoComponente[atual] + 1,
      );
      if (--grauEntrada[vizinho] == 0) fila.add(vizinho);
    }
  }

  // ── Obrigatoriedade: propaga só por arestas sem alternativa ───────────────
  final obrigatorios = <String>{alvo};
  final aVisitar = <String>[alvo];
  while (aVisitar.isNotEmpty) {
    final atual = aVisitar.removeLast();
    for (final destino in duras[atual] ?? const <String>{}) {
      if (noGrafo.contains(destino) && obrigatorios.add(destino)) {
        aVisitar.add(destino);
      }
    }
  }

  // Matéria com alguma aresta DURA chegando: a ligação desenhada é sólida.
  final comEntradaDura = <String>{};
  for (final origem in noGrafo) {
    for (final destino in duras[origem] ?? const <String>{}) {
      if (noGrafo.contains(destino)) comEntradaDura.add(destino);
    }
  }

  final emCiclo = <String>{};
  final ciclos = <List<String>>[];
  for (final componente in componentes) {
    if (componente.length < 2) continue;
    ciclos.add([...componente]..sort());
    emCiclo.addAll(componente);
  }

  // ── Camadas ───────────────────────────────────────────────────────────────
  final componenteDoAlvo = idDoComponente[alvo]!;
  final porNivel = <int, List<NoLiberacao>>{};
  for (final codigo in noGrafo) {
    if (codigo == alvo) continue;
    // Matéria no MESMO ciclo do alvo: libera e é liberada por ele ao mesmo
    // tempo (dado inconsistente). Entra como camada 1, sinalizada.
    final nivel = idDoComponente[codigo] == componenteDoAlvo
        ? 1
        : nivelDoComponente[idDoComponente[codigo]!];
    if (nivel <= 0) continue; // defensivo: só o alvo deveria cair aqui
    porNivel
        .putIfAbsent(nivel, () => [])
        .add(
          NoLiberacao(
            codigo: codigo,
            materia: materiaPorCodigo[codigo],
            nivel: nivel,
            obrigatorio: obrigatorios.contains(codigo),
            apenasOpcao: !comEntradaDura.contains(codigo),
            emCiclo: emCiclo.contains(codigo),
          ),
        );
  }

  final niveis = porNivel.keys.toList()..sort();
  return CadeiaLiberacoes(
    codigoAlvo: alvo,
    alvo: materiaPorCodigo[alvo],
    camadas: [
      for (final nivel in niveis)
        CamadaLiberacao(
          nivel: nivel,
          materias: porNivel[nivel]!..sort(_compararLiberacoes),
        ),
    ],
    ciclos: ciclos,
  );
}

/// Grafo invertido "quem libera quem", separado por força da aresta.
///
/// [duras]: X → Y quando alguma regra de Y exige X sem alternativa (cumprir Y
/// é impossível sem X). [opcionais]: X → Y quando X só aparece dentro de
/// grupos "OU" das regras de Y — é uma das opções, não a chave da porta.
({Map<String, Set<String>> duras, Map<String, Set<String>> opcionais})
_grafoDeLiberacao(CursoModel curso) {
  final regrasPorCodigo = regrasPreRequisitoDoCurso(curso);
  final duras = <String, Set<String>>{};
  final opcionais = <String, Set<String>>{};

  for (final entrada in regrasPorCodigo.entries) {
    final destino = entrada.key;
    final regras = entrada.value;
    final obrigatorios = <String>{
      for (final regra in regras) ...regra.codigosObrigatorios,
    };
    for (final regra in regras) {
      for (final origem in regra.todosCodigos) {
        if (origem == destino) continue; // auto-referência: ignora
        final destinoDe = obrigatorios.contains(origem) ? duras : opcionais;
        destinoDe.putIfAbsent(origem, () => <String>{}).add(destino);
      }
    }
  }
  return (duras: duras, opcionais: opcionais);
}

List<MateriaModel> _dependentes(
  CursoModel curso,
  String alvo,
  Map<String, List<RegraPreRequisito>> regrasPorCodigo,
) {
  final saida = <MateriaModel>[];
  for (final materia in curso.materias) {
    final regras =
        regrasPorCodigo[_norm(materia.codigoMateria)] ??
        const <RegraPreRequisito>[];
    final depende = regras.any((regra) => regra.todosCodigos.contains(alvo));
    if (depende) saida.add(materia);
  }
  saida.sort(
    (a, b) =>
        _compararMaterias(a.nivel, a.codigoMateria, b.nivel, b.codigoMateria),
  );
  return saida;
}

/// Regras de pré-requisito do curso indexadas pelo código (normalizado) da
/// matéria que as exige.
///
/// Linhas com `expressao_logica` são deduplicadas por `idPreRequisito` — o
/// backend pode expandir uma expressão em várias linhas e, sem dedup, um
/// "A OU B" viraria "A E B" (mesma regra do `status_resolver`).
Map<String, List<RegraPreRequisito>> regrasPreRequisitoDoCurso(
  CursoModel curso,
) {
  final materiaPorId = <int, MateriaModel>{
    for (final materia in curso.materias) materia.idMateria: materia,
  };

  final saida = <String, List<RegraPreRequisito>>{};
  final vistos = <String, Set<int>>{};
  final assinaturas = <String, Set<String>>{};

  for (final linha in curso.preRequisitos) {
    final materia = materiaPorId[linha.idMateria];
    if (materia == null) continue;
    final codigo = _norm(materia.codigoMateria);
    if (codigo.isEmpty) continue;

    if (linha.expressaoLogica != null) {
      final jaVistos = vistos.putIfAbsent(codigo, () => <int>{});
      if (!jaVistos.add(linha.idPreRequisito)) continue;
    }

    final opcoes = _gruposLogicos(
      linha.expressaoLogica,
      linha.expressaoOriginal,
    );
    final grupos = opcoes.isNotEmpty
        ? opcoes
        : (() {
            final requisito = _norm(linha.codigoMateriaRequisito);
            return requisito.isEmpty
                ? const <List<String>>[]
                : <List<String>>[
                    [requisito],
                  ];
          })();
    if (grupos.isEmpty) continue;

    final assinatura = grupos.map((g) => g.join('+')).join('|');
    if (!assinaturas.putIfAbsent(codigo, () => <String>{}).add(assinatura)) {
      continue;
    }

    saida
        .putIfAbsent(codigo, () => [])
        .add(
          RegraPreRequisito(
            opcoes: grupos,
            expressaoOriginal: linha.expressaoOriginal,
          ),
        );
  }
  return saida;
}

// ── Internos ────────────────────────────────────────────────────────────────

String _norm(String? codigo) => (codigo ?? '').trim().toUpperCase();

Set<String> _preRequisitosDe(
  Map<String, List<RegraPreRequisito>> regrasPorCodigo,
  String codigo,
) {
  final saida = <String>{};
  for (final regra in regrasPorCodigo[codigo] ?? const <RegraPreRequisito>[]) {
    for (final requisito in regra.todosCodigos) {
      if (requisito != codigo) saida.add(requisito);
    }
  }
  return saida;
}

int _compararLiberacoes(NoLiberacao a, NoLiberacao b) => _compararMaterias(
  a.materia?.nivel ?? 0,
  a.codigo,
  b.materia?.nivel ?? 0,
  b.codigo,
);

int _compararNos(NoCadeia a, NoCadeia b) => _compararMaterias(
  a.materia?.nivel ?? 0,
  a.codigo,
  b.materia?.nivel ?? 0,
  b.codigo,
);

/// Semestre da matriz primeiro (optativas/nível 0 por último), depois código.
int _compararMaterias(int nivelA, String codigoA, int nivelB, String codigoB) {
  final a = nivelA > 0 ? nivelA : 1 << 20;
  final b = nivelB > 0 ? nivelB : 1 << 20;
  if (a != b) return a.compareTo(b);
  return _norm(codigoA).compareTo(_norm(codigoB));
}

/// Tarjan iterativo (sem recursão: matrizes grandes não estouram a pilha).
List<List<String>> _tarjanScc(
  Iterable<String> vertices,
  Map<String, Set<String>> adjacencia,
) {
  final indice = <String, int>{};
  final baixo = <String, int>{};
  final naPilha = <String>{};
  final pilha = <String>[];
  final componentes = <List<String>>[];
  var proximoIndice = 0;

  for (final raiz in vertices) {
    if (indice.containsKey(raiz)) continue;

    indice[raiz] = proximoIndice;
    baixo[raiz] = proximoIndice;
    proximoIndice++;
    pilha.add(raiz);
    naPilha.add(raiz);

    final trabalho = <_Quadro>[
      _Quadro(raiz, (adjacencia[raiz] ?? const <String>{}).toList()),
    ];

    while (trabalho.isNotEmpty) {
      final quadro = trabalho.last;
      if (quadro.posicao < quadro.vizinhos.length) {
        final vizinho = quadro.vizinhos[quadro.posicao++];
        if (!indice.containsKey(vizinho)) {
          indice[vizinho] = proximoIndice;
          baixo[vizinho] = proximoIndice;
          proximoIndice++;
          pilha.add(vizinho);
          naPilha.add(vizinho);
          trabalho.add(
            _Quadro(
              vizinho,
              (adjacencia[vizinho] ?? const <String>{}).toList(),
            ),
          );
        } else if (naPilha.contains(vizinho)) {
          baixo[quadro.no] = math.min(baixo[quadro.no]!, indice[vizinho]!);
        }
        continue;
      }

      trabalho.removeLast();
      if (trabalho.isNotEmpty) {
        final pai = trabalho.last.no;
        baixo[pai] = math.min(baixo[pai]!, baixo[quadro.no]!);
      }
      if (baixo[quadro.no] == indice[quadro.no]) {
        final componente = <String>[];
        String atual;
        do {
          atual = pilha.removeLast();
          naPilha.remove(atual);
          componente.add(atual);
        } while (atual != quadro.no);
        componentes.add(componente);
      }
    }
  }

  return componentes;
}

class _Quadro {
  final String no;
  final List<String> vizinhos;
  int posicao = 0;

  _Quadro(this.no, this.vizinhos);
}

// ── Expressões E/OU → forma disjuntiva (espelho de getLogicalCodeGroups) ─────

/// Código de disciplina isolado (ex.: MAT0026) — mesmo regex do site.
final RegExp _codigoMateriaRegex = RegExp(r'^[A-Za-z]{2,}\d{3,}$');

List<List<String>> _gruposLogicos(dynamic expressaoLogica, String? texto) {
  final daArvore = _dedupGrupos(_gruposDaArvore(expressaoLogica));
  if (daArvore.isNotEmpty) return daArvore;
  return _dedupGrupos(_gruposDoTexto((texto ?? '').trim()));
}

List<List<String>> _gruposDaArvore(dynamic expressao) {
  if (expressao == null) return const [];
  if (expressao is String) return _gruposDoTexto(expressao);

  final mapa = asMapOrNull(expressao);
  if (mapa == null) return const [];

  final condicoes = mapa['condicoes'];
  if (condicoes is List) {
    if (condicoes.isEmpty) return const [];
    final operador = parseStringOr(mapa['operador'], 'OU').trim().toUpperCase();
    final filhos = [for (final cond in condicoes) _gruposDaArvore(cond)];
    if (operador == 'E') {
      var acumulado = <List<String>>[];
      for (final filho in filhos) {
        acumulado = _produto(acumulado, filho);
      }
      return _dedupGrupos(acumulado);
    }
    return _dedupGrupos([for (final filho in filhos) ...filho]);
  }

  final materias = mapa['materias'];
  if (materias is List) {
    final codigos = [for (final item in materias) _norm(parseStringOr(item))]
      ..removeWhere((codigo) => codigo.isEmpty);
    if (codigos.isEmpty) return const [];
    final operador = parseStringOrNull(mapa['operador'])?.trim().toUpperCase();
    if (operador == 'E') {
      return [codigos];
    }
    return [
      for (final codigo in codigos) [codigo],
    ];
  }

  return const [];
}

List<List<String>> _gruposDoTexto(String cru) {
  final expressao = _removerParentesesExternos(cru.trim());
  if (expressao.isEmpty) return const [];

  final ou = _acharOperadorPrincipal(expressao, 'OU');
  if (ou != null) {
    final esquerda = expressao.substring(0, ou).trim();
    final direita = expressao.substring(ou + 2).trim();
    return _dedupGrupos([
      ..._gruposDoTexto(esquerda),
      ..._gruposDoTexto(direita),
    ]);
  }

  final e = _acharOperadorPrincipal(expressao, 'E');
  if (e != null) {
    final esquerda = expressao.substring(0, e).trim();
    final direita = expressao.substring(e + 1).trim();
    return _dedupGrupos(
      _produto(_gruposDoTexto(esquerda), _gruposDoTexto(direita)),
    );
  }

  if (_codigoMateriaRegex.hasMatch(expressao)) {
    return [
      [_norm(expressao)],
    ];
  }

  final extraidos = _codigosSoltos(expressao);
  return extraidos.isEmpty ? const [] : [extraidos];
}

/// Produto cartesiano de dois conjuntos de blocos (o "E" da forma disjuntiva).
List<List<String>> _produto(List<List<String>> a, List<List<String>> b) {
  if (a.isEmpty) return b;
  if (b.isEmpty) return a;
  return [
    for (final ga in a)
      for (final gb in b) [...ga, ...gb],
  ];
}

List<List<String>> _dedupGrupos(List<List<String>> grupos) {
  final vistos = <String>{};
  final saida = <List<String>>[];
  for (final grupo in grupos) {
    final codigos = <String>[];
    for (final codigo in grupo) {
      final normalizado = _norm(codigo);
      if (normalizado.isNotEmpty && !codigos.contains(normalizado)) {
        codigos.add(normalizado);
      }
    }
    if (codigos.isEmpty) continue;
    if (!vistos.add(codigos.join(' '))) continue;
    saida.add(codigos);
  }
  return saida;
}

List<String> _codigosSoltos(String expressao) => [
  for (final parte
      in expressao.replaceAll(RegExp(r'[()]'), ' ').split(RegExp(r'\s+')))
    if (_codigoMateriaRegex.hasMatch(parte.trim())) _norm(parte),
];

String _removerParentesesExternos(String expressao) {
  final texto = expressao.trim();
  if (!texto.startsWith('(') || !texto.endsWith(')')) return texto;
  var contador = 0;
  for (var i = 0; i < texto.length; i++) {
    if (texto[i] == '(') contador++;
    if (texto[i] == ')') contador--;
    if (contador == 0 && i < texto.length - 1) return texto;
  }
  return texto.substring(1, texto.length - 1).trim();
}

/// Índice do operador principal (fora de parênteses), varrendo do fim para o
/// começo — mesma implementação do parser de equivalências do core.
int? _acharOperadorPrincipal(String expressao, String operador) {
  var parenteses = 0;
  final tamanho = operador.length;

  for (var i = expressao.length - 1; i >= 0; i--) {
    if (expressao[i] == ')') parenteses++;
    if (expressao[i] == '(') parenteses--;

    if (parenteses == 0 &&
        i + tamanho <= expressao.length &&
        expressao.substring(i, i + tamanho) == operador) {
      final antesOk =
          i == 0 || expressao[i - 1] == ' ' || expressao[i - 1] == ')';
      final depoisOk =
          i + tamanho == expressao.length ||
          expressao[i + tamanho] == ' ' ||
          expressao[i + tamanho] == '(';
      if (antesOk && depoisOk) return i;
    }
  }
  return null;
}
