/**
 * IRA no histórico SIGAA costuma vir com várias casas decimais (ex.: 4,1234).
 * Guardamos o texto original do PDF em `valor_texto` / `ira_texto` / `iraTexto` para exibir
 * exatamente como no documento, sem arredondamento de `toFixed(1|2)`.
 *
 * O RPC Postgres `casar_disciplinas` pode ser estendido para devolver `ira_texto` em
 * `dados_validacao`; até lá, o cliente mescla `valor_texto` do `extracted_data` ao salvar.
 */

/** Padrão amplo: parte inteira + separador + parte decimal (como no PDF). */
export const REGEX_IRA_HISTORICO = /IRA[:\s]+(\d+[.,]\d+)/i;

/**
 * Converte o trecho capturado do PDF (ex. "4,1234" ou "4.1234") em número,
 * sem alterar o valor — só normaliza o separador decimal.
 */
export function iraStringParaNumero(raw: string): number | null {
	const n = parseFloat(raw.replace(',', '.').trim());
	return Number.isFinite(n) ? n : null;
}

/**
 * Normaliza o IRA vindo de JSON/banco/RPC. Ausente ou não numérico vira `null`
 * (e não 0), para a UI poder dizer "IRA não encontrado" em vez de "IRA: 0".
 */
export function iraOuNull(valor: unknown): number | null {
	if (valor == null) return null;
	if (typeof valor === 'string') {
		if (valor.trim() === '') return null;
		return iraStringParaNumero(valor);
	}
	const n = Number(valor);
	return Number.isFinite(n) ? n : null;
}

export const IRA_NAO_ENCONTRADO = 'IRA não encontrado';

/** Casas decimais do IRA, como no histórico do SIGAA. */
export const IRA_CASAS = 4;

/**
 * IRA calculado (simulador, plano, perfil) sempre com 4 casas, em pt-BR, CORTANDO o que
 * passa da 4ª casa em vez de arredondar: 3,45678 vira 3,4567, nunca 3,4568, e 4,99996
 * não vira 5,0000. `toFixed(8)` só limpa o ruído binário (4,1234 * 10⁴ = 41233,999…)
 * antes do corte.
 */
export function formatarIra(valor: number): string {
	if (!Number.isFinite(valor)) return '';
	const [inteira, decimal = ''] = valor.toFixed(8).split('.');
	return `${inteira},${decimal.slice(0, IRA_CASAS).padEnd(IRA_CASAS, '0')}`;
}

/**
 * Exibe o IRA: prioriza o texto exatamente como no histórico; senão mostra o número
 * com 4 casas, cortadas sem arredondar (`formatarIra`).
 */
export function formatarIraParaExibicao(
	ira: number | null | undefined,
	textoHistorico?: string | null
): string {
	if (textoHistorico != null && String(textoHistorico).trim() !== '') {
		return String(textoHistorico).trim();
	}
	if (ira == null || !Number.isFinite(ira)) return '';
	return formatarIra(ira);
}
