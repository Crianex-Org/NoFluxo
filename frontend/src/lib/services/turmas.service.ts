/**
 * Acesso às ofertas de turmas (tabela `turmas`) para o Montador de Grade.
 * Extrai o padrão de consulta já usado em `TurmasVagasPanel.svelte` para um
 * serviço reusável, sempre filtrando pelo período letivo ativo, decidido pelo
 * backend (`GET /planejamento/periodo-letivo`, que lê o calendário acadêmico).
 */
import { createSupabaseBrowserClient } from '$lib/supabase/client';
import { universidadeDoCatalogo } from '$lib/services/universidade-atual';
import { searchMaterias } from './materias.service';
import { apiRequest } from '$lib/utils/api';
import {
	proximoPeriodo,
	normalizarFase,
	normalizarJanelas,
	normalizarDataPura,
	normalizarOrigemFase,
	normalizarVerao,
	type PeriodoLetivo
} from '$lib/utils/periodo-letivo';

export { proximoPeriodo };
export type { PeriodoLetivo };

export interface TurmaOferta {
	id_turmas: number;
	id_materia: number;
	turma: string;
	docente: string | null;
	horario: string | null;
	local: string | null;
	ano_periodo: string;
	vagas_ofertadas: number | null;
	vagas_ocupadas: number | null;
	vagas_sobrando: number | null;
}

const supabase = createSupabaseBrowserClient();

const TURMA_COLUNAS =
	'id_turmas, id_materia, turma, docente, horario, local, ano_periodo, vagas_ofertadas, vagas_ocupadas, vagas_sobrando';

const RE_PERIODO = /^\d{4}\.\d$/;

/**
 * Período letivo único vindo do backend: vigente (`periodo`), seguinte (`proximo`) e
 * se há aulas (`emAulas`). Em férias o vigente já é o próximo a começar.
 *
 * Falha de forma explícita (lança): sem o backend não há período confiável e as
 * telas mostram o erro — não existe chute por mês do ano.
 */
const PERIODO_TTL_MS = 2 * 60 * 1000;
let periodoMemo: { promessa: Promise<PeriodoLetivo>; expira: number } | null = null;

/** Descarta o período memoizado (testes; ou para forçar nova leitura). */
export function resetPeriodoLetivoCache(): void {
	periodoMemo = null;
}

async function buscarPeriodoLetivo(): Promise<PeriodoLetivo> {
	const { data, error, status } = await apiRequest<Partial<PeriodoLetivo>>(
		'/planejamento/periodo-letivo',
		{ requireAuth: false }
	);
	if (error || !data || !RE_PERIODO.test(String(data.periodo ?? ''))) {
		throw new Error(
			`Não foi possível obter o período letivo (${status || 'sem conexão'}): ${error ?? 'resposta inválida'}`
		);
	}
	const periodo = data.periodo as string;
	// Resposta antiga (sem os campos novos) ou inválida: a oferta é a do próprio período.
	const ofertaValida = RE_PERIODO.test(String(data.periodoOferta ?? ''));
	const periodoOferta = ofertaValida ? (data.periodoOferta as string) : periodo;
	const emAulas = data.emAulas === true;
	return {
		periodo,
		proximo: RE_PERIODO.test(String(data.proximo ?? '')) ? (data.proximo as string) : proximoPeriodo(periodo),
		emAulas,
		fonte: data.fonte,
		periodoOferta,
		ofertaEstimada: ofertaValida && data.ofertaEstimada === true && periodoOferta !== periodo,
		// Campos novos: resposta antiga → fase derivada de emAulas e janelas todas null.
		fase: normalizarFase(data.fase, emAulas),
		janelas: normalizarJanelas(data.janelas),
		dataInicio: normalizarDataPura(data.dataInicio),
		dataFim: normalizarDataPura(data.dataFim),
		janelasProximo: normalizarJanelas(data.janelasProximo),
		origemFase: normalizarOrigemFase(data.origemFase),
		// Resposta antiga (sem verão): o vigente é o próprio período.
		periodoVigente: /^\d{4}\.[1-4]$/.test(String(data.periodoVigente ?? ''))
			? (data.periodoVigente as string)
			: periodo,
		verao: normalizarVerao(data.verao)
	};
}

