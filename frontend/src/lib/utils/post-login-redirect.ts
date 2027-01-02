import { ROUTES } from '$lib/config/routes';

/**
 * Escolhe o destino pós-login: honra um redirect explícito (?redirect=/?next=) se for um
 * caminho interno seguro; senão manda quem já tem fluxograma salvo direto para o fluxograma
 * em vez de repetir a tela de upload de histórico.
 */
export function resolvePostLoginRedirect(candidatePath: string, hasFluxograma: boolean): string {
	if (
		candidatePath.startsWith('/') &&
		!candidatePath.startsWith('//') &&
		!candidatePath.includes('://') &&
		// Navegadores tratam "\" como "/" em URLs: "/\evil.com" viraria "//evil.com".
		!candidatePath.includes('\\')
	) {
		return candidatePath;
	}
	return hasFluxograma ? ROUTES.MEU_FLUXOGRAMA : ROUTES.UPLOAD_HISTORICO;
}

/** /primeiro-acesso levando o destino pós-login; a página o filtra de novo com resolvePostLoginRedirect. */
export function rotaPrimeiroAcesso(destino = ''): string {
	return destino ? `${ROUTES.PRIMEIRO_ACESSO}?next=${encodeURIComponent(destino)}` : ROUTES.PRIMEIRO_ACESSO;
}

/**
 * `redirectTo` do OAuth Google quando há um `?redirect=` interno seguro; `undefined` (usa o
 * padrão do auth.service) quando não há ou quando o candidato é rejeitado.
 */
export function buildGoogleRedirectTo(origin: string, redirectParam: string): string | undefined {
	if (!redirectParam) return undefined;
	const interno = resolvePostLoginRedirect(redirectParam, false);
	// resolvePostLoginRedirect cai no fallback quando rejeita; só passa adiante o que ele aceitou.
	if (interno !== redirectParam) return undefined;
	return `${origin}/auth/callback?next=${encodeURIComponent(interno)}`;
}
