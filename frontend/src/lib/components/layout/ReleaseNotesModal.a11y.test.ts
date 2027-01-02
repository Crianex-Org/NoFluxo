// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/svelte';

const { mem, goto } = vi.hoisted(() => {
	const mem = new Map<string, string>();
	Object.defineProperty(window, 'localStorage', {
		configurable: true,
		value: {
			getItem: (k: string) => mem.get(k) ?? null,
			setItem: (k: string, v: string) => void mem.set(k, String(v)),
			removeItem: (k: string) => void mem.delete(k),
			clear: () => mem.clear()
		}
	});
	Element.prototype.animate = function () {
		const a = { onfinish: null as null | (() => void), cancel() {}, finished: Promise.resolve() };
		queueMicrotask(() => a.onfinish?.());
		return a as unknown as Animation;
	};
	return { mem, goto: vi.fn() };
});

// jsdom não tem Web Animations: as transições viram instantâneas.
vi.mock('svelte/transition', () => ({
	fade: () => ({ duration: 0 }),
	fly: () => ({ duration: 0 })
}));
vi.mock('$app/environment', () => ({ browser: true, dev: false }));
vi.mock('$app/navigation', () => ({ goto }));
vi.mock('$lib/stores/auth', async () => {
	const { writable } = await import('svelte/store');
	return { authStore: writable({ user: null, isLoading: false }) };
});

import ReleaseNotesModal from './ReleaseNotesModal.svelte';
import { authStore } from '$lib/stores/auth';
import {
	RELEASE_ID,
	RELEASE_TITULO,
	RELEASE_DESTAQUES,
	RELEASE_FUTURO,
	FLUXOGRAMA_SCHEMA_VERSION
} from '$lib/config/release';
import { ROUTES } from '$lib/config/routes';
import { DURACAO_ABERTURA_MS, movimentoReduzido } from './ReleaseAbertura.svelte';

type Estado = { user: unknown; isLoading: boolean };
const definir = (e: Estado) => (authStore as unknown as { set: (e: Estado) => void }).set(e);
const usuario = (schemaVersion?: number) => ({
	idUser: 7,
	dadosFluxograma: schemaVersion === undefined ? null : { schemaVersion }
});
const CHAVE = 'nofluxo:release-vista:7';
const botao = (c: HTMLElement, texto: string) =>
	[...c.querySelectorAll('button')].find((b) => b.textContent?.trim() === texto);

beforeEach(() => {
	mem.clear();
	goto.mockClear();
	definir({ user: null, isLoading: false });
});
afterEach(cleanup);

