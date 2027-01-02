/**
 * Contrato do período letivo nas rotas do planejamento:
 *  - GET /planejamento/periodo-letivo → { periodo, proximo, emAulas, fonte, periodoOferta,
 *    ofertaEstimada, fase, janelas } (fase/janelas de calendario_academico_eventos);
 *  - POST /planejamento/gerar-plano devolve `periodoLetivo` e rotula o plano a partir
 *    dele (em férias, dez/2026 → 2027.1);
 *  - a oferta usada pelo plano é a do período de referência; em férias, sem nenhuma
 *    turma publicada dele, cai na do período anterior.
 */
import type { Request, Response } from "express";

type Linha = Record<string, any>;
const db: Record<string, Linha[]> = {};
const periodosConsultadosEmTurmas: string[] = [];

// Coluna ausente na linha do teste = default do banco (users/cursos/matrizes/materias: 'unb').
const valorDaColuna = (r: Record<string, any>, c: string) => (c === "universidade" ? r[c] ?? "unb" : r[c]);

/** Query builder mínimo: eq/in filtram, o resto só encadeia. */
function tabela(nome: string) {
    let linhas = [...(db[nome] ?? [])];
    const b: any = {
        select: () => b,
        eq: (col: string, v: unknown) => {
            if (nome === "turmas" && col === "ano_periodo") periodosConsultadosEmTurmas.push(String(v));
            linhas = linhas.filter((l) => valorDaColuna(l, col) === v);
            return b;
        },
        in: (col: string, vs: unknown[]) => {
            linhas = linhas.filter((l) => vs.includes(l[col]));
            return b;
        },
        or: () => b,
        order: () => b,
        limit: () => b,
        ilike: () => b,
        maybeSingle: async () => ({ data: linhas[0] ?? null, error: null }),
        single: async () => ({ data: linhas[0] ?? null, error: null }),
        then: (ok: (v: unknown) => void) => ok({ data: linhas, error: null }),
    };
    return b;
}

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (t: string) => tabela(t),
            rpc: async () => ({ data: null, error: null }),
            auth: { getUser: async () => ({ data: { user: null }, error: null }) },
        }),
    },
}));

jest.mock("../src/utils/controller_logger", () => ({
    createControllerLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), http: jest.fn(), error: jest.fn() }),
}));

const mockCheckAuthorization = jest.fn(async () => true);
jest.mock("../src/utils", () => {
    const actual = jest.requireActual("../src/utils");
    return { ...actual, Utils: { ...actual.Utils, checkAuthorization: () => mockCheckAuthorization() } };
});

jest.mock("../src/utils/ia_acesso", () => ({
    ...jest.requireActual("../src/utils/ia_acesso"),
    autenticarUsuarioIA: async () => null,
}));

const mockObterPeriodoLetivo = jest.fn();
jest.mock("../src/services/periodo_letivo.service", () => ({
    ...jest.requireActual("../src/services/periodo_letivo.service"),
    obterPeriodoLetivo: (...a: unknown[]) => mockObterPeriodoLetivo(...a),
}));

import { PlanejamentoController } from "../src/controllers/PlanejamentoController";
import { limparCachePeriodoLetivo } from "../src/services/periodo_letivo.service";

const rota = (nome: string) => (PlanejamentoController.routes as any)[nome].value;

function mockReqRes(body: any = {}) {
    const req = { body, query: {}, headers: { authorization: "Bearer t", "user-id": "7" } } as unknown as Request;
    const res: any = {
        statusCode: 200,
        body: undefined as any,
        status: jest.fn((c: number) => { res.statusCode = c; return res; }),
        json: jest.fn((b: any) => { res.body = b; return res; }),
    };
    return { req, res: res as Response & typeof res };
}

const FERIAS = {
    periodo: "2027.1",
    proximo: "2027.2",
    emAulas: false,
    dataInicio: "2027-03-15",
    dataFim: "2027-07-17",
    fonte: "calendario",
};

const JANELAS_NULAS = { matricula: null, rematricula: null, matriculaExtraordinaria: null };

/** Janela de matrícula que cobre "agora" (o relógio real do teste). */
const EVENTO_MATRICULA_ABERTA = {
    periodo: "2027.1", tipo: "matricula", executor: "Estudante", ordem: 0,
    data_inicio: "2000-01-01T03:00:00+00:00", data_fim: "2101-01-01T02:59:59+00:00",
};

