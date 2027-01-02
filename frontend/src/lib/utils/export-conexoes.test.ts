import { describe, expect, it } from 'vitest';
import {
	calcularTrilhas,
	caminhoArredondado,
	contarCruzamentos,
	alturaMinimaDoCard,
	atribuirCoresDeOrigem,
	contarSobreposicoesColineares,
	DELTA_L_ESCURO,
	corRotuloRodape,
	distanciaDeMatiz,
	MATIZ_MINIMO,
	DELTA_L_FORTE,
	medirZonaLimpa,
	TOCO_BASE_PX,
	MARGEM_ENTRADA,
	PASSO_PORTA_CHEGADA,
	ordenarComBlocos,
	TOCO_PX,
	classesSemTruncamento,
	DELTA_L_MINIMO,
	luminosidadeL,
	rodapesDosCards,
	textoDoItemRodape,
	tocosDoRodape,
	caminhoComPontes,
	interseccoesDaRota,
	TOTAL_CORES_DE_ORIGEM,
	verticaisDasRotas,
	contarCruzamentosDeRotas,
	classesSemDestaque,
	contarPortas,
	contraste,
	corDaRota,
	MATIZES_TRILHA,
	tracoDaRota,
	corDaTrilha,
	corTextoDaTrilha,
	FUNDO_CLARO,
	FUNDO_ESCURO,
	PASSO_FAIXA,
	posicoesDePortas,
	corCoRequisito,
	corNeutra,
	larguraDoVao,
	larguraDoVaoFinal,
	pontaAberta,
	rotearConexoes,
	separarCoRequisitos,
	ordenarPorBaricentro,
	rotearVizinhas,
	separarArestas,
	type Caixa
} from './export-conexoes';

const colunaDe = (colunas: string[][]) =>
	new Map(colunas.flatMap((col, ci) => col.map((c) => [c, ci] as [string, number])));

describe('separarArestas', () => {
	const cols = [['A', 'B'], ['C'], ['D'], ['E']];

	it('vizinhas viram seta; as que pulam semestre viram texto no destino', () => {
		const { vizinhas, longas } = separarArestas(
			[
				{ de: 'A', para: 'C' },
				{ de: 'C', para: 'D' },
				{ de: 'A', para: 'D' },
				{ de: 'B', para: 'E' }
			],
			colunaDe(cols)
		);
		expect(vizinhas).toEqual([
			{ de: 'A', para: 'C' },
			{ de: 'C', para: 'D' }
		]);
		expect(longas).toEqual(
			new Map([
				['D', ['A']],
				['E', ['B']]
			])
		);
	});

	it('ignora duplicata, código fora da tela e aresta para trás; normaliza o código', () => {
		const { vizinhas, longas } = separarArestas(
			[
				{ de: ' a ', para: 'c' },
				{ de: 'A', para: 'C' },
				{ de: 'X', para: 'C' },
				{ de: 'D', para: 'C' }
			],
			colunaDe(cols)
		);
		expect(vizinhas).toEqual([{ de: 'A', para: 'C' }]);
		expect(longas.size).toBe(0);
	});
});

describe('ordenarPorBaricentro', () => {
	it('desfaz cruzamentos quando possível', () => {
		const cols = [
			['A', 'B'],
			['C', 'D']
		];
		const arestas = [
			{ de: 'A', para: 'D' },
			{ de: 'B', para: 'C' }
		];
		expect(contarCruzamentos(cols, arestas)).toBe(1);
		const nova = ordenarPorBaricentro(cols, arestas);
		expect(contarCruzamentos(nova, arestas)).toBe(0);
	});

	it('mantém todos os cards e a ordem de quem não tem conexão', () => {
		const cols = [
			['A', 'B', 'C'],
			['D', 'E', 'F']
		];
		const nova = ordenarPorBaricentro(cols, []);
		expect(nova).toEqual(cols);
		const comUma = ordenarPorBaricentro(cols, [{ de: 'C', para: 'D' }]);
		expect(comUma.map((c) => [...c].sort())).toEqual(cols);
	});
});

describe('rotearVizinhas', () => {
	const caixa = (col: number, linha: number): Caixa => ({
		left: col * 300,
		right: col * 300 + 200,
		top: linha * 100,
		bottom: linha * 100 + 60
	});

	it('sai pela direita da origem e entra pela esquerda do destino, dentro do vão', () => {
		const caixas = new Map([
			['A', caixa(0, 0)],
			['B', caixa(1, 2)]
		]);
		const [r] = rotearVizinhas(
			caixas,
			[{ de: 'A', para: 'B' }],
			new Map([
				['A', 0],
				['B', 1]
			])
		);
		expect(r.pontos[0]).toEqual([200, 30]);
		expect(r.pontos.at(-1)).toEqual([297, 230]); // 3 px antes da borda
		const x = r.pontos[1][0];
		expect(x).toBeGreaterThan(200);
		expect(x).toBeLessThan(300);
	});

	it('trechos verticais que se sobrepõem no mesmo vão ficam em faixas diferentes', () => {
		const caixas = new Map([
			['A', caixa(0, 0)],
			['B', caixa(0, 1)],
			['C', caixa(1, 3)],
			['D', caixa(1, 4)]
		]);
		const cols = new Map([
			['A', 0],
			['B', 0],
			['C', 1],
			['D', 1]
		]);
		const rotas = rotearVizinhas(
			caixas,
			[
				{ de: 'A', para: 'C' },
				{ de: 'B', para: 'D' }
			],
			cols
		);
		const xs = rotas.map((r) => r.pontos[1][0]);
		expect(new Set(xs).size).toBe(2);
	});

	it('mesma altura: linha reta', () => {
		const caixas = new Map([
			['A', caixa(0, 1)],
			['B', caixa(1, 1)]
		]);
		const [r] = rotearVizinhas(
			caixas,
			[{ de: 'A', para: 'B' }],
			new Map([
				['A', 0],
				['B', 1]
			])
		);
		expect(r.pontos).toEqual([
			[200, 130],
			[297, 130]
		]);
	});
});

describe('caminhoArredondado', () => {
	it('arredonda os cantos com curva e termina no último ponto', () => {
		const d = caminhoArredondado([
			[0, 0],
			[50, 0],
			[50, 100],
			[100, 100]
		]);
		expect(d.startsWith('M0,0')).toBe(true);
		expect(d).toContain('Q50,0');
		expect(d).toContain('Q50,100');
		expect(d.endsWith('L100,100')).toBe(true);
	});
});

describe('calcularTrilhas', () => {
	const cols = new Map([
		['CALC1', 0],
		['ALG', 0],
		['CALC2', 1],
		['ED1', 1],
		['MN', 2],
		['ED2', 2]
	]);

	it('cada matéria herda a raiz da cadeia e a distância até ela', () => {
		const t = calcularTrilhas(
			[
				{ de: 'CALC1', para: 'CALC2' },
				{ de: 'CALC2', para: 'MN' },
				{ de: 'ALG', para: 'ED1' },
				{ de: 'ED1', para: 'ED2' }
			],
			cols
		);
		expect(t.get('MN')).toEqual({ raiz: 'CALC1', profundidade: 2 });
		expect(t.get('ED2')).toEqual({ raiz: 'ALG', profundidade: 2 });
		expect(t.get('ALG')).toEqual({ raiz: 'ALG', profundidade: 0 });
	});

	it('quem depende de duas trilhas fica com a raiz mais antiga (empate pelo código)', () => {
		const t = calcularTrilhas(
			[
				{ de: 'CALC1', para: 'MN' },
				{ de: 'ALG', para: 'MN' }
			],
			cols
		);
		expect(t.get('MN')?.raiz).toBe('ALG');
	});
});

describe('co-requisito (ainda não desenhado)', () => {
	it('separarArestas e calcularTrilhas ignoram tipo "co"; sem tipo vale como pré', () => {
		const cols = colunaDe([['A'], ['B'], ['C']]);
		const arestas = [
			{ de: 'A', para: 'B' },
			{ de: 'A', para: 'C', tipo: 'co' as const },
			{ de: 'B', para: 'C', tipo: 'pre' as const }
		];
		const { vizinhas, longas } = separarArestas(arestas, cols);
		expect(vizinhas).toEqual([
			{ de: 'A', para: 'B' },
			{ de: 'B', para: 'C' }
		]);
		expect(longas.size).toBe(0);
		expect(calcularTrilhas(arestas, cols).get('C')).toEqual({ raiz: 'A', profundidade: 2 });
	});
});

