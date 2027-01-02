/**
 * Modo "Todas" no celular: zoom de visão geral ao entrar (e volta ao sair) no
 * FluxogramContainer, e a faixa "Libera" do FluxogramViewportChrome. Sufixo .a11y
 * só para rodar no projeto jsdom do Vitest.
 */
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
const { default: FluxogramContainer } = await import('./FluxogramContainer.svelte');
const { default: FluxogramViewportChrome } = await import('./FluxogramViewportChrome.svelte');
const { default: TodasLiberaFaixa } = await import('./TodasLiberaFaixa.svelte');
const { TODAS_MIN_ZOOM } = await import('$lib/utils/fluxogram-viewport');

const rectOriginal = Element.prototype.getBoundingClientRect;
const largura = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth');

beforeAll(() => {
	// celular: modo compacto (rolagem nativa + chrome de toque)
	vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
	vi.stubGlobal(
		'ResizeObserver',
		class {
			observe() {}
			unobserve() {}
			disconnect() {}
		}
	);
	Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get: () => 390 });
	// colunas a cada 300 px (já com o zoom aplicado)
	Element.prototype.getBoundingClientRect = function (this: Element) {
		const sem = Number((this as HTMLElement).dataset?.semester ?? 0);
		const z = store.state.zoomLevel;
		return { left: sem * 300 * z, right: 0, top: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0, toJSON() {} } as DOMRect;
	};
});
afterAll(() => {
	Element.prototype.getBoundingClientRect = rectOriginal;
	if (largura) Object.defineProperty(HTMLElement.prototype, 'clientWidth', largura);
});
afterEach(() => {
	cleanup();
	vi.useRealTimers();
	store.setHoveredSubject(null);
	store.setConnectionMode('direct');
});

const materia = (codigo: string, nome: string, id: number, nivel: number, pre: string[] = []): MateriaModel => ({
	ementa: '',
	idMateria: id,
	nomeMateria: nome,
	codigoMateria: codigo,
	nivel,
	creditos: 4,
	preRequisitos: pre.map((c, i) => ({ ...materia(c, c, 100 + i, 1) }))
});

async function carregar() {
	estado.curso = {
		nomeCurso: 'X',
		matrizCurricular: '1',
		idCurso: 10,
		totalCreditos: 240,
		classificacao: '',
		tipoCurso: '',
		semestres: 3,
		materias: [
			materia('APC0001', 'Algoritmos', 1, 1),
			materia('OOP0002', 'Orientação a Objetos', 2, 2, ['APC0001']),
			materia('EDA0003', 'Estruturas de Dados', 3, 3, ['APC0001'])
		],
		equivalencias: [],
		preRequisitos: [],
		coRequisitos: []
	} as CursoModel;
	await store.loadCourseData('X');
}

describe('modo Todas no celular', () => {
	it('ao entrar afasta o zoom para caber 2 semestres e, ao sair, volta o zoom de antes', async () => {
		await carregar();
		vi.useFakeTimers();
		render(FluxogramContainer, {});
		await tick();
		store.setZoom(0.9);
		await tick();
		store.setConnectionMode('all');
		await tick();
		vi.advanceTimersByTime(500);
		await tick();
		// 390 / (2 × 300) = 0,65
		expect(store.state.zoomLevel).toBeCloseTo(0.65);
		expect(store.state.zoomLevel).toBeGreaterThanOrEqual(TODAS_MIN_ZOOM);
		store.setConnectionMode('direct');
		await tick();
		expect(store.state.zoomLevel).toBeCloseTo(0.9);
	});

	it('a faixa "Libera" lista o que a matéria tocada libera e fecha no X', async () => {
		await carregar();
		const { getByRole, queryByRole } = render(FluxogramViewportChrome, {});
		store.setConnectionMode('all');
		store.setHoveredSubject('APC0001');
		await tick();
		const faixa = getByRole('region', { name: /Algoritmos libera/ });
		expect(faixa.textContent).toContain('Libera 2');
		expect(faixa.textContent).toMatch(/OOP0002 · 2º sem\..*EDA0003 · 3º sem\./s);
		await fireEvent.click(getByRole('button', { name: 'Fechar' }));
		expect(queryByRole('region', { name: /libera/ })).toBeNull();
	});

	it('fora do modo Todas a faixa não aparece', async () => {
		await carregar();
		const { queryByRole } = render(FluxogramViewportChrome, {});
		store.setConnectionMode('direct');
		store.setHoveredSubject('APC0001');
		await tick();
		expect(queryByRole('region', { name: /libera/ })).toBeNull();
	});

	it('matéria que não libera nada avisa em vez de lista vazia', async () => {
		await carregar();
		const { getByRole } = render(TodasLiberaFaixa, {});
		store.setConnectionMode('all');
		store.setHoveredSubject('EDA0003');
		await tick();
		expect(getByRole('region', { name: /Estruturas de Dados libera/ }).textContent).toContain(
			'Não é pré-requisito de outra matéria da grade.'
		);
	});
});
