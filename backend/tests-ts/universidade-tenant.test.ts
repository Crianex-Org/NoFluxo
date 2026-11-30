/**
 * PR4 + PR7 do EPIC #394: a universidade de uma operação do backend é a do usuário autenticado
 * (users.universidade), nunca um cabeçalho; sem usuário, UnB. As buscas por código de matéria e por
 * texto do currículo, que só são únicos dentro da universidade (20261125c), filtram por ela, e a
 * escrita da dificuldade também.
 *
 * O banco falso aplica eq/in/like e falha em maybeSingle/single com mais de uma linha, como o
 * PostgREST. O catálogo tem o mesmo código (MAT0025) e o mesmo texto de currículo nas duas.
 */

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
const escritas: Array<{ tabela: string; valores: Row; filtros: Array<[string, unknown]> }> = [];
const consultasUsers: Array<Array<[string, unknown]>> = [];
var mockGetUser = jest.fn();

function consulta(tabela: string) {
    const eqs: Array<[string, unknown]> = [];
    const ins: Array<[string, unknown[]]> = [];
    const likes: Array<[string, string]> = [];
    let limite: number | null = null;
    let modo: "maybe" | "single" | null = null;
    let atualizacao: Row | null = null;
    const linhas = () => {
        let out = (db[tabela] ?? []).filter(
            (r) =>
                // O PostgREST manda o filtro como texto na URL: id_user "2" casa com 2.
                eqs.every(([c, v]) => r[c] != null && String(r[c]) === String(v)) &&
                ins.every(([c, vs]) => vs.includes(r[c])) &&
                likes.every(([c, p]) => String(r[c] ?? "").startsWith(p.replace(/%$/, "")))
        );
        if (limite != null) out = out.slice(0, limite);
        return out;
    };
    const b: any = {
        select: () => b,
        eq: (c: string, v: unknown) => (eqs.push([c, v]), b),
        in: (c: string, vs: unknown[]) => (ins.push([c, vs]), b),
        like: (c: string, p: string) => (likes.push([c, p]), b),
        order: () => b,
        limit: (n: number) => ((limite = n), b),
        maybeSingle: () => ((modo = "maybe"), b),
        single: () => ((modo = "single"), b),
        update: (v: Row) => ((atualizacao = v), b),
        then: (ok: (v: unknown) => unknown, erro: (e: unknown) => unknown) => {
            if (tabela === "users") consultasUsers.push([...eqs]);
            let resposta: unknown;
            if (atualizacao) {
                escritas.push({ tabela, valores: atualizacao, filtros: [...eqs] });
                for (const r of linhas()) Object.assign(r, atualizacao);
                resposta = { data: null, error: null };
            } else {
                const out = linhas();
                if (modo === "maybe") {
                    resposta = out.length > 1 ? { data: null, error: { message: "multiple rows" } } : { data: out[0] ?? null, error: null };
                } else if (modo === "single") {
                    resposta = out.length === 1 ? { data: out[0], error: null } : { data: null, error: { message: "not one row" } };
                } else {
                    resposta = { data: out, error: null };
                }
            }
            return Promise.resolve(resposta).then(ok, erro);
        },
    };
    return b;
}

jest.mock("../src/supabase_wrapper", () => ({
    SupabaseWrapper: {
        get: () => ({
            from: (t: string) => consulta(t),
            rpc: async () => ({ data: "2026.2", error: null }),
            auth: { getUser: (...a: unknown[]) => mockGetUser(...a) },
        }),
    },
}));

jest.mock("../src/utils/controller_logger", () => ({
    createControllerLogger: () => ({ debug: jest.fn(), info: jest.fn(), warn: jest.fn(), http: jest.fn(), error: jest.fn() }),
}));

import type { Request } from "express";
import {
    limparCacheUniversidade,
    universidadeDaRequisicao,
    universidadeDoContexto,
    universidadeDoUsuario,
} from "../src/services/universidade.service";
import { resolveIdMatriz } from "../src/services/agente/matriz_optativas";
import { consultarInformacoesMateriaTool, consultarTurmasMateria } from "../src/services/agente/tools/materia_tools";
import { criarContextoLeve } from "../src/services/agente/context";
import { DificuldadeAgenteService } from "../src/services/dificuldade_agente.service";
import { injetarOptativasAdicionadas } from "../src/controllers/PlanejamentoController";
import { adicionarOptativaTool } from "../src/services/agente/tools/plano_tools";