describe('corNeutra', () => {
	it('é concreta nos dois temas (nada de var() no SVG)', () => {
		expect(corNeutra(true)).not.toContain('var(');
		expect(corNeutra(false)).not.toContain('var(');
	});
});

describe('separarCoRequisitos', () => {
	const cols = colunaDe([['A', 'B'], ['C'], ['D'], ['E']]);

	it('mesmo semestre vira colchete; par mútuo vira um colchete só', () => {
		const { colchetes } = separarCoRequisitos(
			[
				{ de: 'A', para: 'B', tipo: 'co' },
				{ de: 'B', para: 'A', tipo: 'co' }
			],
			cols
		);
		expect(colchetes).toEqual([{ a: 'A', b: 'B', mutuo: true, coluna: 0 }]);
	});

	it('anterior vizinho = seta tracejada; anterior não vizinho = texto; posterior = texto com semestre', () => {
		const { colchetes, vizinhasCo, textos } = separarCoRequisitos(
			[
				{ de: 'A', para: 'C', tipo: 'co' },
				{ de: 'A', para: 'D', tipo: 'co' },
				{ de: 'E', para: 'B', tipo: 'co' },
				{ de: 'A', para: 'C' } // pré: ignorado aqui
			],
			cols
		);
		expect(colchetes).toEqual([]);
		expect(vizinhasCo).toEqual([{ de: 'A', para: 'C', tipo: 'co' }]);
		expect(textos.get('D')).toEqual({ antes: ['A'], depois: [] });
		expect(textos.get('B')).toEqual({ antes: [], depois: [{ codigo: 'E', coluna: 3 }] });
	});

	it('ignora código fora das colunas, laço e duplicata', () => {
		const { colchetes, textos } = separarCoRequisitos(
			[
				{ de: 'a', para: 'b', tipo: 'co' },
				{ de: 'A', para: 'B', tipo: 'co' },
				{ de: 'A', para: 'A', tipo: 'co' },
				{ de: 'ZZ', para: 'A', tipo: 'co' }
			],
			cols
		);
		expect(colchetes).toHaveLength(1);
		expect(textos.size).toBe(0);
	});
});

describe('rotearConexoes: colchetes', () => {
	const cx = (left: number, top: number): Caixa => ({ left, right: left + 100, top, bottom: top + 60 });
	const caixas = new Map<string, Caixa>([
		['A', cx(0, 0)],
		['B', cx(0, 100)],
		['C', cx(300, 0)],
		['D', cx(300, 100)]
	]);
	const cols = colunaDe([['A', 'B'], ['C', 'D']]);

	it('colchete fica à direita da coluna, fora dos cards, e entra pela borda direita', () => {
		const { rotas } = rotearConexoes(
			caixas,
			{ vizinhas: [], colchetes: [{ a: 'A', b: 'B', mutuo: false, coluna: 0 }] },
			cols
		);
		const [r] = rotas;
		expect(r.colchete).toBe(true);
		expect(r.tipo).toBe('co');
		const xs = r.pontos.map(([x]) => x);
		const xFaixa = r.pontos[1][0];
		expect(xFaixa).toBeGreaterThan(100); // à direita da coluna
		expect(xFaixa).toBeLessThan(300);
		// sai da borda direita de A e termina 3 px depois da borda direita de B
		expect(r.pontos[0][0]).toBe(100);
		expect(r.pontos[r.pontos.length - 1][0]).toBe(103);
		// nenhum ponto cai dentro de um card
		expect(Math.min(...xs)).toBeGreaterThanOrEqual(100);
	});

	it('faixa de colchete é diferente da de pré e fica mais perto da coluna', () => {
		const { rotas, faixas } = rotearConexoes(
			caixas,
			{
				vizinhas: [{ de: 'A', para: 'D' }],
				colchetes: [{ a: 'A', b: 'B', mutuo: false, coluna: 0 }]
			},
			cols
		);
		const pre = rotas.find((r) => !r.colchete)!;
		const col = rotas.find((r) => r.colchete)!;
		expect(col.pontos[1][0]).toBeLessThan(pre.pontos[1][0]);
		expect(faixas.get(0)).toEqual({ pre: 1, colchete: 1 });
	});

	it('colchetes que se sobrepõem em Y ganham faixas diferentes', () => {
		const { rotas, faixas } = rotearConexoes(
			caixas,
			{
				vizinhas: [],
				colchetes: [
					{ a: 'A', b: 'B', mutuo: false, coluna: 0 },
					{ a: 'B', b: 'A', mutuo: false, coluna: 0 }
				]
			},
			cols
		);
		expect(new Set(rotas.map((r) => r.pontos[1][0])).size).toBe(2);
		expect(faixas.get(0)!.colchete).toBe(2);
	});

	it('par mútuo é uma rota só, com a ponta de saída também afastada da borda', () => {
		const { rotas } = rotearConexoes(
			caixas,
			{ vizinhas: [], colchetes: [{ a: 'A', b: 'B', mutuo: true, coluna: 0 }] },
			cols
		);
		expect(rotas).toHaveLength(1);
		expect(rotas[0].mutuo).toBe(true);
		expect(rotas[0].pontos[0][0]).toBe(103);
	});

	it('colchete na última coluna usa o vão extra à direita', () => {
		const { rotas, faixas } = rotearConexoes(
			caixas,
			{ vizinhas: [], colchetes: [{ a: 'C', b: 'D', mutuo: false, coluna: 1 }] },
			cols
		);
		expect(faixas.get(1)).toEqual({ pre: 0, colchete: 1 });
		expect(rotas[0].pontos[1][0]).toBeGreaterThan(400);
	});

	it('seta de co-requisito de semestre anterior vizinho mantém o tipo co', () => {
		const { rotas } = rotearConexoes(
			caixas,
			{ vizinhas: [{ de: 'A', para: 'C', tipo: 'co' }] },
			cols
		);
		expect(rotas[0].tipo).toBe('co');
		expect(rotas[0].colchete).toBeUndefined();
	});
});

describe('larguraDoVao', () => {
	it('(faixas + 1) × 32 + 24 (zona limpa), com piso de 96', () => {
		expect(larguraDoVao(0, 0)).toBe(96);
		expect(larguraDoVao(1, 0)).toBe(96); // 2 × 32 + 24 = 88 < 96
		expect(larguraDoVao(2, 0)).toBe(120); // 3 × 32 + 24 (zona limpa de 24 px)
		expect(larguraDoVao(8, 1)).toBe(344); // 10 × 32 + 24
		expect(larguraDoVao(3, 2, { passo: 20, piso: 50 })).toBe(144); // 6 × 20 + 24
	});
	it('vão final só existe com colchete e não tem piso', () => {
		expect(larguraDoVaoFinal(0)).toBe(0);
		expect(larguraDoVaoFinal(1)).toBe(64);
	});
});

describe('pontaAberta', () => {
	it('chevron com a ponta no ponto e os braços atrás dela', () => {
		const p = pontaAberta(100, 50, -1, 0, 10, 5);
		expect(p[1]).toEqual([100, 50]);
		expect(p[0]).toEqual([110, 45]);
		expect(p[2]).toEqual([110, 55]);
	});
});

describe('classesSemDestaque', () => {
  it('tira anel, borda de destaque, sombra e esmaecimento; mantém a faixa de status', () => {
    const r = classesSemDestaque([
      'subject-card',
      'border-l-emerald-600',
      'border-primary/60',
      'ring-2',
      'ring-primary/30',
      'dark:border-foreground/60',
      'dark:ring-foreground/30',
      'border-chain-core/80',
      'shadow-md',
      'opacity-[0.14]',
      'saturate-[0.35]'
    ]);
    expect(r).toEqual(
      expect.arrayContaining(['subject-card', 'border-l-emerald-600', 'border-border', 'dark:border-foreground/10', 'opacity-100'])
    );
    expect(r.some((c) => /ring|primary|chain|shadow|saturate|0\.14/.test(c))).toBe(false);
  });
  it('corCoRequisito é concreta nos dois temas', () => {
    expect(corCoRequisito(true)).not.toContain('var(');
    expect(corCoRequisito(false)).not.toContain('var(');
  });
});

