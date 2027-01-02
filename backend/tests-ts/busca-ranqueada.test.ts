/**
 * Busca ranqueada (services/agente/busca_ranqueada.ts; plano
 * plans/2026-11-24_darcy-busca-ranqueada-optativas.md): nota combinada,
 * optativas comparadas direto com os termos, módulo livre sem genéricas,
 * filtros do aluno antes do corte e cotas por tipo de pedido.
 *
 * Vetores de 3 dimensões: o termo [1,0,0] é "IA"; quanto mais perto do eixo x,
 * mais pertinente.
 */

type Row = Record<string, any>;
const db: Record<string, Row[]> = {
    materias_vetorizadas: [],
    materias: [],
    turmas: [],
    pre_requisitos: [],
    equivalencias: [],
};
const consultas: string[] = [];

// Coluna ausente na linha do teste = default do banco (users/cursos/matrizes/materias: 'unb').
const valorDaColuna = (r: Record<string, any>, c: string) => (c === "universidade" ? r[c] ?? "unb" : r[c]);

function makeTable(nome: string) {
    return {
        select(_cols: string) {
            consultas.push(nome);
            const eqs: Array<[string, any]> = [];
            const ins: Array<[string, any[]]> = [];
            let single = false;
            const b: any = {
                eq(c: string, v: any) { eqs.push([c, v]); return b; },
                in(c: string, vs: any[]) { ins.push([c, vs]); return b; },
                or() { return b; },
                order() { return b; },
                limit() { return b; },
                maybeSingle() { single = true; return b; },
                then(resolve: (v: any) => any) {
                    const out = (db[nome] ?? []).filter(
                        (r) => eqs.every(([c, v]) => valorDaColuna(r, c) === v) && ins.every(([c, vs]) => vs.includes(r[c]))
                    );
                    return resolve({ data: single ? out[0] ?? null : out, error: null });
                },
            };
            return b;
        },
    };
}

// Período letivo de referência (o serviço real lê calendario_academico): 2026.2 em
// aulas por padrão; `mockPeriodo` troca para simular férias.
const mockPeriodo = { periodo: "2026.2", emAulas: true };
jest.mock("../src/services/periodo_letivo.service", () => {
    const real = jest.requireActual("../src/services/periodo_letivo.service");
    return {
        ...real,
        obterPeriodoLetivo: async () => {
            const { periodo, emAulas } = mockPeriodo;
            return { periodo, proximo: real.proximoPeriodo(periodo), emAulas, dataInicio: null, dataFim: null, fonte: "calendario" };
        },
    };
});

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (t: string) => makeTable(t),
        }),
    },
}));

import {
    buscarRanqueado,
    ehDisciplinaGenerica,
    notaCombinada,
    ranquearPorVetor,
    vetoresDasOptativas,
    _limparCacheVetores,
    codigosComTurmaNoPeriodo,
} from "../src/services/agente/busca_ranqueada";
import { limparCachePeriodoLetivo } from "../src/services/periodo_letivo.service";
import { lerBuscaDetalhada, type BuscaDetalhada } from "../src/services/sabia.service";
import type { MatrizDoAluno } from "../src/services/agente/matriz_optativas";

/** Vetor de pertinência p ao termo [1,0,0] (cosseno = p). */
const vetor = (p: number) => `[${p},${Math.sqrt(1 - p * p)},0]`;

let idSeq = 0;
function materia(codigo: string, opts: { pertinencia?: number; turma?: boolean; preReq?: string; equivalencia?: unknown } = {}) {
    const id = ++idSeq;
    db.materias.push({ id_materia: id, codigo_materia: codigo });
    if (opts.pertinencia != null) db.materias_vetorizadas.push({ codigo_materia: codigo, embedding: vetor(opts.pertinencia) });
    if (opts.turma) db.turmas.push({ id_materia: id, ano_periodo: "2026.2" });
    if (opts.preReq) db.pre_requisitos.push({ id_materia: id, expressao_logica: opts.preReq });
    if (opts.equivalencia) db.equivalencias.push({ id_materia: id, expressao_logica: opts.equivalencia });
}

