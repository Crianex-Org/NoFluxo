/**
 * Rótulos e totais dos semestres do Plano de Formatura, compartilhados entre o
 * canvas interativo (PlannerSvelteFlow) e a versão impressa (PlanoFormaturaPrint).
 *
 * A impressão/PDF não fotografa o canvas: ela lista o plano inteiro a partir dos
 * dados, então nada fica de fora por causa de zoom, pan ou tamanho da janela.
 */
import type { PlanoFormatura, SemestrePlano } from '$lib/types/plano-formatura';

/** Item mínimo de uma matéria em curso (MATR). */
export interface MateriaEmCurso {
	codigo: string;
	nome?: string;
	creditos?: number;
}

/** Horas do semestre; slots genéricos (optativa/complementar) contam pelo ch. */
export function horasDoSemestre(s: SemestrePlano): number {
	return (
		s._horasInternas ??
		s.materias.reduce((acc, m) => acc + ('codigo' in m ? horasDaMateria(m) : m.ch), 0)
	);
}

/** Horas de uma disciplina (1 crédito = 15h; sem créditos, assume 4). */
function horasDaMateria(m: { creditos?: number }): number {
	return (m.creditos ?? 4) * 15;
}

/**
 * Rótulo do semestre `index` do plano. Sem matrícula (MATR) no semestre corrente,
 * é ele que o plano preenche — espelha `offsetSemestre` do backend
 * (plano_formatura.service.ts), que gera os períodos assim.
 */
export function rotuloSemestrePlano(
	semestre: SemestrePlano,
	index: number,
	semestreAtual: number,
	temMATR: boolean
): string {
	const numero = semestreAtual + index + (temMATR ? 1 : 0);
	const tipo =
		!temMATR && index === 0
			? 'Semestre atual'
			: semestre.tipo === 'recomendado'
				? 'Recomendado'
				: 'Estimado';
	const periodo = semestre.semestre ? ` (${semestre.semestre})` : '';
	return `Semestre ${numero}${periodo} — ${tipo}`;
}

export function rotuloSemestreEmCurso(semestreAtual: number): string {
	return `Semestre ${semestreAtual} (Em Curso)`;
}

/**
 * Rótulos de integralização por coluna, já calculados para o canvas
 * (`calcularIntegralizacaoPorSemestre`, no store do plano). A impressão recebe os
 * mesmos, para tela e PDF não divergirem.
 */
export interface IntegralizacaoImpressao {
	emCurso: { rotuloIntegralizacao: string } | null;
	plano: { rotuloIntegralizacao: string }[];
}

export interface LinhaImpressao {
	codigo?: string;
	nome: string;
	horas: number;
	critica: boolean;
	optativa: boolean;
}

export interface SemestreImpressao {
	titulo: string;
	integralizado?: string;
	horas: number;
	linhas: LinhaImpressao[];
}

/**
 * Lista o plano inteiro, semestre a semestre, no formato da impressão: o semestre
 * em curso (quando há MATR) seguido de todos os semestres planejados.
 */
export function montarSemestresImpressao(
	plano: PlanoFormatura,
	materiasMATR: MateriaEmCurso[],
	semestreAtual: number,
	integColunas?: IntegralizacaoImpressao | null
): SemestreImpressao[] {
	const temMATR = materiasMATR.length > 0;
	const saida: SemestreImpressao[] = [];

	if (temMATR) {
		const linhas = materiasMATR.map((m) => ({
			codigo: m.codigo,
			nome: m.nome ?? m.codigo,
			horas: horasDaMateria(m),
			critica: false,
			optativa: false
		}));
		saida.push({
			titulo: rotuloSemestreEmCurso(semestreAtual),
			integralizado: integColunas?.emCurso?.rotuloIntegralizacao,
			horas: linhas.reduce((acc, l) => acc + l.horas, 0),
			linhas
		});
	}

	plano.plano.forEach((semestre, index) => {
		const horas = horasDoSemestre(semestre);
		saida.push({
			titulo: rotuloSemestrePlano(semestre, index, semestreAtual, temMATR),
			integralizado: integColunas?.plano[index]?.rotuloIntegralizacao,
			horas,
			linhas: semestre.materias.map((m) =>
				'codigo' in m
					? {
							codigo: m.codigo,
							nome: m.nome,
							horas: horasDaMateria(m),
							critica: m.critica,
							optativa: Boolean(m.optativa)
						}
					: {
							nome:
								m.descricao ||
								(m.tipo === 'optativa_slot' ? 'Optativas a escolher' : 'Atividades complementares'),
							horas: m.ch,
							critica: false,
							optativa: m.tipo === 'optativa_slot'
						}
			)
		});
	});

	return saida;
}

/** Formata a carga conforme a unidade escolhida na tela (créditos = horas / 15). */
export function formatarCarga(horas: number, unidade: 'creditos' | 'horas'): string {
	return unidade === 'horas' ? `${Math.round(horas)}h` : `${Math.round(horas / 15)} cr`;
}