const AUTH_UNB = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const AUTH_UFRN = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const CURRICULO = "6360/2 - 2024.1";

function req(headers: Record<string, string> = {}): Request {
    return { headers } as unknown as Request;
}

beforeEach(() => {
    limparCacheUniversidade();
    mockGetUser.mockReset();
    escritas.length = 0;
    consultasUsers.length = 0;
    db.users = [
        { id_user: 1, auth_id: AUTH_UNB, email: "aluno@unb.br", universidade: "unb" },
        { id_user: 2, auth_id: AUTH_UFRN, email: "aluno@ufrn.br", universidade: "ufrn" },
    ];
    db.matrizes = [
        { id_matriz: 2, curriculo_completo: CURRICULO, universidade: "unb" },
        { id_matriz: 9, curriculo_completo: CURRICULO, universidade: "ufrn" },
    ];
    db.materias = [
        { id_materia: 20, codigo_materia: "MAT0025", nome_materia: "CALCULO 1", ementa: "Limites (UnB)", carga_horaria: 60, universidade: "unb" },
        { id_materia: 40, codigo_materia: "MAT0025", nome_materia: "CALCULO I", ementa: "Limites (UFRN)", carga_horaria: 90, universidade: "ufrn" },
    ];
    db.turmas = [
        { id_materia: 20, turma: "A", docente: "DOCENTE UNB", ano_periodo: "2026.2" },
        { id_materia: 40, turma: "01", docente: "DOCENTE UFRN", ano_periodo: "2026.2" },
    ];
    db.pre_requisitos = [];
});

describe("universidadeDoUsuario", () => {
    it("acha pelo auth_id, depois pelo id_user, depois pelo email", async () => {
        expect(await universidadeDoUsuario({ authId: AUTH_UFRN })).toBe("ufrn");
        expect(await universidadeDoUsuario({ idUser: 2 })).toBe("ufrn");
        expect(await universidadeDoUsuario({ email: "aluno@ufrn.br" })).toBe("ufrn");
        expect(await universidadeDoUsuario({ authId: "sem-linha", idUser: "2" })).toBe("ufrn");
    });

    it("sem usuário, sem linha ou com valor fora do enum, é a UnB", async () => {
        expect(await universidadeDoUsuario({})).toBe("unb");
        expect(await universidadeDoUsuario({ authId: "sem-linha", email: "ninguem@x.br" })).toBe("unb");
        db.users.push({ id_user: 3, auth_id: "cccc", universidade: "usp" });
        expect(await universidadeDoUsuario({ authId: "cccc" })).toBe("unb");
    });

    it("guarda o valor por alguns minutos: a segunda chamada não consulta users", async () => {
        await universidadeDoUsuario({ authId: AUTH_UFRN });
        await universidadeDoUsuario({ authId: AUTH_UFRN });
        expect(consultasUsers).toHaveLength(1);
    });
});

describe("universidadeDaRequisicao", () => {
    it("sem Authorization é a UnB, sem chamar o Supabase Auth", async () => {
        expect(await universidadeDaRequisicao(req())).toBe("unb");
        expect(mockGetUser).not.toHaveBeenCalled();
    });

    it("com token válido é a do usuário do token; cabeçalho de universidade é ignorado", async () => {
        mockGetUser.mockResolvedValue({ data: { user: { id: AUTH_UFRN } }, error: null });
        expect(await universidadeDaRequisicao(req({ authorization: "Bearer t" }))).toBe("ufrn");

        mockGetUser.mockResolvedValue({ data: { user: { id: AUTH_UNB } }, error: null });
        expect(await universidadeDaRequisicao(req({ authorization: "Bearer t", "x-universidade": "ufrn", universidade: "ufrn" }))).toBe("unb");
    });

    it("com token inválido é a UnB", async () => {
        mockGetUser.mockResolvedValue({ data: { user: null }, error: { message: "invalid JWT" } });
        expect(await universidadeDaRequisicao(req({ authorization: "Bearer lixo" }))).toBe("unb");
    });
});

