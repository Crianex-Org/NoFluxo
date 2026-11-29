/**
 * Matriz curricular do aluno para recomendação de optativas — compartilhado pelo
 * planejador (tools buscar_materias_unb / listar_optativas_do_curso) e pelo
 * atuador de optativas do orquestrador (chat/actuators/optativas_actuator.ts).
 *
 * Duas origens, nesta ordem:
 *   1. plano: o contexto já tem `ctx.materias` (materias_por_curso da matriz, com
 *      tipo_natureza), o fluxograma e a oferta — nenhuma consulta nova;
 *   2. servidor: sem plano (o front não mandou planoInput), a matriz vem do
 *      histórico mais recente do aluno em `historicos_usuarios`, achado pelo
 *      e-mail do login — nunca do corpo da requisição.
 *
 * Tudo degrada para null/vazio em erro de banco: recomendação sem matriz é pior
 * que com matriz, mas não pode derrubar o chat.
 */

import { SupabaseWrapper } from "../../supabase_wrapper";
import { construirSubstitutosPorCodigo, parseFluxograma } from "../plano_formatura.service";
import { hasPlanoContext, norm, type AgenteContexto } from "./context";
import { parseExpressaoLogicaFromDb, satisfazExpressaoLogica } from "../../utils/expressao_logica";

export interface OptativaDaMatriz {
    codigo: string;
    nome: string;
    cargaHoraria: number | null;
    departamento?: string;
    dificuldadeEstimada?: number;
}

export interface MatrizDoAluno {
    origem: "plano" | "servidor";
    curriculoCompleto?: string;
    /** Optativas (tipo_natureza = 1) da matriz, por código normalizado. */
    optativas: Map<string, OptativaDaMatriz>;
    /** Obrigatórias da matriz (tipo_natureza = 0). */
    obrigatorias: Set<string>;
    concluidas: Set<string>;
    emCurso: Set<string>;
    /** Optativas já adicionadas ao plano pelo aluno (restricoes.adicionar). */
    noPlano: Set<string>;
    /**
     * Código fora da matriz → optativa da matriz que ele substitui (equivalência).
     * Origem plano: das equivalências do contexto; origem servidor: de
     * substitutosDasOptativas.
     */
    equivaleA: Map<string, string>;
    /** Optativas com turma no período (origem plano: ctx.codigosComOferta). Ausente = desconhecido. */
    comOferta?: Set<string>;
}

/**
 * Resolve id_matriz a partir do curriculo_completo do aluno: match exato, depois
 * prefixo (ex: "8117/-2" -> "8117/-2 - 2018.2"). Espelha resolveMatriz do
 * PlanejamentoController, só que devolve o id. Nunca lança.
 */
export async function resolveIdMatriz(curriculoCompleto: string): Promise<number | null> {
    const cc = curriculoCompleto.trim();
    if (!cc) return null;
    try {
        const supabase = SupabaseWrapper.get();

        const { data: exato } = await supabase
            .from("matrizes")
            .select("id_matriz")
            .eq("curriculo_completo", cc)
            .maybeSingle();
        if (exato?.id_matriz != null) return Number(exato.id_matriz);

        if (cc.includes("/")) {
            const prefix = cc.split(" - ")[0]?.trim() ?? cc;
            const { data: rows } = await supabase
                .from("matrizes")
                .select("id_matriz, curriculo_completo")
                .like("curriculo_completo", prefix + "%")
                .order("curriculo_completo")
                .limit(1);
            if (rows && rows.length > 0) return Number(rows[0].id_matriz);
        }
    } catch {
        // Degrada: matriz não resolvida.
    }
    return null;
}

/**
 * Códigos das optativas (tipo_natureza = 1) cadastradas na matriz. null = erro
 * (não filtra); Set vazio = matriz sem optativa cadastrada — o chamador decide.
 */
export async function optativasDaMatriz(idMatriz: number): Promise<Set<string> | null> {
    const nomes = await materiasDaMatrizPorNatureza(idMatriz, 1);
    return nomes && new Set(nomes.keys());
}

