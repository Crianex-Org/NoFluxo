import { describe, expect, it } from 'vitest';
import { iniciais, reprovacoesPendentes, resumirDisciplinas } from './resumo-perfil';
import type { DadosFluxogramaUser, DadosMateria } from '$lib/types/user';

const m = (
	codigoMateria: string,
	status: string,
	extra: Partial<DadosMateria> = {}
): DadosMateria => ({
	codigoMateria,
	status,
	mencao: '-',
	professor: '',
	...extra
});

/** MATR do histórico: sempre vem com período (e turma) do SIGAA. */
const matr = (codigo: string, anoPeriodo = '2026.2', extra: Partial<DadosMateria> = {}) =>
	m(codigo, 'MATR', { anoPeriodo, turma: '01', tipoDado: 'Disciplina Regular', ...extra });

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
		expect(resumirDisciplinas(null)).toEqual({
			concluidas: 0,
			cursando: 0,
			reprovacoes: 0,
			periodoEmCurso: null
		});
		expect(resumirDisciplinas(undefined).cursando).toBe(0);
	});

	it('conta concluídas por código e reprovações por tentativa', () => {
		const r = resumirDisciplinas(
			dados([
				[m('FGA0001', 'REP'), m('FGA0002', 'APR'), m('FGA0003', 'CUMP')],
				[m('FGA0001', 'REPF'), m('FGA0004', 'DISP')],
				[m('FGA0001', 'APR'), matr('FGA0005'), m('FGA0006', 'PLANEJADO')]
			])
		);
		expect(r).toEqual({ concluidas: 4, cursando: 1, reprovacoes: 2, periodoEmCurso: '2026.2' });
	});

	it('normaliza código e status, e quem concluiu não conta como cursando', () => {
		const r = resumirDisciplinas(
			dados([[m(' fga0002 ', 'apr'), matr('FGA0002'), m('', 'APR'), matr(' fga0010 ', '2026.2', { status: 'matr' })]])
		);
		expect(r).toMatchObject({ concluidas: 1, cursando: 1, periodoEmCurso: '2026.2' });
	});

	describe('cursando = só as matrículas do período em curso', () => {
		it('MATR de período anterior (sem consolidação) não conta', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0001', '2025.2'), matr('FGA0002', '2026.2'), matr('FGA0003', '2026.2')]])
			);
			expect(r.cursando).toBe(2);
			expect(r.periodoEmCurso).toBe('2026.2');
		});

		it('periodoEmCurso é o MAIS recente, não o primeiro que aparece', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0001', '2026.1')], [matr('FGA0002', '2027.1')], [matr('FGA0003', '2026.2')]])
			);
			expect(r).toMatchObject({ cursando: 1, periodoEmCurso: '2027.1' });
		});

		it('MATR sem período válido (manual, legado) não conta e não define o período', () => {
			const r = resumirDisciplinas(
				dados([
					[
						matr('FGA0001'),
						m('FGA0002', 'MATR', { anoPeriodo: null, isManual: true, tipoDado: 'inclusao_manual_optativa' }),
						m('FGA0003', 'MATR', { anoPeriodo: '' }),
						m('FGA0004', 'MATR', { anoPeriodo: '2026' }),
						m('FGA0005', 'MATR')
					]
				])
			);
			expect(r).toMatchObject({ cursando: 1, periodoEmCurso: '2026.2' });
		});

		it('só MATR sem período (dado legado): elas são as em curso, sem período definido', () => {
			const r = resumirDisciplinas(dados([[m('FGA0001', 'MATR'), m('FGA0002', 'MATR', { anoPeriodo: '--' })]]));
			expect(r).toMatchObject({ cursando: 2, periodoEmCurso: null });
		});

		it('MATR mais recente é sobra se um semestre regular posterior já tem menção', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0001', '2024.1'), m('FGA0002', 'APR', { anoPeriodo: '2025.2' }), m('FGA0003', 'REP', { anoPeriodo: '2026.1' })]])
			);
			expect(r).toMatchObject({ cursando: 0, periodoEmCurso: null, concluidas: 1, reprovacoes: 1 });
		});

		it('inverno (.3) com menção não derruba a MATR do .2 do mesmo ano', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0001', '2026.2'), m('FGA0002', 'APR', { anoPeriodo: '2026.3' })]])
			);
			expect(r).toMatchObject({ cursando: 1, periodoEmCurso: '2026.2' });
		});

		it('menção já lançada no próprio período em curso não derruba as outras MATR', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0001'), m('FGA0002', 'APR', { anoPeriodo: '2026.2' })]])
			);
			expect(r).toMatchObject({ cursando: 1, periodoEmCurso: '2026.2' });
		});
	});

	describe('a mesma matrícula conta uma vez', () => {
		it('mesma matéria em duas linhas (mesmo período) conta uma vez', () => {
			const r = resumirDisciplinas(dados([[matr('FGA0001')], [matr('fga0001 ', '2026.2', { turma: '02' })]]));
			expect(r.cursando).toBe(1);
		});

		it('equivalência: X (matriz, com codigoEquivalente Y) e Y solta são uma matrícula', () => {
			const r = resumirDisciplinas(
				dados([
					[
						matr('FGA0138', '2026.2', { codigoEquivalente: 'FGA0146', tipoDado: 'equivalencia' }),
						matr('FGA0146'),
						matr('FGA0200')
					]
				])
			);
			expect(r.cursando).toBe(2);
		});

		it('equivalência: X solta e X/Y também se unem (componente conexo)', () => {
			const r = resumirDisciplinas(
				dados([[matr('FGA0138'), matr('FGA0138', '2026.2', { codigoEquivalente: 'fga0146' }), matr('FGA0146')]])
			);
			expect(r.cursando).toBe(1);
		});

		it('turma + professor iguais NÃO bastam para deduplicar componentes distintos', () => {
			const r = resumirDisciplinas(
				dados([
					[
						matr('FGA0301', '2026.2', { turma: '01', professor: 'FULANO', nomeMateria: 'TÓPICOS ESPECIAIS 1' }),
						matr('FGA0302', '2026.2', { turma: '01', professor: 'FULANO', nomeMateria: 'TÓPICOS ESPECIAIS 2' })
					]
				])
			);
			expect(r.cursando).toBe(2);
		});

		it('"Disciplina Pendente" (Matriculado / Matriculado em Equivalente) não conta', () => {
			// Forma real do parser (pdfDataExtractor: tipo_dado 'Disciplina Pendente',
			// status MATR, ano_periodo ''): repete a matrícula sob o código da matriz.
			const pend = (codigo: string) =>
				m(codigo, 'MATR', { anoPeriodo: '', tipoDado: 'Disciplina Pendente', turma: '' });
			const r = resumirDisciplinas(
				dados([[matr('FGA0146'), matr('FGA0157'), pend('FGA0138'), pend('FGA0157'), pend('FGA0999')]])
			);
			expect(r.cursando).toBe(2);
			// ainda que viesse datada, segue fora
			const r2 = resumirDisciplinas(
				dados([[matr('FGA0146'), m('FGA0138', 'MATR', { anoPeriodo: '2026.2', tipoDado: 'disciplina pendente' })]])
			);
			expect(r2.cursando).toBe(1);
		});
	});

	describe('concluída não está cursando', () => {
		it('concluída por equivalência (codigoEquivalente) tira a MATR do código cursado', () => {
			const r = resumirDisciplinas(
				dados([[m('FGA0138', 'CUMP', { codigoEquivalente: 'FGA0146', tipoDado: 'equivalencia' }), matr('FGA0146'), matr('FGA0200')]])
			);
			expect(r).toMatchObject({ concluidas: 1, cursando: 1 });
		});

		it('aprovação sem período (CUMP) ou no mesmo período tira da contagem', () => {
			const r = resumirDisciplinas(
				dados([[m('FGA0001', 'CUMP'), matr('FGA0001'), m('FGA0002', 'APR', { anoPeriodo: '2026.2' }), matr('FGA0002')]])
			);
			expect(r.cursando).toBe(0);
		});

		it('repetível aprovada em período anterior e matriculada de novo agora conta', () => {
			const r = resumirDisciplinas(
				dados([[m('DSC0172', 'APR', { anoPeriodo: '2025.2' }), matr('DSC0172')]])
			);
			expect(r).toMatchObject({ concluidas: 1, cursando: 1 });
		});
	});
});

