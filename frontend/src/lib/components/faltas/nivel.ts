/**
 * Cores de status do Controle de Faltas. Status nunca vai só na cor: toda
 * indicação leva ícone e rótulo junto (ver `ROTULO_NIVEL`).
 */
import type { NivelFaltas } from '$lib/utils/faltas';

export const ROTULO_NIVEL: Record<NivelFaltas, string> = {
	ok: 'Em dia',
	atencao: 'Atenção',
	limite: 'No limite',
	reprovado: 'Passou do limite'
};

/** Preenchimento da barra de progresso. */
export const BARRA_NIVEL: Record<NivelFaltas, string> = {
	ok: 'bg-emerald-500 dark:bg-emerald-400',
	atencao: 'bg-amber-500 dark:bg-amber-400',
	limite: 'bg-red-600 dark:bg-red-400',
	reprovado: 'bg-red-600 dark:bg-red-400'
};

/** Selo (chip) com fundo suave. */
export const SELO_NIVEL: Record<NivelFaltas, string> = {
	ok: 'bg-emerald-500/10 text-emerald-800 ring-emerald-600/20 dark:text-emerald-300 dark:ring-emerald-400/25',
	atencao: 'bg-amber-500/10 text-amber-900 ring-amber-600/25 dark:text-amber-200 dark:ring-amber-400/25',
	limite: 'bg-red-500/10 text-red-800 ring-red-600/20 dark:text-red-300 dark:ring-red-400/25',
	reprovado: 'bg-red-500/10 text-red-800 ring-red-600/20 dark:text-red-300 dark:ring-red-400/25'
};

/** Caixa de mensagem principal do detalhe. */
export const CAIXA_NIVEL: Record<NivelFaltas, string> = {
	ok: 'border-emerald-600/25 bg-emerald-500/[0.07] dark:border-emerald-400/25',
	atencao: 'border-amber-600/30 bg-amber-500/[0.08] dark:border-amber-400/30',
	limite: 'border-red-600/30 bg-red-500/[0.07] dark:border-red-400/30',
	reprovado: 'border-red-600/30 bg-red-500/[0.07] dark:border-red-400/30'
};

export const ICONE_COR_NIVEL: Record<NivelFaltas, string> = {
	ok: 'text-emerald-700 dark:text-emerald-400',
	atencao: 'text-amber-700 dark:text-amber-400',
	limite: 'text-red-700 dark:text-red-400',
	reprovado: 'text-red-700 dark:text-red-400'
};
