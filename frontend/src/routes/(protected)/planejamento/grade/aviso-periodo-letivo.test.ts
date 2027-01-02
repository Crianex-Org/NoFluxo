/**
 * A grade lê o período letivo do backend, guarda o objeto inteiro em `letivoAtual`
 * e mostra o aviso (fase/janelas/oferta estimada) só quando a oferta exibida é a
 * do período vigente.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('/planejamento/grade — aviso do período letivo', () => {
	it('renderiza <AvisoPeriodoLetivo letivo={letivoAtual}> só na oferta do período vigente', () => {
		expect(fonte).toContain('<AvisoPeriodoLetivo letivo={letivoAtual} />');
		expect(fonte).toContain('{#if letivoAtual && periodo === periodoAtual}');
	});

	it('carrega o período via getPeriodoLetivo e usa `proximo` do backend', () => {
		expect(fonte).toContain('const letivo = await getPeriodoLetivo();');
		expect(fonte).toContain('periodoAtual = letivo.periodo;');
		expect(fonte).toContain('letivoAtual = letivo;');
		expect(fonte).toContain('const seguinte = letivo.proximo;');
	});

	it('não calcula mais o período no cliente (getPeriodoAtivo/proximoPeriodo)', () => {
		expect(fonte).not.toContain('getPeriodoAtivo');
		expect(fonte).not.toContain('proximoPeriodo(');
	});
});
