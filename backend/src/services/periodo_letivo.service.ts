/**
 * Período letivo de referência — fonte única do backend.
 *
 * Lê `public.calendario_academico` (periodo 'AAAA.N', data_inicio, data_fim)
 * e decide qual período o plano de formatura, o montador de grade e as tools de
 * oferta devem considerar "o atual":
 *
 * - só períodos REGULARES (.1/.2) contam para `periodo`; o verão (.3/.4) é lido à
 *   parte por `obterVeraoDoCalendario` e entra no resumo como `verao` e, enquanto
 *   está aberto (da 1ª janela de matrícula até o fim das aulas), como `periodoVigente`;
 * - hoje (data de Brasília) dentro de [data_inicio, data_fim] → esse período, em aulas;
 * - hoje entre dois períodos (férias) → o PRÓXIMO (menor data_inicio > hoje), fora de
 *   aulas. Ex.: 20/12/2026, com 2026.2 encerrado em dezembro e 2027.1 começando em
 *   março, a referência é 2027.1;
 * - hoje depois do último período cadastrado → max(sucessor do último, fórmula por
 *   mês) (fonte `fallback-sucessor`, ou `fallback-mes` quando a fórmula vence porque
 *   o calendário está velho);
 * - buraco no calendário (o próximo cadastrado não é o sucessor do último encerrado,
 *   ex.: falta 2026.2) → max(sucessor do encerrado, fórmula por mês), `fallback-sucessor`;
 * - linha regular com data_fim nula: o fim vira a véspera do início do período
 *   seguinte cadastrado, limitado a 125 dias contando o de início — com console.warn, nunca some;
 * - tabela vazia ou erro → fórmula por mês (jan–jun = .1, jul–dez = .2), fonte
 *   `fallback-mes`, com console.warn.
 *
 * Trava de sanidade: o resultado fica sempre em [periodoPorMes(hoje),
 * proximoPeriodo(periodoPorMes(hoje))]. Exceção deliberada: um período que o
 * calendário diz estar EM AULAS pode ser o anterior à fórmula (2026.1 vai até
 * 18/07, mas julho pela fórmula já é .2; greve/atraso empurra o fim do semestre).
 *
 * Limitação conhecida (`emAulas` nos fallbacks): sem as datas do período, `emAulas`
 * é um palpite e pode errar quando o calendário está atrasado (scraper parado):
 * - `fallback-mes` sempre diz `emAulas=true` — inclusive em férias (dez/jan, jul),
 *   o que faz `resolverPeriodoDeOferta` não marcar a oferta como estimada;
 * - `fallback-sucessor` diz `emAulas=false` (exceto buraco no meio do semestre que
 *   bate com a fórmula) — inclusive com aulas rolando, o que só custa uma consulta a
 *   `turmas` e pode marcar a oferta como estimada se o SIGAA ainda não a publicou.
 * Não há dado melhor sem o calendário; a correção é manter `calendario_academico`
 * em dia (workflow scrape_calendario.yml). Os console.warn sinalizam o fallback.
 *
 * Nunca lança. O resultado é memorizado por 10 min (por dia de referência); o
 * fallback-mes por 1 min (um só console.warn por janela). `limparCachePeriodoLetivo`
 * zera os memos (testes).
 *
 * `resolverPeriodoDeOferta` decide de qual período vem a OFERTA (turmas): o de
 * referência se o SIGAA já publicou turmas dele; em férias sem turma publicada, o
 * anterior, marcado como estimativa. Memorizado por 2 min.
 *
 * `obterJanelasMatricula` lê `public.calendario_academico_eventos` (migration
 * 20261220130000) do período de referência e do próximo e devolve as janelas de
 * matrícula, rematrícula e matrícula extraordinária do ESTUDANTE; `derivarFaseComOrigem`
 * (pura) cruza o instante atual com elas (primeiro as do período, depois as do próximo)
 * e com `emAulas`. Nunca lança: tabela inexistente/erro →
 * janelas null e a fase sai só de `emAulas`. Memorizado por 2 min (erro: 1 min).
 */

export type FontePeriodoLetivo = "calendario" | "fallback-sucessor" | "fallback-mes";

export interface PeriodoLetivo {
    /** Período de referência 'AAAA.1' | 'AAAA.2'. */
    periodo: string;
    /** Período regular seguinte ao de referência. */
    proximo: string;
    /** true quando hoje está dentro das datas do período (aulas rolando). */
    emAulas: boolean;
    /** 'AAAA-MM-DD' do calendário; null nos fallbacks. */
    dataInicio: string | null;
    dataFim: string | null;
    fonte: FontePeriodoLetivo;
}

