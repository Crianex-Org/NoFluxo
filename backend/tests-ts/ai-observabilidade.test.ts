/**
 * Observabilidade de custo da IA (migration 20261113b): detalhe de cache em
 * ai_usage_log e chamadas de ferramenta em ai_tool_calls. O Supabase é um fake
 * que guarda as linhas inseridas por tabela.
 */

const mockInserts: Record<string, any[][]> = {};
let mockErroPorTabela: Record<string, Array<{ message: string } | null>> = {};

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (tabela: string) => ({
                insert: async (rows: any[]) => {
                    (mockInserts[tabela] ??= []).push(rows);
                    return { error: (mockErroPorTabela[tabela] ?? []).shift() ?? null };
                },
            }),
        }),
    },
}));

jest.mock("../src/utils/controller_logger", () => ({
    createControllerLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), http: jest.fn(), error: jest.fn() }),
}));

import {
    classificarResultadoTool,
    executarComContextoIA,
    logAiToolCalls,
    logAiUsage,
    usageDoAgente,
} from "../src/utils/ai_usage_logger";
import { PlanejadorAgenteService } from "../src/services/planejador_agente.service";
import { criarContextoLeve } from "../src/services/agente/context";

const esperarLog = () => new Promise((r) => setImmediate(r));
const PERGUNTA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

