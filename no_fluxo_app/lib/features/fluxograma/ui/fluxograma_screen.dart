import 'package:flutter/foundation.dart' show mapEquals;
import 'package:flutter/material.dart';
import 'package:flutter/services.dart' show HapticFeedback;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/models/curso_model.dart';
import '../../../core/models/materia_model.dart';
import '../../../core/models/user_model.dart';
import '../../../core/services/auth_service.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_theme.dart';
import '../../assistente/ui/assistente_screen.dart';
import '../data/fluxograma_repository.dart';
import '../domain/optativas_planejadas.dart';
import '../domain/status_resolver.dart';
import '../providers/optativas_planejadas_controller.dart';
import '../providers/unidade_carga.dart';
import 'fluxograma_conexoes.dart';
import 'fluxograma_export.dart';
import 'materia_details_sheet.dart';
import 'optativas_sheet.dart';

// ── Providers da tela ────────────────────────────────────────────────────────

/// Cursos disponíveis para o seletor (visitante / sem fluxograma salvo).
///
/// Observa o status de auth: sob RLS o visitante pode receber lista vazia e,
/// depois do login, a mesma query passa a retornar os cursos — sem o watch, a
/// lista vazia ficaria cacheada até reiniciar o app.
final cursosDisponiveisProvider = FutureProvider<List<CursoResumo>>((ref) {
  ref.watch(authProvider.select((auth) => auth.valueOrNull?.status));
  return ref.watch(fluxogramaRepositoryProvider).buscarCursos();
});

/// Quem está usando o app (status + idUser). As seleções manuais abaixo
/// observam esta chave: ao entrar, sair ou trocar de conta, voltam a null.
/// Sem isso, o curso escolhido no modo visitante continuava na tela depois
/// do login, escondendo o fluxograma do próprio aluno.
final _identidadeProvider = Provider<(AuthStatus?, int?)>((ref) {
  return ref.watch(
    authProvider.select(
      (auth) => (auth.valueOrNull?.status, auth.valueOrNull?.user?.idUser),
    ),
  );
});

/// Curso escolhido manualmente no seletor (null = nenhum).
final cursoSelecionadoProvider = StateProvider<CursoResumo?>((ref) {
  ref.watch(_identidadeProvider);
  return null;
});

/// Matriz escolhida manualmente (null = usa a mais recente do curso).
final matrizSelecionadaProvider = StateProvider<MatrizResumo?>((ref) {
  ref.watch(_identidadeProvider);
  return null;
});

/// "Trocar curso": ignora o fluxograma do aluno e mostra o seletor.
final trocandoCursoProvider = StateProvider<bool>((ref) {
  ref.watch(_identidadeProvider);
  return false;
});

/// Matriz do próprio aluno, resolvida do histórico (`dados.matrizCurricular`,
/// com fallback pelo nome do curso). Null para visitante/sem fluxograma.
final matrizDoAlunoProvider = FutureProvider<MatrizResumo?>((ref) async {
  final repo = ref.watch(fluxogramaRepositoryProvider);
  final dados = ref.watch(
    authProvider.select((auth) => auth.valueOrNull?.dados),
  );
  if (dados == null) return null;

  var matriz = await repo.buscarMatrizPorCurriculo(dados.matrizCurricular);
  if (matriz == null && dados.nomeCurso.trim().isNotEmpty) {
    // Fallback: primeira matriz do curso com o mesmo nome do histórico.
    final alvo = dados.nomeCurso.trim().toUpperCase();
    final cursos = await repo.buscarCursos();
    for (final curso in cursos) {
      if (curso.nomeCurso.trim().toUpperCase() != alvo) continue;
      final matrizes = await repo.buscarMatrizes(curso.idCurso);
      if (matrizes.isNotEmpty) matriz = matrizes.first;
      break;
    }
  }
  return matriz;
});

/// Matrizes do curso exibido, para o seletor "Trocar matriz" do header
/// (só aparece quando o curso tem mais de uma).
final matrizesDoCursoExibidoProvider = FutureProvider<List<MatrizResumo>>((
  ref,
) async {
  final curso = ref.watch(fluxogramaExibidoProvider).valueOrNull;
  if (curso == null) return const [];
  return ref.watch(fluxogramaRepositoryProvider).buscarMatrizes(curso.idCurso);
});

/// Curso/matriz efetivamente exibidos no fluxograma.
///
/// Prioridade: seleção manual (permite "trocar curso" mesmo logado) →
/// matriz do histórico do aluno ([matrizDoAlunoProvider]) → null (seletor).
final fluxogramaExibidoProvider = FutureProvider<CursoModel?>((ref) async {
  final repo = ref.watch(fluxogramaRepositoryProvider);

  final matrizManual = ref.watch(matrizSelecionadaProvider);
  if (matrizManual != null) return repo.buscarCursoDaMatriz(matrizManual);

  final cursoManual = ref.watch(cursoSelecionadoProvider);
  if (cursoManual != null) {
    final matrizes = await repo.buscarMatrizes(cursoManual.idCurso);
    if (matrizes.isEmpty) return null;
    return repo.buscarCursoDaMatriz(matrizes.first);
  }

  // "Trocar curso" sem nova seleção ainda: mostra o seletor.
  if (ref.watch(trocandoCursoProvider)) return null;

  final matriz = await ref.watch(matrizDoAlunoProvider.future);
  if (matriz != null) return repo.buscarCursoDaMatriz(matriz);

  return null;
});

/// Derivação pura do fluxograma exibido: status resolvido + colunas por
/// semestre, calculados FORA do build da tela.
///
/// Sem isso, `resolverStatus` (expansão de equivalências + avaliação das
/// expressões E/OU de cada matéria) rodaria a cada rebuild — inclusive nos
/// causados por emissões de auth sem mudança real. Aqui o cálculo só refaz
/// quando curso, histórico ou seleção manual mudam de fato; a tela só lê.
final resultadoStatusProvider = Provider<FluxogramaResolvido?>((ref) {
  final curso = ref.watch(fluxogramaExibidoProvider).valueOrNull;
  if (curso == null) return null;

  // Histórico do aluno só colore o fluxograma quando ele vê o PRÓPRIO curso.
  // Trocar de MATRIZ dentro do mesmo curso mantém o histórico aplicado (é o
  // que o "Trocar matriz" do site faz); trocar de CURSO vira visão genérica.
  final cursoManual = ref.watch(cursoSelecionadoProvider);
  final matrizManual = ref.watch(matrizSelecionadaProvider);
  final matrizAluno = ref.watch(matrizDoAlunoProvider).valueOrNull;
  final visaoDoAluno =
      cursoManual == null &&
      (matrizManual == null ||
          (matrizAluno != null && matrizManual.idCurso == matrizAluno.idCurso));
  final dados = visaoDoAluno
      ? ref.watch(authProvider.select((auth) => auth.valueOrNull?.dados))
      : null;

  final resultado = resolverStatus(curso: curso, dados: dados);
  return FluxogramaResolvido(
    curso: curso,
    dados: dados,
    resultado: resultado,
    colunas: _montarColunas(curso, resultado, dados),
    optatorias: _mapearOptatorias(curso),
  );
});

/// Curso pronto para exibição: status por matéria e colunas já montadas.
class FluxogramaResolvido {
  final CursoModel curso;

  /// Histórico efetivamente aplicado (null na visão genérica/manual).
  final DadosFluxogramaUser? dados;
  final ResultadoStatus resultado;
  final List<DadosColuna> colunas;

  /// "Optatórias": código da optativa → nomes das obrigatórias que a exigem
  /// como pré-requisito (mesma regra do site). Vazio na maioria dos cursos.
  final Map<String, List<String>> optatorias;

  const FluxogramaResolvido({
    required this.curso,
    required this.dados,
    required this.resultado,
    required this.colunas,
    required this.optatorias,
  });
}

