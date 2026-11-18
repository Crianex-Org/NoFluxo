/**
 * Cotação do dólar para mostrar, no dashboard admin, o equivalente em reais
 * dos custos de IA (cobrados em dólar pela Anthropic).
 *
 * Fonte: PTAX de venda do Banco Central (API pública Olinda, sem chave). É só
 * uma referência de leitura: o que vale para a conta é o valor em dólar e, na
 * fatura do cartão, o câmbio do dia do pagamento mais IOF.
 */

export interface CotacaoDolar {
	/** Reais por 1 dólar. */
	valor: number;
	/** Dia da cotação (AAAA-MM-DD). */
	data: string;
	/** 'ptax' = buscada agora no Banco Central; 'referencia' = valor fixo de reserva. */
	fonte: 'ptax' | 'referencia';
}

/** Usada quando o Banco Central não responde (PTAX de venda de 12/11/2026). */
export const COTACAO_REFERENCIA: CotacaoDolar = { valor: 5.6143, data: '2026-11-12', fonte: 'referencia' };

const URL_PTAX =
	'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoDolarPeriodo(dataInicial=@i,dataFinalCotacao=@f)';

/** MM-DD-AAAA, o formato de data da API do Banco Central. */
function dataBcb(d: Date): string {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${p(d.getMonth() + 1)}-${p(d.getDate())}-${d.getFullYear()}`;
}

/** Última cotação válida da resposta da API; `null` se não houver nenhuma. */
export function ultimaCotacao(resposta: unknown): CotacaoDolar | null {
	const linhas = (resposta as { value?: unknown })?.value;
	if (!Array.isArray(linhas)) return null;
	for (const linha of [...linhas].reverse()) {
		const valor = Number((linha as { cotacaoVenda?: unknown })?.cotacaoVenda);
		const quando = String((linha as { dataHoraCotacao?: unknown })?.dataHoraCotacao ?? '');
		if (Number.isFinite(valor) && valor > 0 && /^\d{4}-\d{2}-\d{2}/.test(quando)) {
			return { valor, data: quando.slice(0, 10), fonte: 'ptax' };
		}
	}
	return null;
}

/**
 * PTAX de venda mais recente (janela de 10 dias, para cobrir fins de semana e
 * feriados). Nunca lança: sem resposta, devolve a cotação de referência.
 */
export async function buscarCotacaoDolar(
	agora: Date = new Date(),
	buscar: typeof fetch = fetch
): Promise<CotacaoDolar> {
	try {
		const inicio = new Date(agora.getTime() - 10 * 86_400_000);
		const url = `${URL_PTAX}?@i='${dataBcb(inicio)}'&@f='${dataBcb(agora)}'&$format=json&$select=cotacaoVenda,dataHoraCotacao`;
		const r = await buscar(url);
		if (!r.ok) return COTACAO_REFERENCIA;
		return ultimaCotacao(await r.json()) ?? COTACAO_REFERENCIA;
	} catch {
		return COTACAO_REFERENCIA;
	}
}

const reais = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * "≈ R$ 561,43" para um valor em dólar; `null` quando não há o que converter
 * (moeda já em reais, sem cotação ou valor ausente).
 */
export function emReais(
	valor: number | null | undefined,
	moeda: string | null | undefined,
	cotacao: CotacaoDolar | null | undefined
): string | null {
	if (moeda !== 'USD' || !cotacao || valor === null || valor === undefined) return null;
	const v = Number(valor);
	if (!Number.isFinite(v)) return null;
	return `≈ ${reais.format(v * cotacao.valor)}`;
}

/** "Conversão pela PTAX de venda de 12/11/2026 (R$ 5,6143 por dólar), Banco Central." */
export function textoCotacao(cotacao: CotacaoDolar): string {
	const [a, m, d] = cotacao.data.split('-');
	const taxa = cotacao.valor.toLocaleString('pt-BR', { minimumFractionDigits: 4, maximumFractionDigits: 4 });
	const origem =
		cotacao.fonte === 'ptax'
			? 'Banco Central'
			: 'valor de referência: o Banco Central não respondeu agora';
	return `Valores em reais são aproximados: PTAX de venda de ${d}/${m}/${a} (R$ ${taxa} por dólar), ${origem}. A cobrança é em dólar.`;
}