/** De qual período vem a oferta (tabela `turmas`). */
export interface OfertaDoPeriodo {
    /** Período cujas turmas valem como oferta. */
    periodoOferta: string;
    /** true quando é o período ANTERIOR servindo de estimativa (férias, SIGAA sem turma do próximo). */
    ofertaEstimada: boolean;
}

/** Fase do calendário acadêmico no instante da consulta (ver `derivarFase`). */
export type FasePeriodoLetivo = "em_aulas" | "ferias" | "matricula" | "rematricula" | "matricula_extraordinaria";

/**
 * Janela de um evento do calendário, em ISO-8601 com offset -03:00 (Brasília, sem
 * horário de verão desde 2019). Limite nulo = aberto daquele lado.
 */
export interface JanelaCalendario {
    inicio: string | null;
    fim: string | null;
}

/** Janelas do ESTUDANTE no período de referência; null = sem evento cadastrado. */
export interface JanelasMatricula {
    matricula: JanelaCalendario | null;
    rematricula: JanelaCalendario | null;
    matriculaExtraordinaria: JanelaCalendario | null;
}

export const JANELAS_VAZIAS: Readonly<JanelasMatricula> = Object.freeze({
    matricula: null,
    rematricula: null,
    matriculaExtraordinaria: null,
});

/** Janelas do período de referência e do próximo (a matrícula de P+1 abre durante as aulas de P). */
export interface JanelasDoCalendario {
    janelas: JanelasMatricula;
    janelasProximo: JanelasMatricula;
}

/**
 * De qual período é a janela que definiu a `fase`: 'periodo' (o de referência),
 * 'proximo' (o seguinte) ou null quando a fase é em_aulas/ferias (nenhuma janela aberta).
 */
export type OrigemFase = "periodo" | "proximo" | "verao" | null;

/**
 * Verão do calendário (linha .3/.4 de `calendario_academico` e seus eventos em
 * `calendario_academico_eventos`), cadastrado pelo scraper ou pelo admin.
 */
export interface VeraoDoCalendario {
    /** 'AAAA.4' (ou .3). */
    periodo: string;
    /** Aulas do verão, 'AAAA-MM-DD'; null se ausente. */
    dataInicio: string | null;
    dataFim: string | null;
    /** Janelas de matrícula do estudante no verão. */
    janelas: JanelasMatricula;
}

/** Verão no resumo: o do calendário e se ele é o período vigente agora. */
export type VeraoResumo = VeraoDoCalendario & {
    /** true da abertura (1ª janela de matrícula, ou início das aulas) até o fim das aulas do verão. */
    vigente: boolean;
};

/** Contrato de GET /planejamento/periodo-letivo e de `periodoLetivo` em gerar-plano. */
export type PeriodoLetivoResumo = Pick<PeriodoLetivo, "periodo" | "proximo" | "emAulas" | "fonte" | "dataInicio" | "dataFim"> &
    OfertaDoPeriodo &
    JanelasDoCalendario & {
        fase: FasePeriodoLetivo;
        origemFase: OrigemFase;
        /**
         * Período vigente agora: o verão enquanto ele está aberto e não há aulas do
         * regular; senão o `periodo` regular. É o que telas e admin devem mostrar
         * como "período atual"; `periodo` continua sendo a base do plano e da oferta.
         */
        periodoVigente: string;
        /** Verão do calendário ainda não encerrado; null se não cadastrado. */
        verao: VeraoResumo | null;
    };

/** Instante (ms) de um limite ISO; null se ausente ou inválido. */
function instante(iso: string | null | undefined): number | null {
    if (iso == null || iso === "") return null;
    const t = Date.parse(iso);
    return Number.isFinite(t) ? t : null;
}

/** `agora` dentro da janela (limites inclusivos; só vale o limite que existir; sem nenhum → fora). */
function dentro(agora: number, janela: JanelaCalendario | null): boolean {
    if (!janela) return false;
    const ini = instante(janela.inicio);
    const fim = instante(janela.fim);
    if (ini == null && fim == null) return false;
    return (ini == null || agora >= ini) && (fim == null || agora <= fim);
}

