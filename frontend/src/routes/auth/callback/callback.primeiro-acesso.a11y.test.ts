// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	url: new URL('http://localhost/auth/callback?code=abc&next=%2Fplanejamento'),
	exchange: vi.fn(),
	handleOAuthCallback: vi.fn()
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: mocks.url }) };
});
vi.mock('$lib/services/auth.service', () => ({
	authService: {
		exchangeCodeForSessionAndHandleCallback: mocks.exchange,
		handleOAuthCallback: mocks.handleOAuthCallback
	}
}));
vi.mock('$lib/services/reauth-callback', () => ({ concluirReautenticacaoGoogle: vi.fn() }));
vi.mock('$lib/stores/auth', () => ({ authStore: { clear: vi.fn() } }));

import Callback from './+page.svelte';

beforeEach(() => {
	vi.clearAllMocks();
	mocks.url.search = '?code=abc&next=%2Fplanejamento';
});
afterEach(() => cleanup());

describe('/auth/callback — conta Google nova com mais de uma universidade', () => {
	it('troca o código e manda escolher a universidade, levando o destino', async () => {
		mocks.exchange.mockResolvedValue({ success: false, error: '', primeiroAcesso: true });
		const { container } = render(Callback);
		await waitFor(() =>
			expect(mocks.goto).toHaveBeenCalledWith('/primeiro-acesso?next=%2Fplanejamento', { replaceState: true })
		);
		expect(mocks.exchange).toHaveBeenCalledWith('abc');
		expect(container.textContent).not.toContain('Erro na autenticação');
	});

	it('sem código (fallback por sessão) segue o mesmo caminho', async () => {
		mocks.url.search = '';
		mocks.handleOAuthCallback.mockResolvedValue({ success: false, error: '', primeiroAcesso: true });
		render(Callback);
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/primeiro-acesso', { replaceState: true }));
	});
});