/// Coluna do fluxograma: um semestre, "Optativas" ou "Módulo livre".
class DadosColuna {
  final String titulo;
  final List<MateriaModel> materias;

  /// Nível/semestre da coluna (1..n); 0 nas colunas "Optativas" e "Módulo
  /// livre". As optativas planejadas se encaixam pela igualdade com este.
  final int nivel;

  /// Coluna extra de matérias do histórico FORA da matriz (módulo livre).
  final bool isModuloLivre;

  const DadosColuna({
    required this.titulo,
    required this.materias,
    this.nivel = 0,
    this.isModuloLivre = false,
  });
}

List<DadosColuna> _montarColunas(
  CursoModel curso,
  ResultadoStatus resultado,
  DadosFluxogramaUser? dados,
) {
  final porNivel = <int, List<MateriaModel>>{};
  for (final materia in curso.materias) {
    porNivel.putIfAbsent(materia.nivel, () => []).add(materia);
  }

  final colunas = <DadosColuna>[];
  for (var nivel = 1; nivel <= curso.semestres; nivel++) {
    final materias = porNivel[nivel] ?? const <MateriaModel>[];
    if (materias.isEmpty) continue;
    materias.sort((a, b) => a.codigoMateria.compareTo(b.codigoMateria));
    colunas.add(
      DadosColuna(titulo: '$nivelº semestre', materias: materias, nivel: nivel),
    );
  }

  // Optativas (nivel 0): só as que aparecem no histórico do aluno — listar
  // a matriz inteira de optativas inviabiliza a leitura no celular.
  final optativas =
      (porNivel[0] ?? const <MateriaModel>[])
          .where(
            (materia) => switch (resultado.statusDe(materia.codigoMateria)) {
              StatusMateria.concluida ||
              StatusMateria.emCurso ||
              StatusMateria.reprovada => true,
              _ => false,
            },
          )
          .toList()
        ..sort((a, b) => a.codigoMateria.compareTo(b.codigoMateria));
  if (optativas.isNotEmpty) {
    colunas.add(DadosColuna(titulo: 'Optativas', materias: optativas));
  }

  // Módulo livre: matérias do histórico que não existem na matriz (eletivas
  // de outros cursos). Cards "stub" com nome/créditos do próprio histórico.
  if (dados != null) {
    final codigosMatriz = {
      for (final materia in curso.materias)
        materia.codigoMateria.trim().toUpperCase(),
    };
    final vistos = <String>{};
    final livres = <MateriaModel>[];
    for (final registro in dados.todasMaterias) {
      final codigo = registro.codigoMateria.trim().toUpperCase();
      if (codigo.isEmpty || codigosMatriz.contains(codigo)) continue;
      if (!registro.isAprovada && !registro.isEmCurso) continue;
      if (!vistos.add(codigo)) continue;
      final nome = registro.nomeMateria?.trim() ?? '';
      livres.add(
        MateriaModel(
          ementa: '',
          idMateria: 0,
          nomeMateria: nome.isNotEmpty ? nome : codigo,
          codigoMateria: registro.codigoMateria,
          nivel: 0,
          creditos: registro.creditos ?? 0,
        ),
      );
    }
    if (livres.isNotEmpty) {
      livres.sort((a, b) => a.codigoMateria.compareTo(b.codigoMateria));
      colunas.add(
        DadosColuna(
          titulo: 'Módulo livre',
          materias: livres,
          isModuloLivre: true,
        ),
      );
    }
  }
  return colunas;
}

/// "Optatórias" da matriz: optativas que são pré-requisito de obrigatória.
/// No SIGAA constam como Optativa, mas na prática o aluno PRECISA delas.
/// Mapa: código da optativa → nomes das obrigatórias que a exigem (mesma
/// derivação do site em `fluxograma.store.svelte.ts`).
Map<String, List<String>> _mapearOptatorias(CursoModel curso) {
  final porId = <int, MateriaModel>{
    for (final materia in curso.materias) materia.idMateria: materia,
  };
  final porCodigo = <String, MateriaModel>{
    for (final materia in curso.materias)
      materia.codigoMateria.trim().toUpperCase(): materia,
  };

  final mapa = <String, List<String>>{};
  for (final preReq in curso.preRequisitos) {
    final alvo = porId[preReq.idMateria];
    // Só conta quando quem EXIGE o requisito é obrigatória da matriz.
    if (alvo == null || alvo.isOptativa) continue;
    final codigoReq = preReq.codigoMateriaRequisito.trim().toUpperCase();
    if (codigoReq.isEmpty) continue;
    final requisito = porCodigo[codigoReq];
    if (requisito == null || !requisito.isOptativa) continue;
    final nomes = mapa.putIfAbsent(codigoReq, () => []);
    if (!nomes.contains(alvo.nomeMateria)) nomes.add(alvo.nomeMateria);
  }
  return mapa;
}

/// Insere colunas vazias para semestres que só existem no planejamento (o
/// aluno pode encaixar uma optativa num nível sem matéria na matriz),
/// mantendo a ordem: semestres crescentes antes de "Optativas"/"Módulo livre".
List<DadosColuna> _colunasComPlanejadas(
  List<DadosColuna> base,
  Iterable<int> semestresPlanejados,
) {
  final niveisExistentes = {
    for (final coluna in base)
      if (coluna.nivel > 0) coluna.nivel,
  };
  final faltantes =
      semestresPlanejados
          .where((semestre) => semestre > 0)
          .where((semestre) => !niveisExistentes.contains(semestre))
          .toList()
        ..sort();
  if (faltantes.isEmpty) return base;

  final colunas = List<DadosColuna>.from(base);
  for (final semestre in faltantes) {
    final nova = DadosColuna(
      titulo: '$semestreº semestre',
      materias: const [],
      nivel: semestre,
    );
    final indice = colunas.indexWhere(
      (coluna) => coluna.nivel == 0 || coluna.nivel > semestre,
    );
    if (indice < 0) {
      colunas.add(nova);
    } else {
      colunas.insert(indice, nova);
    }
  }
  return colunas;
}

// ── Tela ─────────────────────────────────────────────────────────────────────

/// Zera a seleção manual de curso/matriz; [trocando] decide se a tela cai no
/// seletor ("trocar curso") ou volta à visão personalizada do aluno.
void _resetarSelecao(WidgetRef ref, {required bool trocando}) {
  ref.read(matrizSelecionadaProvider.notifier).state = null;
  ref.read(cursoSelecionadoProvider.notifier).state = null;
  ref.read(trocandoCursoProvider.notifier).state = trocando;
}

/// Sheet "Exibição": totais em créditos/horas + modo das conexões de
/// pré-requisito — porte mobile do `FluxogramViewMenu.svelte` do site.
void _mostrarOpcoesExibicao(BuildContext context, WidgetRef ref) {
  showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    builder: (sheetContext) {
      final tema = Theme.of(sheetContext).textTheme;
      final unidadeAtual = ref.read(unidadeCargaProvider);
      final modoAtual = ref.read(modoConexoesProvider);
      final subtitulo = tema.bodySmall?.copyWith(
        color: AppColors.mutedForeground,
      );
      return SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 16, 16, 4),
              child: Text('Totais por semestre', style: tema.titleMedium),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(
                'Como exibir os totais nas colunas do fluxograma:',
                style: subtitulo,
              ),
            ),
            for (final unidade in UnidadeCarga.values)
              ListTile(
                leading: Icon(
                  unidade == UnidadeCarga.creditos
                      ? Icons.pin_outlined
                      : Icons.schedule,
                  size: 20,
                  color: AppColors.mutedForeground,
                ),
                title: Text(
                  unidade == UnidadeCarga.creditos
                      ? 'Créditos'
                      : 'Horas (créditos × 15)',
                  style: tema.bodyMedium,
                ),
                trailing: unidadeAtual == unidade
                    ? const Icon(Icons.check, size: 20, color: AppColors.accent)
                    : null,
                onTap: () {
                  ref.read(unidadeCargaProvider.notifier).state = unidade;
                  Navigator.of(sheetContext).pop();
                },
              ),
            const Divider(height: 16),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 4),
              child: Text('Conexões de pré-requisito', style: tema.titleMedium),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
              child: Text(
                'Linhas ligando cada matéria aos seus pré-requisitos:',
                style: subtitulo,
              ),
            ),
            for (final modo in ModoConexoes.values)
              ListTile(
                leading: Icon(
                  modo.icone,
                  size: 20,
                  color: AppColors.mutedForeground,
                ),
                title: Text(modo.label, style: tema.bodyMedium),
                subtitle: modo == ModoConexoes.direto
                    ? Text(
                        'Toque em uma matéria para destacar as conexões dela',
                        style: subtitulo,
                      )
                    : null,
                trailing: modoAtual == modo
                    ? const Icon(Icons.check, size: 20, color: AppColors.accent)
                    : null,
                onTap: () {
                  ref.read(modoConexoesProvider.notifier).state = modo;
                  Navigator.of(sheetContext).pop();
                },
              ),
            const SizedBox(height: 8),
          ],
        ),
      );
    },
  );
}

