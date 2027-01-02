import { describe, expect, it } from 'vitest';
import type { SemestrePlano } from '$lib/types/plano-formatura';
import { rotuloSemestrePlano } from './plano-impressao';

const sem = (extra: Partial<SemestrePlano>): SemestrePlano => ({
	indice: 0,
	tipo: 'estimado',
	creditos: 8,
	materias: [],
	...extra
});

describe('coluna de verão no plano', () => {
	it('tem rótulo próprio e não desloca a numeração dos semestres', () => {
		expect(rotuloSemestrePlano(sem({ tipo: 'verao', indice: -1, semestre: '2026.4' }), 0, 5, true)).toBe(
			'Verão (2026.4)'
		);
		expect(rotuloSemestrePlano(sem({ tipo: 'recomendado', semestre: '2027.1' }), 1, 5, true)).toBe(
			'Semestre 6 (2027.1) — Recomendado'
		);
	});
});
