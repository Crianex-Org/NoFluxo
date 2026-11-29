// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/svelte';
import axe from 'axe-core';

const mocks = vi.hoisted(() => ({
	env: { PUBLIC_UNIVERSIDADES: 'unb,ufrn' } as Record<string, string | undefined>,
	url: new URL('http://localhost/primeiro-acesso?next=%2Fplanejamento'),
	goto: vi.fn(),
	getSession: vi.fn(),
	databaseSearchUser: vi.fn(),
	concluirPrimeiroAcesso: vi.fn(),
	signOut: vi.fn(),
	setUser: vi.fn()
}));

vi.mock('$env/dynamic/public', () => ({ env: mocks.env }));
vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/state', () => ({ page: { url: mocks.url } }));
vi.mock('$lib/services/auth.service', () => ({
	authService: {
		getSession: mocks.getSession,
		databaseSearchUser: mocks.databaseSearchUser,
		concluirPrimeiroAcesso: mocks.concluirPrimeiroAcesso,
		signOut: mocks.signOut
	}
}));
vi.mock('$lib/stores/auth', () => ({ authStore: { setUser: mocks.setUser } }));

import EscolhaUniversidade from './EscolhaUniversidade.svelte';

const ANA = { idUser: 7, email: 'ana@ufrn.br', nomeCompleto: 'Ana Souza', universidade: 'ufrn' };

beforeEach(() => {
	vi.clearAllMocks();
	mocks.env.PUBLIC_UNIVERSIDADES = 'unb,ufrn';
	mocks.url.search = '?next=%2Fplanejamento';
	mocks.getSession.mockResolvedValue({ user: { email: 'ana@ufrn.br' } });
	mocks.databaseSearchUser.mockResolvedValue({ success: false, error: 'User not found', semCadastro: true });
});
afterEach(() => cleanup());

async function semViolacoes(container: HTMLElement) {
	const r = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
	expect(r.violations.map((v) => v.id)).toEqual([]);
}

describe('EscolhaUniversidade', () => {
	it('oferece as universidades como grupo de rádio; Continuar só depois da escolha', async () => {
		const { container } = render(EscolhaUniversidade);
		const ufrn = await screen.findByRole('radio', { name: /UFRN/ });
		expect(screen.getAllByRole('radio')).toHaveLength(2);
		expect(screen.getByRole('group', { name: 'Sua universidade' })).toBeTruthy();
		const continuar = screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement;
		expect(continuar.disabled).toBe(true);
		await fireEvent.click(ufrn);
		expect(continuar.disabled).toBe(false);
		await semViolacoes(container);
	});

	it('grava a escolha e segue para o destino pedido', async () => {
		mocks.concluirPrimeiroAcesso.mockResolvedValue({ success: true, user: ANA });
		render(EscolhaUniversidade);
		await fireEvent.click(await screen.findByRole('radio', { name: /UFRN/ }));
		await fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/planejamento', { replaceState: true }));
		expect(mocks.concluirPrimeiroAcesso).toHaveBeenCalledWith('ufrn');
	});

	it('erro ao gravar: avisa e deixa tentar de novo', async () => {
		mocks.concluirPrimeiroAcesso.mockResolvedValue({ success: false, error: 'Falhou.' });
		render(EscolhaUniversidade);
		await fireEvent.click(await screen.findByRole('radio', { name: /UnB/ }));
		await fireEvent.click(screen.getByRole('button', { name: 'Continuar' }));
		expect((await screen.findByRole('alert')).textContent).toContain('Falhou.');
		expect((screen.getByRole('button', { name: 'Continuar' }) as HTMLButtonElement).disabled).toBe(false);
		expect(mocks.goto).not.toHaveBeenCalled();
	});

	it('quem já tem cadastro não escolhe de novo', async () => {
		mocks.databaseSearchUser.mockResolvedValue({ success: true, user: ANA });
		render(EscolhaUniversidade);
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/planejamento', { replaceState: true }));
		expect(mocks.setUser).toHaveBeenCalledWith(ANA);
		expect(screen.queryByRole('radio')).toBeNull();
		expect(mocks.concluirPrimeiroAcesso).not.toHaveBeenCalled();
	});

	it('com uma só universidade disponível grava sem perguntar', async () => {
		mocks.env.PUBLIC_UNIVERSIDADES = undefined;
		mocks.url.search = '';
		mocks.concluirPrimeiroAcesso.mockResolvedValue({ success: true, user: { ...ANA, universidade: 'unb' } });
		render(EscolhaUniversidade);
		await waitFor(() => expect(mocks.concluirPrimeiroAcesso).toHaveBeenCalledWith('unb'));
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/upload-historico', { replaceState: true }));
		expect(screen.queryByRole('radio')).toBeNull();
	});

	it('sem login volta para /login', async () => {
		mocks.getSession.mockResolvedValue(null);
		render(EscolhaUniversidade);
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/login', { replaceState: true }));
		expect(mocks.databaseSearchUser).not.toHaveBeenCalled();
	});

	it('Sair encerra a sessão', async () => {
		render(EscolhaUniversidade);
		await fireEvent.click(await screen.findByRole('button', { name: 'Sair' }));
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/login'));
		expect(mocks.signOut).toHaveBeenCalled();
	});
});
