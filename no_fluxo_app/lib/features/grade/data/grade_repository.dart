/// Repositório da grade horária do aluno.
///
/// Duas fontes compõem a grade:
///  1. **Automática** — matérias com status MATR no fluxograma do aluno
///     (`dados_users.fluxograma_atual`), casadas com a oferta da tabela
///     `turmas` no período letivo ativo (RPC `periodo_letivo_atual`);
///  2. **Manual** — turmas que o aluno adicionou pelo botão "+ turma",
///     persistidas localmente em `shared_preferences`.
///
/// ### Formato da persistência local (fonte manual)
/// Chave: `grade_manual_v1_<idUser>_<periodo>` (ex.: `grade_manual_v1_42_2026.1`;
/// visitante usa idUser 0). Valor: JSON string
/// ```json
/// {"versao": 1, "turmas": [ <TurmaModel.toJson()>, ... ]}
/// ```
/// Guardar o `TurmaModel` inteiro permite exibir a grade manual offline.
/// O campo opcional `"travadas": [idTurmas, ...]` guarda as turmas que o
/// aluno travou para o "Montar automaticamente" não mexer.
///
/// ### Cenários
/// A grade manual pode ter vários cenários (como no montador do site). O
/// cenário 0 usa a chave acima, sem sufixo — quem já tinha grade manual não
/// perde nada. Os outros usam `grade_manual_v1_<idUser>_<periodo>_c<id>`.
/// O índice fica em `grade_cenarios_v1_<idUser>_<periodo>`:
/// ```json
/// {"versao": 1, "ativo": 0, "cenarios": [{"id": 0, "nome": "Minha grade"}]}
/// ```
/// Sem índice gravado, existe só o cenário 0 ("Minha grade").
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../../../core/models/turma_model.dart';
import '../../../core/models/user_model.dart';
import '../../../core/services/supabase_service.dart';
import '../../../core/services/periodo_letivo.dart';
import '../../../core/utils/busca.dart';
import '../../../core/utils/json_utils.dart';
import '../../turmas/data/turmas_repository.dart' show kTurmaColunasSelect;
import '../../turmas/domain/turmas_logic.dart' show ordenarTurmas;
import '../domain/grade_builder.dart';

/// Resultado da busca de matéria para o "+ turma".
class MateriaBusca {
  final int idMateria;
  final String codigo;
  final String nome;

  const MateriaBusca({
    required this.idMateria,
    required this.codigo,
    required this.nome,
  });
}

/// Um cenário de grade manual.
class CenarioGrade {
  final int id;
  final String nome;

  const CenarioGrade({required this.id, required this.nome});

  Map<String, dynamic> toJson() => {'id': id, 'nome': nome};
}

/// Lista de cenários + qual está ativo.
class CenariosGrade {
  final int ativo;
  final List<CenarioGrade> cenarios;

  const CenariosGrade({required this.ativo, required this.cenarios});

  /// Estado sem índice gravado: só o cenário 0.
  static const padrao = CenariosGrade(
    ativo: 0,
    cenarios: [CenarioGrade(id: 0, nome: 'Minha grade')],
  );

  CenarioGrade get atual =>
      cenarios.firstWhere((c) => c.id == ativo, orElse: () => cenarios.first);

  Map<String, dynamic> toJson() => {
    'versao': 1,
    'ativo': ativo,
    'cenarios': cenarios.map((c) => c.toJson()).toList(),
  };

  /// Lê o índice; qualquer coisa inválida vira [padrao].
  static CenariosGrade fromJson(Map<String, dynamic>? json) {
    if (json == null) return padrao;
    final cenarios = <CenarioGrade>[
      for (final item in asListOr(json['cenarios']))
        if (asMapOrNull(item) != null)
          CenarioGrade(
            id: parseIntOr(asMapOrNull(item)!['id']),
            nome: parseStringOr(asMapOrNull(item)!['nome'], 'Cenário'),
          ),
    ];
    if (cenarios.isEmpty) return padrao;
    final ativo = parseIntOr(json['ativo']);
    return CenariosGrade(
      ativo: cenarios.any((c) => c.id == ativo) ? ativo : cenarios.first.id,
      cenarios: cenarios,
    );
  }
}

