import { describe, expect, it } from 'vitest';
import {
	chaveDeMapa,
	margensDasColunas,
	ordenarPelaPosicao,
	planejarModoTodas
} from './conexoes-modo-todas';
import { larguraDoVao, larguraDoVaoFinal } from './export-conexoes';

const colunas = [
	{ semestre: 1, codigos: ['A1', 'A2', 'A3'] },
	{ semestre: 2, codigos: ['B1', 'B2'] },
	{ semestre: 3, codigos: ['C1', 'C2'] }
];

describe('planejarModoTodas', () => {
	it('seta só entre vizinhos; pulo de semestre vira rodapé com o número do semestre', () => {
		const plano = planejarModoTodas(colunas, [
			{ de: 'A1', para: 'B2' },
			{ de: 'A2', para: 'C1' }
		]);
		expect(plano.comSeta).toEqual([{ de: 'A1', para: 'B2' }]);
		const rod = plano.rodapes.get('C1');
		expect(rod?.[0].rotulo).toBe('Também requer:');
		expect(rod?.[0].itens).toEqual([expect.objectContaining({ codigo: 'A2', semestre: 1, tipo: 'pre' })]);
		expect(plano.temConteudo).toBe(true);
	});

	it('reordena a coluna para cruzar menos e expõe a posição de cada card', () => {
		// A3 → B1 e A1 → B2: com B1 em cima as setas se cruzam; o plano põe B2 em cima ou move A3
		const plano = planejarModoTodas(colunas, [
			{ de: 'A3', para: 'B1' },
			{ de: 'A1', para: 'B2' }
		]);
		const pos = (c: string) => plano.posicao.get(c)!;
		const ordemA = (c: string) => pos(c);
		// sem cruzamento: a ordem relativa das origens acompanha a dos destinos
		expect(Math.sign(ordemA('A3') - ordemA('A1'))).toBe(Math.sign(pos('B1') - pos('B2')));
	});

	it('co-requisito do mesmo semestre vira colchete e conta portas', () => {
		const plano = planejarModoTodas(colunas, [{ de: 'B1', para: 'B2', tipo: 'co' }]);
		expect(plano.colchetes).toHaveLength(1);
		expect(plano.alturaPortas.get('B1')).toBeGreaterThan(0);
		expect(plano.alturaPortas.get('B2')).toBeGreaterThan(0);
	});

	it('mesma matéria em duas colunas vale a primeira ocorrência', () => {
		const plano = planejarModoTodas(
			[
				{ semestre: 1, codigos: ['x1', 'DUP'] },
				{ semestre: 2, codigos: ['DUP', 'Y'] }
			],
			[]
		);
		expect(plano.colunaDe.get('DUP')).toBe(0);
		expect(plano.colunaDe.get('X1')).toBe(0);
		expect(plano.temConteudo).toBe(false);
	});
});

describe('margensDasColunas', () => {
	it('só o que passa do vão base vira margem; a última coluna reserva o colchete', () => {
		const faixas = new Map([
			[0, { pre: 6, colchete: 0 }],
			[1, { pre: 0, colchete: 0 }],
			[2, { pre: 0, colchete: 2 }]
		]);
		const m = margensDasColunas(faixas, 3, 96);
		expect(m[0]).toBe(Math.round(Math.max(0, larguraDoVao(6, 0) - 96)));
		expect(m[1]).toBe(Math.round(Math.max(0, larguraDoVao(0, 0) - 96)));
		expect(m[2]).toBe(Math.round(larguraDoVaoFinal(2)));
	});

	it('coluna sem faixa não ganha margem', () => {
		expect(margensDasColunas(new Map(), 2, 96)).toEqual([0, 0]);
	});
});

describe('ordenarPelaPosicao', () => {
	const itens = [{ c: 'a' }, { c: 'b' }, { c: 'c' }];
	it('segue a posição do plano e mantém o resto na ordem natural, no fim', () => {
		const pos = new Map([
			['C', 0],
			['A', 1]
		]);
		expect(ordenarPelaPosicao(itens, (i) => i.c, pos).map((i) => i.c)).toEqual(['c', 'a', 'b']);
	});
	it('sem plano devolve a ordem de sempre', () => {
		expect(ordenarPelaPosicao(itens, (i) => i.c, null)).toBe(itens);
	});
});

describe('chaveDeMapa', () => {
	it('não depende da ordem de inserção', () => {
		expect(chaveDeMapa(new Map([['a', 1], ['b', 2]]))).toBe(chaveDeMapa(new Map([['b', 2], ['a', 1]])));
	});
});
