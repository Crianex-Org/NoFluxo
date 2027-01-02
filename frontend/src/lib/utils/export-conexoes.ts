/**
 * Desenho das conexões no PNG exportado ("Com todas as conexões").
 *
 * Desenhar todas as setas (inclusive as que pulam semestres) embolava a imagem.
 * No PNG:
 *  - só as setas entre semestres vizinhos são desenhadas, cada trecho vertical
 *    em uma faixa própria no vão entre as colunas;
 *  - os cards de cada semestre são reordenados (baricentro) para cruzar menos;
 *  - pré-requisitos que pulam semestres viram texto no card ("também requer …").
 * Só afeta a imagem: a tela continua com as setas no hover.
 */

export interface Aresta {
	/** Código do pré-requisito. */
	de: string;
	/** Código da matéria que o exige. */
	para: string;
	/** Tipo da dependência; ausente = pré-requisito. Co-requisitos só são desenhados a partir da iter-02. */
	tipo?: 'pre' | 'co';
}

export interface Caixa {
	left: number;
	right: number;
	top: number;
	bottom: number;
}

export interface Rota {
	aresta: Aresta;
	/** Coluna (índice) de origem — define a cor. */
	coluna: number;
	pontos: [number, number][];
	/** Tipo de traço: pré = contínuo + ponta cheia; co = tracejado + ponta aberta. */
	tipo: 'pre' | 'co';
	/** Colchete pela direita da coluna (co-requisito do mesmo semestre). */
	colchete?: boolean;
	/** Par mútuo (A co B e B co A): uma rota só, com ponta nas duas extremidades. */
	mutuo?: boolean;
}

/** Co-requisito entre cards do MESMO semestre: desenhado como colchete à direita. */
export interface Colchete {
	/** Origem (o co-requisito). */
	a: string;
	/** Quem o exige. */
	b: string;
	mutuo: boolean;
	coluna: number;
}

export interface TextoCo {
	/** Co-requisito de semestre anterior não vizinho: "cursar junto com (ou antes) CÓD". */
	antes: string[];
	/** Co-requisito de semestre posterior: "cursar junto com CÓD (sem. N, depois)". */
	depois: { codigo: string; coluna: number }[];
}

/** Passo mínimo entre faixas (verticais) de um vão (px). */
export const PASSO_FAIXA = 32;
/** Comprimento da ponta da seta (px). */
export const PONTA_PX = 12;
/** Comprimento do toco de chegada do rodapé (px). */
export const TOCO_PX = 14;
/** Base (altura) do toco de chegada do rodapé (px). */
export const TOCO_BASE_PX = 10;
/** Zona limpa junto às entradas: a última vertical fica a pelo menos isto da coluna de destino (px). */
export const MARGEM_ENTRADA = 24;
/** Folga mínima (px) entre trechos paralelos de origens diferentes; abaixo disso contam como colineares. */
export const COLINEAR_FOLGA = 8;
/** Espaçamento mínimo entre portas de um mesmo card = ponta + 4 px. */
export const PASSO_PORTA = PONTA_PX + 4;
/** Margem entre a primeira/última porta e a borda do card (px). */
export const MARGEM_PORTA = 10;
/** Troncos de origens diferentes NUNCA dividem faixa (x) no mesmo vão: toda faixa é de uma origem só. */
export const FOLGA_FAIXA = Infinity;
/** Folga entre verticais de colchete (têm faixas só delas, perto da coluna). */
export const FOLGA_COLCHETE = 8;
/** Espaçamento mínimo entre portas de chegada de um mesmo card (px). */
export const PASSO_PORTA_CHEGADA = 36;
/** Largura mínima de um vão entre colunas (px). */
export const PISO_VAO = 96;
/** Distância entre a ponta de um colchete e a borda do card (px). */
export const FOLGA_PONTA = 3;

/** Altura mínima de um card (só na cópia/quadro) para caber `n` portas. */
export function alturaMinimaDoCard(n: number, passo = PASSO_PORTA): number {
	return n * passo + 20;
}

/**
 * Posições (Y) de `n` portas numa borda: centradas no card, espaçadas de
 * `passo`, dentro da altura útil (margem 10 px). Se não couberem, começam na
 * margem e passam do card — por isso o card cresce antes de medir.
 */
export function posicoesDePortas(
	n: number,
	top: number,
	bottom: number,
	passo = PASSO_PORTA,
	margem = MARGEM_PORTA
): number[] {
	if (n <= 0) return [];
	const centro = (top + bottom) / 2;
	let primeira = centro - ((n - 1) * passo) / 2;
	if (primeira < top + margem) primeira = top + margem;
	return Array.from({ length: n }, (_, k) => primeira + k * passo);
}

/** Chave do tronco de uma aresta: pré = um por origem no vão; co = um por aresta. */
export function chaveDeTronco(a: Aresta): string {
	return a.tipo === 'co' ? `co|${a.de}|${a.para}` : `pre|${a.de}`;
}

/**
 * Quantas portas cada card precisa: na direita, um tronco por origem (pré) ou por
 * aresta (co) mais os colchetes; na esquerda, uma chegada por aresta.
 */
export function contarPortas(
	setas: Aresta[],
	colchetes: Colchete[],
	colunaDe: Map<string, number>
): Map<string, { dir: number; esq: number }> {
	const n = new Map<string, { dir: number; esq: number }>();
	const get = (c: string) => {
		let v = n.get(c);
		if (!v) n.set(c, (v = { dir: 0, esq: 0 }));
		return v;
	};
	const troncos = new Set<string>();
	for (const a of setas) {
		if (!colunaDe.has(a.de) || !colunaDe.has(a.para)) continue;
		const chave = chaveDeTronco(a);
		if (!troncos.has(chave)) {
			troncos.add(chave);
			get(a.de).dir++;
		}
		get(a.para).esq++;
	}
	for (const c of colchetes) {
		get(c.a).dir++;
		get(c.b).dir++;
	}
	return n;
}

/**
 * Cor única de uma rota, sem gradiente: pré-requisito = cor da disciplina de origem
 * (a exportação colore por ORIGEM direta, por legibilidade; antes era por trilha);
 * co-requisito = a cor fixa de co-requisito (nunca a da trilha).
 */
export function corDaRota(
	rota: Rota,
	cores: { origem: (cod: string) => string | undefined; co: string; neutra?: string }
): string {
	if (rota.tipo === 'co') return cores.co;
	return cores.origem(rota.aresta.de) ?? cores.neutra ?? cores.co;
}

/** Largura do traço de pré-requisito (px). */
export const LARGURA_PRE = 3;
/** Largura do traço de co-requisito (px). */
export const LARGURA_CO = 3;
/** Tracejado do co-requisito. */
export const TRACEJADO_CO = '9 5';

/**
 * Estilo do traço de uma rota: pré = contínuo 3 px; co = tracejado 3 px. Não há
 * halo nem interrupção: as linhas se cruzam contínuas.
 */
export function tracoDaRota(
	rota: Rota,
	cores: { origem: (cod: string) => string | undefined; co: string; neutra?: string }
): { cor: string; largura: number; tracejado?: string } {
	const cor = corDaRota(rota, cores);
	return rota.tipo === 'co'
		? { cor, largura: LARGURA_CO, tracejado: TRACEJADO_CO }
		: { cor, largura: LARGURA_PRE };
}

// ─── Cores (contraste ≥ 3:1 contra o fundo) ──────────────────────────────────

/** Cor do rótulo/texto do rodapé do card (contraste ≥ 7:1 com o fundo do tema). */
export function corRotuloRodape(escuro: boolean): string {
	return escuro ? 'hsl(240 6% 84%)' : 'hsl(258 14% 26%)';
}

/** Fundos opacos da exportação (iguais a `screenshot.ts`). */
export const FUNDO_CLARO = '#fcfbfe';
export const FUNDO_ESCURO = '#0a0a0f';

function hslParaRgb(h: number, s: number, l: number): [number, number, number] {
	const sat = s / 100;
	const lum = l / 100;
	const k = (n: number) => (n + h / 30) % 12;
	const a = sat * Math.min(lum, 1 - lum);
	const f = (n: number) => lum - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
	return [f(0) * 255, f(8) * 255, f(4) * 255];
}