describe('portas (D5)', () => {
	it('posicoesDePortas: centradas, espaçadas de ponta + 4 e dentro da margem de 10 px', () => {
		expect(alturaMinimaDoCard(1)).toBe(36);
		expect(alturaMinimaDoCard(7)).toBe(132);
		expect(posicoesDePortas(1, 0, 60)).toEqual([30]);
		expect(posicoesDePortas(3, 0, 60)).toEqual([14, 30, 46]);
		// 7 portas não cabem em 60 px: começam na margem e passam do card
		const sete = posicoesDePortas(7, 0, 60);
		expect(sete[0]).toBe(10);
		expect(sete[6]).toBeGreaterThan(50);
		// com a altura mínima do card, cabem dentro da margem
		const alto = posicoesDePortas(7, 0, alturaMinimaDoCard(7));
		expect(alto[0]).toBeGreaterThanOrEqual(10);
		expect(alto[6]).toBeLessThanOrEqual(alturaMinimaDoCard(7) - 10);
		for (let k = 1; k < 7; k++) expect(alto[k] - alto[k - 1]).toBe(16);
	});

	const cx = (col: number, top: number, h = 60): Caixa => ({
		left: col * 400,
		right: col * 400 + 200,
		top,
		bottom: top + h
	});

	function chegadas(n: number) {
		const caixas = new Map<string, Caixa>([['D', cx(1, 300, alturaMinimaDoCard(n, 36))]]);
		const cols = new Map<string, number>([['D', 1]]);
		const vizinhas = [];
		for (let i = 0; i < n; i++) {
			caixas.set(`O${i}`, cx(0, i * 100));
			cols.set(`O${i}`, 0);
			vizinhas.push({ de: `O${i}`, para: 'D' });
		}
		return { caixas, cols, vizinhas };
	}

	it.each([1, 3, 7])('%i chegadas: portas distintas (≥ 36 px), ordenadas pela origem e 3 px antes da borda', (n) => {
		const { caixas, cols, vizinhas } = chegadas(n);
		const { rotas } = rotearConexoes(caixas, { vizinhas }, cols);
		const ys = rotas.map((r) => r.pontos.at(-1)![1]);
		expect(new Set(ys).size).toBe(n);
		expect(rotas.every((r) => r.pontos.at(-1)![0] === 397)).toBe(true);
		// origem mais alta chega mais em cima
		const porOrigem = [...rotas].sort((a, b) => a.pontos[0][1] - b.pontos[0][1]);
		expect(porOrigem.map((r) => r.pontos.at(-1)![1])).toEqual([...ys].sort((a, b) => a - b));
		for (const y of ys) {
			expect(y).toBeGreaterThanOrEqual(300 + 10);
			expect(y).toBeLessThanOrEqual(300 + alturaMinimaDoCard(n, 36) - 10);
		}
		const ord = [...ys].sort((a, b) => a - b);
		for (let k = 1; k < ord.length; k++) expect(ord[k] - ord[k - 1]).toBeGreaterThanOrEqual(36);
	});

	it('origem com 3 destinos: UMA porta de saída e UM tronco, ramos próprios e pontos de ramificação', () => {
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 100, 100)],
			['X', cx(1, 0)],
			['Y', cx(1, 100)],
			['Z', cx(1, 200)]
		]);
		const cols = new Map([['A', 0], ['X', 1], ['Y', 1], ['Z', 1]]);
		const { rotas, ramificacoes, faixas } = rotearConexoes(
			caixas,
			{
				vizinhas: [
					{ de: 'A', para: 'Z' },
					{ de: 'A', para: 'X' },
					{ de: 'A', para: 'Y' }
				]
			},
			cols
		);
		// uma porta de saída e uma vertical (mesmo x) para as 3 arestas
		expect(new Set(rotas.map((r) => r.pontos[0][1])).size).toBe(1);
		expect(new Set(rotas.filter((r) => r.pontos.length === 4).map((r) => r.pontos[1][0])).size).toBe(1);
		expect(faixas.get(0)!.pre).toBe(1);
		// chegadas próprias: destino mais alto chega em cima
		const chega = (p: string) => rotas.find((r) => r.aresta.para === p)!.pontos.at(-1)![1];
		expect(chega('X')).toBeLessThan(chega('Y'));
		expect(chega('Y')).toBeLessThan(chega('Z'));
		// pontos de ramificação: a saída (3 direções) e o ramo do meio (Y)
		expect(ramificacoes.map((r) => r.y).sort((a, b) => a - b)).toEqual(
			[chega('Y'), rotas[0].pontos[0][1]].sort((a, b) => a - b)
		);
		expect(ramificacoes.every((r) => r.de === 'A')).toBe(true);
	});

	it('origem com 1 aresta: sem ponto de ramificação', () => {
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['X', cx(1, 200)]
		]);
		const { ramificacoes } = rotearConexoes(
			caixas,
			{ vizinhas: [{ de: 'A', para: 'X' }] },
			new Map([['A', 0], ['X', 1]])
		);
		expect(ramificacoes).toEqual([]);
	});

	it('contarPortas conta saídas/colchetes (direita) e chegadas (esquerda)', () => {
		const cols = new Map([['A', 0], ['B', 0], ['C', 1]]);
		const n = contarPortas(
			[
				{ de: 'A', para: 'C' },
				{ de: 'B', para: 'C' }
			],
			[{ a: 'A', b: 'B', mutuo: false, coluna: 0 }],
			cols
		);
		expect(n.get('A')).toEqual({ dir: 2, esq: 0 });
		expect(n.get('B')).toEqual({ dir: 2, esq: 0 });
		expect(n.get('C')).toEqual({ dir: 0, esq: 2 });
	});
});

