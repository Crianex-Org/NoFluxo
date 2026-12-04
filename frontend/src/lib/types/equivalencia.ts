/**
 * Equivalence type definitions and expression evaluation
 */

import type { MateriaModel } from './materia';
import type { ExpressaoLogicaRecursiva } from '$lib/utils/expressao-logica';
import {
	evaluateExpressaoLogica,
	evaluateExpression,
	evaluateExpressionWithTracking,
	extractSubjectCodesFromExpression,
	getCodigosFromExpressaoLogica,
	type ExpressionResult
} from '$lib/utils/expressao-logica';

export type { ExpressionResult };
export { extractSubjectCodesFromExpression };

export interface EquivalenciaModel {
	idEquivalencia: number;
	codigoMateriaOrigem: string;
	nomeMateriaOrigem: string;
	codigoMateriaEquivalente: string;
	nomeMateriaEquivalente: string;
	expressao: string;
	/** Formato recursivo { operador, condicoes } - usado quando disponível para avaliação */
	expressaoLogica?: ExpressaoLogicaRecursiva | null;
	idCurso?: number | null;
	nomeCurso?: string | null;
	matrizCurricular?: string | null;
	curriculo?: string | null;
	dataVigencia?: string | null;
	fimVigencia?: string | null;
}

export interface EquivalenciaResult {
	isEquivalente: boolean;
	equivalentes: MateriaModel[];
}

export function isMateriaEquivalente(
	equivalencia: EquivalenciaModel,
	materiasCursadas: MateriaModel[]
): EquivalenciaResult {
	const materias = new Set(materiasCursadas.map((m) => m.codigoMateria));
	const materiasNorm = new Set([...materias].map((c) => c.trim().toUpperCase()));

	let result: ExpressionResult;
	if (equivalencia.expressaoLogica != null) {
		const isTrue = evaluateExpressaoLogica(equivalencia.expressaoLogica, materiasNorm);
		const codigos = getCodigosFromExpressaoLogica(equivalencia.expressaoLogica);
		const matchingMaterias = new Set(codigos.filter((c) => materiasNorm.has(c)));
		result = { isTrue, matchingMaterias };
	} else {
		result = evaluateExpressionWithTracking(equivalencia.expressao.trim(), materias);
	}

	const normSet = new Set([...result.matchingMaterias].map((c) => c.trim().toUpperCase()));
	const equivalenteMaterias = materiasCursadas.filter((m) =>
		normSet.has(m.codigoMateria.trim().toUpperCase())
	);

	return {
		isEquivalente: result.isTrue,
		equivalentes: equivalenteMaterias
	};
}

export function findValidEquivalences(
	subjectCode: string,
	equivalencias: EquivalenciaModel[],
	materiasCursadas: MateriaModel[]
): EquivalenciaResult[] {
	const results: EquivalenciaResult[] = [];

	for (const equiv of equivalencias) {
		if (equiv.codigoMateriaOrigem === subjectCode) {
			const result = isMateriaEquivalente(equiv, materiasCursadas);
			if (result.isEquivalente) {
				results.push(result);
			}
		}
	}

	return results;
}

export function hasValidEquivalence(
	subjectCode: string,
	equivalencias: EquivalenciaModel[],
	completedCodes: Set<string>
): boolean {
	const relevantEquivalencias = equivalencias.filter(
		(e) => e.codigoMateriaOrigem === subjectCode
	);
	const completedNorm = new Set([...completedCodes].map((c) => c.trim().toUpperCase()));

	for (const equiv of relevantEquivalencias) {
		const satisfaz =
			equiv.expressaoLogica != null
				? evaluateExpressaoLogica(equiv.expressaoLogica, completedNorm)
				: evaluateExpression(equiv.expressao, completedCodes);
		if (satisfaz) return true;
	}

	return false;
}

/** A expressão da linha (lógica ou, sem ela, o texto) é satisfeita por `codigos`? */
function satisfazEquivalencia(equiv: EquivalenciaModel, codigos: Set<string>): boolean {
	return equiv.expressaoLogica != null
		? evaluateExpressaoLogica(equiv.expressaoLogica, codigos)
		: evaluateExpression((equiv.expressao || '').trim(), codigos);
}

