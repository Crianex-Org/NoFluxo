import type { AiModelCost } from '$lib/types/dashboard';

/**
 * Custo do provedor atual da Darcy (Claude, desde o #413) dentro da janela do
 * card de custos de IA. O log mistura modelos antigos (Sabiá, Gemini) com os
 * novos; o destaque do card mostra só os modelos `claude-*`, somados, e o total
 * geral fica ao lado da lista por modelo.
 */
export interface CustoModeloAtual {
	/** Modelos somados, na ordem em que vieram. */
	modelos: string[];
	custo: number;
	requisicoes: number;
	tokens: number;
	/** Algum dos modelos está sem preço em ai_pricing (custo dele conta 0). */
	semPreco: boolean;
}

export const PREFIXO_MODELO_ATUAL = 'claude-';

export function custoModeloAtual(
	porModelo: Record<string, AiModelCost> | null | undefined
): CustoModeloAtual | null {
	const entradas = Object.entries(porModelo ?? {}).filter(([nome]) =>
		nome.startsWith(PREFIXO_MODELO_ATUAL)
	);
	if (entradas.length === 0) return null;
	return entradas.reduce<CustoModeloAtual>(
		(acc, [nome, m]) => ({
			modelos: [...acc.modelos, nome],
			custo: acc.custo + (m.custo ?? 0),
			requisicoes: acc.requisicoes + (m.requisicoes ?? 0),
			tokens: acc.tokens + (m.tokens ?? 0),
			semPreco: acc.semPreco || Boolean(m.sem_preco)
		}),
		{ modelos: [], custo: 0, requisicoes: 0, tokens: 0, semPreco: false }
	);
}
