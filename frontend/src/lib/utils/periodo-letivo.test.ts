import { describe, it, expect } from 'vitest';
import { periodoAnterior, periodoAssinaturaMateria } from './periodo-letivo';

describe('periodoAnterior', () => {
	it('AAAA.2 → AAAA.1 → (AAAA-1).2; verão → AAAA.2', () => {
		expect(periodoAnterior('2026.2')).toBe('2026.1');
		expect(periodoAnterior('2027.1')).toBe('2026.2');
		expect(periodoAnterior('2026.4')).toBe('2026.2');
	});
});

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