/** Primeira janela aberta em `agora`, na precedência matrícula → rematrícula → extraordinária. */
function faseDaJanela(t: number, janelas: JanelasMatricula): FasePeriodoLetivo | null {
    if (dentro(t, janelas.matricula)) return "matricula";
    if (dentro(t, janelas.rematricula)) return "rematricula";
    if (dentro(t, janelas.matriculaExtraordinaria)) return "matricula_extraordinaria";
    return null;
}

/**
 * Fase no instante `agora` e de qual período veio a janela. Precedência: matrícula →
 * rematrícula → extraordinária do período de referência; depois as mesmas do PRÓXIMO
 * período (a matrícula de P+1 abre durante as aulas de P); por fim
 * `emAulas ? 'em_aulas' : 'ferias'` (origem null). Toda janela aberta vence em_aulas —
 * a extraordinária pode sobrepor o início das aulas.
 */
export function derivarFaseComOrigem(
    agora: Date,
    emAulas: boolean,
    janelas: JanelasMatricula,
    janelasProximo: JanelasMatricula = JANELAS_VAZIAS
): { fase: FasePeriodoLetivo; origemFase: OrigemFase } {
    const t = agora.getTime();
    const doPeriodo = faseDaJanela(t, janelas);
    if (doPeriodo) return { fase: doPeriodo, origemFase: "periodo" };
    const doProximo = faseDaJanela(t, janelasProximo);
    if (doProximo) return { fase: doProximo, origemFase: "proximo" };
    return { fase: emAulas ? "em_aulas" : "ferias", origemFase: null };
}

/** Só a fase de `derivarFaseComOrigem`. */
export function derivarFase(
    agora: Date,
    emAulas: boolean,
    janelas: JanelasMatricula,
    janelasProximo: JanelasMatricula = JANELAS_VAZIAS
): FasePeriodoLetivo {
    return derivarFaseComOrigem(agora, emAulas, janelas, janelasProximo).fase;
}

const copiarJanelas = (j: JanelasMatricula): JanelasMatricula => ({
    matricula: j.matricula,
    rematricula: j.rematricula,
    matriculaExtraordinaria: j.matriculaExtraordinaria,
});

/** Primeiro instante (ms) em que o verão "abre": a janela de matrícula mais cedo, ou o início das aulas. */
function aberturaDoVerao(v: VeraoDoCalendario): number | null {
    const inicios = [v.janelas.matricula, v.janelas.rematricula, v.janelas.matriculaExtraordinaria]
        .map((j) => instante(j?.inicio))
        .filter((t): t is number => t != null);
    const aulas = instante(v.dataInicio ? `${v.dataInicio}T00:00:00-03:00` : null);
    if (aulas != null) inicios.push(aulas);
    return inicios.length > 0 ? Math.min(...inicios) : null;
}

/** Fim (ms) das aulas do verão: 23:59:59 do último dia em Brasília. */
function fimDoVerao(v: VeraoDoCalendario): number | null {
    return instante(v.dataFim ? `${v.dataFim}T23:59:59-03:00` : null);
}

/**
 * O verão é vigente em `agora` quando já abriu (1ª janela de matrícula ou início
 * das aulas) e as aulas dele ainda não acabaram — e o regular não está em aulas.
 * Sem nenhuma data de abertura, não é vigente.
 */
export function veraoVigente(v: VeraoDoCalendario | null, agora: Date, regularEmAulas: boolean): boolean {
    if (!v || regularEmAulas) return false;
    const t = agora.getTime();
    const abre = aberturaDoVerao(v);
    const fim = fimDoVerao(v);
    return abre != null && t >= abre && (fim == null || t <= fim);
}

export function resumirPeriodoLetivo(
    p: PeriodoLetivo,
    oferta: OfertaDoPeriodo,
    calendario: JanelasDoCalendario = { janelas: JANELAS_VAZIAS, janelasProximo: JANELAS_VAZIAS },
    agora: Date = new Date(),
    verao: VeraoDoCalendario | null = null
): PeriodoLetivoResumo {
    let { fase, origemFase } = derivarFaseComOrigem(agora, p.emAulas, calendario.janelas, calendario.janelasProximo);
    const vigente = veraoVigente(verao, agora, p.emAulas);
    if (verao && origemFase == null) {
        // Nenhuma janela do regular aberta: vale a do verão (ou as aulas dele).
        const doVerao = faseDaJanela(agora.getTime(), verao.janelas);
        if (doVerao) {
            fase = doVerao;
            origemFase = "verao";
        } else if (vigente) {
            const ini = instante(verao.dataInicio ? `${verao.dataInicio}T00:00:00-03:00` : null);
            fase = ini != null && agora.getTime() >= ini ? "em_aulas" : "ferias";
            origemFase = "verao";
        }
    }
    return {
        periodo: p.periodo,
        proximo: p.proximo,
        emAulas: p.emAulas,
        fonte: p.fonte,
        dataInicio: p.dataInicio,
        dataFim: p.dataFim,
        periodoOferta: oferta.periodoOferta,
        ofertaEstimada: oferta.ofertaEstimada,
        fase,
        origemFase,
        janelas: copiarJanelas(calendario.janelas),
        janelasProximo: copiarJanelas(calendario.janelasProximo),
        periodoVigente: vigente && verao ? verao.periodo : p.periodo,
        verao: verao ? { ...verao, janelas: copiarJanelas(verao.janelas), vigente } : null,
    };
}

