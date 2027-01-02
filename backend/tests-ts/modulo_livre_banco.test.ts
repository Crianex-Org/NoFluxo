/** consultarModuloLivreNoBanco, a tool consultar_modulo_livre_cursado e curriculoDoUltimoHistorico (Supabase mockado). */

type Linha = Record<string, any>;
interface Chamada {
    tabela: string;
    ops: Array<[string, any[]]>;
}

let tabelas: Record<string, Linha[]> = {};
let erros: Record<string, string> = {};
let chamadas: Chamada[] = [];

/** Builder mínimo: ignora filtros (os dados já vêm prontos) e respeita range/limit. */
function consulta(tabela: string) {
    const chamada: Chamada = { tabela, ops: [] };
    chamadas.push(chamada);
    let faixa: [number, number] | null = null;
    const responder = (unico: boolean) => {
        if (erros[tabela]) return { data: null, error: { message: erros[tabela] } };
        let linhas = tabelas[tabela] ?? [];
        // Sem range, o Supabase corta em 1000.
        linhas = faixa ? linhas.slice(faixa[0], faixa[1] + 1) : linhas.slice(0, 1000);
        return { data: unico ? linhas[0] ?? null : linhas, error: null };
    };
    const b: any = {};
    for (const op of ["select", "eq", "in", "or", "order", "like", "limit", "range"]) {
        b[op] = (...args: any[]) => {
            chamada.ops.push([op, args]);
            if (op === "range") faixa = [args[0], args[1]];
            return b;
        };
    }
    b.maybeSingle = async () => responder(true);
    b.then = (ok: any, falha: any) => Promise.resolve(responder(false)).then(ok, falha);
    return b;
}

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: { get: () => ({ from: (t: string) => consulta(t) }) },
}));

import { consultarModuloLivreNoBanco } from "../src/services/agente/modulo_livre_cursado";
import { consultarModuloLivreCursadoTool } from "../src/services/agente/tools/aluno_tools";
import { curriculoDoUltimoHistorico } from "../src/services/chat/aluno_identidade";
import { criarContextoLeve } from "../src/services/agente/context";

const CURRICULO = "8117/-2 - 2018.2";
const fluxo = (disciplinas: Linha[]) => JSON.stringify({ dados_fluxograma: [disciplinas] });
const mpc = (codigo: string, i: number) => ({ id_materia: i, materias: { codigo_materia: codigo } });
const opsDe = (tabela: string, op: string) =>
    chamadas.filter((c) => c.tabela === tabela).flatMap((c) => c.ops.filter(([o]) => o === op).map(([, a]) => a));

const consultasAoHistorico = () => chamadas.filter((c) => c.tabela === "historicos_usuarios").length;

beforeEach(() => {
    erros = {};
    chamadas = [];
    tabelas = {
        users: [{ id_user: 7 }],
        historicos_usuarios: [{ matriz_curricular: CURRICULO }],
        dados_users: [{ fluxograma_atual: fluxo([{ codigo: "LIV0001", status: "APR" }]) }],
        matrizes: [{ id_matriz: 1, id_curso: 10, curriculo_completo: CURRICULO }],
        materias_por_curso: [mpc("OBR0001", 1)],
        equivalencias: [],
        materias: [{ codigo_materia: "LIV0001", nome_materia: "LIVRE", carga_horaria: 30 }],
    };
});

