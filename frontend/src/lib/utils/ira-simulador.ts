/**
 * Cálculo do IRA (Resolução CEG 0001/2020, Art. 2º):
 *
 *   IRA = Σ (Eᵢ · Crᵢ · Seᵢ) / Σ (Crᵢ · Seᵢ)
 *
 * - n   = disciplinas cursadas com menção pelo estudante;
 * - Eᵢ  = peso da menção (SS=5, MS=4, MM=3, MI=2, II=1, SR=0);
 * - Crᵢ = créditos da disciplina;
 * - Seᵢ = semestre (ordinal) em que foi cursada, no máximo 6.
 *
 * Reprovações contam (inclusive as já superadas): por isso o upload guarda
 * TODAS as tentativas com menção em `historicoIra`, antes da consolidação.
 * Exceção conferida com o SIGAA: reprovação por falta (REPF) não entra — o
 * upload já a descarta.
 */

import { formatarIra } from '$lib/utils/ira';

export const PESO_MENCAO = { SS: 5, MS: 4, MM: 3, MI: 2, II: 1, SR: 0 } as const;

export type MencaoIra = keyof typeof PESO_MENCAO;

export const MENCOES_IRA = Object.keys(PESO_MENCAO) as MencaoIra[];

/** Teto de Seᵢ definido pela resolução. */
export const SE_MAXIMO = 6;

/** Uma disciplina cursada (ou simulada) com menção. */
export interface RegistroIra {
	codigo: string;
	nome?: string | null;
	mencao: string;
	creditos: number;
	/** "AAAA.P" em que foi cursada. */
	anoPeriodo: string | null;
}

export interface TermoIra {
	registro: RegistroIra;
	peso: number;
	creditos: number;
	se: number;
	/** Eᵢ · Crᵢ · Seᵢ */
	numerador: number;
	/** Crᵢ · Seᵢ */
	denominador: number;
}

export interface ResultadoIra {
	ira: number;
	somaNumerador: number;
	somaDenominador: number;
	termos: TermoIra[];
}

const RE_PERIODO = /^\d{4}\.\d$/;

export function normalizarMencao(mencao: unknown): MencaoIra | null {
	const m = String(mencao ?? '').trim().toUpperCase();
	return m in PESO_MENCAO ? (m as MencaoIra) : null;
}

function periodoValido(p: string | null | undefined): string | null {
	const s = String(p ?? '').trim();
	return RE_PERIODO.test(s) ? s : null;
}

/** Período letivo regular seguinte ("2025.2" → "2026.1"). */
export function proximoPeriodo(periodo: string): string {
	const [ano, per] = periodo.split('.').map(Number);
	return per === 1 ? `${ano}.2` : `${ano + 1}.1`;
}

/**
 * Seᵢ como o SIGAA calcula: aritmética sobre "AAAA.P" a partir do ingresso,
 * `(ano − ano₀)·2 + (P − P₀) + 1`, limitada a 6. Assim o verão (2023.4) de
 * quem entrou em 2023.1 vale 4 — e é com esse valor que o IRA do histórico
 * fecha (conferido com históricos reais, #315).
 */
export function seDoPeriodo(periodo: string, primeiroPeriodo: string): number {
	const [ano, per] = periodo.split('.').map(Number);
	const [ano0, per0] = primeiroPeriodo.split('.').map(Number);
	const ordinal = (ano - ano0) * 2 + (per - per0) + 1;
	return Math.min(SE_MAXIMO, Math.max(1, ordinal));
}

export interface OpcoesIra {
	/**
	 * Primeiro período do aluno na UnB (base do Seᵢ). Sem ele, usa o mais antigo
	 * entre os registros — o que subestima o Seᵢ se o primeiro semestre não teve
	 * menção (só trancamentos, por exemplo).
	 */
	primeiroPeriodo?: string | null;
}

/** O que o upload guarda para recalcular e simular o IRA. */
export interface HistoricoIra {
	primeiroPeriodo: string | null;
	registros: RegistroIra[];
}

