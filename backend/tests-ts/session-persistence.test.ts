/**
 * Fase 1 do orquestrador de chat (docs/chatbot-orquestrador.md), agora sobre o SDK
 * real @openai/agents.
 *
 * 1. Sessão sobrevive a reinício: uma nova instância de SupabaseSession com o mesmo
 *    session_id enxerga o histórico salvo por uma instância anterior.
 * 2. Sessões de usuários diferentes não vazam histórico.
 * 3. Reprodução do cenário do relatório de qualidade: uma pergunta sobre créditos,
 *    feita depois que o transcript já foi carregado do banco (sem o cliente reenviar o
 *    histórico), não deve fazer o agente pedir reenvio — testado através do fluxo real
 *    (SupabaseSession + darcyAgent + run() do SDK), só o client HTTP da Maritaca é
 *    mockado.
 */

process.env.ANTHROPIC_API_KEY = "test-key";
// O filtro de escopo (escopo_gate.ts, Maritaca) tem teste próprio; aqui só o orquestrador.
process.env.DARCY_FILTRO_ESCOPO = "false";

import { Request, Response } from "express";
import type { AgentInputItem } from "@openai/agents";

// ---------------------------------------------------------------------------
// Fake Supabase: substitui SupabaseWrapper por um "banco" em memória que entende
// o subconjunto do query builder usado por SupabaseSession (from().select()
// .eq().order()/.limit()/.maybeSingle(), insert(), update(), delete()) + auth.getUser.
// ---------------------------------------------------------------------------
jest.mock("../src/supabase_wrapper", () => {
    type Row = Record<string, any>;

    const state: { sessions: Row[]; items: Row[] } = { sessions: [], items: [] };
    let itemSeq = 1;

    function tableFrom(table: "chat_sessions" | "chat_items") {
        const rows = table === "chat_sessions" ? state.sessions : state.items;

        return {
            select(cols: string) {
                const filtros: Array<[string, any]> = [];
                const ordenacao: Array<{ col: string; ascending: boolean }> = [];
                let limite: number | null = null;
                let modoSingle: "maybe" | null = null;

                const builder: any = {
                    eq(col: string, val: any) {
                        filtros.push([col, val]);
                        return builder;
                    },
                    order(col: string, opts: { ascending: boolean }) {
                        ordenacao.push({ col, ascending: opts.ascending });
                        return builder;
                    },
                    limit(n: number) {
                        limite = n;
                        return builder;
                    },
                    maybeSingle() {
                        modoSingle = "maybe";
                        return builder;
                    },
                    then(resolve: (v: any) => any) {
                        let resultado = rows.filter((r) => filtros.every(([c, v]) => r[c] === v));
                        if (ordenacao.length > 0) {
                            // Como no Postgres, empate nas colunas pedidas não tem ordem
                            // garantida: aqui o desempate é a ordem INVERSA de inserção,
                            // para o teste pegar quem depende só de created_at.
                            const posicao = new Map(resultado.map((r, i) => [r, i]));
                            resultado = [...resultado].sort((a, b) => {
                                for (const { col, ascending } of ordenacao) {
                                    const va = a[col];
                                    const vb = b[col];
                                    const cmp = typeof va === "number" && typeof vb === "number"
                                        ? va - vb
                                        : String(va).localeCompare(String(vb));
                                    if (cmp !== 0) return ascending ? cmp : -cmp;
                                }
                                return posicao.get(b)! - posicao.get(a)!;
                            });
                        }
                        if (limite != null) resultado = resultado.slice(0, limite);
                        if (modoSingle === "maybe") {
                            return resolve({ data: resultado[0] ?? null, error: null });
                        }
                        return resolve({ data: resultado, error: null });
                    },
                };
                void cols;
                return builder;
            },
            insert(payload: Row | Row[]) {
                const linhas = Array.isArray(payload) ? payload : [payload];
                // Um insert é uma transação: default now() dá o MESMO created_at a
                // todas as linhas (é o que acontece em chat_items no Supabase).
                const agora = new Date(Date.now() + itemSeq).toISOString();
                const inseridas = linhas.map((r) => {
                    const row =
                        table === "chat_sessions"
                            ? { created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...r }
                            : { id: itemSeq++, created_at: agora, ...r };
                    rows.push(row);
                    return row;
                });
                const builder: any = {
                    then(resolve: (v: any) => any) {
                        return resolve({ data: inseridas, error: null });
                    },
                };
                return builder;
            },
            update(payload: Row) {
                const filtros: Array<[string, any]> = [];
                const builder: any = {
                    eq(col: string, val: any) {
                        filtros.push([col, val]);
                        return builder;
                    },
                    then(resolve: (v: any) => any) {
                        rows.forEach((r) => {
                            if (filtros.every(([c, v]) => r[c] === v)) Object.assign(r, payload);
                        });
                        return resolve({ data: null, error: null });
                    },
                };
                return builder;
            },
            delete() {
                const filtros: Array<[string, any]> = [];
                const builder: any = {
                    eq(col: string, val: any) {
                        filtros.push([col, val]);
                        return builder;
                    },
                    then(resolve: (v: any) => any) {
                        const restantes = rows.filter((r) => !filtros.every(([c, v]) => r[c] === v));
                        rows.length = 0;
                        rows.push(...restantes);
                        return resolve({ data: null, error: null });
                    },
                };
                return builder;
            },
        };
    }

    return {
        SupabaseWrapper: {
            get: () => ({
                from: tableFrom,
                auth: {
                    getUser: jest.fn(async (token: string) => {
                        // Convenção de teste: o token É o session_id/uuid do usuário.
                        if (!token) return { data: { user: null }, error: { message: "sem token" } };
                        return { data: { user: { id: token } }, error: null };
                    }),
                },
            }),
        },
    };
});

