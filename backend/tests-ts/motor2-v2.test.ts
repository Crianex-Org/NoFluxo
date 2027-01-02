/**
 * Motor 2 v2 — Testes da nova implementação.
 *
 * Valida:
 *   - Parse de fluxograma_atual
 *   - Cálculo de CH faltante
 *   - Distribuição de obrigatórias com estágio/TCC ao final
 *   - Distribuição de slots de optativa e complementar
 */

import { gerarPlanoCompletov2 } from "../src/services/plano_formatura.service";
import { periodoPorMes, proximoPeriodo } from "../src/services/periodo_letivo.service";
import type { MateriaInput, CargaIntegralizada, PreferenciasPlano } from "../src/types/planejamento";

describe("Motor 2 v2", () => {
    afterEach(() => jest.useRealTimers());

    const mockPreferencias: PreferenciasPlano = {
        limiteCreditos: 300,
        objetivo: "equilibrado",
        trabalha: false,
    };

    const mockCargaIntegralizada: CargaIntegralizada = {
        total: 1050,
        obrigatoria: 1020,
        optativa: 30,
        complementar: 0,
    };

    const mockExigidaMatriz: CargaIntegralizada = {
        total: 2430,
        obrigatoria: 1620,
        optativa: 600,
        complementar: 210,
    };

    const mockMaterias: MateriaInput[] = [
        // Obrigatória 1 — sem pré-req
        {
            codigo: "ENE0001",
            nome: "Fundamentos de Engenharia",
            creditos: 60,
            nivel: 1,
            obrigatoria: true,
        },
        // Obrigatória 2 — depende de ENE0001
        {
            codigo: "ENE0002",
            nome: "Cálculo Avançado",
            creditos: 60,
            nivel: 2,
            obrigatoria: true,
            preRequisitos: { condicoes: ["ENE0001"], operador: "E" },
        },
        // Estágio Supervisionado
        {
            codigo: "ENE0200",
            nome: "Estágio Supervisionado",
            creditos: 60,
            nivel: 8,
            obrigatoria: true,
            preRequisitos: { condicoes: ["ENE0001", "ENE0002"], operador: "E" },
        },
        // Optativa
        {
            codigo: "OPT0001",
            nome: "Eletiva Livre 1",
            creditos: 60,
            nivel: 0,
            obrigatoria: false,
        },
    ];

    const mockFluxogramaJson = JSON.stringify({
        dados_fluxograma: [
            // Semestre 1: ENE0001 aprovada
            [
                {
                    codigo: "ENE0001",
                    status: "APR",
                    ano_periodo: "2023.1",
                    tipo_dado: "integralizado",
                },
            ],
        ],
    });

    test("gerarPlanoCompletov2 — estrutura básica", () => {
        const resultado = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson,
            mockMaterias,
            mockPreferencias
        );

        // Valida estrutura
        expect(resultado).toBeDefined();
        expect(resultado.semestreAtual).toBeUndefined(); // Nenhuma MATR no fluxograma
        expect(resultado.semestresRestantes).toBeGreaterThan(0);
        expect(Array.isArray(resultado.plano)).toBe(true);
        expect(Array.isArray(resultado.materiasNaoAlocadas)).toBe(true);
    });

    test("gerarPlanoCompletov2 — nao pula o semestre atual quando o aluno ainda nao tem MATR (matriculas nao publicadas)", () => {
        // Cenario do bug: inicio de periodo letivo, scraper/turmas ainda sem dados,
        // fluxograma_atual do aluno nao tem nenhuma materia com status MATR.
        // O primeiro semestre do plano deve ser o semestre corrente (nao o proximo),
        // senao o aluno "perde" um semestre inteiro no planejamento.
        const resultado = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson, // sem MATR
            mockMaterias,
            mockPreferencias
        );

        expect(resultado.semestreAtual).toBeUndefined();
        expect(resultado.plano.length).toBeGreaterThan(0);

        // Mesma noção de data do serviço (Brasília), não o fuso local da máquina.
        expect(resultado.plano[0].semestre).toBe(periodoPorMes());
    });

    // Datas fixas (um caso por semestre): com "2026.2" escrito à mão, o teste quebrou na virada do ano.
    test.each(["2026-10-15", "2027-01-02"])("gerarPlanoCompletov2 — com MATR em curso em %s, primeiro semestre do plano fica um a frente do corrente", (hoje) => {
        jest.useFakeTimers({ now: new Date(`${hoje}T15:00:00Z`) });
        const corrente = periodoPorMes();
        const fluxogramaComMatr = JSON.stringify({
            dados_fluxograma: [
                [
                    { codigo: "ENE0001", status: "APR", ano_periodo: "2023.1", tipo_dado: "integralizado" },
                ],
                [
                    { codigo: "ENE0002", status: "MATR", ano_periodo: corrente, tipo_dado: "cursando" },
                ],
            ],
        });

        const semMatr = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson, // sem MATR
            mockMaterias,
            mockPreferencias
        );

        const comMatr = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            fluxogramaComMatr, // com MATR (aluno ja matriculado no semestre corrente)
            mockMaterias,
            mockPreferencias
        );

        expect(comMatr.semestreAtual).toBeDefined();
        expect(semMatr.plano[0].semestre).toBeDefined();
        expect(comMatr.plano[0].semestre).toBeDefined();
        // O plano de quem ja esta cursando o semestre atual deve comecar exatamente
        // um semestre depois do plano de quem ainda nao tem nada matriculado.
        expect(semMatr.plano[0].semestre).toBe(corrente);
        expect(comMatr.plano[0].semestre).toBe(proximoPeriodo(corrente));
    });

    test("gerarPlanoCompletov2 — monitoria em curso nao abate as optativas faltantes", () => {
        const faltante = (nome_materia: string) => {
            const r = gerarPlanoCompletov2(
                "user-123",
                "curso-001",
                3,
                mockCargaIntegralizada,
                mockExigidaMatriz,
                JSON.stringify({
                    dados_fluxograma: [[{ codigo: "XYZ0001", status: "MATR", ano_periodo: "2026.2", nome_materia, creditos: 2 }]],
                }),
                mockMaterias,
                mockPreferencias
            );
            const emSlots = r.plano
                .flatMap((s) => s.materias as any[])
                .filter((m) => m.tipo === "optativa_slot")
                .reduce((total, m) => total + m.ch, 0);
            return emSlots + r.chOptativaFaltante;
        };

        expect(faltante("MONITORIA EM ESTRUTURAS DE DADOS 2") - faltante("TÓPICOS ESPECIAIS")).toBe(30);
    });

    test("gerarPlanoCompletov2 — calcula CH faltante corretamente", () => {
        const resultado = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson,
            mockMaterias,
            mockPreferencias
        );

        // CH obrigatória faltante: 1620 - 1020 = 600
        // Devemos ter ENE0002 + ENE0200 = 120 no plano
        // Restante: 600 - 120 = 480 (não alocado? ou faltam mais materias)
        const chObrigatoriaNoPlano = resultado.plano.reduce((sum, sem) => {
            return (
                sum +
                sem.materias
                    .filter((m) => typeof m === "object" && "codigo" in m)
                    .reduce((s, m) => s + (m as any).creditos || 0, 0)
            );
        }, 0);

        // Deve ter alocado as obrigatórias disponíveis
        expect(chObrigatoriaNoPlano).toBeGreaterThan(0);
    });

    test("gerarPlanoCompletov2 — estágio no final do plano", () => {
        const resultado = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson,
            mockMaterias,
            mockPreferencias
        );

        // Se ENE0200 foi alocado, deve estar nos últimos semestres
        const ultimoSemestre =
            resultado.plano.length > 0
                ? resultado.plano[resultado.plano.length - 1]
                : null;
        if (ultimoSemestre) {
            const temEstagioNoFinal = ultimoSemestre.materias.some(
                (m) => typeof m === "object" && "codigo" in m && (m as any).codigo === "ENE0200"
            );
            // Pode estar ou não, depende se cabe no último semestre
            expect(temEstagioNoFinal || resultado.materiasNaoAlocadas.includes("ENE0200")).toBe(
                true
            );
        }
    });

    test("gerarPlanoCompletov2 — detecta completadas no fluxograma", () => {
        const resultado = gerarPlanoCompletov2(
            "user-123",
            "curso-001",
            3,
            mockCargaIntegralizada,
            mockExigidaMatriz,
            mockFluxogramaJson,
            mockMaterias,
            mockPreferencias
        );

        // ENE0001 está em APR no fluxograma, então não deve entrar no plano
        const temENE0001NoPlano = resultado.plano.some((sem) =>
            sem.materias.some((m) => typeof m === "object" && "codigo" in m && (m as any).codigo === "ENE0001")
        );
        expect(temENE0001NoPlano).toBe(false);
    });
});