/// Contrato do repositório — a UI depende só disto (fácil de falsificar em
/// widget tests).
abstract class GradeRepository {
  /// Carrega a grade completa (fonte automática + manual), sem duplicar
  /// turma presente nas duas fontes (a automática prevalece).
  Future<List<TurmaGrade>> carregarGrade({
    DadosFluxogramaUser? dados,
    required int idUser,
  });

  /// Grava uma turma na grade manual (substitui se o `idTurmas` já existir).
  Future<void> adicionarTurmaManual({
    required int idUser,
    required TurmaModel turma,
  });

  /// Remove uma turma da grade manual.
  Future<void> removerTurmaManual({required int idUser, required int idTurmas});

  /// Busca global de matérias por código ou nome (mínimo
  /// [kMinCaracteresBusca] caracteres).
  Future<List<MateriaBusca>> buscarMaterias(String query);

  /// Turmas ofertadas de uma matéria no período letivo ativo.
  Future<List<TurmaModel>> turmasDaMateria(int idMateria);

  /// Turmas ofertadas de várias matérias (por código) no período ativo —
  /// a oferta que o "Montar automaticamente" considera.
  Future<List<TurmaModel>> turmasDasMaterias(List<String> codigos);

  /// Cenários do aluno no período ativo.
  Future<CenariosGrade> carregarCenarios({required int idUser});

  /// Grava o índice de cenários (criar, renomear, excluir, ativar).
  /// Excluir um cenário também apaga as turmas dele.
  Future<void> salvarCenarios({
    required int idUser,
    required CenariosGrade cenarios,
  });

  /// Substitui as turmas manuais do cenário ativo (resultado da montagem
  /// automática ou troca de turma), com as travas.
  Future<void> substituirTurmasManuais({
    required int idUser,
    required List<TurmaModel> turmas,
    required Set<int> travadas,
  });
}

/// Implementação real: Supabase (fontes remotas) + shared_preferences
/// (grade manual).
class SupabaseGradeRepository implements GradeRepository {
  /// Período fixo para testes (pula a RPC `periodo_letivo_atual`).
  final String? periodoFixo;

  SupabaseGradeRepository({this.periodoFixo});

  // ── Período letivo ─────────────────────────────────────────────────────────

  /// Período letivo ativo (ex.: "2026.1") — fonte única no core, com cache e
  /// fallback pela data local embutidos.
  Future<String> _periodoAtivo() async {
    if (periodoFixo != null) return periodoFixo!;
    return PeriodoLetivo.atual();
  }

  // ── Fonte 1: matérias MATR do fluxograma ───────────────────────────────────

  /// Casa os pares (código, turma) do fluxograma com a oferta do período.
  Future<List<TurmaModel>> _turmasDoFluxograma(
    DadosFluxogramaUser dados,
    String periodo,
  ) async {
    final pares = materiasEmCursoComTurma(dados);
    if (pares.isEmpty) return const [];

    // Resolve código → id_materia.
    final codigos = pares.map((p) => p.codigo).toSet().toList();
    final materias = await SupabaseService.client
        .from('materias')
        .select('id_materia, codigo_materia')
        .inFilter('codigo_materia', codigos);
    final idPorCodigo = <String, int>{
      for (final m in asListOr(materias))
        if (asMapOrNull(m) != null)
          parseStringOr(asMapOrNull(m)!['codigo_materia']).trim().toUpperCase():
              parseIntOr(asMapOrNull(m)!['id_materia']),
    };
    if (idPorCodigo.isEmpty) return const [];

    final rows = await SupabaseService.client
        .from('turmas')
        .select(kTurmaColunasSelect)
        .inFilter('id_materia', idPorCodigo.values.toList())
        .eq('ano_periodo', periodo);

    final ofertadas = [
      for (final row in asListOr(rows))
        if (asMapOrNull(row) != null) TurmaModel.fromJson(asMapOrNull(row)!),
    ];

    // Só entra a turma exata em que o aluno está matriculado.
    final chavesAluno = {for (final p in pares) '${p.codigo}|${p.turma}'};
    return ofertadas
        .where(
          (t) => chavesAluno.contains(
            '${(t.codigoMateria ?? '').trim().toUpperCase()}'
            '|${t.turma.trim().toUpperCase()}',
          ),
        )
        .toList();
  }

