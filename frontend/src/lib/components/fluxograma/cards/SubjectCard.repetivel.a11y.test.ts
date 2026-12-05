/**
 * #468: com `tentativa`, o card segue o status daquela matrícula, e não o do
 * código. Sufixo .a11y só para rodar no projeto jsdom do Vitest.
 */
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MateriaModel } from '$lib/types/materia';

vi.mock('$lib/stores/fluxograma.store.svelte', () => ({
	fluxogramaStore: {
		diagramLayoutRevision: 0,
		userFluxograma: null,
		state: {},
		completedCodes: new Set(),
		optatorias: new Map(),
		optativaPlanejadaSemestrePorCodigo: new Map(),
		// Pelo código, a disciplina já consta como aprovada.
		getSubjectStatus: () => 'completed',
		getSubjectUserData: () => undefined
	}
}));

const { default: SubjectCard } = await import('./SubjectCard.svelte');

beforeAll(() => {
	vi.stubGlobal('matchMedia', () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {}
	}));
});
afterEach(() => cleanup());

const materia = {
	idMateria: 1,
	codigoMateria: 'DSC0172',
	nomeMateria: 'Vigilância Epidemiológica Participativa',
	creditos: 2,
	nivel: 0
} as MateriaModel;

const card = (status: string) =>
	render(SubjectCard, {
		materia,
		tentativa: {
			codigoMateria: 'DSC0172',
			nomeMateria: materia.nomeMateria,
			creditos: 2,
			status,
			mencao: status === 'MATR' ? '-' : 'SS',
			professor: '',
			anoPeriodo: '2025.2'
		}
	}).container.textContent;

describe('SubjectCard: status da tentativa (#468)', () => {
	it('tentativa aprovada aparece como aprovada', () => {
		expect(card('APR')).toContain('Status: Aprovado');
	});

	it('tentativa em curso não herda a aprovação do código', () => {
		const texto = card('MATR');
		expect(texto).toContain('Status: Matriculado');
		expect(texto).not.toContain('Status: Aprovado');
	});
});