beforeEach(() => {
    for (const k of Object.keys(mockInserts)) delete mockInserts[k];
    mockErroPorTabela = {};
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe("detalhe de cache em ai_usage_log", () => {
    const base = { endpoint: "assistente-chat", durationMs: 10, success: true, requestExcerpt: "oi" };
    const comCache = { model: "claude-haiku-5-5", prompt_tokens: 600, completion_tokens: 60, total_tokens: 4260, cache_read_tokens: 4000, cache_creation_tokens: 0 };

    it("grava leitura e gravação quando a chamada informa; omite as colunas quando não", async () => {
        logAiUsage({ ...base, usage: [comCache, { model: "sabia-4", prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }] });
        await esperarLog();
        const [claude, sabia] = mockInserts.ai_usage_log[0];
        expect(claude).toMatchObject({ prompt_tokens: 600, total_tokens: 4260, cache_read_tokens: 4000, cache_creation_tokens: 0 });
        expect(sabia).not.toHaveProperty("cache_read_tokens");
        expect(sabia).not.toHaveProperty("cache_creation_tokens");
    });

    it("banco sem as colunas de cache: grava de novo sem o detalhe, o custo não se perde", async () => {
        mockErroPorTabela.ai_usage_log = [{ message: 'column "cache_read_tokens" does not exist' }, null];
        logAiUsage({ ...base, usage: [comCache] });
        await esperarLog();
        await esperarLog();
        expect(mockInserts.ai_usage_log).toHaveLength(2);
        const [linha] = mockInserts.ai_usage_log[1];
        expect(linha).toMatchObject({ model: "claude-haiku-5-5", prompt_tokens: 600, completion_tokens: 60 });
        expect(linha).not.toHaveProperty("cache_read_tokens");
    });

    it("run do orquestrador: soma o detalhe de cache de todas as chamadas", () => {
        const usage = {
            inputTokens: 1920,
            outputTokens: 70,
            totalTokens: 2170,
            inputTokensDetails: [
                { cache_read_tokens: 0, cache_creation_tokens: 800 },
                { cache_read_tokens: 200, cache_creation_tokens: 0 },
            ],
        };
        expect(usageDoAgente(usage, "claude-haiku-5-5")).toEqual([{
            model: "claude-haiku-5-5", prompt_tokens: 1920, completion_tokens: 70, total_tokens: 2170,
            cache_read_tokens: 200, cache_creation_tokens: 800,
        }]);
        // Sem detalhe (modelo de teste, provedor sem cache): colunas ficam de fora.
        expect(usageDoAgente({ inputTokens: 5, outputTokens: 1, totalTokens: 6, inputTokensDetails: [] }, "m")[0])
            .not.toHaveProperty("cache_read_tokens");
    });
});

describe("classificarResultadoTool", () => {
    it.each([
        ['{"erro":"Falha ao consultar turmas da matéria MAT0026."}', { vazio: false, erro: true }],
        ['{"erro_de_uso":"Código da matéria não fornecido."}', { vazio: false, erro: true }],
        // Resultado de negócio (sem turma, inexistente, já concluída) é vazio, não erro.
        ['{"situacao":"sem_turmas","mensagem":"Nenhuma turma registrada"}', { vazio: true, erro: false }],
        ['{"materias":[],"total":0}', { vazio: true, erro: false }],
        ["[]", { vazio: true, erro: false }],
        ['{"codigo":"MAT0026","turmas_recentes":["T01"]}', { vazio: false, erro: false }],
        ['{"ementa":"Sequências e séries"}', { vazio: false, erro: false }],
        ["texto livre da ferramenta", { vazio: false, erro: false }],
        ["   ", { vazio: true, erro: false }],
    ])("%s", (resultado, esperado) => {
        expect(classificarResultadoTool(resultado)).toEqual(esperado);
    });
});

describe("ai_tool_calls", () => {
    const call = { tool: "buscar_materias_unb", durationMs: 812.4, resultadoChars: 5321, vazio: false, erro: false };

    it("grava uma linha por chamada, na ordem, ligada à pergunta do contexto", async () => {
        executarComContextoIA({ userId: "u", perguntaId: PERGUNTA }, () =>
            logAiToolCalls([call, { ...call, tool: "consultar_turmas_materia", vazio: true }])
        );
        await esperarLog();
        expect(mockInserts.ai_tool_calls[0]).toEqual([
            { pergunta_id: PERGUNTA, ordem: 0, tool: "buscar_materias_unb", duration_ms: 812, resultado_chars: 5321, vazio: false, erro: false },
            { pergunta_id: PERGUNTA, ordem: 1, tool: "consultar_turmas_materia", duration_ms: 812, resultado_chars: 5321, vazio: true, erro: false },
        ]);
    });

    it("sem pergunta no contexto (scripts, testes) ou sem chamadas: não grava", async () => {
        logAiToolCalls([call]);
        executarComContextoIA({ perguntaId: PERGUNTA }, () => logAiToolCalls([]));
        await esperarLog();
        expect(mockInserts.ai_tool_calls).toBeUndefined();
    });

    it("tabela ausente não derruba a resposta", async () => {
        mockErroPorTabela.ai_tool_calls = [{ message: 'relation "ai_tool_calls" does not exist' }];
        expect(() => logAiToolCalls([call], PERGUNTA)).not.toThrow();
        await esperarLog();
    });

    it("o planejador registra as ferramentas que executou, com tamanho e classificação", async () => {
        const respostas = [
            { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "consultar_informacoes_materia", arguments: '{"codigo":"ZZZ9999"}' } }] },
            { role: "assistant", content: "Não encontrei essa matéria." },
        ];
        let i = 0;
        const svc = new PlanejadorAgenteService(async () => respostas[i++] as any);
        const r = await executarComContextoIA({ perguntaId: PERGUNTA }, () =>
            svc.conversar([{ role: "user", content: "pré-requisitos de ZZZ9999?" }], criarContextoLeve())
        );
        await esperarLog();
        expect(r.reply).toBe("Não encontrei essa matéria.");
        const linhas = mockInserts.ai_tool_calls?.[0] ?? [];
        expect(linhas).toHaveLength(1);
        expect(linhas[0]).toMatchObject({ pergunta_id: PERGUNTA, ordem: 0, tool: "consultar_informacoes_materia" });
        expect(linhas[0].resultado_chars).toBeGreaterThan(0);
        expect(typeof linhas[0].vazio).toBe("boolean");
        // Nada de argumentos nem conteúdo do resultado na linha.
        expect(Object.keys(linhas[0]).sort()).toEqual(["duration_ms", "erro", "ordem", "pergunta_id", "resultado_chars", "tool", "vazio"]);
    });
});
