import { describe, it, expect } from 'vitest';
import { extrairHistoricoIra } from './pdfParser';
import type { DisciplinaExtraida } from './pdfDataExtractor';

const d = (codigo: string, status: string, mencao: string, ano_periodo: string, creditos = 4) =>
	({ tipo_dado: 'Disciplina Regular', codigo, nome: `Nome ${codigo}`, status, mencao, ano_periodo, creditos }) as DisciplinaExtraida;

describe('extrairHistoricoIra', () => {
	it('guarda reprovações superadas, mas não CUMP/DISP/REPF nem trancamento', () => {
		const h = extrairHistoricoIra([
			d('A', 'REP', 'MI', '2023.2'),
			d('A', 'APR', 'SS', '2024.1'),
			d('B', 'REPF', 'SR', '2023.2'),
			d('C', 'CUMP', '-', ''),
			d('D', 'DISP', 'SS', '2023.1'),
			d('E', 'TRANC', '-', '2023.2'),
			d('F', 'MATR', '-', '2025.1')
		]);
		expect(h.registros.map((r) => `${r.codigo}:${r.mencao}`)).toEqual(['A:MI', 'A:SS']);
	});

	it('primeiroPeriodo é o mais antigo com período válido, inclusive de quem só trancou', () => {
		const h = extrairHistoricoIra([
			d('A', 'APR', 'MM', '2024.1'),
			d('B', 'TRANC', '-', '2023.2'),
			d('C', 'CUMP', '-', '')
		]);
		expect(h.primeiroPeriodo).toBe('2023.2');
	});

	it('sem nenhum período, primeiroPeriodo é null', () => {
		expect(extrairHistoricoIra([d('C', 'CUMP', '-', '')]).primeiroPeriodo).toBeNull();
	});
});
