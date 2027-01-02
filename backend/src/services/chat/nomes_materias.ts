/**
 * Nomes das matérias citadas numa resposta da Darcy, para o chat do frontend
 * mostrar o nome no chip do código.
 *
 * O prompt manda o modelo escrever só o código (o nome ao lado ficaria duplicado
 * no chip), mas só o chat do Plano de Formatura tinha um mapa código → nome, e
 * só com a matriz e o plano. Nas telas /assistente e Montador de Grade, e para
 * módulo livre de outros cursos, o chip mostrava só o código. As rotas de chat
 * devolvem `nomes` com os códigos da resposta e o frontend junta ao seu mapa.
 *
 * Nunca lança: sem nomes, o chip volta a mostrar o código.
 */

import type { Universidade } from "../../config/universidade";
import { SupabaseWrapper } from "../../supabase_wrapper";

/** Mesmo padrão do chip no frontend (ChatPanel.svelte, parseMessage). */
const CODIGO = /\b[A-Z]{3,4}\d{4}\b/g;

/** Teto de códigos por resposta: o prompt limita listas a 5 itens; folga para turmas e equivalências. */
export const MAX_CODIGOS_NOMES = 40;

export function codigosDoTexto(texto: string): string[] {
    const unicos = new Set<string>(texto.match(CODIGO) ?? []);
    return [...unicos].slice(0, MAX_CODIGOS_NOMES);
}

export async function nomesDasMaterias(
    texto: string | null | undefined,
    universidade: Universidade
): Promise<Record<string, string>> {
    const codigos = codigosDoTexto(texto ?? "");
    if (codigos.length === 0) return {};
    try {
        const { data, error } = await SupabaseWrapper.get()
            .from("materias")
            .select("codigo_materia, nome_materia")
            .eq("universidade", universidade)
            .in("codigo_materia", codigos);
        if (error || !data) return {};
        const nomes: Record<string, string> = {};
        for (const row of data as Array<{ codigo_materia?: string | null; nome_materia?: string | null }>) {
            const codigo = (row.codigo_materia ?? "").trim().toUpperCase();
            const nome = (row.nome_materia ?? "").trim();
            // Código repetido no catálogo: fica o primeiro nome não vazio.
            if (codigo && nome && !nomes[codigo]) nomes[codigo] = nome;
        }
        return nomes;
    } catch {
        return {};
    }
}