/** Optativas da matriz com o nome (código → nome). null = erro. */
export function optativasDaMatrizComNome(idMatriz: number): Promise<Map<string, string> | null> {
    return materiasDaMatrizPorNatureza(idMatriz, 1);
}

/** Códigos das obrigatórias (tipo_natureza = 0) da matriz. null = erro. */
export async function obrigatoriasDaMatriz(idMatriz: number): Promise<Set<string> | null> {
    const nomes = await materiasDaMatrizPorNatureza(idMatriz, 0);
    return nomes && new Set(nomes.keys());
}

async function materiasDaMatrizPorNatureza(idMatriz: number, natureza: 0 | 1): Promise<Map<string, string> | null> {
    try {
        const supabase = SupabaseWrapper.get();
        const { data: mpc } = await supabase
            .from("materias_por_curso")
            .select("id_materia")
            .eq("id_matriz", idMatriz)
            .eq("tipo_natureza", natureza);
        const ids = (mpc ?? []).map((m: any) => Number(m.id_materia));
        if (ids.length === 0) return new Map<string, string>();

        const { data: mats } = await supabase
            .from("materias")
            .select("codigo_materia, nome_materia")
            .in("id_materia", ids);
        return new Map<string, string>(
            (mats ?? []).map((m: any) => [norm(m.codigo_materia), String(m.nome_materia ?? "")])
        );
    } catch {
        return null;
    }
}

/**
 * O que o aluno já cursou: aprovadas/dispensadas ∪ em curso (MATR), pelo
 * fluxograma salvo em dados_users. Vazio se não houver cadastro/fluxograma.
 */
export async function cumpridasDoAluno(email: string): Promise<{ concluidas: Set<string>; emCurso: Set<string> }> {
    const vazio = { concluidas: new Set<string>(), emCurso: new Set<string>() };
    try {
        const supabase = SupabaseWrapper.get();
        const { data: user } = await supabase
            .from("users")
            .select("id_user")
            .eq("email", email)
            .maybeSingle();
        if (!user?.id_user) return vazio;

        const { data: dados } = await supabase
            .from("dados_users")
            .select("fluxograma_atual")
            .eq("id_user", user.id_user)
            .maybeSingle();
        if (!dados?.fluxograma_atual) return vazio;

        const { completed, currentSemester } = parseFluxograma(dados.fluxograma_atual);
        return {
            concluidas: new Set<string>([...completed].map((c) => norm(c))),
            emCurso: new Set<string>(currentSemester.map((m) => norm(m.codigo))),
        };
    } catch {
        return vazio;
    }
}

function daOrigemPlano(ctx: AgenteContexto): MatrizDoAluno {
    const optativas = new Map<string, OptativaDaMatriz>();
    const obrigatorias = new Set<string>();
    const noPlano = new Set<string>((ctx.restricoes?.adicionar ?? []).map((c) => norm(c)));
    for (const m of ctx.materias) {
        const cod = norm(m.codigo);
        if (!cod) continue;
        const natureza = m.tipo_natureza ?? (m.obrigatoria ? 0 : 1);
        // Optativa injetada no pool só por ter sido adicionada ao plano não é da matriz.
        if (natureza === 1 && !noPlano.has(cod)) {
            optativas.set(cod, {
                codigo: cod,
                nome: m.nome,
                cargaHoraria: m.carga_horaria ?? null,
                departamento: m.departamento,
                dificuldadeEstimada: m.dificuldadeEstimada,
            });
        } else if (natureza === 0) {
            obrigatorias.add(cod);
        }
    }

    const equivaleA = new Map<string, string>();
    for (const [cod, substitutos] of construirSubstitutosPorCodigo(ctx.materias)) {
        if (!optativas.has(cod)) continue;
        for (const s of substitutos) if (!equivaleA.has(norm(s))) equivaleA.set(norm(s), cod);
    }

    const { completed, currentSemester } = parseFluxograma(ctx.fluxogramaAtual);
    return {
        origem: "plano",
        optativas,
        obrigatorias,
        concluidas: new Set<string>([...completed].map((c) => norm(c))),
        emCurso: new Set<string>(currentSemester.map((m) => norm(m.codigo))),
        noPlano,
        equivaleA,
        comOferta: ctx.codigosComOferta && ctx.codigosComOferta.size > 0
            ? new Set<string>([...ctx.codigosComOferta].map((c) => norm(c)))
            : undefined,
    };
}

