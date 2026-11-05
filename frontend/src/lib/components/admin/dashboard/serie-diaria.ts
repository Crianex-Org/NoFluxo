/**
 * Série diária do gráfico de cadastros. A RPC get_user_growth só devolve os
 * dias que tiveram cadastro: sem preencher os buracos, um dia zerado some e as
 * barras deixam de corresponder a dias corridos (o eixo mente).
 */
import type { UserGrowthPoint } from '$lib/types/dashboard';

export interface DiaCadastros {
	/** Dia de Brasília (YYYY-MM-DD). */
	dia: string;
	novos: number;
}

/** Data de hoje em Brasília, no formato YYYY-MM-DD. */
export function hojeBrasilia(agora: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: 'America/Sao_Paulo',
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(agora);
}

function somarDias(iso: string, n: number): string {
	const d = new Date(`${iso}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/**
 * Os `dias` dias corridos terminando hoje (ou no último bucket, se a RPC já
 * estiver num dia à frente), com zero onde não houve cadastro. Buckets
 * anteriores à janela — o dia parcial que `now() - 30 days` inclui — saem.
 */
export function preencherDias(
	pontos: UserGrowthPoint[],
	dias: number,
	agora: Date = new Date()
): DiaCadastros[] {
	const porDia = new Map<string, number>();
	for (const p of pontos) {
		const dia = p.bucket.slice(0, 10);
		porDia.set(dia, (porDia.get(dia) ?? 0) + Number(p.novos));
	}
	const hoje = hojeBrasilia(agora);
	const ultimo = pontos.length > 0 ? pontos[pontos.length - 1].bucket.slice(0, 10) : hoje;
	const fim = ultimo > hoje ? ultimo : hoje;
	const serie: DiaCadastros[] = [];
	for (let i = dias - 1; i >= 0; i--) {
		const dia = somarDias(fim, -i);
		serie.push({ dia, novos: porDia.get(dia) ?? 0 });
	}
	return serie;
}

export interface ResumoCadastros {
	total: number;
	mediaDia: number;
	pico: DiaCadastros | null;
}

export function resumirDias(serie: DiaCadastros[]): ResumoCadastros {
	const total = serie.reduce((s, d) => s + d.novos, 0);
	const pico = serie.reduce<DiaCadastros | null>(
		(m, d) => (d.novos > 0 && (!m || d.novos > m.novos) ? d : m),
		null
	);
	return { total, mediaDia: serie.length > 0 ? total / serie.length : 0, pico };
}
