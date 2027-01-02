/**
 * Fonte única das arestas de dependência nas exportações (PDF do plano e PNG do
 * fluxograma). Replica a regra do canvas do plano (PlannerSvelteFlow.svelte):
 * para cada matéria presente, percorre `curso.preRequisitos` e
 * `curso.coRequisitos` com o mesmo `idMateria`; os códigos exigidos vêm da
 * expressão completa quando existir, senão do código simples.
 *
 * Não lê `materia.preRequisitos` (que pode vir com ancestrais transitivos).
 */
import type { CursoModel } from '$lib/types/curso';
import { getCodigosFromExpressaoLogica, getLogicalCodeGroups } from './expressao-logica';

export type TipoAresta = 'pre' | 'co';

export interface ArestaDireta {
	/** Código do requisito (origem da seta). */
	de: string;
	/** Código da matéria que o exige (destino). */
	para: string;
	tipo: TipoAresta;
}

/** Linha de requisito com alternativas (OU): "requer A e B, ou C". */
export interface GrupoAlternativo {
	para: string;
	tipo: TipoAresta;
	/** Blocos ligados por OU; dentro de cada bloco, os códigos são ligados por E. */
	grupos: string[][];
}

const norm = (c: string) => c.trim().toUpperCase();

/** Linhas (pré e co) de requisito de uma matéria, já com os códigos exigidos. */
function linhasDaMateria(curso: CursoModel, idMateria: number) {
	const linhas: {
		tipo: TipoAresta;
		codigos: string[];
		expressao: Parameters<typeof getLogicalCodeGroups>[0];
		texto?: string | null;
	}[] = [];
	const codigosDaLinha = (
		expressao: Parameters<typeof getCodigosFromExpressaoLogica>[0],
		simples: string | undefined
	): string[] => {
		const daExpressao = getCodigosFromExpressaoLogica(expressao);
		const base = daExpressao.length > 0 ? daExpressao : simples ? [simples] : [];
		return base.map(norm);
	};
	for (const pr of curso.preRequisitos ?? []) {
		if (pr.idMateria !== idMateria) continue;
		linhas.push({
			tipo: 'pre',
			codigos: codigosDaLinha(pr.expressaoLogica, pr.codigoMateriaRequisito),
			expressao: pr.expressaoLogica,
			texto: pr.expressaoOriginal
		});
	}
	for (const co of curso.coRequisitos ?? []) {
		if (co.idMateria !== idMateria) continue;
		linhas.push({
			tipo: 'co',
			codigos: codigosDaLinha(co.expressaoLogica, co.codigoMateriaCoRequisito),
			expressao: co.expressaoLogica,
			texto: co.expressaoOriginal
		});
	}
	return linhas;
}

/**
 * Arestas diretas entre as matérias presentes. Códigos normalizados (trim +
 * maiúsculas); deduplicadas por tipo + par; sem laço.
 */
export function arestasDiretas(
	curso: CursoModel,
	codigosPresentes: Iterable<string>
): ArestaDireta[] {
	const presentes = new Set([...codigosPresentes].map(norm));
	const materiaPorCodigo = new Map(curso.materias.map((m) => [norm(m.codigoMateria), m]));
	const vistas = new Set<string>();
	const saida: ArestaDireta[] = [];
	for (const para of presentes) {
		const materia = materiaPorCodigo.get(para);
		if (!materia) continue; // fora da matriz: sem linhas próprias
		for (const linha of linhasDaMateria(curso, materia.idMateria)) {
			for (const de of linha.codigos) {
				if (de === para || !presentes.has(de)) continue;
				const chave = `${linha.tipo}|${de}>${para}`;
				if (vistas.has(chave)) continue;
				vistas.add(chave);
				saida.push({ de, para, tipo: linha.tipo });
			}
		}
	}
	return saida;
}

/**
 * Linhas de requisito com alternativas (OU) entre as matérias presentes — base
 * do texto "requer A e B, ou C" (D8b/D12). Ainda não desenhado; só a medição.
 * Só entram linhas com mais de um bloco; blocos sem nenhum código presente
 * são mantidos (o texto precisa mostrar a alternativa completa).
 */
export function gruposAlternativos(
	curso: CursoModel,
	codigosPresentes: Iterable<string>
): GrupoAlternativo[] {
	const presentes = new Set([...codigosPresentes].map(norm));
	const saida: GrupoAlternativo[] = [];
	for (const m of curso.materias) {
		const para = norm(m.codigoMateria);
		if (!presentes.has(para)) continue;
		for (const linha of linhasDaMateria(curso, m.idMateria)) {
			const grupos = getLogicalCodeGroups(linha.expressao, linha.texto);
			if (grupos.length > 1) saida.push({ para, tipo: linha.tipo, grupos });
		}
	}
	return saida;
}

/**
 * (Sem uso no desenho das exportações — a linha "Requer: A e B, ou C" no rodapé foi testada e
 * revertida por piorar a leitura na EE; a função e o texto ficam para evolução futura.)
 *
 * Alternativas (OU) que o leitor precisa ver: pré-requisitos cujo destino está presente e em que
 * pelo menos DOIS blocos têm código presente no desenho (senão a seta única não engana). Cada item
 * traz a expressão completa em blocos (E dentro do bloco, OU entre blocos) — base da linha
 * "Requer: A e B, ou C" no rodapé do card (D8b/D12). Co-requisitos não entram.
 */
export function alternativasVisiveis(
	curso: CursoModel,
	codigosPresentes: Iterable<string>
): GrupoAlternativo[] {
	const presentes = new Set([...codigosPresentes].map(norm));
	return gruposAlternativos(curso, presentes).filter(
		(a) =>
			a.tipo === 'pre' &&
			a.grupos.filter((bloco) => bloco.some((c) => presentes.has(norm(c)))).length >= 2
	);
}

/** Texto das alternativas: [[A, B], [C]] → "A e B, ou C". */
export function textoDeAlternativas(grupos: string[][]): string {
	return grupos.map((g) => g.join(' e ')).join(', ou ');
}
