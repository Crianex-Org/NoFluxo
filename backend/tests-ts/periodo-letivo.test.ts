/**
 * obterPeriodoLetivo — período letivo de referência do plano e do montador, lido da
 * tabela `calendario_academico` (periodo 'AAAA.N', data_inicio, data_fim).
 *
 * Regra central: entre dois períodos (férias) o sistema já mira o PRÓXIMO. Em
 * 20/12/2026, com 2026.2 encerrado e 2027.1 começando em março, a base é 2027.1.
 */

import {
    obterPeriodoLetivo,
    limparCachePeriodoLetivo,
    proximoPeriodo,
    periodoAnterior,
    ordemPeriodo,
    resolverPeriodoDeOferta,
    resumirPeriodoLetivo,
    type PeriodoLetivo,
} from "../src/services/periodo_letivo.service";

type Linha = { periodo: string; ano: number; data_inicio: string; data_fim: string };

/** Cliente fake: `from('calendario_academico').select(...)` devolve as linhas (ou erro). */
function fakeSupabase(resposta: Linha[] | { error: unknown } | Error, chamadas?: { n: number }) {
    return {
        from: (tabela: string) => {
            if (chamadas) chamadas.n++;
            if (tabela !== "calendario_academico") throw new Error(`tabela inesperada ${tabela}`);
            return {
                select: async () => {
                    if (resposta instanceof Error) throw resposta;
                    if (!Array.isArray(resposta)) return { data: null, error: resposta.error };
                    return { data: resposta, error: null };
                },
            };
        },
    } as any;
}

const CALENDARIO: Linha[] = [
    { periodo: "2026.1", ano: 2026, data_inicio: "2026-03-16", data_fim: "2026-07-18" },
    { periodo: "2026.2", ano: 2026, data_inicio: "2026-08-17", data_fim: "2026-12-12" },
    { periodo: "2026.4", ano: 2026, data_inicio: "2027-01-11", data_fim: "2027-02-17" },
    { periodo: "2027.1", ano: 2027, data_inicio: "2027-03-15", data_fim: "2027-07-17" },
];

/** Meio-dia em Brasília (15h UTC) do dia informado. */
function dia(iso: string): Date {
    return new Date(`${iso}T15:00:00Z`);
}

beforeEach(() => limparCachePeriodoLetivo());

describe("utilitários de período", () => {
    it("proximoPeriodo: AAAA.1 → AAAA.2 → (AAAA+1).1", () => {
        expect(proximoPeriodo("2026.1")).toBe("2026.2");
        expect(proximoPeriodo("2026.2")).toBe("2027.1");
    });

    it("periodoAnterior: AAAA.2 → AAAA.1 → (AAAA-1).2", () => {
        expect(periodoAnterior("2026.2")).toBe("2026.1");
        expect(periodoAnterior("2026.1")).toBe("2025.2");
    });

    it("ordemPeriodo conta semestres regulares consecutivos; inválido/verão = null", () => {
        expect(ordemPeriodo("2027.1")! - ordemPeriodo("2026.2")!).toBe(1);
        expect(ordemPeriodo("2027.2")! - ordemPeriodo("2026.2")!).toBe(2);
        expect(ordemPeriodo("2026.4")).toBeNull();
        expect(ordemPeriodo("abc")).toBeNull();
        expect(ordemPeriodo(undefined)).toBeNull();
    });
});

