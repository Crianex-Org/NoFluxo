/**
 * Período letivo: tipo da resposta do backend (`GET /planejamento/periodo-letivo`)
 * e aritmética pura sobre "AAAA.P". A decisão de QUAL é o período vigente é do
 * backend (lê o calendário acadêmico); o frontend nunca deduz por mês.
 */

export type FasePeriodo =
	| 'em_aulas'
	| 'ferias'
	| 'matricula'
	| 'rematricula'
	| 'matricula_extraordinaria';

/** Janela de uma fase administrativa (ISO-8601 com offset); `null` = a SAA ainda não divulgou. */
export interface JanelaPeriodo {
	inicio: string | null;
	fim: string | null;
}

export interface JanelasPeriodo {
	matricula: JanelaPeriodo | null;
	rematricula: JanelaPeriodo | null;
	matriculaExtraordinaria: JanelaPeriodo | null;
}

export interface PeriodoLetivo {
	/** Período letivo vigente — em férias, já é o próximo a começar (ex.: 2027.1 em dez/2026). */
	periodo: string;
	/** Período seguinte a `periodo`. */
	proximo: string;
	/** true quando há aulas em andamento; false nas férias entre semestres. */
	emAulas: boolean;
	/** Origem da decisão (ex.: calendário no banco). */
	fonte?: string;
	/**
	 * Período cuja oferta de turmas deve ser CONSULTADA na tabela `turmas`. Igual a `periodo`,
	 * exceto em férias quando o SIGAA ainda não publicou o próximo (aí é o semestre anterior).
	 * Estado salvo (pool, cenários) continua chaveado por `periodo`.
	 */
	periodoOferta: string;
	/** true quando `periodoOferta` é só uma estimativa (oferta de `periodo` ainda não publicada). */
	ofertaEstimada: boolean;
	/** Fase do calendário. Resposta antiga do backend: derivada de `emAulas`. */
	fase: FasePeriodo;
	/** Janelas de matrícula conhecidas; `null` em cada chave = sem dado. */
	janelas: JanelasPeriodo;
	/** Início das aulas de `periodo` ('AAAA-MM-DD', data pura), só se o backend informar. */
	dataInicio?: string | null;
	/** Fim das aulas de `periodo` ('AAAA-MM-DD'), só se o backend informar. */
	dataFim?: string | null;
	/** Janelas do período `proximo` (mesmo shape de `janelas`); ausente = vazias. */
	janelasProximo?: JanelasPeriodo;
	/** De qual período veio a janela que definiu `fase`; `null` em em_aulas/ferias. */
	origemFase?: OrigemFase;
	/**
	 * Período vigente agora, segundo o calendário: o verão (ex.: 2026.4) da abertura
	 * da matrícula dele até o fim das aulas; senão igual a `periodo`. É o que se mostra
	 * como "período atual"; `periodo` segue como base da oferta e do plano.
	 */
	periodoVigente?: string;
	/** Verão do calendário ainda não encerrado; `null`/ausente se não cadastrado. */
	verao?: VeraoPeriodo | null;
}

/** Verão cadastrado no calendário acadêmico (admin/scraper). */
export interface VeraoPeriodo {
	/** 'AAAA.4' (ou .3). */
	periodo: string;
	dataInicio: string | null;
	dataFim: string | null;
	janelas: JanelasPeriodo;
	/** true enquanto é o período vigente (matrícula aberta até o fim das aulas). */
	vigente: boolean;
}

export type OrigemFase = 'periodo' | 'proximo' | 'verao' | null;

/** Origem válida ou `null` (valor desconhecido/ausente). */
export function normalizarOrigemFase(valor: unknown): OrigemFase {
	return valor === 'periodo' || valor === 'proximo' || valor === 'verao' ? valor : null;
}

const RE_VERAO = /^\d{4}\.[34]$/;