function matriz(over: Partial<MatrizDoAluno> = {}): MatrizDoAluno {
    return {
        origem: "servidor",
        universidade: "unb",
        curriculoCompleto: "1856/3",
        optativas: new Map(),
        obrigatorias: new Set(),
        concluidas: new Set(),
        emCurso: new Set(),
        noPlano: new Set(),
        equivaleA: new Map(),
        ...over,
    };
}

const optativa = (codigo: string, nome: string) => [codigo, { codigo, nome, cargaHoraria: 60 }] as const;

/** Python com modo detalhado: um termo, vetor [1,0,0], e as candidatas do catálogo dadas. */
function sabiaCom(candidatas: Array<{ codigo: string; nome: string; s: number }>) {
    const det: BuscaDetalhada = {
        termos: ["inteligência artificial"],
        vetoresTermos: [[1, 0, 0]],
        candidatas: candidatas.map((c) => ({ codigo: c.codigo, nome: c.nome, semelhancas: [c.s] })),
    };
    return { buscarMateriasDetalhado: jest.fn(async () => det) };
}

beforeEach(() => {
    for (const k of Object.keys(db)) db[k].length = 0;
    consultas.length = 0;
    idSeq = 0;
    _limparCacheVetores();
    limparCachePeriodoLetivo();
    mockPeriodo.periodo = "2026.2";
    mockPeriodo.emAulas = true;
});

describe("codigosComTurmaNoPeriodo em férias", () => {
    it("sem turma publicada do próximo período (2027.1), usa a oferta do anterior (2026.2)", async () => {
        mockPeriodo.periodo = "2027.1";
        mockPeriodo.emAulas = false;
        materia("CIC0287", { turma: true }); // turma em 2026.2
        materia("CIC0306");
        expect(await codigosComTurmaNoPeriodo(["CIC0287", "CIC0306"], "unb")).toEqual(new Set(["CIC0287"]));
    });

    it("com turma do próximo período publicada, usa a dele", async () => {
        mockPeriodo.periodo = "2027.1";
        mockPeriodo.emAulas = false;
        materia("CIC0287", { turma: true }); // 2026.2
        materia("CIC0306");
        db.turmas.push({ id_materia: 2, ano_periodo: "2027.1" });
        expect(await codigosComTurmaNoPeriodo(["CIC0287", "CIC0306"], "unb")).toEqual(new Set(["CIC0306"]));
    });
});

describe("nota e genéricas", () => {
    it("nota = maior semelhança + 0,01 por termo adicional pertinente (até 3)", () => {
        expect(notaCombinada([0.8])).toBe(0.8);
        expect(notaCombinada([0.8, 0.75, 0.6])).toBe(0.81);
        expect(notaCombinada([0.8, 0.75, 0.74, 0.73, 0.72])).toBe(0.83);
        expect(notaCombinada([])).toBe(0);
    });

    it("genérica pelo nome, sem acento e caixa; conteúdo de verdade não", () => {
        expect(ehDisciplinaGenerica("Monitoria em Inteligência Artificial")).toBe(true);
        expect(ehDisciplinaGenerica("PRÁTICAS DE EXTENSÃO EM IA 1")).toBe(true);
        expect(ehDisciplinaGenerica("ATIVIDADE DE EXTENSÃO")).toBe(true);
        expect(ehDisciplinaGenerica("Redes Neurais Artificiais")).toBe(false);
        expect(ehDisciplinaGenerica("Projeto Integrador em IA 1")).toBe(false);
    });

    it("ranqueia pelo cosseno com cada termo", () => {
        const r = ranquearPorVetor([[1, 0, 0]], new Map([["A", [0.6, 0.8, 0]], ["B", [0.9, 0.43589, 0]]]));
        expect(r.map((x) => x.codigo)).toEqual(["B", "A"]);
        expect(r[0].nota).toBeCloseTo(0.9, 3);
    });
});