describe("obterPeriodoLetivo", () => {
    it("dentro de um período: ele mesmo, em aulas", async () => {
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2026-09-10"));
        expect(r).toEqual({
            periodo: "2026.2",
            proximo: "2027.1",
            emAulas: true,
            dataInicio: "2026-08-17",
            dataFim: "2026-12-12",
            fonte: "calendario",
        });
    });

    it("limites do intervalo contam como em aulas", async () => {
        expect((await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2026-08-17"))).periodo).toBe("2026.2");
        limparCachePeriodoLetivo();
        expect((await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2026-12-12"))).emAulas).toBe(true);
    });

    it("férias (20/12/2026): o PRÓXIMO período, 2027.1, fora de aulas", async () => {
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2026-12-20"));
        expect(r.periodo).toBe("2027.1");
        expect(r.proximo).toBe("2027.2");
        expect(r.emAulas).toBe(false);
        expect(r.fonte).toBe("calendario");
        expect(r.dataInicio).toBe("2027-03-15");
    });

    it("ignora .4 (verão) mesmo dentro das datas dele", async () => {
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2027-01-20"));
        expect(r.periodo).toBe("2027.1");
        expect(r.emAulas).toBe(false);
    });

    it("usa a data de Brasília, não a UTC", async () => {
        // 13/12/2026 01:00 UTC = 12/12 22:00 em Brasília: ainda último dia de 2026.2.
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), new Date("2026-12-13T01:00:00Z"));
        expect(r.periodo).toBe("2026.2");
        expect(r.emAulas).toBe(true);
    });

    it("depois do último período do calendário: sucessor por fórmula", async () => {
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2027-08-01"));
        expect(r).toMatchObject({ periodo: "2027.2", proximo: "2028.1", emAulas: false, fonte: "fallback-sucessor" });
    });

    it("tabela vazia: fórmula por mês com aviso", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const r = await obterPeriodoLetivo(fakeSupabase([]), dia("2026-12-20"));
        expect(r).toMatchObject({ periodo: "2026.2", proximo: "2027.1", fonte: "fallback-mes" });
        expect(warn).toHaveBeenCalled();
        warn.mockRestore();
    });

    it("erro do supabase (error ou exceção): fórmula por mês, nunca lança", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const r1 = await obterPeriodoLetivo(fakeSupabase({ error: { message: "x" } }), dia("2026-03-01"));
        expect(r1).toMatchObject({ periodo: "2026.1", fonte: "fallback-mes" });
        limparCachePeriodoLetivo();
        const r2 = await obterPeriodoLetivo(fakeSupabase(new Error("rede caiu")), dia("2026-08-01"));
        expect(r2).toMatchObject({ periodo: "2026.2", fonte: "fallback-mes" });
        warn.mockRestore();
    });

    it("memoriza o resultado do calendário e limparCache força nova leitura", async () => {
        const chamadas = { n: 0 };
        const sb = fakeSupabase(CALENDARIO, chamadas);
        await obterPeriodoLetivo(sb, dia("2026-12-20"));
        await obterPeriodoLetivo(sb, dia("2026-12-20"));
        expect(chamadas.n).toBe(1);
        limparCachePeriodoLetivo();
        await obterPeriodoLetivo(sb, dia("2026-12-20"));
        expect(chamadas.n).toBe(2);
    });

    it("não reaproveita memo de outro dia", async () => {
        const sb = fakeSupabase(CALENDARIO);
        expect((await obterPeriodoLetivo(sb, dia("2026-09-10"))).periodo).toBe("2026.2");
        expect((await obterPeriodoLetivo(sb, dia("2026-12-20"))).periodo).toBe("2027.1");
    });

    it("não seleciona a coluna `ano` (não usada)", async () => {
        let colunas = "";
        const sb = {
            from: () => ({
                select: async (c: string) => {
                    colunas = c;
                    return { data: CALENDARIO, error: null };
                },
            }),
        } as any;
        await obterPeriodoLetivo(sb, dia("2026-09-10"));
        expect(colunas.split(",").map((s) => s.trim())).not.toContain("ano");
    });

    it("fallback-mes é memorizado: uma leitura e um só console.warn na janela", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const chamadas = { n: 0 };
        const sb = fakeSupabase([], chamadas);
        await obterPeriodoLetivo(sb, dia("2026-12-20"));
        await obterPeriodoLetivo(sb, dia("2026-12-20"));
        expect(chamadas.n).toBe(1);
        expect(warn).toHaveBeenCalledTimes(1);
        warn.mockRestore();
    });
});

/** Calendário velho ou com buraco não pode prender o sistema num período errado. */
describe("obterPeriodoLetivo — calendário velho/com buraco", () => {
    let warn: jest.SpyInstance;
    beforeEach(() => {
        warn = jest.spyOn(console, "warn").mockImplementation(() => {});
    });
    afterEach(() => warn.mockRestore());

    it("tabela só até 2026.2 em mar/2028: não devolve 2027.1 (sucessor velho), devolve 2028.1", async () => {
        const velho = CALENDARIO.filter((l) => l.periodo <= "2026.2");
        const r = await obterPeriodoLetivo(fakeSupabase(velho), dia("2028-03-20"));
        expect(r.periodo).toBe("2028.1");
        expect(r.proximo).toBe("2028.2");
        expect(r.fonte).not.toBe("calendario");
    });

    it("falta 2026.2 em 10/09/2026: devolve 2026.2, não pula para 2027.1", async () => {
        const comBuraco = CALENDARIO.filter((l) => l.periodo !== "2026.2");
        const r = await obterPeriodoLetivo(fakeSupabase(comBuraco), dia("2026-09-10"));
        expect(r.periodo).toBe("2026.2");
        expect(r.fonte).not.toBe("calendario");
    });

    it("2026.2 com data_fim nula em 10/09/2026: não some (sem buraco silencioso)", async () => {
        const semFim = CALENDARIO.map((l) => (l.periodo === "2026.2" ? { ...l, data_fim: null as unknown as string } : l));
        const r = await obterPeriodoLetivo(fakeSupabase(semFim), dia("2026-09-10"));
        expect(r.periodo).toBe("2026.2");
        expect(r.emAulas).toBe(true);
        expect(warn).toHaveBeenCalled();
    });

    it("2026.2 com data_fim nula em 20/12/2026: fim estimado em 125 dias já passou → 2027.1, fora de aulas", async () => {
        const semFim = CALENDARIO.map((l) => (l.periodo === "2026.2" ? { ...l, data_fim: null as unknown as string } : l));
        const r = await obterPeriodoLetivo(fakeSupabase(semFim), dia("2026-12-20"));
        expect(r.periodo).toBe("2027.1");
        expect(r.emAulas).toBe(false);
        expect(r.fonte).toBe("calendario");
    });

    it("data_fim nula: fim estimado nunca passa da véspera do próximo período cadastrado", async () => {
        const proximoCedo: Linha[] = [
            { periodo: "2026.2", ano: 2026, data_inicio: "2026-08-17", data_fim: null as unknown as string },
            { periodo: "2027.1", ano: 2027, data_inicio: "2026-11-01", data_fim: "2027-03-01" },
        ];
        const r = await obterPeriodoLetivo(fakeSupabase(proximoCedo), dia("2026-11-01"));
        expect(r).toMatchObject({ periodo: "2027.1", emAulas: true });
    });

    it("2026.1 em aulas no começo de julho (fórmula diria .2) continua 2026.1", async () => {
        const r = await obterPeriodoLetivo(fakeSupabase(CALENDARIO), dia("2026-07-10"));
        expect(r).toMatchObject({ periodo: "2026.1", emAulas: true, fonte: "calendario" });
    });
});

