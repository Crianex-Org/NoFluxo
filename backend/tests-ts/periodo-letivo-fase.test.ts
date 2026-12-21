/**
 * Fase do período letivo (matrícula / rematrícula / matrícula extraordinária / em aulas /
 * férias) a partir de `public.calendario_academico_eventos`
 * (supabase/migrations/20261220130000_calendario_academico_eventos.sql).
 *
 * - derivarFase: função pura, limites inclusivos, janelas nulas/semiabertas, sobreposição;
 * - obterJanelasMatricula: lê os eventos do período resolvido, escolhe executor
 *   'Estudante' (ou 'Estudante/Coordenação' na extraordinária), a menor `ordem` e, no
 *   empate, fonte 'manual' antes de 'scraper';
 *   nunca lança, memoriza e é zerada por limparCachePeriodoLetivo;
 * - resumirPeriodoLetivo: contrato com `fase` e `janelas`, sem perder os campos antigos.
 */

import {
    derivarFase,
    derivarFaseComOrigem,
    obterJanelasMatricula,
    resumirPeriodoLetivo,
    limparCachePeriodoLetivo,
    JANELAS_VAZIAS,
    type JanelasMatricula,
    type PeriodoLetivo,
} from "../src/services/periodo_letivo.service";

type Evento = {
    periodo: string;
    tipo: string;
    executor: string;
    ordem: number;
    data_inicio: string | null;
    data_fim: string | null;
    fonte?: string;
};

/**
 * Cliente fake: `from('calendario_academico_eventos').select(...).in('periodo', [p, prox])`
 * devolve os eventos desses períodos (ou erro / exceção).
 */
function fakeEventos(resposta: Evento[] | { error: unknown } | Error, chamadas?: { n: number; periodos: string[]; colunas?: string[] }) {
    return {
        from: (tabela: string) => {
            if (tabela !== "calendario_academico_eventos") throw new Error(`tabela inesperada ${tabela}`);
            if (chamadas) chamadas.n++;
            const b: any = {
                select: (colunas: string) => {
                    chamadas?.colunas?.push(colunas);
                    return b;
                },
                in: async (col: string, vs: string[]) => {
                    if (chamadas) chamadas.periodos.push(vs.join(","));
                    if (resposta instanceof Error) throw resposta;
                    if (!Array.isArray(resposta)) return { data: null, error: resposta.error };
                    return { data: resposta.filter((e) => vs.includes((e as any)[col])), error: null };
                },
            };
            return b;
        },
    } as any;
}

/** Eventos de 2027.1 como o scraper/loader grava (timestamptz em UTC). */
const EVENTOS_2027_1: Evento[] = [
    { periodo: "2027.1", tipo: "matricula", executor: "Estudante", ordem: 0, data_inicio: "2027-02-24T03:00:00+00:00", data_fim: "2027-03-02T02:59:59+00:00" },
    { periodo: "2027.1", tipo: "matricula", executor: "Coordenação", ordem: 0, data_inicio: "2027-02-20T03:00:00+00:00", data_fim: "2027-02-22T02:59:59+00:00" },
    { periodo: "2027.1", tipo: "rematricula", executor: "Estudante", ordem: 0, data_inicio: "2027-03-05T03:00:00+00:00", data_fim: "2027-03-09T02:59:59+00:00" },
    { periodo: "2027.1", tipo: "matricula_extraordinaria", executor: "Estudante/ Coordenação", ordem: 0, data_inicio: "2027-03-10T03:00:00+00:00", data_fim: "2027-03-16T02:59:59+00:00" },
    { periodo: "2027.1", tipo: "periodo_aulas", executor: "", ordem: 0, data_inicio: "2027-03-15T03:00:00+00:00", data_fim: "2027-07-17T02:59:59+00:00" },
    { periodo: "2026.2", tipo: "matricula", executor: "Estudante", ordem: 0, data_inicio: "2026-07-20T03:00:00+00:00", data_fim: "2026-07-25T02:59:59+00:00" },
];

const JANELAS_2027_1: JanelasMatricula = {
    matricula: { inicio: "2027-02-24T00:00:00-03:00", fim: "2027-03-01T23:59:59-03:00" },
    rematricula: { inicio: "2027-03-05T00:00:00-03:00", fim: "2027-03-08T23:59:59-03:00" },
    matriculaExtraordinaria: { inicio: "2027-03-10T00:00:00-03:00", fim: "2027-03-15T23:59:59-03:00" },
};