// ── Exportar como imagem ─────────────────────────────────────────────────────

/// Exportação em andamento (desabilita o botão da AppBar e evita captura
/// dupla).
final exportandoFluxogramaProvider = StateProvider<bool>((ref) => false);

/// Sheet do botão compartilhar: exporta a imagem com ou sem as conexões.
void _mostrarOpcoesExportar(
  BuildContext context,
  WidgetRef ref,
  CursoModel curso,
) {
  showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    builder: (sheetContext) {
      final tema = Theme.of(sheetContext).textTheme;
      return Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Text('Exportar fluxograma', style: tema.titleMedium),
          ),
          ListTile(
            leading: const Icon(
              Icons.account_tree_outlined,
              size: 20,
              color: AppColors.mutedForeground,
            ),
            title: Text('Imagem com conexões', style: tema.bodyMedium),
            subtitle: Text(
              'Inclui todas as linhas de pré-requisito',
              style: tema.bodySmall?.copyWith(color: AppColors.mutedForeground),
            ),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _exportarFluxograma(
                context,
                ref,
                curso: curso,
                comConexoes: true,
              );
            },
          ),
          ListTile(
            leading: const Icon(
              Icons.image_outlined,
              size: 20,
              color: AppColors.mutedForeground,
            ),
            title: Text('Imagem sem conexões', style: tema.bodyMedium),
            onTap: () {
              Navigator.of(sheetContext).pop();
              _exportarFluxograma(
                context,
                ref,
                curso: curso,
                comConexoes: false,
              );
            },
          ),
          const SizedBox(height: 8),
        ],
      );
    },
  );
}

/// Ajusta o modo de conexões só durante a captura (com = "todas"; sem =
/// desligado), espera os frames de medição/pintura, captura + compartilha e
/// restaura o modo escolhido pelo usuário.
Future<void> _exportarFluxograma(
  BuildContext context,
  WidgetRef ref, {
  required CursoModel curso,
  required bool comConexoes,
}) async {
  if (ref.read(exportandoFluxogramaProvider)) return;
  ref.read(exportandoFluxogramaProvider.notifier).state = true;

  final messenger = ScaffoldMessenger.of(context);
  final corFundo = Theme.of(context).scaffoldBackgroundColor;
  // Container capturado antes dos awaits: os dois providers restaurados no
  // finally são globais (StateProvider sem autoDispose) e SOBREVIVEM ao
  // unmount da tela — se ela fechar durante a captura (logout, redirect), o
  // WidgetRef morre, mas a restauração precisa acontecer mesmo assim, senão
  // o spinner do export e o modo de conexões ficam travados para sempre.
  final container = ProviderScope.containerOf(context, listen: false);
  final modoAnterior = ref.read(modoConexoesProvider);
  final modoCaptura = comConexoes ? ModoConexoes.todas : ModoConexoes.desligado;

  try {
    if (modoAnterior != modoCaptura) {
      ref.read(modoConexoesProvider.notifier).state = modoCaptura;
      // Dois frames: o 1º refaz o build e mede os cards no pós-frame; o 2º
      // pinta as linhas com as posições medidas.
      await WidgetsBinding.instance.endOfFrame;
      await WidgetsBinding.instance.endOfFrame;
    }

    final erro = await exportarFluxogramaComoImagem(
      nomeCurso: curso.nomeCurso,
      corFundo: corFundo,
    );
    if (erro != null) {
      messenger.showSnackBar(SnackBar(content: Text(erro)));
    }
  } finally {
    container.read(modoConexoesProvider.notifier).state = modoAnterior;
    container.read(exportandoFluxogramaProvider.notifier).state = false;
  }
}

/// Fluxograma do curso, mobile-first: colunas por semestre com scroll
/// horizontal e cards coloridos por status.
class FluxogramaScreen extends ConsumerWidget {
  const FluxogramaScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dados = ref.watch(
      authProvider.select((auth) => auth.valueOrNull?.dados),
    );
    final cursoAsync = ref.watch(fluxogramaExibidoProvider);
    final resolvido = ref.watch(resultadoStatusProvider);

    final selecaoManual =
        ref.watch(cursoSelecionadoProvider) != null ||
        ref.watch(matrizSelecionadaProvider) != null;
    final trocandoCurso = ref.watch(trocandoCursoProvider);

    final exibindoFluxograma = cursoAsync.valueOrNull != null;
    final estaLogado = ref.watch(estaLogadoProvider);

    return Scaffold(
      // Assistente IA (chat "Darcy"): só para logados — o endpoint exige o
      // token do Supabase. Aberto por push, sem rota própria.
      floatingActionButton: estaLogado
          ? FloatingActionButton(
              tooltip: 'Assistente IA',
              backgroundColor: AppColors.accent,
              foregroundColor: const Color(0xFF1A0B2E),
              onPressed: () => Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const AssistenteScreen()),
              ),
              child: const Icon(Icons.auto_awesome),
            )
          : null,
      appBar: AppBar(
        title: const Text('Fluxograma'),
        actions: [
          // "Trocar curso" é reversível para o aluno com fluxograma próprio:
          // zera a seleção manual e volta à visão personalizada, sem
          // precisar reiniciar o app.
          if (dados != null && (selecaoManual || trocandoCurso))
            IconButton(
              tooltip: 'Voltar ao meu fluxograma',
              icon: const Icon(Icons.undo),
              onPressed: () => _resetarSelecao(ref, trocando: false),
            ),
          if (exibindoFluxograma) ...[
            IconButton(
              tooltip: 'Exportar imagem',
              icon: ref.watch(exportandoFluxogramaProvider)
                  ? const SizedBox(
                      width: 18,
                      height: 18,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(Icons.ios_share),
              onPressed:
                  ref.watch(exportandoFluxogramaProvider) ||
                      cursoAsync.valueOrNull == null
                  ? null
                  : () => _mostrarOpcoesExportar(
                      context,
                      ref,
                      cursoAsync.valueOrNull!,
                    ),
            ),
            IconButton(
              tooltip: 'Adicionar optativas',
              icon: const Icon(Icons.playlist_add),
              onPressed: () => mostrarAdicionarOptativas(
                context,
                curso: cursoAsync.valueOrNull!,
              ),
            ),
            IconButton(
              tooltip: 'Exibição',
              icon: const Icon(Icons.tune),
              onPressed: () => _mostrarOpcoesExibicao(context, ref),
            ),
            IconButton(
              tooltip: 'Trocar curso',
              icon: const Icon(Icons.swap_horiz),
              onPressed: () => _resetarSelecao(ref, trocando: true),
            ),
          ],
        ],
      ),
      body: cursoAsync.when(
        loading: () => const Center(child: CircularProgressIndicator()),
        error: (erro, _) => _AvisoView(
          icone: Icons.error_outline,
          corIcone: AppColors.destructive,
          mensagem: 'Não foi possível carregar o fluxograma.\n$erro',
          onTentarNovamente: () => ref.invalidate(fluxogramaExibidoProvider),
        ),
        data: (curso) => curso == null || resolvido == null
            ? const _SeletorDeCurso()
            : _FluxogramaView(resolvido: resolvido),
      ),
    );
  }
}

