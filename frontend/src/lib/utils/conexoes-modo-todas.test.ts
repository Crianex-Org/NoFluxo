import { describe, expect, it } from 'vitest';
import {
	chaveDeMapa,
	margensDasColunas,
	materiasLiberadas,
	ordenarPelaPosicao,
	planejarModoTodas,
	sequenciasDeContinuacao
} from './conexoes-modo-todas';
import {
	atribuirCoresDeOrigem,
	corredoresDasLongas,
	FOLGA_CORREDOR,
	larguraDoVao,
	larguraDoVaoFinal,
	rotearConexoes
} from './export-conexoes';

const colunas = [
	{ semestre: 1, codigos: ['A1', 'A2', 'A3'] },
	{ semestre: 2, codigos: ['B1', 'B2'] },
	{ semestre: 3, codigos: ['C1', 'C2'] }
];

describe('planejarModoTodas', () => {
	it('pulo de semestre vira seta longa (não texto); vizinho segue no tronco', () => {
		const plano = planejarModoTodas(colunas, [
			{ de: 'A1', para: 'B2' },
			{ de: 'A2', para: 'C1' }
		]);
		expect(plano.comSeta).toEqual([{ de: 'A1', para: 'B2' }]);
		expect(plano.longas).toEqual([{ de: 'A2', para: 'C1' }]);
		expect(plano.rodapes.size).toBe(0);
		// a seta longa conta porta na origem e na chegada
		expect(plano.alturaPortas.get('A2')).toBeGreaterThan(0);
		expect(plano.alturaPortas.get('C1')).toBeGreaterThan(0);
		expect(plano.temConteudo).toBe(true);
	});

	it('co-requisito de semestre não vizinho continua como texto no card', () => {
		const plano = planejarModoTodas(colunas, [{ de: 'A1', para: 'C2', tipo: 'co' }]);
		expect(plano.rodapes.get('C2')?.[0].rotulo).toBe('Cursar junto com:');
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

describe('rotearConexoes com setas longas', () => {
	// 3 colunas de 200 px com vão de 100 px; coluna do meio com dois cards e um vão entre eles
	const cx = (left: number, top: number, h = 60) => ({ left, right: left + 200, top, bottom: top + h });
	const caixas = new Map([
		['A1', cx(0, 0)],
		['A2', cx(0, 100)],
		['B1', cx(300, 0)],
		['B2', cx(300, 120)],
		['C1', cx(600, 40)],
		['C2', cx(600, 160)]
	]);
	const colunaDe = new Map([
		['A1', 0],
		['A2', 0],
		['B1', 1],
		['B2', 1],
		['C1', 2],
		['C2', 2]
	]);
	const longas = [
		{ de: 'A1', para: 'C1' },
		{ de: 'A1', para: 'C2' }
	];
	const { rotas, ramificacoes } = rotearConexoes(
		caixas,
		{ vizinhas: [{ de: 'A1', para: 'B1' }], longas },
		colunaDe
	);
	const longa = (para: string) => rotas.find((r) => r.aresta.para === para)!;

	it('cada seta longa vira UMA rota da origem até a borda do destino, só ortogonal', () => {
		for (const para of ['C1', 'C2']) {
			const r = longa(para);
			expect(r.tipo).toBe('pre');
			expect(r.pontos[0][0]).toBe(200); // borda direita de A1
			const [xf] = r.pontos[r.pontos.length - 1];
			expect(xf).toBeCloseTo(600 - 3); // ponta antes da borda de C (FOLGA_PONTA)
			for (let i = 1; i < r.pontos.length; i++) {
				const [x0, y0] = r.pontos[i - 1];
				const [x1, y1] = r.pontos[i];
				expect(x0 === x1 || y0 === y1).toBe(true);
			}
		}
	});

	it('atravessa a coluna do meio por fora dos cards (corredor)', () => {
		for (const para of ['C1', 'C2']) {
			const r = longa(para);
			for (let i = 1; i < r.pontos.length; i++) {
				const [x0, y0] = r.pontos[i - 1];
				const [x1, y1] = r.pontos[i];
				if (y0 !== y1) continue;
				// trecho horizontal que cobre a coluna do meio (300..500)
				if (Math.min(x0, x1) <= 300 && Math.max(x0, x1) >= 500) {
					for (const c of ['B1', 'B2']) {
						const b = caixas.get(c)!;
						expect(y0 <= b.top || y0 >= b.bottom, `corredor em y=${y0} cruza ${c}`).toBe(true);
					}
				}
			}
		}
	});

	it('mesma origem e mesma coluna de destino dividem o corredor (ponto de divisão)', () => {
		const yCorredor = (para: string) => {
			const r = longa(para);
			const h = r.pontos.findIndex(
				([x, y], i) => i > 0 && y === r.pontos[i - 1][1] && Math.min(x, r.pontos[i - 1][0]) <= 300
			);
			return r.pontos[h][1];
		};
		expect(yCorredor('C1')).toBe(yCorredor('C2'));
		expect(ramificacoes.some((p) => p.de === 'A1')).toBe(true);
	});

	it('sem longas, o resultado é o de antes (exportação não muda)', () => {
		const a = rotearConexoes(caixas, { vizinhas: [{ de: 'A1', para: 'B1' }] }, colunaDe);
		const b = rotearConexoes(caixas, { vizinhas: [{ de: 'A1', para: 'B1' }], longas: [] }, colunaDe);
		expect(b).toEqual(a);
	});
});

describe('corredoresDasLongas', () => {
	it('sem vão livre na coluna do meio, passa abaixo de todos os cards', () => {
		const caixas = new Map([
			['A', { left: 0, right: 200, top: 0, bottom: 60 }],
			['M1', { left: 300, right: 500, top: 0, bottom: 300 }],
			['Z', { left: 600, right: 800, top: 0, bottom: 60 }]
		]);
		const colunaDe = new Map([
			['A', 0],
			['M1', 1],
			['Z', 2]
		]);
		const y = corredoresDasLongas([{ de: 'A', para: 'Z' }], caixas, colunaDe).get('A|2')!;
		expect(y).toBeGreaterThanOrEqual(300 + FOLGA_CORREDOR);
	});
});

describe('sequenciasDeContinuacao (cor por cadeia)', () => {
	const colunaDe = new Map([
		['CALC1', 0],
		['APC', 0],
		['CALC2', 1],
		['PROB', 1],
		['ED', 1],
		['MN', 2],
		['X', 3]
	]);
	const arestas = [
		{ de: 'CALC1', para: 'CALC2' },
		{ de: 'CALC1', para: 'PROB' },
		{ de: 'CALC2', para: 'MN' },
		{ de: 'MN', para: 'X' },
		{ de: 'APC', para: 'ED' },
		{ de: 'APC', para: 'MN' }
	];
	const seq = sequenciasDeContinuacao(arestas, colunaDe);

	it('a sequência mais longa mantém a mesma cor: Cálculo 1 → Cálculo 2 → MN → X', () => {
		for (const c of ['CALC2', 'MN', 'X']) expect(seq.get(c)).toBe('CALC1');
	});

	it('ramo lateral começa sequência própria', () => {
		expect(seq.get('PROB')).toBe('PROB');
		expect(seq.get('APC')).toBe('APC');
	});

	it('destino disputado fica com a origem de cadeia mais longa para trás', () => {
		// MN é continuação de CALC2 (2 níveis atrás) e de APC (0): fica com CALC2
		expect(seq.get('MN')).toBe('CALC1');
	});

	it('cores: mesma sequência, mesma cor; sequências conflitantes, cores diferentes', () => {
		const rotas = arestas.map((a) => ({
			aresta: a,
			tipo: 'pre' as const,
			coluna: colunaDe.get(a.de)!,
			pontos: [] as [number, number][]
		}));
		const cor = atribuirCoresDeOrigem(rotas as never, arestas, colunaDe, false, seq);
		expect(cor.get('CALC2')).toBe(cor.get('CALC1'));
		expect(cor.get('MN')).toBe(cor.get('CALC1'));
		expect(cor.get('APC')).not.toBe(cor.get('CALC1'));
	});
});

describe('materiasLiberadas (faixa "Libera" no celular)', () => {
	const m = (codigoMateria: string, nivel: number, pre: string[] = []) => ({
		codigoMateria,
		nomeMateria: `Nome ${codigoMateria}`,
		nivel,
		preRequisitos: pre.map((codigoMateria) => ({ codigoMateria }))
	});
	const materias = [
		m('CIC0004', 1),
		m('FGA0146', 4, ['CIC0004']),
		m('FGA0158', 2, ['cic0004 ']),
		m('OPT0001', 0, ['CIC0004']),
		m('MAT0026', 2, ['MAT0025'])
	];

	it('lista só os dependentes diretos, por semestre, optativa no fim', () => {
		expect(materiasLiberadas(materias, 'cic0004').map((x) => x.codigo)).toEqual([
			'FGA0158',
			'FGA0146',
			'OPT0001'
		]);
	});

	it('sem foco ou sem dependentes devolve vazio', () => {
		expect(materiasLiberadas(materias, null)).toEqual([]);
		expect(materiasLiberadas(materias, 'FGA0146')).toEqual([]);
	});
});