const RE_PERIODO = /^(\d{4})\.([1-4])$/;
const RE_REGULAR = /^(\d{4})\.([12])$/;
const RE_VERAO = /^(\d{4})\.([34])$/;
const RE_DATA = /^\d{4}-\d{2}-\d{2}$/;

function partes(periodo: string): [number, number] {
    const m = RE_PERIODO.exec(String(periodo ?? "").trim());
    return m ? [Number(m[1]), Number(m[2])] : [NaN, NaN];
}

/**
 * Período regular seguinte: AAAA.1 → AAAA.2 → (AAAA+1).1. Verão (.3/.4) é seguido
 * pelo (AAAA+1).1, como o .2.
 */
export function proximoPeriodo(periodo: string): string {
    const [ano, sem] = partes(periodo);
    return sem === 1 ? `${ano}.2` : `${ano + 1}.1`;
}

/** Período regular anterior: AAAA.2 → AAAA.1 → (AAAA-1).2. Verão (.3/.4) → AAAA.2. */
export function periodoAnterior(periodo: string): string {
    const [ano, sem] = partes(periodo);
    if (sem === 1) return `${ano - 1}.2`;
    if (sem === 2) return `${ano}.1`;
    return `${ano}.2`;
}

/**
 * Índice linear de um período REGULAR: semestres consecutivos diferem em 1
 * (ordem('2027.1') − ordem('2026.2') = 1). null para verão ou formato inválido.
 */
export function ordemPeriodo(periodo: unknown): number | null {
    const m = RE_REGULAR.exec(String(periodo ?? "").trim());
    return m ? Number(m[1]) * 2 + (Number(m[2]) - 1) : null;
}

/** 'AAAA-MM-DD' da data no fuso de Brasília. */
function dataBrasilia(d: Date): string {
    return d.toLocaleDateString("en-CA", { timeZone: "America/Sao_Paulo" });
}

/** Fórmula por mês (jan–jun = .1, jul–dez = .2), na data de Brasília. */
export function periodoPorMes(hoje: Date = new Date()): string {
    const [ano, mes] = dataBrasilia(hoje).split("-").map(Number);
    return `${ano}.${mes <= 6 ? 1 : 2}`;
}

const MEMO_TTL_MS = 10 * 60 * 1000;
const MEMO_FALLBACK_TTL_MS = 60 * 1000;
const MEMO_OFERTA_TTL_MS = 2 * 60 * 1000;
let memo: { dia: string; expira: number; valor: PeriodoLetivo } | null = null;
let memoOferta: { chave: string; expira: number; valor: OfertaDoPeriodo } | null = null;
const MEMO_EVENTOS_TTL_MS = 2 * 60 * 1000;
let memoEventos: { chave: string; expira: number; valor: JanelasDoCalendario } | null = null;
let memoVerao: { dia: string; expira: number; valor: VeraoDoCalendario | null } | null = null;

export function limparCachePeriodoLetivo(): void {
    memo = null;
    memoOferta = null;
    memoEventos = null;
    memoVerao = null;
}

interface LinhaCalendario {
    periodo: string;
    inicio: string;
    /** null = data_fim ausente na tabela (resolvido depois do sort). */
    fim: string | null;
}

/** Período com maior ordem (regular). */
function maiorPeriodo(a: string, b: string): string {
    return (ordemPeriodo(a) ?? -Infinity) >= (ordemPeriodo(b) ?? -Infinity) ? a : b;
}

