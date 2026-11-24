/**
 * Contrato do resultado das tools (agente/tool_registry.ts) em
 * consultar_turmas_materia: matéria inexistente e matéria sem turma são
 * `situacao` (resposta), falha do banco é `erro`. Até 24/11/2026 os três
 * vinham como `erro`, e ~63% das chamadas apareciam como erro no dashboard.
 */

let falharMaterias = false;
const materias = [
    { id_materia: 1, codigo_materia: "CIC0004", nome_materia: "ALGORITMOS" },
    { id_materia: 2, codigo_materia: "DEG0200", nome_materia: "ATIVIDADE COMPLEMENTAR" },
];
const turmas = [{ id_materia: 1, turma: "01", docente: "X", horario: "35M12", local: "ICC", vagas_ofertadas: 60, vagas_ocupadas: 50, ano_periodo: "2026.2" }];

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            rpc: async () => ({ data: "2026.2", error: null }),
            from: (tabela: string) => ({
                select: () => {
                    let linhas: any[] = tabela === "materias" ? [...materias] : [...turmas];
                    let unico = false;
                    const b: any = {
                        eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => l[c] === v); return b; },
                        order: () => b,
                        limit: () => b,
                        maybeSingle: () => { unico = true; return b; },
                        then: (resolve: (v: any) => any) => {
                            if (tabela === "materias" && falharMaterias) return resolve({ data: null, error: { message: "timeout" } });
                            return resolve({ data: unico ? linhas[0] ?? null : linhas, error: null });
                        },
                    };
                    return b;
                },
            }),
        }),
    },
}));

import { consultarTurmasMateria } from "../src/services/agente/tools/materia_tools";
import { classificarResultadoTool } from "../src/utils/ai_usage_logger";

beforeEach(() => { falharMaterias = false; });

describe("consultar_turmas_materia — contrato erro x situacao", () => {
    it("com turma: blocos [TURMA]", async () => {
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "cic0004" }));
        expect(r.turmas_recentes[0]).toMatch(/^\[TURMA\|01\|/);
    });

    it("sem turma: situacao sem_turmas (conta como vazio, não erro)", async () => {
        const texto = await consultarTurmasMateria({ codigo: "DEG0200" });
        expect(JSON.parse(texto)).toMatchObject({ situacao: "sem_turmas", codigo: "DEG0200" });
        expect(classificarResultadoTool(texto)).toEqual({ vazio: true, erro: false });
    });

    it("código inexistente: situacao materia_inexistente", async () => {
        expect(JSON.parse(await consultarTurmasMateria({ codigo: "ZZZ9999" })).situacao).toBe("materia_inexistente");
    });

    it("falha do banco: erro (não é confundida com matéria inexistente)", async () => {
        falharMaterias = true;
        const texto = await consultarTurmasMateria({ codigo: "CIC0004" });
        expect(JSON.parse(texto).erro).toMatch(/Falha/);
        expect(classificarResultadoTool(texto).erro).toBe(true);
    });

    it("sem código: erro_de_uso", async () => {
        expect(JSON.parse(await consultarTurmasMateria({})).erro_de_uso).toBeDefined();
    });
});

describe("consultar_turmas_materia — lote", () => {
    it("vários códigos numa chamada só, cada um com o seu resultado", async () => {
        const { consultarTurmasMateriaTool } = await import("../src/services/agente/tools/materia_tools");
        const { criarContextoLeve } = await import("../src/services/agente/context");
        const r = await consultarTurmasMateriaTool.execute({ codigos: ["CIC0004", "deg0200", "CIC0004", 7] }, criarContextoLeve());
        const { resultados } = JSON.parse(r.resultado);
        expect(resultados).toHaveLength(2);
        expect(resultados[0].turmas_recentes).toHaveLength(1);
        expect(resultados[1].situacao).toBe("sem_turmas");
    });
});

describe("medirTool", () => {
    it("anota a chamada na lista do contexto da pergunta, inclusive quando lança", async () => {
        const { executarComContextoIA, medirTool } = await import("../src/utils/ai_usage_logger");
        const toolCalls: any[] = [];
        await executarComContextoIA({ perguntaId: "p1", toolCalls }, async () => {
            await medirTool("buscar_optativas", async () => '{"materias":[]}');
            await expect(medirTool("consultar_integralizacao", async () => { throw new Error("x"); })).rejects.toThrow("x");
        });
        expect(toolCalls).toMatchObject([
            { tool: "buscar_optativas", vazio: true, erro: false },
            { tool: "consultar_integralizacao", erro: true },
        ]);
        // Fora de contexto: só executa.
        expect(await medirTool("t", async () => "ok")).toBe("ok");
    });
});
