/**
 * Tenant do backend (EPIC #394, PR4): a universidade de uma operação é a do usuário autenticado
 * (`users.universidade`, gravada no primeiro acesso), nunca um cabeçalho ou campo do corpo. Sem
 * usuário, vale a UnB, que é o comportamento de antes do multi-tenant.
 *
 * As consultas de entrada do catálogo (listar cursos e matrizes, buscar por nome ou código) filtram
 * por ela; consultas por id_materia/id_matriz já ficam restritas à universidade do id.
 */

import type { Request } from "express";
import { SupabaseWrapper } from "../supabase_wrapper";
import { Utils } from "../utils";
import { UNIVERSIDADE_PADRAO, ehUniversidade, type Universidade } from "../config/universidade";

export interface ChaveUsuario {
    /** auth.users.id, do token validado. Preferida. */
    authId?: string | null;
    idUser?: string | number | null;
    /** Email do login (token), como o resto do agente já usa para achar o aluno. */
    email?: string | null;
}

type Coluna = "auth_id" | "id_user" | "email";

// O aluno não altera users.universidade (sem UPDATE para authenticated), então um cache curto
// só poupa uma consulta por chamada de tool, sem risco de servir valor velho por muito tempo.
const TTL_MS = 5 * 60 * 1000;
const cache = new Map<string, { valor: Universidade; ate: number }>();

async function buscar(coluna: Coluna, valor: string): Promise<Universidade | null> {
    const chave = `${coluna}:${valor}`;
    const guardado = cache.get(chave);
    if (guardado && guardado.ate > Date.now()) return guardado.valor;
    try {
        const { data, error } = await SupabaseWrapper.get()
            .from("users")
            .select("universidade")
            .eq(coluna, valor)
            .limit(1);
        if (error) return null;
        const u = Array.isArray(data) ? data[0]?.universidade : undefined;
        if (!ehUniversidade(u)) return null;
        cache.set(chave, { valor: u, ate: Date.now() + TTL_MS });
        return u;
    } catch {
        return null;
    }
}

function texto(v: unknown): string {
    return v === null || v === undefined ? "" : String(v).trim();
}

/**
 * Universidade do usuário pela primeira chave que achar a linha (auth_id, id_user, email). Sem
 * linha, ou com o banco fora, devolve a UnB: no pior caso um aluno da UFRN vê o catálogo da UnB
 * naquela chamada, e nada é gravado na universidade errada por isso (as escritas também filtram).
 */
export async function universidadeDoUsuario(chave: ChaveUsuario): Promise<Universidade> {
    const tentativas: Array<[Coluna, string]> = [
        ["auth_id", texto(chave.authId)],
        ["id_user", texto(chave.idUser)],
        ["email", texto(chave.email)],
    ];
    for (const [coluna, valor] of tentativas) {
        if (!valor) continue;
        const u = await buscar(coluna, valor);
        if (u) return u;
    }
    return UNIVERSIDADE_PADRAO;
}

/** Universidade de quem faz a requisição: a do token, se houver; senão a UnB. */
export async function universidadeDaRequisicao(req: Request): Promise<Universidade> {
    if (!req.headers?.authorization) return UNIVERSIDADE_PADRAO;
    const user = await Utils.getAuthenticatedUser(req);
    return user?.id ? universidadeDoUsuario({ authId: user.id }) : UNIVERSIDADE_PADRAO;
}

/** O que as tools do agente sabem do aluno (subconjunto de AgenteContexto). */
export interface ContextoComAluno {
    universidade?: Universidade;
    idUser?: string;
    emailAluno?: string;
}

const porContexto = new WeakMap<ContextoComAluno, Promise<Universidade>>();

/** Universidade das tools do agente: a do contexto, senão a do aluno (uma consulta por contexto). */
export function universidadeDoContexto(ctx: ContextoComAluno): Promise<Universidade> {
    if (ctx.universidade) return Promise.resolve(ctx.universidade);
    let pendente = porContexto.get(ctx);
    if (!pendente) {
        pendente = universidadeDoUsuario({ idUser: ctx.idUser, email: ctx.emailAluno });
        porContexto.set(ctx, pendente);
    }
    return pendente;
}

/** Só para testes. */
export function limparCacheUniversidade(): void {
    cache.clear();
}
