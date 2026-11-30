/**
 * Fase 2a do plano 2026-11-23_darcy-respostas-diretas: o que as tools devolveram
 * num turno volta ao modelo no turno seguinte (agente/fatos.ts).
 *
 * Caso real (23/11/2026): no 2º turno ("adiciona a primeira") a Darcy dizia
 * "preciso corrigir minha resposta anterior: não tinha consultado o sistema" —
 * o histórico do cliente só tinha o texto, sem sinal das consultas.
 */

import { PlanejadorAgenteService, type AgenteContexto, type LlmMessage } from "../src/services/planejador_agente.service";
import {
    blocoDeFatos,
    limitarFatos,
    mensagemDoCliente,
    removerBlocoDeFatos,
    resumirResultadoTool,
    validarFatos,
} from "../src/services/agente/fatos";
import type { MateriaInput } from "../src/types/planejamento";

function mat(codigo: string, nivel: number): MateriaInput {
    return { codigo, nome: `Matéria ${codigo}`, creditos: 4, nivel, obrigatoria: true, tipo_natureza: 0, carga_horaria: 60, preRequisitos: null, coRequisitos: null };
}

function ctxBase(): AgenteContexto {
    return {
        materias: [mat("AAA0001", 1), mat("BBB0002", 1)],
        cargaHorariaIntegralizada: { total: 600, obrigatoria: 600, optativa: 0, complementar: 0 },
        exigidaMatriz: { total: 2400, obrigatoria: 2000, optativa: 400, complementar: 0 },
        fluxogramaAtual: null,
        idUser: "1",
        idCurso: "1",
        numeroPeriodo: 3,
        preferencias: { limiteCreditos: 24, objetivo: "equilibrado", trabalha: false },
        restricoes: { adiar: [], priorizar: [], limitesPersonalizados: {}, adicionar: [], adicionarEm: {} },
        codigosComOferta: new Set(),
    };
}

describe("fatos — funções puras", () => {
    it("resume tirando campos pesados e corta no limite", () => {
        const f = resumirResultadoTool("consultar_turmas_materia", { codigo: "MAT0026" }, JSON.stringify({
            codigo: "MAT0026", instrucao_llm: "COPIE E COLE".repeat(50), turmas_recentes: ["[TURMA|01|...]"],
        }));
        expect(f.tool).toBe("consultar_turmas_materia");
        expect(f.args).toBe('{"codigo":"MAT0026"}');
        expect(f.resumo).not.toContain("COPIE");
        expect(f.resumo).toContain("MAT0026");
        const cortado = resumirResultadoTool("x", {}, "a".repeat(5000)).resumo;
        expect(cortado.length).toBeLessThanOrEqual(900);
        expect(cortado.endsWith("(resumo cortado)")).toBe(true);
    });

    it("itens de matéria ficam só com o que a resposta cita (e cabem todos)", () => {
        const optativas = Array.from({ length: 6 }, (_, i) => ({
            codigo: `CIC028${i}`, nome: `OPTATIVA ${i}`, similaridade: 0.8, carga_horaria: 60,
            departamento: "DEPTO CIÊNCIAS DA COMPUTAÇÃO", tem_turma_no_periodo: i === 0,
        }));
        const f = resumirResultadoTool("buscar_materias_unb", {}, JSON.stringify({ matriz_considerada: true, optativas_do_curso: optativas }));
        expect(f.resumo).not.toContain("similaridade");
        expect(f.resumo).not.toContain("(resumo cortado)");
        expect(JSON.parse(f.resumo).optativas_do_curso[5]).toEqual({ codigo: "CIC0285", nome: "OPTATIVA 5", tem_turma_no_periodo: false });
    });

    it("limita o total e valida o que vem do cliente", () => {
        const grande = { tool: "t", resumo: "r".repeat(900) };
        expect(limitarFatos(Array(10).fill(grande)).length).toBe(2);
        expect(validarFatos("lixo")).toBeUndefined();
        expect(validarFatos([{ tool: 1, resumo: "x" }, { tool: "ok", resumo: "y", extra: "ignorado" }]))
            .toEqual([{ tool: "ok", resumo: "y" }]);
    });

    it("fatos só são aceitos em mensagem do assistente", () => {
        const fatos = [{ tool: "t", resumo: "r" }];
        expect(mensagemDoCliente({ role: "user", content: "oi", fatos })).toEqual({ role: "user", content: "oi" });
        expect(mensagemDoCliente({ role: "assistant", content: "ok", fatos })).toEqual({ role: "assistant", content: "ok", fatos });
    });

    it("remove o bloco se o modelo o imitar na resposta", () => {
        const bloco = blocoDeFatos([{ tool: "t", resumo: "r" }]);
        expect(removerBlocoDeFatos(`Resposta.\n\n${bloco}`)).toBe("Resposta.");
        expect(removerBlocoDeFatos("Sem bloco.")).toBe("Sem bloco.");
    });
});

describe("fatos — loop do planejador", () => {
    it("devolve os fatos do turno e os reapresenta ao modelo no turno seguinte", async () => {
        const respostas: LlmMessage[] = [
            { role: "assistant", content: null, tool_calls: [{ id: "c1", function: { name: "consultar_plano", arguments: "{}" } }] },
            { role: "assistant", content: "Você forma em 2027." },
        ];
        let i = 0;
        const turno1 = await new PlanejadorAgenteService(async () => respostas[i++]).conversar(
            [{ role: "user", content: "quando eu formo?" }],
            ctxBase()
        );
        expect(turno1.fatos).toHaveLength(1);
        expect(turno1.fatos![0].tool).toBe("consultar_plano");

        const enviadas: any[][] = [];
        await new PlanejadorAgenteService(async (msgs) => {
            enviadas.push(msgs);
            return { role: "assistant", content: "Isso mesmo." };
        }).conversar(
            [
                { role: "user", content: "quando eu formo?" },
                { role: "assistant", content: turno1.reply, fatos: turno1.fatos },
                { role: "user", content: "tem certeza?" },
            ],
            ctxBase()
        );
        const anterior = enviadas[0].find((m) => m.role === "assistant");
        expect(anterior.content).toContain("Você forma em 2027.");
        expect(anterior.content).toContain("[Consultas feitas para esta resposta:");
        expect(anterior.content).toContain("consultar_plano");
    });

    it("resposta sem tool não ganha fatos", async () => {
        const r = await new PlanejadorAgenteService(async () => ({ role: "assistant", content: "Oi!" })).conversar(
            [{ role: "user", content: "oi" }],
            ctxBase()
        );
        expect(r.fatos).toBeUndefined();
    });
});