// ---------------------------------------------------------------------------
// Fake Maritaca: mocka só o client `openai` (chat.completions.create). O resto do
// SDK @openai/agents (Agent, run, OpenAIChatCompletionsModel, conversão de
// mensagens) roda de verdade — é isso que garante que o merge histórico+pergunta
// nova realmente acontece.
// ---------------------------------------------------------------------------
const mockCreate = jest.fn();

// Login/cota fora do escopo deste arquivo (ver darcy-login-cota.test.ts).
jest.mock("../src/utils/ia_acesso", () => require("./utils/ia_acesso_liberado").iaAcessoLiberado());
jest.mock("../src/config/claude", () => ({
    ...jest.requireActual("../src/config/claude"),
    getClaudeClient: () => require("./utils/claude_fake").clienteClaudeFake(mockCreate),
}));

import { SupabaseSession } from "../src/services/chat/supabase_session";

function itemUsuario(texto: string): AgentInputItem {
    return { type: "message", role: "user", content: texto } as AgentInputItem;
}

function itemAssistente(texto: string): AgentInputItem {
    return {
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text: texto }],
    } as AgentInputItem;
}

describe("Fase 1 — persistência de sessão de chat (SupabaseSession sobre @openai/agents)", () => {
    it("sessão sobrevive a reinício: nova instância com o mesmo session_id retorna o histórico salvo", async () => {
        const sessionId = "user-100";

        const sessaoAntesDoReinicio = new SupabaseSession(sessionId);
        await sessaoAntesDoReinicio.addItems([
            itemUsuario("Quantas matérias obrigatórias ainda faltam para mim?"),
            itemAssistente("Você já integralizou 180 das 220 horas obrigatórias — faltam 40 horas (~3 matérias)."),
        ]);

        // "Reinício": descarta a instância em memória e cria uma nova para o mesmo session_id.
        const sessaoDepoisDoReinicio = new SupabaseSession(sessionId);
        const historico = await sessaoDepoisDoReinicio.getItems();

        expect(historico).toEqual([
            itemUsuario("Quantas matérias obrigatórias ainda faltam para mim?"),
            itemAssistente("Você já integralizou 180 das 220 horas obrigatórias — faltam 40 horas (~3 matérias)."),
        ]);
    });

    it("itens gravados no mesmo insert (mesmo created_at) voltam na ordem de inserção", async () => {
        // Turno com tool: o SDK grava pergunta, function_call, resultado e resposta num
        // addItems só. Fora de ordem, o tool_result chega antes do tool_use e a Claude
        // recusa a requisição (400) — o /chat/send quebrava na 2ª mensagem.
        const sessao = new SupabaseSession("user-150");
        const chamada = {
            type: "function_call",
            callId: "toolu_1",
            name: "consultar_integralizacao",
            arguments: "{}",
            status: "completed",
        } as AgentInputItem;
        const resultado = {
            type: "function_call_result",
            callId: "toolu_1",
            name: "consultar_integralizacao",
            status: "completed",
            output: { type: "text", text: "68%" },
        } as AgentInputItem;
        await sessao.addItems([itemUsuario("quanto falta?"), chamada, resultado, itemAssistente("Faltam 32%.")]);

        const esperado = [itemUsuario("quanto falta?"), chamada, resultado, itemAssistente("Faltam 32%.")];
        expect(await new SupabaseSession("user-150").getItems()).toEqual(esperado);
        // Com limit a busca é decrescente e depois revertida: mesma ordem cronológica.
        expect(await new SupabaseSession("user-150").getItems(3)).toEqual(esperado.slice(1));
        expect(await new SupabaseSession("user-150").popItem()).toEqual(itemAssistente("Faltam 32%."));
    });

    it("maxTurnos corta no começo de um turno, sem separar tool_use do tool_result", async () => {
        const sessao = new SupabaseSession("user-160", { maxTurnos: 1 });
        const chamada = { type: "function_call", callId: "c9", name: "t", arguments: "{}", status: "completed" } as AgentInputItem;
        const resultado = { type: "function_call_result", callId: "c9", name: "t", status: "completed", output: { type: "text", text: "x" } } as AgentInputItem;
        await sessao.addItems([itemUsuario("1ª"), itemAssistente("r1")]);
        await sessao.addItems([itemUsuario("2ª"), chamada, resultado, itemAssistente("r2")]);

        expect(await sessao.getItems()).toEqual([itemUsuario("2ª"), chamada, resultado, itemAssistente("r2")]);
        // Sem maxTurnos, tudo.
        expect(await new SupabaseSession("user-160").getItems()).toHaveLength(6);
    });

    it("sessões de usuários diferentes não vazam histórico uma para a outra", async () => {
        const sessaoUsuarioA = new SupabaseSession("user-201");
        const sessaoUsuarioB = new SupabaseSession("user-202");

        await sessaoUsuarioA.addItems([itemUsuario("mensagem só do usuário A")]);

        const historicoB = await sessaoUsuarioB.getItems();
        expect(historicoB).toEqual([]);
    });
});

