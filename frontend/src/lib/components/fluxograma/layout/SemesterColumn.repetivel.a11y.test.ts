/**
 * #468: disciplina repetível aprovada antes e matriculada de novo. Cada card da
 * coluna segue o status da própria tentativa, e a que está em curso não soma
 * horas concluídas. Sufixo .a11y só para rodar no projeto jsdom do Vitest.
 */
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CursoModel } from '$lib/types/curso';
import type { MateriaModel } from '$lib/types/materia';

const estado = vi.hoisted(() => ({
	auth: { user: null as unknown, isAuthenticated: true, isAnonymous: false, isLoading: false, error: null },
	subs: new Set<(v: unknown) => void>(),
	curso: null as unknown
}));

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: { getCourseData: async () => estado.curso }
}));
vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			estado.subs.add(fn);
			fn(estado.auth);
			return () => estado.subs.delete(fn);
		},
		getUser: () => estado.auth.user,
		setUser: () => {}
	}
}));
vi.mock('$lib/services/materias.service', () => ({ getMateriasByCodigos: async () => [] }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('$lib/utils/screenshot', () => ({ captureScreenshot: vi.fn() }));

const { fluxogramaStore: store } = await import('$lib/stores/fluxograma.store.svelte');
const { default: SemesterColumn } = await import('./SemesterColumn.svelte');

beforeAll(() => {
	vi.stubGlobal('matchMedia', () => ({
		matches: false,
		addEventListener() {},
		removeEventListener() {}
	}));
});
afterEach(() => cleanup());

const tentativa = (status: string, anoPeriodo: string) => ({
	codigoMateria: 'DSC0172',
	nomeMateria: 'Vigilância Epidemiológica Participativa',
	creditos: 2,
	status,
	mencao: status === 'MATR' ? '-' : 'SS',
	professor: '',
	anoPeriodo
});

async function carregar() {
	estado.curso = {
		nomeCurso: 'X',
		matrizCurricular: '1',
		idCurso: 10,
		totalCreditos: 240,
		classificacao: '',
		tipoCurso: '',
		semestres: 10,
		materias: [] as MateriaModel[],
		equivalencias: [],
		preRequisitos: [],
		coRequisitos: []
	} as CursoModel;
	estado.auth = {
		...estado.auth,
		user: {
			idUser: 1,
			optativasManuais: [],
			dadosFluxograma: {
				dadosFluxograma: [[tentativa('APR', '2025.1'), tentativa('MATR', '2025.2')]]
			}
		}
	};
	estado.subs.forEach((fn) => fn(estado.auth));
	await store.loadCourseData('X');
	if (!store.state.showModulosLivres) store.toggleShowModulosLivres();
}

async function coluna(semestre: number) {
	await carregar();
	return render(SemesterColumn, {
		semester: semestre,
		subjects: [],
		extrasCursadas: store.extrasCursadasBySemester.get(semestre)
	}).container.textContent;
}

describe('SemesterColumn: repetível aprovada e em curso (#468)', () => {
	it('a tentativa aprovada aparece como concluída e soma as horas', async () => {
		const texto = await coluna(1);
		expect(texto).toContain('Status: Aprovado');
		expect(texto).toContain('30 / 30h');
	});

	it('a tentativa em curso aparece como matriculada e não soma horas', async () => {
		const texto = await coluna(2);
		expect(texto).toContain('Status: Matriculado');
		expect(texto).not.toContain('Status: Aprovado');
		expect(texto).toContain('0 / 30h');
	});
});
