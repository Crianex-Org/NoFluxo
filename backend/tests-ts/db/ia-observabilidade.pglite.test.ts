/**
 * Migration 20261113b_ia_observabilidade (PGlite com o schema de produção):
 * colunas de cache em ai_usage_log e a tabela ai_tool_calls, fechada para
 * anon/authenticated. Entra duas vezes: reaplicar não pode quebrar.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20260929_darcy_cota.sql",
    "20260930_ai_saldo.sql",
    "20261113b_ia_observabilidade.sql",
    "20261113b_ia_observabilidade.sql",
];

const PERGUNTA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const INSERIR_TOOL = `INSERT INTO ai_tool_calls (pergunta_id, ordem, tool, duration_ms, resultado_chars, vazio, erro)
                      VALUES ('${PERGUNTA}', 0, 'buscar_materias_unb', 812, 5321, false, false)`;

const CENARIOS = {
    colunas_cache: {
        setup: `INSERT INTO ai_usage_log (endpoint, model, prompt_tokens, completion_tokens, total_tokens, success, cache_read_tokens, cache_creation_tokens)
                VALUES ('assistente-chat', 'claude-haiku-5-5', 600, 60, 4260, true, 4000, 0),
                       ('assistente-chat', 'sabia-4', 10, 5, 15, true, NULL, NULL);`,
        query: `SELECT model, cache_read_tokens, cache_creation_tokens FROM ai_usage_log
                 WHERE endpoint = 'assistente-chat' ORDER BY model`,
    },
    tool_calls: {
        setup: `${INSERIR_TOOL};`,
        query: `SELECT pergunta_id, ordem, tool, duration_ms, resultado_chars, vazio, erro FROM ai_tool_calls`,
    },
    fechada_para_usuario: {
        setup: `${INSERIR_TOOL}; SET LOCAL ROLE authenticated;`,
        query: `SELECT count(*) FROM ai_tool_calls`,
    },
    fechada_para_anon: {
        setup: `SET LOCAL ROLE anon;`,
        query: INSERIR_TOOL,
    },
} satisfies Record<string, Job>;

describe("migration 20261113b_ia_observabilidade", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS);

    it("ai_usage_log guarda leitura e gravação de cache (NULL = sem detalhe)", () => {
        expect(r("colunas_cache").rows).toEqual([
            { model: "claude-haiku-5-5", cache_read_tokens: 4000, cache_creation_tokens: 0 },
            { model: "sabia-4", cache_read_tokens: null, cache_creation_tokens: null },
        ]);
    });

    it("ai_tool_calls guarda a chamada ligada à pergunta", () => {
        expect(r("tool_calls").rows).toEqual([
            { pergunta_id: PERGUNTA, ordem: 0, tool: "buscar_materias_unb", duration_ms: 812, resultado_chars: 5321, vazio: false, erro: false },
        ]);
    });

    it("anon e authenticated não leem nem gravam", () => {
        expect(r("fechada_para_usuario").error).toMatch(/permission denied/);
        expect(r("fechada_para_anon").error).toMatch(/permission denied/);
    });
});
