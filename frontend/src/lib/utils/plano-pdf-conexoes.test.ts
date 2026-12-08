import { describe, expect, it } from 'vitest';
import { MM_POR_PX_CSS, nomeArquivoPlanoPdfConexoes, paginaEmMm } from './plano-pdf-conexoes';

describe('paginaEmMm', () => {
	it('converte px CSS (canvas ÷ escala) em mm a 96 dpi', () => {
		const p = paginaEmMm(2000, 1000, 2);
		expect(p.larguraMm).toBeCloseTo(1000 * MM_POR_PX_CSS);
		expect(p.alturaMm).toBeCloseTo(500 * MM_POR_PX_CSS);
		expect(p.orientacao).toBe('landscape');
	});

	it('quadro mais alto que largo vira retrato', () => {
		expect(paginaEmMm(300, 900, 3).orientacao).toBe('portrait');
	});
});

describe('nomeArquivoPlanoPdfConexoes', () => {
	it('distingue do PDF em lista pelo sufixo', () => {
		expect(nomeArquivoPlanoPdfConexoes('Engenharia Elétrica')).toBe(
			'plano-formatura-engenharia-eletrica-conexoes.pdf'
		);
		expect(nomeArquivoPlanoPdfConexoes(null)).toBe('plano-formatura-conexoes.pdf');
	});
});