describe("universidadeDoContexto (tools do agente)", () => {
    it("usa a do contexto sem consultar o banco", async () => {
        const ctx = { ...criarContextoLeve("1"), universidade: "ufrn" as const };
        expect(await universidadeDoContexto(ctx)).toBe("ufrn");
        expect(consultasUsers).toHaveLength(0);
    });

    it("no contexto leve resolve pelo idUser/email uma vez por contexto; sem aluno, UnB", async () => {
        const ctx = criarContextoLeve("2");
        expect(await universidadeDoContexto(ctx)).toBe("ufrn");
        expect(await universidadeDoContexto(ctx)).toBe("ufrn");
        expect(consultasUsers).toHaveLength(1);
        expect(await universidadeDoContexto(criarContextoLeve())).toBe("unb");
    });
});

describe("buscas por código e por texto do currículo", () => {
    it("resolveIdMatriz acha a matriz da universidade pedida quando o texto se repete", async () => {
        expect(await resolveIdMatriz(CURRICULO, "ufrn")).toBe(9);
        expect(await resolveIdMatriz(CURRICULO, "unb")).toBe(2);
        expect(await resolveIdMatriz("6360/2", "ufrn")).toBe(9);
    });

    it("consultar turmas por código acha a matéria da universidade (antes, .single() falhava com duas)", async () => {
        const ufrn = JSON.parse(await consultarTurmasMateria({ codigo: "MAT0025" }, "ufrn"));
        expect(ufrn.nome_materia).toBe("CALCULO I");
        expect(ufrn.turmas_recentes[0]).toContain("DOCENTE UFRN");

        const padrao = JSON.parse(await consultarTurmasMateria({ codigo: "MAT0025" }));
        expect(padrao.nome_materia).toBe("CALCULO 1");
    });

    it("a tool de ementa usa a universidade do aluno do contexto", async () => {
        const r = await consultarInformacoesMateriaTool.execute({ codigo: "MAT0025" }, criarContextoLeve("2"));
        expect(JSON.parse(r.resultado as string).ementa).toBe("Limites (UFRN)");
    });

    it("a tool adicionar_optativa busca a matéria de fora da matriz no catálogo do aluno", async () => {
        const ctx = { ...criarContextoLeve("2"), universidade: "ufrn" as const };
        await adicionarOptativaTool.execute({ codigo: "MAT0025" }, ctx);
        expect(ctx.materias).toEqual([expect.objectContaining({ codigo: "MAT0025", nome: "CALCULO I", carga_horaria: 90 })]);
        expect(ctx.restricoes.adicionar).toEqual(["MAT0025"]);
    });

    it("optativa adicionada pelo chat entra com a matéria da universidade do aluno", async () => {
        const pool: any[] = [];
        await injetarOptativasAdicionadas(pool, ["MAT0025"], "ufrn");
        expect(pool).toEqual([expect.objectContaining({ codigo: "MAT0025", nome: "CALCULO I", carga_horaria: 90 })]);
    });
});

describe("escrita da dificuldade", () => {
    it("grava só na matéria da universidade do plano, não na de mesmo código da outra", async () => {
        process.env.ANTHROPIC_API_KEY = "teste";
        try {
            // Nome igual ao código: cai no valor padrão sem chamar a LLM.
            await DificuldadeAgenteService.avaliarESalvarDificuldades(
                [{ codigo: "MAT0025", nome: "MAT0025", creditos: 6, nivel: 1 } as any],
                "ufrn"
            );
        } finally {
            delete process.env.ANTHROPIC_API_KEY;
        }
        expect(escritas).toHaveLength(1);
        expect(escritas[0].filtros).toEqual([
            ["universidade", "ufrn"],
            ["codigo_materia", "MAT0025"],
        ]);
        expect(db.materias.find((m) => m.id_materia === 40)?.dificuldade_estimada).toBe(4);
        expect(db.materias.find((m) => m.id_materia === 20)?.dificuldade_estimada).toBeUndefined();
    });
});
