import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/svelte';

vi.mock('$lib/services/supabase-data.service', () => ({
	supabaseDataService: {
		getAllCursos: vi.fn(async () => [
			{ id_curso: 7412, campus: 'Darcy' },
			{ id_curso: 7072, campus: 'Ceilândia' }
		])
	}
}));
import Modal from './CourseSelectionModal.svelte';

afterEach(cleanup);

describe('CourseSelectionModal — campus', () => {
	it('distingue cursos homônimos pelo campus', async () => {
		const { getByRole } = render(Modal, {
			open: true,
			courseError: {
				type: 'COURSE_SELECTION',
				message: 'Selecione',
				cursos_disponiveis: [
					{ nome_curso: 'ENFERMAGEM', id_curso: 7412, matriz_curricular: '7412/1' },
					{ nome_curso: 'ENFERMAGEM', id_curso: 7072, matriz_curricular: '7072/2' }
				]
			},
			onselect: () => {},
			onclose: () => {}
		});

		await waitFor(() => {
			const texto = getByRole('dialog').textContent?.replace(/\s+/g, ' ') ?? '';
			expect(texto).toContain('ENFERMAGEM · Darcy— 7412/1');
			expect(texto).toContain('ENFERMAGEM · Ceilândia— 7072/2');
		});
	});
});