/** Meio-dia em Brasília (15h UTC) do dia informado. */
function dia(iso: string): Date {
    return new Date(`${iso}T15:00:00Z`);
}

beforeEach(() => limparCachePeriodoLetivo());

describe("derivarFase", () => {
    const J = (inicio: string | null, fim: string | null) => ({ inicio, fim });
    const SO_MATRICULA = (inicio: string | null, fim: string | null): JanelasMatricula => ({
        ...JANELAS_VAZIAS,
        matricula: J(inicio, fim),
    });

    it("sem janelas: em_aulas / ferias só por emAulas", () => {
        expect(derivarFase(dia("2026-12-20"), false, JANELAS_VAZIAS)).toBe("ferias");
        expect(derivarFase(dia("2026-09-10"), true, JANELAS_VAZIAS)).toBe("em_aulas");
    });

    it("dentro de cada janela: a fase da janela", () => {
        expect(derivarFase(dia("2027-02-25"), false, JANELAS_2027_1)).toBe("matricula");
        expect(derivarFase(dia("2027-03-06"), false, JANELAS_2027_1)).toBe("rematricula");
        expect(derivarFase(dia("2027-03-12"), false, JANELAS_2027_1)).toBe("matricula_extraordinaria");
    });

    it("entre janelas: cai em emAulas", () => {
        expect(derivarFase(dia("2027-03-03"), false, JANELAS_2027_1)).toBe("ferias");
        expect(derivarFase(dia("2027-03-20"), true, JANELAS_2027_1)).toBe("em_aulas");
        expect(derivarFase(dia("2027-02-10"), false, JANELAS_2027_1)).toBe("ferias");
    });

    it("limites inclusivos (instante exato do início e do fim)", () => {
        const janelas = SO_MATRICULA("2027-02-24T00:00:00-03:00", "2027-03-01T23:59:59-03:00");
        expect(derivarFase(new Date("2027-02-24T03:00:00Z"), false, janelas)).toBe("matricula");
        expect(derivarFase(new Date("2027-03-02T02:59:59Z"), false, janelas)).toBe("matricula");
        expect(derivarFase(new Date("2027-02-24T02:59:59.999Z"), false, janelas)).toBe("ferias");
        expect(derivarFase(new Date("2027-03-02T02:59:59.001Z"), false, janelas)).toBe("ferias");
    });

    it("janela só com início: vale de início em diante", () => {
        const janelas = SO_MATRICULA("2027-02-24T00:00:00-03:00", null);
        expect(derivarFase(dia("2027-02-23"), false, janelas)).toBe("ferias");
        expect(derivarFase(dia("2030-01-01"), true, janelas)).toBe("matricula");
    });

    it("janela só com fim: vale até o fim", () => {
        const janelas = SO_MATRICULA(null, "2027-03-01T23:59:59-03:00");
        expect(derivarFase(dia("2020-01-01"), false, janelas)).toBe("matricula");
        expect(derivarFase(dia("2027-03-02"), false, janelas)).toBe("ferias");
    });

    it("janela sem início nem fim (ou com datas inválidas) não vale", () => {
        expect(derivarFase(dia("2027-02-25"), false, SO_MATRICULA(null, null))).toBe("ferias");
        expect(derivarFase(dia("2027-02-25"), true, SO_MATRICULA("lixo", "também"))).toBe("em_aulas");
    });

    it("extraordinária tem precedência sobre em_aulas (sobrepõe o início das aulas)", () => {
        expect(derivarFase(dia("2027-03-15"), true, JANELAS_2027_1)).toBe("matricula_extraordinaria");
    });

    it("sobreposição entre janelas: matricula > rematricula > extraordinária", () => {
        const tudo = J("2027-01-01T00:00:00-03:00", "2027-12-31T23:59:59-03:00");
        expect(derivarFase(dia("2027-05-01"), true, { matricula: tudo, rematricula: tudo, matriculaExtraordinaria: tudo })).toBe("matricula");
        expect(derivarFase(dia("2027-05-01"), true, { matricula: null, rematricula: tudo, matriculaExtraordinaria: tudo })).toBe("rematricula");
    });
});

