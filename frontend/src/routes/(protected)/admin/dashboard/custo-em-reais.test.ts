/**
 * Dashboard admin: os custos de IA vêm em dólar (Anthropic) e cada valor leva
 * o equivalente em reais pela cotação do Banco Central. A conversão em si é
 * testada em cotacao-dolar.test.ts; aqui se confere que a página a aplica em
 * todos os pontos e explica de onde vem a cotação.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pagina = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('dashboard admin: custo de IA em reais', () => {
	it('busca a cotação ao abrir e só converte valores em dólar', () => {
		expect(pagina).toMatch(/buscarCotacaoDolar\(\)\.then\(\(c\) => \(cotacao = c\)\)/);
		expect(pagina).toContain('emReais(v, aiCost?.moeda, cotacao)');
	});

	it.each([
		['custo total', 'reaisDe(aiCost.custo_total)'],
		['custo do modelo atual', 'reaisDe(custoAtual.custo)'],
		['custo de hoje', 'reaisDe(aiCost.custo_hoje)'],
		['por modelo', 'reaisDe(m.custo)'],
		['por rota', 'reaisDe(e.custo)'],
		['gráfico diário', 'reaisDe(d.custo)'],
		['Darcy hoje', 'reaisDe(darcyUso.custo_hoje)']
	])('mostra o equivalente em reais: %s', (_nome, trecho) => {
		expect(pagina).toContain(trecho);
	});

	it('destaca o custo da Claude e põe o total no topo da lista por modelo', () => {
		expect(pagina).toContain('const custoAtual = $derived(custoModeloAtual(aiCost?.por_modelo));');
		const destaque = pagina.indexOf('data-testid="custo-modelo-atual"');
		const porModelo = pagina.indexOf('<span class="block-title">Por modelo</span>');
		const total = pagina.indexOf('data-testid="custo-total"');
		const lista = pagina.indexOf('{#each Object.entries(aiCost.por_modelo)');
		expect(destaque).toBeGreaterThan(-1);
		expect(destaque).toBeLessThan(porModelo);
		expect(porModelo).toBeLessThan(total);
		expect(total).toBeLessThan(lista);
	});

	it('repassa a cotação ao card de saldo e explica a origem dela', () => {
		expect(pagina).toContain('<IaSaldoCard status={saldoIa} onRegistrar={registrarSaldoIa} {cotacao} />');
		expect(pagina).toMatch(/\{#if cotacao && aiCost\.moeda === 'USD'\}\s*<p class="nota-cotacao"[^>]*>\{textoCotacao\(cotacao\)\}<\/p>/);
	});
});
