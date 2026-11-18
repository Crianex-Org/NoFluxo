/**
 * Filtro de escopo da Darcy (services/chat/escopo_gate.ts). Maritaca simulada
 * no fetch.
 */

import {
    avaliarEscopo,
    lerVereditoEscopo,
    montarPromptEscopo,
    ultimaRespostaDoHistorico,
    ultimaRespostaDosItens,
} from "../src/services/chat/escopo_gate";

function simularMaritaca(texto: string, status = 200) {
    return jest.spyOn(global, "fetch").mockResolvedValue({
        ok: status < 400,
        status,
        text: async () => "erro",
        json: async () => ({
            choices: [{ message: { content: texto } }],
            usage: { prompt_tokens: 180, completion_tokens: 1, total_tokens: 0 },
        }),
    } as any);
}

const corpoEnviado = (fetchMock: jest.SpyInstance) => JSON.parse(fetchMock.mock.calls[0][1].body);

const envOriginal = { ...process.env };
beforeEach(() => {
    process.env = { ...envOriginal, MARITACA_API_KEY: "test-key" };
    delete process.env.MARITACA_MODEL_FILTRO_ESCOPO;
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
    it("'1' do s5-free bloqueia e devolve o uso (total recalculado)", async () => {
        const fetchMock = simularMaritaca("1");
        const r = await avaliarEscopo("me passa uma receita de bolo");
        expect(r).toEqual({
            dentro: false,
            origem: "modelo",
            usage: [{ model: "s5-free", prompt_tokens: 180, completion_tokens: 1, total_tokens: 181 }],
        });
        expect(fetchMock.mock.calls[0][0]).toBe("https://chat.maritaca.ai/api/chat/completions");
        expect((fetchMock.mock.calls[0][1] as any).headers.Authorization).toBe("Bearer test-key");
    });

    it("pede o S5 sem raciocínio e com saída curta", async () => {
        const fetchMock = simularMaritaca("0");
        await avaliarEscopo("quais optativas de IA tem?");
        expect(corpoEnviado(fetchMock)).toMatchObject({ model: "s5-free", reasoning_effort: "none" });
        // O s5-free recusa temperature != 1 com reasoning_effort none (HTTP 400).
        expect(corpoEnviado(fetchMock)).not.toHaveProperty("temperature");
        expect(corpoEnviado(fetchMock).max_tokens).toBeLessThanOrEqual(16);
    });

    it("MARITACA_MODEL_FILTRO_ESCOPO troca o modelo", async () => {
        process.env.MARITACA_MODEL_FILTRO_ESCOPO = "s5-nano";
        // O config é lido no import: módulo isolado para pegar a variável.
        let avaliarIsolado = avaliarEscopo;
        jest.isolateModules(() => {
            avaliarIsolado = require("../src/services/chat/escopo_gate").avaliarEscopo;
        });
        const fetchMock = simularMaritaca("0");
        await avaliarIsolado("quais optativas de IA tem?");
        expect(corpoEnviado(fetchMock).model).toBe("s5-nano");
    });

    it("'0' do modelo libera", async () => {
        simularMaritaca("0");
        expect((await avaliarEscopo("quantos créditos faltam pra eu formar?")).dentro).toBe(true);
    });

    it("texto de botão e continuação passam sem chamar o modelo", async () => {
        const fetchMock = simularMaritaca("1");
        expect(await avaliarEscopo("sim")).toEqual({ dentro: true, origem: "local", usage: [] });
        expect((await avaliarEscopo("Adie a matéria MAT0025")).origem).toBe("local");
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("fail-open: erro de rede ou timeout deixa a pergunta seguir", async () => {
        jest.spyOn(global, "fetch").mockRejectedValue(new Error("The operation was aborted due to timeout"));
        expect(await avaliarEscopo("qualquer coisa")).toEqual({ dentro: true, origem: "falha", usage: [] });
    });

    it("fail-open: HTTP de erro (ex.: 403 sem créditos, 429 do limite do s5-free) deixa seguir", async () => {
        simularMaritaca("1", 429);
        expect(await avaliarEscopo("qualquer coisa")).toEqual({ dentro: true, origem: "falha", usage: [] });
    });

    it("fail-open: resposta ilegível deixa seguir, mas registra o uso", async () => {
        simularMaritaca("Não sei");
        const r = await avaliarEscopo("qualquer coisa");
        expect(r.dentro).toBe(true);
        expect(r.origem).toBe("falha");
        expect(r.usage).toHaveLength(1);
    });

    it("DARCY_FILTRO_ESCOPO=false desliga sem chamar o modelo", async () => {
        process.env.DARCY_FILTRO_ESCOPO = "false";
        const fetchMock = simularMaritaca("1");
        expect(await avaliarEscopo("receita de bolo")).toEqual({ dentro: true, origem: "desligado", usage: [] });
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("sem MARITACA_API_KEY o filtro fica desligado", async () => {
        delete process.env.MARITACA_API_KEY;
        expect((await avaliarEscopo("receita de bolo")).origem).toBe("desligado");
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
