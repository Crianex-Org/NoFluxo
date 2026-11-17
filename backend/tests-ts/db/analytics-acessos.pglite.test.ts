/**
 * Analytics de uso (#353) — 20261117000000_analytics_acessos.sql no PGlite com
 * o schema de produção: só o backend (service_role) grava, só admin com escopo
 * dashboard lê, contadores somam por dia/rota e o DAU não duplica.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

// A migration entra duas vezes: reaplicar no SQL Editor não pode quebrar.
const MIGRATIONS = ["20261117000000_analytics_acessos.sql", "20261117000000_analytics_acessos.sql"];

const ALUNO = "11111111-1111-1111-1111-111111111111";
const ADMIN = "33333333-3333-3333-3333-333333333333";
const H1 = "a".repeat(64);
const H2 = "b".repeat(64);

const comoUsuario = (uid: string, sql: string, setup = ""): Job => ({
    setup: `${setup}
      SELECT set_config('request.jwt.claim.sub', '${uid}', true);
      SET LOCAL ROLE authenticated;`,
    query: sql,
});

const ADMIN_DASH = `INSERT INTO admins (auth_id, role, scopes) VALUES ('${ADMIN}', 'admin', ARRAY['dashboard']);`;
const HOJE = `(now() AT TIME ZONE 'America/Sao_Paulo')::date`;

/** Acessos de hoje pela própria função (como o backend faz) + histórico direto. */
const DADOS = `
  ${ADMIN_DASH}
  SELECT registrar_acesso('/perfil', '${H1}');
  SELECT registrar_acesso('/perfil', '${H1}');
  SELECT registrar_acesso('/perfil', '${H2}');
  SELECT registrar_acesso('/meu-fluxograma/:courseName', NULL);
  SELECT registrar_acesso('/perfil?email=x', NULL);
  SELECT registrar_acesso('/', 'nao-e-hash');
  INSERT INTO analytics_acessos_dia (dia, rota, acessos) VALUES (${HOJE} - 2, '/', 7), (${HOJE} - 40, '/', 99);
  INSERT INTO analytics_usuarios_dia (dia, usuario_hash) VALUES (${HOJE} - 2, '${H1}');
`;

const CENARIOS = {
    metricas: comoUsuario(ADMIN, `SELECT get_analytics_acessos(${HOJE} - 6, ${HOJE}) AS m`, DADOS),
    padrao_30_dias: comoUsuario(ADMIN, `SELECT get_analytics_acessos() AS m`, DADOS),
    janela_invertida: comoUsuario(ADMIN, `SELECT get_analytics_acessos(${HOJE}, ${HOJE} - 5) AS m`, ADMIN_DASH),
    janela_enorme: comoUsuario(ADMIN, `SELECT get_analytics_acessos(${HOJE} - 5000, ${HOJE}) AS m`, ADMIN_DASH),
    futuro: comoUsuario(ADMIN, `SELECT get_analytics_acessos(${HOJE}, ${HOJE} + 10) AS m`, ADMIN_DASH),
    aluno_le: comoUsuario(ALUNO, "SELECT get_analytics_acessos()"),
    aluno_grava: comoUsuario(ALUNO, "SELECT registrar_acesso('/x', NULL)"),
    aluno_tabela: comoUsuario(ALUNO, "SELECT count(*) FROM analytics_acessos_dia"),
    aluno_insere: comoUsuario(ALUNO, "INSERT INTO analytics_acessos_dia (dia, rota) VALUES (current_date, '/x')"),
    // 200 rotas distintas no dia: a 201ª nova vai para /outros, as velhas seguem somando.
    teto_rotas: {
        setup: `SELECT registrar_acesso('/r' || i, NULL) FROM generate_series(1, 200) i;
                SELECT registrar_acesso('/nova-depois-do-teto', NULL);
                SELECT registrar_acesso('/r1', NULL);`,
        query: `SELECT count(*)::int AS rotas,
                       (SELECT acessos FROM analytics_acessos_dia WHERE rota = '/outros') AS outros,
                       (SELECT acessos FROM analytics_acessos_dia WHERE rota = '/r1') AS r1,
                       (SELECT count(*)::int FROM analytics_acessos_dia WHERE rota = '/nova-depois-do-teto') AS nova
                  FROM analytics_acessos_dia`,
    },
    // dia do backend: aceito se for ontem/hoje/amanhã; fora disso usa o do banco.
    dia_do_backend: {
        setup: `SELECT registrar_acesso('/ontem', '${H1}', ${HOJE} - 1);
                SELECT registrar_acesso('/longe', '${H2}', ${HOJE} - 30);`,
        query: `SELECT (SELECT dia FROM analytics_acessos_dia WHERE rota = '/ontem') = ${HOJE} - 1 AS ontem_ok,
                       (SELECT dia FROM analytics_acessos_dia WHERE rota = '/longe') = ${HOJE} AS longe_vira_hoje,
                       (SELECT dia FROM analytics_usuarios_dia WHERE usuario_hash = '${H1}') = ${HOJE} - 1 AS hash_ontem`,
    },
    rota_invalida_direta: {
        query: "INSERT INTO analytics_acessos_dia (dia, rota) VALUES (current_date, '/a?b=1')",
    },
    limpar: {
        setup: `${DADOS}
          CREATE TEMP TABLE r AS SELECT limpar_analytics_acessos(30) AS removidas;`,
        // em outra instrução: na mesma, a contagem veria o snapshot de antes do DELETE.
        // Restam 5: as 4 rotas de hoje e a de 2 dias atrás.
        query: `SELECT (SELECT removidas FROM r) AS removidas,
                       (SELECT count(*)::int FROM analytics_acessos_dia WHERE dia < ${HOJE} - 30) AS antigas,
                       (SELECT count(*)::int FROM analytics_acessos_dia) AS restantes`,
    },
};

