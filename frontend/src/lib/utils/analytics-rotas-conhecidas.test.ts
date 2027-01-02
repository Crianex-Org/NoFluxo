import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deveRegistrarRota, normalizarRotaAnalytics } from './analytics-rota';

/**
 * O backend só aceita no analytics as rotas de `ROTAS_CONHECIDAS`; o resto vira
 * '/outros'. Este teste falha quando uma página nova não foi acrescentada lá.
 */
const ARQUIVO_BACKEND = resolve(process.cwd(), '../backend/src/services/analytics/rotas-conhecidas.ts');

function rotasDoBackend(): string[] {
	const fonte = readFileSync(ARQUIVO_BACKEND, 'utf-8');
	return [...fonte.matchAll(/^\s*"(\/[^"]*)",\s*$/gm)].map((m) => m[1]);
}

function rotasDasPaginas(): string[] {
	const paginas = import.meta.glob('/src/routes/**/+page.svelte');
	return Object.keys(paginas)
		.map((arquivo) =>
			normalizarRotaAnalytics(arquivo.replace('/src/routes', '').replace(/\/\+page\.svelte$/, '') || '/')
		)
		.filter(deveRegistrarRota);
}

describe('rotas conhecidas do analytics (backend)', () => {
	it('cobrem toda página que o frontend reporta (mais a /404)', () => {
		const backend = new Set(rotasDoBackend());
		expect(backend.size).toBeGreaterThan(0);
		const faltando = [...new Set(rotasDasPaginas())].filter((r) => !backend.has(r));
		expect(faltando).toEqual([]);
		expect(backend.has('/404')).toBe(true);
	});

	it('incluem o primeiro acesso, onde o aluno escolhe a universidade', () => {
		const rota = normalizarRotaAnalytics('/primeiro-acesso');
		expect(deveRegistrarRota(rota)).toBe(true);
		expect(rotasDoBackend()).toContain(rota);
	});

	it('não guardam rota que não existe mais', () => {
		const paginas = new Set([...rotasDasPaginas(), '/404']);
		const sobrando = rotasDoBackend().filter((r) => !paginas.has(r));
		expect(sobrando).toEqual([]);
	});
});