describe("consultarModuloLivreNoBanco", () => {
    const cursou = [{ codigo: "LIV0001" }];

    test("pagina matriz e equivalências além de 1000 linhas", async () => {
        tabelas.materias_por_curso = Array.from({ length: 1501 }, (_, i) => mpc(`OBR${i}`, i));
        tabelas.equivalencias = Array.from({ length: 2001 }, (_, i) => ({
            id_materia: i,
            expressao_logica: i === 2000 ? "EQV0001" : "NAO0001",
        }));
        const r = await consultarModuloLivreNoBanco(CURRICULO, [
            { codigo: "OBR1500", cargaHoraria: 60 },
            { codigo: "EQV0001", cargaHoraria: 60 },
            { codigo: "LIV0001" },
        ], "unb");
        expect(r!.disciplinas.map((d) => d.codigo)).toEqual(["LIV0001"]);
        expect(opsDe("materias_por_curso", "range")).toEqual([[0, 999], [1000, 1999]]);
        expect(opsDe("equivalencias", "range")).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
    });

    test("múltiplo exato de 1000 faz uma consulta extra vazia e termina", async () => {
        tabelas.materias_por_curso = Array.from({ length: 1000 }, (_, i) => mpc(`OBR${i}`, i));
        await consultarModuloLivreNoBanco(CURRICULO, cursou, "unb");
        expect(opsDe("materias_por_curso", "range")).toHaveLength(2);
    });

    test("equivalências no escopo do frontend: curso+currículo vence o global da mesma matéria", async () => {
        tabelas.equivalencias = [
            { id_materia: 1, id_curso: 10, curriculo: CURRICULO, expressao_logica: "AAA0001" },
            { id_materia: 1, id_curso: null, curriculo: null, expressao_logica: "BBB0001" },
            { id_materia: 1, id_curso: 10, data_vigencia: "2999-01-01", expressao_logica: "CCC0001" },
        ];
        const r = await consultarModuloLivreNoBanco(
            CURRICULO,
            ["AAA0001", "BBB0001", "CCC0001"].map((codigo) => ({ codigo, cargaHoraria: 60 })),
            "unb"
        );
        expect(opsDe("equivalencias", "in")).toEqual([["id_materia", [1]]]);
        expect(opsDe("equivalencias", "or")).toEqual([]);
        expect(r!.disciplinas.map((d) => d.codigo)).toEqual(["BBB0001", "CCC0001"]);
    });

    test("catálogo tem prioridade; sem teto na matriz, conta tudo", async () => {
        const r = await consultarModuloLivreNoBanco(CURRICULO, [{ codigo: "LIV0001", nome: "outro", cargaHoraria: 90 }], "unb");
        expect(r).toEqual({
            horasCursadas: 30,
            disciplinas: [{ codigo: "LIV0001", nome: "LIVRE", horas: 30 }],
            semCargaHoraria: [],
            tetoHoras: null,
            horasQueContam: 30,
        });
    });

    test("teto de componentes eletivos limita as horas que contam", async () => {
        tabelas.matrizes[0].ch_maxima_componentes_eletivos = 360;
        const r = await consultarModuloLivreNoBanco(
            CURRICULO,
            Array.from({ length: 8 }, (_, i) => ({ codigo: `LIV${i}`, cargaHoraria: 60 })),
            "unb"
        );
        expect([r!.horasCursadas, r!.tetoHoras, r!.horasQueContam]).toEqual([480, 360, 360]);
    });

    test("expressão em formatos do banco: string com aspas, objeto, legado, texto e fallback", async () => {
        tabelas.equivalencias = [
            { id_materia: 1, expressao_logica: '"AAA0001"' },
            { id_materia: 1, expressao_logica: { operador: "E", condicoes: ["BBB0001", "CCC0001"] } },
            { id_materia: 1, expressao_logica: { materias: ["EEE0001"], operador: null } },
            { id_materia: 1, expressao_logica: "FFF0001 OU XXX0001" },
            { id_materia: 1, expressao_logica: null, expressao_original: "GGG0001" },
            { id_materia: 1, expressao_logica: "{quebrado" },
        ];
        const r = await consultarModuloLivreNoBanco(
            CURRICULO,
            ["AAA0001", "BBB0001", "CCC0001", "DDD0001", "EEE0001", "FFF0001", "GGG0001"].map((codigo) => ({ codigo, creditos: 2 })),
            "unb"
        );
        expect(r!.disciplinas).toEqual([{ codigo: "DDD0001", nome: "DDD0001", horas: 30 }]);
    });

    test.each(["matrizes", "materias_por_curso", "equivalencias", "materias"])("erro de banco em %s é propagado", async (t) => {
        erros[t] = `falha ${t}`;
        await expect(consultarModuloLivreNoBanco(CURRICULO, cursou, "unb")).rejects.toThrow(`falha ${t}`);
    });

    test("matriz inexistente, vazia ou currículo em branco => null", async () => {
        expect(await consultarModuloLivreNoBanco("  ", cursou, "unb")).toBeNull();
        tabelas.materias_por_curso = [];
        expect(await consultarModuloLivreNoBanco(CURRICULO, cursou, "unb")).toBeNull();
        tabelas.matrizes = [];
        expect(await consultarModuloLivreNoBanco("9999/1", cursou, "unb")).toBeNull();
    });
});