describe('ReleaseNotesModal', () => {
	it('prévia: diálogo nomeado com destaques, o que vem a seguir e a nota da equipe', () => {
		const { container } = render(ReleaseNotesModal, { props: { previsualizar: true } });
		const dialogo = container.querySelector('[role="dialog"]');
		expect(dialogo?.getAttribute('aria-modal')).toBe('true');
		expect(dialogo?.getAttribute('aria-label')).toBe(RELEASE_TITULO);
		const texto = container.textContent ?? '';
		for (const d of RELEASE_DESTAQUES) expect(texto).toContain(d.titulo);
		expect(texto).toContain(RELEASE_FUTURO!.titulo);
		expect(texto).toContain('sonho possível');
		expect(botao(container, 'Explorar as novidades')).toBeTruthy();
		expect(container.querySelector('button[aria-label="Fechar"]')).toBeTruthy();
	});

	it('sem login e sem prévia não aparece', () => {
		const { container } = render(ReleaseNotesModal);
		expect(container.querySelector('[role="dialog"]')).toBeNull();
	});

	it('aparece uma vez por usuário: fechar grava o release visto', async () => {
		definir({ user: usuario(FLUXOGRAMA_SCHEMA_VERSION), isLoading: false });
		const { container } = render(ReleaseNotesModal);
		await fireEvent.click(botao(container, 'Explorar as novidades')!);
		expect(mem.get(CHAVE)).toBe(RELEASE_ID);
		expect(container.querySelector('[role="dialog"]')).toBeNull();
		cleanup();
		expect(render(ReleaseNotesModal).container.querySelector('[role="dialog"]')).toBeNull();
	});

	it('na página de prévia a instância do layout não duplica o modal', () => {
		definir({ user: usuario(FLUXOGRAMA_SCHEMA_VERSION), isLoading: false });
		window.history.pushState({}, '', '/dev/novidades');
		try {
			expect(render(ReleaseNotesModal).container.querySelector('[role="dialog"]')).toBeNull();
		} finally {
			window.history.pushState({}, '', '/');
		}
	});

	it('atalho de um destaque fecha o modal e leva à tela', async () => {
		definir({ user: usuario(FLUXOGRAMA_SCHEMA_VERSION), isLoading: false });
		const { container } = render(ReleaseNotesModal);
		const d = RELEASE_DESTAQUES.find((x) => x.href)!;
		await fireEvent.click(botao(container, d.cta!)!);
		expect(goto).toHaveBeenCalledWith(d.href);
		expect(mem.get(CHAVE)).toBe(RELEASE_ID);
	});

	it('histórico em schema antigo: oferece reenviar em vez do botão único', async () => {
		definir({ user: usuario(FLUXOGRAMA_SCHEMA_VERSION - 1), isLoading: false });
		const { container } = render(ReleaseNotesModal);
		expect(botao(container, 'Explorar as novidades')).toBeUndefined();
		expect(botao(container, 'Agora não')).toBeTruthy();
		await fireEvent.click(botao(container, 'Reenviar histórico')!);
		expect(goto).toHaveBeenCalledWith(ROUTES.UPLOAD_HISTORICO);
	});
});

/** Abertura animada ('./ReleaseAbertura.svelte'): só para quem aceita movimento. */
describe('abertura do release', () => {
	const comMovimento = (reduzido: boolean) => {
		window.matchMedia = ((query: string) => ({
			matches: reduzido,
			media: query,
			addEventListener: () => {},
			removeEventListener: () => {}
		})) as unknown as typeof window.matchMedia;
	};
	const abertura = (c: HTMLElement) => c.querySelector('[data-testid="release-abertura"]');
	const dialogo = (c: HTMLElement) => c.querySelector('[role="dialog"]');

	afterEach(() => {
		vi.useRealTimers();
		// @ts-expect-error volta ao jsdom sem matchMedia (abertura desligada nos outros testes)
		delete window.matchMedia;
		document.documentElement.classList.remove('a11y-reduced-motion');
	});

	it('toca antes do modal e dá lugar a ele sozinha', async () => {
		comMovimento(false);
		vi.useFakeTimers();
		const { container } = render(ReleaseNotesModal, { props: { previsualizar: true } });
		expect(abertura(container)).toBeTruthy();
		expect(dialogo(container)).toBeNull();
		await vi.advanceTimersByTimeAsync(DURACAO_ABERTURA_MS + 50);
		expect(dialogo(container)).toBeTruthy();
	});

	it('um toque pula direto para o modal', async () => {
		comMovimento(false);
		const { container } = render(ReleaseNotesModal, { props: { previsualizar: true } });
		await fireEvent.click(abertura(container)!);
		expect(dialogo(container)).toBeTruthy();
	});

	it('movimento reduzido (sistema ou menu de acessibilidade): vai direto ao modal', () => {
		comMovimento(true);
		expect(movimentoReduzido()).toBe(true);
		const a = render(ReleaseNotesModal, { props: { previsualizar: true } }).container;
		expect(abertura(a)).toBeNull();
		expect(dialogo(a)).toBeTruthy();
		cleanup();
		comMovimento(false);
		document.documentElement.classList.add('a11y-reduced-motion');
		expect(movimentoReduzido()).toBe(true);
	});
});