/**
 * Returns the set of subject codes (codigoMateriaOrigem) that are considered
 * completed by equivalence: the user has not completed that exact subject,
 * but has completed one or more subjects that satisfy its equivalence expression.
 * Used so the fluxograma marks "MATEMÁTICA DISCRETA 2" as concluída when the user
 * completed e.g. MAT0035 (which satisfies the equivalence expression).
 *
 * PASSE ÚNICO, de propósito: só o que o aluno cursou DE VERDADE satisfaz uma
 * equivalência — uma matéria marcada por equivalência não realimenta a expansão.
 * Ou seja, A≡B e B≡C NÃO implica A≡C. Equivalência na UnB é tabela explícita, não
 * relação transitiva: a secretaria não aceita a cadeia só porque os dois pares
 * existem.
 *
 * Alinha o frontend ao backend (`expandirCumpridasComEquivalencias` em
 * plano_formatura.service.ts, commit 7e7075f4). Antes divergiam, e o aluno via
 * matéria verde no fluxograma que o plano de formatura insistia que faltava.
 *
 * Medido nos 1.658 alunos com fluxograma: encadear inflava as marcações por
 * equivalência em 29% (8.497 contra 6.035 matérias de matriz), mexendo em 824.
 */
export function getCompletedByEquivalenceCodes(
	equivalencias: EquivalenciaModel[],
	completedCodes: Set<string>
): Set<string> {
	const result = new Set<string>();
	/** O que o aluno cursou de verdade — nunca cresce durante a avaliação. */
	const base = new Set(
		[...completedCodes].map((c) => c.trim().toUpperCase()).filter((c) => c.length > 0)
	);

	for (const equiv of equivalencias) {
		const origemRaw = (equiv.codigoMateriaOrigem || '').trim();
		if (!origemRaw) continue;
		if (base.has(origemRaw.toUpperCase())) continue;

		if (satisfazEquivalencia(equiv, base)) result.add(origemRaw);
	}

	return result;
}

/**
 * Espelho de getCompletedByEquivalenceCodes para matérias EM CURSO: retorna os
 * códigos de matriz (codigoMateriaOrigem) cuja expressão de equivalência é
 * satisfeita quando as matérias MATR do aluno entram na base — ou seja, o aluno
 * está "Matriculado em Equivalente" (ex.: cursa FGA0146/ED1 nova → FGA0147 da
 * matriz aparece como matriculada, não vermelha por um REP antigo).
 *
 * Regras:
 * - a expressão avalia contra (concluídas ∪ cursando) — cobre equivalências
 *   compostas onde parte já foi concluída e parte está em curso;
 * - só entra no resultado se a expressão NÃO se satisfaz apenas com concluídas
 *   (senão é caso de getCompletedByEquivalenceCodes, e concluída > cursando);
 * - passe único, sem transitividade — mesma razão documentada acima.
 */
export function getCurrentByEquivalenceCodes(
	equivalencias: EquivalenciaModel[],
	completedCodes: Set<string>,
	currentCodes: Set<string>
): Set<string> {
	const result = new Set<string>();
	const norm = (s: Set<string>) =>
		new Set([...s].map((c) => c.trim().toUpperCase()).filter((c) => c.length > 0));
	const concluidas = norm(completedCodes);
	const cursando = norm(currentCodes);
	if (cursando.size === 0) return result;
	const base = new Set([...concluidas, ...cursando]);

	for (const equiv of equivalencias) {
		const origemRaw = (equiv.codigoMateriaOrigem || '').trim();
		if (!origemRaw) continue;
		const origemUpper = origemRaw.toUpperCase();
		// Já cursou (direto) ou já está matriculado no próprio código da matriz.
		if (concluidas.has(origemUpper) || cursando.has(origemUpper)) continue;

		if (!satisfazEquivalencia(equiv, base)) continue;
		// Se concluídas sozinhas já satisfazem, é concluída-por-equivalência.
		if (satisfazEquivalencia(equiv, concluidas)) continue;

		result.add(origemRaw);
	}

	return result;
}

