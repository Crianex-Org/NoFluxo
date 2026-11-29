/**
 * Histórico do SIGAA da UFRN → o mesmo JSON que o parser de PDF entrega ao `casar_disciplinas`
 * (EPIC #394, F5; tabela "Conversão do histórico" do EPIC).
 *
 * A fonte é `/matricula/v1/matriculas-componentes`, lida com o token do próprio aluno (o token M2M
 * é recusado nessa rota). A matrícula traz `id-componente`, não o código: o código e o nome vêm do
 * catálogo da UFRN no banco (`materias.id_externo`, carregado por DBA/ufrn/importar_catalogo.py);
 * o que faltar no catálogo é buscado na API, componente a componente, até um limite.
 *
 * Nada aqui registra nota, matrícula ou nome em log; só contagens e ids de situação.
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export const URL_API_UFRN = "https://api.ufrn.br";
export const ID_INDICE_IRA = 2;
/** Componentes fora do catálogo buscados na API por importação. */
export const LIMITE_COMPONENTES_AVULSOS = 40;

/** `id-situacao-matricula` → status do histórico da UnB; null: a matrícula não entra (nunca valeu). */
export const SITUACOES_MATRICULA: Readonly<Record<number, string | null>> = {
    1: null, // EM ESPERA
    2: "MATR", // MATRICULADO
    3: "CANC", // CANCELADO
    4: "APR", // APROVADO
    5: "TRANC", // TRANCADO
    6: "REP", // REPROVADO
    7: "REPF", // REPROVADO POR FALTAS
    9: "REPMF", // REPROVADO POR MÉDIA E POR FALTAS
    10: null, // EXCLUIDA
    11: null, // INDEFERIDO
    12: "CANC", // DESISTENCIA
    16: null, // AGUARDANDO DEFERIMENTO
    21: "DISP", // DISPENSADO
    22: "CUMP", // CUMPRIU
    23: null, // TRANSFERIDO (de turma)
    24: "APR", // APROVADO POR NOTA
    25: "REP", // REPROVADO POR NOTA
    26: "REPMF", // REPROVADO POR NOTA E FALTA
    27: "REP", // REPROVADO EM TODO PERÍODO LETIVO
    28: "CUMP", // INCORPORADO (aproveitamento)
    30: "APR", // APROVADO POR CONSELHO
    31: "CUMP", // INCORPORADO TALENTO
};

export interface MatriculaUfrn {
    "id-componente": number;
    ano?: number | null;
    periodo?: number | null;
    "carga-horaria"?: number | null;
    "id-situacao-matricula": number;
    "id-tipo-integralizacao"?: string | null;
    "media-final"?: unknown;
}

export interface CargaHorariaUfrn {
    "ch-total-integralizada"?: number | null;
    "ch-optativa-integralizada"?: number | null;
    "ch-complementar-integralizada"?: number | null;
}

export interface ComponenteUfrn {
    codigo: string;
    nome: string;
    carga_horaria: number | null;
}

/** Chamadas com o token do aluno. */
export interface ApiHistoricoUfrn {
    matriculasComponentes(accessToken: string, idDiscente: string): Promise<MatriculaUfrn[]>;
    componente(accessToken: string, idComponente: number): Promise<ComponenteUfrn | null>;
    cargaHoraria(accessToken: string, idDiscente: string): Promise<CargaHorariaUfrn | null>;
    ira(accessToken: string, idDiscente: string): Promise<number | null>;
}

export interface MatrizCatalogo {
    id_curso: number;
    nome_curso: string;
    curriculo_completo: string;
}

export interface CatalogoUfrn {
    /** Matriz do NoFluxo para o currículo da UFRN (`id-curriculo` do discente). */
    matrizPorCurriculo(idCurriculo: string): Promise<MatrizCatalogo | null>;
    materiasPorComponente(ids: string[]): Promise<Map<string, ComponenteUfrn>>;
}

export interface DisciplinaHistorico {
    tipo_dado: string;
    nome: string;
    status: string;
    mencao: string;
    creditos: number;
    codigo: string;
    carga_horaria: number;
    ano_periodo: string;
    prefixo: string;
    professor: string;
    turma: string;
    frequencia: null;
    nota: null;
    IRA?: string;
    valor?: number;
    valor_texto?: string;
}

/** Formato de `ParsedPdfResult` no frontend, mais a matriz já resolvida para o `casar_disciplinas`. */
export interface HistoricoSigaa {
    message: string;
    filename: string;
    matricula: string;
    curso_extraido: string;
    matriz_curricular: string;
    id_curso_selecionado: number;
    matriz_selecionada: string;
    media_ponderada: null;
    frequencia_geral: null;
    full_text: string;
    extracted_data: DisciplinaHistorico[];
    equivalencias_pdf: [];
    semestre_atual: string | null;
    numero_semestre: number | null;
    suspensoes: string[];
    carga_horaria_integralizada: { obrigatoria: number; optativa: number; complementar: number; total: number } | null;
}