const BODY_PLANO = {
    curriculoCompleto: "1234/1 - 2020.1",
    completedCodes: [],
    numeroPeriodo: 3,
    preferencias: { limiteCreditos: 24, objetivo: "equilibrado", trabalha: false },
};

beforeEach(() => {
    periodosConsultadosEmTurmas.length = 0;
    limparCachePeriodoLetivo();
    mockCheckAuthorization.mockResolvedValue(true);
    mockObterPeriodoLetivo.mockResolvedValue(FERIAS);
    jest.spyOn(console, "log").mockImplementation(() => {});
    db.dados_users = [{
        id_user: "7",
        semestre_atual: 3,
        carga_horaria_integralizada: { total: 0, obrigatoria: 0, optativa: 0, complementar: 0 },
        fluxograma_atual: JSON.stringify({ dados_fluxograma: [] }),
        preferencias_plano: null,
    }];
    db.matrizes = [{
        id_matriz: 1, id_curso: 9, curriculo_completo: "1234/1 - 2020.1",
        ch_total_exigida: 120, ch_obrigatoria_exigida: 120, ch_optativa_exigida: 0, ch_complementar_exigida: 0,
    }];
    db.materias_por_curso = [
        { id_matriz: 1, id_materia: 10, nivel: 1, tipo_natureza: 0,
          materias: { id_materia: 10, codigo_materia: "AAA0001", nome_materia: "A", carga_horaria: 60, dificuldade_estimada: 3 } },
        { id_matriz: 1, id_materia: 11, nivel: 2, tipo_natureza: 0,
          materias: { id_materia: 11, codigo_materia: "AAA0002", nome_materia: "B", carga_horaria: 60, dificuldade_estimada: 3 } },
    ];
    db.pre_requisitos = [];
    db.co_requisitos = [];
    db.equivalencias = [];
    db.turmas = [{ id_materia: 10, ano_periodo: "2026.2" }];
    db.calendario_academico_eventos = [];
    db.calendario_academico = [];
});

afterEach(() => jest.restoreAllMocks());

describe("GET /planejamento/periodo-letivo", () => {
    it("é público: responde 200 mesmo sem autorização (visitantes usam turmas)", async () => {
        mockCheckAuthorization.mockResolvedValue(false);
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.statusCode).toBe(200);
        expect(mockCheckAuthorization).not.toHaveBeenCalled();
        expect(mockObterPeriodoLetivo).toHaveBeenCalled();
    });

    it("200 com exatamente { periodo, proximo, emAulas, fonte, periodoOferta, ofertaEstimada, dataInicio, dataFim, fase, origemFase, janelas, janelasProximo }", async () => {
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({
            periodo: "2027.1", proximo: "2027.2", emAulas: false, fonte: "calendario",
            periodoOferta: "2026.2", ofertaEstimada: true,
            dataInicio: "2027-03-15", dataFim: "2027-07-17",
            fase: "ferias", origemFase: null, janelas: JANELAS_NULAS, janelasProximo: JANELAS_NULAS,
            periodoVigente: "2027.1", verao: null,
        });
    });

    it("com janela de matrícula do período em curso: fase 'matricula' e janelas em -03:00", async () => {
        db.calendario_academico_eventos = [EVENTO_MATRICULA_ABERTA];
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.body).toMatchObject({
            fase: "matricula",
            janelas: { ...JANELAS_NULAS, matricula: { inicio: "2000-01-01T00:00:00-03:00", fim: "2100-12-31T23:59:59-03:00" } },
        });
    });

    it("eventos de outro período não contam", async () => {
        db.calendario_academico_eventos = [{ ...EVENTO_MATRICULA_ABERTA, periodo: "2026.2" }];
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.body).toMatchObject({ fase: "ferias", janelas: JANELAS_NULAS });
    });

    it("janela do PRÓXIMO período aberta: fase dela, origemFase 'proximo', em janelasProximo", async () => {
        db.calendario_academico_eventos = [{ ...EVENTO_MATRICULA_ABERTA, periodo: "2027.2" }];
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.body).toMatchObject({
            fase: "matricula",
            origemFase: "proximo",
            janelas: JANELAS_NULAS,
            janelasProximo: { ...JANELAS_NULAS, matricula: { inicio: "2000-01-01T00:00:00-03:00", fim: "2100-12-31T23:59:59-03:00" } },
        });
    });

    it("verão no calendário com matrícula aberta: periodoVigente é o verão, base continua a regular", async () => {
        db.calendario_academico = [{ periodo: "2026.4", data_inicio: "2100-01-11", data_fim: "2100-02-17" }];
        db.calendario_academico_eventos = [{ ...EVENTO_MATRICULA_ABERTA, periodo: "2026.4" }];
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.body).toMatchObject({
            periodo: "2027.1",
            periodoVigente: "2026.4",
            fase: "matricula",
            origemFase: "verao",
            verao: { periodo: "2026.4", dataInicio: "2100-01-11", dataFim: "2100-02-17", vigente: true },
        });
    });

    it("férias com turma do próximo publicada: periodoOferta = periodo, sem estimativa", async () => {
        db.turmas.push({ id_materia: 11, ano_periodo: "2027.1" });
        const { req, res } = mockReqRes();
        await rota("periodo-letivo")(req, res);
        expect(res.body).toMatchObject({ periodoOferta: "2027.1", ofertaEstimada: false });
    });
});

