/**
 * Ponte do loop de tools do planejador para a Messages API da Claude
 * (llm/claude_chat.ts): conversão das mensagens e tools no formato de Chat
 * Completions, requisição com cache de prompt e leitura da resposta.
 */

import { esforcoDoChat, getClaudeClient } from "../src/config/claude";
import {
    chamarClaudeChat,
    chamarClaudeTexto,
    paraMensagensClaude,
    paraToolsClaude,
} from "../src/services/llm/claude_chat";

const TOOL = {
    type: "function",
    function: {
        name: "consultar_informacoes_materia",
        description: "Ementa de uma matéria",
        parameters: { type: "object", properties: { codigo: { type: "string" } }, required: ["codigo"] },
    },
};

describe("paraMensagensClaude", () => {
    it("separa as instruções e converte o loop de tools", () => {
        const { system, messages } = paraMensagensClaude([
            { role: "system", content: "Você é a Darcy." },
            { role: "user", content: "ementa de MAT0026?" },
            {
                role: "assistant",
                content: "Vou consultar.",
                tool_calls: [
                    { id: "a", function: { name: "consultar_informacoes_materia", arguments: '{"codigo":"MAT0026"}' } },
                    { id: "b", function: { name: "consultar_turmas_materia", arguments: "não é json" } },
                ],
            },
            { role: "tool", tool_call_id: "a", content: '{"ementa":"Séries"}' },
            { role: "tool", tool_call_id: "b", content: "[]" },
            { role: "assistant", content: "A ementa é Séries." },
            { role: "system", content: "Contexto: Montador." },
        ]);

        expect(system).toBe("Você é a Darcy.\n\nContexto: Montador.");
        expect(messages).toEqual([
            { role: "user", content: "ementa de MAT0026?" },
            {
                role: "assistant",
                content: [
                    { type: "text", text: "Vou consultar." },
                    { type: "tool_use", id: "a", name: "consultar_informacoes_materia", input: { codigo: "MAT0026" } },
                    { type: "tool_use", id: "b", name: "consultar_turmas_materia", input: {} },
                ],
            },
            {
                role: "user",
                content: [
                    { type: "tool_result", tool_use_id: "a", content: '{"ementa":"Séries"}' },
                    { type: "tool_result", tool_use_id: "b", content: "[]" },
                ],
            },
            { role: "assistant", content: [{ type: "text", text: "A ementa é Séries." }] },
        ]);
    });

    it("usa os blocos crus da Claude quando o turno os trouxe", () => {
        const cru = [{ type: "thinking", thinking: "", signature: "s" }, { type: "tool_use", id: "a", name: "t", input: {} }];
        const { messages } = paraMensagensClaude([
            { role: "user", content: "oi" },
            { role: "assistant", content: null, provider_content: cru, tool_calls: [{ id: "a", function: { name: "t", arguments: "{}" } }] },
        ]);
        expect(messages[1]).toEqual({ role: "assistant", content: cru });
    });
});

describe("paraToolsClaude", () => {
    it("leva nome, descrição e schema; tool sem schema recebe objeto vazio", () => {
        expect(paraToolsClaude([TOOL, { function: { name: "sem_args" } }])).toEqual([
            { name: "consultar_informacoes_materia", description: "Ementa de uma matéria", input_schema: TOOL.function.parameters },
            { name: "sem_args", description: "", input_schema: { type: "object", properties: {} } },
        ]);
    });
});