describe('reprovacoesPendentes', () => {
	it('vazio sem dados', () => {
		expect(reprovacoesPendentes(null)).toEqual([]);
		expect(reprovacoesPendentes(dados([]))).toEqual([]);
	});

	it('códigos reprovados sem aprovação, únicos, maiúsculos e ordenados', () => {
		const r = reprovacoesPendentes(
			dados([
				[m('fga0003', 'REP'), m('FGA0001', 'REPF'), m('FGA0002', 'REP')],
				[m('FGA0001', 'REPMF'), m('FGA0002', 'APR'), m('FGA0004', 'MATR', { anoPeriodo: '2026.2' })],
				[m('FGA0005', 'REP'), m('FGA0005', 'DISP'), m('FGA0006', 'REP'), m('FGA0006', 'CUMP')]
			])
		);
		expect(r).toEqual(['FGA0001', 'FGA0003']);
	});

	it('aprovação por equivalência resolve: como código da matriz ou como codigoEquivalente', () => {
		const r = reprovacoesPendentes(
			dados([
				[
					m('FGA0138', 'REP'),
					m('FGA0138', 'CUMP', { codigoEquivalente: 'FGA0146' }),
					m('FGA0500', 'REP'),
					m('FGA0400', 'CUMP', { codigoEquivalente: 'fga0500' }),
					m('FGA0700', 'REP')
				]
			])
		);
		expect(r).toEqual(['FGA0700']);
	});

	it('ignora linhas "Disciplina Pendente"', () => {
		expect(
			reprovacoesPendentes(dados([[m('FGA0001', 'REP', { tipoDado: 'Disciplina Pendente' })]]))
		).toEqual([]);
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
