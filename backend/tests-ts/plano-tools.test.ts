/**
 * Testes unitários das tools que consultam, simulam e mutam o plano de formatura
 * (`backend/src/services/agente/tools/plano_tools.ts`).
 *
 * Foco: validação de argumentos, efeitos em `ctx.preferencias` / `ctx.restricoes`
 * e ausência de efeito colateral na simulação — sem testar o algoritmo de alocação.
 */

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: { get: jest.fn() },
}));

import { SupabaseWrapper } from "../src/supabase_wrapper";
import { criarContextoLeve, type AgenteContexto } from "../src/services/agente/context";
import {
    ajustarCargaTool,
    ajustarCargaSemestreTool,
    moverMateriaTool,
    adicionarOptativaTool,
    consultarPlanoTool,
    simularCenarioTool,
} from "../src/services/agente/tools/plano_tools";
import type { MateriaInput } from "../src/types/planejamento";

// ---------------------------------------------------------------------------
// Helpers locais
// ---------------------------------------------------------------------------

/**
 * Motivo de uma recusa da tool. O contrato da release separa argumento inválido
 * (`erro_de_uso`) de situação do aluno (`situacao` + `mensagem`); `erro` é o
 * formato anterior.
 */
function motivoDaRecusa(body: Record<string, unknown>): string | undefined {
    if (typeof body.erro_de_uso === "string") return body.erro_de_uso;
    if (typeof body.situacao === "string") return body.mensagem as string;
    return body.erro as string | undefined;
}

function ctxComPlano(): AgenteContexto {
    const materias: MateriaInput[] = [
        {
            codigo: "CIC0001",
            nome: "Algoritmos",
            creditos: 4,
            carga_horaria: 60,
            nivel: 1,
            obrigatoria: true,
            tipo_natureza: 0,
            preRequisitos: null,
            coRequisitos: null,
        },
        {
            codigo: "CIC0002",
            nome: "Estruturas de Dados",
            creditos: 6,
            carga_horaria: 90,
            nivel: 2,
            obrigatoria: true,
            tipo_natureza: 0,
            preRequisitos: null,
            coRequisitos: null,
        },
        {
            codigo: "CIC0003",
            nome: "Banco de Dados",
            creditos: 4,
            carga_horaria: 60,
            nivel: 2,
            obrigatoria: true,
            tipo_natureza: 0,
            preRequisitos: null,
            coRequisitos: null,
        },
        {
            codigo: "OPT0001",
            nome: "Tópicos em IA",
            creditos: 4,
            carga_horaria: 60,
            nivel: 0,
            obrigatoria: false,
            tipo_natureza: 1,
            preRequisitos: null,
            coRequisitos: null,
        },
    ];

    return {
        ...criarContextoLeve("user123"),
        idCurso: "8117",
        numeroPeriodo: 2,
        materias,
        exigidaMatriz: { total: 360, obrigatoria: 210, optativa: 120, complementar: 30 },
        cargaHorariaIntegralizada: { total: 60, obrigatoria: 60, optativa: 0, complementar: 0 },
        fluxogramaAtual: JSON.stringify({
            dados_fluxograma: [
                [
                    { codigo: "CON0001", status: "APR" },
                    { codigo: "CUR0001", status: "MATR" },
                ],
            ],
        }),
    };
}

interface MockMateriaRow {
    id_materia: number;
    codigo_materia: string;
    nome_materia: string | null;
    carga_horaria: number | null;
}

