import { describe, expect, it } from 'vitest';
import type { CursoModel } from '$lib/types/curso';
import { alternativasVisiveis, arestasDiretas, gruposAlternativos, textoDeAlternativas } from './export-arestas';

const cod = (c: string, id: number) => ({ codigoMateria: c, idMateria: id });

/** Curso mínimo: só os campos que export-arestas lê. */
function curso(opts: {
	materias: [string, number][];
	pre?: Record<string, unknown>[];
	co?: Record<string, unknown>[];
}): CursoModel {
	return {
		materias: opts.materias.map(([c, id]) => cod(c, id)),
		preRequisitos: opts.pre ?? [],
		coRequisitos: opts.co ?? []
	} as unknown as CursoModel;
}

describe('arestasDiretas', () => {
	it('expressão vazia usa o código simples da linha', () => {
		const c = curso({
			materias: [['MAT01', 1], ['MAT02', 2]],
			pre: [{ idMateria: 2, codigoMateriaRequisito: 'mat01 ', expressaoLogica: null }]
		});
		expect(arestasDiretas(c, ['MAT01', 'MAT02'])).toEqual([
			{ de: 'MAT01', para: 'MAT02', tipo: 'pre' }
		]);
	});

	it('expressão com OU/E gera uma aresta por código presente', () => {
		const c = curso({
			materias: [['A', 1], ['B', 2], ['C', 3], ['D', 4]],
			pre: [
				{
					idMateria: 4,
					codigoMateriaRequisito: 'A',
					expressaoLogica: {
						operador: 'OU',
						condicoes: [{ operador: 'E', condicoes: ['A', 'B'] }, 'C']
					}
				}
			]
		});
		expect(arestasDiretas(c, ['A', 'B', 'C', 'D'])).toEqual([
			{ de: 'A', para: 'D', tipo: 'pre' },
			{ de: 'B', para: 'D', tipo: 'pre' },
			{ de: 'C', para: 'D', tipo: 'pre' }
		]);
		// C fora dos presentes: só A e B
		expect(arestasDiretas(c, ['A', 'B', 'D']).map((a) => a.de)).toEqual(['A', 'B']);
	});

	it('cadeia A→B→C não gera A→C', () => {
		const c = curso({
			materias: [['A', 1], ['B', 2], ['C', 3]],
			pre: [
				{ idMateria: 2, codigoMateriaRequisito: 'A' },
				{ idMateria: 3, codigoMateriaRequisito: 'B' }
			]
		});
		expect(arestasDiretas(c, ['A', 'B', 'C'])).toEqual([
			{ de: 'A', para: 'B', tipo: 'pre' },
			{ de: 'B', para: 'C', tipo: 'pre' }
		]);
	});

	it('co-requisito sai com tipo co; mesmo par em tipos diferentes convive', () => {
		const c = curso({
			materias: [['A', 1], ['B', 2]],
			pre: [{ idMateria: 2, codigoMateriaRequisito: 'A' }],
			co: [{ idMateria: 2, codigoMateriaCoRequisito: 'A' }]
		});
		expect(arestasDiretas(c, ['A', 'B'])).toEqual([
			{ de: 'A', para: 'B', tipo: 'pre' },
			{ de: 'A', para: 'B', tipo: 'co' }
		]);
	});

	it('código fora dos presentes é ignorado; duplicata e laço também', () => {
		const c = curso({
			materias: [['A', 1], ['B', 2]],
			pre: [
				{ idMateria: 2, codigoMateriaRequisito: 'A' },
				{ idMateria: 2, codigoMateriaRequisito: 'A' },
				{ idMateria: 2, codigoMateriaRequisito: 'B' },
				{ idMateria: 2, codigoMateriaRequisito: 'ZZZ' }
			]
		});
		expect(arestasDiretas(c, ['a', 'b'])).toEqual([{ de: 'A', para: 'B', tipo: 'pre' }]);
		expect(arestasDiretas(c, ['B'])).toEqual([]);
	});
});

describe('gruposAlternativos', () => {
	it('só lista linhas com mais de um bloco OU', () => {
		const c = curso({
			materias: [['A', 1], ['B', 2], ['C', 3], ['D', 4]],
			pre: [
				{
					idMateria: 4,
					codigoMateriaRequisito: 'A',
					expressaoLogica: {
						operador: 'OU',
						condicoes: [{ operador: 'E', condicoes: ['A', 'B'] }, 'C']
					}
				},
				{ idMateria: 3, codigoMateriaRequisito: 'A' }
			]
		});
		expect(gruposAlternativos(c, ['A', 'B', 'C', 'D'])).toEqual([
			{ para: 'D', tipo: 'pre', grupos: [['A', 'B'], ['C']] }
		]);
	});
});

describe('alternativasVisiveis (D8b/D12)', () => {
	const expr = {
		operador: 'OU',
		condicoes: [{ operador: 'E', condicoes: ['A', 'B'] }, 'C']
	};
	const c = curso({
		materias: [['A', 1], ['B', 2], ['C', 3], ['D', 4], ['E', 5], ['F', 6]],
		pre: [
			{ idMateria: 4, codigoMateriaRequisito: 'A', expressaoLogica: expr },
			{ idMateria: 5, codigoMateriaRequisito: 'A', expressaoLogica: { operador: 'OU', condicoes: ['A', 'ZZZ'] } },
			{ idMateria: 6, codigoMateriaRequisito: 'A' }
		],
		co: [{ idMateria: 4, codigoMateriaCoRequisito: 'A', expressaoLogica: expr }]
	});

	it('só entra OU com pelo menos duas alternativas presentes; co-requisito não entra', () => {
		const r = alternativasVisiveis(c, ['A', 'B', 'C', 'D', 'E', 'F']);
		expect(r).toEqual([{ para: 'D', tipo: 'pre', grupos: [['A', 'B'], ['C']] }]);
	});

	it('com uma só alternativa presente (E: ZZZ não está na imagem) a seta única não engana: fora', () => {
		expect(alternativasVisiveis(c, ['A', 'E']).map((a) => a.para)).toEqual([]);
		expect(alternativasVisiveis(c, ['A', 'C', 'D']).map((a) => a.para)).toEqual(['D']);
	});

	it('texto: "A e B, ou C"', () => {
		expect(textoDeAlternativas([['A', 'B'], ['C']])).toBe('A e B, ou C');
		expect(textoDeAlternativas([['A'], ['B'], ['C']])).toBe('A, ou B, ou C');
	});
});
