/**
 * Verão no calendário (obterVeraoDoCalendario / periodoVigente).
 *
 * Caso real (dez/2026): 2026.2 encerrado, férias, e no dia seguinte abre a
 * matrícula do verão 2026.4 (aulas 11/01 a 17/02/2027). O período vigente passa a
 * ser 2026.4 a partir da abertura da matrícula; o regular de referência continua
 * 2027.1 (base do plano e da oferta).
 */
import {
    limparCachePeriodoLetivo,
    obterVeraoDoCalendario,
    resumirPeriodoLetivo,
    veraoVigente,
    type PeriodoLetivo,
    type VeraoDoCalendario,
} from "../src/services/periodo_letivo.service";

const dia = (iso: string, hora = "12:00:00") => new Date(`${iso}T${hora}-03:00`);

type Linha = { periodo: string; data_inicio: string | null; data_fim: string | null };
type Evento = { periodo: string; tipo: string; executor: string; ordem: number; data_inicio: string | null; data_fim: string | null; fonte?: string };

/** Fake: `from(tabela).select(...)` devolve as linhas da tabela (ou erro). */
function fake(cal: Linha[] | { error: unknown }, eventos: Evento[] | { error: unknown } = []) {
    const responder = (r: any) => (Array.isArray(r) ? { data: r, error: null } : { data: null, error: r.error });
    return {
        from: (tabela: string) => ({
            select: async () => {
                if (tabela === "calendario_academico") return responder(cal);
                if (tabela === "calendario_academico_eventos") return responder(eventos);
                throw new Error(`tabela inesperada ${tabela}`);
            },
        }),
    } as any;
}

const CAL: Linha[] = [
    { periodo: "2026.2", data_inicio: "2026-08-17", data_fim: "2026-12-12" },
    { periodo: "2026.4", data_inicio: "2027-01-11", data_fim: "2027-02-17" },
    { periodo: "2027.1", data_inicio: "2027-03-15", data_fim: "2027-07-17" },
];
const MATRICULA_VERAO: Evento = {
    periodo: "2026.4",
    tipo: "matricula",
    executor: "Estudante",
    ordem: 0,
    data_inicio: "2026-12-22T00:00:00-03:00",
    data_fim: "2026-12-26T23:59:59-03:00",
};

const FERIAS: PeriodoLetivo = { periodo: "2027.1", proximo: "2027.2", emAulas: false, dataInicio: "2027-03-15", dataFim: "2027-07-17", fonte: "calendario" };
const OFERTA = { periodoOferta: "2026.2", ofertaEstimada: true };

beforeEach(() => limparCachePeriodoLetivo());

describe("obterVeraoDoCalendario", () => {
    it("acha o verão 2026.4 com datas e janela de matrícula", async () => {
        const v = await obterVeraoDoCalendario(fake(CAL, [MATRICULA_VERAO]), dia("2026-12-21"));
        expect(v?.periodo).toBe("2026.4");
        expect(v?.dataInicio).toBe("2027-01-11");
        expect(v?.dataFim).toBe("2027-02-17");
        expect(v?.janelas.matricula).toEqual({ inicio: "2026-12-22T00:00:00-03:00", fim: "2026-12-26T23:59:59-03:00" });
    });

    it("verão que já acabou não vale", async () => {
        expect(await obterVeraoDoCalendario(fake(CAL), dia("2027-02-20"))).toBeNull();
    });

    it("só com eventos (aulas ainda sem data): vale enquanto algum evento não acabou", async () => {
        const v = await obterVeraoDoCalendario(fake([], [MATRICULA_VERAO]), dia("2026-12-21"));
        expect(v?.periodo).toBe("2026.4");
        expect(v?.dataInicio).toBeNull();
    });

    it("sem verão cadastrado → null", async () => {
        expect(await obterVeraoDoCalendario(fake(CAL.filter((l) => !l.periodo.endsWith(".4"))), dia("2026-12-21"))).toBeNull();
    });

    it("erro no calendário → null, sem lançar", async () => {
        expect(await obterVeraoDoCalendario(fake({ error: { message: "x" } }), dia("2026-12-21"))).toBeNull();
    });

    it("tabela de eventos com erro: verão só com as datas das aulas", async () => {
        const v = await obterVeraoDoCalendario(fake(CAL, { error: { message: "sem tabela" } }), dia("2026-12-21"));
        expect(v?.periodo).toBe("2026.4");
        expect(v?.janelas.matricula).toBeNull();
    });
});

describe("periodoVigente com o verão", () => {
    const verao = async (agora: Date): Promise<VeraoDoCalendario | null> =>
        obterVeraoDoCalendario(fake(CAL, [MATRICULA_VERAO]), agora);

    it("21/12, férias, matrícula do verão abre amanhã: vigente ainda é o regular", async () => {
        const agora = dia("2026-12-21");
        const r = resumirPeriodoLetivo(FERIAS, OFERTA, undefined, agora, await verao(agora));
        expect(r.periodoVigente).toBe("2027.1");
        expect(r.verao?.periodo).toBe("2026.4");
        expect(r.verao?.vigente).toBe(false);
        expect(r.fase).toBe("ferias");
        expect(r.periodo).toBe("2027.1");
    });

    it("22/12, matrícula do verão aberta: vigente 2026.4, fase matrícula do verão", async () => {
        const agora = dia("2026-12-22", "09:00:00");
        const r = resumirPeriodoLetivo(FERIAS, OFERTA, undefined, agora, await verao(agora));
        expect(r.periodoVigente).toBe("2026.4");
        expect(r.verao?.vigente).toBe(true);
        expect(r.fase).toBe("matricula");
        expect(r.origemFase).toBe("verao");
        // a base do plano/oferta não muda
        expect(r.periodo).toBe("2027.1");
    });

    it("entre o fim da matrícula e o início das aulas do verão: continua vigente, fase férias", async () => {
        const agora = dia("2027-01-05");
        const r = resumirPeriodoLetivo(FERIAS, OFERTA, undefined, agora, await verao(agora));
        expect(r.periodoVigente).toBe("2026.4");
        expect(r.fase).toBe("ferias");
        expect(r.origemFase).toBe("verao");
    });

    it("aulas do verão: vigente 2026.4, fase em aulas", async () => {
        const agora = dia("2027-01-20");
        const r = resumirPeriodoLetivo(FERIAS, OFERTA, undefined, agora, await verao(agora));
        expect(r.periodoVigente).toBe("2026.4");
        expect(r.fase).toBe("em_aulas");
        expect(r.origemFase).toBe("verao");
    });

    it("depois do verão: volta para o regular", async () => {
        const agora = dia("2027-02-20");
        const r = resumirPeriodoLetivo(FERIAS, OFERTA, undefined, agora, await verao(agora));
        expect(r.periodoVigente).toBe("2027.1");
        expect(r.verao).toBeNull();
    });

    it("regular em aulas: o verão nunca é o vigente", () => {
        const v: VeraoDoCalendario = {
            periodo: "2026.4",
            dataInicio: "2027-01-11",
            dataFim: "2027-02-17",
            janelas: { matricula: { inicio: "2026-12-01T00:00:00-03:00", fim: null }, rematricula: null, matriculaExtraordinaria: null },
        };
        expect(veraoVigente(v, dia("2026-12-05"), true)).toBe(false);
        expect(veraoVigente(v, dia("2026-12-05"), false)).toBe(true);
    });
});
