/**
 * Ramo `reauth=1` do /auth/callback (plano 2026-10-18, §3.2 passo 5, Google).
 *
 * Só troca o código por sessão. NÃO chama `authService.handleOAuthCallback`, logo não cria
 * nada em `public.users` para uma identidade Google nova. Depois compara o `user.id` com o
 * `user_id_esperado` da aba; ausente ou diferente conta como divergência: a troca já
 * substituiu a sessão original, então fazemos `signOut({ scope: 'local' })` e o usuário
 * fica totalmente deslogado.
 */
import { createSupabaseBrowserClient } from '$lib/supabase/client';
import { lerUserIdEsperado } from '$lib/services/reautenticar';

export interface ClienteTroca {
	auth: {
		exchangeCodeForSession(code: string): Promise<{
			data: { session: { user: { id: string } } | null };
			error: { message?: string } | null;
		}>;
		signOut(o: { scope: 'local' }): Promise<{ error: unknown }>;
	};
}

export type ResultadoReauthCallback =
	| { tipo: 'ok' }
	| { tipo: 'divergencia' }
	| { tipo: 'erro'; mensagem: string };

export async function concluirReautenticacaoGoogle(
	code: string,
	client: ClienteTroca = createSupabaseBrowserClient() as unknown as ClienteTroca,
	lerEsperado: () => string | null = lerUserIdEsperado
): Promise<ResultadoReauthCallback> {
	let resposta;
	try {
		resposta = await client.auth.exchangeCodeForSession(code);
	} catch (e) {
		return { tipo: 'erro', mensagem: mensagemDeErro(e instanceof Error ? e.message : String(e)) };
	}
	if (resposta.error || !resposta.data.session) {
		return { tipo: 'erro', mensagem: mensagemDeErro(resposta.error?.message ?? '') };
	}

	const esperado = lerEsperado();
	if (!esperado || resposta.data.session.user.id !== esperado) {
		try {
			await client.auth.signOut({ scope: 'local' });
		} catch {
			/* o signOut local não pode impedir o aviso */
		}
		return { tipo: 'divergencia' };
	}
	return { tipo: 'ok' };
}

function mensagemDeErro(m: string): string {
	if (/code verifier|PKCE/i.test(m)) {
		return 'Erro na autenticação: o processo foi iniciado em outra aba ou navegador. Volte à página de exclusão e tente de novo.';
	}
	return m || 'Não foi possível confirmar a sua identidade com o Google.';
}
