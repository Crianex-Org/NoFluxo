// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/svelte';

const mocks = vi.hoisted(() => ({ goto: vi.fn(), signUp: vi.fn() }));

vi.mock('$app/navigation', () => ({ goto: mocks.goto }));
vi.mock('$lib/services/auth.service', () => ({
	authService: { signUp: mocks.signUp, signInWithGoogle: vi.fn() }
}));

import SignupForm from './SignupForm.svelte';
import { authStore } from '$lib/stores/auth';

beforeEach(() => {
	vi.clearAllMocks();
	// Sessão já resolvida (no app, o bootstrap do layout faz isso); com isLoading o botão fica desativado.
	authStore.setLoading(false);
	window.history.replaceState(null, '', '/signup?redirect=%2Fplanejamento');
});
afterEach(() => cleanup());

async function preencherECriar() {
	render(SignupForm);
	await fireEvent.input(screen.getByLabelText(/Nome Completo/), { target: { value: 'Ana Souza' } });
	await fireEvent.input(screen.getByLabelText(/^Email/), { target: { value: 'ana@ufrn.br' } });
	await fireEvent.input(document.getElementById('signup-password')!, { target: { value: 'Senha!123' } });
	await fireEvent.input(document.getElementById('signup-confirm')!, { target: { value: 'Senha!123' } });
	await fireEvent.click(screen.getByRole('checkbox'));
	await fireEvent.click(screen.getByRole('button', { name: 'Criar Conta' }));
}

describe('SignupForm — primeiro acesso', () => {
	it('conta criada: vai direto escolher a universidade, levando o ?redirect=', async () => {
		mocks.signUp.mockResolvedValue({ success: true, user: { id: 'auth-1' } });
		await preencherECriar();
		await waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/primeiro-acesso?next=%2Fplanejamento'));
		expect(mocks.signUp).toHaveBeenCalledWith('ana@ufrn.br', 'Senha!123', 'Ana Souza');
	});

	it('erro ao criar a conta: mostra o erro e fica na tela', async () => {
		mocks.signUp.mockResolvedValue({ success: false, error: 'Email já cadastrado.' });
		await preencherECriar();
		expect(await screen.findByText('Email já cadastrado.')).toBeTruthy();
		expect(mocks.goto).not.toHaveBeenCalled();
	});
});