/**
 * Período letivo único vindo do backend: vigente (`periodo`), seguinte (`proximo`),
 * se há aulas (`emAulas`) e qual período CONSULTAR na oferta (`periodoOferta`).
 * Em férias o vigente já é o próximo a começar. A promessa é memoizada por sessão
 * (TTL 2 min) — falhas não ficam em cache.
 *
 * Falha de forma explícita (lança): sem o backend não há período confiável e as
 * telas mostram o erro — não existe chute por mês do ano.
 */
export function getPeriodoLetivo(): Promise<PeriodoLetivo> {
	const agora = Date.now();
	if (periodoMemo && periodoMemo.expira > agora) return periodoMemo.promessa;
	const promessa = buscarPeriodoLetivo();
	const entrada = { promessa, expira: agora + PERIODO_TTL_MS };
	periodoMemo = entrada;
	promessa.catch(() => {
		if (periodoMemo === entrada) periodoMemo = null;
	});
	return promessa;
}

/** Período letivo ativo (ex.: "2026.1"); em férias, o próximo a começar. Chave de estado salvo. */
export async function getPeriodoAtivo(): Promise<string> {
	return (await getPeriodoLetivo()).periodo;
}

/** Período a consultar na tabela `turmas` (difere de `getPeriodoAtivo` em férias sem oferta publicada). */
export async function getPeriodoOferta(): Promise<string> {
	return (await getPeriodoLetivo()).periodoOferta;
}

/**
 * Período efetivo da consulta de turmas: o vigente (`periodo`) mapeia para
 * `periodoOferta`; qualquer outro (ex.: o semestre seguinte) é consultado como está.
 * Se o backend não responder, usa o período informado.
 */
async function periodoParaConsulta(periodo?: string): Promise<string> {
	if (periodo === undefined) return getPeriodoOferta();
	try {
		const letivo = await getPeriodoLetivo();
		return periodo === letivo.periodo ? letivo.periodoOferta : periodo;
	} catch {
		return periodo;
	}
}

/**
 * Último dia para incluir disciplina no período (25% do semestre, Res. CEG
 * 0003/2021), ISO. `null` quando o calendário não cobre o período ou não pôde ser
 * lido — quem chama trata como "não sei" e não avisa nada.
 */
export async function getLimiteInclusao(periodo: string): Promise<string | null> {
	try {
		const { data, error } = await supabase
			.from('calendario_academico')
			.select('limite_matricula_25pct')
			.eq('periodo', periodo)
			.maybeSingle();
		if (error) return null;
		return (data as { limite_matricula_25pct: string | null } | null)?.limite_matricula_25pct ?? null;
	} catch {
		return null;
	}
}

/**
 * Busca as turmas ofertadas para um conjunto de matérias no período informado
 * (ou no período ativo, se omitido). Retorna lista achatada — o agrupamento por
 * matéria fica a cargo do chamador (via `id_materia`).
 */
export async function getTurmasPorMaterias(
	idMaterias: number[],
	periodo?: string
): Promise<TurmaOferta[]> {
	if (idMaterias.length === 0) return [];

	const periodoConsulta = await periodoParaConsulta(periodo);

	const { data, error } = await supabase
		.from('turmas')
		.select(TURMA_COLUNAS)
		.in('id_materia', idMaterias)
		.eq('ano_periodo', periodoConsulta)
		.order('turma');

	if (error) throw new Error(error.message);
	return (data as TurmaOferta[] | null) ?? [];
}

/**
 * Já existe alguma turma coletada para o período? A oferta do próximo semestre só
 * aparece quando o SIGAA a publica (e a coleta mensal a traz) — antes disso o
 * Montador planeja com a oferta do semestre atual, como estimativa.
 */
