import { describe, expect, it } from 'vitest';
import { formatLocalCompacto, horarioLegivel, formatVagas} from './sigaa';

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

	it('CP-04: calcula a diferenca positiva quando vagas restantes nao sao informadas', () => {
		expect(formatVagas(null, 9, 8)).toBe('1');
	});

	it('CP-05: retorna zero quando vagas ofertadas e ocupadas sao iguais', () => {
		expect(formatVagas(null, 8, 8)).toBe('0');
	});

	it('CP-06: limita a zero a diferenca negativa entre vagas', () => {
		expect(formatVagas(null, 7, 8)).toBe('0');
	});

	it('CP-07: retorna hifen quando vagas ofertadas nao sao informadas', () => {
		expect(formatVagas(null, null, 8)).toBe('-');
	});

	it('CP-08: retorna hifen quando vagas ocupadas nao sao informadas', () => {
		expect(formatVagas(null, 8, null)).toBe('-');
	});

	it('CP-09: retorna hifen quando todas as informacoes estao ausentes', () => {
		expect(formatVagas(null, null, null)).toBe('-');
	});

	it('CP-10: trata vagas ofertadas negativas conforme comportamento atual', () => {
		expect(formatVagas(null, -1, 1)).toBe('0');
	});

	it('CP-11: trata vagas ocupadas negativas conforme comportamento atual', () => {
		expect(formatVagas(null, 1, -1)).toBe('2');
	});
});

describe('formatVagas - caixa-branca complementar', () => {
	it('CB-01: retorna antecipadamente com vagas restantes e dados auxiliares nulos', () => {
		expect(formatVagas(2, null, null)).toBe('2');
	});
});

