/**
 * Vetores de embedding (pgvector) no backend: leitura do formato que o
 * PostgREST devolve e similaridade de cosseno.
 *
 * Extraídos do grade_actuator.ts (horário livre) para a busca ranqueada de
 * optativas (services/agente/busca_ranqueada.ts) usar a mesma conta: comparar
 * em TS só com os vetores das candidatas, em vez de pedir o top-N do catálogo
 * inteiro e procurar as candidatas lá dentro.
 */

/** O pgvector chega como string "[0.01,-0.02,…]" pelo PostgREST; aceita array também. */
export function parseEmbeddingVector(raw: unknown): number[] | null {
    if (Array.isArray(raw)) return raw.map(Number);
    if (typeof raw === "string") {
        try {
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.map(Number) : null;
        } catch {
            return null;
        }
    }
    return null;
}

/** Cosseno entre dois vetores (dimensão menor das duas); 0 se algum for nulo. */
export function cosineSimilarity(a: number[], b: number[]): number {
    const dim = Math.min(a.length, b.length);
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < dim; i++) {
        dot += a[i] * b[i];
        normA += a[i] * a[i];
        normB += b[i] * b[i];
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