export async function temOfertaNoPeriodo(periodo: string): Promise<boolean> {
	const { count, error } = await supabase
		.from('turmas')
		.select('id_turmas', { count: 'exact', head: true })
		.eq('ano_periodo', periodo);
	if (error) throw new Error(error.message);
	return (count ?? 0) > 0;
}

/** Turma da busca global, já com a matéria a que pertence. */
export interface TurmaComMateria extends TurmaOferta {
	codigoMateria: string;
	nomeMateria: string;
}

/**
 * Busca na oferta inteira do período: casa o termo contra **docente, horário e sala**
 * da turma e também contra **código e nome da matéria**. Serve para perguntas que a
 * busca por matéria não responde — "que matérias o professor X dá?", "o que tem em
 * 2M34?".
 *
 * São duas consultas unidas em vez de um join: PostgREST não expressa "casa na turma
 * OU na matéria embutida" numa query só, e assim a busca não depende do nome da
 * relação FK entre `turmas` e `materias`.
 */
export async function searchTurmas(
	query: string,
	periodo?: string,
	limite = 80
): Promise<TurmaComMateria[]> {
	// Vírgula e parênteses delimitam filtros no PostgREST; % é curinga.
	const termo = query.replace(/[%,()]/g, ' ').trim();
	if (termo.length < 2) return [];

	const periodoAtivo = await periodoParaConsulta(periodo);
	const like = `%${termo}%`;

	const [porAtributo, materias] = await Promise.all([
		supabase
			.from('turmas')
			.select(TURMA_COLUNAS)
			.eq('ano_periodo', periodoAtivo)
			.or(`docente.ilike.${like},horario.ilike.${like},local.ilike.${like}`)
			.limit(limite),
		searchMaterias(termo)
	]);

	if (porAtributo.error) throw new Error(porAtributo.error.message);

	const encontradas = new Map<number, TurmaOferta>();
	for (const t of (porAtributo.data as TurmaOferta[] | null) ?? []) {
		encontradas.set(t.id_turmas, t);
	}

	if (materias.length > 0) {
		for (const t of await getTurmasPorMaterias(
			materias.map((m) => m.idMateria),
			periodoAtivo
		)) {
			encontradas.set(t.id_turmas, t);
		}
	}
	if (encontradas.size === 0) return [];

	// Nomes das matérias de tudo que sobrou — inclusive das turmas achadas por docente,
	// cuja matéria pode não ter casado com o termo. `turmas` não tem universidade: a busca
	// por docente, horário e sala acha turmas de qualquer uma, e só ficam as cuja matéria é
	// da universidade do aluno (as de `searchMaterias` já são).
	const idsSemNome = [...new Set([...encontradas.values()].map((t) => t.id_materia))];
	const nomePorId = new Map(materias.map((m) => [m.idMateria, m]));
	const faltantes = idsSemNome.filter((id) => !nomePorId.has(id));
	if (faltantes.length > 0) {
		const { data, error } = await supabase
			.from('materias')
			.select('id_materia, codigo_materia, nome_materia')
			.eq('universidade', await universidadeDoCatalogo())
			.in('id_materia', faltantes);
		if (error) throw new Error(error.message);
		for (const m of (data as Array<{
			id_materia: number | string;
			codigo_materia: string;
			nome_materia: string;
		}> | null) ?? []) {
			const id = Number(m.id_materia);
			nomePorId.set(id, {
				idMateria: id,
				codigo: String(m.codigo_materia),
				nome: String(m.nome_materia),
				creditos: 0
			});
		}
	}

	return [...encontradas.values()]
		.filter((t) => nomePorId.has(t.id_materia))
		.map((t) => ({
			...t,
			codigoMateria: nomePorId.get(t.id_materia)?.codigo ?? '—',
			nomeMateria: nomePorId.get(t.id_materia)?.nome ?? 'Matéria desconhecida'
		}))
		.sort(
			(a, b) =>
				a.codigoMateria.localeCompare(b.codigoMateria) || a.turma.localeCompare(b.turma)
		)
		.slice(0, limite);
}