describe('faixas (D6)', () => {
	const cx = (col: number, top: number, h = 60): Caixa => ({
		left: col * 400,
		right: col * 400 + 200,
		top,
		bottom: top + h
	});

	/** Segmentos verticais [x, ylo, yhi] de uma rota. */
	const verticais = (r: { pontos: [number, number][] }) => {
		const v: [number, number, number][] = [];
		for (let i = 1; i < r.pontos.length; i++) {
			const [x0, y0] = r.pontos[i - 1];
			const [x1, y1] = r.pontos[i];
			if (x0 === x1 && y0 !== y1) v.push([x0, Math.min(y0, y1), Math.max(y0, y1)]);
		}
		return v;
	};
	const horizontais = (r: { pontos: [number, number][] }) => {
		const h: [number, number, number][] = [];
		for (let i = 1; i < r.pontos.length; i++) {
			const [x0, y0] = r.pontos[i - 1];
			const [x1, y1] = r.pontos[i];
			if (y0 === y1 && x0 !== x1) h.push([y0, Math.min(x0, x1), Math.max(x0, x1)]);
		}
		return h;
	};

	function cenario() {
		// mesma origem para 2 destinos, mesmo destino para 2 origens, mais um cruzado
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 100)],
			['C', cx(0, 200)],
			['X', cx(1, 300)],
			['Y', cx(1, 400)],
			['Z', cx(1, 0)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['C', 0], ['X', 1], ['Y', 1], ['Z', 1]]);
		const vizinhas = [
			{ de: 'A', para: 'X' },
			{ de: 'A', para: 'Y' }, // mesma origem
			{ de: 'B', para: 'X' }, // mesmo destino de A→X
			{ de: 'C', para: 'Z' },
			{ de: 'B', para: 'Y' }
		];
		return rotearConexoes(caixas, { vizinhas }, cols);
	}

	it('troncos de origens diferentes nunca dividem x no mesmo vão (mesmo com intervalos distantes)', () => {
		const { rotas } = cenario();
		const vs = rotas.flatMap((r, i) => verticais(r).map((v) => ({ i, v })));
		for (const a of vs)
			for (const b of vs) {
				if (a.i >= b.i) continue;
				if (rotas[a.i].aresta.de === rotas[b.i].aresta.de) continue; // mesma origem: tronco único
				expect(a.v[0]).not.toBe(b.v[0]); // sem reuso de x entre origens no vão
			}
	});

	it('passo entre faixas ≥ 32 px', () => {
		const { rotas, faixas } = cenario();
		const xs = [...new Set(rotas.flatMap((r) => verticais(r).map((v) => v[0])))].sort((a, b) => a - b);
		for (let k = 1; k < xs.length; k++) expect(xs[k] - xs[k - 1]).toBeGreaterThanOrEqual(PASSO_FAIXA);
		expect(PASSO_FAIXA).toBe(32);
		expect(faixas.get(0)!.pre).toBe(xs.length);
	});

	it('nenhum trecho horizontal compartilhado entre origens diferentes', () => {
		const { rotas } = cenario();
		const hs = rotas.flatMap((r, i) => horizontais(r).map((h) => ({ i, h })));
		for (const a of hs)
			for (const b of hs) {
				if (a.i >= b.i) continue;
				if (rotas[a.i].aresta.de === rotas[b.i].aresta.de) continue; // mesma origem: tronco/ramos compartilhados
				if (Math.abs(a.h[0] - b.h[0]) < 1) {
					// mesma altura: os trechos não podem se sobrepor
					expect(a.h[2] <= b.h[1] || b.h[2] <= a.h[1]).toBe(true);
				}
			}
	});

	it('saída e chegada quase na mesma altura: a porta de saída é deslocada e não há trecho colinear', () => {
		// A (col 0) sai por y=30 e vai para baixo; W (col 1) tem chegada em y=30 vinda de baixo
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 300)],
			['W', cx(1, 0)],
			['Q', cx(1, 300)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['W', 1], ['Q', 1]]);
		const { rotas } = rotearConexoes(
			caixas,
			{
				vizinhas: [
					{ de: 'A', para: 'Q' }, // sai y=30 → desce
					{ de: 'B', para: 'W' } // chega em y=30 vindo de baixo
				]
			},
			cols
		);
		const a = rotas.find((r) => r.aresta.de === 'A')!;
		const b = rotas.find((r) => r.aresta.de === 'B')!;
		// a porta de saída é deslocada: nunca fica na mesma altura da chegada de outro tronco
		expect(Math.abs(a.pontos[0][1] - b.pontos.at(-1)![1])).toBeGreaterThanOrEqual(8);
		expect(contarSobreposicoesColineares(rotas)).toBe(0);
	});

	it('heurística: duas descidas paralelas não se cruzam (a que chega mais baixo fica mais perto da origem)', () => {
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 100)],
			['X', cx(1, 400)],
			['Y', cx(1, 500)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['X', 1], ['Y', 1]]);
		const { rotas } = rotearConexoes(
			caixas,
			{
				vizinhas: [
					{ de: 'A', para: 'X' },
					{ de: 'B', para: 'Y' }
				]
			},
			cols
		);
		const ax = rotas.find((r) => r.aresta.de === 'A')!.pontos[1][0];
		const bx = rotas.find((r) => r.aresta.de === 'B')!.pontos[1][0];
		expect(bx).toBeLessThan(ax);
	});
});

describe('cor sólida e contraste (D8)', () => {
	const rotaPre = {
		aresta: { de: 'A', para: 'B' },
		coluna: 0,
		pontos: [[0, 0]] as [number, number][],
		tipo: 'pre' as const
	};
	const rotaCo = { ...rotaPre, aresta: { de: 'A', para: 'B', tipo: 'co' as const }, tipo: 'co' as const };
	const cores = { origem: () => 'hsl(1 2% 3%)', co: 'hsl(9 9% 9%)' };

	it('pré: uma cor só, a da disciplina de origem; co: sempre a cor fixa de co-requisito', () => {
		expect(corDaRota(rotaPre, cores)).toBe('hsl(1 2% 3%)');
		expect(corDaRota(rotaCo, cores)).toBe('hsl(9 9% 9%)'); // mesmo com trilha na origem
	});

	it('traço: pré contínuo 3 px; co tracejado 9 5 com 3 px; sem halo', () => {
		const pre = tracoDaRota(rotaPre, cores);
		const co = tracoDaRota(rotaCo, cores);
		expect(pre).toEqual({ cor: 'hsl(1 2% 3%)', largura: 3 });
		expect(co).toEqual({ cor: 'hsl(9 9% 9%)', largura: 3, tracejado: '9 5' });
		expect(Object.keys({ ...pre, ...co }).some((k) => /halo/i.test(k))).toBe(false);
	});

	it('cor de co-requisito é constante, contraste ≥ 4.5:1 e diferente de toda cor de trilha', () => {
		for (const escuro of [false, true]) {
			const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
			const co = corCoRequisito(escuro);
			expect(contraste(co, fundo)).toBeGreaterThanOrEqual(4.5);
			for (let i = 0; i < 12; i++) expect(corDaTrilha(i, escuro)).not.toBe(co);
		}
		expect(corCoRequisito(false)).toBe('hsl(220 18% 32%)');
		expect(corCoRequisito(true)).toBe('hsl(220 16% 86%)');
	});

	it('paleta: 6 matizes; trilhas vizinhas nunca verde/laranja nem azul/roxo', () => {
		expect(MATIZES_TRILHA).toHaveLength(6);
		const familia = (h: number) =>
			h >= 200 && h < 250 ? 'azul' : h >= 260 && h < 300 ? 'roxo' : h >= 150 && h < 200 ? 'verde' : h >= 20 && h < 45 ? 'laranja' : 'outra';
		const ruins = new Set(['azul|roxo', 'roxo|azul', 'verde|laranja', 'laranja|verde']);
		for (let i = 0; i < 12; i++) {
			const a = familia(MATIZES_TRILHA[i % 6]);
			const b = familia(MATIZES_TRILHA[(i + 1) % 6]);
			expect(ruins.has(`${a}|${b}`)).toBe(false);
		}
	});

	it('todas as cores de trilha e a de co-requisito têm contraste ≥ 3:1 nos dois temas', () => {
		for (const escuro of [false, true]) {
			const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
			for (let i = 0; i < 12; i++) expect(contraste(corDaTrilha(i, escuro), fundo)).toBeGreaterThanOrEqual(3);
			expect(contraste(corCoRequisito(escuro), fundo)).toBeGreaterThanOrEqual(3);
			expect(contraste(corNeutra(escuro), fundo)).toBeGreaterThanOrEqual(3);
		}
	});

	it('texto das notas: cor da trilha com contraste ≥ 4.5:1 nos dois temas', () => {
		for (const escuro of [false, true]) {
			const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
			for (let i = 0; i < 12; i++) expect(contraste(corTextoDaTrilha(i, escuro), fundo)).toBeGreaterThanOrEqual(4.5);
		}
	});

	it('contraste básico: preto no branco = 21', () => {
		expect(contraste('#000000', '#ffffff')).toBeCloseTo(21, 0);
	});
});

describe('faixas agrupadas por origem', () => {
	it('sem custo em cruzamentos, as verticais de uma mesma origem ficam contíguas no vão (a ordem planar vem primeiro)', () => {
		const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 100)],
			['P', cx(1, 300)],
			['Q', cx(1, 400)],
			['R', cx(1, 500)],
			['S', cx(1, 600)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['P', 1], ['Q', 1], ['R', 1], ['S', 1]]);
		const { rotas } = rotearConexoes(
			caixas,
			{
				vizinhas: [
					{ de: 'A', para: 'P' },
					{ de: 'B', para: 'R' },
					{ de: 'A', para: 'Q' },
					{ de: 'B', para: 'S' }
				]
			},
			cols
		);
		const xs = (de: string) =>
			rotas.filter((r) => r.aresta.de === de).map((r) => r.pontos[1][0]).sort((a, b) => a - b);
		const [a0, a1] = xs('A');
		const [b0, b1] = xs('B');
		// nenhuma faixa de B entre as de A, e vice-versa
		expect((b0 > a0 && b0 < a1) || (b1 > a0 && b1 < a1)).toBe(false);
		expect((a0 > b0 && a0 < b1) || (a1 > b0 && a1 < b1)).toBe(false);
	});
});