function mockSupabaseMaterias(
    materiasRows: MockMateriaRow[],
    preRequisitosRows: Array<{ expressao_logica: string | null }> = []
) {
    (SupabaseWrapper.get as jest.Mock).mockReturnValue({
        from: jest.fn((table: string) => {
            if (table === "materias") {
                return {
                    select: jest.fn().mockReturnValue({
                        // .eq("universidade", …).eq("codigo_materia", …)
                        eq: jest.fn().mockReturnValue({
                            eq: jest.fn().mockReturnValue({
                                limit: jest.fn().mockResolvedValue({ data: materiasRows }),
                            }),
                        }),
                    }),
                };
            }
            if (table === "pre_requisitos") {
                return {
                    select: jest.fn().mockReturnValue({
                        eq: jest.fn().mockResolvedValue({ data: preRequisitosRows }),
                    }),
                };
            }
            throw new Error(`Tabela inesperada no mock: ${table}`);
        }),
    });
}

beforeEach(() => {
    jest.clearAllMocks();
});

// ---------------------------------------------------------------------------
// ajustar_carga
// ---------------------------------------------------------------------------

describe("ajustar_carga — BVA do limite de créditos (8..32)", () => {
    it("rejeita limite 7 (abaixo do mínimo) sem alterar preferencias", async () => {
        const ctx = ctxComPlano();
        const limiteAntes = ctx.preferencias.limiteCreditos;

        const res = await ajustarCargaTool.execute({ limiteCreditos: 7 }, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toMatch(/entre 8 e 32/);
        expect(ctx.preferencias.limiteCreditos).toBe(limiteAntes);
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("rejeita limite 33 (acima do máximo) sem alterar preferencias", async () => {
        const ctx = ctxComPlano();
        const limiteAntes = ctx.preferencias.limiteCreditos;

        const res = await ajustarCargaTool.execute({ limiteCreditos: 33 }, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toMatch(/entre 8 e 32/);
        expect(ctx.preferencias.limiteCreditos).toBe(limiteAntes);
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("aceita limites exatos 8 e 32, grava em preferencias e devolve planoAtualizado", async () => {
        const ctx = ctxComPlano();

        const resMin = await ajustarCargaTool.execute({ limiteCreditos: 8 }, ctx);
        expect(ctx.preferencias.limiteCreditos).toBe(8);
        expect(resMin.planoAtualizado).toBeDefined();
        expect(motivoDaRecusa(JSON.parse(resMin.resultado))).toBeUndefined();

        const resMax = await ajustarCargaTool.execute({ limiteCreditos: 32 }, ctx);
        expect(ctx.preferencias.limiteCreditos).toBe(32);
        expect(resMax.planoAtualizado).toBeDefined();
        expect(motivoDaRecusa(JSON.parse(resMax.resultado))).toBeUndefined();
    });

    it("aplica floor para valor decimal 20.7 gravando 20", async () => {
        const ctx = ctxComPlano();

        const res = await ajustarCargaTool.execute({ limiteCreditos: 20.7 }, ctx);

        expect(ctx.preferencias.limiteCreditos).toBe(20);
        expect(res.planoAtualizado).toBeDefined();
    });

    it("rejeita limite não numérico ('abc') ou ausente sem alterar preferencias", async () => {
        const ctx = ctxComPlano();
        const limiteAntes = ctx.preferencias.limiteCreditos;

        for (const args of [{ limiteCreditos: "abc" }, {}]) {
            const res = await ajustarCargaTool.execute(args, ctx);
            expect(motivoDaRecusa(JSON.parse(res.resultado))).toBeDefined();
            expect(ctx.preferencias.limiteCreditos).toBe(limiteAntes);
            expect(res.planoAtualizado).toBeUndefined();
        }
    });

    it("atualiza objetivo apenas para 'velocidade' ou 'equilibrado' e ignora outros valores", async () => {
        const ctx = ctxComPlano();

        await ajustarCargaTool.execute({ limiteCreditos: 20, objetivo: "velocidade" }, ctx);
        expect(ctx.preferencias.objetivo).toBe("velocidade");

        await ajustarCargaTool.execute({ limiteCreditos: 20, objetivo: "invalido" }, ctx);
        expect(ctx.preferencias.objetivo).toBe("velocidade");

        await ajustarCargaTool.execute({ limiteCreditos: 20, objetivo: "equilibrado" }, ctx);
        expect(ctx.preferencias.objetivo).toBe("equilibrado");
    });
});

// ---------------------------------------------------------------------------
// ajustar_carga_semestre
// ---------------------------------------------------------------------------

describe("ajustar_carga_semestre — BVA de semestreIndice (>=0) e limiteCreditos (0..40)", () => {
    it("rejeita semestreIndice -1 sem alterar limitesPersonalizados", async () => {
        const ctx = ctxComPlano();

        const res = await ajustarCargaSemestreTool.execute(
            { semestreIndice: -1, limiteCreditos: 16 },
            ctx
        );

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/semestreIndice/);
        expect(ctx.restricoes.limitesPersonalizados).toEqual({});
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("aceita semestreIndice 0 e grava limite em limitesPersonalizados[0]", async () => {
        const ctx = ctxComPlano();

        const res = await ajustarCargaSemestreTool.execute(
            { semestreIndice: 0, limiteCreditos: 16 },
            ctx
        );

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toBeUndefined();
        expect(ctx.restricoes.limitesPersonalizados[0]).toBe(16);
        expect(res.planoAtualizado).toBeDefined();
    });

    it("rejeita limiteCreditos -1 e 41 sem alterar limitesPersonalizados", async () => {
        const ctx = ctxComPlano();

        for (const limiteCreditos of [-1, 41]) {
            const res = await ajustarCargaSemestreTool.execute(
                { semestreIndice: 0, limiteCreditos },
                ctx
            );
            expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/entre 0 e 40/);
            expect(ctx.restricoes.limitesPersonalizados).toEqual({});
            expect(res.planoAtualizado).toBeUndefined();
        }
    });

    it("aceita limiteCreditos 0 e 40 e grava em limitesPersonalizados[indice]", async () => {
        const ctx = ctxComPlano();

        const resZero = await ajustarCargaSemestreTool.execute(
            { semestreIndice: 0, limiteCreditos: 0 },
            ctx
        );
        expect(ctx.restricoes.limitesPersonalizados[0]).toBe(0);
        expect(resZero.planoAtualizado).toBeDefined();

        const resMax = await ajustarCargaSemestreTool.execute(
            { semestreIndice: 1, limiteCreditos: 40 },
            ctx
        );
        expect(ctx.restricoes.limitesPersonalizados[1]).toBe(40);
        expect(resMax.planoAtualizado).toBeDefined();
    });

    it("cria limitesPersonalizados quando ausente no contexto", async () => {
        const ctx = ctxComPlano();
        delete (ctx.restricoes as Partial<typeof ctx.restricoes>).limitesPersonalizados;

        const res = await ajustarCargaSemestreTool.execute(
            { semestreIndice: 1.8, limiteCreditos: 18.9 },
            ctx
        );

        expect(ctx.restricoes.limitesPersonalizados).toEqual({ 1: 18 });
        expect(res.planoAtualizado).toBeDefined();
    });
});

// ---------------------------------------------------------------------------
// mover_materia
// ---------------------------------------------------------------------------

describe("mover_materia — particionamento de equivalência de ação e código", () => {
    it("rejeita ação inválida sem alterar restrições", async () => {
        const ctx = ctxComPlano();
        ctx.restricoes.adiar.push("CIC0002");
        ctx.restricoes.priorizar.push("CIC0003");
        ctx.restricoes.adicionar.push("OPT0001");
        ctx.restricoes.adicionarEm["OPT0001"] = 1;
        const restricoesAntes = structuredClone(ctx.restricoes);

        const res = await moverMateriaTool.execute({ codigo: "CIC0001", acao: "trancar" }, ctx);

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/acao deve ser/);
        expect(ctx.restricoes).toEqual(restricoesAntes);
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("rejeita código fora de ctx.materias e código vazio exibindo '(vazio)'", async () => {
        const ctx = ctxComPlano();

        const resFora = await moverMateriaTool.execute({ codigo: "ZZZ9999", acao: "adiar" }, ctx);
        expect(motivoDaRecusa(JSON.parse(resFora.resultado))).toContain("ZZZ9999");
        expect(resFora.planoAtualizado).toBeUndefined();

        const resVazio = await moverMateriaTool.execute({ codigo: "   ", acao: "adiar" }, ctx);
        expect(motivoDaRecusa(JSON.parse(resVazio.resultado))).toContain("(vazio)");
        expect(resVazio.planoAtualizado).toBeUndefined();
    });

    it("normaliza código em minúsculas e mantém adiar/priorizar mutuamente exclusivas sem duplicar", async () => {
        const ctx = ctxComPlano();

        await moverMateriaTool.execute({ codigo: "  cic0001 ", acao: "adiar" }, ctx);
        await moverMateriaTool.execute({ codigo: "cic0001", acao: "adiar" }, ctx);
        expect(ctx.restricoes.adiar).toEqual(["CIC0001"]);
        expect(ctx.restricoes.priorizar).toEqual([]);

        const resPrio = await moverMateriaTool.execute({ codigo: "cic0001", acao: "priorizar" }, ctx);
        expect(ctx.restricoes.adiar).toEqual([]);
        expect(ctx.restricoes.priorizar).toEqual(["CIC0001"]);
        expect(resPrio.planoAtualizado).toBeDefined();
    });

    it("remover_restricao retira o código tanto de adiar quanto de priorizar", async () => {
        const ctx = ctxComPlano();
        ctx.restricoes.adiar.push("CIC0001");
        ctx.restricoes.priorizar.push("CIC0002");

        const res1 = await moverMateriaTool.execute(
            { codigo: "CIC0001", acao: "remover_restricao" },
            ctx
        );
        const res2 = await moverMateriaTool.execute(
            { codigo: "CIC0002", acao: "remover_restricao" },
            ctx
        );

        expect(ctx.restricoes.adiar).toEqual([]);
        expect(ctx.restricoes.priorizar).toEqual([]);
        expect(res1.planoAtualizado).toBeDefined();
        expect(res2.planoAtualizado).toBeDefined();
    });
});

// ---------------------------------------------------------------------------
// adicionar_optativa
// ---------------------------------------------------------------------------

describe("adicionar_optativa — tabela de decisão de elegibilidade, busca externa e remoção", () => {
    it.each([
        ["vazio", { codigo: "" }],
        ["ausente", {}],
    ])("rejeita quando código está %s", async (_caso, args) => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute(args, ctx);

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/codigo/i);
        expect(ctx.restricoes.adicionar).toEqual([]);
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("rejeita matéria já concluída (APR no fluxograma)", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute({ codigo: "con0001" }, ctx);

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/já foi concluída/i);
        expect(ctx.restricoes.adicionar).toEqual([]);
    });

    it("rejeita matéria em curso (MATR no fluxograma)", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute({ codigo: "cur0001" }, ctx);

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/já está em curso/i);
        expect(ctx.restricoes.adicionar).toEqual([]);
    });

    it("rejeita matéria obrigatória da matriz", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute({ codigo: "CIC0001" }, ctx);

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/obrigatória/i);
        expect(ctx.restricoes.adicionar).toEqual([]);
    });

    it("adiciona optativa da matriz em restricoes.adicionar e rejeita duplicata", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute({ codigo: "opt0001" }, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toBeUndefined();
        expect(ctx.restricoes.adicionar).toEqual(["OPT0001"]);
        expect(ctx.restricoes.adicionarEm).toEqual({});
        expect(res.planoAtualizado).toBeDefined();

        const resDup = await adicionarOptativaTool.execute({ codigo: "OPT0001" }, ctx);
        expect(motivoDaRecusa(JSON.parse(resDup.resultado))).toMatch(/já foi adicionada/i);
        expect(ctx.restricoes.adicionar).toEqual(["OPT0001"]);
    });

    it("grava adicionarEm quando semestreIndice válido é informado", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute(
            { codigo: "OPT0001", semestreIndice: 1 },
            ctx
        );

        expect(ctx.restricoes.adicionar).toEqual(["OPT0001"]);
        expect(ctx.restricoes.adicionarEm["OPT0001"]).toBe(1);
        expect(res.planoAtualizado).toBeDefined();
    });

    it("fora da matriz e ausente na base recusa como matéria inexistente sem alterar adicionar", async () => {
        const ctx = ctxComPlano();
        ctx.restricoes.adiar.push("CIC0002");
        ctx.restricoes.priorizar.push("CIC0003");
        ctx.restricoes.adicionar.push("OPT0001");
        ctx.restricoes.adicionarEm["OPT0001"] = 1;
        const restricoesAntes = structuredClone(ctx.restricoes);
        mockSupabaseMaterias([]);

        const res = await adicionarOptativaTool.execute({ codigo: "EXT9999" }, ctx);
        const body = JSON.parse(res.resultado);

        expect(body.situacao).toBe("materia_inexistente");
        expect(motivoDaRecusa(body)).toContain("EXT9999");
        expect(ctx.restricoes).toEqual(restricoesAntes);
        expect(ctx.materias.some((m) => m.codigo === "EXT9999")).toBe(false);
    });

    it("fora da matriz e encontrada na base calcula creditos = round(carga/15) e faz push em ctx.materias", async () => {
        const ctx = ctxComPlano();
        // 38h / 15 = 2.533... → Math.round = 3 (distingue de Math.floor = 2)
        mockSupabaseMaterias(
            [{ id_materia: 42, codigo_materia: "EXT0001", nome_materia: "Design", carga_horaria: 38 }],
            [{ expressao_logica: null }]
        );

        const res = await adicionarOptativaTool.execute({ codigo: "ext0001" }, ctx);
        const adicionada = ctx.materias.find((m) => m.codigo === "EXT0001");

        expect(adicionada).toBeDefined();
        expect(adicionada?.carga_horaria).toBe(38);
        expect(adicionada?.creditos).toBe(3);
        expect(adicionada?.obrigatoria).toBe(false);
        expect(ctx.restricoes.adicionar).toContain("EXT0001");
        expect(res.planoAtualizado).toBeDefined();
    });

    it("fora da matriz com carga_horaria null assume carga 60 e creditos 4", async () => {
        const ctx = ctxComPlano();
        mockSupabaseMaterias(
            [{ id_materia: 43, codigo_materia: "EXT0002", nome_materia: null, carga_horaria: null }],
            []
        );

        const res = await adicionarOptativaTool.execute({ codigo: "EXT0002" }, ctx);
        const adicionada = ctx.materias.find((m) => m.codigo === "EXT0002");

        expect(adicionada).toBeDefined();
        expect(adicionada?.nome).toBe("EXT0002");
        expect(adicionada?.carga_horaria).toBe(60);
        expect(adicionada?.creditos).toBe(4);
        expect(ctx.restricoes.adicionar).toContain("EXT0002");
        expect(res.planoAtualizado).toBeDefined();
    });

    it("acao 'remover' de optativa não adicionada retorna erro", async () => {
        const ctx = ctxComPlano();

        const res = await adicionarOptativaTool.execute(
            { codigo: "OPT0001", acao: "remover" },
            ctx
        );

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toMatch(/não está entre as optativas adicionadas/i);
        expect(res.planoAtualizado).toBeUndefined();
    });

    it("acao 'remover' de optativa adicionada remove de adicionar e de adicionarEm", async () => {
        const ctx = ctxComPlano();
        await adicionarOptativaTool.execute({ codigo: "OPT0001", semestreIndice: 1 }, ctx);
        expect(ctx.restricoes.adicionar).toEqual(["OPT0001"]);
        expect(ctx.restricoes.adicionarEm["OPT0001"]).toBe(1);

        const res = await adicionarOptativaTool.execute(
            { codigo: "OPT0001", acao: "remover" },
            ctx
        );

        expect(motivoDaRecusa(JSON.parse(res.resultado))).toBeUndefined();
        expect(ctx.restricoes.adicionar).toEqual([]);
        expect(ctx.restricoes.adicionarEm["OPT0001"]).toBeUndefined();
        expect(res.planoAtualizado).toBeDefined();
    });
});