let resultado: ReturnType<typeof rodarCenarios<keyof typeof CENARIOS>>;

beforeAll(() => {
    resultado = rodarCenarios(MIGRATIONS, CENARIOS);
}, 120_000);

function m(nome: keyof typeof CENARIOS) {
    const r = resultado(nome);
    if (r.error) throw new Error(`${nome}: ${r.error}`);
    return r.rows![0].m;
}
const erro = (nome: keyof typeof CENARIOS) => resultado(nome).error ?? "";

describe("get_analytics_acessos", () => {
    it("soma acessos por rota e conta o DAU sem duplicar o mesmo usuário", () => {
        const r = m("metricas");
        expect(r.dias).toHaveLength(7);
        const hoje = r.dias[6];
        expect(hoje.usuarios).toBe(2); // H1 duas vezes + H2
        expect(hoje.acessos).toBe(6);
        expect(r.dias[4]).toMatchObject({ usuarios: 1, acessos: 7 }); // 2 dias atrás
        expect(r.dias[0]).toMatchObject({ usuarios: 0, acessos: 0 }); // dia sem uso aparece zerado
        expect(r.rotas).toEqual([
            { rota: "/", acessos: 8 },
            { rota: "/perfil", acessos: 3 },
            { rota: "/meu-fluxograma/:courseName", acessos: 1 },
            { rota: "/outros", acessos: 1 },
        ]);
    });

    it("sem período usa os últimos 30 dias (o acesso de 40 dias atrás fica fora)", () => {
        const r = m("padrao_30_dias");
        expect(r.dias).toHaveLength(30);
        expect(r.rotas.find((x: { rota: string }) => x.rota === "/").acessos).toBe(8);
    });

    it("corrige janela invertida, longa demais ou no futuro", () => {
        expect(m("janela_invertida").dias).toHaveLength(1);
        expect(m("janela_enorme").dias).toHaveLength(366);
        expect(m("futuro").dias).toHaveLength(1);
    });
});

describe("registrar_acesso", () => {
    const linha = (nome: keyof typeof CENARIOS) => {
        const r = resultado(nome);
        if (r.error) throw new Error(`${nome}: ${r.error}`);
        return r.rows![0];
    };

    it("teto de 200 rotas por dia: rota nova vira /outros, as existentes continuam", () => {
        expect(linha("teto_rotas")).toEqual({ rotas: 201, outros: 1, r1: 2, nova: 0 });
    });

    it("usa o dia do backend só dentro de ±1 dia", () => {
        expect(linha("dia_do_backend")).toEqual({ ontem_ok: true, longe_vira_hoje: true, hash_ontem: true });
    });
});

describe("permissões", () => {
    it("aluno não lê as métricas", () => {
        expect(erro("aluno_le")).toMatch(/forbidden/);
    });

    it("aluno não grava nem lê as tabelas direto", () => {
        expect(erro("aluno_grava")).toMatch(/permission denied/);
        expect(erro("aluno_tabela")).toMatch(/permission denied/);
        expect(erro("aluno_insere")).toMatch(/permission denied/);
    });

    it("o banco recusa rota com query string mesmo fora da função", () => {
        expect(erro("rota_invalida_direta")).toMatch(/analytics_acessos_rota_formato/);
    });
});

describe("limpar_analytics_acessos", () => {
    it("apaga só o que passou da retenção", () => {
        const r = resultado("limpar");
        if (r.error) throw new Error(r.error);
        expect(r.rows![0]).toEqual({ removidas: 1, antigas: 0, restantes: 5 });
    });
});