describe('ordem das faixas (heurística de cruzamentos)', () => {
	const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });

	it('reduz um cruzamento evitável e acha a ordem planar', () => {
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 100)],
			['P', cx(1, 300)],
			['Q', cx(1, 400)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['P', 1], ['Q', 1]]);
		const entrada = {
			vizinhas: [
				{ de: 'A', para: 'P' },
				{ de: 'B', para: 'Q' }
			]
		};
		const ingenua = contarCruzamentosDeRotas(rotearConexoes(caixas, entrada, cols, { otimizar: false }).rotas);
		const otima = contarCruzamentosDeRotas(rotearConexoes(caixas, entrada, cols).rotas);
		expect(ingenua).toBeGreaterThan(0);
		expect(otima).toBe(0);
	});

	it('nunca piora a ordem ingênua (casos pseudoaleatórios)', () => {
		let seed = 7;
		const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
		for (let caso = 0; caso < 25; caso++) {
			const caixas = new Map<string, Caixa>();
			const cols = new Map<string, number>();
			const nO = 2 + Math.floor(rnd() * 4);
			const nD = 2 + Math.floor(rnd() * 5);
			for (let i = 0; i < nO; i++) {
				caixas.set(`O${i}`, cx(0, i * 120));
				cols.set(`O${i}`, 0);
			}
			for (let i = 0; i < nD; i++) {
				caixas.set(`D${i}`, cx(1, i * 120));
				cols.set(`D${i}`, 1);
			}
			const vizinhas = [];
			for (let i = 0; i < nO; i++)
				for (let j = 0; j < nD; j++) if (rnd() < 0.35) vizinhas.push({ de: `O${i}`, para: `D${j}` });
			const ing = contarCruzamentosDeRotas(rotearConexoes(caixas, { vizinhas }, cols, { otimizar: false }).rotas);
			const ot = contarCruzamentosDeRotas(rotearConexoes(caixas, { vizinhas }, cols).rotas);
			expect(ot).toBeLessThanOrEqual(ing);
		}
	});
});

describe('pontes (cruzamento vira arco)', () => {
	const horizontal: [number, number][] = [
		[0, 100],
		[200, 100]
	];
	const vert = { de: 'B', x: 100, y0: 50, y1: 150 };

	it('horizontal que cruza a vertical de OUTRA origem faz um arco por cima (sem interrupção)', () => {
		const d = caminhoComPontes(horizontal, 'A', [vert]);
		expect(d).toContain('A6,6 0 0 1 106,100');
		expect(d).toContain('L94,100');
		expect(d.endsWith('L200,100')).toBe(true);
		expect(interseccoesDaRota(horizontal, 'A', [vert])).toEqual([[100, 100]]);
	});

	it('nenhuma ponte sobre a própria origem (ramificação) nem quando a vertical termina na altura', () => {
		expect(caminhoComPontes(horizontal, 'B', [vert])).not.toContain('A');
		expect(caminhoComPontes(horizontal, 'A', [{ ...vert, y0: 100, y1: 150 }])).not.toContain('A');
		expect(caminhoComPontes(horizontal, 'A', [{ ...vert, x: 3 }])).not.toContain('A'); // colada na ponta
	});

	it('sem verticais, o caminho é o arredondado de sempre', () => {
		const p: [number, number][] = [
			[0, 0],
			[50, 0],
			[50, 100],
			[100, 100]
		];
		expect(caminhoComPontes(p, 'A', [])).toBe(caminhoArredondado(p));
	});

	it('trecho para a esquerda arco com sentido oposto; verticais do próprio trecho não contam', () => {
		const d = caminhoComPontes([[200, 100], [0, 100]], 'A', [vert]);
		expect(d).toContain('A6,6 0 0 0 94,100');
	});

	it('rotas reais: a horizontal de uma origem cruza o tronco de outra e vira ponte; o tronco da própria origem não', () => {
		const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 200)],
			['P', cx(1, 400)],
			['Q', cx(1, 0)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['P', 1], ['Q', 1]]);
		const { rotas } = rotearConexoes(
			caixas,
			{ vizinhas: [{ de: 'A', para: 'P' }, { de: 'B', para: 'Q' }] },
			cols
		);
		const verts = verticaisDasRotas(rotas);
		const total = rotas.reduce((n, r) => n + interseccoesDaRota(r.pontos, r.aresta.de, verts).length, 0);
		expect(total).toBe(contarCruzamentosDeRotas(rotas));
		for (const r of rotas) {
			const doProprio = verts.filter((v) => v.de === r.aresta.de);
			expect(interseccoesDaRota(r.pontos, r.aresta.de, doProprio)).toEqual([]);
		}
	});
});

describe('cor por origem direta', () => {
	const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });

	it('rotas que dividem a calha (ou chegam ao mesmo card) têm cores diferentes', () => {
		const caixas = new Map<string, Caixa>();
		const cols = new Map<string, number>();
		for (let i = 0; i < 6; i++) {
			caixas.set(`O${i}`, cx(0, i * 100));
			cols.set(`O${i}`, 0);
			caixas.set(`D${i}`, cx(1, i * 100 + 50));
			cols.set(`D${i}`, 1);
		}
		const vizinhas = [];
		for (let i = 0; i < 6; i++) vizinhas.push({ de: `O${i}`, para: `D${(i + 2) % 6}` });
		vizinhas.push({ de: 'O0', para: 'D3' });
		const { rotas } = rotearConexoes(caixas, { vizinhas }, cols);
		const cor = atribuirCoresDeOrigem(rotas, vizinhas, cols);
		// intervalos de Y que se tocam no mesmo vão → cores diferentes
		const iv = new Map<string, [number, number]>();
		for (const r of rotas) {
			const ys = r.pontos.map(([, y]) => y);
			const a = iv.get(r.aresta.de);
			iv.set(r.aresta.de, [Math.min(a?.[0] ?? Infinity, ...ys), Math.max(a?.[1] ?? -Infinity, ...ys)]);
		}
		for (const [a, ia] of iv)
			for (const [b, ib] of iv) {
				if (a >= b) continue;
				if (ib[0] < ia[1] + 48 && ia[0] < ib[1] + 48) expect(cor.get(a)).not.toBe(cor.get(b));
			}
		for (const c of cor.values()) expect(c).toBeGreaterThanOrEqual(0);
		for (const c of cor.values()) expect(c).toBeLessThan(TOTAL_CORES_DE_ORIGEM);
	});

	it('origens que chegam ao mesmo card ganham cores diferentes, mesmo sem seta (só texto)', () => {
		const cols = new Map([['A', 0], ['B', 0], ['C', 1], ['D', 3]]);
		const cor = atribuirCoresDeOrigem([], [
			{ de: 'A', para: 'D' },
			{ de: 'B', para: 'D' },
			{ de: 'C', para: 'D' }
		], cols);
		expect(new Set([cor.get('A'), cor.get('B'), cor.get('C')]).size).toBe(3);
	});

	it('conflitantes primeiro recebem matizes diferentes e não confundíveis (azul/roxo, verde/laranja)', () => {
		const cols = new Map([['A', 0], ['B', 0], ['D', 1]]);
		const cor = atribuirCoresDeOrigem([], [
			{ de: 'A', para: 'D' },
			{ de: 'B', para: 'D' }
		], cols);
		const h = (c: number) => MATIZES_TRILHA[c % 6];
		const a = h(cor.get('A')!);
		const b = h(cor.get('B')!);
		expect(a).not.toBe(b);
		const ruim = (x: number, y: number) => (x === 220 && y === 275) || (x === 275 && y === 220);
		expect(ruim(a, b)).toBe(false);
	});

	it('as 12 cores da paleta têm contraste ≥ 3:1 nos dois temas e o texto ≥ 4.5:1', () => {
		for (const escuro of [false, true]) {
			const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
			for (let i = 0; i < TOTAL_CORES_DE_ORIGEM; i++) {
				expect(contraste(corDaTrilha(i, escuro), fundo)).toBeGreaterThanOrEqual(3);
				expect(contraste(corTextoDaTrilha(i, escuro), fundo)).toBeGreaterThanOrEqual(4.5);
			}
		}
	});
});