/** Calcula o IRA. `null` quando nenhuma disciplina tem menção (denominador 0). */
export function calcularIra(registros: RegistroIra[], opcoes: OpcoesIra = {}): ResultadoIra | null {
	const validos = registros.filter(
		(r) => normalizarMencao(r.mencao) !== null && periodoValido(r.anoPeriodo) && r.creditos > 0
	);
	const periodos = validos.map((r) => r.anoPeriodo!).sort();
	const primeiro = periodoValido(opcoes.primeiroPeriodo) ?? periodos[0];

	const termos: TermoIra[] = validos.map((registro) => {
		const peso = PESO_MENCAO[normalizarMencao(registro.mencao)!];
		const se = seDoPeriodo(registro.anoPeriodo!, primeiro);
		const creditos = registro.creditos;
		return {
			registro,
			peso,
			creditos,
			se,
			numerador: peso * creditos * se,
			denominador: creditos * se
		};
	});

	const somaNumerador = termos.reduce((acc, t) => acc + t.numerador, 0);
	const somaDenominador = termos.reduce((acc, t) => acc + t.denominador, 0);
	if (somaDenominador === 0) return null;
	return { ira: somaNumerador / somaDenominador, somaNumerador, somaDenominador, termos };
}

/** IRA acumulado ao fim de cada período que tem disciplina com menção. */
export function iraAcumuladoPorPeriodo(
	registros: RegistroIra[],
	opcoes: OpcoesIra = {}
): Map<string, number> {
	const resultado = calcularIra(registros, opcoes);
	const out = new Map<string, number>();
	if (!resultado) return out;
	const periodos = [...new Set(resultado.termos.map((t) => t.registro.anoPeriodo!))].sort();
	let num = 0;
	let den = 0;
	for (const p of periodos) {
		for (const t of resultado.termos) {
			if (t.registro.anoPeriodo !== p) continue;
			num += t.numerador;
			den += t.denominador;
		}
		if (den > 0) out.set(p, num / den);
	}
	return out;
}

/** Número com vírgula decimal e sem zeros à direita desnecessários. */
export function formatarNumeroIra(valor: number, casas = 4): string {
	return valor.toLocaleString('pt-BR', {
		minimumFractionDigits: 0,
		maximumFractionDigits: casas,
		useGrouping: false
	});
}

/** Em TeX a vírgula vira pontuação; `{,}` mantém o separador decimal colado. */
function texNumero(valor: number, casas = 4): string {
	return formatarNumeroIra(valor, casas).replace(',', '{,}');
}

function texTexto(s: string): string {
	return `\\text{${s.replace(/[\\{}$&#^_%~]/g, '')}}`;
}

/**
 * Passo a passo do cálculo em blocos de TeX (modo display), na ordem:
 * fórmula, tabela de termos, somatórios e resultado.
 */
export function gerarPassoAPassoTex(resultado: ResultadoIra): string[] {
	const formula =
		'\\mathrm{IRA} = \\dfrac{\\sum_{i=1}^{n} E_i \\, Cr_i \\, Se_i}{\\sum_{i=1}^{n} Cr_i \\, Se_i}' +
		'\\qquad E: \\; \\text{SS}=5,\\ \\text{MS}=4,\\ \\text{MM}=3,\\ \\text{MI}=2,\\ \\text{II}=1,\\ \\text{SR}=0' +
		' \\qquad Se_i \\le 6';

	const linhas = resultado.termos.map(
		(t, i) =>
			`${i + 1} & ${texTexto(t.registro.codigo)} & ${texTexto(t.registro.anoPeriodo ?? '')} & ` +
			`${texTexto(normalizarMencao(t.registro.mencao)!)} & ${t.peso} & ${texNumero(t.creditos)} & ${t.se} & ` +
			`${texNumero(t.numerador)} & ${texNumero(t.denominador)}`
	);
	const tabela =
		'\\begin{array}{r|l|c|c|c|c|c|r|r}' +
		' i & \\text{Disciplina} & \\text{Período} & \\text{Menção} & E_i & Cr_i & Se_i & E_i \\, Cr_i \\, Se_i & Cr_i \\, Se_i \\\\ \\hline ' +
		linhas.join(' \\\\ ') +
		` \\\\ \\hline & \\textbf{Total} & & & & & & ${texNumero(resultado.somaNumerador)} & ${texNumero(resultado.somaDenominador)}` +
		' \\end{array}';

	const resultadoTex =
		`\\mathrm{IRA} = \\dfrac{${texNumero(resultado.somaNumerador)}}{${texNumero(resultado.somaDenominador)}}` +
		` \\approx \\boxed{${formatarIra(resultado.ira).replace(',', '{,}')}}`;

	return [formula, tabela, resultadoTex];
}
