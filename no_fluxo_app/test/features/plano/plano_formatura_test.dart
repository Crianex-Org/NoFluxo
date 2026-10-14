import 'package:flutter_test/flutter_test.dart';
import 'package:no_fluxo_app/features/plano/domain/plano_formatura.dart';

/// Resposta no formato do PlanoFormaturav2 do backend (Motor 2).
final _respostaMotor2 = <String, dynamic>{
  'semestresRestantes': 2,
  'formaturaEstimada': '2027.2',
  'semestreAtual': {
    'tipo': 'em_curso',
    'materias': [
      {'codigo': 'mat0026', 'nome': 'Cálculo 2', 'creditos': 6},
    ],
  },
  'plano': [
    {
      'semestre': '2027.1',
      'indice': 0,
      'tipo': 'recomendado',
      'creditos': 8,
      'materias': [
        {
          'codigo': 'IFD0173',
          'nome': 'Física 1 Experimental',
          'creditos': 2,
          'critica': true,
          'desbloqueia_direto': 1,
          'motivo': 'Reprovada',
        },
        {'tipo': 'optativa_slot', 'ch': 90, 'descricao': 'Optativa'},
      ],
    },
    {
      'indice': 1,
      'tipo': 'estimado',
      'creditos': 4,
      '_horasInternas': 60,
      'materias': [
        {'codigo': 'FGA0313', 'nome': 'Requisitos', 'creditos': 4},
        {'lixo': true},
      ],
    },
  ],
  'materiasNaoAlocadas': ['FGA0288'],
  'chObrigatoriaFaltante': 100,
  'chOptativaFaltante': 90,
  'chComplementarFaltante': 0,
  'integralizacao': {
    'horasIntegralizadas': 1000,
    'horasEmCurso': 90,
    'horasExigidasTotal': 1300,
  },
};

void main() {
  group('PlanoFormatura.fromJson', () {
    test('lê semestres, matérias, slots e integralização', () {
      final plano = PlanoFormatura.fromJson(_respostaMotor2);

      expect(plano.emCurso.single.codigo, 'MAT0026');
      expect(plano.semestres, hasLength(2));
      expect(plano.semestres.first.tipo, TipoSemestrePlano.recomendado);

      final itens = plano.semestres.first.itens;
      final materia = itens.whereType<MateriaPlano>().single;
      expect(materia.critica, isTrue);
      expect(materia.desbloqueiaDireto, 1);
      final slot = itens.whereType<SlotPlano>().single;
      expect(slot.horas, 90);
      expect(slot.complementar, isFalse);

      // Item sem código é descartado sem quebrar a leitura.
      expect(plano.semestres[1].itens, hasLength(1));
      expect(plano.naoAlocadas, ['FGA0288']);
      expect(plano.criticas, 1);
    });

    test('% integralizado acumula em curso e cada semestre', () {
      final plano = PlanoFormatura.fromJson(_respostaMotor2);
      // (1000+90)/1300 = 84%; +8cr*15=120 → 93%; +60h (internas) → 98%.
      expect(plano.percentuaisAcumulados(), [84, 93, 98]);
    });

    test('sem formaturaEstimada, avança a partir do período atual', () {
      final plano = PlanoFormatura.fromJson({
        ..._respostaMotor2,
        'formaturaEstimada': null,
        'semestresRestantes': 3,
      });
      expect(plano.formatura('2026.2'), '2028.1');
    });
  });

  test('avancarPeriodo cruza o ano corretamente', () {
    expect(avancarPeriodo('2026.1', 1), '2026.2');
    expect(avancarPeriodo('2026.2', 1), '2027.1');
    expect(avancarPeriodo('2026.2', 4), '2028.2');
    expect(avancarPeriodo('inválido', 2), 'inválido');
  });

  group('PreferenciasPlano', () {
    test('lê o formato salvo pelo site', () {
      final prefs = PreferenciasPlano.fromJson({
        'limiteCreditos': 40,
        'objetivo': 'velocidade',
        'trabalha': true,
        'onboardingConcluido': true,
        'restricoes': {
          'adiar': ['fga0313'],
          'priorizar': [],
        },
      });
      expect(prefs.limiteCreditos, kLimiteCreditosMax);
      expect(prefs.objetivo, ObjetivoPlano.velocidade);
      expect(prefs.trabalha, isTrue);
      expect(prefs.adiar, ['FGA0313']);
    });

    test('mesclar não apaga o que só o site conhece', () {
      const prefs = PreferenciasPlano(
        limiteCreditos: 20,
        onboardingConcluido: true,
        adiar: ['FGA0313'],
      );
      final json = prefs.mesclarEm({
        'moduloLivre': {'quer': true, 'tema': 'IA'},
        'restricoes': {
          'adiar': [],
          'priorizar': ['CIC0004'],
        },
      });
      expect(json['moduloLivre'], {'quer': true, 'tema': 'IA'});
      expect(json['limiteCreditos'], 20);
      expect(json['objetivo'], 'equilibrio');
      final restricoes = json['restricoes'] as Map;
      expect(restricoes['adiar'], ['FGA0313']);
      expect(restricoes['priorizar'], ['CIC0004']);
    });
  });
}
