/**
 * SubjectClassesTab: a oferta é consultada sem período explícito (o service usa
 * `periodoOferta`) e, quando a oferta é estimada (férias), o aviso aparece.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	getPeriodoLetivo: vi.fn(),
	getOfertaDeMateria: vi.fn()
}));

vi.mock('$lib/services/turmas.service', () => ({ getPeriodoLetivo: mocks.getPeriodoLetivo }));
vi.mock('$lib/services/oferta-turmas.service', () => ({
	getOfertaDeMateria: mocks.getOfertaDeMateria
}));
vi.mock('$lib/stores/vaga-assinaturas.store.svelte', () => ({
	vagaAssinaturasStore: { carregado: true, load: vi.fn() }
}));

import SubjectClassesTab from './SubjectClassesTab.svelte';

const materia = { idMateria: 42, codigoMateria: 'CIC0004' } as never;
const courseData = { equivalencias: [] } as never;

const letivo = (ofertaEstimada: boolean) => ({
	periodo: '2027.1',
	proximo: '2027.2',
	emAulas: false,
	periodoOferta: ofertaEstimada ? '2026.2' : '2027.1',
	ofertaEstimada,
	fase: 'ferias',
	janelas: { matricula: null, rematricula: null, matriculaExtraordinaria: null }
});

beforeEach(() => {
	mocks.getOfertaDeMateria.mockResolvedValue([]);
});
afterEach(() => {
	cleanup();
	vi.clearAllMocks();
});

describe('SubjectClassesTab', () => {
	it('oferta estimada: mostra o aviso com o período da oferta e o que vai começar', async () => {
		mocks.getPeriodoLetivo.mockResolvedValue(letivo(true));

		render(SubjectClassesTab, { materia, courseData, isActive: true });

		const aviso = await screen.findByTestId('aviso-oferta-estimada');
		expect(aviso.textContent).toContain('2026.2');
		expect(aviso.textContent).toContain('2027.1');
		expect(aviso.textContent).toContain('estimativa');
	});

	it('consulta a oferta sem período explícito (o service usa periodoOferta)', async () => {
		mocks.getPeriodoLetivo.mockResolvedValue(letivo(true));

		render(SubjectClassesTab, { materia, courseData, isActive: true });

		await waitFor(() => expect(mocks.getOfertaDeMateria).toHaveBeenCalledTimes(1));
		expect(mocks.getOfertaDeMateria).toHaveBeenCalledWith('CIC0004', 42, []);
	});

	it('oferta real (sem estimativa): não mostra aviso', async () => {
		mocks.getPeriodoLetivo.mockResolvedValue(letivo(false));

		render(SubjectClassesTab, { materia, courseData, isActive: true });

		await waitFor(() => expect(mocks.getPeriodoLetivo).toHaveBeenCalled());
		await waitFor(() => expect(screen.queryByText('Carregando turmas...')).toBeNull());
		expect(screen.queryByTestId('aviso-oferta-estimada')).toBeNull();
	});

	it('falha ao obter o período: sem aviso e a lista segue carregando', async () => {
		mocks.getPeriodoLetivo.mockRejectedValue(new Error('offline'));

		render(SubjectClassesTab, { materia, courseData, isActive: true });

		await waitFor(() => expect(mocks.getOfertaDeMateria).toHaveBeenCalled());
		expect(screen.queryByTestId('aviso-oferta-estimada')).toBeNull();
	});

	it('aba inativa não consulta nada', () => {
		render(SubjectClassesTab, { materia, courseData, isActive: false });

		expect(mocks.getPeriodoLetivo).not.toHaveBeenCalled();
		expect(mocks.getOfertaDeMateria).not.toHaveBeenCalled();
	});
});
