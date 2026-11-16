/**
 * O card de perguntas mais feitas à IA depende da migration 20261116: a página
 * não pode cair se a RPC ainda não existir, e só mostra o card com dados.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pagina = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('dashboard admin: perguntas mais feitas à IA', () => {
	it('a RPC ausente não derruba o dashboard', () => {
		expect(pagina).toContain('dashboardService.getAiPerguntasMetrics(30).catch(() => null)');
	});

	it('o card fica na seção de IA, entre a saúde do log e as cotas da Darcy', () => {
		const saude = pagina.indexOf('<IaSaudeLogCard');
		const card = pagina.indexOf('<IaPerguntasCard metricas={perguntasIa} />');
		const darcy = pagina.indexOf('Darcy hoje');
		expect(card).toBeGreaterThan(saude);
		expect(darcy).toBeGreaterThan(card);
		expect(pagina).toMatch(/\{#if perguntasIa\}\s*<div class="mt-5">\s*<IaPerguntasCard/);
	});
});
