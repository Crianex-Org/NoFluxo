import { describe, it, expect } from 'vitest';
import { avisoOfertaEstimada } from './periodo-letivo';

describe('avisoOfertaEstimada', () => {
	it('mostra o aviso quando a oferta é estimada', () => {
		expect(
			avisoOfertaEstimada({ periodo: '2027.1', periodoOferta: '2026.2', ofertaEstimada: true })
		).toBe('Oferta de 2026.2 (estimativa) — as turmas de 2027.1 ainda não foram publicadas');
	});
	it('sem estimativa (ou sem dados) não há aviso', () => {
		expect(
			avisoOfertaEstimada({ periodo: '2027.1', periodoOferta: '2027.1', ofertaEstimada: false })
		).toBeNull();
		expect(avisoOfertaEstimada(null)).toBeNull();
	});
});
