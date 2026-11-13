/**
 * Reautenticação dedicada da exclusão de conta (plano 2026-10-18, §3.2 passo 5).
 *
 * Fala com `supabase.auth` direto e NÃO toca no `authStore` global nem usa
 * `authService.signIn` (que mexeria no estado de login da aplicação). Também NÃO registra
 * listener de auth: o aviso global de SIGNED_IN/SIGNED_OUT é tratado pelo layout.
 *
 * Todo método grava `user_id_esperado` ANTES de começar e compara o `user.id` do resultado:
 * se for outra conta, aborta com `signOut({ scope: 'local' })`.
 */
import { createSupabaseBrowserClient } from '$lib/supabase/client';

export const CHAVE_USER_ID_ESPERADO = 'excluir_conta.user_id_esperado';
export const CHAVE_PEDIDO_ID = 'excluir_conta.pedido_id';
export const REENVIO_CODIGO_SEGUNDOS = 60;
/** O backend exige login com no máximo 10 min (claim `amr`). */
export const JANELA_REAUTENTICACAO_S = 600;

const CODIGO_OTP = /^\d{6,10}$/;

/** Superfície mínima de `supabase.auth` usada aqui (facilita os testes). */
export interface ClienteReauth {
	auth: {
		signInWithPassword(c: { email: string; password: string }): Promise<{
			data: { user: { id: string } | null };
			error: ErroAuth | null;
		}>;
		signInWithOtp(c: {
			email: string;
			options: { shouldCreateUser: boolean };
		}): Promise<{ error: ErroAuth | null }>;
		verifyOtp(c: { email: string; token: string; type: 'email' }): Promise<{
			data: { user: { id: string } | null };
			error: ErroAuth | null;
		}>;
		signInWithOAuth(c: {
			provider: 'google';
			options: { redirectTo: string; queryParams: Record<string, string> };
		}): Promise<{ error: ErroAuth | null }>;
		signOut(o: { scope: 'local' }): Promise<{ error: ErroAuth | null }>;
	};
}

export type ErroAuth = { message?: string; status?: number; code?: string } | Error;

export type ResultadoReauth =
	| { ok: true }
	| {
			ok: false;
			motivo: 'outra_conta' | 'credenciais' | 'codigo_invalido' | 'rate_limit' | 'erro';
			mensagem: string;
	  };

function clientePadrao(): ClienteReauth {
	return createSupabaseBrowserClient() as unknown as ClienteReauth;
}

// ---- user_id_esperado / pedido_id em sessionStorage (por aba) -------------------------

function sessao(): Storage | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null;
	}
}

export function gravarUserIdEsperado(id: string): void {
	try {
		sessao()?.setItem(CHAVE_USER_ID_ESPERADO, id);
	} catch {
		/* sem sessionStorage: a comparação cai em "ausente = divergência" */
	}
}

export function lerUserIdEsperado(): string | null {
	try {
		return sessao()?.getItem(CHAVE_USER_ID_ESPERADO) ?? null;
	} catch {
		return null;
	}
}

export function limparUserIdEsperado(): void {
	try {
		sessao()?.removeItem(CHAVE_USER_ID_ESPERADO);
	} catch {
		/* ignora */
	}
}

// ---- utilitários puros ----------------------------------------------------------------

function statusDe(erro: ErroAuth | null): number | undefined {
	return erro && 'status' in erro ? (erro.status as number | undefined) : undefined;
}

function codigoDe(erro: ErroAuth | null): string | undefined {
	return erro && 'code' in erro ? (erro.code as string | undefined) : undefined;
}

export function ehRateLimit(erro: ErroAuth | null): boolean {
	if (!erro) return false;
	const codigo = codigoDe(erro);
	return (
		statusDe(erro) === 429 ||
		codigo === 'over_email_send_rate_limit' ||
		codigo === 'over_request_rate_limit' ||
		/rate limit|too many requests/i.test(erro.message ?? '')
	);
}

/** Código por email: 6 a 10 dígitos (o tamanho é configurável no GoTrue hospedado). */
export function codigoValido(texto: string): boolean {
	return CODIGO_OTP.test(texto.trim());
}

/** "Reenviar em 0:42". */
export function formatarContagem(segundos: number): string {
	const s = Math.max(0, Math.ceil(segundos));
	return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Segundos que faltam para liberar o reenvio (60 s a partir de `iniciadoEmMs`). */
export function segundosParaReenviar(iniciadoEmMs: number | null, agoraMs: number): number {
	if (iniciadoEmMs === null) return 0;
	return Math.max(0, Math.ceil((REENVIO_CODIGO_SEGUNDOS * 1000 - (agoraMs - iniciadoEmMs)) / 1000));
}

/**
 * O login foi feito há no máximo 10 min? Lê o `amr` do access token (sem verificar a
 * assinatura: serve só para pular o passo 1; quem decide é o backend).
 */
export function reautenticacaoRecente(
	accessToken: string | null | undefined,
	agoraS: number = Math.floor(Date.now() / 1000)
): boolean {
	if (!accessToken) return false;
	try {
		const payload = accessToken.split('.')[1];
		if (!payload) return false;
		const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
		const json = decodeURIComponent(
			atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '='))
				.split('')
				.map((c) => '%' + c.charCodeAt(0).toString(16).padStart(2, '0'))
				.join('')
		);
		const claims = JSON.parse(json) as { amr?: { timestamp?: number }[] };
		if (!Array.isArray(claims.amr)) return false;
		const ultimo = Math.max(
			0,
			...claims.amr.map((m) => (typeof m?.timestamp === 'number' ? m.timestamp : 0))
		);
		return ultimo >= agoraS - JANELA_REAUTENTICACAO_S;
	} catch {
		return false;
	}
}

