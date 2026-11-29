import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Fiação do Exportar PDF nas telas, que dependem do canvas xyflow e não montam no Node.
const view = readFileSync(new URL('./PlanoFormaturaView.svelte', import.meta.url), 'utf8');
const flow = readFileSync(new URL('./PlannerSvelteFlow.svelte', import.meta.url), 'utf8');

describe('Exportar PDF do Plano de Formatura', () => {
	it('gera o PDF vetorial a partir dos dados, como o Montador de Grade', () => {
		expect(view).toContain("from '$lib/utils/plano-pdf'");
		expect(view).toContain('gerarPlanoPdf(');
		expect(view).toContain('compartilharArquivo(');
		expect(view).toContain('baixarArquivo(');
		expect(view).not.toContain('window.print()');
		expect(view).not.toMatch(/import .*html2canvas/);
	});

	it('mantém a versão impressa para Ctrl+P', () => {
		expect(view).toContain('<PlanoFormaturaPrint');
	});

	it('canvas e impressão usam os mesmos rótulos de semestre', () => {
		expect(flow).toContain("from './plano-impressao'");
		for (const fn of ['rotuloSemestreEmCurso(', 'rotuloSemestrePlano(']) {
			expect(flow).toContain(fn);
		}
	});

	// O cabeçalho do canvas vem de calcularIntegralizacaoPorSemestre (carga, horas e IRA).
	it('o cabeçalho do canvas usa o cálculo de integralização do store', () => {
		expect(flow).toContain('calcularIntegralizacaoPorSemestre(');
		expect(flow).toContain('iraColunas');
	});
});