describe("chamadas à API", () => {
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

    it("chat: pede cache nos três pontos e devolve tool_calls com os blocos crus", async () => {
        const blocos = [{ type: "tool_use", id: "tu_1", name: "consultar_informacoes_materia", input: { codigo: "MAT0026" } }];
        create.mockResolvedValue({
            stop_reason: "tool_use",
            content: blocos,
            usage: { input_tokens: 50, output_tokens: 30, cache_creation_input_tokens: 4000, cache_read_input_tokens: 0 },
        });
        const usos: unknown[] = [];

        const r = await chamarClaudeChat({
            model: "claude-haiku-5-5",
            messages: [{ role: "system", content: "Você é a Darcy." }, { role: "user", content: "ementa de MAT0026?" }],
            tools: [TOOL],
            onUsage: (u) => usos.push(u),
        });

        const req = create.mock.calls[0][0];
        expect(req).toMatchObject({
            model: "claude-haiku-5-5",
            cache_control: { type: "ephemeral" },
            system: [{ type: "text", text: "Você é a Darcy.", cache_control: { type: "ephemeral" } }],
            messages: [{ role: "user", content: "ementa de MAT0026?" }],
        });
        expect(req.tools[req.tools.length - 1].cache_control).toEqual({ type: "ephemeral" });
        expect(r).toEqual({
            role: "assistant",
            content: null,
            tool_calls: [{ id: "tu_1", function: { name: "consultar_informacoes_materia", arguments: '{"codigo":"MAT0026"}' } }],
            provider_content: blocos,
        });
        // 50 + 1,25 × 4000 gravados no cache = 5050 de entrada cobrável.
        expect(usos).toEqual([{
            model: "claude-haiku-5-5", prompt_tokens: 5050, completion_tokens: 30, total_tokens: 4080,
            cache_read_tokens: 0, cache_creation_tokens: 4000,
        }]);
    });

    it("chat: effort vem de CLAUDE_EFFORT_CHAT (padrão low; inválido cai no padrão)", async () => {
        const original = process.env.CLAUDE_EFFORT_CHAT;
        create.mockResolvedValue({ stop_reason: "end_turn", content: [{ type: "text", text: "ok" }], usage: { input_tokens: 1, output_tokens: 1 } });
        const chamar = () => chamarClaudeChat({ model: "claude-haiku-5-5", messages: [{ role: "user", content: "oi" }], tools: [TOOL], onUsage: () => undefined });
        try {
            delete process.env.CLAUDE_EFFORT_CHAT;
            await chamar();
            process.env.CLAUDE_EFFORT_CHAT = "Medium";
            await chamar();
            process.env.CLAUDE_EFFORT_CHAT = "max";
            await chamar();
            expect(create.mock.calls.map((c) => c[0].output_config.effort)).toEqual(["low", "medium", "low"]);
            expect(esforcoDoChat()).toBe("low");
        } finally {
            if (original === undefined) delete process.env.CLAUDE_EFFORT_CHAT;
            else process.env.CLAUDE_EFFORT_CHAT = original;
        }
    });

    it("chat: resposta final vira texto; recusa vira a frase padrão", async () => {
        create.mockResolvedValueOnce({
            stop_reason: "end_turn",
            content: [{ type: "thinking", thinking: "" }, { type: "text", text: " Olá! " }],
            usage: { input_tokens: 10, output_tokens: 5 },
        });
        create.mockResolvedValueOnce({ stop_reason: "refusal", content: [], usage: { input_tokens: 10, output_tokens: 0 } });
        const base = { model: "m", messages: [{ role: "user", content: "oi" }], tools: [], onUsage: () => undefined };

        expect(await chamarClaudeChat(base)).toEqual({ role: "assistant", content: "Olá!" });
        expect(create.mock.calls[0][0]).not.toHaveProperty("tools");
        expect((await chamarClaudeChat(base)).content).toMatch(/planejamento acadêmico/);
    });

    it("texto (classificação): devolve só o texto e o uso", async () => {
        create.mockResolvedValue({
            stop_reason: "end_turn",
            content: [{ type: "thinking", thinking: "" }, { type: "text", text: "MAT0026|9|Abstrata." }],
            usage: { input_tokens: 700, output_tokens: 90 },
        });
        const r = await chamarClaudeTexto({ model: "claude-haiku-5-5", prompt: "Avalie", maxTokens: 4000 });
        expect(r.texto).toBe("MAT0026|9|Abstrata.");
        expect(r.usage).toMatchObject({ model: "claude-haiku-5-5", prompt_tokens: 700, completion_tokens: 90, total_tokens: 790 });
        expect(create.mock.calls[0][0]).toMatchObject({ max_tokens: 4000, messages: [{ role: "user", content: "Avalie" }] });
    });
});