export type ResultadoMontagem =
    | { ok: true; historico: HistoricoSigaa; foraDoCatalogo: number }
    | { ok: false; situacoesDesconhecidas: number[] };

function numero(v: unknown): number | null {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v.replace(",", ".")))) {
        return Number(v.replace(",", "."));
    }
    if (v && typeof v === "object" && "valor" in v) return numero((v as { valor: unknown }).valor);
    return null;
}

/** "8,5" como no histórico; "-" sem nota. */
export function mencaoDaMedia(media: unknown): string {
    const n = numero(media);
    return n === null ? "-" : n.toFixed(1).replace(".", ",");
}

function anoPeriodo(m: MatriculaUfrn): string {
    return m.ano && m.periodo ? `${m.ano}.${m.periodo}` : "";
}

function compararPeriodo(a: string, b: string): number {
    return a.localeCompare(b, "en", { numeric: true });
}

export function montarHistorico(args: {
    matriculas: MatriculaUfrn[];
    componentes: Map<string, ComponenteUfrn>;
    matriz: MatrizCatalogo;
    matricula: string;
    cargaHoraria: CargaHorariaUfrn | null;
    ira: number | null;
}): ResultadoMontagem {
    const desconhecidas = new Set<number>();
    const disciplinas: DisciplinaHistorico[] = [];
    let foraDoCatalogo = 0;

    for (const m of args.matriculas) {
        const idSit = Number(m["id-situacao-matricula"]);
        if (!(idSit in SITUACOES_MATRICULA)) {
            desconhecidas.add(idSit);
            continue;
        }
        const status = SITUACOES_MATRICULA[idSit];
        if (status === null) continue;
        const comp = args.componentes.get(String(m["id-componente"]));
        if (!comp) {
            foraDoCatalogo++;
            continue;
        }
        const ch = numero(m["carga-horaria"]) ?? comp.carga_horaria ?? 0;
        disciplinas.push({
            tipo_dado: "Disciplina Regular",
            nome: comp.nome,
            status,
            mencao: mencaoDaMedia(m["media-final"]),
            creditos: Math.round(ch / 15),
            codigo: comp.codigo,
            carga_horaria: ch,
            ano_periodo: anoPeriodo(m),
            prefixo: "",
            professor: "",
            turma: "",
            frequencia: null,
            nota: null,
        });
    }
    if (desconhecidas.size > 0) return { ok: false, situacoesDesconhecidas: [...desconhecidas].sort((a, b) => a - b) };

    disciplinas.sort((a, b) => compararPeriodo(a.ano_periodo, b.ano_periodo) || a.codigo.localeCompare(b.codigo));
    const periodos = [...new Set(disciplinas.map((d) => d.ano_periodo).filter(Boolean))].sort(compararPeriodo);

    const extracted: DisciplinaHistorico[] = [...disciplinas];
    if (args.ira !== null) {
        extracted.push({
            tipo_dado: "IRA", nome: "", status: "", mencao: "", creditos: 0, codigo: "", carga_horaria: 0,
            ano_periodo: "", prefixo: "", professor: "", turma: "", frequencia: null, nota: null,
            IRA: "IRA", valor: args.ira, valor_texto: args.ira.toFixed(4).replace(".", ","),
        });
    }

    const ch = args.cargaHoraria;
    const total = numero(ch?.["ch-total-integralizada"]);
    const optativa = numero(ch?.["ch-optativa-integralizada"]) ?? 0;
    const complementar = numero(ch?.["ch-complementar-integralizada"]) ?? 0;

    return {
        ok: true,
        foraDoCatalogo,
        historico: {
            message: "Histórico importado do SIGAA",
            filename: "SIGAA UFRN",
            matricula: args.matricula,
            curso_extraido: args.matriz.nome_curso,
            matriz_curricular: args.matriz.curriculo_completo,
            id_curso_selecionado: args.matriz.id_curso,
            matriz_selecionada: args.matriz.curriculo_completo,
            media_ponderada: null,
            frequencia_geral: null,
            full_text: "",
            extracted_data: extracted,
            equivalencias_pdf: [],
            semestre_atual: periodos.at(-1) ?? null,
            numero_semestre: periodos.length || null,
            suspensoes: [],
            carga_horaria_integralizada:
                total === null
                    ? null
                    : { obrigatoria: Math.max(total - optativa - complementar, 0), optativa, complementar, total },
        },
    };
}