// ---------------------------------------------------------------------------
// simular_cenario
// ---------------------------------------------------------------------------

describe("simular_cenario — error guessing (sem efeito colateral no contexto original)", () => {
    it("não muta preferencias nem as 5 estruturas de restricoes do contexto original", async () => {
        const ctx = ctxComPlano();
        ctx.restricoes.adiar.push("CIC0003");
        ctx.restricoes.priorizar.push("CIC0001");
        ctx.restricoes.limitesPersonalizados[0] = 20;
        ctx.restricoes.adicionar.push("OPT0001");
        ctx.restricoes.adicionarEm["OPT0001"] = 0;

        const snapshotPreferencias = JSON.parse(JSON.stringify(ctx.preferencias));
        const snapshotRestricoes = JSON.parse(JSON.stringify(ctx.restricoes));

        const res = await simularCenarioTool.execute(
            {
                limiteCreditos: 8,
                adiar: ["cic0002"],
                priorizar: ["cic0003"],
            },
            ctx
        );
        const body = JSON.parse(res.resultado);

        expect(ctx.preferencias).toEqual(snapshotPreferencias);
        expect(ctx.restricoes).toEqual(snapshotRestricoes);
        expect(body.antes).toBeDefined();
        expect(body.depois).toBeDefined();
        expect(typeof body.deltaSemestres).toBe("number");
        expect(body.deltaSemestres).toBe(
            body.depois.semestresRestantes - body.antes.semestresRestantes
        );
    });

    it("ignora limiteCreditos fora da faixa 8..32 na simulação", async () => {
        const ctx = ctxComPlano();

        for (const limiteInvalido of [4, 50]) {
            const res = await simularCenarioTool.execute({ limiteCreditos: limiteInvalido }, ctx);
            const body = JSON.parse(res.resultado);

            expect(body.deltaSemestres).toBe(0);
            expect(body.depois.semestresRestantes).toBe(body.antes.semestresRestantes);
            expect(ctx.preferencias.limiteCreditos).toBe(24);
        }
    });
});