describe('calha do par mútuo', () => {
	it('o colchete mútuo fica a ≥ 16 px de qualquer outra vertical do vão', () => {
		const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });
		const caixas = new Map<string, Caixa>([
			['A', cx(0, 0)],
			['B', cx(0, 100)],
			['C', cx(0, 200)],
			['P', cx(1, 20)],
			['Q', cx(1, 300)]
		]);
		const cols = new Map([['A', 0], ['B', 0], ['C', 0], ['P', 1], ['Q', 1]]);
		const { rotas } = rotearConexoes(
			caixas,
			{
				vizinhas: [{ de: 'C', para: 'P' }, { de: 'A', para: 'Q' }],
				colchetes: [{ a: 'A', b: 'B', mutuo: true, coluna: 0 }]
			},
			cols
		);
		const verts = verticaisDasRotas(rotas);
		const mut = verts.filter((v) => v.de === 'A' && rotas.some((r) => r.mutuo && r.pontos[1][0] === v.x));
		expect(mut.length).toBe(1);
		for (const v of verts) if (v !== mut[0] && v.de !== 'A') expect(Math.abs(v.x - mut[0].x)).toBeGreaterThanOrEqual(16);
		expect(PASSO_FAIXA).toBeGreaterThanOrEqual(16);
	});
});

describe('iter-07: um x por origem, cores por vão, rodapé no card', () => {
	const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 60 });

	function vaoComOrigens(n: number) {
		const caixas = new Map<string, Caixa>();
		const cols = new Map<string, number>();
		const vizinhas = [];
		for (let i = 0; i < n; i++) {
			// intervalos de Y bem separados (> 48 px): antes dividiam a mesma faixa
			caixas.set(`O${i}`, cx(0, i * 400));
			cols.set(`O${i}`, 0);
			caixas.set(`D${i}`, cx(1, i * 400 + 200));
			cols.set(`D${i}`, 1);
			vizinhas.push({ de: `O${i}`, para: `D${i}` });
		}
		return { caixas, cols, vizinhas };
	}

	it('origens distantes em Y no mesmo vão não reaproveitam x', () => {
		const { caixas, cols, vizinhas } = vaoComOrigens(4);
		const { rotas, faixas } = rotearConexoes(caixas, { vizinhas }, cols);
		expect(new Set(rotas.map((r) => r.pontos[1][0])).size).toBe(4);
		expect(faixas.get(0)!.pre).toBe(4);
	});

	it('conflito = mesmo vão: cores diferentes e ΔL* ≥ 15 entre conflitantes (nos dois temas)', () => {
		const { caixas, cols, vizinhas } = vaoComOrigens(3);
		const { rotas } = rotearConexoes(caixas, { vizinhas }, cols);
		for (const escuro of [false, true]) {
			const cor = atribuirCoresDeOrigem(rotas, vizinhas, cols, escuro);
			const idx = ['O0', 'O1', 'O2'].map((o) => cor.get(o)!);
			expect(new Set(idx).size).toBe(3);
			const L = idx.map((i) => luminosidadeL(corDaTrilha(i, escuro)));
			for (let a = 0; a < 3; a++)
				for (let b = a + 1; b < 3; b++) expect(Math.abs(L[a] - L[b])).toBeGreaterThanOrEqual(DELTA_L_MINIMO);
		}
	});

	it('rodapé: um item por pulo (pré e co), com semestre; cada item vira um toco de chegada', () => {
		const sem = (c: string, col?: number) => (col !== undefined ? col + 1 : { A: 1, B: 2, C: 4 }[c] ?? 9);
		const rod = rodapesDosCards(
			new Map([['D', ['A', 'B']]]),
			new Map([
				['D', { antes: ['C'], depois: [{ codigo: 'E', coluna: 5 }] }],
				['F', { antes: [], depois: [{ codigo: 'G', coluna: 2 }] }]
			]),
			sem
		);
		expect(rod.get('D')!.map((l) => l.rotulo)).toEqual(['Também requer:', 'Cursar junto com:']);
		expect(rod.get('D')![0].itens.map((i) => [i.codigo, i.semestre])).toEqual([['A', 1], ['B', 2]]);
		expect(rod.get('D')![1].itens.map((i) => textoDoItemRodape(i))).toEqual(['(sem. 4)', '(sem. 6, depois)']);
		const tocos = tocosDoRodape(rod);
		expect(tocos.get('D')).toHaveLength(4);
		expect(tocos.get('F')).toHaveLength(1);
		expect(rodapesDosCards(new Map(), new Map(), sem).size).toBe(0);
	});

	it('sem truncamento: tira line-clamp, truncate, overflow-hidden e reticência', () => {
		expect(
			classesSemTruncamento(['text-[14px]', 'line-clamp-3', 'truncate', 'overflow-hidden', 'text-ellipsis', 'font-bold'])
		).toEqual(['text-[14px]', 'font-bold']);
	});
});