  // ── Fonte 2: grade manual em shared_preferences ────────────────────────────

  String _chaveCenarios(int idUser, String periodo) =>
      'grade_cenarios_v1_${idUser}_$periodo';

  /// Cenário 0 fica na chave original (compatível com a grade manual antiga).
  String _chaveManual(int idUser, String periodo, [int cenario = 0]) =>
      cenario == 0
      ? 'grade_manual_v1_${idUser}_$periodo'
      : 'grade_manual_v1_${idUser}_${periodo}_c$cenario';

  Future<CenariosGrade> _lerCenarios(int idUser, String periodo) async {
    final prefs = await SharedPreferences.getInstance();
    return CenariosGrade.fromJson(
      decodeJsonMap(prefs.getString(_chaveCenarios(idUser, periodo))),
    );
  }

  Future<({List<TurmaModel> turmas, Set<int> travadas})> _carregarManuais(
    int idUser,
    String periodo,
  ) async {
    final cenario = (await _lerCenarios(idUser, periodo)).ativo;
    final prefs = await SharedPreferences.getInstance();
    final map = decodeJsonMap(
      prefs.getString(_chaveManual(idUser, periodo, cenario)),
    );
    if (map == null) return (turmas: const <TurmaModel>[], travadas: <int>{});
    return (
      turmas: [
        for (final item in asListOr(map['turmas']))
          if (asMapOrNull(item) != null)
            TurmaModel.fromJson(asMapOrNull(item)!),
      ],
      travadas: {for (final id in asListOr(map['travadas'])) parseIntOr(id)},
    );
  }

  Future<void> _salvarManuais(
    int idUser,
    String periodo,
    List<TurmaModel> turmas, {
    Set<int> travadas = const {},
  }) async {
    final cenario = (await _lerCenarios(idUser, periodo)).ativo;
    final prefs = await SharedPreferences.getInstance();
    final ids = {for (final t in turmas) t.idTurmas};
    await prefs.setString(
      _chaveManual(idUser, periodo, cenario),
      jsonEncode({
        'versao': 1,
        'turmas': turmas.map((t) => t.toJson()).toList(),
        if (travadas.isNotEmpty)
          'travadas': travadas.where(ids.contains).toList(),
      }),
    );
  }

  @override
  Future<CenariosGrade> carregarCenarios({required int idUser}) async =>
      _lerCenarios(idUser, await _periodoAtivo());

  @override
  Future<void> salvarCenarios({
    required int idUser,
    required CenariosGrade cenarios,
  }) async {
    final periodo = await _periodoAtivo();
    final prefs = await SharedPreferences.getInstance();
    final anteriores = await _lerCenarios(idUser, periodo);
    final mantidos = {for (final c in cenarios.cenarios) c.id};
    for (final c in anteriores.cenarios) {
      if (!mantidos.contains(c.id)) {
        await prefs.remove(_chaveManual(idUser, periodo, c.id));
      }
    }
    await prefs.setString(
      _chaveCenarios(idUser, periodo),
      jsonEncode(cenarios.toJson()),
    );
  }

  @override
  Future<void> substituirTurmasManuais({
    required int idUser,
    required List<TurmaModel> turmas,
    required Set<int> travadas,
  }) async {
    final periodo = await _periodoAtivo();
    await _salvarManuais(idUser, periodo, turmas, travadas: travadas);
  }

  @override
  Future<void> adicionarTurmaManual({
    required int idUser,
    required TurmaModel turma,
  }) async {
    final periodo = await _periodoAtivo();
    final atuais = await _carregarManuais(idUser, periodo);
    final novas = [
      for (final t in atuais.turmas)
        if (t.idTurmas != turma.idTurmas) t,
      turma,
    ];
    await _salvarManuais(idUser, periodo, novas, travadas: atuais.travadas);
  }

  @override
  Future<void> removerTurmaManual({
    required int idUser,
    required int idTurmas,
  }) async {
    final periodo = await _periodoAtivo();
    final atuais = await _carregarManuais(idUser, periodo);
    await _salvarManuais(
      idUser,
      periodo,
      atuais.turmas.where((t) => t.idTurmas != idTurmas).toList(),
      travadas: atuais.travadas,
    );
  }