/** Busca na API o que falta no catálogo (até o limite) e junta ao mapa. */
export async function completarComponentes(
    api: ApiHistoricoUfrn,
    accessToken: string,
    matriculas: MatriculaUfrn[],
    doCatalogo: Map<string, ComponenteUfrn>,
    limite = LIMITE_COMPONENTES_AVULSOS,
): Promise<Map<string, ComponenteUfrn>> {
    const mapa = new Map(doCatalogo);
    const faltando = [...new Set(matriculas.map((m) => String(m["id-componente"])))].filter((id) => !mapa.has(id));
    for (const id of faltando.slice(0, limite)) {
        const comp = await api.componente(accessToken, Number(id)).catch(() => null);
        if (comp?.codigo) mapa.set(id, comp);
    }
    return mapa;
}

// --- API (fetch) ---------------------------------------------------------------

type Fetch = typeof fetch;

export function criarApiHistoricoUfrn(apiKey: string, fetchImpl: Fetch = fetch): ApiHistoricoUfrn {
    async function get(accessToken: string, caminho: string): Promise<unknown> {
        const r = await fetchImpl(URL_API_UFRN + caminho, {
            headers: { Authorization: `Bearer ${accessToken}`, "x-api-key": apiKey, Accept: "application/json" },
        });
        if (!r.ok) throw new Error(`UFRN ${caminho.split("?")[0]} → HTTP ${r.status}`);
        const texto = await r.text();
        return texto.trim() ? JSON.parse(texto) : null;
    }
    return {
        async matriculasComponentes(accessToken, idDiscente) {
            const todas: MatriculaUfrn[] = [];
            for (let offset = 0; ; offset += 100) {
                const pagina = ((await get(
                    accessToken,
                    `/matricula/v1/matriculas-componentes?id-discente=${encodeURIComponent(idDiscente)}&limit=100&offset=${offset}`,
                )) ?? []) as MatriculaUfrn[];
                todas.push(...pagina);
                if (pagina.length < 100 || offset >= 2000) return todas;
            }
        },
        async componente(accessToken, idComponente) {
            const c = (await get(accessToken, `/curso/v1/componentes-curriculares/${Number(idComponente)}`)) as
                | { codigo?: string; nome?: string; "carga-horaria-total"?: number }
                | null;
            if (!c?.codigo) return null;
            return {
                codigo: c.codigo.trim().toUpperCase(),
                nome: (c.nome ?? "").trim().toUpperCase(),
                carga_horaria: numero(c["carga-horaria-total"]),
            };
        },
        async cargaHoraria(accessToken, idDiscente) {
            return (await get(
                accessToken,
                `/discente/v1/discentes/${encodeURIComponent(idDiscente)}/carga-horaria`,
            )) as CargaHorariaUfrn | null;
        },
        async ira(accessToken, idDiscente) {
            const lista = ((await get(
                accessToken,
                `/discente/v1/indices-discentes?id-discente=${encodeURIComponent(idDiscente)}&id-indice-academico=${ID_INDICE_IRA}`,
            )) ?? []) as { "valor-indice"?: string }[];
            return lista.length ? numero(lista[0]["valor-indice"]) : null;
        },
    };
}

// --- catálogo (Supabase) ---------------------------------------------------------

export function criarCatalogoSupabase(db: SupabaseClient): CatalogoUfrn {
    return {
        // Duas consultas, sem embed: `matrizes` tem duas FKs para `cursos` (id_curso e, desde a 20261125,
        // (id_curso, universidade)), e o PostgREST recusa o embed ambíguo.
        async matrizPorCurriculo(idCurriculo) {
            const { data, error } = await db
                .from("matrizes")
                .select("id_curso, curriculo_completo")
                .eq("universidade", "ufrn")
                .eq("id_externo", idCurriculo)
                .maybeSingle();
            if (error) throw new Error(`matrizes: ${error.message}`);
            if (!data) return null;
            const curso = await db
                .from("cursos")
                .select("nome_curso")
                .eq("universidade", "ufrn")
                .eq("id_curso", data.id_curso)
                .maybeSingle();
            if (curso.error) throw new Error(`cursos: ${curso.error.message}`);
            return {
                id_curso: Number(data.id_curso),
                nome_curso: String(curso.data?.nome_curso ?? ""),
                curriculo_completo: String(data.curriculo_completo),
            };
        },
        async materiasPorComponente(ids) {
            const mapa = new Map<string, ComponenteUfrn>();
            for (let i = 0; i < ids.length; i += 100) {
                const { data, error } = await db
                    .from("materias")
                    .select("id_externo, codigo_materia, nome_materia, carga_horaria")
                    .eq("universidade", "ufrn")
                    .in("id_externo", ids.slice(i, i + 100));
                if (error) throw new Error(`materias: ${error.message}`);
                for (const m of data ?? []) {
                    mapa.set(String(m.id_externo), {
                        codigo: String(m.codigo_materia),
                        nome: String(m.nome_materia ?? ""),
                        carga_horaria: m.carga_horaria ?? null,
                    });
                }
            }
            return mapa;
        },
    };
}
