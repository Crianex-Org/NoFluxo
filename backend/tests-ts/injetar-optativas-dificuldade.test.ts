/**
 * Optativas adicionadas pelo chat fora da matriz entram no pool com a
 * dificuldade que já está salva em `materias`. Sem isso o lazy load de
 * dificuldade (montarDadosPlano) chamava o LLM de novo a cada mensagem do chat.
 */

const selects: string[] = [];

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (tabela: string) => ({
                select: (cols: string) => {
                    selects.push(`${tabela}:${cols}`);
                    const consulta = {
                        eq: () => consulta,
                        in: async () => {
                            if (tabela === "materias") {
                                const comDificuldade = cols.includes("dificuldade_estimada");
                                return {
                                    data: [
                                        {
                                            id_materia: 10,
                                            codigo_materia: "FGA0264",
                                            nome_materia: "COMPUTAÇÃO GRÁFICA",
                                            carga_horaria: 60,
                                            ...(comDificuldade ? { dificuldade_estimada: 6, motivo_dificuldade: "avaliada" } : {}),
                                        },
                                        { id_materia: 11, codigo_materia: "DIN0035", nome_materia: "DESIGN", carga_horaria: 30 },
                                    ],
                                    error: null,
                                };
                            }
                            return { data: [], error: null };
                        },
                    };
                    return consulta;
                },
            }),
        }),
    },
}));

import { injetarOptativasAdicionadas } from "../src/controllers/PlanejamentoController";
import type { MateriaInput } from "../src/types/planejamento";

describe("injetarOptativasAdicionadas", () => {
    it("traz a dificuldade salva, e só a que não tem continua sem", async () => {
        const pool: MateriaInput[] = [];
        await injetarOptativasAdicionadas(pool, ["fga0264", "DIN0035"], "unb");

        const fga = pool.find((m) => m.codigo === "FGA0264");
        const din = pool.find((m) => m.codigo === "DIN0035");
        expect(fga?.dificuldadeEstimada).toBe(6);
        expect(fga?.motivoDificuldade).toBe("avaliada");
        // Sem valor no banco: o lazy load ainda deve avaliá-la (uma vez, e salvar).
        expect(din?.dificuldadeEstimada).toBeUndefined();
        expect(selects.some((s) => s.startsWith("materias:") && s.includes("dificuldade_estimada"))).toBe(true);
    });
});