  // ── Grade completa ─────────────────────────────────────────────────────────

  @override
  Future<List<TurmaGrade>> carregarGrade({
    DadosFluxogramaUser? dados,
    required int idUser,
  }) async {
    final periodo = await _periodoAtivo();

    // As duas fontes são independentes entre si — carrega em paralelo.
    Future<List<TurmaModel>> automaticasOuVazio() async {
      if (dados == null) return const [];
      try {
        return await _turmasDoFluxograma(dados, periodo);
      } catch (e) {
        // Sem rede/erro remoto: a grade manual (local) ainda deve aparecer.
        debugPrint('Grade: falha ao carregar turmas do fluxograma: $e');
        return const [];
      }
    }

    final fontes = await Future.wait<Object>([
      automaticasOuVazio(),
      _carregarManuais(idUser, periodo),
    ]);
    final automaticas = fontes[0] as List<TurmaModel>;
    final manuais = fontes[1] as ({List<TurmaModel> turmas, Set<int> travadas});

    final idsAutomaticas = automaticas.map((t) => t.idTurmas).toSet();
    return [
      for (final t in automaticas) TurmaGrade(turma: t),
      for (final t in manuais.turmas)
        if (!idsAutomaticas.contains(t.idTurmas))
          TurmaGrade(
            turma: t,
            manual: true,
            travada: manuais.travadas.contains(t.idTurmas),
          ),
    ];
  }

  // ── Busca para o "+ turma" ─────────────────────────────────────────────────

  @override
  Future<List<MateriaBusca>> buscarMaterias(String query) async {
    final safe = sanitizarTermoBusca(query);
    if (safe.length < kMinCaracteresBusca) return const [];
    final up = safe.toUpperCase();

    final rows = await SupabaseService.client
        .from('materias')
        .select('id_materia, codigo_materia, nome_materia')
        .or('codigo_materia.ilike.%$up%,nome_materia.ilike.%$safe%')
        .order('codigo_materia', ascending: true)
        .limit(30);

    return [
      for (final row in asListOr(rows))
        if (asMapOrNull(row) != null)
          MateriaBusca(
            idMateria: parseIntOr(asMapOrNull(row)!['id_materia']),
            codigo: parseStringOr(asMapOrNull(row)!['codigo_materia']),
            nome: parseStringOr(asMapOrNull(row)!['nome_materia']),
          ),
    ];
  }

  @override
  Future<List<TurmaModel>> turmasDaMateria(int idMateria) async {
    final periodo = await _periodoAtivo();
    final rows = await SupabaseService.client
        .from('turmas')
        .select(kTurmaColunasSelect)
        .eq('id_materia', idMateria)
        .eq('ano_periodo', periodo)
        .order('turma', ascending: true);

    // Mesma ordenação da feature Turmas (alfabética com desempate estável).
    return ordenarTurmas([
      for (final row in asListOr(rows))
        if (asMapOrNull(row) != null) TurmaModel.fromJson(asMapOrNull(row)!),
    ]);
  }

  @override
  Future<List<TurmaModel>> turmasDasMaterias(List<String> codigos) async {
    final alvo = {
      for (final c in codigos)
        if (c.trim().isNotEmpty) c.trim().toUpperCase(),
    }.toList();
    if (alvo.isEmpty) return const [];
    final periodo = await _periodoAtivo();

    final materias = await SupabaseService.client
        .from('materias')
        .select('id_materia')
        .inFilter('codigo_materia', alvo);
    final ids = [
      for (final m in asListOr(materias))
        if (asMapOrNull(m) != null) parseIntOr(asMapOrNull(m)!['id_materia']),
    ];
    if (ids.isEmpty) return const [];

    final rows = await SupabaseService.client
        .from('turmas')
        .select(kTurmaColunasSelect)
        .inFilter('id_materia', ids)
        .eq('ano_periodo', periodo);
    return [
      for (final row in asListOr(rows))
        if (asMapOrNull(row) != null) TurmaModel.fromJson(asMapOrNull(row)!),
    ];
  }
}

/// Repositório da grade (override em testes com um fake).
final gradeRepositoryProvider = Provider<GradeRepository>(
  (ref) => SupabaseGradeRepository(),
);
