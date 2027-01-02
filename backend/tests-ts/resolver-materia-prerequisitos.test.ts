/**
 * Fase 1B do plano 2026-11-23_darcy-respostas-diretas:
 * - resolver_materia: código a partir do nome ("Cálculo 2"), com homônimos
 *   resolvidos pela matriz do aluno;
 * - prerequisitos: expressão legível, nomes e status do aluno;
 * - adicionar_optativa: diz QUAL pré-requisito impede o encaixe.
 */

type Linha = Record<string, any>;
const tabelas: Record<string, Linha[]> = {
    materias: [
        { id_materia: 1, codigo_materia: "MAT0025", nome_materia: "CÁLCULO 1", departamento: "MAT " },
        { id_materia: 2, codigo_materia: "IFD0359", nome_materia: "CÁLCULO 1", departamento: "FUP" },
        { id_materia: 3, codigo_materia: "ICB0258", nome_materia: "CÁLCULO 1", departamento: "ICB" },
        { id_materia: 4, codigo_materia: "MAT0026", nome_materia: "CÁLCULO 2", departamento: "MAT" },
        { id_materia: 5, codigo_materia: "MAT0024", nome_materia: "CÁLCULO DIFERENCIAL", departamento: "MAT" },
        { id_materia: 6, codigo_materia: "CIC0286", nome_materia: "FUNDAMENTOS DE APRENDIZAGEM DE MÁQUINA", departamento: "CIC" },
    ],
};

/** ILIKE do Postgres: % = qualquer sequência, _ = um caractere, sem caixa. */
function ilike(valor: string, padrao: string): boolean {
    const re = "^" + padrao.split("").map((ch) => (ch === "%" ? ".*" : ch === "_" ? "." : ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("") + "$";
    return new RegExp(re, "iu").test(valor);
}

// Coluna ausente na linha do teste = default do banco (users/cursos/matrizes/materias: 'unb').
const mockValorDaColuna = (r: Record<string, any>, c: string) => (c === "universidade" ? r[c] ?? "unb" : r[c]);

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (tabela: string) => ({
                select: () => {
                    let linhas = [...(tabelas[tabela] ?? [])];
                    const b: any = {
                        ilike: (col: string, p: string) => { linhas = linhas.filter((l) => ilike(String(l[col] ?? ""), p)); return b; },
                        in: (col: string, vs: unknown[]) => { linhas = linhas.filter((l) => vs.includes(l[col])); return b; },
                        eq: (col: string, v: unknown) => { linhas = linhas.filter((l) => mockValorDaColuna(l, col) === v); return b; },
                        limit: () => b,
                        then: (resolve: (v: any) => any) => resolve({ data: linhas, error: null }),
                    };
                    return b;
                },
            }),
        }),
    },
}));

const matrizMock = jest.fn();
jest.mock("../src/services/agente/matriz_optativas", () => ({
    ...jest.requireActual("../src/services/agente/matriz_optativas"),
    obterMatrizDoAluno: (...a: unknown[]) => matrizMock(...a),
}));

import { criarContextoLeve } from "../src/services/agente/context";
import { normalizarNomeMateria, padroesIlikeDoNome, resolverMateria } from "../src/services/agente/resolver_materia";
import { descreverPreRequisitos, expressaoParaTexto, preRequisitosPendentes } from "../src/services/agente/prerequisitos";
import { preRequisitosForaDoPlano } from "../src/services/agente/tools/plano_tools";

function matriz(obrigatorias: string[], concluidas: string[] = []) {
    return {
        origem: "servidor",
        optativas: new Map(),
        obrigatorias: new Set(obrigatorias),
        concluidas: new Set(concluidas),
        emCurso: new Set<string>(),
        noPlano: new Set<string>(),
        equivaleA: new Map(),
    };
}

beforeEach(() => matrizMock.mockReset().mockResolvedValue(null));

describe("normalizarNomeMateria / padroesIlikeDoNome", () => {
    it("ignora acento, caixa e pontuação, e lê romano como arábico", () => {
        expect(normalizarNomeMateria("Cálculo II")).toBe("CALCULO 2");
        expect(normalizarNomeMateria("  calculo   2 ")).toBe("CALCULO 2");
        expect(normalizarNomeMateria("Algoritmos e Programação de Computadores")).toBe("ALGORITMOS E PROGRAMACAO DE COMPUTADORES");
    });

    it("monta os ILIKE da palavra mais longa, inteira, com curinga onde pode haver acento", () => {
        expect(padroesIlikeDoNome("CALCULO 2")).toEqual(["__L__L_", "__L__L_ %", "% __L__L_", "% __L__L_ %"]);
        expect(padroesIlikeDoNome("2")).toEqual([]);
    });
});