/** 'AAAA-MM-DD' deslocado em `n` dias. */
function somarDias(iso: string, n: number): string {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

/**
 * Duração máxima presumida (em dias, contando o de início) de um semestre sem
 * data_fim. Semestres da UnB têm ~118 dias (2026.2: 17/08 → 12/12); 125 dá folga
 * sem invadir as férias — com 150, 2026.2 sem data_fim ainda estaria "em aulas"
 * em 20/12 e o sistema não miraria 2027.1.
 */
const DIAS_SEMESTRE_SEM_FIM = 125;

function valorPorMes(periodo: string): PeriodoLetivo {
    return { periodo, proximo: proximoPeriodo(periodo), emAulas: true, dataInicio: null, dataFim: null, fonte: "fallback-mes" };
}

function fallbackMes(hoje: Date, dia: string, motivo: string): PeriodoLetivo {
    const valor = valorPorMes(periodoPorMes(hoje));
    console.warn(`[periodo_letivo] ${motivo}; usando fórmula por mês (${valor.periodo}).`);
    memo = { dia, expira: Date.now() + MEMO_FALLBACK_TTL_MS, valor };
    return valor;
}

/** Decide o período a partir das linhas válidas (já ordenadas por início). */
function decidir(linhas: Array<{ periodo: string; inicio: string; fim: string }>, dia: string, porMes: string): PeriodoLetivo {
    const vigente = linhas.find((l) => l.inicio <= dia && dia <= l.fim);
    if (vigente) {
        return { periodo: vigente.periodo, proximo: proximoPeriodo(vigente.periodo), emAulas: true, dataInicio: vigente.inicio, dataFim: vigente.fim, fonte: "calendario" };
    }
    const encerrados = linhas.filter((l) => l.fim < dia);
    const anterior = encerrados.length > 0 ? encerrados.reduce((a, b) => (a.fim >= b.fim ? a : b)) : null;
    const seguinte = linhas.find((l) => l.inicio > dia);
    const buraco =
        anterior != null &&
        seguinte != null &&
        (ordemPeriodo(seguinte.periodo) ?? 0) - (ordemPeriodo(anterior.periodo) ?? 0) > 1;

    if (seguinte && !buraco) {
        return { periodo: seguinte.periodo, proximo: proximoPeriodo(seguinte.periodo), emAulas: false, dataInicio: seguinte.inicio, dataFim: seguinte.fim, fonte: "calendario" };
    }
    // Depois do último cadastrado, ou buraco entre o encerrado e o próximo: sucessor
    // do encerrado — mas nunca atrás da fórmula por mês (calendário velho).
    const sucessor = proximoPeriodo((anterior ?? linhas[linhas.length - 1]).periodo);
    if (buraco) {
        console.warn(`[periodo_letivo] calendario_academico sem o período entre ${anterior!.periodo} e ${seguinte!.periodo}.`);
    }
    const periodo = maiorPeriodo(sucessor, porMes);
    if (periodo !== sucessor) {
        console.warn(`[periodo_letivo] calendario_academico desatualizado (último encerrado ${anterior?.periodo}); usando fórmula por mês (${porMes}).`);
        return valorPorMes(periodo);
    }
    // Sem datas do período: em aulas só se a fórmula por mês concorda (buraco no meio do semestre).
    return { periodo, proximo: proximoPeriodo(periodo), emAulas: buraco && periodo === porMes, dataInicio: null, dataFim: null, fonte: "fallback-sucessor" };
}

/** Trava o resultado em [porMes (ou o anterior, se em aulas pelo calendário), proximo(porMes)]. */
function travar(valor: PeriodoLetivo, porMes: string): PeriodoLetivo {
    const ordem = ordemPeriodo(valor.periodo)!;
    const teto = proximoPeriodo(porMes);
    const piso = valor.fonte === "calendario" && valor.emAulas ? periodoAnterior(porMes) : porMes;
    if (ordem < ordemPeriodo(piso)!) {
        console.warn(`[periodo_letivo] período ${valor.periodo} anterior à fórmula por mês; usando ${porMes}.`);
        return valorPorMes(porMes);
    }
    if (ordem > ordemPeriodo(teto)!) {
        console.warn(`[periodo_letivo] período ${valor.periodo} além do próximo pela fórmula; usando ${teto}.`);
        return { periodo: teto, proximo: proximoPeriodo(teto), emAulas: false, dataInicio: null, dataFim: null, fonte: "fallback-sucessor" };
    }
    return valor;
}

export async function obterPeriodoLetivo(supabase: any, hoje: Date = new Date()): Promise<PeriodoLetivo> {
    const dia = dataBrasilia(hoje);
    if (memo && memo.dia === dia && memo.expira > Date.now()) return memo.valor;

    let brutas: LinhaCalendario[];
    try {
        const { data, error } = await supabase.from("calendario_academico").select("periodo, data_inicio, data_fim");
        if (error) return fallbackMes(hoje, dia, `erro ao ler calendario_academico: ${error.message ?? error}`);
        brutas = ((data ?? []) as any[])
            .map((r) => {
                const fim = String(r?.data_fim ?? "").slice(0, 10);
                return {
                    periodo: String(r?.periodo ?? "").trim(),
                    inicio: String(r?.data_inicio ?? "").slice(0, 10),
                    fim: RE_DATA.test(fim) ? fim : null,
                };
            })
            .filter((r) => RE_REGULAR.test(r.periodo) && RE_DATA.test(r.inicio))
            .sort((a, b) => a.inicio.localeCompare(b.inicio));
    } catch (err: any) {
        return fallbackMes(hoje, dia, `falha ao ler calendario_academico: ${err?.message ?? err}`);
    }
    if (brutas.length === 0) return fallbackMes(hoje, dia, "calendario_academico sem períodos regulares");

    // data_fim nula: até a véspera do próximo período cadastrado, no máximo
    // DIAS_SEMESTRE_SEM_FIM dias contando o de início — a linha não some (o que
    // abriria um buraco silencioso).
    const semFim = brutas.filter((l) => l.fim == null).map((l) => l.periodo);
    if (semFim.length > 0) {
        console.warn(`[periodo_letivo] calendario_academico com data_fim nula em ${semFim.join(", ")}; fim estimado.`);
    }
    const linhas = brutas.map((l, i) => {
        if (l.fim != null) return { ...l, fim: l.fim };
        const teto = somarDias(l.inicio, DIAS_SEMESTRE_SEM_FIM - 1);
        const antesDoSeguinte = brutas[i + 1] ? somarDias(brutas[i + 1].inicio, -1) : teto;
        return { ...l, fim: antesDoSeguinte < teto ? antesDoSeguinte : teto };
    });

    const porMes = periodoPorMes(hoje);
    const valor = travar(decidir(linhas, dia, porMes), porMes);

    memo = { dia, expira: Date.now() + MEMO_TTL_MS, valor };
    return valor;
}

/**
 * Período de onde vem a oferta (turmas) para o período letivo `pl`:
 * - em aulas: o próprio `pl.periodo` (sem consulta);
 * - em férias: `pl.periodo` se `turmas.ano_periodo` já tem alguma turma dele; senão
 *   `periodoAnterior(pl.periodo)`, com `ofertaEstimada: true` (o SIGAA ainda não
 *   publicou a oferta do próximo; a do anterior é a melhor estimativa).
 * Erro na consulta → `pl.periodo` sem estimativa (não memoriza). Nunca lança.
 */
export async function resolverPeriodoDeOferta(supabase: any, pl: PeriodoLetivo, hoje: Date = new Date()): Promise<OfertaDoPeriodo> {
    if (pl.emAulas) return { periodoOferta: pl.periodo, ofertaEstimada: false };

    const chave = `${dataBrasilia(hoje)}|${pl.periodo}`;
    if (memoOferta && memoOferta.chave === chave && memoOferta.expira > Date.now()) return memoOferta.valor;

    try {
        const { data, error } = await supabase.from("turmas").select("id_materia").eq("ano_periodo", pl.periodo).limit(1);
        if (error) return { periodoOferta: pl.periodo, ofertaEstimada: false };
        const publicada = Array.isArray(data) && data.length > 0;
        const valor: OfertaDoPeriodo = publicada
            ? { periodoOferta: pl.periodo, ofertaEstimada: false }
            : { periodoOferta: periodoAnterior(pl.periodo), ofertaEstimada: true };
        memoOferta = { chave, expira: Date.now() + MEMO_OFERTA_TTL_MS, valor };
        return valor;
    } catch {
        return { periodoOferta: pl.periodo, ofertaEstimada: false };
    }
}

/** timestamptz → 'AAAA-MM-DDTHH:MM:SS-03:00' (Brasília é UTC-3 fixo desde 2019); null se inválido. */
function isoBrasilia(valor: unknown): string | null {
    const t = instante(valor == null ? null : String(valor));
    if (t == null) return null;
    return `${new Date(t - 3 * 60 * 60 * 1000).toISOString().slice(0, 19)}-03:00`;
}

/** Executor normalizado: minúsculo, sem acento nem espaço ('Estudante/Coordenação' ou 'Estudante/ Coordenação' → 'estudante/coordenacao'). */
function normalizarExecutor(executor: unknown): string {
    return String(executor ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/\s+/g, "")
        .toLowerCase();
}

/** tipo do evento → chave da janela e executores aceitos (em ordem de preferência). */
const TIPOS_JANELA: Array<{ tipo: string; chave: keyof JanelasMatricula; executores: string[] }> = [
    { tipo: "matricula", chave: "matricula", executores: ["estudante"] },
    { tipo: "rematricula", chave: "rematricula", executores: ["estudante"] },
    { tipo: "matricula_extraordinaria", chave: "matriculaExtraordinaria", executores: ["estudante/coordenacao", "estudante"] },
];

/**
 * Janelas de matrícula do estudante no período `periodo` (`janelas`) e no `proximo`
 * (`janelasProximo`, default proximoPeriodo(periodo)), lidas numa só consulta
 * (`.in('periodo', [periodo, proximo])`) de `calendario_academico_eventos`
 * (periodo, tipo, executor, ordem, data_inicio, data_fim, fonte).
 * Por tipo: executor 'Estudante' (na extraordinária, 'Estudante/Coordenação', como o
 * scraper grava, ou 'Estudante' na falta dele; comparação sem caixa/acento/espaço) e,
 * havendo mais de um, o de menor `ordem`; empate restante (ex.: 'Estudante/Coordenação'
 * do scraper e 'Estudante/ Coordenação' digitado à mão, mesma ordem) → fonte 'manual'
 * antes de 'scraper'. Evento sem nenhuma data válida não vira janela.
 * Nunca lança: erro (ex.: tabela ainda não criada) → janelas null, com console.warn.
 */
export async function obterJanelasMatricula(
    supabase: any,
    periodo: string,
    proximo: string = proximoPeriodo(periodo)
): Promise<JanelasDoCalendario> {
    const chave = `${periodo}|${proximo}`;
    if (memoEventos && memoEventos.chave === chave && memoEventos.expira > Date.now()) return memoEventos.valor;

    const falhar = (motivo: string): JanelasDoCalendario => {
        console.warn(`[periodo_letivo] ${motivo}; fase derivada só de emAulas.`);
        const valor: JanelasDoCalendario = { janelas: { ...JANELAS_VAZIAS }, janelasProximo: { ...JANELAS_VAZIAS } };
        memoEventos = { chave, expira: Date.now() + MEMO_FALLBACK_TTL_MS, valor };
        return valor;
    };

    let eventos: any[];
    try {
        const { data, error } = await supabase
            .from("calendario_academico_eventos")
            .select("periodo, tipo, executor, ordem, data_inicio, data_fim, fonte")
            .in("periodo", [periodo, proximo]);
        if (error) return falhar(`erro ao ler calendario_academico_eventos: ${error.message ?? error}`);
        eventos = Array.isArray(data) ? data : [];
    } catch (err: any) {
        return falhar(`falha ao ler calendario_academico_eventos: ${err?.message ?? err}`);
    }

    const valor: JanelasDoCalendario = {
        janelas: janelasDoPeriodo(eventos, periodo),
        janelasProximo: janelasDoPeriodo(eventos, proximo),
    };
    memoEventos = { chave, expira: Date.now() + MEMO_EVENTOS_TTL_MS, valor };
    return valor;
}

/** Janelas do estudante de um período a partir das linhas de eventos. */
function janelasDoPeriodo(eventos: any[], periodo: string): JanelasMatricula {
    const valor: JanelasMatricula = { ...JANELAS_VAZIAS };
    for (const { tipo, chave, executores } of TIPOS_JANELA) {
        const candidatos = eventos
            .filter((e) => String(e?.periodo ?? "").trim() === periodo && String(e?.tipo ?? "").trim() === tipo)
            .map((e) => ({
                pref: executores.indexOf(normalizarExecutor(e?.executor)),
                ordem: Number.isFinite(Number(e?.ordem)) ? Number(e.ordem) : 0,
                // edição manual vence a do scraper no empate (0 = manual)
                fonte: String(e?.fonte ?? "").trim() === "manual" ? 0 : 1,
                janela: { inicio: isoBrasilia(e?.data_inicio), fim: isoBrasilia(e?.data_fim) },
            }))
            .filter((c) => c.pref >= 0 && (c.janela.inicio != null || c.janela.fim != null))
            .sort((a, b) => a.pref - b.pref || a.ordem - b.ordem || a.fonte - b.fonte);
        valor[chave] = candidatos[0]?.janela ?? null;
    }
    return valor;
}

/**
 * Verão do calendário que ainda não acabou em `hoje`: a linha .3/.4 de
 * `calendario_academico` com data_fim ≥ hoje (ou sem data_fim) e menor
 * data_inicio, com as janelas de matrícula dela (`calendario_academico_eventos`).
 * Sem linha no calendário, um verão que só tem eventos (matrícula cadastrada antes
 * das datas das aulas) também vale, se algum evento ainda não acabou.
 * null quando não há verão cadastrado ou em erro (com console.warn). Nunca lança.
 * Memorizado por 10 min por dia (erro: 1 min).
 */
export async function obterVeraoDoCalendario(supabase: any, hoje: Date = new Date()): Promise<VeraoDoCalendario | null> {
    const dia = dataBrasilia(hoje);
    if (memoVerao && memoVerao.dia === dia && memoVerao.expira > Date.now()) return memoVerao.valor;

    const falhar = (motivo: string): null => {
        console.warn(`[periodo_letivo] ${motivo}; sem verão do calendário.`);
        memoVerao = { dia, expira: Date.now() + MEMO_FALLBACK_TTL_MS, valor: null };
        return null;
    };

    let linhas: Array<{ periodo: string; inicio: string | null; fim: string | null }>;
    let eventos: any[];
    try {
        const [cal, ev] = await Promise.all([
            supabase.from("calendario_academico").select("periodo, data_inicio, data_fim"),
            supabase
                .from("calendario_academico_eventos")
                .select("periodo, tipo, executor, ordem, data_inicio, data_fim, fonte"),
        ]);
        if (cal?.error) return falhar(`erro ao ler calendario_academico: ${cal.error.message ?? cal.error}`);
        const data10 = (v: unknown) => {
            const d = String(v ?? "").slice(0, 10);
            return RE_DATA.test(d) ? d : null;
        };
        linhas = ((cal?.data ?? []) as any[])
            .map((r) => ({ periodo: String(r?.periodo ?? "").trim(), inicio: data10(r?.data_inicio), fim: data10(r?.data_fim) }))
            .filter((r) => RE_VERAO.test(r.periodo));
        // Eventos são opcionais: tabela ausente/erro → verão só com as datas das aulas.
        eventos = !ev?.error && Array.isArray(ev?.data)
            ? (ev.data as any[]).filter((e) => RE_VERAO.test(String(e?.periodo ?? "").trim()))
            : [];
    } catch (err: any) {
        return falhar(`falha ao ler o verão do calendário: ${err?.message ?? err}`);
    }

    const agora = hoje.getTime();
    const candidatos = new Map<string, VeraoDoCalendario>();
    for (const l of linhas) {
        candidatos.set(l.periodo, { periodo: l.periodo, dataInicio: l.inicio, dataFim: l.fim, janelas: { ...JANELAS_VAZIAS } });
    }
    for (const e of eventos) {
        const per = String(e?.periodo ?? "").trim();
        if (!candidatos.has(per)) {
            candidatos.set(per, { periodo: per, dataInicio: null, dataFim: null, janelas: { ...JANELAS_VAZIAS } });
        }
    }
    const naoAcabou = (v: VeraoDoCalendario): boolean => {
        if (v.dataFim) return v.dataFim >= dia;
        // Sem data das aulas: algum evento do verão ainda não acabou.
        return eventos.some((e) => {
            if (String(e?.periodo ?? "").trim() !== v.periodo) return false;
            const fim = instante(isoBrasilia(e?.data_fim));
            const ini = instante(isoBrasilia(e?.data_inicio));
            return (fim ?? ini ?? -Infinity) >= agora;
        });
    };
    const ordem = (v: VeraoDoCalendario) => {
        const [ano, n] = partes(v.periodo);
        return ano * 10 + n;
    };
    const escolhido =
        [...candidatos.values()]
            .map((v) => ({ ...v, janelas: janelasDoPeriodo(eventos, v.periodo) }))
            .filter(naoAcabou)
            .sort((a, b) => (a.dataInicio ?? "9999").localeCompare(b.dataInicio ?? "9999") || ordem(a) - ordem(b))[0] ?? null;

    memoVerao = { dia, expira: Date.now() + MEMO_TTL_MS, valor: escolhido };
    return escolhido;
}