/** Matriz do aluno resolvida no servidor pelo e-mail do login. null = sem histórico/matriz. */
export async function matrizDoAlunoNoServidor(email: string): Promise<MatrizDoAluno | null> {
    try {
        const supabase = SupabaseWrapper.get();
        const { data: user } = await supabase
            .from("users")
            .select("id_user")
            .eq("email", email)
            .maybeSingle();
        if (!user?.id_user) return null;

        // Mesma fonte de identificarAluno (PlanejamentoController): o upload do
        // histórico grava a matriz aqui; dados_users não tem essa coluna.
        const { data: historico } = await supabase
            .from("historicos_usuarios")
            .select("matriz_curricular")
            .eq("id_user", user.id_user)
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle();
        const curriculoCompleto = (historico?.matriz_curricular ?? "").trim();
        if (!curriculoCompleto) return null;
        return await matrizPorCurriculo(curriculoCompleto, email);
    } catch {
        return null;
    }
}

/**
 * Matriz de um currículo (`curriculo_completo`). Com `email`, liga o histórico
 * do aluno (concluídas e em curso); sem ele, as duas vêm vazias. Usada pelo
 * Montador, que recebe o currículo no corpo do /chat/send, quando o aluno não
 * tem histórico salvo. null = matriz não encontrada. Nunca lança.
 */
export async function matrizPorCurriculo(curriculoCompleto: string, email?: string): Promise<MatrizDoAluno | null> {
    try {
        const supabase = SupabaseWrapper.get();
        const idMatriz = await resolveIdMatriz(curriculoCompleto);
        if (idMatriz == null) return null;

        const { data: mpc, error } = await supabase
            .from("materias_por_curso")
            .select("tipo_natureza, materias(codigo_materia, nome_materia, carga_horaria, departamento, dificuldade_estimada)")
            .eq("id_matriz", idMatriz);
        if (error || !mpc) return null;

        const optativas = new Map<string, OptativaDaMatriz>();
        const obrigatorias = new Set<string>();
        for (const row of mpc as any[]) {
            const mat = row.materias;
            const cod = norm(mat?.codigo_materia ?? "");
            if (!cod) continue;
            if (row.tipo_natureza === 1) {
                optativas.set(cod, {
                    codigo: cod,
                    nome: mat.nome_materia || cod,
                    cargaHoraria: mat.carga_horaria ?? null,
                    departamento: mat.departamento || undefined,
                    dificuldadeEstimada: mat.dificuldade_estimada || undefined,
                });
            } else {
                obrigatorias.add(cod);
            }
        }

        const [{ concluidas, emCurso }, equivaleA] = await Promise.all([
            email ? cumpridasDoAluno(email) : Promise.resolve({ concluidas: new Set<string>(), emCurso: new Set<string>() }),
            substitutosDasOptativas(idMatriz),
        ]);
        return {
            origem: "servidor",
            curriculoCompleto,
            optativas,
            obrigatorias,
            concluidas,
            emCurso,
            noPlano: new Set<string>(),
            equivaleA,
        };
    } catch {
        return null;
    }
}

/**
 * Código que substitui uma optativa da matriz → a optativa (equivalência), com o
 * mesmo escopo de curso do plano (equivalência geral ou do curso da matriz).
 * Antes só o contexto com plano tinha isso: sem plano (Montador e Assistente sem
 * planoInput) a substituta era descartada como "de outro curso". Nunca lança.
 */