// ── Seletor de curso (visitante / sem fluxograma salvo) ──────────────────────

class _SeletorDeCurso extends ConsumerWidget {
  const _SeletorDeCurso();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cursosAsync = ref.watch(cursosDisponiveisProvider);

    return cursosAsync.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (erro, _) => _AvisoView(
        icone: Icons.error_outline,
        corIcone: AppColors.destructive,
        mensagem: 'Não foi possível carregar os cursos.\n$erro',
        onTentarNovamente: () => ref.invalidate(cursosDisponiveisProvider),
      ),
      // Lista vazia (sem conexão ou RLS restrito para visitante): estado
      // explicativo com retry, nunca tela em branco.
      data: (cursos) => cursos.isEmpty
          ? _AvisoView(
              icone: Icons.school_outlined,
              corIcone: AppColors.mutedForeground,
              mensagem:
                  'Não foi possível carregar os cursos.\n'
                  'Sem conexão ou acesso restrito — entre com sua conta '
                  'para continuar.',
              onTentarNovamente: () =>
                  ref.invalidate(cursosDisponiveisProvider),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                  child: Text(
                    'Escolha um curso para ver o fluxograma da matriz.',
                    style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                      color: AppColors.mutedForeground,
                    ),
                  ),
                ),
                Expanded(
                  child: ListView.separated(
                    padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
                    itemCount: cursos.length,
                    separatorBuilder: (_, _) => const SizedBox(height: 8),
                    itemBuilder: (context, index) {
                      final curso = cursos[index];
                      return Material(
                        color: AppColors.surface,
                        borderRadius: BorderRadius.circular(AppTheme.radius),
                        child: InkWell(
                          borderRadius: BorderRadius.circular(AppTheme.radius),
                          onTap: () {
                            ref.read(matrizSelecionadaProvider.notifier).state =
                                null;
                            ref.read(cursoSelecionadoProvider.notifier).state =
                                curso;
                          },
                          child: Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 14,
                            ),
                            decoration: BoxDecoration(
                              border: Border.all(color: AppColors.border),
                              borderRadius: BorderRadius.circular(
                                AppTheme.radius,
                              ),
                            ),
                            child: Row(
                              children: [
                                const Icon(
                                  Icons.school_outlined,
                                  size: 20,
                                  color: AppColors.accent,
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        curso.nomeCurso,
                                        style: Theme.of(
                                          context,
                                        ).textTheme.titleSmall,
                                      ),
                                      // Distingue homônimos (diurno/noturno).
                                      if (curso.detalhe.isNotEmpty)
                                        Text(
                                          curso.detalhe,
                                          style: Theme.of(context)
                                              .textTheme
                                              .labelSmall
                                              ?.copyWith(
                                                color:
                                                    AppColors.mutedForeground,
                                              ),
                                        ),
                                    ],
                                  ),
                                ),
                                const Icon(
                                  Icons.chevron_right,
                                  size: 20,
                                  color: AppColors.mutedForeground,
                                ),
                              ],
                            ),
                          ),
                        ),
                      );
                    },
                  ),
                ),
              ],
            ),
    );
  }
}

// ── Fluxograma ───────────────────────────────────────────────────────────────

class _FluxogramaView extends ConsumerWidget {
  final FluxogramaResolvido resolvido;

  const _FluxogramaView({required this.resolvido});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final modo = ref.watch(modoConexoesProvider);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        _Header(
          curso: resolvido.curso,
          dados: resolvido.dados,
          resultado: resolvido.resultado,
        ),
        const Divider(),
        if (modo == ModoConexoes.direto) const _FaixaConexoesDiretas(),
        Expanded(
          // InteractiveViewer no lugar dos dois scrolls: o arrasto vira pan
          // livre nos dois eixos e o pinça dá zoom; tap/long-press dos cards
          // seguem funcionando (gestos de toque simples não disputam com o
          // scale gesture).
          child: InteractiveViewer(
            constrained: false,
            minScale: 0.3,
            maxScale: 2.0,
            boundaryMargin: const EdgeInsets.all(double.infinity),
            child: RepaintBoundary(
              key: fluxogramaDiagramaKey,
              // Fundo explícito: a exportação captura só esta subárvore, sem
              // ele os vãos entre cards sairiam transparentes no PNG.
              child: Container(
                color: Theme.of(context).scaffoldBackgroundColor,
                padding: const EdgeInsets.fromLTRB(16, 12, 16, 12),
                child: _DiagramaFluxograma(resolvido: resolvido),
              ),
            ),
          ),
        ),
      ],
    );
  }
}

/// Faixa de apoio do modo "Da matéria tocada": instrução quando nada está
/// selecionado; legenda das cores + limpar seleção quando está.
class _FaixaConexoesDiretas extends ConsumerWidget {
  const _FaixaConexoesDiretas();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final selecionada = ref.watch(materiaConexoesProvider);
    final estilo = Theme.of(
      context,
    ).textTheme.labelSmall?.copyWith(color: AppColors.mutedForeground);

