/** SemestrePlanCard renderizado no servidor (svelte/server): o número do semestre. */
import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import SemestrePlanCard from './SemestrePlanCard.svelte';
import type { SemestrePlano } from '$lib/types/plano-formatura';

const texto = (html: string) =>
	html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');

const semestre = (extra: Partial<SemestrePlano> = {}): SemestrePlano => ({
	indice: 0,
	tipo: 'recomendado',
	creditos: 0,
	materias: [],
	...extra
});

describe('SemestrePlanCard: número do semestre', () => {
	it('usa o numeroSemestre do backend (2027.1 depois do 8º em 2026.2 é o 9º)', () => {
		const { body } = render(SemestrePlanCard, {
			props: { semestre: semestre({ semestre: '2027.1', numeroSemestre: 9 }), index: 0, semestreAtual: 8 }
		});
		expect(texto(body)).toContain('Semestre 9 (Recomendado)');
	});

	it('plano sem o campo (legado) mantém a conta antiga: atual + índice + 1', () => {
		const { body } = render(SemestrePlanCard, {
			props: { semestre: semestre({ indice: 1, tipo: 'estimado' }), index: 1, semestreAtual: 8 }
		});
		expect(texto(body)).toContain('Semestre 10 (Estimado)');
	});
});
