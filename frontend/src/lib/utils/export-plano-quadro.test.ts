import { describe, expect, it } from 'vitest';
import type { PlanoFormatura } from '$lib/types/plano-formatura';
import {
	colunasDoQuadro,
	rotulosDoPlano,
	textoDeCarga,
	textoDeCargaSlot
} from './export-plano-quadro';

const mat = (codigo: string, extra: Record<string, unknown> = {}) => ({
	codigo,
	nome: `Nome ${codigo}`,
	creditos: 4,
	critica: false,
	desbloqueia_direto: 0,
	desbloqueia_indireto: 0,
	motivo: '',
	...extra
});

function plano(semestres: Record<string, unknown>[], integ?: Record<string, number>): PlanoFormatura {
	return {
		semestresRestantes: semestres.length,
		plano: semestres.map((s, i) => ({ indice: i, tipo: 'estimado', creditos: 0, materias: [], ...s })),
		materiasNaoAlocadas: [],
		chObrigatoriaFaltante: 0,
		chOptativaFaltante: 0,
		chComplementarFaltante: 0,
		...(integ ? { integralizacao: integ } : {})
	} as unknown as PlanoFormatura;
}

describe('rotulosDoPlano', () => {
	it('sem MATR a primeira coluna é "Semestre atual" e a numeração não pula', () => {
		const p = plano([
			{ semestre: '2026.2', tipo: 'recomendado', materias: [mat('A')] },
			{ tipo: 'estimado', materias: [mat('B')] }
		]);
		expect(rotulosDoPlano(p, [], 4).map((r) => r.rotulo)).toEqual([
			'Semestre 4 (2026.2) — Semestre atual',
			'Semestre 5 — Estimado'
		]);
	});

	it('usa o numeroSemestre do backend: em férias depois do 8º, 2027.1 é o 9º (não "Semestre atual")', () => {
		const p = plano([
			{ semestre: '2027.1', tipo: 'recomendado', numeroSemestre: 9, materias: [mat('A')] },
			{ semestre: '2027.2', tipo: 'estimado', numeroSemestre: 10, materias: [mat('B')] }
		]);
		expect(rotulosDoPlano(p, [], 8).map((r) => r.rotulo)).toEqual([
			'Semestre 9 (2027.1) — Recomendado',
			'Semestre 10 (2027.2) — Estimado'
		]);
	});

	it('com MATR: coluna "Em Curso" e os semestres do plano começam em atual+1', () => {
		const p = plano([
			{ tipo: 'recomendado', materias: [mat('A')] },
			{ tipo: 'estimado', materias: [mat('B')] }
		]);
		expect(rotulosDoPlano(p, [mat('M')], 4).map((r) => r.rotulo)).toEqual([
			'Semestre 4 (Em Curso)',
			'Semestre 5 — Recomendado',
			'Semestre 6 — Estimado'
		]);
	});

	it('% integralizado acumula horas (em curso, _horasInternas e créditos×15) e limita a 100', () => {
		const p = plano(
			[
				{ materias: [mat('A', { creditos: 4 })], _horasInternas: 120 },
				{ materias: [mat('B', { creditos: 4 }), { tipo: 'optativa_slot', ch: 60, descricao: 'x' }] },
				{ materias: [mat('C', { creditos: 40 })] }
			],
			{ horasIntegralizadas: 600, horasEmCurso: 60, horasExigidasTotal: 1200 }
		);
		expect(rotulosDoPlano(p, [mat('M')], 1).map((r) => r.sublabel)).toEqual([
			'~55% integralizado', // (600+60)/1200
			'~65% integralizado', // +120
			'~75% integralizado', // +60+60
			'~100% integralizado' // +600 -> limitado
		]);
	});

	it('sem integralização não há sublabel', () => {
		expect(rotulosDoPlano(plano([{ materias: [mat('A')] }]), [], 1)[0].sublabel).toBeUndefined();
	});
});

describe('colunasDoQuadro', () => {
	it('numera as colunas de 1..N e usa a coluna Em curso só quando há MATR', () => {
		const p = plano([{ materias: [mat('A')] }, { materias: [mat('B')] }]);
		expect(colunasDoQuadro(p, [], 1).map((c) => c.numero)).toEqual([1, 2]);
		const com = colunasDoQuadro(p, [mat('M')], 1);
		expect(com.map((c) => c.numero)).toEqual([1, 2, 3]);
		expect(com[0].itens).toMatchObject([{ tipo: 'materia', codigo: 'M' }]);
	});

	it('código repetido vale a primeira ocorrência, MATR antes do plano (sem diferenciar caixa)', () => {
		const p = plano([
			{ materias: [mat('M'), mat('A')] },
			{ materias: [mat('a'), mat('B')] }
		]);
		const cols = colunasDoQuadro(p, [mat('m')], 1);
		const codigos = cols.map((c) => c.itens.map((i) => (i.tipo === 'materia' ? i.codigo : '-')));
		expect(codigos).toEqual([['m'], ['A'], ['B']]);
	});

	it('slots viram itens sem código; selos opt./crítica passam', () => {
		const p = plano([
			{
				materias: [
					mat('A', { critica: true, optativa: true }),
					{ tipo: 'optativa_slot', ch: 60, descricao: 'Optativa livre' },
					{ tipo: 'complementar_slot', ch: 30, descricao: 'Complementar' }
				]
			}
		]);
		expect(colunasDoQuadro(p, [], 1)[0].itens).toEqual([
			{ tipo: 'materia', codigo: 'A', nome: 'Nome A', creditos: 4, critica: true, optativa: true },
			{ tipo: 'slot', slot: 'optativa', descricao: 'Optativa livre', ch: 60 },
			{ tipo: 'slot', slot: 'complementar', descricao: 'Complementar', ch: 30 }
		]);
	});

	it('plano vazio sem MATR não gera colunas', () => {
		expect(colunasDoQuadro(plano([]), [], 1)).toEqual([]);
	});
});

describe('texto de carga', () => {
	it('créditos ou horas conforme a unidade', () => {
		expect(textoDeCarga(4, 'creditos')).toBe('4 cr');
		expect(textoDeCarga(4, 'horas')).toBe('60h');
		expect(textoDeCargaSlot(60, 'creditos')).toBe('4 cr');
		expect(textoDeCargaSlot(60, 'horas')).toBe('60h');
	});
});

describe('número de semestre do cabeçalho (rodapé "sem. N")', () => {
	it('com MATR e semestre atual 4: colunas 1..N, mas o semestre mostrado começa em 4', () => {
		const p = plano([{ tipo: 'recomendado', materias: [mat('A')] }, { tipo: 'estimado', materias: [mat('B')] }]);
		const cols = colunasDoQuadro(p, [mat('M')], 4);
		expect(cols.map((c) => c.numero)).toEqual([1, 2, 3]); // posição (data-semester)
		expect(cols.map((c) => c.semestre)).toEqual([4, 5, 6]); // o que o cabeçalho mostra
		expect(cols.map((c) => Number(/Semestre (\d+)/.exec(c.rotulo)![1]))).toEqual([4, 5, 6]);
	});
	it('sem MATR e semestre atual 3: posição 1..N, semestre 3,4', () => {
		const p = plano([{ materias: [mat('A')] }, { materias: [mat('B')] }]);
		const cols = colunasDoQuadro(p, [], 3);
		expect(cols.map((c) => [c.numero, c.semestre])).toEqual([[1, 3], [2, 4]]);
	});
});