// ---------------------------------------------------------------------------
// consultar_plano
// ---------------------------------------------------------------------------

describe("consultar_plano — particionamento de equivalência (resumo vs código)", () => {
    it("sem código retorna resumo do plano", async () => {
        const ctx = ctxComPlano();

        const res = await consultarPlanoTool.execute({}, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toBeUndefined();
        expect(typeof body.semestresRestantes).toBe("number");
        expect(Array.isArray(body.cargaPorSemestre)).toBe(true);
        expect(Array.isArray(body.materiasCriticas)).toBe(true);
    });

    it("com código presente no plano (normalizado) retorna detalhes da matéria", async () => {
        const ctx = ctxComPlano();

        const res = await consultarPlanoTool.execute({ codigo: "cic0001" }, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toBeUndefined();
        expect(body.codigo).toBe("CIC0001");
        expect(body.nome).toBe("Algoritmos");
        expect(body.creditos).toBe(4);
        expect(typeof body.semestreIndice).toBe("number");
    });

    it("com código inexistente no plano retorna objeto com erro", async () => {
        const ctx = ctxComPlano();

        const res = await consultarPlanoTool.execute({ codigo: "ZZZ9999" }, ctx);
        const body = JSON.parse(res.resultado);

        expect(motivoDaRecusa(body)).toContain("ZZZ9999");
    });
});
