// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({
	signInWithGoogle: vi.fn(async () => {}),
	signIn: vi.fn(),
	goto: vi.fn(),
	url: new URL('http://localhost:3000/login?redirect=%2Fexcluir-conta')
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$app/state', () => ({ page: { url: mocks.url } }));
vi.mock('$lib/services/auth.service', () => ({
	authService: { signInWithGoogle: mocks.signInWithGoogle, signIn: mocks.signIn }
}));

import LoginForm from './LoginForm.svelte';

afterEach(() => cleanup());

describe('LoginForm — botão Google', () => {
	it('repassa o ?redirect= codificado em /auth/callback?next=', async () => {
		render(LoginForm);
		await fireEvent.click(screen.getByRole('button', { name: /google/i }));
		expect(mocks.signInWithGoogle).toHaveBeenCalledWith(
			`${window.location.origin}/auth/callback?next=%2Fexcluir-conta`
		);
	});

	it('sem redirect usa o callback padrão (argumento indefinido)', async () => {
		mocks.url.search = '';
		mocks.signInWithGoogle.mockClear();
		render(LoginForm);
		await fireEvent.click(screen.getByRole('button', { name: /google/i }));
		expect(mocks.signInWithGoogle).toHaveBeenCalledWith(undefined);
	});
});

describe('LoginForm — conta sem universidade escolhida', () => {
	it('manda para /primeiro-acesso levando o ?redirect=', async () => {
		mocks.url.search = '?redirect=%2Fplanejamento';
		mocks.signIn.mockResolvedValue({ success: false, error: '', primeiroAcesso: true });
		render(LoginForm);
		await fireEvent.input(screen.getByLabelText('Email'), { target: { value: 'ana@ufrn.br' } });
		await fireEvent.input(screen.getByLabelText('Senha'), { target: { value: 'Senha!123' } });
		await fireEvent.click(screen.getByRole('button', { name: 'Entrar' }));
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/primeiro-acesso?next=%2Fplanejamento'));
		expect(screen.queryByTestId('login-error')).toBeNull();
	});
});
