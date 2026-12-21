/**
 * A busca de turmas guarda o período letivo, mostra o aviso e rotula a oferta com
 * `periodoOferta` (o semestre realmente consultado), não com o que vai começar.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const fonte = readFileSync(new URL('./+page.svelte', import.meta.url), 'utf8');

describe('/planejamento/turmas — aviso do período letivo', () => {
	it('renderiza <AvisoPeriodoLetivo letivo={letivoAtual}> no cabeçalho', () => {
		expect(fonte).toContain('<AvisoPeriodoLetivo letivo={letivoAtual}');
		expect(fonte).toContain("import AvisoPeriodoLetivo from '$lib/components/planejamento/AvisoPeriodoLetivo.svelte'");
	});

	it('separa o período do estado salvo (periodo) do da consulta (periodoOferta)', () => {
		expect(fonte).toContain('periodo = l.periodo;');
		expect(fonte).toContain('periodoOferta = l.periodoOferta;');
		expect(fonte).toContain('letivoAtual = l;');
	});

	it('o subtítulo mostra o período da oferta, não o vigente', () => {
		expect(fonte).toContain('{#if periodoOferta} de <span class="font-mono">{periodoOferta}</span>');
		expect(fonte).not.toContain('getPeriodoAtivo');
	});
});
