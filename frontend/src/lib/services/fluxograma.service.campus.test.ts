import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase-data.service', () => ({
	supabaseDataService: {
		getAllCursos: vi.fn(async () => [
			{ id_curso: 7412, nome_curso: 'ENFERMAGEM', turno: 'DIURNO', campus: 'Darcy' },
			{ id_curso: 2684, nome_curso: 'TURISMO', turno: 'DIURNO', campus: null }
		]),
		getCursosComCreditos: vi.fn(async () => []),
		getMatrizesResumoPorCurso: vi.fn(async () => new Map())
	}
}));

import { fluxogramaService } from './fluxograma.service';

describe('getAllCursos', () => {
	it('expõe o campus do curso e usa null quando não há', async () => {
		const cursos = await fluxogramaService.getAllCursos();
		expect(cursos.map((c) => c.campus)).toEqual(['Darcy', null]);
	});
});
