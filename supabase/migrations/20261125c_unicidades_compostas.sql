-- Troca das unicidades globais por compostas (EPIC #394, fase F1 PR3; DEC-UFRN-001) — 28/11/2026.
--
-- Depende de 20261125_universidade_multi_tenant.sql. Aplicar manualmente (SQL Editor ou `psql -f`), PRIMEIRO na homologação.
-- Em produção, aplicar ANTES da inserção da primeira linha da UFRN. Idempotente.
--
-- O que faz:
--   1. Remove a unicidade global de materias.codigo_materia (materias_codigo_materia_key), mantendo a unicidade
--      composta (universidade, codigo_materia) já criada em 20261125. Permite códigos homônimos entre universidades.
--   2. Remove a unicidade global de matrizes.curriculo_completo (matrizes_curriculo_completo_key), mantendo a
--      unicidade composta (universidade, curriculo_completo) já criada em 20261125.
--   3. No calendario_academico (se a tabela existir): substitui a chave primária global em (periodo) por
--      (universidade, periodo). Utiliza o índice único calendario_academico_universidade_periodo_key já criado em 20261125.
--
-- REVERSÃO (numa transação; só enquanto não houver registros homônimos entre universidades):
--   ALTER TABLE public.materias ADD CONSTRAINT materias_codigo_materia_key UNIQUE (codigo_materia);
--   ALTER TABLE public.matrizes ADD CONSTRAINT matrizes_curriculo_completo_key UNIQUE (curriculo_completo);
--   DO $$
--   BEGIN
--     IF to_regclass('public.calendario_academico') IS NOT NULL THEN
--       ALTER TABLE public.calendario_academico DROP CONSTRAINT IF EXISTS calendario_academico_pkey;
--       ALTER TABLE public.calendario_academico ADD CONSTRAINT calendario_academico_pkey PRIMARY KEY (periodo);
--     END IF;
--   END
--   $$;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. materias.codigo_materia: remove unicidade global, assegura composta
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'public.materias'::regclass
                AND conname = 'materias_codigo_materia_key') THEN
    ALTER TABLE public.materias DROP CONSTRAINT materias_codigo_materia_key;
  END IF;
  DROP INDEX IF EXISTS public.materias_codigo_materia_key;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS materias_universidade_codigo_key
  ON public.materias (universidade, codigo_materia);

-- ---------------------------------------------------------------------------
-- 2. matrizes.curriculo_completo: remove unicidade global, assegura composta
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
              WHERE conrelid = 'public.matrizes'::regclass
                AND conname = 'matrizes_curriculo_completo_key') THEN
    ALTER TABLE public.matrizes DROP CONSTRAINT matrizes_curriculo_completo_key;
  END IF;
  DROP INDEX IF EXISTS public.matrizes_curriculo_completo_key;
END
$$;

CREATE UNIQUE INDEX IF NOT EXISTS matrizes_universidade_curriculo_key
  ON public.matrizes (universidade, curriculo_completo);

-- ---------------------------------------------------------------------------
-- 3. calendario_academico: PK composta (universidade, periodo)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.calendario_academico') IS NOT NULL THEN
    -- Se a PK atual for apenas em (periodo), remove-a
    IF EXISTS (
      SELECT 1
        FROM pg_constraint c
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey)
       WHERE c.conrelid = 'public.calendario_academico'::regclass
         AND c.contype = 'p'
       GROUP BY c.oid
      HAVING count(*) = 1 AND max(a.attname) = 'periodo'
    ) THEN
      ALTER TABLE public.calendario_academico DROP CONSTRAINT calendario_academico_pkey;
    END IF;

    -- Se não houver PK definida, define (universidade, periodo)
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.calendario_academico'::regclass
         AND contype = 'p'
    ) THEN
      IF EXISTS (
        SELECT 1 FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE c.relname = 'calendario_academico_universidade_periodo_key'
           AND n.nspname = 'public'
      ) THEN
        ALTER TABLE public.calendario_academico
          ADD CONSTRAINT calendario_academico_pkey PRIMARY KEY USING INDEX calendario_academico_universidade_periodo_key;
      ELSE
        ALTER TABLE public.calendario_academico
          ADD CONSTRAINT calendario_academico_pkey PRIMARY KEY (universidade, periodo);
      END IF;
    END IF;
  END IF;
END
$$;

COMMIT;
