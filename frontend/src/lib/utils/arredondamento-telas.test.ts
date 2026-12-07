import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Fiação das telas que não montam no Node (store do fluxograma, canvas, grade):
// o comportamento está em percentual-integralizacao.test.ts e ira.test.ts.
const ler = (caminho: string) => readFileSync(new URL(caminho, import.meta.url), 'utf8');

const chrome = ler('../components/fluxograma/layout/FluxogramViewportChrome.svelte');
const secao = ler('../components/fluxograma/dashboard/ProgressSummarySection.svelte');
const situacao = ler('../components/planejamento/SituacaoPanel.svelte');
const simulador = ler('../components/ira/SimuladorIra.svelte');
const plano = ler('../components/plano-formatura/PlanoFormaturaView.svelte');

describe('percentual de integralização nunca arredonda para cima', () => {
	it.each([
		['FluxogramViewportChrome', chrome],
		['ProgressSummarySection', secao]
	])('%s usa pct() e não Math.round no percentual', (_nome, fonte) => {
		expect(fonte).toContain("from '$lib/utils/percentual-integralizacao'");
		expect(fonte).toContain('pct(integralizacao.exigido.chTotal, integralizacao.realizado.chTotal)');
		expect(fonte).not.toMatch(/Math\.round\(\([^)]*\) \* 100\)/);
	});

	it('o "+Xh se aprovado nas MATR" também usa pct()', () => {
		expect(secao).toContain('pct(integralizacao.exigido.chTotal, simulacaoMatr.totalSimulado)');
	});

	it('SituacaoPanel usa pct() na barra de cada natureza', () => {
		expect(situacao).toContain('pct: pct(exigido, realizado)');
	});
});

describe('IRA calculado sempre com 4 casas', () => {
	it.each([
		['SimuladorIra', simulador],
		['PlanoFormaturaView', plano]
	])('%s formata o IRA com formatarIra, não com 2 casas', (_nome, fonte) => {
		expect(fonte).toContain('formatarIra(');
		expect(fonte).not.toMatch(/formatarNumeroIra\([^)]*, 2\)/);
	});
});
