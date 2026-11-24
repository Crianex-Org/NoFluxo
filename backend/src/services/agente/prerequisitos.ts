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
export async function nomesDasMaterias(codigos: string[]): Promise<Map<string, string>> {
    const mapa = new Map<string, string>();
    if (codigos.length === 0) return mapa;
    try {
        const { data } = await SupabaseWrapper.get()
            .from("materias")
            .select("codigo_materia, nome_materia")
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
    historico?: { concluidas: Set<string>; emCurso: Set<string> }
): Promise<PreRequisitosDescritos> {
    const expressoes = linhas
        .map((l) => parseExpressaoLogicaFromDb(l.expressao_logica))
        .filter((e): e is ExpressaoLogicaRecursiva => !!e);
    if (expressoes.length === 0) return { tem_pre_requisito: false };

    const expr: ExpressaoLogicaRecursiva =
        expressoes.length === 1 ? expressoes[0] : { operador: "E", condicoes: expressoes };
    const codigos = [...new Set(getCodigosFromExpressaoLogica(expr))];
    const nomes = await nomesDasMaterias(codigos);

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