describe("POST /planejamento/gerar-plano", () => {
    it("inclui periodoLetivo e, sem MATR, começa o plano no período de referência", async () => {
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.periodoLetivo).toEqual({
            periodo: "2027.1", proximo: "2027.2", emAulas: false, fonte: "calendario",
            periodoOferta: "2026.2", ofertaEstimada: true,
            dataInicio: "2027-03-15", dataFim: "2027-07-17",
            fase: "ferias", origemFase: null, janelas: JANELAS_NULAS, janelasProximo: JANELAS_NULAS,
            periodoVigente: "2027.1", verao: null,
        });
        expect(res.body.plano[0].semestre).toBe("2027.1");
    });

    it("periodoLetivo traz a fase derivada de calendario_academico_eventos", async () => {
        db.calendario_academico_eventos = [EVENTO_MATRICULA_ABERTA];
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.periodoLetivo.fase).toBe("matricula");
        expect(res.body.periodoLetivo.janelas.matricula).toEqual({ inicio: "2000-01-01T00:00:00-03:00", fim: "2100-12-31T23:59:59-03:00" });
    });

    it("verão no calendário sem oferta do aluno: coluna de verão vazia antes do 2027.1", async () => {
        db.calendario_academico = [{ periodo: "2026.4", data_inicio: "2100-01-11", data_fim: "2100-02-17" }];
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.plano[0]).toMatchObject({ tipo: "verao", semestre: "2026.4", materias: [] });
        expect(res.body.plano[1].semestre).toBe("2027.1");
    });

    it("MATR sem período (legado) em férias não pula o semestre de referência", async () => {
        db.dados_users[0].fluxograma_atual = JSON.stringify({
            dados_fluxograma: [[{ codigo: "AAA0002", status: "MATR", tipo_dado: "cursando" }]],
        });
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(res.statusCode).toBe(200);
        expect(res.body.plano[0].semestre).toBe("2027.1");
    });

    it("em férias, sem turma publicada do próximo período, usa a oferta do anterior", async () => {
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(periodosConsultadosEmTurmas).toEqual(expect.arrayContaining(["2027.1", "2026.2"]));
    });

    it("em férias, com oferta do próximo período publicada, não consulta o anterior", async () => {
        db.turmas.push({ id_materia: 11, ano_periodo: "2027.1" });
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(periodosConsultadosEmTurmas).toContain("2027.1");
        expect(periodosConsultadosEmTurmas).not.toContain("2026.2");
    });

    it("em aulas, não cai na oferta do período anterior", async () => {
        mockObterPeriodoLetivo.mockResolvedValue({ ...FERIAS, periodo: "2026.2", proximo: "2027.1", emAulas: true });
        db.turmas = [];
        const { req, res } = mockReqRes(BODY_PLANO);
        await rota("gerar-plano")(req, res);
        expect(periodosConsultadosEmTurmas).not.toContain("2026.1");
        expect(res.body.plano[0].semestre).toBe("2026.2");
    });
});
