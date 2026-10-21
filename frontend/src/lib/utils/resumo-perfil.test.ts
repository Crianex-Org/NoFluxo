import { describe, expect, it } from 'vitest';
import { iniciais, resumirDisciplinas } from './resumo-perfil';
import type { DadosFluxogramaUser, DadosMateria } from '$lib/types/user';

const m = (codigoMateria: string, status: string): DadosMateria => ({
	codigoMateria,
	status,
	mencao: '-',
	professor: ''
});

const dados = (niveis: DadosMateria[][]): DadosFluxogramaUser => ({
	nomeCurso: 'ENGENHARIA DE SOFTWARE',
	ira: 4,
	matricula: '200000000',
	horasIntegralizadas: 0,
	suspensoes: [],
	anoAtual: '2026.2',
	matrizCurricular: '6360/2 - 2017.1',
	semestreAtual: 5,
	dadosFluxograma: niveis
});

describe('resumirDisciplinas', () => {
	it('sem histórico, tudo zero', () => {
		expect(resumirDisciplinas(null)).toEqual({ concluidas: 0, cursando: 0, reprovacoes: 0 });
	});

	it('conta concluídas por código e reprovações por tentativa', () => {
		const r = resumirDisciplinas(
			dados([
				[m('FGA0001', 'REP'), m('FGA0002', 'APR'), m('FGA0003', 'CUMP')],
				[m('FGA0001', 'REPF'), m('FGA0004', 'DISP')],
				[m('FGA0001', 'APR'), m('FGA0005', 'MATR'), m('FGA0006', 'PLANEJADO')]
			])
		);
		expect(r).toEqual({ concluidas: 4, cursando: 1, reprovacoes: 2 });
	});

	it('normaliza código e status, e quem concluiu não conta como cursando', () => {
		const r = resumirDisciplinas(dados([[m(' fga0002 ', 'apr'), m('FGA0002', 'MATR'), m('', 'APR')]]));
		expect(r).toEqual({ concluidas: 1, cursando: 0, reprovacoes: 0 });
	});
});

describe('iniciais', () => {
	it.each([
		['Ana Maria Souza', 'AS'],
		['joão', 'J'],
		['  ', 'U'],
		[null, 'U']
	])('%s → %s', (nome, esperado) => {
		expect(iniciais(nome)).toBe(esperado);
	});
});
