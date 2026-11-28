/**
 * Teste PGlite da migration 20261125b_contas_sigaa.sql ("Conectar SIGAA", EPIC #394 F5; DEC-UFRN-002).
 *
 * Verifica:
 *   1. Aplica e reaplica sobre 20261125; state sem PKCE e conta com login_externo.
 *   2. FK composta: a conta conectada é da mesma universidade do usuário.
 *   3. Uma conta externa por universidade (não conecta em dois usuários).
 *   4. RLS: o dono lê a própria conta, outro usuário não; ninguém além do service_role lê tokens e states.
 *   5. Apagar o usuário apaga conta, token e state.
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20261125_universidade_multi_tenant.sql",
    "20261125b_contas_sigaa.sql",
    "20261125b_contas_sigaa.sql",
];

const PRELUDIO = `
  CREATE TABLE IF NOT EXISTS public.calendario_academico (id serial PRIMARY KEY, periodo text NOT NULL);
`;

const UFRN = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const UFRN2 = "cccccccc-cccc-cccc-cccc-cccccccccccc";
const UNB = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const USUARIOS = `
  INSERT INTO users (auth_id, email, nome_completo, universidade) VALUES
    ('${UFRN}', 'aluno@ufrn.br', 'Aluno UFRN', 'ufrn'),
    ('${UFRN2}', 'outro@ufrn.br', 'Outro UFRN', 'ufrn'),
    ('${UNB}', 'aluno@unb.br', 'Aluno UnB', 'unb');
`;

const id = (auth: string) => `(SELECT id_user FROM users WHERE auth_id = '${auth}')`;

const CONECTADO = `
  ${USUARIOS}
  INSERT INTO contas_sigaa (id_user, universidade, id_usuario_externo, login_externo)
    VALUES (${id(UFRN)}, 'ufrn', '4242', 'aluno.ufrn');
  INSERT INTO sigaa_tokens (id_user, refresh_token, chave_versao)
    VALUES (${id(UFRN)}, '\\x0011'::bytea, 1);
  INSERT INTO sigaa_oauth_states (state_hash, id_user, universidade, expira_em)
    VALUES (repeat('a', 64), ${id(UFRN)}, 'ufrn', now() + interval '10 minutes');
`;

const comoAutenticado = (auth: string) => `
  SELECT set_config('request.jwt.claim.sub', '${auth}', true);
  SET LOCAL ROLE authenticated;
`;

const CENARIOS = {
    colunas: {
        query: `
          SELECT table_name, string_agg(column_name, ',' ORDER BY ordinal_position) AS colunas
            FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name IN ('sigaa_oauth_states', 'contas_sigaa')
           GROUP BY table_name ORDER BY table_name;
        `,
    },
    conta_ufrn: {
        setup: CONECTADO,
        query: `SELECT universidade, id_usuario_externo, login_externo FROM contas_sigaa;`,
    },
    conta_de_usuario_unb_falha: {
        setup: USUARIOS,
        query: `INSERT INTO contas_sigaa (id_user, universidade, id_usuario_externo) VALUES (${id(UNB)}, 'ufrn', '1');`,
    },
    conta_externa_em_dois_usuarios_falha: {
        setup: CONECTADO,
        query: `INSERT INTO contas_sigaa (id_user, universidade, id_usuario_externo) VALUES (${id(UFRN2)}, 'ufrn', '4242');`,
    },
    dono_le_a_conta: {
        setup: `${CONECTADO}${comoAutenticado(UFRN)}`,
        query: `SELECT login_externo FROM contas_sigaa;`,
    },
    outro_usuario_nao_le: {
        setup: `${CONECTADO}${comoAutenticado(UFRN2)}`,
        query: `SELECT login_externo FROM contas_sigaa;`,
    },
    dono_nao_le_token: {
        setup: `${CONECTADO}${comoAutenticado(UFRN)}`,
        query: `SELECT id_user FROM sigaa_tokens;`,
    },
    dono_nao_le_state: {
        setup: `${CONECTADO}${comoAutenticado(UFRN)}`,
        query: `SELECT id_user FROM sigaa_oauth_states;`,
    },
    apagar_usuario_apaga_tudo: {
        setup: `${CONECTADO} DELETE FROM users WHERE auth_id = '${UFRN}';`,
        query: `
          SELECT (SELECT count(*) FROM contas_sigaa) AS contas,
                 (SELECT count(*) FROM sigaa_tokens) AS tokens,
                 (SELECT count(*) FROM sigaa_oauth_states) AS states;
        `,
    },
} satisfies Record<string, Job>;

describe("migration 20261125b_contas_sigaa", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS, PRELUDIO);

    it("aplica e reaplica; state sem PKCE e conta com login_externo", () => {
        const res = r("colunas");
        expect(res.error).toBeUndefined();
        const porTabela = Object.fromEntries(res.rows!.map((l) => [l.table_name, String(l.colunas).split(",")]));
        expect(porTabela.sigaa_oauth_states).toEqual(["state_hash", "id_user", "universidade", "expira_em"]);
        expect(porTabela.contas_sigaa).toContain("login_externo");
    });

    it("grava conta, token e state de um usuário da UFRN", () => {
        const res = r("conta_ufrn");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([{ universidade: "ufrn", id_usuario_externo: "4242", login_externo: "aluno.ufrn" }]);
    });

    it("recusa conta da UFRN para usuário da UnB (FK composta, 23503)", () => {
        expect(r("conta_de_usuario_unb_falha").code).toBe("23503");
    });

    it("recusa a mesma conta externa em dois usuários (23505)", () => {
        expect(r("conta_externa_em_dois_usuarios_falha").code).toBe("23505");
    });

    it("o dono lê a própria conta; outro usuário não vê nada", () => {
        expect(r("dono_le_a_conta").rows).toEqual([{ login_externo: "aluno.ufrn" }]);
        expect(r("outro_usuario_nao_le").rows).toEqual([]);
    });

    it("authenticated não lê token nem state (42501)", () => {
        expect(r("dono_nao_le_token").code).toBe("42501");
        expect(r("dono_nao_le_state").code).toBe("42501");
    });

    it("apagar o usuário apaga conta, token e state", () => {
        const res = r("apagar_usuario_apaga_tudo");
        expect(res.error).toBeUndefined();
        expect(res.rows!.map((l) => Object.values(l).map(Number))).toEqual([[0, 0, 0]]);
    });
});
