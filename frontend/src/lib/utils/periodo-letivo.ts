/**
 * Período letivo: tipo da resposta do backend (`GET /planejamento/periodo-letivo`)
 * e aritmética pura sobre "AAAA.P". A decisão de QUAL é o período vigente é do
 * backend (lê o calendário acadêmico); o frontend nunca deduz por mês.
 */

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
