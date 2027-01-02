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
const TURMA_ATUAL = { id_turmas: 10, id_materia: 1, turma: "01", docente: "X", horario: "35M12", local: "ICC", vagas_ofertadas: 60, vagas_ocupadas: 50, ano_periodo: "2026.2" };
let turmas: any[] = [TURMA_ATUAL];

// Período letivo de referência fixo (o serviço real lê calendario_academico).
jest.mock("../src/services/periodo_letivo.service", () => {
    const real = jest.requireActual("../src/services/periodo_letivo.service");
    return {
        ...real,
        obterPeriodoLetivo: async () => {
            const periodo = "2026.2";
            return { periodo, proximo: real.proximoPeriodo(periodo), emAulas: true, dataInicio: null, dataFim: null, fonte: "calendario" };
        },
    };
});

// Coluna ausente na linha do teste = default do banco (users/cursos/matrizes/materias: 'unb').
const mockValorDaColuna = (r: Record<string, any>, c: string) => (c === "universidade" ? r[c] ?? "unb" : r[c]);

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            rpc: async () => ({ data: "2026.2", error: null }),
            from: (tabela: string) => ({
                select: () => {
                    let linhas: any[] = tabela === "materias" ? [...materias] : [...turmas];
                    let unico = false;
                    const b: any = {
                        eq: (c: string, v: unknown) => { linhas = linhas.filter((l) => mockValorDaColuna(l, c) === v); return b; },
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

beforeEach(() => { falharMaterias = false; turmas = [TURMA_ATUAL]; });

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

// O scraping coleta o período vigente e o seguinte: no Plano de Formatura o "próximo
// semestre" é o seguinte, e o Darcy dizia não ter a oferta dele com ela no banco.
describe("consultar_turmas_materia — período vigente e seguinte", () => {
    const TURMA_PROXIMO = { ...TURMA_ATUAL, id_turmas: 11, turma: "02", horario: "24T23", ano_periodo: "2027.1" };

    it("sem período pedido, traz as turmas do vigente e do seguinte, cada uma com o seu período", async () => {
        turmas = [TURMA_ATUAL, TURMA_PROXIMO];
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004" }));
        expect(r.turmas_recentes).toHaveLength(2);
        expect(r.turmas_recentes[0]).toContain("|2026.2|");
        expect(r.turmas_recentes[1]).toContain("|2027.1|");
        expect(r.periodo).toBe("2026.2 e 2027.1");
        expect(r.periodo_atual).toBe("2026.2");
        expect(r.oferta_publicada).toEqual({ "2026.2": true, "2027.1": true });
        expect(r.aviso).toBeUndefined();
    });

    it("com periodo, traz só as turmas daquele período", async () => {
        turmas = [TURMA_ATUAL, TURMA_PROXIMO];
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004", periodo: "2027.1" }));
        expect(r.turmas_recentes).toHaveLength(1);
        expect(r.turmas_recentes[0]).toMatch(/^\[TURMA\|02\|.*\|2027\.1\|/);
        expect(r.oferta_publicada).toEqual({ "2027.1": true });
    });

    it("oferta do seguinte não publicada: oferta_publicada false para ele", async () => {
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004" }));
        expect(r.oferta_publicada).toEqual({ "2026.2": true, "2027.1": false });
    });

    it("sem turma e com o seguinte não publicado: a mensagem diz que a oferta ainda não saiu", async () => {
        turmas = [{ ...TURMA_ATUAL, id_materia: 99 }];
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004" }));
        expect(r.mensagem).toBe(
            "Não encontrei turmas de CIC0004 - ALGORITMOS em 2026.2 nem em 2027.1. A oferta de 2027.1 ainda não foi publicada no SIGAA."
        );
    });

    it("seguinte publicado, mas sem turma da matéria: sem_turmas com a oferta marcada como publicada", async () => {
        turmas = [TURMA_ATUAL, { ...TURMA_PROXIMO, id_materia: 99 }];
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004", periodo: "2027.1" }));
        expect(r).toMatchObject({ situacao: "sem_turmas", oferta_publicada: { "2027.1": true } });
        expect(r.mensagem).toBe("Não encontrei turmas de CIC0004 - ALGORITMOS em 2027.1.");
    });

    it("sem turma no vigente nem no seguinte: turmas antigas só como referência, com aviso", async () => {
        turmas = [{ ...TURMA_ATUAL, ano_periodo: "2025.1" }];
        const r = JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004" }));
        expect(r.turmas_recentes[0]).toContain("|2025.1|");
        expect(r.aviso).toMatch(/períodos anteriores/);
    });

    it("período em formato inválido: erro_de_uso", async () => {
        expect(JSON.parse(await consultarTurmasMateria({ codigo: "CIC0004", periodo: "próximo" })).erro_de_uso).toMatch(/AAAA\.N/);
    });

    it("o lote repassa o periodo para cada matéria", async () => {
        turmas = [TURMA_ATUAL, TURMA_PROXIMO];
        const { consultarTurmasMateriaTool } = await import("../src/services/agente/tools/materia_tools");
        const { criarContextoLeve } = await import("../src/services/agente/context");
        const r = await consultarTurmasMateriaTool.execute({ codigos: ["CIC0004"], periodo: "2027.1" }, criarContextoLeve());
        const { resultados } = JSON.parse(r.resultado);
        expect(resultados[0].turmas_recentes).toHaveLength(1);
        expect(resultados[0].turmas_recentes[0]).toContain("|2027.1|");
    });

    it("proximoPeriodo: AAAA.1 → AAAA.2 → (AAAA+1).1", async () => {
        const { proximoPeriodo } = await import("../src/services/periodo_letivo.service");
        expect(proximoPeriodo("2026.1")).toBe("2026.2");
        expect(proximoPeriodo("2026.2")).toBe("2027.1");
    });
});
