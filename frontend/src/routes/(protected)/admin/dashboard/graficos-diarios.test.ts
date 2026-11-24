/**
 * Gráficos diários do dashboard: a série de cadastros vem preenchida dia a dia
 * (serie-diaria.ts), o card de usuários soma a mesma série e os rótulos dos
 * gráficos usam data dd/mm/aaaa.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const pagina = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('dashboard admin: gráficos diários', () => {
	it('novos cadastros e custo por dia usam o GraficoBarras com tooltip', () => {
		expect(pagina.match(/<GraficoBarras/g)).toHaveLength(2);
		expect(pagina).not.toMatch(/class="bar-col"/);
	});

	it('a série de cadastros é preenchida com os dias zerados', () => {
		expect(pagina).toMatch(/preencherDias\(growth, DIAS_CRESCIMENTO\)/);
	});

	it('o "+N" do card de usuários usa a mesma contagem do gráfico', () => {
		expect(pagina).toContain('+{resumoCadastros.total.toLocaleString');
		expect(pagina).not.toContain('overview.novos_users_30d');
	});

	it('rótulos dos dias em dd/mm/aaaa', () => {
		const rotulos = pagina.match(/rotulo: `[^`]*`/g) ?? [];
		expect(rotulos).toHaveLength(2);
		for (const r of rotulos) expect(r).toContain('fmtDataISO(d.dia)');
	});
});
