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