function luminancia([r, g, b]: [number, number, number]): number {
	const c = [r, g, b].map((v) => {
		const x = v / 255;
		return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

function parseCor(cor: string): [number, number, number] {
	const hsl = /^hsl\(\s*([\d.]+)\s+([\d.]+)%\s+([\d.]+)%\s*\)$/.exec(cor);
	if (hsl) return hslParaRgb(Number(hsl[1]), Number(hsl[2]), Number(hsl[3]));
	const hex = /^#([0-9a-f]{6})$/i.exec(cor);
	if (hex) {
		const n = parseInt(hex[1], 16);
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}
	throw new Error(`cor não suportada: ${cor}`);
}

/** Razão de contraste WCAG entre duas cores (`hsl(h s% l%)` ou `#rrggbb`). */
export function contraste(a: string, b: string): number {
	const la = luminancia(parseCor(a));
	const lb = luminancia(parseCor(b));
	return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const CONTRASTE_MINIMO = 3.2;

/**
 * Cor de uma trilha: uma só por trilha (sem gradiente). Os matizes são só
 * seis e separáveis (inclusive em deuteranopia), ordenados para que trilhas
 * vizinhas na ordem nunca fiquem verde/laranja nem azul/roxo lado a lado
 * (azul, laranja, roxo, verde-azulado, ocre, magenta). Da sétima trilha em
 * diante repete o matiz numa variante mais escura/clara. A luminosidade é
 * ajustada por tema até o contraste com o fundo passar de 3:1 — no claro
 * escurece, no escuro clareia só até 66% (sem pastel esbranquiçado).
 */
export function corDaTrilha(indice: number, escuro: boolean): string {
	const h = MATIZES_TRILHA[indice % MATIZES_TRILHA.length];
	const variante = Math.floor(indice / MATIZES_TRILHA.length) % 2;
	return corComContraste(h, 72, escuro, variante);
}

/**
 * Variante da cor da trilha para TEXTO (código nas notas "também requer"):
 * contraste ≥ 4.5:1 com o fundo do tema (≥ 7:1 no escuro, onde usa a variante clara);
 * no claro, a escura.
 */
export function corTextoDaTrilha(indice: number, escuro: boolean, minimo = escuro ? 7 : 4.5): string {
	const h = MATIZES_TRILHA[indice % MATIZES_TRILHA.length];
	const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
	let l = escuro ? 66 : 42;
	for (let i = 0; i < 50; i++) {
		const cor = `hsl(${h} 72% ${l}%)`;
		if (contraste(cor, fundo) >= minimo) return cor;
		l = Math.min(95, Math.max(10, l + (escuro ? 1 : -1)));
	}
	return `hsl(${h} 72% ${l}%)`;
}

/** Matizes das trilhas, em ordem de raiz mais antiga. */
export const MATIZES_TRILHA = [220, 30, 275, 175, 50, 320];

function corComContraste(h: number, s: number, escuro: boolean, variante = 0): string {
	const fundo = escuro ? FUNDO_ESCURO : FUNDO_CLARO;
	let l = escuro ? (variante ? 66 : 48) : variante ? 27 : 46;
	for (let i = 0; i < 40; i++) {
		const cor = `hsl(${h} ${s}% ${l}%)`;
		if (contraste(cor, fundo) >= CONTRASTE_MINIMO || (escuro ? l >= 66 : l <= 18)) return cor;
		l += escuro ? 1 : -1;
	}
	return `hsl(${h} ${s}% ${l}%)`;
}

/**
 * Largura de um vão: (faixas de pré-requisito + faixas de colchete + 1) × passo mais a
 * zona limpa junto às entradas (24 px), com piso. O vão depois da última coluna não tem piso (só abriga colchetes).
 */
export function larguraDoVao(
	faixasPre: number,
	faixasColchete: number,
	opcoes: { passo?: number; piso?: number } = {}
): number {
	const { passo = PASSO_FAIXA, piso = PISO_VAO } = opcoes;
	return Math.max(piso, (faixasPre + faixasColchete + 1) * passo + MARGEM_ENTRADA);
}

/** Vão extra depois da última coluna (0 se ela não tem colchete). */
export function larguraDoVaoFinal(faixasColchete: number, passo = PASSO_FAIXA): number {
	return faixasColchete > 0 ? (faixasColchete + 1) * passo : 0;
}

/**
 * Pontos de uma ponta aberta (chevron) com a ponta em (x, y) e direção (dx, dy)
 * apontando para dentro do destino. Desenhada como polyline no SVG, sem marker.
 */
export function pontaAberta(
	x: number,
	y: number,
	dx: number,
	dy: number,
	comprimento = PONTA_PX,
	meiaLargura = 6
): [number, number][] {
	return pontaCheia(x, y, dx, dy, comprimento, meiaLargura);
}

const norm = (c: string) => c.trim().toUpperCase();

/**
 * Cor de uma aresta/seta sem trilha. Concreta por tema: o SVG rasterizado pela
 * exportação não resolve `var(--…)`.
 */
export function corNeutra(escuro: boolean): string {
	return escuro ? 'hsl(240 5% 70%)' : 'hsl(258 12% 36%)';
}

/** Pontos de uma ponta cheia (triângulo) com a ponta em (x, y), direção (dx, dy). */
export function pontaCheia(
	x: number,
	y: number,
	dx: number,
	dy: number,
	comprimento = PONTA_PX,
	meiaLargura = 7
): [number, number][] {
	const n = Math.hypot(dx, dy) || 1;
	const ux = dx / n;
	const uy = dy / n;
	const bx = x - ux * comprimento;
	const by = y - uy * comprimento;
	return [
		[bx - uy * meiaLargura, by + ux * meiaLargura],
		[x, y],
		[bx + uy * meiaLargura, by - ux * meiaLargura]
	];
}

/** Cor FIXA de co-requisito (a mesma para todos), contraste ≥ 4.5:1. Concreta por tema. */
export function corCoRequisito(escuro: boolean): string {
	// cinza-ardósia fixo, fora da paleta de trilhas: o tipo se lê por tracejado + ponta + cor
	return escuro ? 'hsl(220 16% 86%)' : 'hsl(220 18% 32%)';
}

/**
 * Classes de um card cujo estado visual de seleção/hover/cadeia deve sair da cópia
 * exportada (anel, borda de destaque, sombra e esmaecimento). A faixa lateral de
 * status (`border-l-*`) e a superfície ficam.
 */
export function classesSemDestaque(classes: string[]): string[] {
	const destaque = [
		/^(dark:)?ring(-|$)/,
		/^(dark:)?border-(primary|chain-|red-)/,
		/^dark:border-l-chain-/,
		/^dark:border-foreground\/60$/,
		/^(dark:)?shadow-(md|red-|\[)/,
		/^opacity-/,
		/^saturate-/
	];
	const limpas = classes.filter((c) => !destaque.some((r) => r.test(c)));
	for (const c of ['border-border', 'dark:border-foreground/10', 'opacity-100']) {
		if (!limpas.includes(c)) limpas.push(c);
	}
	return limpas;
}

/** Separa as arestas entre semestres vizinhos (setas) e as que pulam semestres (texto). */
export function separarArestas(
	arestas: Aresta[],
	colunaDe: Map<string, number>
): { vizinhas: Aresta[]; longas: Map<string, string[]> } {
	const vizinhas: Aresta[] = [];
	const longas = new Map<string, string[]>();
	const vistas = new Set<string>();
	for (const a of arestas) {
		if ((a.tipo ?? 'pre') !== 'pre') continue; // co-requisito: sem seta nem texto por enquanto
		const de = norm(a.de);
		const para = norm(a.para);
		const cd = colunaDe.get(de);
		const cp = colunaDe.get(para);
		const chave = `${de}>${para}`;
		if (cd === undefined || cp === undefined || cp <= cd || vistas.has(chave)) continue;
		vistas.add(chave);
		if (cp - cd === 1) vizinhas.push({ de, para });
		else longas.set(para, [...(longas.get(para) ?? []), de]);
	}
	return { vizinhas, longas };
}

/**
 * Classifica os co-requisitos (`tipo: 'co'`; de = o co-requisito, para = quem o exige):
 *  - mesmo semestre → colchete pela direita (par mútuo vira um colchete só);
 *  - semestre anterior vizinho → seta tracejada normal pelo vão (`vizinhasCo`);
 *  - semestre anterior não vizinho → texto "cursar junto com (ou antes)";
 *  - semestre posterior → texto "cursar junto com … (sem. N, depois)".
 */
export function separarCoRequisitos(
	arestas: Aresta[],
	colunaDe: Map<string, number>
): { colchetes: Colchete[]; vizinhasCo: Aresta[]; textos: Map<string, TextoCo> } {
	const colchetes: Colchete[] = [];
	const vizinhasCo: Aresta[] = [];
	const textos = new Map<string, TextoCo>();
	const vistas = new Set<string>();
	const texto = (para: string) => {
		let t = textos.get(para);
		if (!t) textos.set(para, (t = { antes: [], depois: [] }));
		return t;
	};
	for (const a of arestas) {
		if (a.tipo !== 'co') continue;
		const de = norm(a.de);
		const para = norm(a.para);
		const cd = colunaDe.get(de);
		const cp = colunaDe.get(para);
		const chave = `${de}>${para}`;
		if (cd === undefined || cp === undefined || de === para || vistas.has(chave)) continue;
		vistas.add(chave);
		if (cd === cp) {
			const par = colchetes.find((c) => c.a === para && c.b === de);
			if (par) par.mutuo = true;
			else colchetes.push({ a: de, b: para, mutuo: false, coluna: cd });
		} else if (cd < cp) {
			if (cp - cd === 1) vizinhasCo.push({ de, para, tipo: 'co' });
			else texto(para).antes.push(de);
		} else {
			texto(para).depois.push({ codigo: de, coluna: cd });
		}
	}
	return { colchetes, vizinhasCo, textos };
}

/**
 * Reordena os códigos de cada coluna pela posição média dos vizinhos
 * (heurística do baricentro, varrendo para frente e para trás). Cards sem
 * vizinhos mantêm a posição relativa original.
 */
export function ordenarPorBaricentro(
	colunas: string[][],
	vizinhas: Aresta[],
	varreduras = 6
): string[][] {
	let ordem = colunas.map((c) => c.map(norm));
	const pre = new Map<string, string[]>();
	const dep = new Map<string, string[]>();
	for (const { de, para } of vizinhas) {
		pre.set(para, [...(pre.get(para) ?? []), de]);
		dep.set(de, [...(dep.get(de) ?? []), para]);
	}
	for (let v = 0; v < varreduras; v++) {
		const vizinhosDe = v % 2 === 0 ? pre : dep;
		const indice = new Map<string, number>();
		ordem.forEach((col) => col.forEach((cod, i) => indice.set(cod, i)));
		ordem = ordem.map((col) => {
			const chave = col.map((cod, i) => {
				const ns = (vizinhosDe.get(cod) ?? [])
					.map((n) => indice.get(n))
					.filter((x): x is number => x !== undefined);
				return { cod, i, k: ns.length ? ns.reduce((s, x) => s + x, 0) / ns.length : i };
			});
			chave.sort((a, b) => a.k - b.k || a.i - b.i);
			return chave.map((c) => c.cod);
		});
	}
	return ordem;
}

/**
 * Ordem dos cards por BLOCOS: co-requisitos do mesmo semestre ficam juntos
 * (o co-requisito imediatamente acima de quem o exige; par mútuo lado a lado),
 * o baricentro ordena os blocos pela posição média dos membros e, por fim,
 * passadas de transposição trocam blocos vizinhos da coluna enquanto reduzirem
 * os cruzamentos entre colunas vizinhas. Assim o colchete do co-requisito fica curto.
 */
export function ordenarComBlocos(
	colunas: string[][],
	vizinhas: Aresta[],
	colchetes: Colchete[],
	opcoes: { varreduras?: number; cruzamentos?: Aresta[]; transpor?: boolean } = {}
): string[][] {
	const { varreduras = 6, cruzamentos = vizinhas, transpor = true } = opcoes;
	const base =
		varreduras > 0 ? ordenarPorBaricentro(colunas, vizinhas, varreduras) : colunas.map((c) => c.map(norm));
	const blocosPorColuna: string[][][] = base.map((col, ci) => {
		const idx = new Map(col.map((c, i) => [c, i]));
		// componentes ligados por colchetes desta coluna
		const pai = new Map(col.map((c) => [c, c]));
		const raiz = (c: string): string => (pai.get(c) === c ? c : raiz(pai.get(c)!));
		const dirigidas: [string, string][] = [];
		for (const c of colchetes) {
			const a = norm(c.a);
			const b = norm(c.b);
			if (!idx.has(a) || !idx.has(b)) continue;
			pai.set(raiz(a), raiz(b));
			if (!c.mutuo) dirigidas.push([a, b]); // a (co-requisito) acima de b (quem o exige)
		}
		const grupos = new Map<string, string[]>();
		for (const c of col) {
			const r = raiz(c);
			grupos.set(r, [...(grupos.get(r) ?? []), c]);
		}
		const blocos = [...grupos.values()].map((membros) => {
			// ordem interna: topológica pelas setas a→b, desempate pela posição original
			const resto = new Set(membros);
			const dentro: string[] = [];
			while (resto.size) {
				const livres = [...resto]
					.filter((m) => !dirigidas.some(([a, b]) => b === m && resto.has(a) && a !== m))
					.sort((p, q) => idx.get(p)! - idx.get(q)!);
				const escolhido = livres[0] ?? [...resto].sort((p, q) => idx.get(p)! - idx.get(q)!)[0];
				resto.delete(escolhido);
				dentro.push(escolhido);
			}
			const media = dentro.reduce((s, c) => s + idx.get(c)!, 0) / dentro.length;
			return { dentro, media, primeiro: Math.min(...dentro.map((c) => idx.get(c)!)) };
		});
		blocos.sort((p, q) => p.media - q.media || p.primeiro - q.primeiro);
		return blocos.map((b) => b.dentro);
	});
	const achatar = () => blocosPorColuna.map((bl) => bl.flat());
	if (transpor) {
		let atual = contarCruzamentos(achatar(), cruzamentos);
		for (let passada = 0; passada < 6 && atual > 0; passada++) {
			let melhorou = false;
			for (const bl of blocosPorColuna)
				for (let i = 0; i + 1 < bl.length; i++) {
					[bl[i], bl[i + 1]] = [bl[i + 1], bl[i]];
					const t = contarCruzamentos(achatar(), cruzamentos);
					if (t < atual) {
						atual = t;
						melhorou = true;
					} else [bl[i], bl[i + 1]] = [bl[i + 1], bl[i]];
				}
			if (!melhorou) break;
		}
	}
	return achatar();
}

/** Cruzamentos entre arestas de vizinhos para uma ordem (métrica usada nos testes). */
export function contarCruzamentos(colunas: string[][], vizinhas: Aresta[]): number {
	const pos = new Map<string, [number, number]>();
	colunas.forEach((col, ci) => col.forEach((cod, ri) => pos.set(norm(cod), [ci, ri])));
	const as = vizinhas.map((a) => [pos.get(a.de), pos.get(a.para)]).filter(([x, y]) => x && y) as [
		[number, number],
		[number, number]
	][];
	let n = 0;
	for (let i = 0; i < as.length; i++)
		for (let j = i + 1; j < as.length; j++) {
			if (as[i][0][0] !== as[j][0][0]) continue;
			if ((as[i][0][1] - as[j][0][1]) * (as[i][1][1] - as[j][1][1]) < 0) n++;
		}
	return n;
}

export interface FaixasDoVao {
	pre: number;
	colchete: number;
}

interface SegSeta {
	aresta: Aresta;
	coluna: number;
	ys: number;
	yt: number;
	xs: number;
	xt: number;
	reta: boolean;
	tronco: Tronco;
	/**
	 * Seta longa (pula semestres), em duas partes: `saida` = do card de origem até o
	 * corredor (yt = Y do corredor); `entrada` = do corredor até o card de destino.
	 */
	parte?: 'saida' | 'entrada';
}
/** Uma origem num vão: UMA porta de saída e UMA vertical que serve a todos os destinos. */
interface Tronco {
	chave: string;
	de: string;
	coluna: number;
	/** Centro (Y) do card de origem. */
	oy: number;
	/** Tronco de chegada de setas longas: sai do corredor, sem porta no card. */
	corredor?: boolean;
	ys: number;
	arestas: SegSeta[];
	lo: number;
	hi: number;
	faixa?: number;
}
interface SegColchete {
	c: Colchete;
	ya: number;
	yb: number;
	ra: number;
	rb: number;
	faixa?: number;
}

export interface Ramificacao {
	x: number;
	y: number;
	/** Origem do tronco (define a cor do ponto). */
	de: string;
	tipo: 'pre' | 'co';
}

const dentro = (y: number, a: number, b: number) =>
	y > Math.min(a, b) + 0.5 && y < Math.max(a, b) - 0.5;

/**
 * Atribui faixas (índices de x) a itens com intervalo de Y. Itens cujos
 * intervalos (com `folga`) se tocam nunca dividem faixa; `antes(a, b)` força a
 * faixa de a menor que a de b. A ordem (mais perto da origem primeiro) minimiza
 * `cruzam(a, b)` = cruzamentos se a ficar à frente de b: inserção pareada e,
 * depois, trocas adjacentes enquanto reduzirem o total (sem violar `antes`).
 * Com `otimizar: false` a ordem é só a do `desempate`.
 */
function atribuirFaixas<T extends { faixa?: number }>(
	itens: T[],
	intervalo: (t: T) => [number, number],
	cruzam: (a: T, b: T) => number,
	opcoes: {
		folga: number;
		antes?: (a: T, b: T) => boolean;
		desempate?: (a: T, b: T) => number;
		otimizar?: boolean;
	}
): number {
	const n = itens.length;
	if (!n) return 0;
	const { folga, antes = () => false, desempate = () => 0, otimizar = true } = opcoes;
	// ordenação topológica estável respeitando `antes`
	const topologica = (ordem: T[]): T[] => {
		const resto = new Set(ordem);
		const topo: T[] = [];
		while (resto.size) {
			const pronto = ordem.find(
				(t) => resto.has(t) && ![...resto].some((o) => o !== t && antes(o, t) && !antes(t, o))
			);
			const escolhido = pronto ?? ordem.find((t) => resto.has(t))!;
			resto.delete(escolhido);
			topo.push(escolhido);
		}
		return topo;
	};
	const total = (o: T[]) => {
		let c = 0;
		for (let i = 0; i < o.length; i++) for (let j = i + 1; j < o.length; j++) c += cruzam(o[i], o[j]);
		return c;
	};
	// trocas adjacentes enquanto reduzirem o total de cruzamentos (sem violar `antes`)
	const escalar = (inicial: T[]): T[] => {
		let topo = inicial;
		let atual = total(topo);
		for (let volta = 0; volta < n * n; volta++) {
			let melhorou = false;
			for (let i = 0; i + 1 < topo.length; i++) {
				if (antes(topo[i], topo[i + 1]) && !antes(topo[i + 1], topo[i])) continue;
				const troca = [...topo];
				[troca[i], troca[i + 1]] = [troca[i + 1], troca[i]];
				const t = total(troca);
				if (t < atual) {
					topo = troca;
					atual = t;
					melhorou = true;
				}
			}
			if (!melhorou) break;
		}
		return topo;
	};
	const ingenua = topologica([...itens].sort((a, b) => desempate(a, b)));
	let topo = ingenua;
	if (otimizar) {
		// candidatos: inserção pareada por cruzamentos e a ordem ingênua, cada um refinado por trocas;
		// vale o de menor total (nunca pior que a ordem ingênua)
		const insercao: T[] = [];
		const prefere = (a: T, b: T) => {
			const d = cruzam(a, b) - cruzam(b, a);
			return d < 0 || (d === 0 && desempate(a, b) < 0);
		};
		for (const it of itens) {
			let i = insercao.length;
			while (i > 0 && prefere(it, insercao[i - 1])) i--;
			insercao.splice(i, 0, it);
		}
		const candidatos = [escalar(topologica(insercao)), escalar(ingenua)];
		topo = candidatos.reduce((m, c) => (total(c) < total(m) ? c : m));
	}
	const toca = (a: T, b: T) => {
		const [la, ha] = intervalo(a);
		const [lb, hb] = intervalo(b);
		return lb < ha + folga && la < hb + folga;
	};
	let max = -1;
	topo.forEach((it, i) => {
		let f = 0;
		for (let j = 0; j < i; j++) {
			const o = topo[j];
			if (toca(it, o) || antes(o, it)) f = Math.max(f, (o.faixa ?? 0) + 1);
		}
		it.faixa = f;
		max = Math.max(max, f);
	});
	return max + 1;
}

/** Y dos pontos de divisão (ponto cheio) de um tronco: onde um ramo sai pelo meio dele. */
function pontosDeDivisao(t: Tronco): number[] {
	if (t.arestas.length < 2) return [];
	return [t.ys, ...t.arestas.map((e) => e.yt)].filter((y) => y > t.lo + 0.5 && y < t.hi - 0.5);
}

/**
 * Cruzamentos entre trechos horizontais e verticais de ORIGENS diferentes em
 * rotas já calculadas (métrica dos testes de ordem das faixas).
 */
export function contarCruzamentosDeRotas(rotas: Rota[]): number {
	// o tronco é compartilhado pelas arestas de uma origem: cada segmento conta uma vez
	const porOrigem = new Map<string, { v: Map<string, [number, number, number]>; h: Map<string, [number, number, number]> }>();
	for (const r of rotas) {
		let o = porOrigem.get(r.aresta.de);
		if (!o) porOrigem.set(r.aresta.de, (o = { v: new Map(), h: new Map() }));
		for (let i = 1; i < r.pontos.length; i++) {
			const [x0, y0] = r.pontos[i - 1];
			const [x1, y1] = r.pontos[i];
			if (x0 === x1 && y0 !== y1) {
				const seg: [number, number, number] = [x0, Math.min(y0, y1), Math.max(y0, y1)];
				o.v.set(seg.join(), seg);
			}
			if (y0 === y1 && x0 !== x1) {
				const seg: [number, number, number] = [y0, Math.min(x0, x1), Math.max(x0, x1)];
				o.h.set(seg.join(), seg);
			}
		}
	}
	const segs = [...porOrigem].map(([de, o]) => ({ de, v: [...o.v.values()], h: [...o.h.values()] }));
	let n = 0;
	for (const a of segs)
		for (const b of segs) {
			if (a === b || a.de === b.de) continue;
			for (const [y, xa, xb] of a.h)
				for (const [x, ya, yb] of b.v) if (x > xa + 0.5 && x < xb - 0.5 && y > ya + 0.5 && y < yb - 0.5) n++;
		}
	return n;
}

/**
 * Rotas ortogonais das conexões:
 *  - tronco por origem: cada origem tem UMA porta de saída e UMA vertical (tronco)
 *    por vão, que vai do Y da porta ao Y extremo das chegadas; de cada ponto do
 *    tronco sai um ramo horizontal até a porta de chegada própria de cada destino.
 *    Pontos de ramificação que não são extremidade vêm em `ramificacoes` (ponto cheio).
 *    Arestas de origens diferentes nunca compartilham trecho; as de uma origem
 *    compartilham só o tronco (cada `Rota` traz o caminho completo da aresta);
 *  - portas: saídas/colchetes na borda direita (espaçamento ≥ 16), chegadas na
 *    esquerda (espaçamento ≥ 24), centradas e ordenadas pelo Y da outra ponta;
 *  - faixas: troncos de origens diferentes só dividem x se seus intervalos de Y
 *    estiverem a ≥ 48 px; as de colchete ficam perto da coluna; a ordem
 *    minimiza cruzamentos;
 *  - a ponta termina 3 px antes da borda do card; a saída de um tronco e a
 *    chegada de outro na mesma altura nunca se sobrepõem.
 * Devolve também quantas faixas cada vão usou (para a largura do vão).
 */
export function rotearConexoes(
	caixas: Map<string, Caixa>,
	entrada: { vizinhas: Aresta[]; colchetes?: Colchete[]; longas?: Aresta[] },
	colunaDe: Map<string, number>,
	opcoes: { otimizar?: boolean } = {}
): { rotas: Rota[]; faixas: Map<number, FaixasDoVao>; ramificacoes: Ramificacao[] } {
	const { otimizar = true } = opcoes;
	const centro = (c: Caixa) => (c.top + c.bottom) / 2;

	// limites das colunas (vãos só com colchetes e setas longas)
	const direitaDaColuna = new Map<number, number>();
	const esquerdaDaColuna = new Map<number, number>();
	for (const [cod, cx] of caixas) {
		const ci = colunaDe.get(cod);
		if (ci === undefined) continue;
		direitaDaColuna.set(ci, Math.max(direitaDaColuna.get(ci) ?? -Infinity, cx.right));
		esquerdaDaColuna.set(ci, Math.min(esquerdaDaColuna.get(ci) ?? Infinity, cx.left));
	}

	type Item = { tipo: 'tronco' | 'colchete' | 'chegada'; i: number; outroY: number; cod: string };
	const direita = new Map<string, Item[]>();
	const esquerda = new Map<string, Item[]>();
	const push = (m: Map<string, Item[]>, cod: string, it: Item) => {
		const l = m.get(cod);
		if (l) l.push(it);
		else m.set(cod, [it]);
	};

	const setas: SegSeta[] = [];
	const troncos: Tronco[] = [];
	const porChave = new Map<string, Tronco>();
	for (const a of entrada.vizinhas) {
		const s = caixas.get(a.de);
		const t = caixas.get(a.para);
		const coluna = colunaDe.get(a.de);
		if (!s || !t || coluna === undefined) continue;
		const chave = chaveDeTronco(a);
		let tr = porChave.get(chave);
		if (!tr) {
			tr = { chave, de: a.de, coluna, oy: centro(s), ys: 0, arestas: [], lo: 0, hi: 0 };
			porChave.set(chave, tr);
			troncos.push(tr);
		}
		const seg: SegSeta = {
			aresta: a,
			coluna,
			ys: 0,
			yt: 0,
			xs: s.right,
			xt: t.left - FOLGA_PONTA,
			reta: false,
			tronco: tr
		};
		tr.arestas.push(seg);
		setas.push(seg);
		push(esquerda, a.para, { tipo: 'chegada', i: setas.length - 1, outroY: centro(s), cod: a.de });
	}
	// setas longas: saem pelo tronco da origem (vão da origem), atravessam as colunas do
	// meio por um corredor livre de cards e descem por um tronco "de corredor" no vão
	// antes do destino — um corredor por origem e coluna de destino
	const corredores = corredoresDasLongas(entrada.longas ?? [], caixas, colunaDe);
	for (const a of entrada.longas ?? []) {
		const s = caixas.get(a.de);
		const t = caixas.get(a.para);
		const cd = colunaDe.get(a.de);
		const cp = colunaDe.get(a.para);
		const yc = corredores.get(`${a.de}|${cp}`);
		if (!s || !t || cd === undefined || cp === undefined || cp - cd < 2 || yc === undefined) continue;
		const chave = chaveDeTronco(a);
		let tr = porChave.get(chave);
		if (!tr) {
			tr = { chave, de: a.de, coluna: cd, oy: centro(s), ys: 0, arestas: [], lo: 0, hi: 0 };
			porChave.set(chave, tr);
			troncos.push(tr);
		}
		const saida: SegSeta = {
			aresta: a,
			coluna: cd,
			ys: 0,
			yt: yc,
			xs: s.right,
			xt: (esquerdaDaColuna.get(cd + 1) ?? s.right + PISO_VAO) - FOLGA_PONTA,
			reta: false,
			tronco: tr,
			parte: 'saida'
		};
		tr.arestas.push(saida);
		setas.push(saida);

		const chaveC = `corredor|${a.de}|${cp}`;
		let tc = porChave.get(chaveC);
		if (!tc) {
			tc = { chave: chaveC, de: a.de, coluna: cp - 1, oy: yc, ys: yc, arestas: [], lo: 0, hi: 0, corredor: true };
			porChave.set(chaveC, tc);
			troncos.push(tc);
		}
		const chegada: SegSeta = {
			aresta: a,
			coluna: cp - 1,
			ys: yc,
			yt: 0,
			xs: direitaDaColuna.get(cp - 1) ?? t.left - PISO_VAO,
			xt: t.left - FOLGA_PONTA,
			reta: false,
			tronco: tc,
			parte: 'entrada'
		};
		tc.arestas.push(chegada);
		setas.push(chegada);
		push(esquerda, a.para, { tipo: 'chegada', i: setas.length - 1, outroY: yc, cod: a.de });
	}

	troncos.forEach((tr, i) => {
		if (tr.corredor) return; // sem porta no card: nasce no corredor
		const ys = tr.arestas.map((e) =>
			e.parte === 'saida' ? e.yt : centro(caixas.get(e.aresta.para)!)
		);
		const media = ys.reduce((p, q) => p + q, 0) / ys.length;
		push(direita, tr.de, { tipo: 'tronco', i, outroY: media, cod: tr.arestas[0].aresta.para });
	});
	const colchetes: SegColchete[] = [];
	for (const c of entrada.colchetes ?? []) {
		const ca = caixas.get(c.a);
		const cb = caixas.get(c.b);
		if (!ca || !cb) continue;
		const i = colchetes.length;
		colchetes.push({ c, ya: 0, yb: 0, ra: ca.right, rb: cb.right });
		push(direita, c.a, { tipo: 'colchete', i, outroY: centro(cb), cod: c.b });
		push(direita, c.b, { tipo: 'colchete', i: -(i + 1), outroY: centro(ca), cod: c.a });
	}

	// portas: ordem pelo Y da outra ponta (mais alto em cima), centradas no card
	const ordena = (l: Item[]) =>
		l.sort((p, q) => p.outroY - q.outroY || p.cod.localeCompare(q.cod) || p.i - q.i);
	for (const [cod, lista] of direita) {
		const cx = caixas.get(cod)!;
		const ys = posicoesDePortas(lista.length, cx.top, cx.bottom, PASSO_PORTA);
		ordena(lista).forEach((it, k) => {
			if (it.tipo === 'tronco') troncos[it.i].ys = ys[k];
			else if (it.i >= 0) colchetes[it.i].ya = ys[k];
			else colchetes[-it.i - 1].yb = ys[k];
		});
	}
	for (const [cod, lista] of esquerda) {
		const cx = caixas.get(cod)!;
		const ys = posicoesDePortas(lista.length, cx.top, cx.bottom, PASSO_PORTA_CHEGADA);
		ordena(lista).forEach((it, k) => {
			setas[it.i].yt = ys[k];
		});
	}
	// dessincroniza: a saída (stub) de um tronco na mesma altura da chegada (ramo) de OUTRO
	// tronco do mesmo vão corre sobre ela (trecho colinear entre origens). Quando as duas
	// coincidem em ciclo, nenhuma ordem de faixas resolve: desloca a porta de saída um pouco.
	for (const tr of troncos) {
		if (tr.corredor) continue; // Y fixo do corredor
		if (tr.arestas.some((e) => Math.abs(e.yt - tr.ys) < 1)) continue; // reta: a saída acompanha a chegada
		const conflita = (y: number) =>
			setas.some((e) => e.tronco !== tr && e.coluna === tr.coluna && Math.abs(e.yt - y) < COLINEAR_FOLGA);
		if (!conflita(tr.ys)) continue;
		const cx = caixas.get(tr.de)!;
		const outras = [
			...troncos.filter((o) => o !== tr && o.de === tr.de).map((o) => o.ys),
			...colchetes.flatMap((c) => [...(c.c.a === tr.de ? [c.ya] : []), ...(c.c.b === tr.de ? [c.yb] : [])])
		];
		for (const delta of [10, -10, 16, -16, 22, -22]) {
			const y = tr.ys + delta;
			if (y < cx.top + 6 || y > cx.bottom - 6) continue;
			if (conflita(y) || outras.some((o) => Math.abs(o - y) < 14)) continue;
			tr.ys = y;
			break;
		}
	}
	for (const tr of troncos) {
		for (const e of tr.arestas) {
			e.ys = tr.ys;
			e.reta = Math.abs(e.ys - e.yt) < 1;
			// reta de verdade: horizontal exata, nunca levemente inclinada (a saída de uma
			// seta longa mantém o Y do corredor; quem se alinha é a porta)
			if (e.reta && e.parte !== 'saida') e.yt = e.ys;
		}
		const ys = [tr.ys, ...tr.arestas.map((e) => e.yt)];
		tr.lo = Math.min(...ys);
		tr.hi = Math.max(...ys);
	}

	const troncosPorVao = new Map<number, Tronco[]>();
	for (const tr of troncos) troncosPorVao.set(tr.coluna, [...(troncosPorVao.get(tr.coluna) ?? []), tr]);
	const colchetesPorVao = new Map<number, SegColchete[]>();
	for (const c of colchetes) {
		colchetesPorVao.set(c.c.coluna, [...(colchetesPorVao.get(c.c.coluna) ?? []), c]);
	}

	const rotas: Rota[] = [];
	/** Partes das setas longas, juntadas numa rota só no fim. */
	const partes = new Map<string, { aresta: Aresta; coluna: number; saida?: [number, number][]; entrada?: [number, number][] }>();
	const ramificacoes: Ramificacao[] = [];
	const faixas = new Map<number, FaixasDoVao>();
	const vaos = new Set([...troncosPorVao.keys(), ...colchetesPorVao.keys()]);
	for (const vao of [...vaos].sort((a, b) => a - b)) {
		const trs = troncosPorVao.get(vao) ?? [];
		const cols = colchetesPorVao.get(vao) ?? [];
		const comFaixa = trs.filter((t) => t.arestas.some((e) => !e.reta));

		const nPre = atribuirFaixas(
			comFaixa,
			(t) => [t.lo, t.hi],
			// a (faixa mais perto da origem): a saída de b passa pela vertical de a e
			// cada ramo de a passa pela vertical de b
			(a, b) => {
				// cada cruzamento custa 1; custa +12 se cair a menos de 16 px de um ponto de divisão
				// da vertical atravessada (o ponto e a ponte ficariam colados)
				const perto = (t: Tronco, y: number) => pontosDeDivisao(t).some((d) => Math.abs(d - y) < 16);
				let c = 0;
				if (dentro(b.ys, a.lo, a.hi)) c += 1 + (perto(a, b.ys) ? 12 : 0);
				for (const e of a.arestas) if (dentro(e.yt, b.lo, b.hi)) c += 1 + (perto(b, e.yt) ? 12 : 0);
				return c;
			},
			{
				folga: FOLGA_FAIXA,
				// saída de a na mesma altura da chegada de um ramo de b: a vertical de a fica antes
				antes: (a, b) => b.arestas.some((e) => Math.abs(a.ys - e.yt) < 6),
				desempate: (a, b) => a.oy - b.oy || a.de.localeCompare(b.de) || a.chave.localeCompare(b.chave),
				otimizar
			}
		);
		const nCol = atribuirFaixas(
			cols,
			(s) => [Math.min(s.ya, s.yb), Math.max(s.ya, s.yb)],
			// os dois trechos horizontais de b passam pela vertical de a
			(a, b) => (dentro(b.ya, a.ya, a.yb) ? 1 : 0) + (dentro(b.yb, a.ya, a.yb) ? 1 : 0),
			{ folga: FOLGA_COLCHETE, otimizar }
		);
		faixas.set(vao, { pre: nPre, colchete: nCol });

		// as faixas ficam além da borda direita de QUALQUER card da coluna (não só das origens)
		// e antes da borda esquerda de qualquer card da coluna seguinte
		const x0 = Math.max(
			...trs.flatMap((t) => t.arestas.map((e) => e.xs)),
			...cols.flatMap((s) => [s.ra, s.rb]),
			direitaDaColuna.get(vao) ?? 0
		);
		const x1 = trs.length
			? Math.min(
					...trs.flatMap((t) => t.arestas.map((e) => e.xt + FOLGA_PONTA)),
					esquerdaDaColuna.get(vao + 1) ?? Infinity
				)
			: (esquerdaDaColuna.get(vao + 1) ?? x0 + larguraDoVaoFinal(nCol));
		const total = nPre + nCol;
		// zona limpa: nenhuma vertical (nem ponte ou ponto de divisão) a menos de 24 px da ponta
		const fim = trs.length ? x1 - MARGEM_ENTRADA : x1;
		const xFaixa = (i: number) => x0 + ((fim - x0) * (i + 1)) / (total + 1);

		for (const t of trs) {
			const x = t.faixa === undefined ? undefined : xFaixa(nCol + t.faixa);
			for (const e of t.arestas) {
				if (e.parte) {
					const k = `${e.aresta.de}>${e.aresta.para}`;
					const p = partes.get(k) ?? { aresta: e.aresta, coluna: e.coluna };
					if (e.parte === 'saida') {
						p.coluna = e.coluna;
						p.saida =
							e.reta || x === undefined
								? [[e.xs, e.ys]]
								: [
										[e.xs, e.ys],
										[x, e.ys],
										[x, e.yt]
									];
					} else {
						p.entrada =
							e.reta || x === undefined
								? [[e.xt, e.yt]]
								: [
										[x, e.ys],
										[x, e.yt],
										[e.xt, e.yt]
									];
					}
					partes.set(k, p);
					continue;
				}
				const pontos: [number, number][] =
					e.reta || x === undefined
						? [
								[e.xs, e.ys],
								[e.xt, e.yt]
							]
						: [
								[e.xs, e.ys],
								[x, e.ys],
								[x, e.yt],
								[e.xt, e.yt]
							];
				rotas.push({ aresta: e.aresta, coluna: e.coluna, pontos, tipo: e.aresta.tipo ?? 'pre' });
			}
			// pontos de ramificação (ponto cheio): onde a linha se divide
			if (x !== undefined && t.arestas.length >= 2) {
				const marca = (y: number) =>
					ramificacoes.push({ x, y, de: t.de, tipo: t.arestas[0].aresta.tipo ?? 'pre' });
				const direcoes = 1 + (t.arestas.some((e) => e.reta) ? 1 : 0) + (t.lo < t.ys - 0.5 ? 1 : 0) + (t.hi > t.ys + 0.5 ? 1 : 0);
				if (direcoes >= 3) marca(t.ys);
				for (const e of t.arestas) if (!e.reta && e.yt > t.lo + 0.5 && e.yt < t.hi - 0.5) marca(e.yt);
			}
		}
		for (const s of cols) {
			const x = xFaixa(s.faixa!);
			const ini = s.ra + (s.c.mutuo ? FOLGA_PONTA : 0);
			rotas.push({
				aresta: { de: s.c.a, para: s.c.b, tipo: 'co' },
				coluna: s.c.coluna,
				pontos: [
					[ini, s.ya],
					[x, s.ya],
					[x, s.yb],
					[s.rb + FOLGA_PONTA, s.yb]
				],
				tipo: 'co',
				colchete: true,
				mutuo: s.c.mutuo
			});
		}
	}
	for (const p of partes.values()) {
		if (!p.saida || !p.entrada) continue;
		const pontos = [...p.saida];
		const [, yUltimo] = pontos[pontos.length - 1];
		const [xe, ye] = p.entrada[0];
		// corredor: a horizontal segue no mesmo Y (a entrada reta herda o Y da saída)
		if (Math.abs(ye - yUltimo) >= 1) pontos.push([xe, yUltimo]);
		pontos.push(...p.entrada.map(([px, py], i) => [px, i === 0 && Math.abs(py - yUltimo) < 1 ? yUltimo : py] as [number, number]));
		rotas.push({ aresta: p.aresta, coluna: p.coluna, pontos: semColineares(pontos), tipo: 'pre' });
	}
	return { rotas, faixas, ramificacoes };
}

/** Remove pontos repetidos e intermediários colineares (horizontal/vertical). */
function semColineares(pontos: [number, number][]): [number, number][] {
	const out: [number, number][] = [];
	for (const p of pontos) {
		const ult = out[out.length - 1];
		if (ult && Math.abs(ult[0] - p[0]) < 0.01 && Math.abs(ult[1] - p[1]) < 0.01) continue;
		if (out.length >= 2) {
			const a = out[out.length - 2];
			const b = out[out.length - 1];
			const hor = Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - p[1]) < 0.01;
			const ver = Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - p[0]) < 0.01;
			if (hor || ver) out.pop();
		}
		out.push(p);
	}
	return out;
}

/** Folga (px) entre o corredor de uma seta longa e a borda de um card. */
export const FOLGA_CORREDOR = 8;
/** Distância mínima (px) entre dois corredores que atravessam as mesmas colunas. */
export const PASSO_CORREDOR = 8;

/**
 * Y do corredor de cada grupo de setas longas (`origem|coluna de destino`): uma
 * horizontal que atravessa as colunas do meio sem tocar card nenhum (folga de
 * `FOLGA_CORREDOR`), o mais perto possível da média entre origem e destino, e sem
 * correr junto de outro corredor nas mesmas colunas. Sem vão livre, passa abaixo
 * de todos os cards.
 */
export function corredoresDasLongas(
	longas: Aresta[],
	caixas: Map<string, Caixa>,
	colunaDe: Map<string, number>
): Map<string, number> {
	const out = new Map<string, number>();
	const ocupadoPorColuna = new Map<number, [number, number][]>();
	let topo = Infinity;
	let fundo = -Infinity;
	for (const [cod, cx] of caixas) {
		const ci = colunaDe.get(cod);
		if (ci === undefined) continue;
		const l = ocupadoPorColuna.get(ci) ?? [];
		l.push([cx.top - FOLGA_CORREDOR, cx.bottom + FOLGA_CORREDOR]);
		ocupadoPorColuna.set(ci, l);
		topo = Math.min(topo, cx.top);
		fundo = Math.max(fundo, cx.bottom);
	}
	if (!Number.isFinite(topo)) return out;

	// grupos, dos mais curtos aos mais longos (os curtos ficam com os corredores mais diretos)
	const grupos = new Map<string, { de: string; cd: number; cp: number; ys: number[] }>();
	for (const a of longas) {
		const cd = colunaDe.get(a.de);
		const cp = colunaDe.get(a.para);
		const s = caixas.get(a.de);
		const t = caixas.get(a.para);
		if (cd === undefined || cp === undefined || !s || !t || cp - cd < 2) continue;
		const k = `${a.de}|${cp}`;
		const g = grupos.get(k) ?? { de: a.de, cd, cp, ys: [(s.top + s.bottom) / 2] };
		g.ys.push((t.top + t.bottom) / 2);
		grupos.set(k, g);
	}
	const ordem = [...grupos.entries()].sort(
		([ka, a], [kb, b]) => a.cp - a.cd - (b.cp - b.cd) || a.cd - b.cd || ka.localeCompare(kb)
	);
	const usados: { y: number; c0: number; c1: number }[] = [];
	for (const [k, g] of ordem) {
		const c0 = g.cd + 1;
		const c1 = g.cp - 1;
		const ideal = g.ys.reduce((p, q) => p + q, 0) / g.ys.length;
		const livre = (y: number) => {
			for (let c = c0; c <= c1; c++) {
				for (const [a, b] of ocupadoPorColuna.get(c) ?? []) if (y > a && y < b) return false;
			}
			return !usados.some((u) => u.c0 <= c1 && c0 <= u.c1 && Math.abs(u.y - y) < PASSO_CORREDOR);
		};
		let y: number | undefined;
		for (let d = 0; d <= fundo - topo + 400 && y === undefined; d += 2) {
			for (const cand of d === 0 ? [ideal] : [ideal - d, ideal + d]) {
				if (cand < topo || cand > fundo + FOLGA_CORREDOR * 2) continue;
				if (livre(cand)) {
					y = cand;
					break;
				}
			}
		}
		if (y === undefined) {
			// abaixo de tudo, empilhando
			y = fundo + FOLGA_CORREDOR * 2;
			while (!livre(y)) y += PASSO_CORREDOR;
		}
		y = Math.round(y);
		usados.push({ y, c0, c1 });
		out.set(k, y);
	}
	return out;
}

/** Rotas só das setas entre vizinhos (ver `rotearConexoes`). */
export function rotearVizinhas(
	caixas: Map<string, Caixa>,
	vizinhas: Aresta[],
	colunaDe: Map<string, number>
): Rota[] {
	return rotearConexoes(caixas, { vizinhas }, colunaDe).rotas;
}

export interface Vertical {
	/** Origem do trecho (pontes só valem sobre trechos de OUTRA origem). */
	de: string;
	x: number;
	y0: number;
	y1: number;
}

/** Trechos verticais de todas as rotas, sem repetir o tronco compartilhado por uma origem. */
export function verticaisDasRotas(rotas: Rota[]): Vertical[] {
	const vistos = new Map<string, Vertical>();
	for (const r of rotas) {
		for (let i = 1; i < r.pontos.length; i++) {
			const [x0, y0] = r.pontos[i - 1];
			const [x1, y1] = r.pontos[i];
			if (x0 !== x1 || y0 === y1) continue;
			const v = { de: r.aresta.de, x: x0, y0: Math.min(y0, y1), y1: Math.max(y0, y1) };
			vistos.set(`${v.de}|${v.x}|${v.y0}|${v.y1}`, v);
		}
	}
	return [...vistos.values()];
}

/** X das verticais de outras origens que um trecho horizontal (y, de xa a xb) atravessa. */
function cruzamentosHorizontais(
	y: number,
	xa: number,
	xb: number,
	de: string,
	verticais: Vertical[],
	raioPonte: number
): number[] {
	const lo = Math.min(xa, xb) + raioPonte + 0.5;
	const hi = Math.max(xa, xb) - raioPonte - 0.5;
	const xs = verticais
		.filter((v) => v.de !== de && v.x > lo && v.x < hi && y > v.y0 + 0.5 && y < v.y1 - 0.5)
		.map((v) => v.x);
	return [...new Set(xs)].sort((p, q) => (xb >= xa ? p - q : q - p));
}

/** Pontos onde a rota cruza uma vertical de outra origem (cada um vira uma ponte em arco). */
export function interseccoesDaRota(
	pontos: [number, number][],
	de: string,
	verticais: Vertical[],
	raioPonte = 6
): [number, number][] {
	const saida: [number, number][] = [];
	for (let i = 1; i < pontos.length; i++) {
		const [xa, ya] = pontos[i - 1];
		const [xb, yb] = pontos[i];
		if (ya !== yb) continue;
		for (const x of cruzamentosHorizontais(ya, xa, xb, de, verticais, raioPonte)) saida.push([x, ya]);
	}
	return saida;
}

/**
 * Caminho SVG de uma polilinha ortogonal com cantos arredondados e PONTES: onde um
 * trecho horizontal cruza uma vertical de outra origem, ele faz um arco
 * (semicírculo por cima, raio ~6 px) em vez de passar reto. Sem interrupção nem
 * halo; ramificação da mesma origem não vira ponte.
 */
export function caminhoComPontes(
	pontos: [number, number][],
	de: string,
	verticais: Vertical[],
	raioCanto = 8,
	raioPonte = 6
): string {
	if (pontos.length === 0) return '';
	const f = (n: number) => Math.round(n * 10) / 10;
	let d = `M${f(pontos[0][0])},${f(pontos[0][1])}`;
	let [px, py] = pontos[0];
	const reta = (tx: number, ty: number) => {
		if (ty === py && tx !== px) {
			const dir = tx > px ? 1 : -1;
			let fim = px;
			for (const cx of cruzamentosHorizontais(py, px, tx, de, verticais, raioPonte)) {
				if ((cx - raioPonte - fim) * dir < 1) continue; // pontes coladas: a segunda passa reta
				d += ` L${f(cx - dir * raioPonte)},${f(py)} A${raioPonte},${raioPonte} 0 0 ${dir > 0 ? 1 : 0} ${f(cx + dir * raioPonte)},${f(py)}`;
				fim = cx + dir * raioPonte;
			}
		}
		d += ` L${f(tx)},${f(ty)}`;
		px = tx;
		py = ty;
	};
	for (let i = 1; i < pontos.length - 1; i++) {
		const [ppx, ppy] = pontos[i - 1];
		const [x, y] = pontos[i];
		const [nx, ny] = pontos[i + 1];
		const r = Math.min(raioCanto, Math.hypot(x - ppx, y - ppy) / 3, Math.hypot(nx - x, ny - y) / 3);
		const ax = x - Math.sign(x - ppx) * r;
		const ay = y - Math.sign(y - ppy) * r;
		const bx = x + Math.sign(nx - x) * r;
		const by = y + Math.sign(ny - y) * r;
		reta(ax, ay);
		d += ` Q${f(x)},${f(y)} ${f(bx)},${f(by)}`;
		px = bx;
		py = by;
	}
	const [lx, ly] = pontos[pontos.length - 1];
	reta(lx, ly);
	return d;
}

// ─── Cor por ORIGEM direta ───────────────────────────────────────────────────

/** Diferença mínima de luminosidade (L*) preferida entre origens conflitantes. */
export const DELTA_L_MINIMO = 15;

/** Luminosidade L* (CIELAB, 0–100) de uma cor `hsl(...)` ou `#rrggbb`. */
export function luminosidadeL(cor: string): number {
	const y = luminancia(parseCor(cor));
	return y > 0.008856 ? 116 * Math.cbrt(y) - 16 : 903.3 * y;
}

/** Quantas cores a paleta segura tem: 6 matizes × 2 luminosidades. */
export const TOTAL_CORES_DE_ORIGEM = 12;

/** Famílias de matiz fáceis de confundir (inclusive em deuteranopia). */
function familiaConfundivel(h1: number, h2: number): boolean {
	const par = (a: number, b: number) => (h1 === a && h2 === b) || (h1 === b && h2 === a);
	return par(220, 275) || par(275, 320) || par(175, 30) || par(175, 50) || par(30, 50) || par(30, 320);
}

/** Distância circular entre dois matizes (graus). */
export function distanciaDeMatiz(h1: number, h2: number): number {
	const d = Math.abs(h1 - h2) % 360;
	return Math.min(d, 360 - d);
}

/** Matiz mínimo (graus) OU ΔL* mínimo exigido entre origens conflitantes. */
export const MATIZ_MINIMO = 40;
export const DELTA_L_FORTE = 20;
/** No tema escuro, ΔL* mínimo entre origens conflitantes além do matiz. */
export const DELTA_L_ESCURO = 10;

/**
 * Colore cada disciplina de ORIGEM (índice na paleta de 12 cores): atribuição
 * gulosa de coloração de grafo (Welsh-Powell, por grau). Duas origens conflitam se
 * têm tronco no mesmo vão, chegam ao mesmo card (texto incluído) — conflitos fortes —
 * ou estão na mesma coluna ou em colunas adjacentes — conflito fraco. Entre conflitantes
 * exige-se matiz diferente com distância ≥ 40° OU ΔL* ≥ 20 (laranja × ocre ou dois
 * laranjas de luminância parecida contam como tons próximos). Se as 12 cores não
 * bastarem, os conflitos fortes têm prioridade sobre os fracos.
 */
export function atribuirCoresDeOrigem(
	rotas: Rota[],
	pre: Aresta[],
	colunaDe: Map<string, number>,
	escuro = false,
	/** Opcional: origens do mesmo grupo (sequência) dividem a cor; os conflitos valem entre grupos. */
	grupoDe?: ReadonlyMap<string, string>
): Map<string, number> {
	if (grupoDe) {
		const g = (c: string) => grupoDe.get(c) ?? c;
		const mapa = (a: Aresta): Aresta => ({ ...a, de: g(a.de) });
		const porGrupo = atribuirCoresDeOrigem(
			rotas.map((r) => ({ ...r, aresta: mapa(r.aresta) })),
			pre.map(mapa),
			colunaDe, // o id do grupo é o código da 1ª disciplina dele
			escuro
		);
		const cor = new Map<string, number>();
		for (const o of new Set([...rotas.map((r) => r.aresta.de), ...pre.map((a) => a.de)])) {
			const i = porGrupo.get(g(o));
			if (i !== undefined) cor.set(o, i);
		}
		return cor;
	}
	const FORTE = 6;
	const FRACO = 1;
	const conflitos = new Map<string, Map<string, number>>();
	const toca = (a: string, b: string, peso: number) => {
		if (a === b) return;
		for (const [x, y] of [[a, b], [b, a]] as [string, string][]) {
			if (!conflitos.has(x)) conflitos.set(x, new Map());
			const m = conflitos.get(x)!;
			m.set(y, Math.max(m.get(y) ?? 0, peso));
		}
	};
	// (a) mesmo vão: origens com tronco no mesmo vão
	const origensDoVao = new Map<number, Set<string>>();
	const origens = new Set<string>();
	for (const r of rotas) {
		if (r.tipo === 'co') continue;
		origens.add(r.aresta.de);
		if (!origensDoVao.has(r.coluna)) origensDoVao.set(r.coluna, new Set());
		origensDoVao.get(r.coluna)!.add(r.aresta.de);
	}
	for (const set of origensDoVao.values()) {
		const l = [...set];
		for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) toca(l[i], l[j], FORTE);
	}
	// (b) mesmo destino: quem chega ao mesmo card (desenhado ou só em texto)
	const porDestino = new Map<string, Set<string>>();
	for (const a of pre) {
		if ((a.tipo ?? 'pre') !== 'pre' || !colunaDe.has(a.de) || !colunaDe.has(a.para)) continue;
		if (a.de === a.para) continue;
		origens.add(a.de);
		if (!porDestino.has(a.para)) porDestino.set(a.para, new Set());
		porDestino.get(a.para)!.add(a.de);
	}
	for (const des of porDestino.values()) {
		const l = [...des];
		for (let i = 0; i < l.length; i++) for (let j = i + 1; j < l.length; j++) toca(l[i], l[j], FORTE);
	}
	// (c) mesma coluna ou colunas adjacentes: conflito fraco
	const lista = [...origens];
	for (let i = 0; i < lista.length; i++)
		for (let j = i + 1; j < lista.length; j++) {
			const ca = colunaDe.get(lista[i]);
			const cb = colunaDe.get(lista[j]);
			if (ca !== undefined && cb !== undefined && Math.abs(ca - cb) <= 1) toca(lista[i], lista[j], FRACO);
		}

	const ordem = lista.sort(
		(a, b) =>
			(conflitos.get(b)?.size ?? 0) - (conflitos.get(a)?.size ?? 0) ||
			(colunaDe.get(a) ?? 0) - (colunaDe.get(b) ?? 0) ||
			a.localeCompare(b)
	);
	const cor = new Map<string, number>();
	const L = Array.from({ length: TOTAL_CORES_DE_ORIGEM }, (_, i) => luminosidadeL(corDaTrilha(i, escuro)));
	for (const o of ordem) {
		const vizinhas = [...(conflitos.get(o) ?? [])].filter(([v]) => cor.has(v)).map(([v, w]) => [cor.get(v)!, w] as [number, number]);
		let melhor = 0;
		let menor = Infinity;
		for (let c = 0; c < TOTAL_CORES_DE_ORIGEM; c++) {
			const h = MATIZES_TRILHA[c % MATIZES_TRILHA.length];
			let custo = c * 0.01; // empate: índice menor
			for (const [v, w] of vizinhas) {
				const hv = MATIZES_TRILHA[v % MATIZES_TRILHA.length];
				const dL = Math.abs(L[c] - L[v]);
				if (v === c) custo += 100 * w;
				else if (v % MATIZES_TRILHA.length === c % MATIZES_TRILHA.length) custo += 12 * w;
				// matiz ≥ 40° entre conflitantes (forte ou fraco); no escuro também ΔL* ≥ 10:
				// só luminância não basta (dois ciânicos de luminância diferente ainda se confundem)
				if (v !== c && distanciaDeMatiz(h, hv) < MATIZ_MINIMO) custo += 14 * w;
				if (v !== c && escuro && dL < DELTA_L_ESCURO) custo += 12 * w;
				else if (familiaConfundivel(h, hv)) custo += 3 * w;
				// tons próximos: matiz a < 40° E luminância parecida (ΔL* < 20)
				if (v !== c && distanciaDeMatiz(h, hv) < MATIZ_MINIMO && dL < DELTA_L_FORTE) custo += 9 * w;
				// separa também em cinza/protan: prefere ΔL* ≥ 15 entre conflitantes
				if (v !== c && dL < DELTA_L_MINIMO) custo += 8 * w;
			}
			if (custo < menor) {
				menor = custo;
				melhor = c;
			}
		}
		cor.set(o, melhor);
	}
	return cor;
}

export interface ItemRodape {
	codigo: string;
	/** Número do semestre (data-semester) da disciplina citada. */
	semestre: number;
	/** pré ("Também requer") ou co ("Cursar junto com"). */
	tipo: 'pre' | 'co';
	/** Só co: o co-requisito é de semestre posterior. */
	depois?: boolean;
}

export interface LinhaRodape {
	rotulo: string;
	tipo: 'pre' | 'co';
	itens: ItemRodape[];
}

/**
 * Rodapé de cada card com dependência que não é desenhada como seta ("pulo" de
 * semestre): linhas "Também requer:" (pré-requisito de semestre não vizinho) e
 * "Cursar junto com:" (co-requisito de semestre anterior não vizinho ou posterior),
 * cada código com o semestre. Cada item vira, na borda esquerda, um "toco" de
 * chegada (ver `tocosDoRodape`), de modo que todo card com dependência tenha algo
 * chegando pela esquerda.
 */
export function rodapesDosCards(
	longas: Map<string, string[]>,
	textosCo: Map<string, TextoCo>,
	semestreDe: (cod: string, coluna?: number) => number
): Map<string, LinhaRodape[]> {
	const saida = new Map<string, LinhaRodape[]>();
	const add = (para: string, l: LinhaRodape) => {
		if (l.itens.length) saida.set(para, [...(saida.get(para) ?? []), l]);
	};
	for (const [para, des] of longas) {
		add(para, {
			rotulo: 'Também requer:',
			tipo: 'pre',
			itens: des.map((c) => ({ codigo: c, semestre: semestreDe(c), tipo: 'pre' as const }))
		});
	}
	for (const [para, t] of textosCo) {
		add(para, {
			rotulo: 'Cursar junto com:',
			tipo: 'co',
			itens: [
				...t.antes.map((c) => ({ codigo: c, semestre: semestreDe(c), tipo: 'co' as const })),
				...t.depois.map((d) => ({
					codigo: d.codigo,
					semestre: semestreDe(d.codigo, d.coluna),
					tipo: 'co' as const,
					depois: true
				}))
			]
		});
	}
	// pré antes de co, na ordem em que foram inseridas
	for (const [p, ls] of saida) saida.set(p, ls.sort((a, b) => (a.tipo === b.tipo ? 0 : a.tipo === 'pre' ? -1 : 1)));
	return saida;
}

/** Quantos tocos de chegada cada card recebe (um por item de rodapé). */
export function tocosDoRodape(rodapes: Map<string, LinhaRodape[]>): Map<string, ItemRodape[]> {
	return new Map([...rodapes].map(([cod, ls]) => [cod, ls.flatMap((l) => l.itens)]));
}

/** Texto de um item de rodapé: "CÓD (sem. N)" ou "CÓD (sem. N, depois)". */
export function textoDoItemRodape(i: ItemRodape): string {
	return `(sem. ${i.semestre}${i.depois ? ', depois' : ''})`;
}

/**
 * Classes do nome/descrição de um card a manter na cópia exportada: sem
 * `line-clamp`, `truncate`, `overflow-hidden` nem reticência — o nome sai inteiro e
 * o card cresce.
 */
export function classesSemTruncamento(classes: string[]): string[] {
	return classes.filter(
		(c) => !/^line-clamp-/.test(c) && !['truncate', 'overflow-hidden', 'text-ellipsis', 'whitespace-nowrap'].includes(c)
	);
}

/**
 * Pares de trechos colineares entre origens DIFERENTES: horizontais (ou verticais) paralelos a
 * menos de `folga` px um do outro cujos intervalos se sobrepõem. O tronco compartilhado por
 * uma origem não conta. Invariante das rotas: deve ser 0.
 */
export function contarSobreposicoesColineares(rotas: Rota[], folga = COLINEAR_FOLGA): number {
	type Seg = [number, number, number]; // [coordenada, de, até]
	const porOrigem = new Map<string, { h: Map<string, Seg>; v: Map<string, Seg> }>();
	for (const r of rotas) {
		let o = porOrigem.get(r.aresta.de);
		if (!o) porOrigem.set(r.aresta.de, (o = { h: new Map(), v: new Map() }));
		for (let i = 1; i < r.pontos.length; i++) {
			const [x0, y0] = r.pontos[i - 1];
			const [x1, y1] = r.pontos[i];
			if (y0 === y1 && x0 !== x1) {
				const g: Seg = [y0, Math.min(x0, x1), Math.max(x0, x1)];
				o.h.set(g.join(), g);
			} else if (x0 === x1 && y0 !== y1) {
				const g: Seg = [x0, Math.min(y0, y1), Math.max(y0, y1)];
				o.v.set(g.join(), g);
			}
		}
	}
	const origens = [...porOrigem.values()];
	let n = 0;
	const conta = (a: Seg[], b: Seg[]) => {
		for (const [ca, la, ha] of a)
			for (const [cb, lb, hb] of b) if (Math.abs(ca - cb) < folga && la < hb - 0.5 && lb < ha - 0.5) n++;
	};
	for (let i = 0; i < origens.length; i++)
		for (let j = i + 1; j < origens.length; j++) {
			conta([...origens[i].h.values()], [...origens[j].h.values()]);
			conta([...origens[i].v.values()], [...origens[j].v.values()]);
		}
	return n;
}

/**
 * Medidas da zona limpa junto às entradas: menor distância (em x) de uma ponte ou
 * ponto de divisão até a ponta de uma seta à sua direita, e menor distância entre
 * um ponto de divisão e uma ponte. Usada nos testes.
 */
export function medirZonaLimpa(
	rotas: Rota[],
	ramificacoes: Ramificacao[]
): { pontaMaisProxima: number; pontoPonte: number } {
	const verticais = verticaisDasRotas(rotas);
	const pontas = rotas.filter((r) => r.tipo === 'pre').map((r) => r.pontos[r.pontos.length - 1]);
	const pontes: [number, number][] = [];
	for (const r of rotas) pontes.push(...interseccoesDaRota(r.pontos, r.aresta.de, verticais));
	let pontaMaisProxima = Infinity;
	for (const [x, y] of [...pontes, ...ramificacoes.map((r) => [r.x, r.y] as [number, number])]) {
		for (const [tx, ty] of pontas) {
			if (tx > x && Math.abs(ty - y) < 60) pontaMaisProxima = Math.min(pontaMaisProxima, tx - x);
		}
	}
	for (const v of verticais) {
		for (const [tx] of pontas) if (tx > v.x) pontaMaisProxima = Math.min(pontaMaisProxima, tx - v.x);
	}
	let pontoPonte = Infinity;
	for (const rm of ramificacoes)
		for (const [bx, by] of pontes) pontoPonte = Math.min(pontoPonte, Math.hypot(rm.x - bx, rm.y - by));
	return { pontaMaisProxima, pontoPonte };
}

/** Caminho SVG de uma polilinha ortogonal com cantos arredondados. */
export function caminhoArredondado(pontos: [number, number][], raio = 8): string {
	if (pontos.length === 0) return '';
	const f = (n: number) => Math.round(n * 10) / 10;
	let d = `M${f(pontos[0][0])},${f(pontos[0][1])}`;
	for (let i = 1; i < pontos.length - 1; i++) {
		const [px, py] = pontos[i - 1];
		const [x, y] = pontos[i];
		const [nx, ny] = pontos[i + 1];
		const r = Math.min(raio, Math.hypot(x - px, y - py) / 3, Math.hypot(nx - x, ny - y) / 3);
		const ax = x - Math.sign(x - px) * r;
		const ay = y - Math.sign(y - py) * r;
		const bx = x + Math.sign(nx - x) * r;
		const by = y + Math.sign(ny - y) * r;
		d += ` L${f(ax)},${f(ay)} Q${f(x)},${f(y)} ${f(bx)},${f(by)}`;
	}
	const [lx, ly] = pontos[pontos.length - 1];
	return `${d} L${f(lx)},${f(ly)}`;
}

export interface Trilha {
	/** Matéria-raiz da trilha (sem pré-requisito dentro do curso). */
	raiz: string;
	/** Semestres de distância até a raiz (0 na própria raiz). */
	profundidade: number;
}

/**
 * Trilha de cada matéria: a raiz (matéria sem pré-requisito) de onde a cadeia
 * dela parte. Quem depende de mais de uma raiz fica com a mais antiga (menor
 * coluna; empate pelo código). A cor da seta vem da trilha da origem, então
 * cada cadeia (Cálculo, Algoritmos, Discreta…) aparece numa cor só.
 */
export function calcularTrilhas(
	arestas: Aresta[],
	colunaDe: Map<string, number>
): Map<string, Trilha> {
	const pre = new Map<string, string[]>();
	const nos = new Set<string>();
	for (const a of arestas) {
		if ((a.tipo ?? 'pre') !== 'pre') continue;
		const de = norm(a.de);
		const para = norm(a.para);
		if (!colunaDe.has(de) || !colunaDe.has(para) || colunaDe.get(para)! <= colunaDe.get(de)!)
			continue;
		nos.add(de);
		nos.add(para);
		pre.set(para, [...(pre.get(para) ?? []), de]);
	}
	const memo = new Map<string, string>();
	const raizDe = (n: string): string => {
		const salvo = memo.get(n);
		if (salvo) return salvo;
		const ps = pre.get(n) ?? [];
		const raizes = ps.length ? ps.map(raizDe) : [n];
		raizes.sort((a, b) => colunaDe.get(a)! - colunaDe.get(b)! || a.localeCompare(b));
		memo.set(n, raizes[0]);
		return raizes[0];
	};
	const trilhas = new Map<string, Trilha>();
	for (const n of nos) {
		const raiz = raizDe(n);
		trilhas.set(n, { raiz, profundidade: colunaDe.get(n)! - colunaDe.get(raiz)! });
	}
	return trilhas;
}
