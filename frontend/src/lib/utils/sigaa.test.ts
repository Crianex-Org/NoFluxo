import { describe, expect, it } from 'vitest';
import { formatLocalCompacto, horarioLegivel, formatVagas } from './sigaa';

/**
 * O campo `local` do SIGAA às vezes vem com o horário embutido, colado no nome da
 * sala: "2M34(BSA N AT 09/41) 35M34(ICC ANF. 2)" (caso real: MAT0026 turma 03).
 * Jogado cru na tela, vira um bolo ilegível — e o horário já aparece na linha de cima
 * do card, então aqui só interessam as salas.
 */
describe('formatLocalCompacto', () => {
	it('extrai só as salas quando o local traz o horário embutido', () => {
		expect(formatLocalCompacto('2M34(BSA N AT 09/41) 35M34(ICC ANF. 2)')).toBe(
			'BSA N AT 09/41 · ICC ANF. 2'
		);
	});

	it('deduplica sala repetida em blocos diferentes', () => {
		expect(formatLocalCompacto('2M34(ICC ANF. 2) 35M34(ICC ANF. 2)')).toBe('ICC ANF. 2');
	});

	it('devolve o texto como está quando já é um nome de sala simples', () => {
		expect(formatLocalCompacto('FCTE - I10')).toBe('FCTE - I10');
		expect(formatLocalCompacto('PAT AT 076')).toBe('PAT AT 076');
	});

	it('normaliza espaços sobrando sem grudar palavras', () => {
		expect(formatLocalCompacto('  BSA  N   AT 09/41  ')).toBe('BSA N AT 09/41');
	});

	it('devolve string vazia para entrada vazia ou nula', () => {
		expect(formatLocalCompacto('')).toBe('');
		expect(formatLocalCompacto(null)).toBe('');
		expect(formatLocalCompacto(undefined)).toBe('');
	});
});

describe('horarioLegivel', () => {
	it('junta os dias numa linha só', () => {
		expect(horarioLegivel('24M12')).toBe('Seg 8h - 9h50 · Qua 8h - 9h50');
	});

	it('sem horário reconhecível, avisa que está a definir', () => {
		expect(horarioLegivel('A DEFINIR')).toBe('Horário a definir');
		expect(horarioLegivel('')).toBe('Horário a definir');
		expect(horarioLegivel(null)).toBe('Horário a definir');
		expect(horarioLegivel(undefined)).toBe('Horário a definir');
	});
});

describe('formatVagas - caixa-preta', () => {
	it('CP-01: prioriza vagas restantes positivas', () => {
		expect(formatVagas(1, 9, 7)).toBe('1');
	});

	it('CP-02: aceita zero como quantidade de vagas restantes', () => {
		expect(formatVagas(0, 9, 7)).toBe('0');
	});

	it('CP-03: limita vagas restantes negativas a zero', () => {
		expect(formatVagas(-1, 9, 7)).toBe('0');
	});

	it('CP-04: calcula a diferença positiva quando vagas restantes não são informadas', () => {
		expect(formatVagas(null, 9, 8)).toBe('1'); // D2 caso 1: C2 V, C3 V
	});

	it('CP-05: retorna zero quando vagas ofertadas e ocupadas são iguais', () => {
		expect(formatVagas(null, 8, 8)).toBe('0');
	});

	it('CP-06: limita a zero a diferença negativa entre vagas', () => {
		expect(formatVagas(null, 7, 8)).toBe('0');
	});

	it('CP-07: retorna hífen quando vagas ofertadas não são informadas', () => {
		expect(formatVagas(null, null, 8)).toBe('-'); // D2 caso 3: C2 F, C3 V
	});

	it('CP-08: retorna hífen quando vagas ocupadas não são informadas', () => {
		expect(formatVagas(null, 8, null)).toBe('-'); // D2 caso 2: C2 V, C3 F
	});

	it('CP-09: retorna hífen quando todas as informações estão ausentes', () => {
		expect(formatVagas(null, null, null)).toBe('-'); // D2 caso 4: C2 F, C3 F
	});

	it('CP-10: trata vagas ofertadas negativas conforme comportamento atual', () => {
		expect(formatVagas(null, -1, 1)).toBe('0');
	});

	it('CP-11: trata vagas ocupadas negativas conforme comportamento atual', () => {
		expect(formatVagas(null, 1, -1)).toBe('2');
	});
});

// ---------------------------------------------------------------------------
// Caixa-branca: decisões de formatVagas (L = linha de sigaa.ts)
//
// D1 (L157): vagasSobrando != null
//   C1: vagas restantes informadas. Verdadeira em CP-01 a CP-03 e CB-01;
//   falsa em CP-04 a CP-11.
//
// D2 (L158): vagasOfertadas != null && vagasOcupadas != null
//   C2: vagas ofertadas informadas; C3: vagas ocupadas informadas.
//
//   Caso | C2 | C3 | D2 | Teste
//     1  | V  | V  | V  | CP-04
//     2  | V  | F  | F  | CP-08
//     3  | F  | V  | F  | CP-07
//     4  | F  | F  | F  | CP-09
//
//   MC/DC: o par 1 e 3 mostra a independência de C2 e o par 1 e 2 mostra a
//   de C3. O caso 4 não faz parte do conjunto mínimo.
//
// Esses casos já estão na caixa-preta acima. O único cenário estrutural que
// faltava é o retorno antecipado de D1 com os dois valores auxiliares nulos.
// ---------------------------------------------------------------------------
describe('formatVagas - caixa-branca complementar', () => {
	it('CB-01: retorna antecipadamente com vagas restantes e dados auxiliares nulos', () => {
		expect(formatVagas(2, null, null)).toBe('2'); // D1 verdadeira, D2 não é avaliada
	});
});