describe("curriculoDoUltimoHistorico", () => {
    test("pega o mais recente e apara espaços", async () => {
        tabelas.historicos_usuarios = [{ matriz_curricular: `  ${CURRICULO} ` }];
        expect(await curriculoDoUltimoHistorico(7)).toBe(CURRICULO);
        expect(opsDe("historicos_usuarios", "order")).toEqual([["created_at", { ascending: false }]]);
        expect(opsDe("historicos_usuarios", "limit")).toEqual([[1]]);
        expect(opsDe("historicos_usuarios", "eq")).toEqual([["id_user", 7]]);
    });

    test("sem linha ou coluna nula => string vazia", async () => {
        tabelas.historicos_usuarios = [];
        expect(await curriculoDoUltimoHistorico("7")).toBe("");
        tabelas.historicos_usuarios = [{ matriz_curricular: null }];
        expect(await curriculoDoUltimoHistorico("7")).toBe("");
    });

    test("erro de banco lança", async () => {
        erros.historicos_usuarios = "boom";
        await expect(curriculoDoUltimoHistorico("7")).rejects.toThrow("boom");
    });
});

describe("tool consultar_modulo_livre_cursado", () => {
    const rodar = async (ctx = criarContextoLeve("7")) =>
        JSON.parse((await consultarModuloLivreCursadoTool.execute({}, ctx)).resultado);

    test("sem plano: usa idUser e o fluxograma do banco", async () => {
        const r = await rodar();
        expect(r.horasCursadas).toBe(30);
        expect(r.horasQueContam).toBe(30);
        expect(r.criterio).toContain("Estimativa");
        // Só a universidade do aluno (pelo id_user); o e-mail não é consultado.
        expect(opsDe("users", "eq")).toEqual([["id_user", "7"]]);
    });

    test("matriz do fluxograma tem prioridade sobre o histórico", async () => {
        tabelas.dados_users = [
            { fluxograma_atual: JSON.stringify({ matriz_curricular: CURRICULO, dados_fluxograma: [[{ codigo: "LIV0001", status: "APR" }]] }) },
        ];
        tabelas.historicos_usuarios = [];
        expect((await rodar()).horasCursadas).toBe(30);
        expect(consultasAoHistorico()).toBe(0);
        expect(opsDe("matrizes", "eq")).toEqual([["universidade", "unb"], ["curriculo_completo", CURRICULO]]);
    });

    test("sem idUser: resolve pelo e-mail do login", async () => {
        const r = await rodar({ ...criarContextoLeve(), emailAluno: "a@exemplo.test" });
        expect(r.horasCursadas).toBe(30);
        // id_user e universidade, as duas pelo e-mail do login.
        expect(opsDe("users", "eq")).toEqual([["email", "a@exemplo.test"], ["email", "a@exemplo.test"]]);
    });

    test("anônimo (sem idUser nem e-mail) => sem_historico, sem consultar o banco", async () => {
        expect((await rodar(criarContextoLeve())).situacao).toBe("sem_historico");
        expect(chamadas).toEqual([]);
    });

    test("fluxograma do contexto tem prioridade sobre o banco", async () => {
        const r = await rodar({ ...criarContextoLeve("7"), fluxogramaAtual: fluxo([{ codigo: "OBR0001", status: "APR" }]) });
        expect(r.horasCursadas).toBe(0);
        expect(chamadas.some((c) => c.tabela === "dados_users")).toBe(false);
    });

    test.each(["users", "historicos_usuarios", "dados_users"])("sem dados em %s => sem_historico", async (t) => {
        tabelas[t] = [];
        const ctx = t === "users" ? { ...criarContextoLeve(), emailAluno: "a@exemplo.test" } : criarContextoLeve("7");
        expect((await rodar(ctx)).situacao).toBe("sem_historico");
    });

    test("fluxograma sem disciplinas => sem_historico, não 0 horas", async () => {
        tabelas.dados_users = [{ fluxograma_atual: fluxo([]) }];
        expect((await rodar()).situacao).toBe("sem_historico");
    });

    test("matriz não cadastrada => sem_matriz, não 'envie o histórico'", async () => {
        tabelas.materias_por_curso = [];
        expect((await rodar()).situacao).toBe("sem_matriz");
    });

    test.each(["users", "historicos_usuarios", "dados_users", "matrizes", "equivalencias"])(
        "erro em %s não vira sem_historico",
        async (t) => {
            erros[t] = `falha ${t}`;
            const ctx = t === "users" ? { ...criarContextoLeve(), emailAluno: "a@exemplo.test" } : criarContextoLeve("7");
            await expect(rodar(ctx)).rejects.toThrow(`falha ${t}`);
        }
    );

    test("fluxograma ilegível lança em vez de responder 0 horas", async () => {
        tabelas.dados_users = [{ fluxograma_atual: "{corrompido" }];
        await expect(rodar()).rejects.toThrow("ilegível");
    });
});
