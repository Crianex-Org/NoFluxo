import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';

const curso = (idCurso: number, campus: string | null) => ({
	idCurso,
	nomeCurso: 'ENFERMAGEM',
	campus,
	matrizCurricular: `${idCurso}/1`,
	tipoCurso: 'Enfermeiro',
	turno: 'DIURNO'
});

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: {
		getAllCursos: vi.fn(async () => [curso(7412, 'Darcy'), curso(7072, 'Ceilândia'), curso(1, null)])
	}
}));
vi.mock('$lib/services/supabase-data.service', () => ({ supabaseDataService: {} }));
vi.mock('$lib/stores/fluxograma.store.svelte', () => ({ fluxogramaStore: {} }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
import Modal from './DuplaDiplomacaoModal.svelte';

afterEach(cleanup);

const nomes = () =>
	screen
		.queryAllByText(/^ENFERMAGEM/)
		.map((e) => e.textContent?.replace(/\s+/g, ' ').trim());

describe('DuplaDiplomacaoModal — campus', () => {
	it('distingue homônimos e permite buscar pelo campus', async () => {
		render(Modal, { open: true, onclose: () => {} });
		await waitFor(() =>
			expect(nomes()).toEqual(['ENFERMAGEM · Darcy', 'ENFERMAGEM · Ceilândia', 'ENFERMAGEM'])
		);

		await fireEvent.input(screen.getByRole('searchbox'), { target: { value: 'ceilandia' } });

		expect(nomes()).toEqual(['ENFERMAGEM · Ceilândia']);
	});
});
