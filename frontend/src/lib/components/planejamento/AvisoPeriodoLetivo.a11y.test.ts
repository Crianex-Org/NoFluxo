import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import AvisoPeriodoLetivo from './AvisoPeriodoLetivo.svelte';
import type { PeriodoLetivo } from '$lib/utils/periodo-letivo';

const base: PeriodoLetivo = {
	periodo: '2027.1',
	proximo: '2027.2',
	emAulas: false,
	periodoOferta: '2027.1',
	ofertaEstimada: false,
	fase: 'ferias',
	janelas: { matricula: null, rematricula: null, matriculaExtraordinaria: null }
};
const AGORA = new Date('2027-01-10T12:00:00-03:00');

afterEach(cleanup);

describe('AvisoPeriodoLetivo', () => {
	it('em aulas e sem estimativa: não renderiza nada', () => {
		const { container } = render(AvisoPeriodoLetivo, {
			letivo: { ...base, emAulas: true, fase: 'em_aulas' },
			agora: AGORA
		});
		expect(container.querySelector('[data-testid="aviso-periodo-letivo"]')).toBeNull();
	});

	it('letivo nulo não renderiza nada', () => {
		const { container } = render(AvisoPeriodoLetivo, { letivo: null });
		expect(container.querySelector('[data-testid="aviso-periodo-letivo"]')).toBeNull();
	});

	it('férias: "Período sem aulas" + janelas conhecidas e "não divulgadas"', () => {
		render(AvisoPeriodoLetivo, {
			letivo: {
				...base,
				janelas: {
					matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: '2027-03-01T23:59:00-03:00' },
					rematricula: null,
					matriculaExtraordinaria: null
				}
			},
			agora: AGORA
		});
		const fase = screen.getByTestId('aviso-fase-periodo');
		expect(fase.textContent).toContain('Período sem aulas');
		expect(fase.textContent).toContain('Matrícula: 24/02 a 01/03');
		expect(fase.textContent).toContain('Rematrícula: datas ainda não divulgadas');
		expect(screen.queryByTestId('aviso-oferta-estimada')).toBeNull();
	});

	it('matrícula aberta mostra o prazo', () => {
		render(AvisoPeriodoLetivo, {
			letivo: {
				...base,
				fase: 'matricula',
				janelas: {
					matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: '2027-03-01T23:59:00-03:00' },
					rematricula: null,
					matriculaExtraordinaria: null
				}
			},
			agora: new Date('2027-02-27T10:00:00-03:00')
		});
		const fase = screen.getByTestId('aviso-fase-periodo');
		expect(fase.textContent).toContain('Matrícula em andamento');
		expect(fase.textContent).toContain('Matrícula aberta até 01/03 23:59');
	});

	it('férias com dataInicio: rótulo "2027.1 começa em 15/03"', () => {
		render(AvisoPeriodoLetivo, { letivo: { ...base, dataInicio: '2027-03-15' }, agora: AGORA });
		expect(screen.getByTestId('aviso-fase-periodo').textContent).toContain(
			'Período sem aulas — 2027.1 começa em 15/03'
		);
	});

	it('origemFase proximo: janelas citam o período do próximo', () => {
		render(AvisoPeriodoLetivo, {
			letivo: {
				...base,
				periodo: '2026.1',
				proximo: '2026.2',
				emAulas: true,
				fase: 'matricula',
				origemFase: 'proximo',
				janelasProximo: {
					matricula: { inicio: '2026-06-24T08:00:00-03:00', fim: '2026-06-30T23:59:00-03:00' },
					rematricula: null,
					matriculaExtraordinaria: null
				}
			},
			agora: new Date('2026-06-20T12:00:00-03:00')
		});
		const fase = screen.getByTestId('aviso-fase-periodo');
		expect(fase.textContent).toContain('Matrícula 2026.2: 24/06 a 30/06');
		expect(fase.querySelectorAll('li')).toHaveLength(1);
	});

	it('em aulas com janelas futuras do próximo: mostra no máx. 3 linhas', () => {
		render(AvisoPeriodoLetivo, {
			letivo: {
				...base,
				emAulas: true,
				fase: 'em_aulas',
				periodo: '2026.2',
				proximo: '2027.1',
				janelasProximo: {
					matricula: { inicio: '2027-02-24T08:00:00-03:00', fim: '2027-03-01T23:59:00-03:00' },
					rematricula: { inicio: '2027-03-05T08:00:00-03:00', fim: '2027-03-08T18:00:00-03:00' },
					matriculaExtraordinaria: { inicio: '2027-03-10T08:00:00-03:00', fim: '2027-03-15T18:00:00-03:00' }
				}
			},
			agora: new Date('2026-11-01T12:00:00-03:00')
		});
		const fase = screen.getByTestId('aviso-fase-periodo');
		expect(fase.textContent).toContain('Matrícula 2027.1: 24/02 a 01/03');
		expect(fase.querySelectorAll('li').length).toBeLessThanOrEqual(3);
	});

	it('em aulas com janelasProximo vazias: nada', () => {
		const { container } = render(AvisoPeriodoLetivo, {
			letivo: { ...base, emAulas: true, fase: 'em_aulas', janelasProximo: base.janelas },
			agora: AGORA
		});
		expect(container.querySelector('[data-testid="aviso-periodo-letivo"]')).toBeNull();
	});

	it('férias + oferta estimada: um único bloco com os dois avisos', () => {
		const { container } = render(AvisoPeriodoLetivo, {
			letivo: { ...base, periodoOferta: '2026.2', ofertaEstimada: true },
			agora: AGORA
		});
		expect(container.querySelectorAll('[data-testid="aviso-periodo-letivo"]')).toHaveLength(1);
		expect(screen.getByTestId('aviso-fase-periodo')).toBeTruthy();
		expect(screen.getByTestId('aviso-oferta-estimada').textContent).toContain('Oferta de 2026.2');
	});

	it('só estimativa (em aulas): mostra apenas a oferta estimada', () => {
		render(AvisoPeriodoLetivo, {
			letivo: { ...base, fase: 'em_aulas', periodoOferta: '2026.2', ofertaEstimada: true },
			agora: AGORA
		});
		expect(screen.queryByTestId('aviso-fase-periodo')).toBeNull();
		expect(screen.getByTestId('aviso-oferta-estimada')).toBeTruthy();
	});
});
