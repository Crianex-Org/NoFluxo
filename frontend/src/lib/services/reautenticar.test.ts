// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { get } from 'svelte/store';

vi.mock('$lib/supabase/client', () => ({ createSupabaseBrowserClient: vi.fn() }));

import { authStore } from '$lib/stores/auth';
import {
	reautenticarComSenha,
	enviarCodigoEmail,
	verificarCodigoEmail,
	reautenticarComGoogle,
	codigoValido,
	formatarContagem,
	segundosParaReenviar,
	reautenticacaoRecente,
	lerUserIdEsperado,
	urlRetornoGoogle,
	CHAVE_USER_ID_ESPERADO,
	type ClienteReauth
} from './reautenticar';

const ESPERADO = '11111111-2222-4333-8444-555555555555';
const OUTRO = '99999999-2222-4333-8444-555555555555';

function cliente(sobrescrever: Partial<ClienteReauth['auth']> = {}) {
	const auth = {
		signInWithPassword: vi.fn(async () => ({ data: { user: { id: ESPERADO } }, error: null })),
		signInWithOtp: vi.fn(async () => ({ error: null })),
		verifyOtp: vi.fn(async () => ({ data: { user: { id: ESPERADO } }, error: null })),
		signInWithOAuth: vi.fn(async () => ({ error: null })),
		signOut: vi.fn(async () => ({ error: null })),
		...sobrescrever
	};
	return { auth } as unknown as ClienteReauth & { auth: typeof auth };
}

beforeEach(() => {
	sessionStorage.clear();
});

describe('reautenticarComSenha', () => {
	it('grava user_id_esperado antes, aceita o mesmo id e não toca o authStore', async () => {
		const antes = JSON.stringify(get(authStore));
		const setUser = vi.spyOn(authStore, 'setUser');
		const clear = vi.spyOn(authStore, 'clear');
		const c = cliente();
		const r = await reautenticarComSenha({ email: 'a@a.com', senha: 'x', userIdEsperado: ESPERADO }, c);
		expect(r).toEqual({ ok: true });
		expect(sessionStorage.getItem(CHAVE_USER_ID_ESPERADO)).toBe(ESPERADO);
		expect(c.auth.signInWithPassword).toHaveBeenCalledWith({ email: 'a@a.com', password: 'x' });
		expect(setUser).not.toHaveBeenCalled();
		expect(clear).not.toHaveBeenCalled();
		expect(JSON.stringify(get(authStore))).toBe(antes);
	});

	it('user.id diferente: aborta e faz signOut local', async () => {
		const c = cliente({
			signInWithPassword: vi.fn(async () => ({ data: { user: { id: OUTRO } }, error: null }))
		});
		const r = await reautenticarComSenha({ email: 'a@a.com', senha: 'x', userIdEsperado: ESPERADO }, c);
		expect(r).toMatchObject({ ok: false, motivo: 'outra_conta' });
		expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
	});

	it('senha errada não faz signOut', async () => {
		const c = cliente({
			signInWithPassword: vi.fn(async () => ({
				data: { user: null },
				error: { message: 'Invalid login credentials', status: 400 }
			}))
		});
		const r = await reautenticarComSenha({ email: 'a@a.com', senha: 'x', userIdEsperado: ESPERADO }, c);
		expect(r).toMatchObject({ ok: false, motivo: 'credenciais' });
		expect(c.auth.signOut).not.toHaveBeenCalled();
	});
});

