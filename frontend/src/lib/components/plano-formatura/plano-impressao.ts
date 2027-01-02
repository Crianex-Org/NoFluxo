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

/** Dados de integralização do plano (só existem no PlanoFormaturav2). */
export function integralizacaoDo(plano: PlanoFormatura) {
	return 'integralizacao' in plano ? plano.integralizacao : undefined;
}

/**
 * Número do semestre do aluno na coluna `index` do plano. A fonte é o backend
 * (`SemestrePlano.numeroSemestre`, ancorado no período real da coluna); a conta
 * por posição só cobre plano antigo, sem o campo. Toda tela que numera semestre
 * do plano deve passar por aqui.
 */
export function numeroDoSemestre(
	semestre: SemestrePlano,
	index: number,
	semestreAtual: number,
	temMATR: boolean
): number {
	if (typeof semestre.numeroSemestre === 'number') return semestre.numeroSemestre;
	return semestreAtual + (semestre.indice ?? index) + (temMATR ? 1 : 0);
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
	// Verão não é semestre numerado e não desloca a numeração dos demais.
	if (semestre.tipo === 'verao') return `Verão${semestre.semestre ? ` (${semestre.semestre})` : ''}`;
	const numero = numeroDoSemestre(semestre, index, semestreAtual, temMATR);
	// "Semestre atual" só quando a coluna é o próprio semestre do histórico (sem MATR,
	// em aulas); em férias a 1ª coluna já é o próximo.
	const tipo =
		!temMATR && numero === semestreAtual
			? 'Semestre atual'
			: semestre.tipo === 'recomendado'
				? 'Recomendado'
				: 'Estimado';
	const periodo = semestre.semestre ? ` (${semestre.semestre})` : '';
	return `Semestre ${numero}${periodo} — ${tipo}`;
}

/**
 * Aviso da coluna de verão vazia: o verão está no calendário (o backend manda a
 * coluna para o aluno ver o período e a matrícula), mas nada dele é ofertado.
 */
export function avisoVeraoVazio(semestre: SemestrePlano): string | undefined {
	return semestre.tipo === 'verao' && semestre.materias.length === 0
		? 'Nenhuma matéria pendente sua tem turma no verão'
		: undefined;
}

export function rotuloSemestreEmCurso(semestreAtual: number): string {
	return `Semestre ${semestreAtual} (Em Curso)`;
}

/** Projeção "~N% integralizado" a partir das horas acumuladas. */
export function criarPctIntegralizado(
	plano: PlanoFormatura
): (horas: number) => string | undefined {
	const integ = integralizacaoDo(plano);
	return (horas) =>
		integ && integ.horasExigidasTotal > 0
			? `~${Math.min(100, Math.round((horas / integ.horasExigidasTotal) * 100))}% integralizado`
			: undefined;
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
	semestreAtual: number
): SemestreImpressao[] {
	const pct = criarPctIntegralizado(plano);
	const integ = integralizacaoDo(plano);
	let acumuladas = integ?.horasIntegralizadas ?? 0;
	const temMATR = materiasMATR.length > 0;
	const saida: SemestreImpressao[] = [];

	if (temMATR) {
		acumuladas += integ?.horasEmCurso ?? 0;
		const linhas = materiasMATR.map((m) => ({
			codigo: m.codigo,
			nome: m.nome ?? m.codigo,
			horas: horasDaMateria(m),
			critica: false,
			optativa: false
		}));
		saida.push({
			titulo: rotuloSemestreEmCurso(semestreAtual),
			integralizado: pct(acumuladas),
			horas: linhas.reduce((acc, l) => acc + l.horas, 0),
			linhas
		});
	}

	plano.plano.forEach((semestre, index) => {
		const horas = horasDoSemestre(semestre);
		acumuladas += horas;
		saida.push({
			titulo: rotuloSemestrePlano(semestre, index, semestreAtual, temMATR),
			integralizado: pct(acumuladas),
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
