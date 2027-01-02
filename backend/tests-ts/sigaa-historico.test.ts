/**
 * Histórico do SIGAA da UFRN no formato do parser de PDF (EPIC #394, F5). Nada sai para a UFRN:
 * o fetch e o Supabase são falsos.
 */
import {
    LIMITE_COMPONENTES_AVULSOS,
    SITUACOES_MATRICULA,
    completarComponentes,
    criarApiHistoricoUfrn,
    criarCatalogoSupabase,
    mencaoDaMedia,
    montarHistorico,
    type ApiHistoricoUfrn,
    type ComponenteUfrn,
    type MatriculaUfrn,
} from "../src/services/sigaa_historico.service";

const MATRIZ = { id_curso: 1000000003, nome_curso: "TECNOLOGIA DA INFORMACAO", curriculo_completo: "1000000003/03 - 2019.1 - NOTURNO" };
const CATALOGO = new Map<string, ComponenteUfrn>([
    ["10", { codigo: "IMD0017", nome: "PRATICAS DE LEITURA", carga_horaria: 30 }],
    ["20", { codigo: "IMD0028", nome: "ESTRUTURAS DE DADOS", carga_horaria: 90 }],
    ["30", { codigo: "DIM0541.1", nome: "COMPONENTE COM PONTO", carga_horaria: 60 }],
]);
const mat = (id: number, ano: number, periodo: number, sit: number, extra: Partial<MatriculaUfrn> = {}): MatriculaUfrn => ({
    "id-componente": id,
    ano,
    periodo,
    "id-situacao-matricula": sit,
    ...extra,
});
const montar = (matriculas: MatriculaUfrn[], extra: Partial<Parameters<typeof montarHistorico>[0]> = {}) =>
    montarHistorico({ matriculas, componentes: CATALOGO, matriz: MATRIZ, matricula: "20250000000", cargaHoraria: null, ira: null, ...extra });

describe("montarHistorico", () => {
    it("converte situações, ordena por período e resolve a matriz para o casar_disciplinas", () => {
        const r = montar([
            mat(20, 2025, 2, 2),
            mat(10, 2025, 1, 4, { "media-final": 8.5, "carga-horaria": 30 }),
            mat(30, 2025, 1, 7, { "media-final": "3,2" }),
            mat(20, 2025, 1, 5),
        ]);
        if (!r.ok) throw new Error("esperava ok");
        const h = r.historico;
        expect(h.extracted_data.map((d) => [d.ano_periodo, d.codigo, d.status, d.mencao])).toEqual([
            ["2025.1", "DIM0541.1", "REPF", "3,2"],
            ["2025.1", "IMD0017", "APR", "8,5"],
            ["2025.1", "IMD0028", "TRANC", "-"],
            ["2025.2", "IMD0028", "MATR", "-"],
        ]);
        expect(h.extracted_data.every((d) => d.tipo_dado === "Disciplina Regular")).toBe(true);
        expect(h.extracted_data[1]).toMatchObject({ carga_horaria: 30, creditos: 2, nome: "PRATICAS DE LEITURA" });
        expect(h).toMatchObject({
            curso_extraido: MATRIZ.nome_curso,
            matriz_curricular: MATRIZ.curriculo_completo,
            matriz_selecionada: MATRIZ.curriculo_completo,
            id_curso_selecionado: MATRIZ.id_curso,
            semestre_atual: "2025.2",
            numero_semestre: 2,
            equivalencias_pdf: [],
            full_text: "",
        });
    });

    it("descarta matrículas que nunca valeram (em espera, excluída, indeferida, transferida)", () => {
        const r = montar([1, 10, 11, 16, 23].map((s) => mat(10, 2025, 1, s)));
        expect(r.ok && r.historico.extracted_data).toEqual([]);
    });

    it("situação fora da tabela: erro explícito com os ids, nada convertido", () => {
        expect(montar([mat(10, 2025, 1, 4), mat(10, 2025, 1, 77), mat(20, 2025, 1, 55)])).toEqual({
            ok: false,
            situacoesDesconhecidas: [55, 77],
        });
    });

    it("componente sem código fica fora e é contado", () => {
        const r = montar([mat(10, 2025, 1, 4), mat(999, 2025, 1, 4)]);
        expect(r.ok && [r.historico.extracted_data.length, r.foraDoCatalogo]).toEqual([1, 1]);
    });

    it("IRA no item do parser e CH integralizada por natureza", () => {
        const r = montar([mat(10, 2025, 1, 4)], {
            ira: 8.1234,
            cargaHoraria: { "ch-total-integralizada": 600, "ch-optativa-integralizada": 120, "ch-complementar-integralizada": 30 },
        });
        if (!r.ok) throw new Error("esperava ok");
        expect(r.historico.extracted_data.at(-1)).toMatchObject({ tipo_dado: "IRA", IRA: "IRA", valor: 8.1234, valor_texto: "8,1234" });
        expect(r.historico.carga_horaria_integralizada).toEqual({ obrigatoria: 450, optativa: 120, complementar: 30, total: 600 });
    });

    it("cada situação aprovada da UFRN integraliza; reprovações e trancamento não", () => {
        const aprovam = Object.entries(SITUACOES_MATRICULA).filter(([, s]) => s && ["APR", "CUMP", "DISP"].includes(s)).map(([id]) => Number(id));
        expect(aprovam.sort((a, b) => a - b)).toEqual([4, 21, 22, 24, 28, 30, 31]);
    });
});

describe("mencaoDaMedia", () => {
    it.each([
        [8.5, "8,5"],
        ["7", "7,0"],
        ["6,25", "6,3"],
        [{ valor: 9 }, "9,0"],
        [null, "-"],
        ["", "-"],
    ])("%j → %s", (v, esperado) => expect(mencaoDaMedia(v)).toBe(esperado));
});

