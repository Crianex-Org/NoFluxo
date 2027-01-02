/**
 * Analytics de uso (#353): a rota que vai para o banco é o PADRÃO da rota do
 * SvelteKit (`$page.route.id`), não a URL — então nunca leva IDs, nome de
 * curso, query string nem hash. Ex.: `/(protected)/plano-formatura` →
 * `/plano-formatura`; `/meu-fluxograma/[courseName]` → `/meu-fluxograma/:courseName`.
 */

/** Mesmo formato que o backend e o CHECK da tabela aceitam. */
const RE_ROTA = /^\/[A-Za-z0-9/:_-]{0,80}$/;

/**
 * Telas que não entram nas métricas: o uso da equipe no admin e as páginas
 * de desenvolvimento distorceriam o ranking.
 */
const PREFIXOS_IGNORADOS = ['/admin', '/dev', '/auth/callback'];

/** Rota sem página (404) conta junta, para ver link quebrado sem guardar a URL. */
export const ROTA_NAO_ENCONTRADA = '/404';

export function normalizarRotaAnalytics(routeId: string | null | undefined): string {
	if (!routeId) return ROTA_NAO_ENCONTRADA;
	const rota =
		routeId
			// grupos de layout: (protected)
			.replace(/\/\([^)]+\)/g, '')
			// parâmetros: [courseName], [[opcional]], [...resto], [id=matcher]
			.replace(/\[\[?(?:\.\.\.)?([A-Za-z0-9_]+)(?:=[A-Za-z0-9_]+)?\]?\]/g, ':$1') || '/';
	return RE_ROTA.test(rota) ? rota : '/outros';
}

export function deveRegistrarRota(rota: string): boolean {
	return !PREFIXOS_IGNORADOS.some((p) => rota === p || rota.startsWith(p + '/'));
}
