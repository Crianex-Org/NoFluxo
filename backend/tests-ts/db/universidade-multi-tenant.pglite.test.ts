/**
 * Teste PGlite da migration 20261125_universidade_multi_tenant.sql (PR1 da F1; EPIC #394; DEC-UFRN-001).
 *
 * Verifica:
 *   1. Idempotência: aplica e reaplica sem erros.
 *   2. Enum e colunas: universidade NOT NULL DEFAULT 'unb' nas tabelas afetadas e id_externo.
 *   3. IDENTITY em cursos.id_curso a partir de 1.000.000.000.
 *   4. FK composta: matriz e curso devem pertencer obrigatoriamente à mesma universidade.
 *   5. Privilégio por coluna: papel authenticated pode atualizar email e nome_completo,
 *      mas não universidade (permissão negada).
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20261125_universidade_multi_tenant.sql",
    "20261125_universidade_multi_tenant.sql",
];

const PRELUDIO = `
  -- Cria calendario_academico no preludio para testar a coluna condicional
  CREATE TABLE IF NOT EXISTS public.calendario_academico (
    id serial PRIMARY KEY,
    periodo text NOT NULL
  );
`;

const USER_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

const SETUP_DADOS = `
  INSERT INTO users (auth_id, email, nome_completo)
  VALUES ('${USER_ID}', 'aluno@unb.br', 'Aluno Teste');
`;

const CENARIOS = {
    // 1. Enum e colunas com default
    colunas_e_defaults: {
        setup: SETUP_DADOS,
        query: `
          SELECT u.universidade AS user_univ,
                 c.data_type AS id_externo_type
            FROM users u
            CROSS JOIN (
              SELECT data_type FROM information_schema.columns
               WHERE table_schema = 'public' AND table_name = 'cursos' AND column_name = 'id_externo'
            ) c
           WHERE u.auth_id = '${USER_ID}';
        `,
    },

    // 2. Identity em cursos a partir de 1 bilhão
    identity_curso_ufrn: {
        setup: `
          INSERT INTO cursos (nome_curso, universidade, id_externo)
          VALUES ('Engenharia de Software UFRN', 'ufrn', 'ufrn-curso-1')
          RETURNING id_curso, universidade, id_externo;
        `,
        query: `SELECT id_curso, universidade, id_externo FROM cursos WHERE id_externo = 'ufrn-curso-1';`,
    },

    // 3. ID explícito da UnB continua aceito
    id_curso_unb_explicito: {
        setup: `
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (101, 'Engenharia de Software UnB', 'unb')
          RETURNING id_curso, universidade;
        `,
        query: `SELECT id_curso, universidade FROM cursos WHERE id_curso = 101;`,
    },

    // 4. FK composta: matriz e curso da mesma universidade (sucesso)
    matriz_curso_mesma_univ_sucesso: {
        setup: `
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (2000000001, 'Curso UFRN', 'ufrn');
          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (2000000001, 'UFRN-CURR-1', '1', 'ufrn');
        `,
        query: `SELECT id_curso, curriculo_completo, universidade FROM matrizes WHERE curriculo_completo = 'UFRN-CURR-1';`,
    },

    // 5. FK composta: matriz com universidade divergente do curso (erro 23503)
    matriz_curso_univ_divergente_falha: {
        setup: `
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (2000000002, 'Curso UnB', 'unb');
        `,
        query: `
          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (2000000002, 'CURR-DIVERGENTE', '1', 'ufrn');
        `,
    },

    // 6. Privilégio por coluna: authenticated pode atualizar email
    auth_update_email_sucesso: {
        setup: `
          ${SETUP_DADOS}
          SELECT set_config('request.jwt.claim.sub', '${USER_ID}', true);
          SET LOCAL ROLE authenticated;
          UPDATE users SET email = 'novo@unb.br', nome_completo = 'Novo Nome' WHERE auth_id = '${USER_ID}';
        `,
        query: `SELECT email, nome_completo, universidade FROM users WHERE auth_id = '${USER_ID}';`,
    },

    // 7. Privilégio por coluna: authenticated NÃO pode atualizar universidade (erro 42501)
    auth_update_universidade_falha: {
        setup: `
          ${SETUP_DADOS}
          SELECT set_config('request.jwt.claim.sub', '${USER_ID}', true);
          SET LOCAL ROLE authenticated;
        `,
        query: `UPDATE users SET universidade = 'ufrn' WHERE auth_id = '${USER_ID}';`,
    },
} satisfies Record<string, Job>;

describe("migration 20261125_universidade_multi_tenant", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS, PRELUDIO);

    it("aplica e reaplica garantindo enum e colunas com default 'unb'", () => {
        const res = r("colunas_e_defaults");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { user_univ: "unb", id_externo_type: "text" }
        ]);
    });

    it("gera id_curso automaticamente >= 1.000.000.000 para novo curso sem ID", () => {
        const res = r("identity_curso_ufrn");
        expect(res.error).toBeUndefined();
        expect(res.rows).toHaveLength(1);
        const row = res.rows![0];
        expect(Number(row.id_curso)).toBeGreaterThanOrEqual(1000000000);
        expect(row.universidade).toBe("ufrn");
        expect(row.id_externo).toBe("ufrn-curso-1");
    });

    it("permite ID explícito em cursos (padrão UnB legado)", () => {
        const res = r("id_curso_unb_explicito");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { id_curso: 101, universidade: "unb" }
        ]);
    });

    it("permite matriz e curso com a mesma universidade", () => {
        const res = r("matriz_curso_mesma_univ_sucesso");
        expect(res.error).toBeUndefined();
        expect(res.rows).toHaveLength(1);
        expect(res.rows![0].universidade).toBe("ufrn");
    });

    it("bloqueia matriz com universidade diferente do curso referenciado", () => {
        const res = r("matriz_curso_univ_divergente_falha");
        expect(res.error).toBeDefined();
        // Código 23503 = foreign_key_violation
        expect(res.code).toBe("23503");
    });

    it("permite que papel authenticated atualize email e nome_completo", () => {
        const res = r("auth_update_email_sucesso");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { email: "novo@unb.br", nome_completo: "Novo Nome", universidade: "unb" }
        ]);
    });

    it("impede que papel authenticated atualize a coluna universidade de users", () => {
        const res = r("auth_update_universidade_falha");
        expect(res.error).toBeDefined();
        // Código 42501 = insufficient_privilege
        expect(res.code).toBe("42501");
    });
});