/** Verão válido do backend, senão `null` (resposta antiga ou malformada). */
export function normalizarVerao(valor: unknown): VeraoPeriodo | null {
	if (!valor || typeof valor !== 'object') return null;
	const v = valor as Record<string, unknown>;
	if (!RE_VERAO.test(String(v.periodo ?? ''))) return null;
	return {
		periodo: v.periodo as string,
		dataInicio: normalizarDataPura(v.dataInicio),
		dataFim: normalizarDataPura(v.dataFim),
		janelas: normalizarJanelas(v.janelas),
		vigente: v.vigente === true
	};
}

const RE_DATA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Data pura 'AAAA-MM-DD' real (sem fuso), senão `null`. */
export function normalizarDataPura(valor: unknown): string | null {
	if (typeof valor !== 'string') return null;
	const m = RE_DATA.exec(valor);
	if (!m) return null;
	const [a, me, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
	const dt = new Date(Date.UTC(a, me - 1, d));
	const ok = dt.getUTCFullYear() === a && dt.getUTCMonth() === me - 1 && dt.getUTCDate() === d;
	return ok ? valor : null;
}

/** dd/MM de uma data pura, sem passar por Date (não desloca o dia). */
function diaMesPuro(data: string): string {
	return `${data.slice(8, 10)}/${data.slice(5, 7)}`;
}

const FASES: readonly FasePeriodo[] = [
	'em_aulas',
	'ferias',
	'matricula',
	'rematricula',
	'matricula_extraordinaria'
];

const RE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

/** ISO-8601 com offset e data real, senão `null` (nunca lança). */
export function normalizarIso(valor: unknown): string | null {
	if (typeof valor !== 'string' || !RE_ISO.test(valor)) return null;
	return Number.isNaN(Date.parse(valor)) ? null : valor;
}

/** Fase válida ou, em resposta antiga/inválida, derivada de `emAulas`. */
export function normalizarFase(fase: unknown, emAulas: boolean): FasePeriodo {
	return FASES.includes(fase as FasePeriodo)
		? (fase as FasePeriodo)
		: emAulas
			? 'em_aulas'
			: 'ferias';
}

function normalizarJanela(valor: unknown): JanelaPeriodo | null {
	if (!valor || typeof valor !== 'object') return null;
	const v = valor as { inicio?: unknown; fim?: unknown };
	const inicio = normalizarIso(v.inicio);
	const fim = normalizarIso(v.fim);
	if (inicio && fim && Date.parse(fim) < Date.parse(inicio)) return null; // malformada
	return inicio || fim ? { inicio, fim } : null;
}

/** Janelas válidas; qualquer item malformado vira `null`, sem afetar os demais. */
export function normalizarJanelas(valor: unknown): JanelasPeriodo {
	const v = (valor && typeof valor === 'object' ? valor : {}) as Record<string, unknown>;
	return {
		matricula: normalizarJanela(v.matricula),
		rematricula: normalizarJanela(v.rematricula),
		matriculaExtraordinaria: normalizarJanela(v.matriculaExtraordinaria)
	};
}

const FUSO = 'America/Sao_Paulo';
const fmtData = new Intl.DateTimeFormat('pt-BR', {
	timeZone: FUSO,
	day: '2-digit',
	month: '2-digit'
});
const fmtHora = new Intl.DateTimeFormat('pt-BR', {
	timeZone: FUSO,
	hour: '2-digit',
	minute: '2-digit',
	hourCycle: 'h23'
});

/** dd/MM em America/Sao_Paulo, independente do fuso do navegador. */
function diaMes(iso: string): string {
	return fmtData.format(new Date(iso));
}
/** HH:mm em America/Sao_Paulo. */
function horaMin(iso: string): string {
	return fmtHora.format(new Date(iso));
}

type FaseAdmin = Exclude<FasePeriodo, 'em_aulas' | 'ferias'>;
const NOME_FASE: Record<FaseAdmin, string> = {
	matricula: 'Matrícula',
	rematricula: 'Rematrícula',
	matricula_extraordinaria: 'Matrícula extraordinária'
};
/** Rótulo curto da fase atual (ex.: "Período sem aulas — 2027.1 começa em 15/03"). */
export function rotuloFase(
	letivo: Pick<PeriodoLetivo, 'fase' | 'periodo' | 'dataInicio'> &
		Partial<Pick<PeriodoLetivo, 'origemFase' | 'verao'>>
): string {
	if (letivo.origemFase === 'verao' && letivo.verao) {
		const v = letivo.verao;
		switch (letivo.fase) {
			case 'em_aulas':
				return `Verão ${v.periodo} em andamento`;
			case 'ferias': {
				const inicio = normalizarDataPura(v.dataInicio);
				return inicio ? `Verão ${v.periodo} começa em ${diaMesPuro(inicio)}` : `Verão ${v.periodo}`;
			}
			default:
				return `${NOME_FASE[letivo.fase]} do verão ${v.periodo} em andamento`;
		}
	}
	switch (letivo.fase) {
		case 'em_aulas':
			return `Período letivo ${letivo.periodo} em andamento`;
		case 'ferias': {
			const inicio = normalizarDataPura(letivo.dataInicio);
			return inicio
				? `Período sem aulas — ${letivo.periodo} começa em ${diaMesPuro(inicio)}`
				: 'Período sem aulas';
		}
		default:
			return `${NOME_FASE[letivo.fase]} em andamento`;
	}
}

function linhaJanela(nome: string, j: JanelaPeriodo | null, agora: Date): string {
	if (!j) return `${nome}: datas ainda não divulgadas`;
	const t = agora.getTime();
	const ini = j.inicio ? Date.parse(j.inicio) : null;
	const fim = j.fim ? Date.parse(j.fim) : null;
	if (j.fim && fim !== null && ini !== null && t >= ini && t <= fim) {
		return `${nome} aberta até ${diaMes(j.fim)} ${horaMin(j.fim)}`;
	}
	if (j.inicio && j.fim) {
		const a = diaMes(j.inicio);
		const b = diaMes(j.fim);
		return a === b ? `${nome}: ${a}` : `${nome}: ${a} a ${b}`;
	}
	if (j.inicio) return `${nome}: a partir de ${diaMes(j.inicio)}`;
	return `${nome}: até ${diaMes(j.fim as string)}`;
}

const MAX_LINHAS = 3;

/** Linhas só das janelas conhecidas e ainda não encerradas do período `proximo`. */
function linhasProximo(
	letivo: Pick<PeriodoLetivo, 'proximo' | 'janelasProximo'>,
	agora: Date,
	apenasFuturas: boolean
): string[] {
	const j = letivo.janelasProximo;
	if (!j) return [];
	const itens: [string, JanelaPeriodo | null][] = [
		['Matrícula', j.matricula],
		['Rematrícula', j.rematricula],
		['Matrícula extraordinária', j.matriculaExtraordinaria]
	];
	return itens
		.filter(([, w]) => {
			if (!w) return false;
			if (!apenasFuturas) return true;
			const ref = w.fim ?? w.inicio;
			return ref !== null && Date.parse(ref) >= agora.getTime();
		})
		.map(([nome, w]) => linhaJanela(`${nome} ${letivo.proximo}`, w, agora))
		.slice(0, MAX_LINHAS);
}

/**
 * Linhas de janelas (máx. 3). Origem `proximo`: só as janelas conhecidas do próximo
 * período, com o período no rótulo. Em aulas: janelas futuras do próximo, se houver
 * (senão nada). Demais fases: uma linha por janela do período vigente; janela em curso
 * vira "aberta até dd/MM HH:mm"; sem dado, "datas ainda não divulgadas".
 */
export function resumoJanelas(
	letivo: Pick<PeriodoLetivo, 'janelas'> &
		Partial<Pick<PeriodoLetivo, 'proximo' | 'janelasProximo' | 'origemFase' | 'fase' | 'verao'>>,
	agora: Date = new Date()
): string[] {
	// Verão vigente ou ainda por abrir: as janelas dele vêm primeiro, com o período no
	// rótulo (ex.: "Matrícula 2026.4: 22/12 a 26/12"), antes das do regular.
	const doVerao = letivo.verao
		? linhasProximo({ proximo: letivo.verao.periodo, janelasProximo: letivo.verao.janelas }, agora, true)
		: [];
	if (letivo.origemFase === 'verao') return doVerao.slice(0, MAX_LINHAS);
	if (doVerao.length > 0 && letivo.fase === 'ferias') {
		return [...doVerao, ...resumoJanelasRegular(letivo, agora)].slice(0, MAX_LINHAS);
	}
	return resumoJanelasRegular(letivo, agora);
}

function resumoJanelasRegular(
	letivo: Pick<PeriodoLetivo, 'janelas'> &
		Partial<Pick<PeriodoLetivo, 'proximo' | 'janelasProximo' | 'origemFase' | 'fase'>>,
	agora: Date
): string[] {
	if (letivo.origemFase === 'proximo') {
		return linhasProximo(letivo as Pick<PeriodoLetivo, 'proximo' | 'janelasProximo'>, agora, false);
	}
	if (letivo.fase === 'em_aulas') {
		return linhasProximo(letivo as Pick<PeriodoLetivo, 'proximo' | 'janelasProximo'>, agora, true);
	}
	const j = letivo.janelas;
	return [
		linhaJanela('Matrícula', j.matricula, agora),
		linhaJanela('Rematrícula', j.rematricula, agora),
		linhaJanela('Matrícula extraordinária', j.matriculaExtraordinaria, agora)
	];
}

/** Aviso padrão (PT-BR) quando a oferta exibida é estimada; `null` quando não se aplica. */
export function avisoOfertaEstimada(
	letivo: Pick<PeriodoLetivo, 'periodo' | 'periodoOferta' | 'ofertaEstimada'> | null | undefined
): string | null {
	if (!letivo?.ofertaEstimada) return null;
	return `Oferta de ${letivo.periodoOferta} (estimativa) — as turmas de ${letivo.periodo} ainda não foram publicadas`;
}

/**
 * Período em que uma assinatura de vaga da matéria inteira deve ser gravada. O
 * trigger de vaga (backend/docs/database_triggers.sql) só avisa assinaturas do MESMO
 * `ano_periodo` da turma que mudou: com a oferta estimada (semestre encerrado), a
 * assinatura precisa mirar `periodo` — o que vai começar — para disparar quando o
 * SIGAA publicar as turmas dele. Fora disso, o período da oferta exibida.
 */
export function periodoAssinaturaMateria(
	letivo: Pick<PeriodoLetivo, 'periodo' | 'periodoOferta' | 'ofertaEstimada'>
): string {
	return letivo.ofertaEstimada ? letivo.periodo : letivo.periodoOferta;
}

/**
 * Período letivo regular seguinte: AAAA.1 → AAAA.2 → (AAAA+1).1. Função pura para
 * uso offline (ex.: encadear semestres de um plano); para "o próximo do período
 * vigente" use o `proximo` que vem do serviço.
 */
export function proximoPeriodo(periodo: string): string {
	const [ano, sem] = periodo.split('.');
	return sem === '1' ? `${ano}.2` : `${Number(ano) + 1}.1`;
}

/**
 * Período letivo regular anterior: AAAA.2 → AAAA.1 → (AAAA-1).2; verão (.3/.4) → AAAA.2.
 * Mesma regra de `periodoAnterior` do backend (periodo_letivo.service.ts). Em férias,
 * `periodoAnterior(periodo)` é o semestre que acabou de terminar.
 */
export function periodoAnterior(periodo: string): string {
	const [ano, sem] = periodo.split('.');
	if (sem === '1') return `${Number(ano) - 1}.2`;
	if (sem === '2') return `${ano}.1`;
	return `${ano}.2`;
}