describe("vetoresDasOptativas", () => {
    it("lê só os códigos pedidos, uma vez por hora; código sem vetor também vai para o cache", async () => {
        materia("CIC0287", { pertinencia: 0.8 });
        const a = await vetoresDasOptativas(["cic0287", "CIC0306"], "unb", 1000);
        expect([...a.keys()]).toEqual(["CIC0287"]);
        const leituras = consultas.filter((c) => c === "materias_vetorizadas").length;

        await vetoresDasOptativas(["CIC0287", "CIC0306"], "unb", 2000);
        expect(consultas.filter((c) => c === "materias_vetorizadas").length).toBe(leituras);

        await vetoresDasOptativas(["CIC0287"], "unb", 1000 + 61 * 60 * 1000);
        expect(consultas.filter((c) => c === "materias_vetorizadas").length).toBe(leituras + 1);
    });
});

describe("buscarRanqueado", () => {
    it("a optativa entra mesmo fora das candidatas do catálogo e mesmo com nota menor que um módulo livre (caso CIC0287)", async () => {
        materia("CIC0287", { pertinencia: 0.82, turma: true });
        materia("ICE0006", { turma: true });
        const r = await buscarRanqueado({
            termos: ["inteligência artificial"],
            tipo: "ambos",
            matriz: matriz({ optativas: new Map([optativa("CIC0287", "REDES NEURAIS")]) }),
            apenasComOferta: true,
            // O catálogo só traz a matéria de outro curso, com nota maior.
            sabia: sabiaCom([{ codigo: "ICE0006", nome: "FORMACAO EM IA", s: 0.85 }]),
        });
        expect(r!.optativas.map((o) => o.codigo)).toEqual(["CIC0287"]);
        expect(r!.moduloLivre.map((m) => m.codigo)).toEqual(["ICE0006"]);
    });

    it("limiar: tira a optativa pouco pertinente (absoluto e relativo à melhor)", async () => {
        materia("CIC0287", { pertinencia: 0.84 });
        materia("CIC0235", { pertinencia: 0.786 }); // Teleinformática e Redes 1 em "redes neurais"
        materia("CIC0286", { pertinencia: 0.81 });
        const r = await buscarRanqueado({
            termos: ["redes neurais"],
            tipo: "optativas",
            matriz: matriz({
                optativas: new Map([optativa("CIC0287", "RN"), optativa("CIC0235", "TR1"), optativa("CIC0286", "AM")]),
            }),
            apenasComOferta: false,
            sabia: sabiaCom([]),
        });
        expect(r!.optativas.map((o) => o.codigo)).toEqual(["CIC0287", "CIC0286"]);
    });

    it("genérica sai só do módulo livre; optativa com nome de monitoria continua", async () => {
        materia("CIC0519", { pertinencia: 0.83 });
        const r = await buscarRanqueado({
            termos: ["ia"],
            tipo: "ambos",
            matriz: matriz({ optativas: new Map([optativa("CIC0519", "MONITORIA EM LINGUAGENS PARA IA")]) }),
            apenasComOferta: false,
            sabia: sabiaCom([
                { codigo: "ICE0013", nome: "PRÁTICAS DE EXTENSÃO EM INTELIGÊNCIA ARTIFICIAL 1", s: 0.84 },
                { codigo: "FGA0442", nome: "MONITORIA EM INTELIGÊNCIA ARTIFICIAL", s: 0.83 },
                { codigo: "DPG0508", nome: "CIBERNÉTICA E APRENDIZAGEM DE MÁQUINAS", s: 0.82 },
            ]),
        });
        expect(r!.optativas.map((o) => o.codigo)).toEqual(["CIC0519"]);
        expect(r!.moduloLivre.map((m) => m.codigo)).toEqual(["DPG0508"]);
    });

    it("cotas por tipo; 'modulo_livre' nem lê os vetores das optativas", async () => {
        const opts = new Map<string, any>();
        for (let i = 0; i < 12; i++) {
            const c = `OPT${String(i).padStart(4, "0")}`;
            materia(c, { pertinencia: 0.85 - i * 0.002 });
            opts.set(c, { codigo: c, nome: c, cargaHoraria: 60 });
        }
        const catalogo = Array.from({ length: 10 }, (_, i) => ({ codigo: `OUT${String(i).padStart(4, "0")}`, nome: `X${i}`, s: 0.85 - i * 0.002 }));
        const base = { termos: ["ia"], matriz: matriz({ optativas: opts }), apenasComOferta: false };

        const ambos = await buscarRanqueado({ ...base, tipo: "ambos", sabia: sabiaCom(catalogo) });
        expect([ambos!.optativas.length, ambos!.moduloLivre.length]).toEqual([8, 5]);

        const soOpt = await buscarRanqueado({ ...base, tipo: "optativas", sabia: sabiaCom(catalogo) });
        expect([soOpt!.optativas.length, soOpt!.moduloLivre.length]).toEqual([8, 0]);

        _limparCacheVetores();
        consultas.length = 0;
        const sabia = sabiaCom(catalogo);
        const soMl = await buscarRanqueado({ ...base, tipo: "modulo_livre", sabia });
        expect([soMl!.optativas.length, soMl!.moduloLivre.length]).toEqual([0, 8]);
        expect(consultas).not.toContain("materias_vetorizadas");
        expect(sabia.buscarMateriasDetalhado).toHaveBeenCalledWith(["ia"], { candidatasPorTermo: 60 });
    });

    it("Montador filtra por turma; fora dele, marca tem_turma_no_periodo", async () => {
        materia("CIC0287", { pertinencia: 0.84, turma: true });
        materia("CIC0193", { pertinencia: 0.83 });
        const base = {
            termos: ["ia"],
            tipo: "optativas" as const,
            matriz: matriz({ optativas: new Map([optativa("CIC0287", "RN"), optativa("CIC0193", "SI")]) }),
            sabia: sabiaCom([]),
        };
        const montador = await buscarRanqueado({ ...base, apenasComOferta: true });
        expect(montador!.optativas.map((o) => o.codigo)).toEqual(["CIC0287"]);

        const plano = await buscarRanqueado({ ...base, apenasComOferta: false });
        expect(plano!.optativas.map((o) => [o.codigo, o.tem_turma_no_periodo])).toEqual([
            ["CIC0287", true],
            ["CIC0193", false],
        ]);
    });

    it("já cursada e já no plano vão para nao_recomendaveis; pré-requisito pendente é marcado", async () => {
        materia("CIC0286", { pertinencia: 0.84 });
        materia("CIC0193", { pertinencia: 0.835 });
        materia("CIC0287", { pertinencia: 0.83, preReq: "CIC0286" });
        materia("CIC0288", { pertinencia: 0.825 });
        const r = await buscarRanqueado({
            termos: ["ia"],
            tipo: "optativas",
            matriz: matriz({
                optativas: new Map([optativa("CIC0286", "AM"), optativa("CIC0193", "SI"), optativa("CIC0287", "RN"), optativa("CIC0288", "IAG")]),
                emCurso: new Set(["CIC0193"]),
                noPlano: new Set(["CIC0288"]),
            }),
            apenasComOferta: false,
            sabia: sabiaCom([]),
        });
        expect(r!.optativas.map((o) => [o.codigo, o.pre_requisito_pendente])).toEqual([
            ["CIC0286", undefined],
            ["CIC0287", "CIC0286"],
        ]);
        expect(r!.naoRecomendaveis).toEqual([
            { codigo: "CIC0193", nome: "SI", motivo: "em_curso" },
            { codigo: "CIC0288", nome: "IAG", motivo: "ja_adicionada_ao_plano" },
        ]);
        expect(r!.optativasJaCursadas).toBe(true);
        expect(r!.moduloLivreJaCursado).toBe(false);
    });

    it("substituta conta como a optativa (equivale_a), sem aparecer junto da original; prefere a que tem turma", async () => {
        materia("DPG0781", { pertinencia: 0.84 });
        materia("CIC0190", { pertinencia: 0.83, turma: true });
        const r = await buscarRanqueado({
            termos: ["ia"],
            tipo: "optativas",
            matriz: matriz({
                optativas: new Map([optativa("DPG0781", "SISTEMAS MULTIAGENTES")]),
                equivaleA: new Map([["CIC0190", "DPG0781"]]),
            }),
            apenasComOferta: false,
            sabia: sabiaCom([{ codigo: "CIC0190", nome: "INTRODUÇÃO A SISTEMAS MULTIAGENTE", s: 0.83 }]),
        });
        expect(r!.optativas.map((o) => [o.codigo, o.equivale_a, o.tem_turma_no_periodo])).toEqual([["CIC0190", "DPG0781", true]]);
    });

    it("dispensada por equivalência do que o aluno cursou sai das duas listas", async () => {
        materia("OPT0001", { pertinencia: 0.84, equivalencia: "CIC0004" });
        materia("OUT0001", { equivalencia: "CIC0004" });
        const r = await buscarRanqueado({
            termos: ["ia"],
            tipo: "ambos",
            matriz: matriz({ optativas: new Map([optativa("OPT0001", "X")]), concluidas: new Set(["CIC0004"]) }),
            apenasComOferta: false,
            sabia: sabiaCom([{ codigo: "OUT0001", nome: "Y", s: 0.83 }]),
        });
        expect(r!.optativas).toEqual([]);
        expect(r!.moduloLivre).toEqual([]);
        expect([r!.optativasJaCursadas, r!.moduloLivreJaCursado]).toEqual([true, true]);
    });

    it("módulo livre dispensado por equivalência não marca as optativas como já cursadas (caso banco de dados)", async () => {
        materia("FGA0060", { equivalencia: "CIC0097" });
        const r = await buscarRanqueado({
            termos: ["banco de dados"],
            tipo: "ambos",
            matriz: matriz({ obrigatorias: new Set(["CIC0097"]), concluidas: new Set(["CIC0097"]) }),
            apenasComOferta: false,
            sabia: sabiaCom([
                { codigo: "CIC0097", nome: "BANCOS DE DADOS", s: 0.86 },
                { codigo: "FGA0060", nome: "BANCO DE DADOS", s: 0.85 },
            ]),
        });
        expect(r!.optativasJaCursadas).toBe(false);
        expect(r!.moduloLivreJaCursado).toBe(true);
        expect(r!.obrigatoriasDoTema.map((o) => o.codigo)).toEqual(["CIC0097"]);
    });

    it("obrigatórias do tema vêm à parte; nunca como optativa nem módulo livre", async () => {
        const r = await buscarRanqueado({
            termos: ["banco de dados"],
            tipo: "ambos",
            matriz: matriz({ obrigatorias: new Set(["CIC0097"]) }),
            apenasComOferta: false,
            sabia: sabiaCom([
                { codigo: "CIC0097", nome: "BANCOS DE DADOS", s: 0.86 },
                { codigo: "FGA0137", nome: "SISTEMAS DE BANCO DE DADOS 1", s: 0.84 },
            ]),
        });
        expect(r!.obrigatoriasDoTema).toEqual([{ codigo: "CIC0097", nome: "BANCOS DE DADOS" }]);
        expect(r!.moduloLivre.map((m) => m.codigo)).toEqual(["FGA0137"]);
        expect(r!.optativas).toEqual([]);
    });

    it("sem o modo detalhado (Python antigo ou mock sem o método): null, e quem chama segue o caminho antigo", async () => {
        const base = { termos: ["ia"], tipo: "ambos" as const, matriz: matriz(), apenasComOferta: false };
        expect(await buscarRanqueado({ ...base, sabia: {} })).toBeNull();
        expect(await buscarRanqueado({ ...base, sabia: { buscarMateriasDetalhado: async () => null } })).toBeNull();
    });
});

describe("lerBuscaDetalhada", () => {
    it("aceita o formato detalhado e alinha as semelhanças aos termos", () => {
        const r = lerBuscaDetalhada({
            termos: ["a", "b"],
            vetores_termos: [[1, 0], [0, 1]],
            candidatas: [
                { codigo: " cic0287", nome: "RN", semelhancas: [0.7] },
                { codigo: "invalido", nome: "?", semelhancas: [0.9, 0.9] },
            ],
        });
        expect(r).toEqual({ termos: ["a", "b"], vetoresTermos: [[1, 0], [0, 1]], candidatas: [{ codigo: "CIC0287", nome: "RN", semelhancas: [0.7, 0] }] });
    });

    it("resposta do Python antigo ou de falha vira null", () => {
        expect(lerBuscaDetalhada({ materias: [] })).toBeNull();
        expect(lerBuscaDetalhada({ vetores_termos: [], candidatas: [] })).toBeNull();
        expect(lerBuscaDetalhada({ vetores_termos: [["x"]], candidatas: [] })).toBeNull();
        expect(lerBuscaDetalhada(null)).toBeNull();
    });
});
