/**
 * Analytics de uso (#353): avisa o backend de cada tela aberta. Dispara e
 * esquece — nunca atrasa a navegação nem mostra erro ao aluno.
 */
import { PUBLIC_API_URL } from '$env/static/public';
import { authService } from '$lib/services/auth.service';
import { deveRegistrarRota, normalizarRotaAnalytics } from '$lib/utils/analytics-rota';

let ultimaRota: string | null = null;

/** Só para testes: esquece a última rota enviada. */
export function _resetAnalytics(): void {
	ultimaRota = null;
}

/**
 * Registra o acesso à rota (`$page.route.id`). Mesma rota em sequência (troca
 * de query, reload de dados) conta uma vez só.
 */
export async function registrarAcesso(routeId: string | null | undefined): Promise<void> {
	if (typeof window === 'undefined' || !PUBLIC_API_URL) return;
	const rota = normalizarRotaAnalytics(routeId);
	if (!deveRegistrarRota(rota)) {
		// passou pelo admin: voltar à tela anterior conta como nova visita
		ultimaRota = null;
		return;
	}
	if (rota === ultimaRota) return;
	ultimaRota = rota;

	try {
		// Sessão local (não força refresh): o token só identifica o usuário no DAU.
		const token = (await authService.getSession())?.access_token;
		await fetch(`${PUBLIC_API_URL}/analytics/acesso`, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				...(token ? { Authorization: `Bearer ${token}` } : {})
			},
			body: JSON.stringify({ rota }),
			// continua mesmo se a aba fechar logo depois
			keepalive: true
		});
	} catch {
		// métrica é melhor-esforço: rede fora, bloqueador de anúncio etc.
	}
}
