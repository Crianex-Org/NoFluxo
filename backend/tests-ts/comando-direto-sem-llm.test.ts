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
import { responderAtalhoTurmas, textoTurmasParaAluno } from "../src/services/chat/atalhos";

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

// "/turmas FGA0053" respondia "Aqui estão as turmas que encontrei para …:" seguido de
// nada: o atalho do /chat/send ignorava a `situacao` sem_turmas da tool.
describe("texto do /turmas quando não há turma", () => {
    const SEM_TURMAS = {
        situacao: "sem_turmas",
        codigo: "FGA0053",
        nome_materia: "TÓPICOS ESPECIAIS EM PROGRAMAÇÃO",
        oferta_publicada: { "2026.2": true, "2027.1": false },
        mensagem:
            "Não encontrei turmas de FGA0053 - TÓPICOS ESPECIAIS EM PROGRAMAÇÃO em 2026.2 nem em 2027.1. A oferta de 2027.1 ainda não foi publicada no SIGAA.",
    };

    it("atalho do /chat/send diz que não encontrou, sem lista vazia", async () => {
        mockConsultarTurmas.mockResolvedValue(JSON.stringify(SEM_TURMAS));
        const texto = await responderAtalhoTurmas("FGA0053", "unb");
        expect(texto).toBe(SEM_TURMAS.mensagem);
        expect(texto).not.toMatch(/Aqui estão as turmas/);
    });

    it("loop legado do planejador usa o mesmo texto", async () => {
        mockConsultarTurmas.mockResolvedValue(JSON.stringify(SEM_TURMAS));
        const r = await new PlanejadorAgenteService(jest.fn()).conversar([{ role: "user", content: "/turmas FGA0053" }], ctx);
        expect(r.reply).toBe(SEM_TURMAS.mensagem);
    });

    it("lista vazia sem situacao também vira 'não encontrei'", () => {
        expect(textoTurmasParaAluno({ codigo: "FGA0053", nome_materia: "X", turmas_recentes: [] })).toMatch(/^Não encontrei turmas/);
    });

    it("matéria inexistente, código inválido e falha do banco passam a mensagem adiante", () => {
        expect(textoTurmasParaAluno({ situacao: "materia_inexistente", mensagem: "Não existe matéria com o código ZZZ9999." })).toBe(
            "Não existe matéria com o código ZZZ9999."
        );
        expect(textoTurmasParaAluno({ erro_de_uso: "Período inválido" })).toBe("Período inválido");
        expect(textoTurmasParaAluno({ erro: "Falha ao consultar" })).toBe("Falha ao consultar");
    });

    it("com turmas, lista os cards; turmas antigas vêm identificadas como referência", () => {
        const base = { codigo: "MAT0025", nome_materia: "CALCULO 1", turmas_recentes: ["[TURMA|01|...]"] };
        expect(textoTurmasParaAluno({ ...base, periodo: "2026.2" })).toBe(
            "Aqui estão as turmas que encontrei para **MAT0025 - CALCULO 1** (2026.2):\n\n[TURMA|01|...]"
        );
        const antigas = textoTurmasParaAluno({ ...base, periodo: "2025.1", aviso: "Sem turma em 2026.2 nem em 2027.1." });
        expect(antigas).toMatch(/^Não encontrei turmas de \*\*MAT0025 - CALCULO 1\*\* no período atual nem no próximo/);
        expect(antigas).toContain("só como referência");
        expect(antigas).toContain("[TURMA|01|...]");
    });
});
