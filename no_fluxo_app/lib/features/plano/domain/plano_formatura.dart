/// Modelos do Plano de Formatura (Motor 2) — espelho do
/// `PlanoFormaturav2` que o backend devolve em `POST /planejamento/gerar-plano`
/// (ver `frontend/src/lib/types/plano-formatura.ts` no site).
library;

import '../../../core/utils/json_utils.dart';

/// Teto e piso de créditos por semestre — os mesmos do site e do Motor 2.
const int kLimiteCreditosMin = 8;
const int kLimiteCreditosMax = 32;

/// Objetivo do aluno no onboarding do plano.
enum ObjetivoPlano {
  equilibrio('equilibrio', 'equilibrado', 'Equilíbrio'),
  velocidade('velocidade', 'velocidade', 'Velocidade');

  /// Valor gravado em `preferencias_plano` (mesmo do site).
  final String valorSalvo;

  /// Valor que o backend aceita no body.
  final String valorApi;
  final String rotulo;

  const ObjetivoPlano(this.valorSalvo, this.valorApi, this.rotulo);

  static ObjetivoPlano deValor(Object? valor) => ObjetivoPlano.values
      .firstWhere((o) => o.valorSalvo == valor, orElse: () => equilibrio);
}

/// Preferências do plano, guardadas em `dados_users.preferencias_plano`
/// (o mesmo campo do site: mudar no app vale no site e vice-versa).
class PreferenciasPlano {
  final int limiteCreditos;
  final ObjetivoPlano objetivo;
  final bool trabalha;
  final bool onboardingConcluido;

  /// Códigos adiados pelo aluno ("Adiar" no card).
  final List<String> adiar;

  const PreferenciasPlano({
    this.limiteCreditos = 24,
    this.objetivo = ObjetivoPlano.equilibrio,
    this.trabalha = false,
    this.onboardingConcluido = false,
    this.adiar = const [],
  });

  PreferenciasPlano copyWith({
    int? limiteCreditos,
    ObjetivoPlano? objetivo,
    bool? trabalha,
    bool? onboardingConcluido,
    List<String>? adiar,
  }) => PreferenciasPlano(
    limiteCreditos: limiteCreditos ?? this.limiteCreditos,
    objetivo: objetivo ?? this.objetivo,
    trabalha: trabalha ?? this.trabalha,
    onboardingConcluido: onboardingConcluido ?? this.onboardingConcluido,
    adiar: adiar ?? this.adiar,
  );

  factory PreferenciasPlano.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const PreferenciasPlano();
    final limite = parseIntOr(json['limiteCreditos'], 24);
    final restricoes = asMapOrNull(json['restricoes']);
    return PreferenciasPlano(
      limiteCreditos: limite.clamp(kLimiteCreditosMin, kLimiteCreditosMax),
      objetivo: ObjetivoPlano.deValor(json['objetivo']),
      trabalha: json['trabalha'] == true,
      onboardingConcluido: json['onboardingConcluido'] == true,
      adiar: [
        for (final c in asListOr(restricoes?['adiar']))
          if (parseStringOr(c).trim().isNotEmpty)
            parseStringOr(c).trim().toUpperCase(),
      ],
    );
  }

  /// Mescla estes campos no JSON já salvo, sem perder o que o site grava
  /// ali e o app não conhece (ex.: `moduloLivre`, `restricoes.priorizar`).
  Map<String, dynamic> mesclarEm(Map<String, dynamic>? existente) {
    final base = Map<String, dynamic>.from(existente ?? const {});
    final restricoes = Map<String, dynamic>.from(
      asMapOrNull(base['restricoes']) ?? const {'adiar': [], 'priorizar': []},
    );
    restricoes['adiar'] = adiar;
    restricoes.putIfAbsent('priorizar', () => <String>[]);
    return base
      ..['limiteCreditos'] = limiteCreditos
      ..['objetivo'] = objetivo.valorSalvo
      ..['trabalha'] = trabalha
      ..['onboardingConcluido'] = onboardingConcluido
      ..['restricoes'] = restricoes;
  }
}