export async function substitutosDasOptativas(idMatriz: number): Promise<Map<string, string>> {
    const equivaleA = new Map<string, string>();
    try {
        const supabase = SupabaseWrapper.get();
        const { data: matriz } = await supabase.from("matrizes").select("id_curso").eq("id_matriz", idMatriz).maybeSingle();
        const { data: mpc } = await supabase
            .from("materias_por_curso")
            .select("id_materia")
            .eq("id_matriz", idMatriz)
            .eq("tipo_natureza", 1);
        const ids = (mpc ?? []).map((m: any) => Number(m.id_materia));
        if (ids.length === 0) return equivaleA;

        const { data: mats } = await supabase.from("materias").select("id_materia, codigo_materia").in("id_materia", ids);
        let consulta = supabase.from("equivalencias").select("id_materia, expressao_logica").in("id_materia", ids);
        if (matriz?.id_curso != null) consulta = consulta.or(`id_curso.is.null,id_curso.eq.${matriz.id_curso}`);
        const { data: equivs } = await consulta;

        const porId = new Map<number, { codigo: string; equivalencias: unknown[] }>();
        for (const m of (mats ?? []) as any[]) porId.set(Number(m.id_materia), { codigo: norm(m.codigo_materia), equivalencias: [] });
        for (const e of (equivs ?? []) as any[]) {
            if (e.expressao_logica != null) porId.get(Number(e.id_materia))?.equivalencias.push(e.expressao_logica);
        }
        for (const [cod, substitutos] of construirSubstitutosPorCodigo([...porId.values()] as any)) {
            for (const s of substitutos) if (!equivaleA.has(norm(s))) equivaleA.set(norm(s), cod);
        }
    } catch {
        // Degrada: sem equivalências, como antes.
    }
    return equivaleA;
}

/**
 * Entre os candidatos de uma busca, quais o aluno já tem cumpridos — direto ou porque a
 * EQUIVALÊNCIA do candidato é satisfeita pelo que ele cursou ("quem fez X está
 * dispensado de Y": sugerir Y seria mandar cursar algo que ele já tem crédito).
 *
 * Passe único, igual a expandirCumpridasComEquivalencias (commit 7e7075f4): compara
 * sempre contra o que foi cursado de verdade. A busca semântica varre o catálogo
 * inteiro da UnB, não só a matriz, então a equivalência precisa ser resolvida aqui —
 * o fluxograma só pré-resolve as da matriz do aluno.
 */
export async function jaCumpridasPorEquivalencia(
    codigosCandidatos: string[],
    cumpridas: Set<string>
): Promise<Set<string>> {
    const jaCumpridos = new Set<string>();
    if (cumpridas.size === 0) return jaCumpridos;

    const codigos = codigosCandidatos.map((c) => norm(c)).filter(Boolean);
    for (const c of codigos) if (cumpridas.has(c)) jaCumpridos.add(c);

    try {
        const supabase = SupabaseWrapper.get();
        const { data: mats } = await supabase
            .from("materias")
            .select("id_materia, codigo_materia")
            .in("codigo_materia", codigos);
        const codigoPorId = new Map<number, string>(
            (mats ?? []).map((m: any) => [Number(m.id_materia), norm(m.codigo_materia)])
        );
        if (codigoPorId.size === 0) return jaCumpridos;

        const { data: equivs } = await supabase
            .from("equivalencias")
            .select("id_materia, expressao_logica")
            .in("id_materia", [...codigoPorId.keys()]);

        for (const row of (equivs ?? []) as any[]) {
            const cod = codigoPorId.get(Number(row.id_materia));
            if (!cod || jaCumpridos.has(cod)) continue;
            const expr = parseExpressaoLogicaFromDb(row.expressao_logica) ?? row.expressao_logica;
            if (expr && satisfazExpressaoLogica(expr, cumpridas)) jaCumpridos.add(cod);
        }
    } catch {
        // Degrada: mantém só o filtro direto, sem a parte de equivalência.
    }

    return jaCumpridos;
}

// Uma resolução por contexto (= por pergunta): as duas tools podem pedir a matriz.
const cache = new WeakMap<AgenteContexto, Promise<MatrizDoAluno | null>>();

/** Matriz do aluno para as tools do planejador: plano, senão servidor, senão null. */
export function obterMatrizDoAluno(ctx: AgenteContexto): Promise<MatrizDoAluno | null> {
    if (hasPlanoContext(ctx)) return Promise.resolve(daOrigemPlano(ctx));
    if (!ctx.emailAluno) return Promise.resolve(null);
    let pendente = cache.get(ctx);
    if (!pendente) {
        pendente = matrizDoAlunoNoServidor(ctx.emailAluno);
        cache.set(ctx, pendente);
    }
    return pendente;
}
