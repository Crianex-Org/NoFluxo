import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Writable } from 'svelte/store';

/**
 * A universidade do catálogo vem do usuário do authStore (UnB sem usuário). Com a sessão ainda
 * carregando, espera o bootstrap: a página busca o catálogo no onMount, antes do layout carregar o
 * usuário.
 */
vi.mock('$app/environment', () => ({ browser: true }));

vi.mock('$lib/stores/auth', async () => {
	const { writable } = await import('svelte/store');
	return { authStore: writable({ user: null, isLoading: true }) };
});

const ensureSessionBootstrapped = vi.fn<() => Promise<void>>();
vi.mock('$lib/services/auth.service', () => ({ authService: { ensureSessionBootstrapped } }));

type Estado = { user: { universidade?: unknown } | null; isLoading: boolean };
const { authStore } = (await import('$lib/stores/auth')) as unknown as { authStore: Writable<Estado> };
const { universidadeAtual, universidadeDoCatalogo } = await import('./universidade-atual');

beforeEach(() => {
	ensureSessionBootstrapped.mockReset();
	authStore.set({ user: null, isLoading: false });
});

describe('universidadeAtual', () => {
	it('é a do usuário logado', () => {
		authStore.set({ user: { universidade: 'ufrn' }, isLoading: false });
		expect(universidadeAtual()).toBe('ufrn');
	});

	it('sem usuário, sem a coluna ou com valor desconhecido, é a UnB', () => {
		expect(universidadeAtual()).toBe('unb');
		authStore.set({ user: {}, isLoading: false });
		expect(universidadeAtual()).toBe('unb');
		authStore.set({ user: { universidade: 'usp' }, isLoading: false });
		expect(universidadeAtual()).toBe('unb');
	});
});

describe('universidadeDoCatalogo', () => {
	it('com a sessão carregando, espera o usuário antes de responder', async () => {
		authStore.set({ user: null, isLoading: true });
		ensureSessionBootstrapped.mockImplementation(async () => {
			authStore.set({ user: { universidade: 'ufrn' }, isLoading: false });
		});
		await expect(universidadeDoCatalogo()).resolves.toBe('ufrn');
		expect(ensureSessionBootstrapped).toHaveBeenCalledOnce();
	});

	it('com a sessão já carregada, não chama o bootstrap', async () => {
		authStore.set({ user: { universidade: 'ufrn' }, isLoading: false });
		await expect(universidadeDoCatalogo()).resolves.toBe('ufrn');
		expect(ensureSessionBootstrapped).not.toHaveBeenCalled();
	});

	it('se o bootstrap falha, segue com a UnB', async () => {
		authStore.set({ user: null, isLoading: true });
		ensureSessionBootstrapped.mockRejectedValue(new Error('rede'));
		await expect(universidadeDoCatalogo()).resolves.toBe('unb');
	});
});
