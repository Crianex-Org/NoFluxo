/**
 * Identidade do aluno no pipeline da Darcy.
 *
 * O token do Supabase Auth traz o e-mail; as tabelas acadêmicas usam o `id_user`
 * legado (bigint de `users`). Esta resolução estava copiada em três atuadores —
 * mora aqui agora, num lugar só.
 */

import { SupabaseWrapper } from "../../supabase_wrapper";

/**
 * `users.id_user` do e-mail informado, ou `null` se não houver cadastro.
 * LANÇA em erro de banco, para quem precisa distinguir falha de "sem cadastro".
 */
export async function buscarIdUserPorEmail(email: string): Promise<string | null> {
    if (!email) return null;
    const { data, error } = await SupabaseWrapper.get()
        .from("users")
        .select("id_user")
        .eq("email", email)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return data?.id_user ? String(data.id_user) : null;
}

/** Como buscarIdUserPorEmail, mas erro de banco também vira `null`. */
export async function resolveIdUserPorEmail(email: string): Promise<string | null> {
    return buscarIdUserPorEmail(email).catch(() => null);
}

/**
 * `curriculo_completo` do histórico mais recente em `historicos_usuarios`. Quem
 * tem o fluxograma deve preferir o `matriz_curricular` gravado nele (é a matriz
 * que o fluxograma mostra). "" se não houver. Lança em erro de banco.
 */
export async function curriculoDoUltimoHistorico(idUser: string | number): Promise<string> {
    const { data, error } = await SupabaseWrapper.get()
        .from("historicos_usuarios")
        .select("matriz_curricular")
        .eq("id_user", idUser)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
    if (error) throw new Error(error.message);
    return String(data?.matriz_curricular ?? "").trim();
}
