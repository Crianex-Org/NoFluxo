-- Universidade como enum de código (EPIC #394, fase F1; DEC-UFRN-001) — 25/11/2026.
--
-- Aplicar manualmente (SQL Editor ou `psql -f`), PRIMEIRO na homologação. Em produção, aplicar ANTES de publicar os scripts do
-- DBA que filtram por universidade: scrape_turmas_lite roda a cada 30 min e falha se a coluna ainda não existir.
-- Idempotente: pode ser reaplicada. Não carrega nenhuma linha da UFRN.
--
-- O export do schema no repositório (backend/docs, julho/2026) está desatualizado: não traz calendario_academico nem colunas que
-- o script 01 já usa (matrizes.status, formatura). Rodar `npm run export-schema` e conferir as tabelas abaixo antes de aplicar.
--
-- O que faz (tudo aditivo; o código atual segue funcionando sem mudança):
--   1. Tipo public.universidade ('unb', 'ufrn'). A universidade não é entidade: o que muda entre elas fica na config do código.
--   2. Coluna universidade NOT NULL DEFAULT 'unb' em users, cursos, matrizes, materias, materias_vetorizadas e
--      calendario_academico; anulável e sem default em ai_usage_log (quem grava informa; esquecimento fica visível como NULL).
--      As demais tabelas do catálogo herdam pela FK: turmas, turmas_historico, materias_por_curso, pre_requisitos,
--      co_requisitos, equivalencias, vaga_assinaturas.
--   3. id_externo em cursos, matrizes e materias: o id que a API da UFRN devolve (curso, currículo, componente).
--   4. Unicidades compostas (universidade, ...) AO LADO das globais atuais. Enquanto só há UnB, uma implica a outra, e os
--      scripts já podem usar on_conflict composto. As globais só caem na migração seguinte, antes da primeira linha da UFRN.
--   5. matrizes -> cursos obrigatoriamente da mesma universidade (FK composta).
--   6. cursos.id_curso passa a ter IDENTITY a partir de 1.000.000.000. A UnB continua gravando o código do currículo de forma
--      explícita; a UFRN usa o valor gerado e guarda o próprio id em id_externo. A faixa fica longe do legado da UnB
--      (codigo_base + 100000), que 01_insert_cursos_matrizes_materias.py normaliza.
--   7. O cliente não altera users.universidade: users_update_own libera a linha inteira, então o UPDATE do papel authenticated
--      fica restrito a email e nome_completo (nenhum cliente atualiza users hoje). O INSERT do cadastro continua igual; o build
--      do frontend define a universidade.
--
-- Fora desta migração: troca das unicidades globais (próxima migração), RPCs (casar_disciplinas, match_materias,
-- periodo_letivo_atual, ...) e tabelas do SIGAA (20261125b_contas_sigaa.sql).
--
-- REVERSÃO (numa transação; só enquanto não houver linhas da UFRN):
--   GRANT UPDATE ON public.users TO authenticated;
--   ALTER TABLE public.matrizes DROP CONSTRAINT IF EXISTS matrizes_curso_mesma_universidade_fkey;
--   ALTER TABLE public.cursos DROP CONSTRAINT IF EXISTS cursos_id_curso_universidade_key;
--   ALTER TABLE public.cursos ALTER COLUMN id_curso DROP IDENTITY IF EXISTS;   -- só se esta migração a criou
--   DROP INDEX IF EXISTS public.materias_universidade_codigo_key, public.matrizes_universidade_curriculo_key,
--     public.calendario_academico_universidade_periodo_key, public.cursos_universidade_id_externo_key,
--     public.matrizes_universidade_id_externo_key, public.materias_universidade_id_externo_key;
--   ALTER TABLE public.users DROP COLUMN IF EXISTS universidade;
--   ALTER TABLE public.cursos DROP COLUMN IF EXISTS universidade, DROP COLUMN IF EXISTS id_externo;
--   ALTER TABLE public.matrizes DROP COLUMN IF EXISTS universidade, DROP COLUMN IF EXISTS id_externo;
--   ALTER TABLE public.materias DROP COLUMN IF EXISTS universidade, DROP COLUMN IF EXISTS id_externo;
--   ALTER TABLE public.materias_vetorizadas DROP COLUMN IF EXISTS universidade;
--   ALTER TABLE public.calendario_academico DROP COLUMN IF EXISTS universidade;
--   ALTER TABLE public.ai_usage_log DROP COLUMN IF EXISTS universidade;
--   DROP TYPE IF EXISTS public.universidade;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '120s';

-- ---------------------------------------------------------------------------
-- 1. Tipo
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regtype('public.universidade') IS NULL THEN
    CREATE TYPE public.universidade AS ENUM ('unb', 'ufrn');
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2 e 3. Colunas (DEFAULT constante: sem reescrita de tabela no Postgres 11+)
-- ---------------------------------------------------------------------------
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb';

ALTER TABLE public.cursos
  ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb',
  ADD COLUMN IF NOT EXISTS id_externo text;

ALTER TABLE public.matrizes
  ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb',
  ADD COLUMN IF NOT EXISTS id_externo text;

ALTER TABLE public.materias
  ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb',
  ADD COLUMN IF NOT EXISTS id_externo text;

ALTER TABLE public.materias_vetorizadas
  ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb';

ALTER TABLE public.ai_usage_log
  ADD COLUMN IF NOT EXISTS universidade public.universidade;

-- calendario_academico não está em nenhum SQL do repositório; só mexe nela se existir.
DO $$
BEGIN
  IF to_regclass('public.calendario_academico') IS NULL THEN
    RAISE NOTICE 'calendario_academico não existe neste banco: coluna e unicidade do calendário puladas';
    RETURN;
  END IF;
  ALTER TABLE public.calendario_academico
    ADD COLUMN IF NOT EXISTS universidade public.universidade NOT NULL DEFAULT 'unb';
  CREATE UNIQUE INDEX IF NOT EXISTS calendario_academico_universidade_periodo_key
    ON public.calendario_academico (universidade, periodo);
END
$$;

-- ---------------------------------------------------------------------------
-- 4. Unicidades compostas, ao lado das globais (materias_codigo_materia_key, matrizes_curriculo_completo_key)
-- ---------------------------------------------------------------------------
CREATE UNIQUE INDEX IF NOT EXISTS materias_universidade_codigo_key
  ON public.materias (universidade, codigo_materia);
CREATE UNIQUE INDEX IF NOT EXISTS matrizes_universidade_curriculo_key
  ON public.matrizes (universidade, curriculo_completo);

-- id_externo é NULL na UnB; NULLs não colidem entre si.
CREATE UNIQUE INDEX IF NOT EXISTS cursos_universidade_id_externo_key
  ON public.cursos (universidade, id_externo);
CREATE UNIQUE INDEX IF NOT EXISTS matrizes_universidade_id_externo_key
  ON public.matrizes (universidade, id_externo);
CREATE UNIQUE INDEX IF NOT EXISTS materias_universidade_id_externo_key
  ON public.materias (universidade, id_externo);

-- ---------------------------------------------------------------------------
-- 5. Matriz e curso da mesma universidade
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.cursos'::regclass AND conname = 'cursos_id_curso_universidade_key') THEN
    ALTER TABLE public.cursos
      ADD CONSTRAINT cursos_id_curso_universidade_key UNIQUE (id_curso, universidade);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.matrizes'::regclass AND conname = 'matrizes_curso_mesma_universidade_fkey') THEN
    -- MATCH SIMPLE: matriz com id_curso NULL não é verificada, como hoje.
    ALTER TABLE public.matrizes
      ADD CONSTRAINT matrizes_curso_mesma_universidade_fkey
      FOREIGN KEY (id_curso, universidade) REFERENCES public.cursos (id_curso, universidade);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 6. IDENTITY em cursos.id_curso a partir de 1.000.000.000
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_identity "char";
  v_max bigint;
  v_seq text;
  v_ultimo bigint;
BEGIN
  SELECT coalesce(max(id_curso), 0) INTO v_max FROM public.cursos;
  SELECT a.attidentity INTO v_identity
    FROM pg_attribute a
   WHERE a.attrelid = 'public.cursos'::regclass AND a.attname = 'id_curso';

  IF v_identity = 'a' THEN
    RAISE EXCEPTION 'cursos.id_curso é GENERATED ALWAYS: a UnB grava o código do currículo explícito; revisar antes de aplicar';
  END IF;

  IF v_identity = '' THEN
    IF v_max >= 1000000000 THEN
      RAISE EXCEPTION 'cursos.id_curso já tem valor >= 1000000000 (%): revisar a faixa antes de aplicar', v_max;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_attrdef d
                 JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
                WHERE d.adrelid = 'public.cursos'::regclass AND a.attname = 'id_curso') THEN
      RAISE EXCEPTION 'cursos.id_curso tem DEFAULT próprio: revisar antes de aplicar';
    END IF;
    ALTER TABLE public.cursos
      ALTER COLUMN id_curso ADD GENERATED BY DEFAULT AS IDENTITY (START WITH 1000000000);
  ELSE
    -- Já era IDENTITY BY DEFAULT no banco (o export não mostra): só garante que o próximo valor gerado fica na faixa alta.
    v_seq := pg_get_serial_sequence('public.cursos', 'id_curso');
    EXECUTE format('SELECT last_value FROM %s', v_seq) INTO v_ultimo;
    IF v_ultimo < 1000000000 THEN
      IF v_max >= 1000000000 THEN
        RAISE EXCEPTION 'cursos.id_curso já tem valor >= 1000000000 (%): revisar a faixa antes de aplicar', v_max;
      END IF;
      ALTER TABLE public.cursos ALTER COLUMN id_curso RESTART WITH 1000000000;
    END IF;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 7. Universidade do usuário: só o backend (service_role) altera
-- ---------------------------------------------------------------------------
-- Privilégio por coluna só vale sem o privilégio de tabela; por isso o REVOKE de tabela antes do GRANT por coluna.
REVOKE UPDATE ON public.users FROM anon, authenticated;
GRANT UPDATE (email, nome_completo) ON public.users TO authenticated;

COMMENT ON TYPE public.universidade IS
  'Universidades atendidas. Não é entidade: horários, regex de código, marca e recursos ficam na config do código (DEC-UFRN-001).';
COMMENT ON COLUMN public.users.universidade IS
  'Definida no cadastro pelo build do frontend; só o backend altera (o fluxograma salvo aponta para o catálogo desta universidade).';
COMMENT ON COLUMN public.cursos.id_externo IS 'Id do curso na fonte da universidade (UFRN: API/dados abertos). NULL na UnB.';
COMMENT ON COLUMN public.matrizes.id_externo IS 'Id do currículo na fonte da universidade (UFRN: id-curriculo). NULL na UnB.';
COMMENT ON COLUMN public.materias.id_externo IS 'Id do componente na fonte da universidade (UFRN: id-componente). NULL na UnB.';

COMMIT;
