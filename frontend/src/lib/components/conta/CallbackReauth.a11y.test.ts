// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, waitFor, cleanup } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	url: new URL('http://localhost/auth/callback?code=abc&reauth=1&next=%2Fexcluir-conta%3Fetapa%3Dconfirmar'),
	concluir: vi.fn(),
	handleOAuthCallback: vi.fn(),
	exchange: vi.fn(),
	clear: vi.fn()
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/stores', async () => {
	const { readable } = await import('svelte/store');
	return { page: readable({ url: mocks.url }) };
});
vi.mock('$lib/services/auth.service', () => ({
	authService: {
		handleOAuthCallback: mocks.handleOAuthCallback,
		exchangeCodeForSessionAndHandleCallback: mocks.exchange
	}
}));
vi.mock('$lib/services/reauth-callback', () => ({ concluirReautenticacaoGoogle: mocks.concluir }));
vi.mock('$lib/stores/auth', () => ({ authStore: { clear: mocks.clear } }));

import Callback from '../../../routes/auth/callback/+page.svelte';

afterEach(() => cleanup());
beforeEach(() => vi.clearAllMocks());

describe('/auth/callback com reauth=1', () => {
	it('mesma conta: só troca o código e segue para o next; nunca chama handleOAuthCallback', async () => {
		mocks.concluir.mockResolvedValue({ tipo: 'ok' });
		render(Callback);
		await waitFor(() => expect(mocks.goto).toHaveBeenCalled());
		expect(mocks.concluir).toHaveBeenCalledWith('abc');
		expect(mocks.handleOAuthCallback).not.toHaveBeenCalled();
		expect(mocks.exchange).not.toHaveBeenCalled();
		expect(mocks.goto.mock.calls[0][0]).toBe('/excluir-conta?etapa=confirmar');
	});

	it('divergência: limpa o estado e volta deslogado com o aviso', async () => {
		mocks.concluir.mockResolvedValue({ tipo: 'divergencia' });
		render(Callback);
		await waitFor(() => expect(mocks.goto).toHaveBeenCalled());
		expect(mocks.goto.mock.calls[0][0]).toBe('/excluir-conta?aviso=outra_conta_google');
		expect(mocks.clear).toHaveBeenCalled();
		expect(mocks.handleOAuthCallback).not.toHaveBeenCalled();
	});
});
