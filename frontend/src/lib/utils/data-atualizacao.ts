/**
 * Monta o texto "Atualizado em dd/mm/aaaa" mostrado na tela.
 */

/**
 * Recebe a data em ISO 8601 e devolve "Atualizado em dd/mm/aaaa".
 * Sem data (null) ou com data inválida, devolve null.
 */
export function formatarDataAtualizacao(dataIso: string | null): string | null {
	// Sem data, não há o que mostrar.
	if (dataIso === null) return null;

	const data = new Date(dataIso);
	// Texto que não é data vira uma data inválida (getTime() dá NaN).
	if (Number.isNaN(data.getTime())) return null;

	// 'pt-BR' já escreve a data como dd/mm/aaaa. O fuso fica fixo em Brasília
	// para o dia não depender do fuso da máquina que roda o código.
	return `Atualizado em ${data.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' })}`;
}
