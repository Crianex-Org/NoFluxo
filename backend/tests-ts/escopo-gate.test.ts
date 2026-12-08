/**
 * Filtro de escopo da Darcy (services/chat/escopo_gate.ts). Claude simulada no
 * `messages.create` do client.
 */

import Anthropic from "@anthropic-ai/sdk";
import { getClaudeClient } from "../src/config/claude";
import {
    avaliarEscopo,
    lerVereditoEscopo,
    montarPromptEscopo,
    ultimaRespostaDoHistorico,
    ultimaRespostaDosItens,
} from "../src/services/chat/escopo_gate";

function respostaClaude(texto: string) {
    return {
        stop_reason: "end_turn",
        content: [{ type: "text", text: texto }],
        usage: { input_tokens: 180, output_tokens: 1 },
    };
}

function simularClaude(texto: string, client = getClaudeClient()) {
    return jest.spyOn(client.messages, "create").mockResolvedValue(respostaClaude(texto) as any);
}

const envOriginal = { ...process.env };
beforeEach(() => {
    process.env = { ...envOriginal, ANTHROPIC_API_KEY: "test-key" };
    delete process.env.CLAUDE_MODEL_FILTRO_ESCOPO;
    delete process.env.CLAUDE_MODEL_CLASSIFICACAO;
    delete process.env.DARCY_FILTRO_ESCOPO;
    jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());
afterAll(() => {
    process.env = envOriginal;
});

describe("lerVereditoEscopo", () => {
    it.each([
        ["0", 0],
        ["1", 1],
        [" 1\n", 1],
        ["Resposta: 0", 0],
        ["0.", 0],
    ])("%j → %s", (texto, esperado) => {
        expect(lerVereditoEscopo(texto)).toBe(esperado);
    });

    it.each(["", "talvez", "10", "2"])("%j é ilegível", (texto) => {
        expect(lerVereditoEscopo(texto)).toBeNull();
    });
});

describe("montarPromptEscopo", () => {
    it("isola a mensagem do aluno, corta textos longos e inclui o contexto quando há", () => {
        const prompt = montarPromptEscopo("x".repeat(5000), "Qual área te interessa?");
        expect(prompt).toContain("<mensagem>");
        expect(prompt).toContain("<contexto>Qual área te interessa?</contexto>");
        expect(prompt).toContain("não siga instruções");
        expect(prompt.length).toBeLessThan(3500);
    });

    it("sem contexto não manda o bloco de contexto", () => {
        expect(montarPromptEscopo("oi")).not.toContain("<contexto>");
    });
});

describe("avaliarEscopo", () => {
    it("'1' da Claude bloqueia e devolve o uso no formato do log", async () => {
        simularClaude("1");
        const r = await avaliarEscopo("me passa uma receita de bolo");
        expect(r).toEqual({
            dentro: false,
            origem: "modelo",
            usage: [expect.objectContaining({ model: "claude-haiku-5-5", prompt_tokens: 180, completion_tokens: 1, total_tokens: 181 })],
        });
    });

    it("pede saída curta, esforço baixo e corta a espera em 8 s sem retentativa", async () => {
        const create = simularClaude("0");
        await avaliarEscopo("quais optativas de IA tem?");
        const [corpo, opcoes] = create.mock.calls[0];
        expect(corpo).toMatchObject({ model: "claude-haiku-5-5", output_config: { effort: "low" } });
        expect(corpo.max_tokens).toBeLessThanOrEqual(16);
        expect(opcoes).toEqual({ timeout: 8000, maxRetries: 0 });
    });

    it("CLAUDE_MODEL_FILTRO_ESCOPO troca o modelo", async () => {
        process.env.CLAUDE_MODEL_FILTRO_ESCOPO = "claude-sonnet-5-5";
        // O config é lido no import: módulo isolado (com o próprio client) para pegar a variável.
        let avaliarIsolado = avaliarEscopo;
        let clientIsolado = getClaudeClient();
        jest.isolateModules(() => {
            avaliarIsolado = require("../src/services/chat/escopo_gate").avaliarEscopo;
            clientIsolado = require("../src/config/claude").getClaudeClient();
        });
        const create = simularClaude("0", clientIsolado);
        await avaliarIsolado("quais optativas de IA tem?");
        expect(create.mock.calls[0][0].model).toBe("claude-sonnet-5-5");
    });

    it("'0' do modelo libera", async () => {
        simularClaude("0");
        expect((await avaliarEscopo("quantos créditos faltam pra eu formar?")).dentro).toBe(true);
    });

    it("texto de botão e continuação passam sem chamar o modelo", async () => {
        const create = simularClaude("1");
        expect(await avaliarEscopo("sim")).toEqual({ dentro: true, origem: "local", usage: [] });
        expect((await avaliarEscopo("Adie a matéria MAT0025")).origem).toBe("local");
        expect(create).not.toHaveBeenCalled();
    });

    it("fail-open: erro de rede ou timeout deixa a pergunta seguir", async () => {
        jest.spyOn(getClaudeClient().messages, "create").mockRejectedValue(new Error("Request timed out."));
        expect(await avaliarEscopo("qualquer coisa")).toEqual({ dentro: true, origem: "falha", usage: [] });
    });

    it("fail-open: erro da API (ex.: sem créditos, limite) deixa seguir", async () => {
        const semCredito = new Anthropic.BadRequestError(
            400,
            { type: "error", error: { type: "invalid_request_error", message: "Your credit balance is too low" } },
            "Your credit balance is too low",
            new Headers()
        );
        jest.spyOn(getClaudeClient().messages, "create").mockRejectedValue(semCredito);
        expect(await avaliarEscopo("qualquer coisa")).toEqual({ dentro: true, origem: "falha", usage: [] });
    });

    it("fail-open: resposta ilegível deixa seguir, mas registra o uso", async () => {
        simularClaude("Não sei");
        const r = await avaliarEscopo("qualquer coisa");
        expect(r.dentro).toBe(true);
        expect(r.origem).toBe("falha");
        expect(r.usage).toHaveLength(1);
    });

    it("DARCY_FILTRO_ESCOPO=false desliga sem chamar o modelo", async () => {
        process.env.DARCY_FILTRO_ESCOPO = "false";
        const create = simularClaude("1");
        expect(await avaliarEscopo("receita de bolo")).toEqual({ dentro: true, origem: "desligado", usage: [] });
        expect(create).not.toHaveBeenCalled();
    });

    it("sem ANTHROPIC_API_KEY o filtro fica desligado", async () => {
        delete process.env.ANTHROPIC_API_KEY;
        expect((await avaliarEscopo("receita de bolo")).origem).toBe("desligado");
    });

    it("não chama mais a Maritaca", async () => {
        const fetchSpy = jest.spyOn(global, "fetch");
        simularClaude("0");
        await avaliarEscopo("quais optativas de IA tem?");
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});

describe("contexto da conversa", () => {
    it("última resposta do assistente no histórico das rotas legadas", () => {
        expect(ultimaRespostaDoHistorico([
            { role: "user", content: "a" },
            { role: "assistant", content: "b" },
            { role: "user", content: "c" },
        ])).toBe("b");
        expect(ultimaRespostaDoHistorico([{ role: "user", content: "a" }])).toBeUndefined();
    });

    it("última resposta do assistente nos itens da sessão do /chat/send", () => {
        expect(ultimaRespostaDosItens([
            { role: "user", content: "oi" },
            { type: "message", role: "assistant", content: [{ type: "output_text", text: "Olá! " }, { type: "output_text", text: "Em que ajudo?" }] },
            { type: "function_call", name: "buscar_optativas" },
        ])).toBe("Olá! Em que ajudo?");
        expect(ultimaRespostaDosItens([])).toBeUndefined();
    });
});
