/**
 * Cookies de `localhost` valem para qualquer porta. Com um nome só, a sessão criada no
 * Supabase local era enviada à produção (e vice-versa): `JWSError JWSInvalidSignature`.
 */
export function nomeCookieSessao(urlSupabase: string): string {
	return /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(urlSupabase)
		? 'sb-local-auth-token'
		: 'sb-auth-token';
}
