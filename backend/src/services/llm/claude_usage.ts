/**
 * Tokens de uma resposta da Claude no formato que o custo do dashboard usa.
 *
 * Com cache de prompt, a entrada vem em três partes cobradas a preços
 * diferentes (https://platform.claude.com/docs/en/build-with-claude/prompt-caching):
 *   - input_tokens                 preço cheio de entrada
 *   - cache_creation_input_tokens  1,25× (gravação no cache, TTL de 5 min)
 *   - cache_read_input_tokens      0,1×  (leitura do cache)
 *
 * O banco calcula custo = prompt_tokens × preço de entrada + completion_tokens
 * × preço de saída (ai_usage_log × ai_pricing), sem saber de cache. Para a
 * conta fechar sem mudar schema nem funções SQL:
 *   - prompt_tokens     = entrada EQUIVALENTE a preço cheio
 *                         (input + 1,25 × gravação + 0,1 × leitura, arredondado)
 *   - completion_tokens = saída (já inclui o raciocínio do modelo)
 *   - total_tokens      = tokens REAIS processados (entrada inteira + saída)
 * Sem cache as três partes coincidem com o que sempre foi gravado. A economia
 * do cache numa linha é (total_tokens − completion_tokens) − prompt_tokens.
 */

import type Anthropic from "@anthropic-ai/sdk";

/** Multiplicadores do preço de entrada para tokens de cache (TTL de 5 min). */
export const CACHE_GRAVACAO = 1.25;
export const CACHE_LEITURA = 0.1;

export interface TokensClaude {
    /** Entrada equivalente a preço cheio — o que entra na conta do custo. */
    entradaCobravel: number;
    saida: number;
    /** Tokens reais processados (entrada inteira + saída). */
    totalReal: number;
    /** Tokens de entrada lidos do cache (cobrados a 0,1×). */
    leituraCache: number;
    /** Tokens de entrada gravados no cache (cobrados a 1,25×). */
    gravacaoCache: number;
}

export function tokensDaClaude(
    usage: Pick<Anthropic.Usage, "input_tokens" | "output_tokens"> &
        Partial<Pick<Anthropic.Usage, "cache_creation_input_tokens" | "cache_read_input_tokens">>
): TokensClaude {
    const gravacao = usage.cache_creation_input_tokens ?? 0;
    const leitura = usage.cache_read_input_tokens ?? 0;
    return {
        entradaCobravel: Math.round(usage.input_tokens + CACHE_GRAVACAO * gravacao + CACHE_LEITURA * leitura),
        saida: usage.output_tokens,
        totalReal: usage.input_tokens + gravacao + leitura + usage.output_tokens,
        leituraCache: leitura,
        gravacaoCache: gravacao,
    };
}

/** Marcador de cache (TTL padrão de 5 min). */
export const CACHE_EFEMERO = { type: "ephemeral" } as const;

/**
 * Marca o fim das tools como ponto de cache: a lista é a mesma para todos os
 * alunos do mesmo contexto, então a leitura do cache vale entre usuários.
 */
export function comCacheNaUltimaTool(tools: Anthropic.Tool[]): Anthropic.Tool[] {
    if (tools.length === 0) return tools;
    return tools.map((t, i) => (i === tools.length - 1 ? { ...t, cache_control: CACHE_EFEMERO } : t));
}

/** Instruções como bloco único com ponto de cache no fim. */
export function systemComCache(system: string): Anthropic.TextBlockParam[] {
    return [{ type: "text", text: system, cache_control: CACHE_EFEMERO }];
}
