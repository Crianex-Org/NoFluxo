import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Fiação do Exportar PDF (#313) nas telas, que dependem do canvas xyflow e não montam no Node.
const view = readFileSync(new URL('./PlanoFormaturaView.svelte', import.meta.url), 'utf8');
const flow = readFileSync(new URL('./PlannerSvelteFlow.svelte', import.meta.url), 'utf8');

describe('Exportar PDF do Plano de Formatura', () => {
	it('imprime a versão dedicada em vez de fotografar o canvas', () => {
		expect(view).toContain('window.print()');
		expect(view).toContain('<PlanoFormaturaPrint');
		expect(view).not.toMatch(/import .*html2canvas/);
	});

	it('canvas e impressão usam os mesmos rótulos e % integralizado', () => {
		expect(flow).toContain("from './plano-impressao'");
		for (const fn of ['rotuloSemestreEmCurso(', 'rotuloSemestrePlano(', 'criarPctIntegralizado(']) {
			expect(flow).toContain(fn);
		}
	});
});