describe('iter-08: blocos de co-requisito, transposição e ortogonalidade', () => {
	const colch = (a: string, b: string, mutuo = false, coluna = 0) => ({ a, b, mutuo, coluna });

	it('co-requisito fica imediatamente acima de quem o exige; par mútuo junto', () => {
		const cols = [['A', 'X', 'B', 'Y', 'C', 'Z'], ['P', 'Q', 'R']];
		const r = ordenarComBlocos(cols, [], [colch('B', 'A'), colch('C', 'Z', true)], { transpor: false });
		const col = r[0];
		expect(col.indexOf('B')).toBe(col.indexOf('A') - 1); // co-requisito B logo acima de A
		expect(Math.abs(col.indexOf('C') - col.indexOf('Z'))).toBe(1);
		expect([...col].sort()).toEqual(['A', 'B', 'C', 'X', 'Y', 'Z']);
	});

	it('o baricentro é preservado entre blocos: o bloco {A,B} fica na posição que o baricentro dá à sua média', () => {
		const cols = [['C', 'A', 'B'], ['X', 'Y']];
		const viz = [
			{ de: 'A', para: 'X' },
			{ de: 'B', para: 'X' },
			{ de: 'C', para: 'Y' }
		];
		const puro = ordenarPorBaricentro(cols, viz); // sem blocos
		const r = ordenarComBlocos(cols, viz, [colch('A', 'B', true)], { transpor: false });
		expect(Math.abs(r[0].indexOf('A') - r[0].indexOf('B'))).toBe(1); // par junto
		// C continua antes do bloco, como no baricentro puro
		expect(puro[0].indexOf('C')).toBeLessThan(puro[0].indexOf('A'));
		expect(r[0].indexOf('C')).toBeLessThan(Math.min(r[0].indexOf('A'), r[0].indexOf('B')));
		expect(r[1]).toEqual(puro[1]);
	});

	it('transposição: reduz cruzamentos que o baricentro deixa (3 colunas com par de co-requisito) e nunca piora', () => {
		const cols = [
			['C0_0', 'C0_1', 'C0_2', 'C0_3', 'C0_4'],
			['C1_0', 'C1_1', 'C1_2', 'C1_3'],
			['C2_0', 'C2_1', 'C2_2', 'C2_3']
		];
		const pares = [
			['C0_0', 'C1_2'], ['C0_1', 'C1_0'], ['C0_1', 'C1_2'], ['C0_1', 'C1_3'], ['C0_2', 'C1_2'],
			['C0_3', 'C1_1'], ['C0_3', 'C1_3'], ['C0_4', 'C1_1'], ['C0_4', 'C1_3'], ['C1_0', 'C2_1'],
			['C1_0', 'C2_2'], ['C1_1', 'C2_0'], ['C1_1', 'C2_1'], ['C1_1', 'C2_3'], ['C1_2', 'C2_2'],
			['C1_3', 'C2_1'], ['C1_3', 'C2_2']
		];
		const viz = pares.map(([de, para]) => ({ de, para }));
		const colchetes = [colch('C1_0', 'C1_1', false, 1)];
		const sem = contarCruzamentos(ordenarComBlocos(cols, viz, colchetes, { transpor: false }), viz);
		const com = ordenarComBlocos(cols, viz, colchetes);
		expect(sem).toBe(23);
		expect(contarCruzamentos(com, viz)).toBeLessThan(sem);
		// o par continua adjacente depois da transposição
		expect(Math.abs(com[1].indexOf('C1_0') - com[1].indexOf('C1_1'))).toBe(1);
		expect(com[1].indexOf('C1_0')).toBeLessThan(com[1].indexOf('C1_1')); // co-requisito acima
	});

	/** Toda rota é estritamente ortogonal: cada segmento é horizontal ou vertical. */
	function ortogonal(p: [number, number][]) {
		for (let i = 1; i < p.length; i++) if (p[i][0] !== p[i - 1][0] && p[i][1] !== p[i - 1][1]) return false;
		return true;
	}

	it('toda rota (troncos, ramos, colchetes) é ortogonal e o caminho com pontes só tem L horizontais/verticais', () => {
		let seed = 5;
		const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
		for (let caso = 0; caso < 30; caso++) {
			const caixas = new Map<string, Caixa>();
			const cols = new Map<string, number>();
			const n0 = 2 + Math.floor(rnd() * 4);
			const n1 = 2 + Math.floor(rnd() * 5);
			for (let i = 0; i < n0; i++) {
				caixas.set(`O${i}`, { left: 0, right: 200, top: i * 120 + rnd() * 5, bottom: i * 120 + 70 });
				cols.set(`O${i}`, 0);
			}
			for (let i = 0; i < n1; i++) {
				caixas.set(`D${i}`, { left: 500, right: 700, top: i * 110, bottom: i * 110 + 72 });
				cols.set(`D${i}`, 1);
			}
			const vizinhas = [];
			for (let i = 0; i < n0; i++) for (let j = 0; j < n1; j++) if (rnd() < 0.4) vizinhas.push({ de: `O${i}`, para: `D${j}` });
			const colchetes = n0 > 1 ? [{ a: 'O0', b: 'O1', mutuo: rnd() < 0.5, coluna: 0 }] : [];
			const { rotas } = rotearConexoes(caixas, { vizinhas, colchetes }, cols);
			const verts = verticaisDasRotas(rotas);
			for (const r of rotas) {
				expect(ortogonal(r.pontos)).toBe(true);
				const d = caminhoComPontes(r.pontos, r.aresta.de, verts);
				let px = 0;
				let py = 0;
				for (const m of d.matchAll(/([MLQA])([^MLQA]*)/g)) {
					const n = m[2].trim().split(/[\s,]+/).map(Number);
					if (m[1] === 'M') [px, py] = n;
					else if (m[1] === 'L') {
						expect(n[0] === px || n[1] === py).toBe(true); // nenhum L inclinado
						[px, py] = n;
					} else if (m[1] === 'Q') [px, py] = [n[2], n[3]];
					else [px, py] = [n[5], n[6]];
				}
			}
		}
	});

	it('degrau curto (10 px) mantém um trecho vertical reto: raio do canto ≤ 1/3 do segmento', () => {
		const d = caminhoArredondado([[0, 0], [60, 0], [60, 10], [120, 10]]);
		// sai do 1º canto em (60, 3.3) e chega ao 2º em (60, 6.7): sobra um trecho reto no meio
		expect(d).toContain('Q60,0 60,3.3');
		expect(d).toContain('L60,6.7');
	});

	it('quase-reta (< 1 px de diferença entre saída e chegada) vira horizontal exata, não inclinada', () => {
		const caixas = new Map<string, Caixa>([
			['A', { left: 0, right: 200, top: 0, bottom: 100.7 }],
			['B', { left: 400, right: 600, top: 0, bottom: 100 }]
		]);
		const { rotas } = rotearConexoes(
			caixas,
			{ vizinhas: [{ de: 'A', para: 'B' }] },
			new Map([['A', 0], ['B', 1]])
		);
		const p = rotas[0].pontos;
		expect(p).toHaveLength(2);
		expect(p[0][1]).toBe(p[1][1]);
	});

	it('toco de chegada tem 14 px de comprimento e 10 px de base', () => {
		expect(TOCO_PX).toBe(14);
		expect(TOCO_BASE_PX).toBe(10);
	});
});

describe('iter-09: zona limpa junto às entradas, mais ar, cores do rodapé', () => {
	const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 90 });

	function cenario(n0: number, n1: number, seedIni: number) {
		let seed = seedIni;
		const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
		const caixas = new Map<string, Caixa>();
		const cols = new Map<string, number>();
		for (let i = 0; i < n0; i++) {
			caixas.set(`O${i}`, cx(0, i * 170));
			cols.set(`O${i}`, 0);
		}
		for (let i = 0; i < n1; i++) {
			caixas.set(`D${i}`, cx(1, i * 170));
			cols.set(`D${i}`, 1);
		}
		const vizinhas = [];
		for (let i = 0; i < n0; i++) for (let j = 0; j < n1; j++) if (rnd() < 0.45) vizinhas.push({ de: `O${i}`, para: `D${j}` });
		return { caixas, cols, vizinhas };
	}

	it('nenhuma ponte, ponto de divisão ou vertical a menos de 24 px da ponta de uma seta', () => {
		for (let caso = 0; caso < 25; caso++) {
			const { caixas, cols, vizinhas } = cenario(3 + (caso % 4), 3 + (caso % 5), caso + 1);
			const { rotas, ramificacoes } = rotearConexoes(caixas, { vizinhas }, cols);
			const m = medirZonaLimpa(rotas, ramificacoes);
			expect(m.pontaMaisProxima).toBeGreaterThanOrEqual(MARGEM_ENTRADA);
		}
	});

	it('ponto de divisão e ponte nunca a menos de 16 px quando as portas estão espaçadas', () => {
		const { caixas, cols, vizinhas } = cenario(3, 3, 42);
		const { rotas, ramificacoes } = rotearConexoes(caixas, { vizinhas }, cols);
		expect(medirZonaLimpa(rotas, ramificacoes).pontoPonte).toBeGreaterThanOrEqual(16);
	});

	it('o espaçamento das portas de chegada é 36 px', () => {
		expect(PASSO_PORTA_CHEGADA).toBe(36);
	});

	it('códigos do mesmo rodapé: matizes distintos e ΔL* ≥ 15 (2 e 3 origens, claro e escuro)', () => {
		for (const n of [2, 3]) {
			const pre = Array.from({ length: n }, (_, i) => ({ de: `X${i}`, para: 'D' }));
			const cols = new Map<string, number>([['D', 5], ...pre.map((p, i) => [p.de, i] as [string, number])]);
			for (const escuro of [false, true]) {
				const cor = atribuirCoresDeOrigem([], pre, cols, escuro);
				const idx = pre.map((p) => cor.get(p.de)!);
				const hue = idx.map((i) => i % 6);
				expect(new Set(hue).size).toBe(n);
				const L = idx.map((i) => luminosidadeL(corDaTrilha(i, escuro)));
				for (let a = 0; a < n; a++)
					for (let b = a + 1; b < n; b++) expect(Math.abs(L[a] - L[b])).toBeGreaterThanOrEqual(DELTA_L_MINIMO);
			}
		}
	});

	it('texto do rodapé no escuro: contraste ≥ 7:1 em todas as 12 cores; no claro ≥ 4.5:1', () => {
		for (let i = 0; i < TOTAL_CORES_DE_ORIGEM; i++) {
			expect(contraste(corTextoDaTrilha(i, true), FUNDO_ESCURO)).toBeGreaterThanOrEqual(7);
			expect(contraste(corTextoDaTrilha(i, false), FUNDO_CLARO)).toBeGreaterThanOrEqual(4.5);
		}
	});
});

