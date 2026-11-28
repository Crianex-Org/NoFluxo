/**
 * Teste PGlite da migration 20261125c_unicidades_compostas.sql (PR3 da F1; EPIC #394; DEC-UFRN-001).
 *
 * Verifica:
 *   1. Idempotência: aplica sobre 20261125 e reaplica sem erros.
 *   2. materias: permite o mesmo codigo_materia em universidades diferentes;
 *      bloqueia duplicata na mesma universidade (23505).
 *   3. matrizes: permite o mesmo curriculo_completo em universidades diferentes;
 *      bloqueia duplicata na mesma universidade (23505).
 *   4. calendario_academico: PK composta permite o mesmo periodo em universidades diferentes;
 *      bloqueia duplicata na mesma universidade (23505).
 */

import { Job, rodarCenarios } from "./pglite_supabase";

const MIGRATIONS = [
    "20261125_universidade_multi_tenant.sql",
    "20261125c_unicidades_compostas.sql",
    "20261125c_unicidades_compostas.sql",
];

const PRELUDIO = `
  -- Cria calendario_academico com a PK antiga em (periodo) exatamente como em producao
  CREATE TABLE IF NOT EXISTS public.calendario_academico (
    periodo text NOT NULL,
    ano integer NOT NULL,
    semestre integer NOT NULL,
    inicio date NOT NULL,
    fim date NOT NULL,
    limite_trancamento date NOT NULL,
    limite_matricula_25pct date NOT NULL,
    CONSTRAINT calendario_academico_pkey PRIMARY KEY (periodo)
  );
`;

const CENARIOS = {
    // 1. Materias com mesmo codigo em universidades distintas
    materias_mesmo_codigo_universidades_diferentes: {
        setup: `
          INSERT INTO materias (codigo_materia, nome_materia, carga_horaria, universidade)
          VALUES ('MAT001', 'Cálculo 1 UnB', 60, 'unb');
          INSERT INTO materias (codigo_materia, nome_materia, carga_horaria, universidade)
          VALUES ('MAT001', 'Cálculo 1 UFRN', 60, 'ufrn');
        `,
        query: `
          SELECT codigo_materia, universidade, nome_materia
            FROM materias
           WHERE codigo_materia = 'MAT001'
           ORDER BY universidade;
        `,
    },

    // 2. Materias com codigo duplicado na mesma universidade (erro 23505)
    materias_codigo_duplicado_mesma_universidade_falha: {
        setup: `
          INSERT INTO materias (codigo_materia, nome_materia, carga_horaria, universidade)
          VALUES ('MAT002', 'Cálculo 2 UnB', 60, 'unb');
        `,
        query: `
          INSERT INTO materias (codigo_materia, nome_materia, carga_horaria, universidade)
          VALUES ('MAT002', 'Cálculo 2 UnB Bis', 60, 'unb');
        `,
    },

    // 3. Matrizes com mesmo curriculo_completo em universidades distintas
    matrizes_mesmo_curriculo_universidades_diferentes: {
        setup: `
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (101, 'Engenharia UnB', 'unb');
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (2000000001, 'Engenharia UFRN', 'ufrn');

          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (101, 'CURR-ENG', '1', 'unb');
          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (2000000001, 'CURR-ENG', '1', 'ufrn');
        `,
        query: `
          SELECT curriculo_completo, universidade, id_curso
            FROM matrizes
           WHERE curriculo_completo = 'CURR-ENG'
           ORDER BY universidade;
        `,
    },

    // 4. Matrizes com curriculo_completo duplicado na mesma universidade (erro 23505)
    matrizes_curriculo_duplicado_mesma_universidade_falha: {
        setup: `
          INSERT INTO cursos (id_curso, nome_curso, universidade)
          VALUES (102, 'Computação UnB', 'unb');
          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (102, 'CURR-COMP', '1', 'unb');
        `,
        query: `
          INSERT INTO matrizes (id_curso, curriculo_completo, versao, universidade)
          VALUES (102, 'CURR-COMP', '2', 'unb');
        `,
    },

    // 5. Calendario com mesmo periodo em universidades distintas
    calendario_mesmo_periodo_universidades_diferentes: {
        setup: `
          INSERT INTO calendario_academico (universidade, periodo, ano, semestre, inicio, fim, limite_trancamento, limite_matricula_25pct)
          VALUES ('unb', '2026.2', 2026, 2, '2026-08-01', '2026-12-15', '2026-10-01', '2026-09-01');
          INSERT INTO calendario_academico (universidade, periodo, ano, semestre, inicio, fim, limite_trancamento, limite_matricula_25pct)
          VALUES ('ufrn', '2026.2', 2026, 2, '2026-08-15', '2026-12-20', '2026-10-15', '2026-09-15');
        `,
        query: `
          SELECT universidade, periodo, ano
            FROM calendario_academico
           WHERE periodo = '2026.2'
           ORDER BY universidade;
        `,
    },

    // 6. Calendario com periodo duplicado na mesma universidade (erro 23505)
    calendario_periodo_duplicado_mesma_universidade_falha: {
        setup: `
          INSERT INTO calendario_academico (universidade, periodo, ano, semestre, inicio, fim, limite_trancamento, limite_matricula_25pct)
          VALUES ('unb', '2027.1', 2027, 1, '2027-03-01', '2027-07-15', '2027-05-01', '2027-04-01');
        `,
        query: `
          INSERT INTO calendario_academico (universidade, periodo, ano, semestre, inicio, fim, limite_trancamento, limite_matricula_25pct)
          VALUES ('unb', '2027.1', 2027, 1, '2027-03-05', '2027-07-20', '2027-05-05', '2027-04-05');
        `,
    },
} satisfies Record<string, Job>;