describe("resolverMateria", () => {
    it("código informado passa direto", async () => {
        expect(await resolverMateria({ codigo: " mat0026 " }, criarContextoLeve())).toEqual({ codigo: "MAT0026" });
    });

    it("nome sem acento acha o código pelo nome exato", async () => {
        expect(await resolverMateria({ nome: "calculo 2" }, criarContextoLeve())).toEqual({ codigo: "MAT0026" });
    });

    it("homônimos: vale o da matriz do aluno", async () => {
        matrizMock.mockResolvedValue(matriz(["MAT0025"]));
        expect(await resolverMateria({ nome: "Cálculo 1" }, criarContextoLeve())).toEqual({ codigo: "MAT0025" });
    });

    it("homônimos sem matriz: devolve as opções para o modelo perguntar", async () => {
        const r = await resolverMateria({ nome: "Cálculo I" }, criarContextoLeve());
        expect("resultado" in r).toBe(true);
        const json = JSON.parse((r as { resultado: string }).resultado);
        expect(json.situacao).toBe("ambiguo");
        expect(json.opcoes.map((o: any) => o.codigo).sort()).toEqual(["ICB0258", "IFD0359", "MAT0025"]);
    });

    it("nome inexistente manda usar a busca semântica; sem código nem nome é erro de uso", async () => {
        const naoAchou = await resolverMateria({ nome: "Cálculo 9" }, criarContextoLeve());
        expect(JSON.parse((naoAchou as { resultado: string }).resultado).situacao).toBe("nome_nao_encontrado");
        const vazio = await resolverMateria({}, criarContextoLeve());
        expect(JSON.parse((vazio as { resultado: string }).resultado).erro_de_uso).toBeDefined();
    });
});

describe("pré-requisitos", () => {
    it("expressão legível com aninhamento", () => {
        expect(expressaoParaTexto({ operador: "OU", condicoes: ["mat0025", { operador: "E", condicoes: ["CIC0004", "CIC0007"] }] }))
            .toBe("MAT0025 OU (CIC0004 E CIC0007)");
    });

    it("descreve com nomes e status do aluno", async () => {
        const r = await descreverPreRequisitos(
            [{ expressao_logica: { operador: "OU", condicoes: ["MAT0025", "MAT0024"] } }],
            { concluidas: new Set(["MAT0025"]), emCurso: new Set() },
            "unb"
        );
        expect(r.expressao).toBe("MAT0025 OU MAT0024");
        expect(r.aluno_cumpre).toBe(true);
        expect(r.materias).toEqual([
            { codigo: "MAT0025", nome: "CÁLCULO 1", status: "concluida" },
            { codigo: "MAT0024", nome: "CÁLCULO DIFERENCIAL", status: "pendente" },
        ]);
    });

    it("sem linha em pre_requisitos: não tem pré-requisito", async () => {
        expect(await descreverPreRequisitos([], undefined, "unb")).toEqual({ tem_pre_requisito: false });
    });
});

describe("preRequisitosPendentes (recomendação de optativas, bateria de 24/11/2026)", () => {
    afterEach(() => {
        tabelas.materias = tabelas.materias.filter((m) => m.id_materia < 7);
        delete tabelas.pre_requisitos;
    });

    it("marca só as que têm pré-requisito não cumprido; em curso conta como cumprido", async () => {
        tabelas.materias.push(
            { id_materia: 7, codigo_materia: "CIC0287", nome_materia: "REDES NEURAIS" },
            { id_materia: 8, codigo_materia: "CIC0193", nome_materia: "SISTEMAS INTELIGENTES" },
            { id_materia: 9, codigo_materia: "CIC0290", nome_materia: "VISÃO COMPUTACIONAL" },
            { id_materia: 10, codigo_materia: "CIC0300", nome_materia: "TÓPICOS" }
        );
        tabelas.pre_requisitos = [
            { id_materia: 7, expressao_logica: "CIC0286" },
            { id_materia: 9, expressao_logica: { operador: "OU", condicoes: ["MAT0025", "MAT0024"] } },
            { id_materia: 10, expressao_logica: "CIC0093" },
        ];
        const r = await preRequisitosPendentes(["cic0287", "CIC0193", "CIC0290", "CIC0300", "ZZZ9999"], {
            concluidas: new Set(["MAT0025"]),
            emCurso: new Set(["CIC0093"]),
        }, "unb");
        expect([...r.entries()]).toEqual([["CIC0287", "CIC0286"]]);
    });

    it("sem códigos ou sem dados, devolve vazio", async () => {
        const historico = { concluidas: new Set<string>(), emCurso: new Set<string>() };
        expect((await preRequisitosPendentes([], historico, "unb")).size).toBe(0);
        expect((await preRequisitosPendentes(["ZZZ9999"], historico, "unb")).size).toBe(0);
    });
});

describe("adicionar_optativa sem encaixe", () => {
    it("aponta o pré-requisito que não foi cursado e não está no plano", async () => {
        const ctx = criarContextoLeve();
        ctx.materias = [
            { codigo: "CIC0287", nome: "REDES NEURAIS", creditos: 4, nivel: 0, obrigatoria: false, tipo_natureza: 1, carga_horaria: 60, preRequisitos: "CIC0286" } as any,
        ];
        ctx.fluxogramaAtual = JSON.stringify({ dados_fluxograma: [[{ codigo: "MAT0025", status: "APR" }]] });
        const faltando = await preRequisitosForaDoPlano("CIC0287", ctx, { plano: [{ materias: [] }] });
        expect(faltando).toEqual([{ codigo: "CIC0286", nome: "FUNDAMENTOS DE APRENDIZAGEM DE MÁQUINA" }]);

        // Pré-requisito já no plano: não é ele o motivo.
        const noPlano = await preRequisitosForaDoPlano("CIC0287", ctx, { plano: [{ materias: [{ codigo: "CIC0286" }] }] });
        expect(noPlano).toEqual([]);
    });
});