describe('iter-10: acabamento', () => {
	it('cores: nenhuma repetição entre colunas adjacentes (caso da EE: ENE0067 em S3 e ENE0068 em S4)', () => {
		// 12 origens em 3 colunas vizinhas (4 por coluna), todas com seta para a coluna seguinte
		const cols = new Map<string, number>();
		const pre: { de: string; para: string }[] = [];
		for (let c = 0; c < 3; c++)
			for (let i = 0; i < 4; i++) {
				cols.set(`C${c}_${i}`, c);
				cols.set(`C${c + 1}_${i}`, c + 1);
				pre.push({ de: `C${c}_${i}`, para: `C${c + 1}_${i}` });
			}
		for (const escuro of [false, true]) {
			const cor = atribuirCoresDeOrigem([], pre, cols, escuro);
			for (const [a, ia] of cor)
				for (const [b, ib] of cor) {
					if (a >= b) continue;
					const ca = cols.get(a)!;
					const cb = cols.get(b)!;
					if (Math.abs(ca - cb) <= 1) expect(ia).not.toBe(ib);
				}
		}
	});

	it('conflitantes fortes (mesmo destino): matiz ≥ 40° OU ΔL* ≥ 20 entre eles', () => {
		for (const n of [2, 3]) {
			const pre = Array.from({ length: n }, (_, i) => ({ de: `X${i}`, para: 'D' }));
			const cols = new Map<string, number>([['D', 5], ...pre.map((p, i) => [p.de, i] as [string, number])]);
			for (const escuro of [false, true]) {
				const cor = atribuirCoresDeOrigem([], pre, cols, escuro);
				const idx = pre.map((p) => cor.get(p.de)!);
				for (let a = 0; a < n; a++)
					for (let b = a + 1; b < n; b++) {
						const dh = distanciaDeMatiz(MATIZES_TRILHA[idx[a] % 6], MATIZES_TRILHA[idx[b] % 6]);
						const dL = Math.abs(luminosidadeL(corDaTrilha(idx[a], escuro)) - luminosidadeL(corDaTrilha(idx[b], escuro)));
						expect(dh >= MATIZ_MINIMO || dL >= DELTA_L_FORTE).toBe(true);
					}
			}
		}
	});

	it('rótulo do rodapé: contraste ≥ 7:1 nos dois temas', () => {
		expect(contraste(corRotuloRodape(true), FUNDO_ESCURO)).toBeGreaterThanOrEqual(7);
		expect(contraste(corRotuloRodape(false), FUNDO_CLARO)).toBeGreaterThanOrEqual(7);
	});

	it('tronco a ≥ 12 px da borda de qualquer card da coluna, mesmo mais largo que a origem', () => {
		const caixas = new Map<string, Caixa>([
			['A', { left: 0, right: 200, top: 0, bottom: 90 }],
			['W', { left: 0, right: 240, top: 120, bottom: 210 }], // card mais largo, não é origem nem destino
			['P', { left: 600, right: 800, top: 300, bottom: 390 }]
		]);
		const cols = new Map([['A', 0], ['W', 0], ['P', 1]]);
		const { rotas } = rotearConexoes(caixas, { vizinhas: [{ de: 'A', para: 'P' }] }, cols);
		for (const v of verticaisDasRotas(rotas)) expect(v.x - 240).toBeGreaterThanOrEqual(12);
	});

	it('ponto de divisão e ponte: ≥ 16 px num cenário com portas espaçadas (a ordem das faixas evita a colagem)', () => {
		const cx = (col: number, top: number): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + 90 });
		const caixas = new Map<string, Caixa>();
		const cols = new Map<string, number>();
		for (let i = 0; i < 4; i++) {
			caixas.set(`O${i}`, cx(0, i * 210));
			cols.set(`O${i}`, 0);
			caixas.set(`D${i}`, cx(1, i * 210 + 60));
			cols.set(`D${i}`, 1);
		}
		const vizinhas = [
			{ de: 'O0', para: 'D0' }, { de: 'O0', para: 'D2' },
			{ de: 'O1', para: 'D1' }, { de: 'O2', para: 'D3' }, { de: 'O2', para: 'D1' }
		];
		const { rotas, ramificacoes } = rotearConexoes(caixas, { vizinhas }, cols);
		expect(medirZonaLimpa(rotas, ramificacoes).pontoPonte).toBeGreaterThanOrEqual(16);
	});
});

describe('iter-11: nenhuma sobreposição colinear entre origens; paleta separável', () => {
	it('caso do CC: MAT0025 e CIC0004 na coluna 1, saída de um coincide com a chegada do outro (ciclo)', () => {
		const cx = (col: number, top: number, h = 90): Caixa => ({ left: col * 500, right: col * 500 + 200, top, bottom: top + h });
		const caixas = new Map<string, Caixa>([
			['MAT0025', cx(0, 0)],
			['CIC0004', cx(0, 100)],
			['CIC0090', cx(1, 0)],
			['MAT0026', cx(1, 100)],
			['CIC0229', cx(1, 200)],
			['CIC0231', cx(1, 300)]
		]);
		const cols = new Map([['MAT0025', 0], ['CIC0004', 0], ['CIC0090', 1], ['MAT0026', 1], ['CIC0229', 1], ['CIC0231', 1]]);
		const vizinhas = [
			{ de: 'MAT0025', para: 'MAT0026' },
			{ de: 'CIC0004', para: 'CIC0090' },
			{ de: 'CIC0004', para: 'CIC0229' },
			{ de: 'CIC0004', para: 'CIC0231' }
		];
		const { rotas } = rotearConexoes(caixas, { vizinhas }, cols);
		expect(contarSobreposicoesColineares(rotas)).toBe(0);
	});

	it('propriedade: cenários aleatórios (inclusive linhas alinhadas) têm 0 sobreposições colineares entre origens', () => {
		let seed = 99;
		const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
		for (let caso = 0; caso < 60; caso++) {
			const n0 = 2 + Math.floor(rnd() * 5);
			const n1 = 2 + Math.floor(rnd() * 6);
			const alinhado = caso % 2 === 0; // metade com as duas colunas nas mesmas alturas
			const caixas = new Map<string, Caixa>();
			const cols = new Map<string, number>();
			for (let i = 0; i < n0; i++) {
				caixas.set(`O${i}`, { left: 0, right: 200, top: i * 300, bottom: i * 300 + 90 });
				cols.set(`O${i}`, 0);
			}
			for (let i = 0; i < n1; i++) {
				// cards de destino altos o bastante para as portas (na exportação o card cresce)
				const top = alinhado ? i * 300 : i * 300 + Math.floor(rnd() * 40);
				caixas.set(`D${i}`, { left: 500, right: 700, top, bottom: top + 250 });
				cols.set(`D${i}`, 1);
			}
			const vizinhas = [];
			for (let i = 0; i < n0; i++) for (let j = 0; j < n1; j++) if (rnd() < 0.4) vizinhas.push({ de: `O${i}`, para: `D${j}` });
			const { rotas } = rotearConexoes(caixas, { vizinhas }, cols);
			expect(contarSobreposicoesColineares(rotas)).toBe(0);
		}
	});

	it('paleta: entre conflitantes matiz ≥ 40° e, no escuro, ΔL* ≥ 10 (3 origens da mesma coluna, e 2 em colunas vizinhas)', () => {
		const grupos: [string, number][][] = [
			[['MAT0027', 1], ['CIC0004', 1], ['EST0023', 1]],
			[['MAT0031', 1], ['ENE0067', 2]]
		];
		for (const g of grupos) {
			const cols = new Map<string, number>(g);
			const pre = g.map(([de], i) => ({ de, para: `Z${i}` }));
			pre.forEach((p, i) => cols.set(p.para, 8 + i));
			for (const escuro of [false, true]) {
				const cor = atribuirCoresDeOrigem([], pre, cols, escuro);
				const idx = g.map(([c]) => cor.get(c)!);
				for (let a = 0; a < idx.length; a++)
					for (let b = a + 1; b < idx.length; b++) {
						expect(distanciaDeMatiz(MATIZES_TRILHA[idx[a] % 6], MATIZES_TRILHA[idx[b] % 6])).toBeGreaterThanOrEqual(MATIZ_MINIMO);
						if (escuro) {
							const dL = Math.abs(luminosidadeL(corDaTrilha(idx[a], true)) - luminosidadeL(corDaTrilha(idx[b], true)));
							expect(dL).toBeGreaterThanOrEqual(DELTA_L_ESCURO);
						}
					}
			}
		}
	});
});