describe("migration 20261125c_unicidades_compostas", () => {
    const r = rodarCenarios(MIGRATIONS, CENARIOS, PRELUDIO);

    it("permite o mesmo codigo_materia em universidades diferentes", () => {
        const res = r("materias_mesmo_codigo_universidades_diferentes");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { codigo_materia: "MAT001", universidade: "unb", nome_materia: "Cálculo 1 UnB" },
            { codigo_materia: "MAT001", universidade: "ufrn", nome_materia: "Cálculo 1 UFRN" },
        ]);
    });

    it("bloqueia codigo_materia duplicado na mesma universidade", () => {
        const res = r("materias_codigo_duplicado_mesma_universidade_falha");
        expect(res.error).toBeDefined();
        expect(res.code).toBe("23505");
    });

    it("permite o mesmo curriculo_completo em matrizes de universidades diferentes", () => {
        const res = r("matrizes_mesmo_curriculo_universidades_diferentes");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { curriculo_completo: "CURR-ENG", universidade: "unb", id_curso: 101 },
            { curriculo_completo: "CURR-ENG", universidade: "ufrn", id_curso: 2000000001 },
        ]);
    });

    it("bloqueia curriculo_completo duplicado na mesma universidade", () => {
        const res = r("matrizes_curriculo_duplicado_mesma_universidade_falha");
        expect(res.error).toBeDefined();
        expect(res.code).toBe("23505");
    });

    it("permite o mesmo periodo de calendario_academico em universidades diferentes", () => {
        const res = r("calendario_mesmo_periodo_universidades_diferentes");
        expect(res.error).toBeUndefined();
        expect(res.rows).toEqual([
            { universidade: "unb", periodo: "2026.2", ano: 2026 },
            { universidade: "ufrn", periodo: "2026.2", ano: 2026 },
        ]);
    });

    it("bloqueia periodo duplicado na mesma universidade no calendario_academico", () => {
        const res = r("calendario_periodo_duplicado_mesma_universidade_falha");
        expect(res.error).toBeDefined();
        expect(res.code).toBe("23505");
    });
});
