/**
 * Adaptador da Claude para o SDK @openai/agents (orquestrador do /chat/send):
 * conversão de itens ↔ Messages API, uso de tokens e um run de verdade do SDK
 * (agente + tool) com a API da Claude simulada.
 */

import { z } from "zod";
import { Agent, run, tool } from "@openai/agents";
import { getClaudeClient } from "../src/config/claude";
import {
    ClaudeAgentsModel,
    paraRequisicaoClaude,
    paraSaidaAgente,
    paraToolsClaude,
} from "../src/services/chat/claude_agents_model";

const usage = (input_tokens: number, output_tokens: number, extra: Record<string, number> = {}) => ({
    input_tokens,
    output_tokens,
    ...extra,
});

describe("conversão para a Messages API", () => {
    it("string simples vira uma mensagem de usuário, com as instruções em system", () => {
        expect(paraRequisicaoClaude({ systemInstructions: "Você é o Darcy.", input: "oi" })).toEqual({
            system: "Você é o Darcy.",
            messages: [{ role: "user", content: "oi" }],
        });
    });

    it("histórico da sessão: texto, tool_use agrupados e resultados num turno só", () => {
        const { system, messages } = paraRequisicaoClaude({
            systemInstructions: "S",
            input: [
                { role: "user", content: "quantos créditos faltam?" },
                { type: "function_call", callId: "a", name: "consultar_integralizacao", arguments: '{"x":1}', status: "completed" },
                { type: "function_call", callId: "b", name: "buscar_optativas", arguments: "não é json", status: "completed" },
                { type: "function_call_result", callId: "a", name: "consultar_integralizacao", status: "completed", output: { type: "text", text: "faltam 40" } },
                { type: "function_call_result", callId: "b", name: "buscar_optativas", status: "completed", output: "nada" },
                { type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Faltam 40 créditos." }] },
                { role: "system", content: "Contexto: Montador de Grade." },
            ] as any,
        });
        expect(system).toBe("S\n\nContexto: Montador de Grade.");
        expect(messages).toEqual([
            { role: "user", content: [{ type: "text", text: "quantos créditos faltam?" }] },
            {
                role: "assistant",
                content: [
                    { type: "tool_use", id: "a", name: "consultar_integralizacao", input: { x: 1 } },
                    { type: "tool_use", id: "b", name: "buscar_optativas", input: {} },
                ],
            },
            {
                role: "user",
                content: [
                    { type: "tool_result", tool_use_id: "a", content: "faltam 40" },
                    { type: "tool_result", tool_use_id: "b", content: "nada" },
                ],
            },
            { role: "assistant", content: [{ type: "text", text: "Faltam 40 créditos." }] },
        ]);
    });

    it("o turno cru da Claude (com raciocínio) volta intacto e não duplica os tool_use irmãos", () => {
        const cru = [
            { type: "thinking", thinking: "", signature: "sig" },
            { type: "tool_use", id: "a", name: "t1", input: {} },
            { type: "tool_use", id: "b", name: "t2", input: {} },
        ];
        const saida = paraSaidaAgente({ content: cru, stop_reason: "tool_use" } as any) as any[];
        expect(saida.map((i) => [i.type, i.callId, !!i.providerData])).toEqual([
            ["function_call", "a", true],
            ["function_call", "b", false],
        ]);

        const { messages } = paraRequisicaoClaude({
            input: [
                { role: "user", content: "oi" },
                ...saida,
                { type: "function_call_result", callId: "a", output: "r1" },
                { type: "function_call_result", callId: "b", output: "r2" },
            ] as any,
        });
        expect(messages[1]).toEqual({ role: "assistant", content: cru });
        expect(messages).toHaveLength(3);
        expect((messages[2].content as any[]).map((b) => b.tool_use_id)).toEqual(["a", "b"]);
    });

    it("turnos anteriores vão sem thinking; o turno atual mantém (sessão cortada não dá 400)", () => {
        const turno = (n: number) => {
            const cru = [
                { type: "thinking", thinking: "", signature: `sig${n}` },
                { type: "redacted_thinking", data: `r${n}` },
                { type: "text", text: `vou consultar ${n}` },
                { type: "tool_use", id: `t${n}`, name: "consultar_integralizacao", input: {} },
            ];
            const [call] = paraSaidaAgente({ content: cru, stop_reason: "tool_use" } as any) as any[];
            return {
                cru,
                itens: [
                    { role: "user", content: `pergunta ${n}` },
                    call,
                    { type: "function_call_result", callId: `t${n}`, output: `r${n}` },
                ],
            };
        };
        // Sessão já cortada no começo de um turno: os turnos 2 e 3 ficaram, o 1 saiu.
        const t2 = turno(2);
        const t3 = turno(3);
        const { messages } = paraRequisicaoClaude({
            input: [
                ...t2.itens,
                { type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "resposta 2" }] },
                ...t3.itens,
            ] as any,
        });
        const blocos = messages.flatMap((m) => (Array.isArray(m.content) ? m.content : [])) as any[];
        const tipos = (id: string) => (messages.find((m) => Array.isArray(m.content)
            && (m.content as any[]).some((b) => b.id === id))!.content as any[]).map((b) => b.type);

        expect(tipos("t2")).toEqual(["text", "tool_use"]);
        expect(tipos("t3")).toEqual(["thinking", "redacted_thinking", "text", "tool_use"]);
        expect(blocos.filter((b) => b.type === "thinking").map((b) => b.signature)).toEqual(["sig3"]);
        expect(messages.at(-2)).toEqual({ role: "assistant", content: t3.cru });
    });

    it("tools de função viram tools da Claude; outro tipo falha alto", () => {
        const parameters = { type: "object", properties: { tema: { type: "string" } }, required: ["tema"] };
        expect(paraToolsClaude({
            tools: [{ type: "function", name: "buscar_optativas", description: "Busca", parameters, strict: true }] as any,
            handoffs: [],
        })).toEqual([{ name: "buscar_optativas", description: "Busca", input_schema: parameters }]);
        expect(() => paraToolsClaude({ tools: [{ type: "computer", name: "c" }] as any, handoffs: [] })).toThrow(/não é suportada/);
    });

    it("resposta final vira mensagem de texto; recusa vira a frase padrão", () => {
        expect(paraSaidaAgente({ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: " Olá! " }] } as any))
            .toEqual([{ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: "Olá!" }] }]);
        const recusa = paraSaidaAgente({ stop_reason: "refusal", content: [] } as any) as any[];
        expect(recusa[0].content[0].text).toMatch(/planejamento acadêmico/);
    });
});