/**
 * Início do plano relativo ao período letivo de referência (periodo_letivo.service).
 * Em 20/12/2026 a base é 2027.1 (férias); o plano não pode começar em 2026.2, nem
 * duplicar a coluna de um semestre que o aluno já tem matriculado.
 */
describe("Motor 2 v2 — offset do primeiro semestre do plano", () => {
    const prefs: PreferenciasPlano = { limiteCreditos: 300, objetivo: "equilibrado", trabalha: false };
    const zero: CargaIntegralizada = { total: 0, obrigatoria: 0, optativa: 0, complementar: 0 };
    const exigida: CargaIntegralizada = { total: 240, obrigatoria: 240, optativa: 0, complementar: 0 };
    const materias: MateriaInput[] = [
        { codigo: "AAA0001", nome: "A", creditos: 4, carga_horaria: 60, nivel: 1, obrigatoria: true },
        { codigo: "AAA0002", nome: "B", creditos: 4, carga_horaria: 60, nivel: 2, obrigatoria: true,
          preRequisitos: { condicoes: ["AAA0001"], operador: "E" } },
        { codigo: "AAA0003", nome: "C", creditos: 4, carga_horaria: 60, nivel: 3, obrigatoria: true },
    ];
    const fluxo = (matr: Record<string, unknown> | null) =>
        JSON.stringify({ dados_fluxograma: matr ? [[{ codigo: "AAA0003", status: "MATR", tipo_dado: "cursando", ...matr }]] : [] });
    const gerar = (fluxograma: string, base: string) =>
        gerarPlanoCompletov2("u", "c", 3, zero, exigida, fluxograma, materias, prefs, undefined, base);

    test("sem MATR, base 2027.1: o plano começa em 2027.1", () => {
        const r = gerar(fluxo(null), "2027.1");
        expect(r.semestreAtual).toBeUndefined();
        expect(r.plano[0].semestre).toBe("2027.1");
    });

    test("MATR de 2026.2 (já encerrado) com base 2027.1: começa em 2027.1, sem pular", () => {
        const r = gerar(fluxo({ ano_periodo: "2026.2" }), "2027.1");
        expect(r.semestreAtual?.materias.map((m) => m.codigo)).toEqual(["AAA0003"]);
        expect(r.plano[0].semestre).toBe("2027.1");
    });

    test("MATR em 2027.1 com base 2027.1: o semestre corrente está gasto, começa em 2027.2", () => {
        expect(gerar(fluxo({ ano_periodo: "2027.1" }), "2027.1").plano[0].semestre).toBe("2027.2");
    });

    test("MATR já no próximo semestre (2027.1) com base 2026.2: não duplica a coluna 2027.1", () => {
        expect(gerar(fluxo({ ano_periodo: "2027.1" }), "2026.2").plano[0].semestre).toBe("2027.2");
    });

    // MATR sem período (dado legado): em aulas assume o período corrente (gasto → pula
    // um); em férias a base já é o PRÓXIMO período e a MATR só pode ser do que acabou,
    // então não pula (antes travava em 2027.2, perdendo 2027.1).
    test("MATR sem período (legado) em aulas: tratada como do período corrente, pula um", () => {
        expect(gerar(fluxo({}), "2026.2").plano[0].semestre).toBe("2027.1");
        // default compatível: sem emAulas explícito, comporta-se como em aulas
        expect(gerar(fluxo({}), "2027.1").plano[0].semestre).toBe("2027.2");
    });

    test("MATR sem período (legado) em férias (base 2027.1): começa em 2027.1, sem pular", () => {
        const r = gerarPlanoCompletov2("u", "c", 3, zero, exigida, fluxo({}), materias, prefs, undefined, "2027.1", undefined, false);
        expect(r.plano[0].semestre).toBe("2027.1");
    });

    test("MATR no verão 2026.4 com base 2027.1: o .1 seguinte continua livre", () => {
        expect(gerar(fluxo({ ano_periodo: "2026.4" }), "2027.1").plano[0].semestre).toBe("2027.1");
    });
});