describe("obterJanelasMatricula", () => {
    it("sem eventos do período: janelas todas null", async () => {
        expect(await obterJanelasMatricula(fakeEventos([]), "2027.1")).toEqual({ janelas: JANELAS_VAZIAS, janelasProximo: JANELAS_VAZIAS });
    });

    it("eventos de 2027.1: executor Estudante, ISO com -03:00, ignora outros períodos/executores", async () => {
        expect((await obterJanelasMatricula(fakeEventos(EVENTOS_2027_1), "2027.1")).janelas).toEqual(JANELAS_2027_1);
    });

    it("mais de um evento do mesmo tipo: o de menor ordem", async () => {
        const eventos: Evento[] = [
            { periodo: "2027.1", tipo: "rematricula", executor: "Estudante", ordem: 2, data_inicio: "2027-04-01T03:00:00+00:00", data_fim: null },
            { periodo: "2027.1", tipo: "rematricula", executor: "Estudante", ordem: 1, data_inicio: "2027-03-05T03:00:00+00:00", data_fim: null },
        ];
        const r = (await obterJanelasMatricula(fakeEventos(eventos), "2027.1")).janelas;
        expect(r.rematricula).toEqual({ inicio: "2027-03-05T00:00:00-03:00", fim: null });
    });

    it("empate de executor e ordem: fonte 'manual' vence 'scraper' (e o select pede fonte)", async () => {
        // o scraper grava 'Estudante/Coordenação' (sem espaço); uma linha manual com
        // 'Estudante/ Coordenação' normaliza para o mesmo executor e ordem
        const eventos: Evento[] = [
            { periodo: "2027.1", tipo: "matricula_extraordinaria", executor: "Estudante/Coordenação", ordem: 0, fonte: "scraper", data_inicio: "2027-03-10T03:00:00+00:00", data_fim: null },
            { periodo: "2027.1", tipo: "matricula_extraordinaria", executor: "Estudante/ Coordenação", ordem: 0, fonte: "manual", data_inicio: "2027-03-11T03:00:00+00:00", data_fim: null },
        ];
        const chamadas = { n: 0, periodos: [] as string[], colunas: [] as string[] };
        const r = (await obterJanelasMatricula(fakeEventos(eventos, chamadas), "2027.1")).janelas;
        expect(r.matriculaExtraordinaria).toEqual({ inicio: "2027-03-11T00:00:00-03:00", fim: null });
        expect(chamadas.colunas[0]).toMatch(/\bfonte\b/);
        // a preferência de executor e a ordem continuam antes da fonte
        limparCachePeriodoLetivo();
        const r2 = (
            await obterJanelasMatricula(
                fakeEventos([
                    { ...eventos[1], executor: "Estudante", ordem: 0 },
                    { ...eventos[0], ordem: 0 },
                    { periodo: "2027.1", tipo: "rematricula", executor: "Estudante", ordem: 1, fonte: "manual", data_inicio: "2027-04-01T03:00:00+00:00", data_fim: null },
                    { periodo: "2027.1", tipo: "rematricula", executor: "Estudante", ordem: 0, fonte: "scraper", data_inicio: "2027-03-05T03:00:00+00:00", data_fim: null },
                ]),
                "2027.1"
            )
        ).janelas;
        expect(r2.matriculaExtraordinaria).toEqual({ inicio: "2027-03-10T00:00:00-03:00", fim: null });
        expect(r2.rematricula).toEqual({ inicio: "2027-03-05T00:00:00-03:00", fim: null });
    });

    it("aceita variação de caixa/espaço/acento no executor", async () => {
        const eventos: Evento[] = [
            { periodo: "2027.1", tipo: "matricula_extraordinaria", executor: "estudante /coordenacao", ordem: 0, data_inicio: "2027-03-10T03:00:00+00:00", data_fim: null },
        ];
        const r = (await obterJanelasMatricula(fakeEventos(eventos), "2027.1")).janelas;
        expect(r.matriculaExtraordinaria).toEqual({ inicio: "2027-03-10T00:00:00-03:00", fim: null });
    });

    it("evento sem nenhuma data válida não vira janela", async () => {
        const eventos: Evento[] = [
            { periodo: "2027.1", tipo: "matricula", executor: "Estudante", ordem: 0, data_inicio: null, data_fim: null },
        ];
        expect((await obterJanelasMatricula(fakeEventos(eventos), "2027.1")).janelas.matricula).toBeNull();
    });

    it("erro do supabase (ex.: tabela inexistente): janelas null, nunca lança", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        expect(await obterJanelasMatricula(fakeEventos({ error: { message: 'relation "calendario_academico_eventos" does not exist' } }), "2027.1")).toEqual({ janelas: JANELAS_VAZIAS, janelasProximo: JANELAS_VAZIAS });
        limparCachePeriodoLetivo();
        expect(await obterJanelasMatricula(fakeEventos(new Error("rede")), "2027.1")).toEqual({ janelas: JANELAS_VAZIAS, janelasProximo: JANELAS_VAZIAS });
        warn.mockRestore();
    });

    it("busca também o próximo período: janelasProximo (de 2027.1 quando a referência é 2026.2)", async () => {
        const r = await obterJanelasMatricula(fakeEventos(EVENTOS_2027_1), "2026.2", "2027.1");
        expect(r.janelasProximo).toEqual(JANELAS_2027_1);
        expect(r.janelas.matricula).toEqual({ inicio: "2026-07-20T00:00:00-03:00", fim: "2026-07-24T23:59:59-03:00" });
        expect(r.janelas.rematricula).toBeNull();
    });

    it("memoriza por período; limparCachePeriodoLetivo força nova consulta", async () => {
        const chamadas = { n: 0, periodos: [] as string[] };
        const sb = fakeEventos(EVENTOS_2027_1, chamadas);
        await obterJanelasMatricula(sb, "2027.1");
        await obterJanelasMatricula(sb, "2027.1");
        expect(chamadas.n).toBe(1);
        await obterJanelasMatricula(sb, "2026.2");
        // uma consulta só, com o período e o próximo
        expect(chamadas.periodos).toEqual(["2027.1,2027.2", "2026.2,2027.1"]);
        limparCachePeriodoLetivo();
        await obterJanelasMatricula(sb, "2026.2");
        expect(chamadas.n).toBe(3);
    });
});