describe("completarComponentes", () => {
    it("busca na API só o que falta, até o limite, e ignora falhas", async () => {
        const pedidos: number[] = [];
        const api = {
            componente: async (_t: string, id: number) => {
                pedidos.push(id);
                if (id === 41) throw new Error("404");
                return { codigo: `AVU${id}`, nome: "AVULSO", carga_horaria: 60 };
            },
        } as unknown as ApiHistoricoUfrn;
        const matriculas = [10, 40, 41, ...Array.from({ length: LIMITE_COMPONENTES_AVULSOS + 5 }, (_, i) => 100 + i)].map((id) =>
            mat(id, 2025, 1, 4),
        );
        const mapa = await completarComponentes(api, "tok", matriculas, CATALOGO);
        expect(pedidos).toHaveLength(LIMITE_COMPONENTES_AVULSOS);
        expect(pedidos).not.toContain(10);
        expect(mapa.get("40")?.codigo).toBe("AVU40");
        expect(mapa.has("41")).toBe(false);
    });
});

describe("criarApiHistoricoUfrn", () => {
    function fetchFalso(respostas: Record<string, unknown>) {
        const pedidos: { url: string; headers: Record<string, string> }[] = [];
        const f = (async (url: string, init?: { headers?: Record<string, string> }) => {
            pedidos.push({ url, headers: init?.headers ?? {} });
            const chave = Object.keys(respostas).find((k) => url.includes(k));
            const corpo = chave === undefined ? undefined : respostas[chave];
            return {
                ok: corpo !== undefined,
                status: corpo === undefined ? 403 : 200,
                text: async () => (corpo === undefined ? "" : JSON.stringify(corpo)),
            };
        }) as unknown as typeof fetch;
        return { f, pedidos };
    }

    it("pagina as matrículas com o token do aluno e a API key", async () => {
        const cheia = Array.from({ length: 100 }, (_, i) => mat(i, 2025, 1, 4));
        const { f, pedidos } = fetchFalso({ "offset=0": cheia, "offset=100": [mat(500, 2025, 2, 2)] });
        const api = criarApiHistoricoUfrn("chave-api", f);
        expect(await api.matriculasComponentes("AT", "1001")).toHaveLength(101);
        expect(pedidos.map((p) => new URL(p.url).pathname)).toEqual(["/matricula/v1/matriculas-componentes", "/matricula/v1/matriculas-componentes"]);
        expect(pedidos[0].url).toContain("id-discente=1001");
        expect(pedidos[0].headers).toMatchObject({ Authorization: "Bearer AT", "x-api-key": "chave-api" });
    });

    it("componente, carga horária e IRA (índice 2); erro HTTP vira exceção sem corpo", async () => {
        const { f } = fetchFalso({
            "componentes-curriculares/7": { codigo: "imd0017 ", nome: "Práticas", "carga-horaria-total": 30 },
            "/carga-horaria": { "ch-total-integralizada": 600 },
            "id-indice-academico=2": [{ "valor-indice": "8,7" }],
        });
        const api = criarApiHistoricoUfrn("k", f);
        expect(await api.componente("AT", 7)).toEqual({ codigo: "IMD0017", nome: "PRÁTICAS", carga_horaria: 30 });
        expect(await api.cargaHoraria("AT", "1001")).toEqual({ "ch-total-integralizada": 600 });
        expect(await api.ira("AT", "1001")).toBe(8.7);
        await expect(api.matriculasComponentes("AT", "1001")).rejects.toThrow("HTTP 403");
    });
});

describe("criarCatalogoSupabase", () => {
    function dbFalso(dados: Record<string, unknown>) {
        const filtros: string[] = [];
        const consulta = (tabela: string) => {
            const q: any = {
                // Embed entre matrizes e cursos é ambíguo no banco real (duas FKs): o PostgREST recusa.
                select: (colunas: string) => {
                    if (/\(/.test(colunas)) throw new Error(`embed ambíguo em ${tabela}: ${colunas}`);
                    return q;
                },
                eq: (c: string, v: unknown) => (filtros.push(`${tabela}.${c}=${v}`), q),
                in: (c: string, v: unknown[]) => (filtros.push(`${tabela}.${c} in ${v.length}`), Promise.resolve({ data: dados[tabela], error: null })),
                maybeSingle: () => Promise.resolve({ data: dados[tabela], error: null }),
            };
            return q;
        };
        return { db: { from: consulta } as any, filtros };
    }

    it("matriz e matérias só da UFRN, pelo id externo", async () => {
        const { db, filtros } = dbFalso({
            matrizes: { id_curso: 1000000003, curriculo_completo: MATRIZ.curriculo_completo },
            cursos: { nome_curso: MATRIZ.nome_curso },
            materias: [{ id_externo: "10", codigo_materia: "IMD0017", nome_materia: "PRATICAS", carga_horaria: 30 }],
        });
        const cat = criarCatalogoSupabase(db);
        expect(await cat.matrizPorCurriculo("133797961")).toEqual(MATRIZ);
        expect((await cat.materiasPorComponente(["10"])).get("10")).toEqual({ codigo: "IMD0017", nome: "PRATICAS", carga_horaria: 30 });
        expect(filtros).toEqual([
            "matrizes.universidade=ufrn",
            "matrizes.id_externo=133797961",
            "cursos.universidade=ufrn",
            "cursos.id_curso=1000000003",
            "materias.universidade=ufrn",
            "materias.id_externo in 1",
        ]);
    });
});