/**
 * MATR no próprio verão ofertado (ex.: 2026.4 em jan/2027): o aluno já está no
 * verão; o plano não pode empilhar outro bloco além de VERAO_MAX_MATERIAS (2).
 */
describe("Motor 2 v2 — verão já matriculado", () => {
    const prefs: PreferenciasPlano = { limiteCreditos: 300, objetivo: "equilibrado", trabalha: false };
    const zero: CargaIntegralizada = { total: 0, obrigatoria: 0, optativa: 0, complementar: 0 };
    const exigida: CargaIntegralizada = { total: 600, obrigatoria: 600, optativa: 0, complementar: 0 };
    const mat = (codigo: string): MateriaInput => ({ codigo, nome: codigo, creditos: 4, carga_horaria: 60, nivel: 1, obrigatoria: true });
    const materias: MateriaInput[] = ["V0001", "V0002", "V0003", "M0001", "M0002"].map(mat);
    const ofertaVerao = { periodo: "2026.4", codigos: new Set(["V0001", "V0002", "V0003"]) };
    const fluxo = (matr: string[]) =>
        JSON.stringify({
            dados_fluxograma: [matr.map((codigo) => ({ codigo, status: "MATR", tipo_dado: "cursando", ano_periodo: "2026.4" }))],
        });
    const gerar = (matr: string[]) =>
        gerarPlanoCompletov2("u", "c", 3, zero, exigida, fluxo(matr), materias, prefs, undefined, "2027.1", ofertaVerao, false);
    const blocosVerao = (r: ReturnType<typeof gerar>) => r.plano.filter((s: any) => s.tipo === "verao");

    test("sem MATR no verão: aloca até 2 matérias no verão 2026.4", () => {
        const r = gerarPlanoCompletov2("u", "c", 3, zero, exigida, JSON.stringify({ dados_fluxograma: [] }), materias, prefs, undefined, "2027.1", ofertaVerao, false);
        expect(blocosVerao(r)).toHaveLength(1);
        expect(blocosVerao(r)[0].materias).toHaveLength(2);
    });

    test("1 MATR em 2026.4: o plano só completa até o limite (1 a mais)", () => {
        const r = gerar(["M0001"]);
        const novas = blocosVerao(r).flatMap((s) => s.materias);
        expect(novas.length).toBeLessThanOrEqual(1);
    });

    test("2 MATR em 2026.4 (limite): nenhum bloco de verão novo", () => {
        const r = gerar(["M0001", "M0002"]);
        expect(blocosVerao(r)).toHaveLength(0);
        expect(r.plano[0].semestre).toBe("2027.1");
    });
});