/** Fake de `turmas`: `.select().eq('ano_periodo', p).limit(1)` → linhas daquele período. */
function fakeTurmas(periodosComTurma: string[] | Error, chamadas?: { n: number }) {
    return {
        from: (tabela: string) => {
            if (tabela !== "turmas") throw new Error(`tabela inesperada ${tabela}`);
            if (chamadas) chamadas.n++;
            let periodo = "";
            const b: any = {
                select: () => b,
                eq: (_c: string, v: string) => {
                    periodo = v;
                    return b;
                },
                limit: async () => {
                    if (periodosComTurma instanceof Error) return { data: null, error: { message: periodosComTurma.message } };
                    return { data: periodosComTurma.includes(periodo) ? [{ id_materia: 1 }] : [], error: null };
                },
            };
            return b;
        },
    } as any;
}

describe("resolverPeriodoDeOferta", () => {
    const FERIAS: PeriodoLetivo = { periodo: "2027.1", proximo: "2027.2", emAulas: false, dataInicio: "2027-03-15", dataFim: "2027-07-17", fonte: "calendario" };
    const AULAS: PeriodoLetivo = { periodo: "2026.2", proximo: "2027.1", emAulas: true, dataInicio: "2026-08-17", dataFim: "2026-12-12", fonte: "calendario" };

    it("em aulas: o próprio período, sem estimativa (nem consulta turmas)", async () => {
        const chamadas = { n: 0 };
        expect(await resolverPeriodoDeOferta(fakeTurmas([], chamadas), AULAS)).toEqual({ periodoOferta: "2026.2", ofertaEstimada: false });
        expect(chamadas.n).toBe(0);
    });

    it("férias com turmas do próximo publicadas: usa o próximo", async () => {
        expect(await resolverPeriodoDeOferta(fakeTurmas(["2026.2", "2027.1"]), FERIAS)).toEqual({ periodoOferta: "2027.1", ofertaEstimada: false });
    });

    it("férias sem turma do próximo: usa o anterior, marcado como estimativa", async () => {
        expect(await resolverPeriodoDeOferta(fakeTurmas(["2026.2"]), FERIAS)).toEqual({ periodoOferta: "2026.2", ofertaEstimada: true });
    });

    it("erro na consulta: fica no período de referência, sem estimativa, nunca lança", async () => {
        expect(await resolverPeriodoDeOferta(fakeTurmas(new Error("x")), FERIAS)).toEqual({ periodoOferta: "2027.1", ofertaEstimada: false });
    });

    it("memoriza a checagem; limparCachePeriodoLetivo força nova consulta", async () => {
        const chamadas = { n: 0 };
        const sb = fakeTurmas(["2026.2"], chamadas);
        await resolverPeriodoDeOferta(sb, FERIAS);
        await resolverPeriodoDeOferta(sb, FERIAS);
        expect(chamadas.n).toBe(1);
        limparCachePeriodoLetivo();
        await resolverPeriodoDeOferta(sb, FERIAS);
        expect(chamadas.n).toBe(2);
    });

    it("resumirPeriodoLetivo expõe periodoOferta e ofertaEstimada mantendo os campos antigos", () => {
        expect(resumirPeriodoLetivo(FERIAS, { periodoOferta: "2026.2", ofertaEstimada: true })).toEqual({
            periodo: "2027.1",
            proximo: "2027.2",
            emAulas: false,
            fonte: "calendario",
            periodoOferta: "2026.2",
            ofertaEstimada: true,
            // sem janelas (ver periodo-letivo-fase.test.ts): fase só por emAulas
            dataInicio: "2027-03-15",
            dataFim: "2027-07-17",
            fase: "ferias",
            origemFase: null,
            janelas: { matricula: null, rematricula: null, matriculaExtraordinaria: null },
            janelasProximo: { matricula: null, rematricula: null, matriculaExtraordinaria: null },
            // sem verão no calendário: o vigente é o regular
            periodoVigente: "2027.1",
            verao: null,
        });
    });
});
