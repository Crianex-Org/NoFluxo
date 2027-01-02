/**
 * Modo "Todas" da tela do fluxograma com o mesmo desenho da exportação
 * (export-conexoes.ts): cada aresta com porta própria, um tronco por origem,
 * pontes nos cruzamentos, colchete tracejado para co-requisito do mesmo semestre e
 * cor por disciplina de origem. Diferente da exportação, a tela mostra TODAS as
 * setas de pré-requisito: as que pulam semestres atravessam as colunas do meio por
 * um corredor livre de cards (`corredoresDasLongas`). Só co-requisito de semestre
 * não vizinho continua como texto no card ("Cursar junto com").
 *
 * Aqui fica só a parte pura (dados → plano); quem mede o DOM e desenha é
 * `PrerequisiteConnections.svelte`, e quem aplica ordem/rodapé/altura é
 * `SemesterColumn.svelte` / `SubjectCard.svelte` via `fluxogramaStore.layoutModoTodas`.
 */
import {
	alturaMinimaDoCard,
	contarPortas,
	larguraDoVao,
	larguraDoVaoFinal,
	ordenarComBlocos,
	PASSO_PORTA,
	PASSO_PORTA_CHEGADA,
	rodapesDosCards,
	separarArestas,
	separarCoRequisitos,
	type Aresta,
	type Colchete,
	type FaixasDoVao,
	type LinhaRodape
} from './export-conexoes';

const norm = (c: string) => c.trim().toUpperCase();

export interface ColunaDaTela {
	/** Número do semestre (data-semester), usado no "(sem. N)" do rodapé. */
	semestre: number;
	/** Códigos dos cards na ordem natural da coluna (sem a reordenação do modo). */
	codigos: string[];
}

export interface PlanoModoTodas {
	/** Código → índice da coluna (primeira ocorrência, como na exportação). */
	colunaDe: Map<string, number>;
	/** Ordem dos cards por coluna que cruza menos (baricentro com blocos de co-requisito). */
	ordem: string[][];
	/** Código → posição do card na sua coluna, segundo `ordem`. */
	posicao: Map<string, number>;
	/** Arestas desenhadas como seta entre semestres vizinhos (pré e co). */
	comSeta: Aresta[];
	/** Pré-requisitos que pulam semestres, desenhados pelo corredor. */
	longas: Aresta[];
	/** Co-requisitos do mesmo semestre (colchete pela direita da coluna). */
	colchetes: Colchete[];
	/** Dependências sem seta (pulo de semestre) que viram texto no card. */
	rodapes: Map<string, LinhaRodape[]>;
	/** Altura mínima (px) da área de portas de cada card que recebe/solta setas. */
	alturaPortas: Map<string, number>;
	/** Há algo para desenhar ou escrever. */
	temConteudo: boolean;
}

export function planejarModoTodas(colunas: ColunaDaTela[], arestas: Aresta[]): PlanoModoTodas {
	const colunaDe = new Map<string, number>();
	const ordemAtual: string[][] = colunas.map((col, ci) => {
		const codigos: string[] = [];
		for (const c of col.codigos) {
			const cod = norm(c);
			if (!cod || colunaDe.has(cod)) continue; // mesma matéria em 2 colunas: vale a primeira
			colunaDe.set(cod, ci);
			codigos.push(cod);
		}
		return codigos;
	});

	const { vizinhas, longas } = separarArestas(arestas, colunaDe);
	const { colchetes, vizinhasCo, textos } = separarCoRequisitos(arestas, colunaDe);
	const comSeta = [...vizinhas, ...vizinhasCo];
	const longasPre: Aresta[] = [];
	for (const [para, origens] of longas) for (const de of origens) longasPre.push({ de, para });
	const ordem = ordenarComBlocos(ordemAtual, vizinhas, colchetes, { cruzamentos: comSeta });

	const posicao = new Map<string, number>();
	for (const codigos of ordem) codigos.forEach((c, i) => posicao.set(c, i));

	const semestreDe = (cod: string, coluna?: number) => {
		const ci = coluna ?? colunaDe.get(cod) ?? 0;
		return colunas[ci]?.semestre ?? ci + 1;
	};
	// pré-requisito longo agora é seta; o texto fica só para co-requisito não vizinho
	const rodapes = rodapesDosCards(new Map(), textos, semestreDe);

	const alturaPortas = new Map<string, number>();
	for (const [cod, n] of contarPortas([...comSeta, ...longasPre], colchetes, colunaDe)) {
		alturaPortas.set(
			cod,
			Math.max(alturaMinimaDoCard(n.dir, PASSO_PORTA), alturaMinimaDoCard(n.esq, PASSO_PORTA_CHEGADA))
		);
	}

	return {
		colunaDe,
		ordem,
		posicao,
		comSeta,
		longas: longasPre,
		colchetes,
		rodapes,
		alturaPortas,
		temConteudo:
			comSeta.length > 0 || longasPre.length > 0 || colchetes.length > 0 || rodapes.size > 0
	};
}

/**
 * Margem extra à direita de cada coluna para caber as faixas das setas no vão
 * (o vão base da tela já existe; só o que passar dele vira margem).
 */
export function margensDasColunas(
	faixas: Map<number, FaixasDoVao>,
	totalColunas: number,
	vaoBase: number
): number[] {
	const margens: number[] = [];
	for (let ci = 0; ci < totalColunas; ci++) {
		const f = faixas.get(ci);
		if (!f) {
			margens.push(0);
			continue;
		}
		margens.push(
			Math.round(
				ci === totalColunas - 1
					? larguraDoVaoFinal(f.colchete)
					: Math.max(0, larguraDoVao(f.pre, f.colchete) - vaoBase)
			)
		);
	}
	return margens;
}

