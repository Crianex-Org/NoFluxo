/**
 * Comando direto `/turmas COD` responde do banco, sem LLM.
 *
 * Dado de produção (29/09/2026): 204 linhas de planejamento-chat em setembro
 * com model='desconhecido', 0 tokens e ~960ms — eram cliques em "Ver turmas de"
 * (starter do Plano de Formatura) que passavam pelo atalho sem LLM e mesmo
 * assim viravam "uso de IA". Agora o resultado vem marcado com `semLlm` e os
 * controllers não logam nem gastam cota (ver darcy-login-cota.test.ts).
 */

var mockConsultarTurmas = jest.fn();
jest.mock("../src/services/agente/tools/materia_tools", () => ({
    ...jest.requireActual("../src/services/agente/tools/materia_tools"),
    consultarTurmasMateria: (...a: unknown[]) => mockConsultarTurmas(...a),
}));

import {
    ehComandoDireto,
    PlanejadorAgenteService,
    type AgenteContexto,
} from "../src/services/planejador_agente.service";

const ctx = { restricoes: { adiar: [] } } as unknown as AgenteContexto;

describe("ehComandoDireto", () => {
    it.each([
        ["/turmas MAT0025", true],
        ["  /TURMAS mat0025", true],
        ["quais as turmas de MAT0025?", false],
        ["/turmas", false],
    ])("%s → %s", (texto, esperado) => {
        expect(ehComandoDireto([{ role: "user", content: texto }])).toBe(esperado);
    });

    it("olha só a última mensagem do aluno", () => {
        expect(
            ehComandoDireto([
                { role: "user", content: "/turmas MAT0025" },
                { role: "assistant", content: "..." },
                { role: "user", content: "e as optativas?" },
            ])
        ).toBe(false);
    });
});

describe("PlanejadorAgenteService.conversar com /turmas", () => {
    it("responde sem chamar o LLM e marca semLlm", async () => {
        mockConsultarTurmas.mockResolvedValue(
            JSON.stringify({ codigo: "MAT0025", nome_materia: "CALCULO 1", turmas_recentes: ["[TURMA|01|...]"] })
        );
        const llm = jest.fn();
        const r = await new PlanejadorAgenteService(llm).conversar([{ role: "user", content: "/turmas MAT0025" }], ctx);

        expect(llm).not.toHaveBeenCalled();
        expect(r.semLlm).toBe(true);
        expect(r.usage).toEqual([]);
    });

    it("pergunta normal chama o LLM e não é semLlm", async () => {
        const llm = jest.fn().mockResolvedValue({ role: "assistant", content: "oi" });
        const r = await new PlanejadorAgenteService(llm).conversar([{ role: "user", content: "oi" }], ctx);
        expect(llm).toHaveBeenCalledTimes(1);
        expect(r.semLlm).toBeFalsy();
    });
});

describe("resposta da Claude", () => {
    let create: jest.SpyInstance;
    afterEach(() => {
        create?.mockRestore();
        delete process.env.ANTHROPIC_API_KEY;
    });

    it("registra a chamada com o modelo e os tokens cobrados", async () => {
        process.env.ANTHROPIC_API_KEY = "fake";
        const { getClaudeClient } = await import("../src/config/claude");
        create = jest.spyOn(getClaudeClient().messages, "create").mockResolvedValue({
            stop_reason: "end_turn",
            content: [{ type: "text", text: "oi" }],
            usage: { input_tokens: 12, output_tokens: 3 },
        } as never);

        const r = await new PlanejadorAgenteService().conversar([{ role: "user", content: "oi" }], ctx);
        expect(r.reply).toBe("oi");
        expect(r.usage).toEqual([{ model: "claude-haiku-5-5", prompt_tokens: 12, completion_tokens: 3, total_tokens: 15, cache_read_tokens: 0, cache_creation_tokens: 0 }]);
    });
});