import { ChatController } from "../src/controllers/chat_controller";

function criarMockResponse(): Response {
    const res: Partial<Response> = {
        status: jest.fn().mockReturnThis(),
        json: jest.fn().mockReturnThis(),
    };
    return res as Response;
}

describe("Fase 1 — cenário do relatório de qualidade (não pedir reenvio)", () => {
    beforeEach(() => {
        mockCreate.mockReset();
    });

    it("pergunta sobre créditos após transcript já carregado não pede reenvio", async () => {
        const sessionId = "user-300";

        // Turno anterior: estabelece contexto (carga horária) e é persistido.
        const sessaoAnterior = new SupabaseSession(sessionId);
        await sessaoAnterior.addItems([
            itemUsuario("Qual minha carga horária integralizada até agora?"),
            itemAssistente("Você já integralizou 180 das 220 horas obrigatórias — faltam 40 horas (~3 matérias)."),
        ]);

        // Um LLM real pede reenvio quando recebe uma pergunta de acompanhamento sem o
        // contexto anterior; simulamos esse comportamento aqui pra provar que o SDK +
        // SupabaseSession entregam o histórico completo.
        mockCreate.mockImplementation(async (requestData: any) => {
            const mensagens: Array<{ role: string; content: string }> = requestData.messages;
            const perguntaAtual = mensagens[mensagens.length - 1]?.content ?? "";
            const contextoAnterior = mensagens.slice(0, -1);
            const contextoTemCargaHoraria = contextoAnterior.some((m) =>
                /carga hor[aá]ria|horas obrigat[oó]rias|integraliz/i.test(m.content ?? "")
            );

            const reply =
                /cr[eé]ditos/i.test(perguntaAtual) && !contextoTemCargaHoraria
                    ? "Não tenho esse contexto ainda — pode me reenviar seu histórico acadêmico?"
                    : "Com base no que você já me contou, faltam 40 horas (~3 matérias) para você se formar.";

            return {
                choices: [{ message: { role: "assistant", content: reply } }],
                usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 },
            };
        });

        // "Reinício"/nova requisição: o cliente manda só a pergunta nova — o transcript
        // já foi carregado do banco pelo controller via SupabaseSession.
        const req = {
            headers: { authorization: `Bearer ${sessionId}` },
            body: { message: "quantos créditos me faltam para eu me formar?" },
        } as unknown as Request;
        const res = criarMockResponse();

        await ChatController.routes.send.value(req, res);

        expect(res.status).not.toHaveBeenCalledWith(500);
        expect(mockCreate).toHaveBeenCalledTimes(1);

        const mensagensEnviadas = mockCreate.mock.calls[0][0].messages;
        const contextoTemCargaHoraria = mensagensEnviadas.some((m: any) =>
            /carga hor[aá]ria|integraliz/i.test(m.content ?? "")
        );
        expect(contextoTemCargaHoraria).toBe(true);

        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                reply: expect.not.stringMatching(/reenviar|reenvie/i),
            })
        );
        expect(res.json).toHaveBeenCalledWith(
            expect.objectContaining({
                reply: expect.stringContaining("40 horas"),
            })
        );
    });
});
