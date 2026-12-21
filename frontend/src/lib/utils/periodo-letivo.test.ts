import { describe, it, expect } from 'vitest';
import { periodoAssinaturaMateria } from './periodo-letivo';

describe('periodoAssinaturaMateria', () => {
	it('oferta estimada (férias): grava no período que vai começar, não no encerrado', () => {
		expect(
			periodoAssinaturaMateria({ periodo: '2027.1', periodoOferta: '2026.2', ofertaEstimada: true })
		).toBe('2027.1');
	});
	it('oferta publicada: grava no período da oferta exibida', () => {
		expect(
			periodoAssinaturaMateria({ periodo: '2026.2', periodoOferta: '2026.2', ofertaEstimada: false })
		).toBe('2026.2');
	});
});
