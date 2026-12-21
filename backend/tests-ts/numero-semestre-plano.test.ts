/**
 * Numeração dos semestres do plano (`SemestrePlano.numeroSemestre`), fonte única
 * para as telas e o agente.
 *
 * Caso real (dez/2026): aluno no 8º semestre em 2026.2, já consolidado, sem MATR;
 * o plano começa em 2027.1 e mostrava "Semestre 8" nessa coluna — o 2027.1 é o 9º.
 */
import {
    gerarPlanoCompletov2,
    numerarSemestresDoPlano,
    periodoDoSemestreAtual,
} from "../src/services/plano_formatura.service";
import type { CargaIntegralizada, MateriaInput, PreferenciasPlano, SemestrePlano } from "../src/types/planejamento";

const col = (semestre: string | undefined, indice: number, tipo: SemestrePlano["tipo"] = "estimado"): SemestrePlano => ({
    semestre,
    indice,
    tipo,
    creditos: 0,
    materias: [],
});

describe("periodoDoSemestreAtual", () => {
    it("pega o período regular mais recente do histórico, qualquer status", () => {
        expect(
            periodoDoSemestreAtual([
                { ano_periodo: "2025.2", status: "APR" },
                { ano_periodo: "2026.2", status: "DISP" },
                { ano_periodo: "2026.1", status: "REP" },
            ])
        ).toBe("2026.2");
    });

    it("ignora verão e linhas sem período", () => {
        expect(
            periodoDoSemestreAtual([
                { ano_periodo: "2026.1", status: "APR" },
                { ano_periodo: "2026.4", status: "APR" },
                { ano_periodo: "", status: "CUMP" },
            ])
        ).toBe("2026.1");
    });

    it("null sem período regular", () => {
        expect(periodoDoSemestreAtual([{ ano_periodo: null, status: "CUMP" }])).toBeNull();
    });
});

describe("numerarSemestresDoPlano", () => {
    it("férias depois da consolidação: 2026.2 = 8 → 2027.1 é o 9º", () => {
        const plano = [col("2027.1", 0), col("2027.2", 1)];
        numerarSemestresDoPlano(plano, 8, "2026.2", 0);
        expect(plano.map((s) => s.numeroSemestre)).toEqual([9, 10]);
    });

    it("MATR no período corrente: a 1ª coluna é o seguinte", () => {
        const plano = [col("2027.1", 0)];
        numerarSemestresDoPlano(plano, 8, "2026.2", 1);
        expect(plano[0].numeroSemestre).toBe(9);
    });

    it("verão não é numerado nem desloca os demais", () => {
        const plano = [col("2026.4", -1, "verao"), col("2027.1", 0), col("2027.2", 1)];
        numerarSemestresDoPlano(plano, 8, "2026.2", 0);
        expect(plano.map((s) => s.numeroSemestre)).toEqual([undefined, 9, 10]);
    });

    it("sem período de referência cai na posição (indice + offset)", () => {
        const plano = [col(undefined, 0), col(undefined, 1)];
        numerarSemestresDoPlano(plano, 5, null, 1);
        expect(plano.map((s) => s.numeroSemestre)).toEqual([6, 7]);
    });

    it("sem semestreAtual não numera", () => {
        const plano = [col("2027.1", 0)];
        numerarSemestresDoPlano(plano, 0, "2026.2", 0);
        expect(plano[0].numeroSemestre).toBeUndefined();
    });
});

describe("gerarPlanoCompletov2 — numeroSemestre nas colunas", () => {
    const prefs: PreferenciasPlano = { limiteCreditos: 4, objetivo: "equilibrado", trabalha: false };
    const zero: CargaIntegralizada = { total: 0, obrigatoria: 0, optativa: 0, complementar: 0 };
    const exigida: CargaIntegralizada = { total: 120, obrigatoria: 120, optativa: 0, complementar: 0 };
    const materias: MateriaInput[] = [
        { codigo: "AAA0001", nome: "A", creditos: 4, carga_horaria: 60, nivel: 9, obrigatoria: true },
        { codigo: "AAA0002", nome: "B", creditos: 4, carga_horaria: 60, nivel: 9, obrigatoria: true },
    ];

    it("8º semestre em 2026.2 consolidado, base 2027.1, sem MATR: 1ª coluna é o 9º", () => {
        const fluxo = JSON.stringify({
            dados_fluxograma: [[{ codigo: "ZZZ0001", status: "APR", ano_periodo: "2026.2" }]],
        });
        const r = gerarPlanoCompletov2("u", "c", 8, zero, exigida, fluxo, materias, prefs, undefined, "2027.1", undefined, false);
        const regulares = r.plano.filter((s) => s.tipo !== "verao");
        expect(regulares[0].semestre).toBe("2027.1");
        expect(regulares.map((s) => s.numeroSemestre)).toEqual([9, 10]);
    });

    it("8º semestre com MATR em 2026.2 (em aulas): 1ª coluna 2027.1 também é o 9º", () => {
        const fluxo = JSON.stringify({
            dados_fluxograma: [[{ codigo: "ZZZ0001", status: "MATR", ano_periodo: "2026.2" }]],
        });
        const r = gerarPlanoCompletov2("u", "c", 8, zero, exigida, fluxo, materias, prefs, undefined, "2026.2");
        expect(r.plano[0].semestre).toBe("2027.1");
        expect(r.plano[0].numeroSemestre).toBe(9);
    });
});

describe("resumoDoPlano (agente) — numeroSemestre vem do Motor 2", () => {
    // Import tardio: context.ts puxa o cliente do Supabase só ao ser usado.
    const { resumoDoPlano, criarContextoLeve } = require("../src/services/agente/context");

    it("repassa o numeroSemestre do plano e deixa o verão sem número", () => {
        const ctx = { ...criarContextoLeve("u"), numeroPeriodo: 8 };
        const plano = {
            semestresRestantes: 2,
            plano: [col("2026.4", -1, "verao"), { ...col("2027.1", 0), numeroSemestre: 9 }, { ...col("2027.2", 1), numeroSemestre: 10 }],
            materiasNaoAlocadas: [],
            chObrigatoriaFaltante: 0,
            chOptativaFaltante: 0,
            chComplementarFaltante: 0,
        };
        const r = resumoDoPlano(plano, ctx);
        expect(r.cargaPorSemestre.map((s: any) => s.numeroSemestre)).toEqual([null, 9, 10]);
    });
});
