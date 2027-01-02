/**
 * Pré-requisitos de uma matéria em formato que o modelo consegue repassar ao
 * aluno: a expressão legível ("MAT0025 OU MAT0024"), o nome de cada matéria
 * citada e, quando se sabe o histórico, se o aluno já cumpre.
 *
 * Antes nenhuma tool do chat devolvia pré-requisito (a tabela existe, mas só o
 * alocador lia): a Darcy respondia "não consigo confirmar" e mandava o aluno
 * para a secretaria.
 */

import { SupabaseWrapper } from "../../supabase_wrapper";
import {
    getCodigosFromExpressaoLogica,
    parseExpressaoLogicaFromDb,
    satisfazExpressaoLogica,
    type ExpressaoLogicaRecursiva,
} from "../../utils/expressao_logica";
import type { Universidade } from "../../config/universidade";
import { norm } from "./context";

/** "MAT0025 OU (CIC0004 E CIC0007)". Função pura. */
export function expressaoParaTexto(expr: ExpressaoLogicaRecursiva | null | undefined): string {
    if (!expr) return "";
    if (typeof expr === "string") return norm(expr);
    const partes = (expr.condicoes ?? [])
        .map((c) => (typeof c === "string" ? norm(c) : `(${expressaoParaTexto(c)})`))
        .filter(Boolean);
    return partes.join(` ${(expr.operador || "E").toUpperCase()} `);
}

export type StatusCodigo = "concluida" | "em_curso" | "pendente";

export interface PreRequisitosDescritos {
    tem_pre_requisito: boolean;
    /** Expressão legível; várias linhas no banco valem juntas (E). */
    expressao?: string;
    materias?: Array<{ codigo: string; nome: string | null; status?: StatusCodigo }>;
    /** Só quando o histórico do aluno é conhecido. */
    aluno_cumpre?: boolean;
}

/** Nomes das matérias pelos códigos (uma consulta). Nunca lança. */
export async function nomesDasMaterias(
    codigos: string[],
    universidade: Universidade
): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    if (codigos.length === 0) return mapa;
    try {
        const { data } = await SupabaseWrapper.get()
            .from("materias")
            .select("codigo_materia, nome_materia")
            .eq("universidade", universidade)
            .in("codigo_materia", codigos);
        for (const r of (data ?? []) as any[]) mapa.set(norm(r.codigo_materia), r.nome_materia ?? null);
    } catch {
        // Sem nome, a resposta ainda tem o código.
    }
    return mapa;
}

/**
 * Descreve os pré-requisitos a partir das linhas de `pre_requisitos` de UMA
 * matéria. `historico` (concluídas/em curso) liga o status por matéria.
 */
export async function descreverPreRequisitos(
    linhas: Array<{ expressao_logica: unknown }>,
    historico: { concluidas: Set<string>; emCurso: Set<string> } | undefined,
    universidade: Universidade
): Promise<PreRequisitosDescritos> {
    const expressoes = linhas
        .map((l) => parseExpressaoLogicaFromDb(l.expressao_logica))
        .filter((e): e is ExpressaoLogicaRecursiva => !!e);
    if (expressoes.length === 0) return { tem_pre_requisito: false };

    const expr: ExpressaoLogicaRecursiva =
        expressoes.length === 1 ? expressoes[0] : { operador: "E", condicoes: expressoes };
    const codigos = [...new Set(getCodigosFromExpressaoLogica(expr))];
    const nomes = await nomesDasMaterias(codigos, universidade);

    const statusDe = (c: string): StatusCodigo | undefined => {
        if (!historico) return undefined;
        if (historico.concluidas.has(c)) return "concluida";
        if (historico.emCurso.has(c)) return "em_curso";
        return "pendente";
    };

    return {
        tem_pre_requisito: true,
        expressao: expressaoParaTexto(expr),
        materias: codigos.map((c) => ({ codigo: c, nome: nomes.get(c) ?? null, ...(historico ? { status: statusDe(c)! } : {}) })),
        ...(historico ? { aluno_cumpre: satisfazExpressaoLogica(expr, historico.concluidas) } : {}),
    };
}

/**
 * Pré-requisito que o aluno ainda não tem, por código, para várias matérias de
 * uma vez (duas consultas). Matéria em curso conta como cumprida: a recomendação
 * é para o próximo semestre. Só entram no mapa as que têm pré-requisito
 * pendente; o valor é a expressão legível ("CIC0286"). Nunca lança: sem os
 * dados, o mapa volta vazio e a recomendação segue como antes.
 *
 * Antes a Darcy indicava CIC0287 como "a melhor opção" para quem não fez
 * CIC0286, e o "Adicionar" não cabia em nenhum semestre (bateria de 24/11/2026).
 */
export async function preRequisitosPendentes(
    codigos: string[],
    historico: { concluidas: Set<string>; emCurso: Set<string> },
    universidade: Universidade
): Promise<Map<string, string>> {
    const pendentes = new Map<string, string>();
    const unicos = [...new Set(codigos.map(norm).filter(Boolean))];
    if (unicos.length === 0) return pendentes;
    try {
        const supabase = SupabaseWrapper.get();
        const { data: mats } = await supabase
            .from("materias")
            .select("id_materia, codigo_materia")
            .eq("universidade", universidade)
            .in("codigo_materia", unicos);
        const codigoPorId = new Map<number, string>(
            ((mats ?? []) as any[]).map((m) => [Number(m.id_materia), norm(m.codigo_materia)])
        );
        if (codigoPorId.size === 0) return pendentes;

        const { data: linhas } = await supabase
            .from("pre_requisitos")
            .select("id_materia, expressao_logica")
            .in("id_materia", [...codigoPorId.keys()]);
        const expressoesPorCodigo = new Map<string, ExpressaoLogicaRecursiva[]>();
        for (const l of (linhas ?? []) as any[]) {
            const codigo = codigoPorId.get(Number(l.id_materia));
            const expr = parseExpressaoLogicaFromDb(l.expressao_logica);
            if (!codigo || !expr) continue;
            expressoesPorCodigo.set(codigo, [...(expressoesPorCodigo.get(codigo) ?? []), expr]);
        }

        const cumpridas = new Set([...historico.concluidas, ...historico.emCurso].map(norm));
        for (const [codigo, exprs] of expressoesPorCodigo) {
            const expr: ExpressaoLogicaRecursiva = exprs.length === 1 ? exprs[0] : { operador: "E", condicoes: exprs };
            if (!satisfazExpressaoLogica(expr, cumpridas)) pendentes.set(codigo, expressaoParaTexto(expr));
        }
    } catch {
        // Degrada: sem a informação de pré-requisito.
    }
    return pendentes;
}
