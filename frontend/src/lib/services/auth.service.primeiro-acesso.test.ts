/**
 * Primeiro acesso: o login (email ou Google) não grava public.users; a linha nasce em
 * /primeiro-acesso, com a universidade escolhida.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

const fake = vi.hoisted(() => ({
	user: null as null | { id: string; email: string; user_metadata: Record<string, unknown> },
	linha: null as Record<string, unknown> | null,
	inserts: [] as Record<string, unknown>[]
}));

vi.mock('$lib/supabase/client', () => ({
	createSupabaseBrowserClient: () => ({
		auth: {
			getUser: async () => ({ data: { user: fake.user }, error: null }),
			getSession: async () => ({ data: { session: fake.user ? { access_token: 'tok', user: fake.user } : null } }),
			signUp: async () => ({ data: { user: fake.user, session: {} }, error: null }),
			signInWithPassword: async () => ({ data: { user: fake.user, session: {} }, error: null })
		},
		rpc: async () => ({ data: null, error: null }),
		from: () => {
			const q = {
				select: () => q,
				eq: () => q,
				maybeSingle: async () => ({ data: fake.linha, error: null }),
				insert: (row: Record<string, unknown>) => {
					fake.inserts.push(row);
					fake.linha = { id_user: 7, ...row };
					return q;
				},
				single: async () => ({ data: fake.linha, error: null })
			};
			return q;
		}
	})
}));

import { AuthService, nomeDoLogin } from './auth.service';
import { authStore } from '$lib/stores/auth';

const ANA = { id: 'auth-1', email: 'ana@ufrn.br', user_metadata: { display_name: 'Ana Souza' } };
const LINHA_ANA = { id_user: 7, email: 'ana@ufrn.br', nome_completo: 'Ana Souza', universidade: 'ufrn' };

beforeEach(() => {
	authStore.clear();
	fake.user = { ...ANA };
	fake.linha = null;
	fake.inserts = [];
});

describe('signUp', () => {
	it('cria só o login: public.users fica para o primeiro acesso', async () => {
		const r = await new AuthService().signUp('ana@ufrn.br', 'Senha!123', 'Ana Souza');
		expect(r.success).toBe(true);
		expect(fake.inserts).toEqual([]);
		expect(get(authStore)).toMatchObject({ isAuthenticated: false, isLoading: false });
	});
});

describe('handleOAuthCallback (Google)', () => {
	it('conta nova: pede o primeiro acesso sem gravar nada', async () => {
		const r = await new AuthService().handleOAuthCallback();
		expect(r).toEqual({ success: false, error: '', primeiroAcesso: true });
		expect(fake.inserts).toEqual([]);
		expect(get(authStore).isLoading).toBe(false);
	});

	it('conta que já existe entra direto, com a universidade dela', async () => {
		fake.linha = { ...LINHA_ANA };
		const r = await new AuthService().handleOAuthCallback();
		expect(r.success && r.user.universidade).toBe('ufrn');
		expect(get(authStore).isAuthenticated).toBe(true);
		expect(fake.inserts).toEqual([]);
	});
});

describe('signIn', () => {
	it('login sem linha em public.users (cadastro interrompido) volta para o primeiro acesso', async () => {
		const r = await new AuthService().signIn('ana@ufrn.br', 'Senha!123');
		expect(r).toEqual({ success: false, error: '', primeiroAcesso: true });
		expect(get(authStore).error).toBeFalsy();
	});

	it('conta existente entra como antes', async () => {
		fake.linha = { ...LINHA_ANA };
		const r = await new AuthService().signIn('ana@ufrn.br', 'Senha!123');
		expect(r.success).toBe(true);
	});
});

describe('concluirPrimeiroAcesso', () => {
	it('grava a universidade escolhida e o nome do login, e entra no app', async () => {
		const r = await new AuthService().concluirPrimeiroAcesso('ufrn');
		expect(r.success).toBe(true);
		expect(fake.inserts).toEqual([
			{ email: 'ana@ufrn.br', nome_completo: 'Ana Souza', auth_id: 'auth-1', universidade: 'ufrn' }
		]);
		expect(get(authStore)).toMatchObject({ isAuthenticated: true });
		expect(get(authStore).user?.universidade).toBe('ufrn');
	});

	it('sem sessão não grava nada', async () => {
		fake.user = null;
		const r = await new AuthService().concluirPrimeiroAcesso('ufrn');
		expect(r).toEqual({ success: false, error: 'Sua sessão expirou. Entre de novo.' });
		expect(fake.inserts).toEqual([]);
	});
});

describe('nomeDoLogin', () => {
	it('prefere o nome do cadastro por email, depois o do Google, depois o começo do email', () => {
		expect(nomeDoLogin({ email: 'a@b.com', user_metadata: { display_name: 'A', name: 'B' } })).toBe('A');
		expect(nomeDoLogin({ email: 'a@b.com', user_metadata: { name: ' ', full_name: 'C D' } })).toBe('C D');
		expect(nomeDoLogin({ email: 'ana.s@b.com', user_metadata: {} })).toBe('ana.s');
	});
});
