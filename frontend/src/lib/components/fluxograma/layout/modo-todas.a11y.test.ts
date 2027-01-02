/**
 * Modo "Todas" da tela: o layout calculado por PrerequisiteConnections vai para o
 * store (`layoutModoTodas`), e SemesterColumn/SubjectCard o aplicam (ordem dos
 * cards, margem do vão, rodapé de co-requisito). Sufixo .a11y só para rodar no
 * projeto jsdom do Vitest. O desenho das setas em si é coberto pelo e2e
 * `tests-e2e/setas-tela-todas.spec.ts`.
 */
import { cleanup, render } from '@testing-library/svelte';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { CursoModel } from '$lib/types/curso';
import type { MateriaModel } from '$lib/types/materia';

const estado = vi.hoisted(() => ({
	auth: { user: null as unknown, isAuthenticated: false, isLoading: false, error: null },
	curso: null as unknown
}));

vi.mock('$lib/services/fluxograma.service', () => ({
	fluxogramaService: { getCourseData: async () => estado.curso }
}));
vi.mock('$lib/stores/auth', () => ({
	authStore: {
		subscribe: (fn: (v: unknown) => void) => {
			fn(estado.auth);
			return () => {};
		},
		getUser: () => null,
		setUser: () => {}
	}
}));
vi.mock('$lib/services/materias.service', () => ({ getMateriasByCodigos: async () => [] }));
vi.mock('svelte-sonner', () => ({ toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('$lib/utils/screenshot', () => ({ captureScreenshot: vi.fn() }));

const { fluxogramaStore: store } = await import('$lib/stores/fluxograma.store.svelte');
const { default: SemesterColumn } = await import('./SemesterColumn.svelte');
const { default: PrerequisiteConnections } = await import('./PrerequisiteConnections.svelte');
// SubjectCard é renderizado pela coluna; o import explícito liga o teste ao componente
await import('../cards/SubjectCard.svelte');

beforeAll(() => {
	vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => {
	cleanup();
	store.setLayoutModoTodas(null);
	store.setConnectionMode('direct');
});

const materia = (codigo: string, nome: string, id: number): MateriaModel => ({
	ementa: '',
	idMateria: id,
	nomeMateria: nome,
	codigoMateria: codigo,
	nivel: 1,
	creditos: 4
});

async function carregar() {
	estado.curso = {
		nomeCurso: 'X',
		matrizCurricular: '1',
		idCurso: 10,
		totalCreditos: 240,
		classificacao: '',
		tipoCurso: '',
		semestres: 2,
		materias: [materia('AAA0001', 'Primeira', 1), materia('BBB0002', 'Segunda', 2)],
		equivalencias: [],
		preRequisitos: [],
		coRequisitos: []
	} as CursoModel;
	await store.loadCourseData('X');
}

const layout = (posicao: [string, number][], margem = 0) => ({
	posicao: new Map(posicao),
	rodapes: new Map([
		[
			'BBB0002',
			[
				{
					rotulo: 'Cursar junto com:',
					tipo: 'co' as const,
					itens: [{ codigo: 'CCC0003', semestre: 3, tipo: 'co' as const }]
				}
			]
		]
	]),
	alturaPortas: new Map([['AAA0001', 60]]),
	margem: new Map([[1, margem]]),
	cores: { origem: new Map<string, string>(), neutra: '#888', co: '#999', rotulo: '#555' }
});

function codigosNaOrdem(container: HTMLElement) {
	return [...container.querySelectorAll<HTMLElement>('[data-subject-code]')].map(
		(el) => el.dataset.subjectCode
	);
}

async function coluna() {
	await carregar();
	return render(SemesterColumn, { semester: 1, subjects: store.subjectsBySemester.get(1) ?? [] });
}

describe('modo Todas: layout aplicado pela coluna e pelo card', () => {
	it('o store guarda e limpa o layout', () => {
		store.setLayoutModoTodas(layout([]));
		expect(store.layoutModoTodas?.posicao.size).toBe(0);
		store.setLayoutModoTodas(null);
		expect(store.layoutModoTodas).toBeNull();
	});

	it('no modo Todas a coluna segue a ordem do plano, ganha margem e o card mostra o rodapé', async () => {
		store.setConnectionMode('all');
		store.setLayoutModoTodas(layout([['BBB0002', 0], ['AAA0001', 1]], 40));
		const { container } = await coluna();
		expect(codigosNaOrdem(container)).toEqual(['BBB0002', 'AAA0001']);
		expect(container.innerHTML).toContain('margin-right: 40px');
		const rodape = container.querySelector('[data-rodape-todas]');
		expect(rodape?.textContent).toContain('Cursar junto com:');
		expect(rodape?.textContent).toContain('CCC0003');
	});

	it('fora do modo Todas o layout é ignorado: ordem natural e sem rodapé', async () => {
		store.setConnectionMode('direct');
		store.setLayoutModoTodas(layout([['BBB0002', 0], ['AAA0001', 1]], 40));
		const { container } = await coluna();
		expect(codigosNaOrdem(container)).toEqual(['AAA0001', 'BBB0002']);
		expect(container.querySelector('[data-rodape-todas]')).toBeNull();
	});

	it('desmontar o diagrama limpa o layout para não reordenar outra tela', async () => {
		await carregar();
		store.setLayoutModoTodas(layout([['AAA0001', 0]]));
		const { unmount } = render(PrerequisiteConnections, { container: null });
		unmount();
		expect(store.layoutModoTodas).toBeNull();
	});
});