    Widget tracinho(Color cor, String label) => Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 14,
          height: 3,
          decoration: BoxDecoration(
            color: cor,
            borderRadius: BorderRadius.circular(2),
          ),
        ),
        const SizedBox(width: 4),
        Text(label, style: estilo),
      ],
    );

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 6, 8, 0),
      child: selecionada == null
          ? Text(
              'Toque em uma matéria para destacar suas conexões.',
              style: estilo,
            )
          : Row(
              children: [
                Text(selecionada, style: estilo),
                const SizedBox(width: 10),
                tracinho(corConexaoPreRequisito, 'pré-requisitos'),
                const SizedBox(width: 10),
                tracinho(corConexaoDependente, 'dependentes'),
                const Spacer(),
                InkWell(
                  borderRadius: BorderRadius.circular(12),
                  onTap: () =>
                      ref.read(materiaConexoesProvider.notifier).state = null,
                  child: const Padding(
                    padding: EdgeInsets.all(4),
                    child: Icon(
                      Icons.close,
                      size: 16,
                      color: AppColors.mutedForeground,
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}

/// Diagrama em si (colunas + camada de conexões).
///
/// Mede a posição de cada card no pós-frame via GlobalKey/RenderBox — a
/// abordagem robusta para este layout, em que a altura dos cards varia com o
/// texto e um cálculo manual dessincronizaria na primeira mudança de estilo.
/// As medidas saem no espaço do Stack (dentro do InteractiveViewer), então
/// valem para qualquer zoom/pan.
class _DiagramaFluxograma extends ConsumerStatefulWidget {
  final FluxogramaResolvido resolvido;

  const _DiagramaFluxograma({required this.resolvido});

  @override
  ConsumerState<_DiagramaFluxograma> createState() =>
      _DiagramaFluxogramaState();
}

class _DiagramaFluxogramaState extends ConsumerState<_DiagramaFluxograma> {
  final _stackKey = GlobalKey();
  final _chavesDosCards = <String, GlobalKey>{};

  /// Códigos já vistos no build atual — dado sujo com código duplicado na
  /// matriz renderizaria a mesma GlobalKey duas vezes e derrubaria a tela.
  final _codigosNoBuild = <String>{};

  Map<String, Rect> _rects = const {};
  late List<ArestaConexao> _arestas = arestasDePreRequisito(
    widget.resolvido.curso,
  );

  @override
  void didUpdateWidget(_DiagramaFluxograma anterior) {
    super.didUpdateWidget(anterior);
    if (!identical(anterior.resolvido.curso, widget.resolvido.curso)) {
      _arestas = arestasDePreRequisito(widget.resolvido.curso);
      _chavesDosCards.clear();
      _rects = const {};
    }
  }

  Key? _chaveDoCard(String codigo) {
    if (!_codigosNoBuild.add(codigo)) return null;
    return _chavesDosCards.putIfAbsent(codigo, GlobalKey.new);
  }

  void _medirCards() {
    if (!mounted) return;
    final stackBox = _stackKey.currentContext?.findRenderObject();
    if (stackBox is! RenderBox || !stackBox.hasSize) return;

    final novos = <String, Rect>{};
    _chavesDosCards.forEach((codigo, chave) {
      final box = chave.currentContext?.findRenderObject();
      if (box is! RenderBox || !box.attached || !box.hasSize) return;
      final topoEsquerda = box.localToGlobal(Offset.zero, ancestor: stackBox);
      novos[codigo] = topoEsquerda & box.size;
    });
    // O guard de igualdade encerra o ciclo medir → setState → novo pós-frame.
    if (!mapEquals(novos, _rects)) {
      setState(() => _rects = novos);
    }
  }

  @override
  Widget build(BuildContext context) {
    final modo = ref.watch(modoConexoesProvider);
    final selecionada = modo == ModoConexoes.direto
        ? ref.watch(materiaConexoesProvider)
        : null;
    final unidade = ref.watch(unidadeCargaProvider);

    // Optativas planejadas se encaixam na coluna do semestre escolhido; se o
    // semestre não tem coluna na matriz, uma coluna vazia é criada para elas.
    final planejadas =
        ref
            .watch(optativasPlanejadasProvider(widget.resolvido.curso.idCurso))
            .valueOrNull ??
        const <OptativaPlanejada>[];
    final planejadasPorSemestre = <int, List<OptativaPlanejada>>{};
    for (final planejada in planejadas) {
      planejadasPorSemestre
          .putIfAbsent(planejada.semestre, () => [])
          .add(planejada);
    }
    final colunas = _colunasComPlanejadas(
      widget.resolvido.colunas,
      planejadasPorSemestre.keys,
    );

    _codigosNoBuild.clear();
    if (modo != ModoConexoes.desligado) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _medirCards());
    }

    return Stack(
      key: _stackKey,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            for (final coluna in colunas)
              _ColunaSemestre(
                coluna: coluna,
                curso: widget.resolvido.curso,
                dados: widget.resolvido.dados,
                resultado: widget.resolvido.resultado,
                optatorias: widget.resolvido.optatorias,
                unidade: unidade,
                planejadas:
                    planejadasPorSemestre[coluna.nivel] ??
                    const <OptativaPlanejada>[],
                chaveDoCard: _chaveDoCard,
                codigoSelecionado: selecionada,
              ),
          ],
        ),
        Positioned.fill(
          child: IgnorePointer(
            child: CustomPaint(
              painter: ConexoesPainter(
                modo: modo,
                selecionada: selecionada,
                arestas: _arestas,
                rects: _rects,
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _Header extends ConsumerWidget {
  final CursoModel curso;
  final DadosFluxogramaUser? dados;
  final ResultadoStatus resultado;

  const _Header({
    required this.curso,
    required this.dados,
    required this.resultado,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context).textTheme;
    final matrizes =
        ref.watch(matrizesDoCursoExibidoProvider).valueOrNull ??
        const <MatrizResumo>[];
    final progresso = progressoDoCurso(curso, resultado);
    final obrigatorias = curso.materias
        .where((materia) => materia.nivel > 0)
        .length;
    final concluidas = curso.materias
        .where(
          (materia) =>
              materia.nivel > 0 &&
              resultado.statusDe(materia.codigoMateria) ==
                  StatusMateria.concluida,
        )
        .length;

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            curso.nomeCurso,
            maxLines: 2,
            overflow: TextOverflow.ellipsis,
            style: tema.titleMedium,
          ),
          const SizedBox(height: 8),
          if (dados != null) ...[
            Row(
              children: [
                Expanded(
                  child: ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: LinearProgressIndicator(
                      value: progresso,
                      minHeight: 8,
                      backgroundColor: AppColors.secondary,
                      color: AppColors.materiaCompleted,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Text('${(progresso * 100).round()}%', style: tema.labelLarge),
              ],
            ),
            const SizedBox(height: 4),
            // "desta matriz": o Perfil mostra a carga horária do SIGAA, que
            // pode diferir quando a matriz exibida não é a do histórico.
            Text(
              '$concluidas de $obrigatorias obrigatórias desta matriz',
              style: tema.bodySmall,
            ),
            if (ref.watch(matrizSelecionadaProvider) == null &&
                dados!.matrizCurricular.trim().isNotEmpty &&
                dados!.matrizCurricular.trim().toUpperCase() !=
                    curso.matrizCurricular.trim().toUpperCase()) ...[
              const SizedBox(height: 8),
              _AvisoMatrizDiferente(
                matrizDoHistorico: dados!.matrizCurricular.trim(),
                matrizExibida: curso.matrizCurricular.trim(),
              ),
            ],
          ] else
            Text(
              'Fluxograma genérico da matriz ${curso.matrizCurricular}',
              style: tema.bodySmall,
            ),
          // Seletor de matriz curricular: só quando o curso tem mais de uma.
          if (matrizes.length > 1) ...[
            const SizedBox(height: 8),
            _SeletorDeMatriz(curso: curso, matrizes: matrizes),
          ],
          const SizedBox(height: 8),
          const _Legenda(),
        ],
      ),
    );
  }
}

/// Rótulo curto da matriz no seletor — mesmo formato do site
/// (`formatMatrizLabel`): o currículo sem o sufixo de turno, mais o ano
/// quando o banco informa e o currículo não traz.
String _labelMatriz(MatrizResumo matriz) {
  final semTurno = matriz.curriculoCompleto
      .replaceFirst(
        RegExp(r'\s*-\s*(DIURNO|NOTURNO)\s*$', caseSensitive: false),
        '',
      )
      .trim();
  final base = semTurno.isEmpty ? matriz.curriculoCompleto.trim() : semTurno;
  final ano = matriz.anoVigor?.trim() ?? '';
  if (ano.isEmpty || base.contains(ano)) return base;
  return '$base - $ano';
}

/// Seletor "Trocar matriz" do header (site: `FluxogramaHeader.svelte`).
/// Trocar a matriz do PRÓPRIO curso mantém o histórico aplicado; o
/// [resultadoStatusProvider] decide isso comparando o curso da matriz.
class _SeletorDeMatriz extends ConsumerWidget {
  final CursoModel curso;
  final List<MatrizResumo> matrizes;

  const _SeletorDeMatriz({required this.curso, required this.matrizes});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final tema = Theme.of(context).textTheme;
    final curriculoAtual = curso.matrizCurricular.trim().toUpperCase();
    final indiceAtual = matrizes.indexWhere(
      (m) => m.curriculoCompleto.trim().toUpperCase() == curriculoAtual,
    );
    final rotulo = _labelMatriz(
      indiceAtual >= 0
          ? matrizes[indiceAtual]
          : MatrizResumo(
              idMatriz: 0,
              idCurso: curso.idCurso,
              curriculoCompleto: curso.matrizCurricular,
            ),
    );

    return Material(
      color: AppColors.secondary,
      borderRadius: BorderRadius.circular(AppTheme.radius),
      child: InkWell(
        borderRadius: BorderRadius.circular(AppTheme.radius),
        onTap: () {
          HapticFeedback.selectionClick();
          _mostrarSeletorDeMatriz(
            context,
            ref,
            curso: curso,
            matrizes: matrizes,
          );
        },
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            border: Border.all(color: AppColors.border),
            borderRadius: BorderRadius.circular(AppTheme.radius),
          ),
          child: Row(
            children: [
              const Icon(
                Icons.grid_view_outlined,
                size: 16,
                color: AppColors.mutedForeground,
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'MATRIZ CURRICULAR',
                      style: tema.labelSmall?.copyWith(
                        color: AppColors.mutedForeground,
                        fontSize: 10,
                        letterSpacing: 0.6,
                      ),
                    ),
                    const SizedBox(height: 1),
                    Text(
                      rotulo,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: tema.labelMedium?.copyWith(
                        color: AppColors.foreground,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              const Icon(
                Icons.unfold_more,
                size: 18,
                color: AppColors.mutedForeground,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Sheet de seleção de matriz: cards com a selecionada destacada e badge
/// "Sua matriz" na matriz vinda do histórico do aluno.
void _mostrarSeletorDeMatriz(
  BuildContext context,
  WidgetRef ref, {
  required CursoModel curso,
  required List<MatrizResumo> matrizes,
}) {
  final curriculoAtual = curso.matrizCurricular.trim().toUpperCase();
  showModalBottomSheet<void>(
    context: context,
    useSafeArea: true,
    builder: (sheetContext) {
      final tema = Theme.of(sheetContext).textTheme;
      final matrizAluno = ref.read(matrizDoAlunoProvider).valueOrNull;
      return SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                margin: const EdgeInsets.only(top: 10),
                width: 36,
                height: 4,
                decoration: BoxDecoration(
                  color: AppColors.border,
                  borderRadius: BorderRadius.circular(999),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
              child: Text('Matriz curricular', style: tema.titleMedium),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Text(
                'Escolha qual versão do currículo exibir no fluxograma:',
                style: tema.bodySmall?.copyWith(
                  color: AppColors.mutedForeground,
                ),
              ),
            ),
            for (final matriz in matrizes)
              _OpcaoMatriz(
                matriz: matriz,
                selecionada:
                    matriz.curriculoCompleto.trim().toUpperCase() ==
                    curriculoAtual,
                doAluno: matrizAluno?.idMatriz == matriz.idMatriz,
                onTap: () {
                  HapticFeedback.selectionClick();
                  ref.read(matrizSelecionadaProvider.notifier).state = matriz;
                  Navigator.of(sheetContext).pop();
                },
              ),
            const SizedBox(height: 16),
          ],
        ),
      );
    },
  );
}

/// Card de opção do seletor de matriz.
class _OpcaoMatriz extends StatelessWidget {
  final MatrizResumo matriz;
  final bool selecionada;
  final bool doAluno;
  final VoidCallback onTap;

  const _OpcaoMatriz({
    required this.matriz,
    required this.selecionada,
    required this.doAluno,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final tema = Theme.of(context).textTheme;
    final ano = matriz.anoVigor?.trim() ?? '';
    final detalhe = ano.isEmpty
        ? 'Currículo ${matriz.curriculoCompleto}'
        : 'Currículo ${matriz.curriculoCompleto} · desde $ano';

    return Padding(
      padding: const EdgeInsets.fromLTRB(16, 4, 16, 4),
      child: Material(
        color: selecionada
            ? AppColors.primary.withValues(alpha: 0.10)
            : AppColors.secondary,
        borderRadius: BorderRadius.circular(12),
        child: InkWell(
          borderRadius: BorderRadius.circular(12),
          onTap: onTap,
          child: Container(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: BoxDecoration(
              border: Border.all(
                color: selecionada ? AppColors.primary : AppColors.border,
              ),
              borderRadius: BorderRadius.circular(12),
            ),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Flexible(
                            child: Text(
                              _labelMatriz(matriz),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: tema.bodyMedium?.copyWith(
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                          if (doAluno) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: AppColors.accent.withValues(alpha: 0.14),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                'Sua matriz',
                                style: tema.labelSmall?.copyWith(
                                  color: AppColors.accent,
                                  fontSize: 10,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 2),
                      Text(
                        detalhe,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: tema.bodySmall?.copyWith(
                          color: AppColors.mutedForeground,
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(width: 10),
                if (selecionada)
                  const Icon(
                    Icons.check_circle_rounded,
                    size: 20,
                    color: AppColors.accent,
                  )
                else
                  Icon(
                    Icons.radio_button_unchecked,
                    size: 20,
                    color: AppColors.border.withValues(alpha: 0.9),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Legenda recolhível (acordeão): cores de status + etiquetas de natureza.
/// Começa fechada para não roubar espaço vertical do fluxograma no celular.
/// Avisa quando a matriz do histórico não existe no banco e o fluxograma caiu
/// no fallback por nome do curso ([matrizDoAlunoProvider]). Sem o aviso, o
/// aluno via "6360/2" no fluxograma e "6360/1" no Perfil sem explicação.
class _AvisoMatrizDiferente extends StatelessWidget {
  final String matrizDoHistorico;
  final String matrizExibida;

  const _AvisoMatrizDiferente({
    required this.matrizDoHistorico,
    required this.matrizExibida,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
      decoration: BoxDecoration(
        color: const Color(0xFFFE9A00).withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.info_outline, size: 16, color: Color(0xFFFFBA00)),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              'Seu histórico é da matriz $matrizDoHistorico, que ainda não '
              'está no NoFluxo. Mostrando a $matrizExibida.',
              style: Theme.of(
                context,
              ).textTheme.bodySmall?.copyWith(color: const Color(0xFFFFD230)),
            ),
          ),
        ],
      ),
    );
  }
}

class _Legenda extends StatefulWidget {
  const _Legenda();

  @override
  State<_Legenda> createState() => _LegendaState();
}

class _LegendaState extends State<_Legenda> {
  bool _expandida = false;

  @override
  Widget build(BuildContext context) {
    final estiloItem = Theme.of(
      context,
    ).textTheme.labelSmall?.copyWith(color: AppColors.mutedForeground);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        InkWell(
          borderRadius: BorderRadius.circular(6),
          onTap: () => setState(() => _expandida = !_expandida),
          child: Padding(
            padding: const EdgeInsets.symmetric(vertical: 4),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Text('Legenda', style: estiloItem),
                AnimatedRotation(
                  turns: _expandida ? 0.5 : 0,
                  duration: const Duration(milliseconds: 200),
                  child: const Icon(
                    Icons.expand_more,
                    size: 16,
                    color: AppColors.mutedForeground,
                  ),
                ),
              ],
            ),
          ),
        ),
        AnimatedCrossFade(
          duration: const Duration(milliseconds: 200),
          crossFadeState: _expandida
              ? CrossFadeState.showSecond
              : CrossFadeState.showFirst,
          firstChild: const SizedBox(width: double.infinity),
          secondChild: Padding(
            padding: const EdgeInsets.only(top: 2),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  children: [
                    for (final status in const [
                      StatusMateria.concluida,
                      StatusMateria.emCurso,
                      StatusMateria.disponivel,
                      StatusMateria.reprovada,
                      StatusMateria.bloqueada,
                    ])
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 10,
                            height: 10,
                            decoration: BoxDecoration(
                              color: status.cor,
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: Colors.white.withValues(alpha: 0.15),
                              ),
                            ),
                          ),
                          const SizedBox(width: 4),
                          Text(_labelLegendaStatus(status), style: estiloItem),
                        ],
                      ),
                  ],
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 12,
                  runSpacing: 4,
                  children: [
                    for (final etiqueta in _EtiquetaNatureza.values)
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          _ChipCard(
                            label: etiqueta.label,
                            cor: etiqueta.cor,
                            corTexto: etiqueta.corTexto,
                          ),
                          const SizedBox(width: 4),
                          Text(etiqueta.descricao, style: estiloItem),
                        ],
                      ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const _ChipCard(
                          label: 'equiv.',
                          cor: Color(0xE6AD46FF),
                          corTexto: Colors.white,
                        ),
                        const SizedBox(width: 4),
                        Text('concluída por equivalência', style: estiloItem),
                      ],
                    ),
                    Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const _ChipCard(
                          label: 'aprov.',
                          cor: Color(0xF2FAFAFA),
                          corTexto: Color(0xFF004F3B),
                          peso: FontWeight.w600,
                        ),
                        const SizedBox(width: 4),
                        Text(
                          'aproveitamento de estudos (CUMP)',
                          style: estiloItem,
                        ),
                      ],
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Sigla SIGAA exibida no chip de status do card e na legenda. Null = sem
/// chip: disponível já é a cor "normal" de quem pode cursar, e bloqueada é
/// comunicada pelo cadeado no próprio card.
String? _siglaStatus(StatusMateria status) => switch (status) {
  StatusMateria.concluida => 'APR',
  StatusMateria.emCurso => 'MATR',
  StatusMateria.reprovada => 'REP',
  _ => null,
};

/// Rótulo da legenda de status, com a sigla SIGAA quando existir
/// ("Concluída (APR)").
String _labelLegendaStatus(StatusMateria status) {
  final sigla = _siglaStatus(status);
  return sigla == null ? status.label : '${status.label} ($sigla)';
}

/// Etiqueta de natureza nos cards — cores exatas do site
/// (`MateriaNaturezaBadge.svelte`, Tailwind v4 em sRGB): opt. blue-500 @85%,
/// optatória amber-500 @90%, mód. livre teal-400 @90%. "plano" é exclusiva
/// do app. Obrigatória não rende etiqueta: é o caso normal da matriz.
enum _EtiquetaNatureza {
  optativa(
    'opt.',
    'conta como carga optativa',
    Color(0xD92B7FFF),
    Colors.white,
  ),
  optatoria(
    'optatória',
    'optativa exigida por obrigatória',
    Color(0xE6FE9A00),
    Colors.black,
  ),
  moduloLivre(
    'mód. livre',
    'cursada fora da matriz (módulo livre)',
    Color(0xE600D5BE),
    Colors.black,
  ),
  planejada(
    'plano',
    'optativa planejada por você (✕ remove)',
    Color(0xE68B44F5),
    Colors.white,
  );

  final String label;
  final String descricao;
  final Color cor;
  final Color corTexto;
  const _EtiquetaNatureza(this.label, this.descricao, this.cor, this.corTexto);
}

/// Chip pequeno dos cards/legenda no formato dos badges do site: raio 4,
/// padding 2×6, peso 500 (créditos usam raio 6 e peso 700, como o
/// `SubjectCard.svelte`).
class _ChipCard extends StatelessWidget {
  final String label;
  final Color cor;
  final Color corTexto;
  final double raio;
  final FontWeight peso;

  const _ChipCard({
    required this.label,
    required this.cor,
    required this.corTexto,
    this.raio = 4,
    this.peso = FontWeight.w500,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
      decoration: BoxDecoration(
        color: cor,
        borderRadius: BorderRadius.circular(raio),
      ),
      child: Text(
        label,
        style: Theme.of(context).textTheme.labelSmall?.copyWith(
          color: corTexto,
          fontSize: 10,
          fontWeight: peso,
        ),
      ),
    );
  }
}

class _ColunaSemestre extends ConsumerWidget {
  final DadosColuna coluna;
  final CursoModel curso;
  final DadosFluxogramaUser? dados;
  final ResultadoStatus resultado;
  final Map<String, List<String>> optatorias;
  final UnidadeCarga unidade;

  /// Optativas planejadas para o semestre desta coluna.
  final List<OptativaPlanejada> planejadas;

  /// Chave de medição por código (posições das linhas de conexão); null
  /// quando o código já apareceu em outra coluna.
  final Key? Function(String codigo) chaveDoCard;

  /// Matéria destacada no modo de conexões "direto" (null fora dele).
  final String? codigoSelecionado;

  const _ColunaSemestre({
    required this.coluna,
    required this.curso,
    required this.dados,
    required this.resultado,
    required this.optatorias,
    required this.unidade,
    required this.planejadas,
    required this.chaveDoCard,
    required this.codigoSelecionado,
  });

  /// Etiqueta de natureza do card; null (obrigatória) não rende nada.
  _EtiquetaNatureza? _etiquetaDe(MateriaModel materia) {
    if (coluna.isModuloLivre) return _EtiquetaNatureza.moduloLivre;
    if (!materia.isOptativa) return null;
    final codigo = materia.codigoMateria.trim().toUpperCase();
    return optatorias.containsKey(codigo)
        ? _EtiquetaNatureza.optatoria
        : _EtiquetaNatureza.optativa;
  }

  /// Matéria de uma optativa planejada: a da matriz quando existe (status,
  /// ementa e pré-requisitos reais); senão um stub com os dados persistidos
  /// (disciplina da busca geral, fora da matriz).
  MateriaModel _materiaDaPlanejada(OptativaPlanejada planejada) {
    final codigo = planejada.codigoMateria.trim().toUpperCase();
    for (final materia in curso.materias) {
      if (materia.codigoMateria.trim().toUpperCase() == codigo) return materia;
    }
    return MateriaModel(
      ementa: '',
      idMateria: 0,
      nomeMateria: planejada.nomeMateria.trim().isNotEmpty
          ? planejada.nomeMateria
          : codigo,
      codigoMateria: planejada.codigoMateria,
      nivel: 0,
      creditos: planejada.creditos,
    );
  }

  /// Status do card. Os stubs do módulo livre estão fora da matriz (o mapa
  /// por código não os conhece), então caem nos conjuntos do histórico —
  /// mesma regra do sheet de detalhes ([ResultadoStatus.statusComHistorico]).
  StatusMateria _statusDe(MateriaModel materia) =>
      resultado.statusComHistorico(materia.codigoMateria);

  /// Total da coluna em créditos ou horas; com histórico aplicado vira
  /// "realizado / exigido", como o badge do `SemesterColumn` do site.
  String _subtituloTotais() {
    final total = coluna.materias.fold<int>(
      0,
      (soma, materia) => soma + materia.creditos,
    );
    final concluidos = coluna.materias
        .where((materia) => _statusDe(materia) == StatusMateria.concluida)
        .fold<int>(0, (soma, materia) => soma + materia.creditos);

    if (unidade == UnidadeCarga.horas) {
      final totalHoras = total * 15;
      if (dados == null) return '${totalHoras}h';
      return '${concluidos * 15} / ${totalHoras}h';
    }
    if (dados == null) return '$total créditos';
    return '$concluidos / $total cr';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    // Planejada que o histórico já cobre (concluída/em curso) aparece na
    // coluna "Optativas" — renderizar aqui de novo duplicaria o card.
    final materiasPlanejadas = planejadas
        .map(_materiaDaPlanejada)
        .where(
          (materia) => switch (_statusDe(materia)) {
            StatusMateria.concluida || StatusMateria.emCurso => false,
            _ => true,
          },
        )
        .toList();

    return Container(
      width: 150,
      margin: const EdgeInsets.only(right: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(coluna.titulo, style: Theme.of(context).textTheme.titleSmall),
          Text(
            _subtituloTotais(),
            style: Theme.of(
              context,
            ).textTheme.labelSmall?.copyWith(color: AppColors.mutedForeground),
          ),
          const SizedBox(height: 8),
          for (final materia in coluna.materias)
            _MateriaCard(
              chaveMedicao: chaveDoCard(materia.codigoMateria),
              materia: materia,
              status: _statusDe(materia),
              etiqueta: _etiquetaDe(materia),
              unidade: unidade,
              selecionada: materia.codigoMateria == codigoSelecionado,
              dadosUsuario: encontrarDadosDaMateria(
                dados,
                materia.codigoMateria,
              ),
              onTap: () {
                // No modo "direto", o toque também vira a seleção das linhas
                // (o hover do site) — sem perder o sheet.
                if (ref.read(modoConexoesProvider) == ModoConexoes.direto) {
                  ref.read(materiaConexoesProvider.notifier).state =
                      materia.codigoMateria;
                }
                // Toque abre na aba "Cadeia" (roadmap topológico, como o
                // dialog mobile do site); a aba "Detalhes" fica a um toque.
                mostrarCadeiaPreRequisitos(
                  context,
                  materia: materia,
                  curso: curso,
                  resultado: resultado,
                  dadosUsuario: encontrarDadosDaMateria(
                    dados,
                    materia.codigoMateria,
                  ),
                );
              },
              // Long-press: atalho direto para a aba "Detalhes" (ementa,
              // status, equivalências).
              onLongPress: () => mostrarDetalhesMateria(
                context,
                materia: materia,
                curso: curso,
                resultado: resultado,
                dadosUsuario: encontrarDadosDaMateria(
                  dados,
                  materia.codigoMateria,
                ),
              ),
            ),
          // Optativas planejadas do semestre, ao final da coluna, com o botão
          // de remover no próprio card (o "✕" da seção do site).
          for (final materia in materiasPlanejadas)
            _MateriaCard(
              chaveMedicao: chaveDoCard(materia.codigoMateria),
              materia: materia,
              status: _statusDe(materia),
              etiqueta: _EtiquetaNatureza.planejada,
              unidade: unidade,
              selecionada: materia.codigoMateria == codigoSelecionado,
              dadosUsuario: encontrarDadosDaMateria(
                dados,
                materia.codigoMateria,
              ),
              onTap: () {
                if (ref.read(modoConexoesProvider) == ModoConexoes.direto) {
                  ref.read(materiaConexoesProvider.notifier).state =
                      materia.codigoMateria;
                }
                mostrarCadeiaPreRequisitos(
                  context,
                  materia: materia,
                  curso: curso,
                  resultado: resultado,
                  dadosUsuario: encontrarDadosDaMateria(
                    dados,
                    materia.codigoMateria,
                  ),
                );
              },
              onLongPress: () => mostrarDetalhesMateria(
                context,
                materia: materia,
                curso: curso,
                resultado: resultado,
                dadosUsuario: encontrarDadosDaMateria(
                  dados,
                  materia.codigoMateria,
                ),
              ),
              aoRemover: () {
                ref
                    .read(optativasPlanejadasProvider(curso.idCurso).notifier)
                    .remover(materia.codigoMateria);
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      '${materia.codigoMateria} removida do planejamento.',
                    ),
                  ),
                );
              },
            ),
        ],
      ),
    );
  }
}

class _MateriaCard extends StatelessWidget {
  /// GlobalKey de medição das conexões — vai no Material interno (fora do
  /// Padding) para o retângulo medido ser o do card visível.
  final Key? chaveMedicao;
  final MateriaModel materia;
  final StatusMateria status;
  final _EtiquetaNatureza? etiqueta;

  /// Unidade do chip de carga do card (créditos ou horas), seguindo o
  /// toggle do sheet "Exibição" — mesmo valor dos totais da coluna.
  final UnidadeCarga unidade;

  /// Destacada no modo de conexões "direto" (borda violeta).
  final bool selecionada;
  final DadosMateria? dadosUsuario;
  final VoidCallback onTap;
  final VoidCallback onLongPress;

  /// Só nas optativas planejadas: mostra o "✕" que as remove do planejamento.
  final VoidCallback? aoRemover;

  const _MateriaCard({
    required this.chaveMedicao,
    required this.materia,
    required this.status,
    required this.etiqueta,
    required this.unidade,
    required this.selecionada,
    required this.dadosUsuario,
    required this.onTap,
    required this.onLongPress,
    this.aoRemover,
  });

  @override
  Widget build(BuildContext context) {
    // Badges de conquista do SubjectCard do site (mutuamente exclusivos):
    // "equiv." quando a conclusão veio de equivalência reconhecida no upload;
    // "aprov." quando veio de aproveitamento de estudos (status SIGAA CUMP).
    final concluidaPorEquivalencia =
        status == StatusMateria.concluida &&
        dadosUsuario?.tipoDado == 'equivalencia';
    final concluidaPorAproveitamento =
        status == StatusMateria.concluida &&
        !concluidaPorEquivalencia &&
        dadosUsuario?.status.trim().toUpperCase() == 'CUMP';
    final sigla = _siglaStatus(status);

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Material(
        key: chaveMedicao,
        color: status.cor,
        borderRadius: BorderRadius.circular(AppTheme.radius),
        child: InkWell(
          borderRadius: BorderRadius.circular(AppTheme.radius),
          onTap: onTap,
          onLongPress: onLongPress,
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(AppTheme.radius),
              border: Border.all(
                color: selecionada
                    ? corConexaoPreRequisito
                    : Colors.white.withValues(alpha: 0.10),
                width: selecionada ? 1.5 : 1,
              ),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        materia.codigoMateria,
                        style: AppTheme.codigoMateriaStyle(
                          fontSize: 11.5,
                          color: Colors.white.withValues(alpha: 0.75),
                        ),
                      ),
                    ),
                    if (aoRemover != null)
                      InkWell(
                        borderRadius: BorderRadius.circular(10),
                        onTap: aoRemover,
                        child: Padding(
                          padding: const EdgeInsets.all(2),
                          child: Icon(
                            Icons.close,
                            size: 14,
                            color: Colors.white.withValues(alpha: 0.6),
                          ),
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  materia.nomeMateria,
                  maxLines: 3,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                    color: Colors.white,
                    fontWeight: FontWeight.w600,
                    height: 1.25,
                  ),
                ),
                const SizedBox(height: 6),
                // Wrap: com até 4 etiquetas (créditos, status, equiv.,
                // natureza) uma Row estouraria os 150px do card.
                Wrap(
                  spacing: 4,
                  runSpacing: 4,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    _ChipCard(
                      label: unidade == UnidadeCarga.horas
                          ? '${materia.creditos * 15}h'
                          : '${materia.creditos}cr',
                      cor: Colors.black.withValues(alpha: 0.25),
                      corTexto: Colors.white70,
                      raio: 6,
                      peso: FontWeight.w700,
                    ),
                    if (sigla != null)
                      _ChipCard(
                        label: sigla,
                        cor: Colors.black.withValues(alpha: 0.25),
                        corTexto: Colors.white,
                        peso: FontWeight.w600,
                      ),
                    if (concluidaPorEquivalencia)
                      const _ChipCard(
                        label: 'equiv.',
                        // purple-500 @90% do site.
                        cor: Color(0xE6AD46FF),
                        corTexto: Colors.white,
                      ),
                    if (concluidaPorAproveitamento)
                      const _ChipCard(
                        label: 'aprov.',
                        // zinc-50 @95% com texto emerald-900 (o verde some
                        // sobre o card verde — mesma solução do site).
                        cor: Color(0xF2FAFAFA),
                        corTexto: Color(0xFF004F3B),
                        peso: FontWeight.w600,
                      ),
                    if (etiqueta != null)
                      _ChipCard(
                        label: etiqueta!.label,
                        cor: etiqueta!.cor,
                        corTexto: etiqueta!.corTexto,
                      ),
                    if (status == StatusMateria.bloqueada)
                      Icon(
                        Icons.lock_outline,
                        size: 12,
                        color: Colors.white.withValues(alpha: 0.5),
                      ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

// ── Aviso com retentativa ────────────────────────────────────────────────────

/// Aviso centralizado (ícone + mensagem + "Tentar novamente"), usado tanto
/// para erros quanto para a lista de cursos vazia — nunca tela em branco.
class _AvisoView extends StatelessWidget {
  final IconData icone;
  final Color corIcone;
  final String mensagem;
  final VoidCallback onTentarNovamente;

  const _AvisoView({
    required this.icone,
    required this.corIcone,
    required this.mensagem,
    required this.onTentarNovamente,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icone, size: 40, color: corIcone),
            const SizedBox(height: 12),
            Text(
              mensagem,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
            const SizedBox(height: 16),
            OutlinedButton(
              onPressed: onTentarNovamente,
              child: const Text('Tentar novamente'),
            ),
          ],
        ),
      ),
    );
  }
}