describe("run do SDK de agentes com o modelo Claude", () => {
    const keyOriginal = process.env.ANTHROPIC_API_KEY;
    let create: jest.SpyInstance;
    beforeEach(() => {
        process.env.ANTHROPIC_API_KEY = "test-key";
        create = jest.spyOn(getClaudeClient().messages, "create");
    });
    afterEach(() => {
        create.mockRestore();
        if (keyOriginal === undefined) delete process.env.ANTHROPIC_API_KEY;
        else process.env.ANTHROPIC_API_KEY = keyOriginal;
    });

    it("chama a tool, devolve o resultado à Claude e soma o uso das duas chamadas", async () => {
        const blocos = [
            { type: "thinking", thinking: "", signature: "sig" },
            { type: "tool_use", id: "tu_1", name: "consultar_creditos", input: { curso: "CIC" } },
        ];
        create
            .mockResolvedValueOnce({ id: "msg_1", stop_reason: "tool_use", content: blocos, usage: usage(900, 40) })
            .mockResolvedValueOnce({
                id: "msg_2",
                stop_reason: "end_turn",
                content: [{ type: "text", text: "Faltam 40 créditos." }],
                usage: usage(1000, 30, { cache_read_input_tokens: 200 }),
            });

        const executar = jest.fn(async ({ curso }: { curso: string }) => `faltam 40 em ${curso}`);
        const agente = new Agent({
            name: "Teste",
            instructions: "Você é o Darcy.",
            model: new ClaudeAgentsModel("claude-haiku-5-5"),
            tools: [tool({
                name: "consultar_creditos",
                description: "Consulta créditos",
                parameters: z.object({ curso: z.string() }),
                execute: executar,
            })],
        });

        const resultado = await run(agente, "quantos créditos faltam?");

        expect(resultado.finalOutput).toBe("Faltam 40 créditos.");
        expect(executar).toHaveBeenCalledTimes(1);
        expect(executar.mock.calls[0][0]).toEqual({ curso: "CIC" });

        const [primeira, segunda] = create.mock.calls.map((c) => c[0]);
        expect(primeira).toMatchObject({
            model: "claude-haiku-5-5",
            cache_control: { type: "ephemeral" },
            system: [{ type: "text", text: "Você é o Darcy.", cache_control: { type: "ephemeral" } }],
        });
        expect(primeira.tools[0].cache_control).toEqual({ type: "ephemeral" });
        expect(primeira.tools.map((t: any) => t.name)).toEqual(["consultar_creditos"]);
        expect(segunda.messages.slice(-2)).toEqual([
            { role: "assistant", content: blocos },
            { role: "user", content: [{ type: "tool_result", tool_use_id: "tu_1", content: "faltam 40 em CIC" }] },
        ]);

        // O que vai ao ai_usage_log: entrada cobrável (900 + 1000 + 0,1 × 200 de
        // leitura de cache = 1920), saída e o total real das duas chamadas.
        expect(resultado.state.usage).toMatchObject({ requests: 2, inputTokens: 1920, outputTokens: 70, totalTokens: 2170 });
    });
});
