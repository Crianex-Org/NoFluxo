/**
 * Tokens cobráveis com cache de prompt (claude_usage.ts): o custo do dashboard
 * é prompt_tokens × preço de entrada, então a entrada gravada precisa já vir
 * ponderada pelos preços de gravação (1,25×) e leitura (0,1×) do cache.
 */

import { comCacheNaUltimaTool, systemComCache, tokensDaClaude } from "../src/services/llm/claude_usage";

describe("tokensDaClaude", () => {
    it("sem cache: entrada cobrável = entrada, total = entrada + saída", () => {
        const semCache = { entradaCobravel: 900, saida: 40, totalReal: 940, leituraCache: 0, gravacaoCache: 0 };
        expect(tokensDaClaude({ input_tokens: 900, output_tokens: 40 })).toEqual(semCache);
        expect(tokensDaClaude({ input_tokens: 900, output_tokens: 40, cache_creation_input_tokens: null, cache_read_input_tokens: null } as any))
            .toEqual(semCache);
    });

    it("gravação custa 1,25× e leitura 0,1× do preço de entrada", () => {
        // 1ª chamada grava 4000 no cache; 2ª relê os mesmos 4000.
        expect(tokensDaClaude({ input_tokens: 50, output_tokens: 300, cache_creation_input_tokens: 4000, cache_read_input_tokens: 0 }))
            .toEqual({ entradaCobravel: 5050, saida: 300, totalReal: 4350, leituraCache: 0, gravacaoCache: 4000 });
        expect(tokensDaClaude({ input_tokens: 200, output_tokens: 60, cache_creation_input_tokens: 0, cache_read_input_tokens: 4000 }))
            .toEqual({ entradaCobravel: 600, saida: 60, totalReal: 4260, leituraCache: 4000, gravacaoCache: 0 });
    });

    it("custo pela tabela bate com a fatura (Haiku: US$ 0,10 / 0,50 por milhão)", () => {
        const u = { input_tokens: 1000, output_tokens: 2000, cache_creation_input_tokens: 8000, cache_read_input_tokens: 100_000 };
        const fatura = (1000 * 0.1 + 8000 * 0.125 + 100_000 * 0.01 + 2000 * 0.5) / 1e6;
        const t = tokensDaClaude(u);
        expect((t.entradaCobravel * 0.1 + t.saida * 0.5) / 1e6).toBeCloseTo(fatura, 9);
    });
});

describe("pontos de cache", () => {
    it("só a última tool leva o marcador", () => {
        const tools = [1, 2, 3].map((i) => ({ name: `t${i}`, input_schema: { type: "object" as const } }));
        expect(comCacheNaUltimaTool(tools).map((t) => t.cache_control)).toEqual([undefined, undefined, { type: "ephemeral" }]);
        expect(comCacheNaUltimaTool([])).toEqual([]);
        expect(tools[2]).not.toHaveProperty("cache_control");
    });

    it("instruções viram um bloco com o marcador no fim", () => {
        expect(systemComCache("Você é o Darcy.")).toEqual([{ type: "text", text: "Você é o Darcy.", cache_control: { type: "ephemeral" } }]);
    });
});