/**
 * Para um código já sabido como "concluído por equivalência" (ver
 * getCompletedByEquivalenceCodes), retorna os códigos das disciplinas
 * efetivamente cursadas que satisfizeram alguma expressão de equivalência
 * pra esse código -- usado pra exibir os dados reais (menção, professor)
 * da disciplina que cursou, em vez dos de uma tentativa direta reprovada
 * no próprio código de origem.
 */
export function findEquivalenceSourceCodes(
	codigoMateria: string,
	equivalencias: EquivalenciaModel[],
	completedCodes: Set<string>
): string[] {
	const codeU = codigoMateria.trim().toUpperCase();
	const completedNorm = new Set([...completedCodes].map((c) => c.trim().toUpperCase()));
	const sources = new Set<string>();
	for (const equiv of equivalencias) {
		if ((equiv.codigoMateriaOrigem || '').trim().toUpperCase() !== codeU) continue;
		if (equiv.expressaoLogica != null) {
			for (const c of getCodigosFromExpressaoLogica(equiv.expressaoLogica)) {
				if (completedNorm.has(c)) sources.add(c);
			}
		} else {
			const result = evaluateExpressionWithTracking(
				(equiv.expressao || '').trim(),
				completedCodes
			);
			for (const c of result.matchingMaterias) sources.add(c.trim().toUpperCase());
		}
	}
	return [...sources];
}

const normCodigo = (c: string | null | undefined) => (c ?? '').trim().toUpperCase();

/** Todos os códigos citados na expressão da linha (lógica ou, sem ela, o texto). */
function codigosDaEquivalencia(equiv: EquivalenciaModel): string[] {
	const expr = equiv.expressaoLogica ?? equiv.expressao ?? '';
	return typeof expr === 'string'
		? extractSubjectCodesFromExpression(expr)
		: getCodigosFromExpressaoLogica(expr);
}

/**
 * Disciplina cursada → código de `daMatriz` que ela já cumpre, para não virar
 * módulo livre. Mesma regra de calcularModuloLivre
 * (backend/src/services/agente/modulo_livre_cursado.ts):
 * - equivalência cuja expressão está satisfeita pelo que o aluno concluiu: todos
 *   os códigos cursados que aparecem nela; satisfeita só contando as em curso:
 *   apenas as em curso (a parte concluída de um "E" incompleto ainda é livre);
 * - par `codigoEquivalente` do histórico, nos dois sentidos.
 * Passe único: `concluidas`/`cursando` são o que o aluno cursou de verdade, sem
 * a expansão por equivalência (ver getCompletedByEquivalenceCodes).
 */
export function cursadasQueContamNaMatriz(
	daMatriz: Set<string>,
	equivalencias: EquivalenciaModel[],
	concluidas: Set<string>,
	cursando: Set<string>,
	historico: { codigoMateria: string; codigoEquivalente?: string | null }[]
): Map<string, string> {
	const conc = new Set([...concluidas].map(normCodigo));
	const cur = new Set([...cursando].map(normCodigo));
	const todas = new Set([...conc, ...cur]);
	const mapa = new Map<string, string>();
	for (const eq of equivalencias) {
		const origem = normCodigo(eq.codigoMateriaOrigem);
		if (!daMatriz.has(origem)) continue;
		const fontes = satisfazEquivalencia(eq, conc) ? todas : satisfazEquivalencia(eq, todas) ? cur : null;
		if (!fontes) continue;
		for (const c of codigosDaEquivalencia(eq)) {
			if (fontes.has(c)) mapa.set(c, origem);
		}
	}
	for (const item of historico) {
		const par = [normCodigo(item.codigoMateria), normCodigo(item.codigoEquivalente)];
		if (!par[0] || !par[1]) continue;
		for (const [matriz, cursada] of [par, [...par].reverse()]) {
			if (daMatriz.has(matriz)) mapa.set(cursada, matriz);
		}
	}
	return mapa;
}
