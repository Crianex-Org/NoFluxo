import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';
import { AuthService } from './auth.service';
import { authStore } from '$lib/stores/auth';

describe('AuthService.ensureSessionBootstrapped', () => {
	beforeEach(() => {
		authStore.clear();
	});

	it('busca a sessão inicial só uma vez mesmo com chamadas concorrentes e repetidas', async () => {
		const service = new AuthService();
		const getSessionSpy = vi.spyOn(service, 'getSession').mockResolvedValue(null);

		await Promise.all([service.ensureSessionBootstrapped(), service.ensureSessionBootstrapped()]);
		await service.ensureSessionBootstrapped();

		expect(getSessionSpy).toHaveBeenCalledTimes(1);
	});

	it('popula authStore com o usuário quando existe sessão válida', async () => {
		const service = new AuthService();
		vi.spyOn(service, 'getSession').mockResolvedValue({
			user: { email: 'a@a.com' }
		} as never);
		vi.spyOn(service, 'databaseSearchUser').mockResolvedValue({
			success: true,
			user: { idUser: 1, email: 'a@a.com', nomeCompleto: 'A' }
		});

		await service.ensureSessionBootstrapped();

		const state = get(authStore);
		expect(state.isAuthenticated).toBe(true);
		expect(state.user?.email).toBe('a@a.com');
	});
});

describe('AuthService.onAuthStateChange — guarda anti-deadlock do auth-js', () => {
	it('o callback interno devolve undefined mesmo quando o callback do usuário é async', () => {
		const service = new AuthService();
		let interno: ((event: string, session: unknown) => unknown) | undefined;
		const supabase = (service as unknown as { supabase: { auth: { onAuthStateChange: unknown } } })
			.supabase;
		supabase.auth.onAuthStateChange = vi.fn((cb: (event: string, session: unknown) => unknown) => {
			interno = cb;
			return { data: { subscription: { unsubscribe: vi.fn() } } };
		});

		const callbackAsync = vi.fn(async () => {
			await new Promise((resolve) => setTimeout(resolve, 5));
			return 'valor';
		});
		service.onAuthStateChange(callbackAsync);

		expect(interno).toBeTypeOf('function');
		const retorno = interno!('SIGNED_IN', null);

		expect(callbackAsync).toHaveBeenCalledWith('SIGNED_IN', null);
		// Se isto virasse uma Promise, o auth-js a aguardaria dentro do lock e travaria.
		expect(retorno).toBeUndefined();
		expect(retorno instanceof Promise).toBe(false);
	});
});

type AuthMock = Record<string, unknown>;
function mockAuth(service: AuthService, auth: AuthMock) {
	const supabase = (service as unknown as { supabase: { auth: AuthMock } }).supabase;
	Object.assign(supabase.auth, auth);
}

describe('AuthService.signUp — confirmação de e-mail (#441)', () => {
	beforeEach(() => {
		authStore.clear();
	});

	it('sem sessão: pede confirmação e não tenta criar o perfil', async () => {
		const service = new AuthService();
		mockAuth(service, {
			signUp: vi.fn().mockResolvedValue({
				data: { user: { id: 'u1', email: 'novo@a.com' }, session: null },
				error: null
			})
		});
		const registrar = vi.spyOn(service, 'databaseRegisterUser');

		const r = await service.signUp('novo@a.com', 'senhaforte123', 'Novo');

		expect(r).toMatchObject({ success: true, confirmationRequired: true });
		expect(registrar).not.toHaveBeenCalled();
		expect(get(authStore).isLoading).toBe(false);
	});

	it.each([
		[undefined, 'https://no-fluxo.crianex.com/auth/callback?confirmacao=1'],
		[
			'/assistente?x=1',
			'https://no-fluxo.crianex.com/auth/callback?confirmacao=1&next=%2Fassistente%3Fx%3D1'
		]
	])('link de confirmação marca confirmacao=1 e leva o next (%s)', async (next, esperado) => {
		const service = new AuthService();
		const signUp = vi.fn().mockResolvedValue({
			data: { user: { id: 'u1', email: 'novo@a.com' }, session: null },
			error: null
		});
		mockAuth(service, { signUp });
		vi.stubGlobal('window', { location: { origin: 'https://no-fluxo.crianex.com' } });

		try {
			await service.signUp('novo@a.com', 'senhaforte123', undefined, next);
		} finally {
			vi.unstubAllGlobals();
		}

		expect(signUp.mock.calls[0][0].options.emailRedirectTo).toBe(esperado);
	});

	it('com sessão (confirmação desligada): cria o perfil como antes', async () => {
		const service = new AuthService();
		mockAuth(service, {
			signUp: vi.fn().mockResolvedValue({
				data: { user: { id: 'u1', email: 'novo@a.com' }, session: { access_token: 't' } },
				error: null
			})
		});
		const registrar = vi.spyOn(service, 'databaseRegisterUser').mockResolvedValue({
			success: true,
			user: { idUser: 1, email: 'novo@a.com', nomeCompleto: 'Novo' }
		});

		const r = await service.signUp('novo@a.com', 'senhaforte123', 'Novo');

		expect(r).toMatchObject({ success: true, confirmationRequired: false });
		expect(registrar).toHaveBeenCalledWith('novo@a.com', 'Novo');
	});
});

describe('AuthService.signIn — perfil criado no primeiro login (#441)', () => {
	beforeEach(() => {
		authStore.clear();
	});

	function loginOk(service: AuthService) {
		mockAuth(service, {
			signInWithPassword: vi.fn().mockResolvedValue({
				data: {
					user: { id: 'u1', email: 'novo@a.com', user_metadata: { display_name: 'Novo Aluno' } },
					session: { access_token: 't' }
				},
				error: null
			})
		});
	}

	it('perfil inexistente: cria com o nome dado no cadastro', async () => {
		const service = new AuthService();
		loginOk(service);
		vi.spyOn(service, 'databaseSearchUser').mockResolvedValue({ success: false, error: 'User not found' });
		const registrar = vi.spyOn(service, 'databaseRegisterUser').mockResolvedValue({
			success: true,
			user: { idUser: 2, email: 'novo@a.com', nomeCompleto: 'Novo Aluno' }
		});

		const r = await service.signIn('novo@a.com', 'senhaforte123');

		expect(registrar).toHaveBeenCalledWith('novo@a.com', 'Novo Aluno');
		expect(r.success).toBe(true);
	});

	it('erro de banco na busca: não cria perfil e devolve erro', async () => {
		const service = new AuthService();
		loginOk(service);
		vi.spyOn(service, 'databaseSearchUser').mockResolvedValue({ success: false, error: 'timeout' });
		const registrar = vi.spyOn(service, 'databaseRegisterUser');

		const r = await service.signIn('novo@a.com', 'senhaforte123');

		expect(registrar).not.toHaveBeenCalled();
		expect(r.success).toBe(false);
	});
});
