import { describe, it, expect, vi } from 'vitest';

vi.mock('$lib/supabase/client', () => ({ createSupabaseBrowserClient: vi.fn() }));
vi.mock('$lib/services/reautenticar', () => ({ lerUserIdEsperado: vi.fn(() => null) }));

import { concluirReautenticacaoGoogle, type ClienteTroca } from './reauth-callback';

const ESPERADO = '11111111-2222-4333-8444-555555555555';
const OUTRO = '99999999-2222-4333-8444-555555555555';

function cliente(id: string | null, erro: { message: string } | null = null) {
	return {
		auth: {
			exchangeCodeForSession: vi.fn(async () => ({
				data: { session: id ? { user: { id } } : null },
				error: erro
			})),
			signOut: vi.fn(async () => ({ error: null }))
		}
	} as unknown as ClienteTroca & { auth: { signOut: ReturnType<typeof vi.fn> } };
}

describe('concluirReautenticacaoGoogle', () => {
	it('mesma conta: ok, sem signOut', async () => {
		const c = cliente(ESPERADO);
		expect(await concluirReautenticacaoGoogle('code', c, () => ESPERADO)).toEqual({ tipo: 'ok' });
		expect(c.auth.signOut).not.toHaveBeenCalled();
	});

	it('conta diferente: divergência e signOut local', async () => {
		const c = cliente(OUTRO);
		expect(await concluirReautenticacaoGoogle('code', c, () => ESPERADO)).toEqual({ tipo: 'divergencia' });
		expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
	});

	it('user_id_esperado ausente conta como divergência', async () => {
		const c = cliente(ESPERADO);
		expect(await concluirReautenticacaoGoogle('code', c, () => null)).toEqual({ tipo: 'divergencia' });
		expect(c.auth.signOut).toHaveBeenCalledWith({ scope: 'local' });
	});

	it('erro na troca do código (PKCE) vira mensagem, sem signOut', async () => {
		const c = cliente(null, { message: 'PKCE code verifier not found' });
		const r = await concluirReautenticacaoGoogle('code', c, () => ESPERADO);
		expect(r).toMatchObject({ tipo: 'erro' });
		expect(c.auth.signOut).not.toHaveBeenCalled();
	});
});
