/**
 * Contas do card de analytics de uso (#353): período, resumo do DAU e a
 * geometria da linha. Puro, para testar sem renderizar.
 */
import type { AnalyticsDia } from '$lib/types/dashboard';

export type AtalhoPeriodo = 7 | 30 | 90;
export const ATALHOS_PERIODO: AtalhoPeriodo[] = [7, 30, 90];

/** Hoje em Brasília (AAAA-MM-DD), o mesmo dia que o banco usa. */
export function hojeBrasilia(agora: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: 'America/Sao_Paulo',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(agora);
}

/** Soma dias a uma data AAAA-MM-DD sem passar por fuso. */
export function somarDias(dia: string, n: number): string {
	const [a, m, d] = dia.split('-').map(Number);
	const dt = new Date(Date.UTC(a, m - 1, d + n));
	return dt.toISOString().slice(0, 10);
}

/** Últimos N dias terminando hoje (inclusive). */
export function periodoDoAtalho(dias: AtalhoPeriodo, hoje: string): { inicio: string; fim: string } {
	return { inicio: somarDias(hoje, -(dias - 1)), fim: hoje };
}

export interface ResumoDau {
	/** Média de usuários ativos por dia no período (1 casa). */
	media: number;
	pico: AnalyticsDia | null;
	ultimo: AnalyticsDia | null;
	totalAcessos: number;
}

export function resumirDau(dias: AnalyticsDia[]): ResumoDau {
	if (dias.length === 0) return { media: 0, pico: null, ultimo: null, totalAcessos: 0 };
	const soma = dias.reduce((acc, d) => acc + d.usuarios, 0);
	const pico = dias.reduce((max, d) => (d.usuarios > max.usuarios ? d : max), dias[0]);
	return {
		media: Math.round((soma / dias.length) * 10) / 10,
		pico: pico.usuarios > 0 ? pico : null,
		ultimo: dias[dias.length - 1],
		totalAcessos: dias.reduce((acc, d) => acc + d.acessos, 0)
	};
}

/** Topo "redondo" do eixo y (1, 2, 5 × 10ⁿ) para a grade não cair em 37. */
export function topoEixo(max: number): number {
	if (max <= 0) return 1;
	const base = 10 ** Math.floor(Math.log10(max));
	for (const f of [1, 2, 5, 10]) if (max <= f * base) return f * base;
	return 10 * base;
}

export interface GeometriaLinha {
	/** Atributo `d` do path. */
	d: string;
	/** x de cada ponto (0..largura), para o crosshair. */
	xs: number[];
	ys: number[];
	topo: number;
}

/** Linha do DAU num retângulo largura × altura, com o zero na base. */
export function geometriaLinha(dias: AnalyticsDia[], largura: number, altura: number): GeometriaLinha {
	const topo = topoEixo(Math.max(0, ...dias.map((d) => d.usuarios)));
	const n = dias.length;
	const xs = dias.map((_, i) => (n <= 1 ? largura / 2 : (i * largura) / (n - 1)));
	const ys = dias.map((d) => altura - (d.usuarios / topo) * altura);
	const d = xs.map((x, i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${ys[i].toFixed(1)}`).join(' ');
	return { d, xs, ys, topo };
}

/** Índice do ponto mais perto de x (0..largura). */
export function indiceMaisProximo(xs: number[], x: number): number {
	let melhor = 0;
	for (let i = 1; i < xs.length; i++) {
		if (Math.abs(xs[i] - x) < Math.abs(xs[melhor] - x)) melhor = i;
	}
	return melhor;
}

/**
 * "17 nov." (ou "17 nov. 2026" com `comAno`) a partir de AAAA-MM-DD, sem o
 * deslocamento de fuso do new Date().
 */
export function formatarDia(dia: string, comAno = false): string {
	const [a, m, d] = dia.split('-').map(Number);
	return new Date(a, m - 1, d).toLocaleDateString('pt-BR', {
		day: '2-digit',
		month: 'short',
		...(comAno ? { year: 'numeric' } : {})
	});
}

/** Nome legível de algumas rotas no ranking; o resto mostra o padrão. */
const NOMES_ROTA: Record<string, string> = {
	'/': 'Início',
	'/404': 'Página não encontrada',
	'/outros': 'Outras',
	'/meu-fluxograma': 'Meu fluxograma',
	'/meu-fluxograma/:courseName': 'Meu fluxograma (curso)',
	'/fluxogramas': 'Fluxogramas',
	'/disciplinas': 'Disciplinas',
	'/plano-formatura': 'Plano de formatura',
	'/simulador-ira': 'Simulador de IRA',
	'/planejamento/grade': 'Montador de grade',
	'/assistente': 'Assistente (Darcy)',
	'/upload-historico': 'Importar histórico',
	'/perfil': 'Perfil',
	'/login': 'Login',
	'/signup': 'Cadastro'
};

export function nomeDaRota(rota: string): string {
	return NOMES_ROTA[rota] ?? rota;
}