/**
 * Ordena itens de uma coluna pela posição do plano; quem não está no plano mantém
 * a ordem natural, depois dos que estão (ordenação estável).
 */
export function ordenarPelaPosicao<T>(
	itens: T[],
	codigo: (item: T) => string,
	posicao: ReadonlyMap<string, number> | null | undefined
): T[] {
	if (!posicao || posicao.size === 0) return itens;
	return itens
		.map((item, i) => ({ item, i, p: posicao.get(norm(codigo(item))) ?? Infinity }))
		.sort((a, b) => a.p - b.p || a.i - b.i)
		.map((x) => x.item);
}

/** Chave estável de um mapa (para só atualizar o store quando algo mudou de fato). */
export function chaveDeMapa(m: ReadonlyMap<string | number, unknown>): string {
	return JSON.stringify([...m.entries()].sort(([a], [b]) => String(a).localeCompare(String(b))));
}

/**
 * Agrupa as disciplinas de origem em SEQUÊNCIAS para colorir por cadeia (ideia do
 * grupo: "Cálculo 1 → Cálculo 2 → Métodos Numéricos na mesma cor"). Cada origem
 * passa a cor para a sua continuação: o destino com a cadeia mais longa para frente
 * (empate: semestre mais próximo, depois código). Se um destino é continuação de
 * várias origens, fica com a que tem a cadeia mais longa para trás. Os demais ramos
 * começam sequência nova, senão o currículo inteiro viraria uma cor só.
 *
 * Devolve código → id da sequência (o código da primeira disciplina dela).
 */
export function sequenciasDeContinuacao(
	arestas: Aresta[],
	colunaDe: ReadonlyMap<string, number>
): Map<string, string> {
	const filhos = new Map<string, Set<string>>();
	const pais = new Map<string, Set<string>>();
	for (const a of arestas) {
		if ((a.tipo ?? 'pre') !== 'pre') continue;
		const de = norm(a.de);
		const para = norm(a.para);
		const cd = colunaDe.get(de);
		const cp = colunaDe.get(para);
		if (cd === undefined || cp === undefined || cp <= cd) continue;
		if (!filhos.has(de)) filhos.set(de, new Set());
		filhos.get(de)!.add(para);
		if (!pais.has(para)) pais.set(para, new Set());
		pais.get(para)!.add(de);
	}
	const memo = (viz: Map<string, Set<string>>) => {
		const m = new Map<string, number>();
		const f = (c: string): number => {
			const v = m.get(c);
			if (v !== undefined) return v;
			let d = 0;
			for (const x of viz.get(c) ?? []) d = Math.max(d, 1 + f(x));
			m.set(c, d);
			return d;
		};
		return f;
	};
	const frente = memo(filhos);
	const tras = memo(pais);
	const col = (c: string) => colunaDe.get(c) ?? 0;

	// continuação preferida de cada origem
	const continuacao = new Map<string, string>();
	for (const [de, fs] of filhos) {
		const melhor = [...fs].sort(
			(a, b) => frente(b) - frente(a) || col(a) - col(b) || a.localeCompare(b)
		)[0];
		continuacao.set(de, melhor);
	}
	// cada destino herda de UM pai que o escolheu como continuação
	const herdaDe = new Map<string, string>();
	for (const [de, para] of continuacao) {
		const atual = herdaDe.get(para);
		if (
			!atual ||
			tras(de) > tras(atual) ||
			(tras(de) === tras(atual) && (col(de) > col(atual) || (col(de) === col(atual) && de < atual)))
		)
			herdaDe.set(para, de);
	}
	const seq = new Map<string, string>();
	const raiz = (c: string): string => {
		const s = seq.get(c);
		if (s) return s;
		const p = herdaDe.get(c);
		const r = p ? raiz(p) : c;
		seq.set(c, r);
		return r;
	};
	for (const c of new Set([...filhos.keys(), ...pais.keys()])) raiz(c);
	return seq;
}

export interface MateriaLiberada {
	codigo: string;
	nome: string;
	/** Nível da matriz (0 = optativa, sem semestre fixo). */
	semestre: number;
}

/**
 * O que a matéria em foco libera (dependentes diretos), em ordem de semestre:
 * alimenta a faixa "Libera" do modo "Todas" no celular, onde a seta longa pode
 * sair da tela.
 */
export function materiasLiberadas(
	materias: ReadonlyArray<{ codigoMateria: string; nomeMateria: string; nivel: number; preRequisitos?: ReadonlyArray<{ codigoMateria: string }> }>,
	foco: string | null | undefined
): MateriaLiberada[] {
	const f = foco ? norm(foco) : '';
	if (!f) return [];
	const vistos = new Set<string>();
	const out: MateriaLiberada[] = [];
	for (const m of materias) {
		const cod = norm(m.codigoMateria);
		if (vistos.has(cod) || !(m.preRequisitos ?? []).some((p) => norm(p.codigoMateria) === f)) continue;
		vistos.add(cod);
		out.push({ codigo: cod, nome: m.nomeMateria, semestre: m.nivel });
	}
	return out.sort(
		(a, b) => (a.semestre || 99) - (b.semestre || 99) || a.codigo.localeCompare(b.codigo)
	);
}