/// Item de um semestre do plano: matéria ou slot genérico de carga.
sealed class ItemPlano {
  const ItemPlano();

  /// Créditos que o item ocupa no semestre.
  int get creditos;

  static ItemPlano? fromJson(Object? raw) {
    final json = asMapOrNull(raw);
    if (json == null) return null;
    final tipo = parseStringOr(json['tipo']);
    if (tipo == 'optativa_slot' || tipo == 'complementar_slot') {
      return SlotPlano(
        complementar: tipo == 'complementar_slot',
        horas: parseIntOr(json['ch']),
        descricao: parseStringOr(json['descricao']),
      );
    }
    final codigo = parseStringOr(json['codigo']).trim().toUpperCase();
    if (codigo.isEmpty) return null;
    return MateriaPlano(
      codigo: codigo,
      nome: parseStringOr(json['nome'], codigo),
      creditos: parseIntOr(json['creditos']),
      critica: json['critica'] == true,
      desbloqueiaDireto: parseIntOr(json['desbloqueia_direto']),
      motivo: parseStringOr(json['motivo']),
      optativa: json['optativa'] == true,
    );
  }
}

class MateriaPlano extends ItemPlano {
  final String codigo;
  final String nome;
  @override
  final int creditos;

  /// Atrasa a formatura se não for cursada no semestre indicado.
  final bool critica;

  /// Quantas matérias ela destrava diretamente.
  final int desbloqueiaDireto;

  /// Por que o Motor 2 a colocou neste semestre.
  final String motivo;

  /// Optativa adicionada pelo aluno.
  final bool optativa;

  const MateriaPlano({
    required this.codigo,
    required this.nome,
    required this.creditos,
    this.critica = false,
    this.desbloqueiaDireto = 0,
    this.motivo = '',
    this.optativa = false,
  });
}

/// Carga genérica a cumprir (optativa ou complementar), sem matéria definida.
class SlotPlano extends ItemPlano {
  final bool complementar;
  final int horas;
  final String descricao;

  const SlotPlano({
    required this.complementar,
    required this.horas,
    required this.descricao,
  });

  @override
  int get creditos => (horas / 15).round();
}

/// Tipo do semestre no plano.
enum TipoSemestrePlano {
  recomendado('Recomendado'),
  estimado('Estimado');

  final String rotulo;
  const TipoSemestrePlano(this.rotulo);
}

class SemestrePlano {
  /// "2027.1" quando o backend informa.
  final String? semestre;
  final int indice;
  final TipoSemestrePlano tipo;
  final int creditos;

  /// Horas exatas do semestre (o backend evita arredondar duas vezes).
  final int? horasInternas;
  final List<ItemPlano> itens;

  const SemestrePlano({
    required this.semestre,
    required this.indice,
    required this.tipo,
    required this.creditos,
    required this.itens,
    this.horasInternas,
  });

  int get horas => horasInternas ?? creditos * 15;

  factory SemestrePlano.fromJson(Map<String, dynamic> json) {
    final semestre = parseStringOr(json['semestre']).trim();
    return SemestrePlano(
      semestre: semestre.isEmpty ? null : semestre,
      indice: parseIntOr(json['indice']),
      tipo: json['tipo'] == 'recomendado'
          ? TipoSemestrePlano.recomendado
          : TipoSemestrePlano.estimado,
      creditos: parseIntOr(json['creditos']),
      horasInternas: json['_horasInternas'] == null
          ? null
          : parseIntOr(json['_horasInternas']),
      itens: [
        for (final item in asListOr(json['materias']))
          ?ItemPlano.fromJson(item),
      ],
    );
  }
}

/// Matéria do semestre atual (MATR).
class MateriaEmCurso {
  final String codigo;
  final String nome;
  final int creditos;