describe('código por email', () => {
	it('envia com shouldCreateUser:false e devolve rate_limit no 429', async () => {
		const c = cliente();
		expect(await enviarCodigoEmail({ email: 'a@a.com', userIdEsperado: ESPERADO }, c)).toEqual({ ok: true });
		expect(c.auth.signInWithOtp).toHaveBeenCalledWith({
			email: 'a@a.com',
			options: { shouldCreateUser: false }
		});
		const c429 = cliente({
			signInWithOtp: vi.fn(async () => ({ error: { status: 429, code: 'over_email_send_rate_limit' } }))
		});
		expect(await enviarCodigoEmail({ email: 'a@a.com', userIdEsperado: ESPERADO }, c429)).toMatchObject({
			ok: false,
			motivo: 'rate_limit'
		});
	});

	it('verifyOtp (type email) na mesma aba; aceita 6 a 10 dígitos', async () => {
		for (const codigo of ['123456', '1234567', '12345678', '1234567890']) {
			const c = cliente();
			expect(await verificarCodigoEmail({ email: 'a@a.com', codigo, userIdEsperado: ESPERADO }, c)).toEqual({
				ok: true
			});
			expect(c.auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@a.com', token: codigo, type: 'email' });
		}
	});

	it('recusa códigos fora de ^\\d{6,10}$ sem chamar o servidor', async () => {
		for (const codigo of ['12345', '12345678901', 'abc123', '12 34 56', '']) {
			const c = cliente();
			const r = await verificarCodigoEmail({ email: 'a@a.com', codigo, userIdEsperado: ESPERADO }, c);
			expect(r).toMatchObject({ ok: false, motivo: 'codigo_invalido' });
			expect(c.auth.verifyOtp).not.toHaveBeenCalled();
		}
		expect(codigoValido('123456')).toBe(true);
		expect(codigoValido(' 1234567890 ')).toBe(true);
	});

	it('conta diferente no verifyOtp: signOut local', async () => {
		const c = cliente({ verifyOtp: vi.fn(async () => ({ data: { user: { id: OUTRO } }, error: null })) });
		const r = await verificarCodigoEmail({ email: 'a@a.com', codigo: '123456', userIdEsperado: ESPERADO }, c);
		expect(r).toMatchObject({ ok: false, motivo: 'outra_conta' });
		expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
	});

	it('contagem de 60 s do reenvio: formata, e reinicia quando o instante de início é renovado (429)', () => {
		expect(segundosParaReenviar(null, 1000)).toBe(0);
		expect(segundosParaReenviar(0, 0)).toBe(60);
		expect(segundosParaReenviar(0, 18_000)).toBe(42);
		expect(formatarContagem(42)).toBe('0:42');
		expect(formatarContagem(60)).toBe('1:00');
		expect(segundosParaReenviar(0, 60_000)).toBe(0);
		// 429 em t=70s: a página renova o início e a contagem volta a 60
		expect(segundosParaReenviar(70_000, 70_000)).toBe(60);
	});
});

describe('Google', () => {
	it('usa redirectTo /auth/callback?next=…&reauth=1 e prompt select_account', async () => {
		const c = cliente();
		const r = await reautenticarComGoogle({ userIdEsperado: ESPERADO, origin: 'https://no-fluxo.crianex.com' }, c);
		expect(r).toEqual({ ok: true });
		expect(sessionStorage.getItem(CHAVE_USER_ID_ESPERADO)).toBe(ESPERADO);
		expect(c.auth.signInWithOAuth).toHaveBeenCalledWith({
			provider: 'google',
			options: {
				redirectTo:
					'https://no-fluxo.crianex.com/auth/callback?next=%2Fexcluir-conta%3Fetapa%3Dconfirmar&reauth=1',
				queryParams: { prompt: 'select_account' }
			}
		});
		expect(urlRetornoGoogle('http://x')).toContain('&reauth=1');
		expect(lerUserIdEsperado()).toBe(ESPERADO);
	});
});

describe('reautenticacaoRecente', () => {
	const token = (amr: unknown) =>
		`h.${btoa(JSON.stringify({ amr })).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')}.s`;
	it('aceita amr com timestamp de até 10 min e recusa o resto', () => {
		const agora = 1_800_000_000;
		expect(reautenticacaoRecente(token([{ method: 'otp', timestamp: agora - 60 }]), agora)).toBe(true);
		expect(reautenticacaoRecente(token([{ method: 'password', timestamp: agora - 601 }]), agora)).toBe(false);
		expect(
			reautenticacaoRecente(
				token([
					{ method: 'password', timestamp: agora - 5000 },
					{ method: 'otp', timestamp: agora - 10 }
				]),
				agora
			)
		).toBe(true);
		expect(reautenticacaoRecente(token(undefined), agora)).toBe(false);
		expect(reautenticacaoRecente('lixo', agora)).toBe(false);
		expect(reautenticacaoRecente(null, agora)).toBe(false);
	});
});
