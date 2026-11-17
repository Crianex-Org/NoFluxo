import type { AiPerguntasMetrics, AiPerguntasTema } from '$lib/types/dashboard';

/** Rótulo de cada tema gravado em ai_pergunta_temas (migration 20261116). */
export const ROTULO_TEMA: Record<string, string> = {
	optativas: 'Escolher optativas',
	grade_horarios: 'Grade, turmas e horários',
	mover_materia: 'Adiar ou mover matéria no plano',
	pre_requisitos: 'Pré-requisitos',
	formatura: 'Quanto falta para formar',
	info_disciplina: 'Sobre uma disciplina',
	equivalencias: 'Equivalências e aproveitamento',
	regras_unb: 'Regras e processos da UnB',
	uso_do_site: 'Como usar o site',
	outro: 'Outros assuntos acadêmicos'
};

export const rotuloTema = (tema: string): string => ROTULO_TEMA[tema] ?? tema;

export interface LinhaTema extends AiPerguntasTema {
	rotulo: string;
	/** Digitadas pelo aluno (total menos as de botão). */
	digitadas: number;
	/** Parte do total do ranking, de 0 a 100. */
	pct: number;
	/** Largura da barra em relação ao tema mais frequente, de 0 a 100. */
	barra: number;
}

/** Ranking pronto para o card: percentuais sobre o total dos temas listados. */
export function linhasTemas(metricas: Pick<AiPerguntasMetrics, 'por_tema'>): LinhaTema[] {
	const temas = metricas.por_tema ?? [];
	const total = temas.reduce((s, t) => s + t.perguntas, 0);
	const maior = Math.max(0, ...temas.map((t) => t.perguntas));
	return temas.map((t) => ({
		...t,
		rotulo: rotuloTema(t.tema),
		digitadas: Math.max(0, t.perguntas - t.automaticas),
		pct: total > 0 ? Math.round((t.perguntas / total) * 100) : 0,
		barra: maior > 0 ? Math.round((t.perguntas / maior) * 100) : 0
	}));
}