describe("resumirPeriodoLetivo com fase e janelas", () => {
    const FERIAS: PeriodoLetivo = { periodo: "2027.1", proximo: "2027.2", emAulas: false, dataInicio: "2027-03-15", dataFim: "2027-07-17", fonte: "calendario" };
    const AULAS: PeriodoLetivo = { ...FERIAS, emAulas: true };
    const OFERTA = { periodoOferta: "2026.2", ofertaEstimada: true };

    it("2026-12-20 sem eventos: fase 'ferias', janelas todas null, campos antigos preservados", async () => {
        const janelas = await obterJanelasMatricula(fakeEventos([]), FERIAS.periodo);
        expect(resumirPeriodoLetivo(FERIAS, OFERTA, janelas, dia("2026-12-20"))).toEqual({
            periodo: "2027.1",
            proximo: "2027.2",
            emAulas: false,
            fonte: "calendario",
            periodoOferta: "2026.2",
            ofertaEstimada: true,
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

    it.each([
        ["2027-02-25", FERIAS, "matricula"],
        ["2027-03-12", FERIAS, "matricula_extraordinaria"],
        ["2027-03-20", AULAS, "em_aulas"],
    ] as const)("eventos de 2027.1 em %s → %s", async (data, pl, fase) => {
        const janelas = await obterJanelasMatricula(fakeEventos(EVENTOS_2027_1), pl.periodo);
        const r = resumirPeriodoLetivo(pl, OFERTA, janelas, dia(data));
        expect(r.fase).toBe(fase);
        expect(r.origemFase).toBe(fase === "em_aulas" ? null : "periodo");
        expect(r.janelas).toEqual(JANELAS_2027_1);
    });

    it("erro do supabase na tabela de eventos: fase por emAulas", async () => {
        const warn = jest.spyOn(console, "warn").mockImplementation(() => {});
        const janelas = await obterJanelasMatricula(fakeEventos({ error: { message: "x" } }), "2027.1");
        expect(resumirPeriodoLetivo(AULAS, OFERTA, janelas, dia("2027-03-12")).fase).toBe("em_aulas");
        expect(resumirPeriodoLetivo(FERIAS, OFERTA, janelas, dia("2027-02-25")).fase).toBe("ferias");
        warn.mockRestore();
    });

    it("sem janelas informadas (chamada antiga): janelas null e fase por emAulas", () => {
        const r = resumirPeriodoLetivo(AULAS, OFERTA);
        expect(r.fase).toBe("em_aulas");
        expect(r.origemFase).toBeNull();
        expect(r.janelas).toEqual(JANELAS_VAZIAS);
        expect(r.janelasProximo).toEqual(JANELAS_VAZIAS);
    });
});

describe("janelas do próximo período (matrícula de P+1 durante as aulas de P)", () => {
    /** 2026.1 em aulas até 18/07/2026; PDF de matrícula de 2026.2 publicado em 25/06. */
    const AULAS_2026_1: PeriodoLetivo = { periodo: "2026.1", proximo: "2026.2", emAulas: true, dataInicio: "2026-03-16", dataFim: "2026-07-18", fonte: "calendario" };
    const OFERTA = { periodoOferta: "2026.1", ofertaEstimada: false };
    const EVENTOS: Evento[] = [
        { periodo: "2026.2", tipo: "matricula", executor: "Estudante", ordem: 0, data_inicio: "2026-06-29T03:00:00+00:00", data_fim: "2026-07-04T02:59:59+00:00" },
        { periodo: "2026.2", tipo: "rematricula", executor: "Estudante", ordem: 0, data_inicio: "2026-08-03T03:00:00+00:00", data_fim: "2026-08-07T02:59:59+00:00" },
    ];

    it("derivarFase: janela do próximo aberta vale quando nenhuma do período está aberta", () => {
        const prox: JanelasMatricula = { ...JANELAS_VAZIAS, matricula: { inicio: "2026-06-29T00:00:00-03:00", fim: "2026-07-03T23:59:59-03:00" } };
        expect(derivarFase(dia("2026-06-30"), true, JANELAS_VAZIAS, prox)).toBe("matricula");
        expect(derivarFase(dia("2026-07-10"), true, JANELAS_VAZIAS, prox)).toBe("em_aulas");
    });

    it("derivarFase: qualquer janela do período vence as do próximo", () => {
        const tudo = { inicio: "2026-01-01T00:00:00-03:00", fim: "2026-12-31T23:59:59-03:00" };
        const periodo: JanelasMatricula = { ...JANELAS_VAZIAS, matriculaExtraordinaria: tudo };
        const prox: JanelasMatricula = { ...JANELAS_VAZIAS, matricula: tudo };
        expect(derivarFaseComOrigem(dia("2026-06-30"), true, periodo, prox)).toEqual({ fase: "matricula_extraordinaria", origemFase: "periodo" });
        expect(derivarFaseComOrigem(dia("2026-06-30"), true, JANELAS_VAZIAS, prox)).toEqual({ fase: "matricula", origemFase: "proximo" });
        expect(derivarFaseComOrigem(dia("2026-06-30"), false, JANELAS_VAZIAS, JANELAS_VAZIAS)).toEqual({ fase: "ferias", origemFase: null });
    });

    it("2026-06-30, aulas de 2026.1, matrícula de 2026.2 aberta → 'matricula' com origemFase 'proximo'", async () => {
        const cal = await obterJanelasMatricula(fakeEventos(EVENTOS), "2026.1", "2026.2");
        const r = resumirPeriodoLetivo(AULAS_2026_1, OFERTA, cal, dia("2026-06-30"));
        expect(r).toMatchObject({
            periodo: "2026.1",
            emAulas: true,
            dataInicio: "2026-03-16",
            dataFim: "2026-07-18",
            fase: "matricula",
            origemFase: "proximo",
            janelas: JANELAS_VAZIAS,
        });
        expect(r.janelasProximo.matricula).toEqual({ inicio: "2026-06-29T00:00:00-03:00", fim: "2026-07-03T23:59:59-03:00" });
    });

    it("em aulas sem janela aberta → 'em_aulas', origemFase null", async () => {
        const cal = await obterJanelasMatricula(fakeEventos(EVENTOS), "2026.1", "2026.2");
        expect(resumirPeriodoLetivo(AULAS_2026_1, OFERTA, cal, dia("2026-06-10"))).toMatchObject({ fase: "em_aulas", origemFase: null });
    });

    it("férias com janela do período de referência aberta → fase dela, origemFase 'periodo'", async () => {
        const FERIAS: PeriodoLetivo = { periodo: "2027.1", proximo: "2027.2", emAulas: false, dataInicio: "2027-03-15", dataFim: "2027-07-17", fonte: "calendario" };
        const cal = await obterJanelasMatricula(fakeEventos(EVENTOS_2027_1), "2027.1", "2027.2");
        expect(resumirPeriodoLetivo(FERIAS, OFERTA, cal, dia("2027-03-06"))).toMatchObject({ fase: "rematricula", origemFase: "periodo" });
    });

    it("fallback sem calendário: dataInicio/dataFim null", () => {
        const fb: PeriodoLetivo = { periodo: "2026.2", proximo: "2027.1", emAulas: true, dataInicio: null, dataFim: null, fonte: "fallback-mes" };
        expect(resumirPeriodoLetivo(fb, OFERTA)).toMatchObject({ dataInicio: null, dataFim: null });
    });
});