  const MateriaEmCurso({
    required this.codigo,
    required this.nome,
    required this.creditos,
  });
}

class PlanoFormatura {
  final int semestresRestantes;
  final String? formaturaEstimada;
  final List<MateriaEmCurso> emCurso;
  final List<SemestrePlano> semestres;
  final List<String> naoAlocadas;
  final int horasIntegralizadas;
  final int horasEmCurso;
  final int horasExigidas;

  const PlanoFormatura({
    required this.semestresRestantes,
    required this.formaturaEstimada,
    required this.emCurso,
    required this.semestres,
    required this.naoAlocadas,
    this.horasIntegralizadas = 0,
    this.horasEmCurso = 0,
    this.horasExigidas = 0,
  });

  factory PlanoFormatura.fromJson(Map<String, dynamic> json) {
    final atual = asMapOrNull(json['semestreAtual']);
    final integ = asMapOrNull(json['integralizacao']);
    final formatura = parseStringOr(json['formaturaEstimada']).trim();
    return PlanoFormatura(
      semestresRestantes: parseIntOr(json['semestresRestantes']),
      formaturaEstimada: formatura.isEmpty ? null : formatura,
      emCurso: [
        for (final m in asListOr(atual?['materias']))
          if (asMapOrNull(m) != null)
            MateriaEmCurso(
              codigo: parseStringOr(asMapOrNull(m)!['codigo']).toUpperCase(),
              nome: parseStringOr(
                asMapOrNull(m)!['nome'],
                parseStringOr(asMapOrNull(m)!['codigo']),
              ),
              creditos: parseIntOr(asMapOrNull(m)!['creditos']),
            ),
      ],
      semestres: [
        for (final s in asListOr(json['plano']))
          if (asMapOrNull(s) != null) SemestrePlano.fromJson(asMapOrNull(s)!),
      ],
      naoAlocadas: [
        for (final c in asListOr(json['materiasNaoAlocadas'])) parseStringOr(c),
      ],
      horasIntegralizadas: parseIntOr(integ?['horasIntegralizadas']),
      horasEmCurso: parseIntOr(integ?['horasEmCurso']),
      horasExigidas: parseIntOr(integ?['horasExigidasTotal']),
    );
  }

  /// Matérias críticas no plano todo.
  int get criticas => semestres
      .expand((s) => s.itens)
      .whereType<MateriaPlano>()
      .where((m) => m.critica)
      .length;

  /// Formatura estimada; sem o campo do backend, avança [semestresRestantes]
  /// a partir de [periodoAtual] ("2026.2").
  String formatura(String periodoAtual) =>
      formaturaEstimada ??
      avancarPeriodo(
        periodoAtual,
        semestresRestantes < 1 ? 0 : semestresRestantes,
      );

  /// % integralizado ao fim de cada coluna: índice 0 = semestre em curso,
  /// depois um por semestre do plano. Vazio sem dados de integralização.
  List<int> percentuaisAcumulados() {
    if (horasExigidas <= 0) return const [];
    var acumulado = horasIntegralizadas + horasEmCurso;
    int pct(int h) => (h * 100 / horasExigidas).clamp(0, 100).round();
    final lista = [pct(acumulado)];
    for (final s in semestres) {
      acumulado += s.horas;
      lista.add(pct(acumulado));
    }
    return lista;
  }
}

/// "2026.2" + 3 → "2028.1". Período inválido devolve o próprio texto.
String avancarPeriodo(String periodo, int semestres) {
  final partes = periodo.split('.');
  final ano = int.tryParse(partes.isNotEmpty ? partes[0] : '');
  final p = int.tryParse(partes.length > 1 ? partes[1] : '');
  if (ano == null || p == null || (p != 1 && p != 2)) return periodo;
  final total = ano * 2 + (p - 1) + semestres;
  return '${total ~/ 2}.${total % 2 + 1}';
}