// ---- métodos -------------------------------------------------------------------------

async function abortarPorOutraConta(client: ClienteReauth): Promise<ResultadoReauth> {
	try {
		await client.auth.signOut({ scope: 'local' });
	} catch {
		/* o signOut local não pode impedir o aviso */
	}
	return { ok: false, motivo: 'outra_conta', mensagem: 'Você entrou com outra conta.' };
}

/** Senha: `signInWithPassword` e confere o id. */
export async function reautenticarComSenha(
	args: { email: string; senha: string; userIdEsperado: string },
	client: ClienteReauth = clientePadrao()
): Promise<ResultadoReauth> {
	gravarUserIdEsperado(args.userIdEsperado);
	let resposta;
	try {
		resposta = await client.auth.signInWithPassword({ email: args.email, password: args.senha });
	} catch {
		return { ok: false, motivo: 'erro', mensagem: 'Não foi possível confirmar a senha. Tente de novo.' };
	}
	if (resposta.error) {
		if (ehRateLimit(resposta.error)) {
			return { ok: false, motivo: 'rate_limit', mensagem: 'Muitas tentativas. Aguarde um pouco e tente de novo.' };
		}
		return { ok: false, motivo: 'credenciais', mensagem: 'Senha incorreta.' };
	}
	if (resposta.data.user?.id !== args.userIdEsperado) return abortarPorOutraConta(client);
	return { ok: true };
}

/** Envia o código por email (nunca cria usuário). 429 => `rate_limit`. */
export async function enviarCodigoEmail(
	args: { email: string; userIdEsperado: string },
	client: ClienteReauth = clientePadrao()
): Promise<ResultadoReauth> {
	gravarUserIdEsperado(args.userIdEsperado);
	try {
		const { error } = await client.auth.signInWithOtp({
			email: args.email,
			options: { shouldCreateUser: false }
		});
		if (!error) return { ok: true };
		if (ehRateLimit(error)) {
			return { ok: false, motivo: 'rate_limit', mensagem: 'Aguarde antes de pedir outro código.' };
		}
		return { ok: false, motivo: 'erro', mensagem: 'Não foi possível enviar o código. Tente de novo.' };
	} catch {
		return { ok: false, motivo: 'erro', mensagem: 'Não foi possível enviar o código. Tente de novo.' };
	}
}

/** Confere o código na MESMA aba (sem link PKCE). */
export async function verificarCodigoEmail(
	args: { email: string; codigo: string; userIdEsperado: string },
	client: ClienteReauth = clientePadrao()
): Promise<ResultadoReauth> {
	const token = args.codigo.trim();
	if (!codigoValido(token)) {
		return { ok: false, motivo: 'codigo_invalido', mensagem: 'Digite o código enviado para o seu email.' };
	}
	gravarUserIdEsperado(args.userIdEsperado);
	let resposta;
	try {
		resposta = await client.auth.verifyOtp({ email: args.email, token, type: 'email' });
	} catch {
		return { ok: false, motivo: 'erro', mensagem: 'Não foi possível conferir o código. Tente de novo.' };
	}
	if (resposta.error) {
		if (ehRateLimit(resposta.error)) {
			return { ok: false, motivo: 'rate_limit', mensagem: 'Muitas tentativas. Aguarde um pouco e tente de novo.' };
		}
		return { ok: false, motivo: 'codigo_invalido', mensagem: 'Código inválido ou expirado.' };
	}
	if (resposta.data.user?.id !== args.userIdEsperado) return abortarPorOutraConta(client);
	return { ok: true };
}

/** URL de retorno do Google: o callback com `reauth=1` só troca o código por sessão. */
export function urlRetornoGoogle(origin: string): string {
	return `${origin}/auth/callback?next=${encodeURIComponent('/excluir-conta?etapa=confirmar')}&reauth=1`;
}

/** Google: redireciona para a escolha de conta; a comparação de id acontece no callback. */
export async function reautenticarComGoogle(
	args: { userIdEsperado: string; origin?: string },
	client: ClienteReauth = clientePadrao()
): Promise<ResultadoReauth> {
	gravarUserIdEsperado(args.userIdEsperado);
	const origin = args.origin ?? (typeof window !== 'undefined' ? window.location.origin : '');
	try {
		const { error } = await client.auth.signInWithOAuth({
			provider: 'google',
			options: {
				redirectTo: urlRetornoGoogle(origin),
				queryParams: { prompt: 'select_account' }
			}
		});
		if (error) {
			return { ok: false, motivo: 'erro', mensagem: 'Não foi possível abrir o login do Google.' };
		}
		return { ok: true };
	} catch {
		return { ok: false, motivo: 'erro', mensagem: 'Não foi possível abrir o login do Google.' };
	}
}
