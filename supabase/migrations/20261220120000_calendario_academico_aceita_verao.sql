-- calendario_academico passa a receber o verão (AAAA.4, ex.: 2026.4 = 11/01 a 17/02/2027).
-- Idempotente e NÃO aplicada automaticamente (migrations são aplicadas à mão no SQL Editor).
-- Remove qualquer CHECK que valide o formato de `periodo` e recria aceitando [124].
-- Não assume o nome da constraint: procura em pg_constraint pela tabela/coluna.
--
-- ATENÇÃO (fora deste arquivo): as RPCs de produção periodo_letivo_atual(),
-- periodo_letivo_vigente e scraping_turmas_decisao devem ignorar linhas com
-- periodo LIKE '%.4' (senão o verão vira "vigente" e muda a cadência do scraping);
-- o DDL delas não está no repo, então a auditoria é manual e deve vir ANTES de
-- o scrape_calendario.yml gravar o .4.
-- Antes de aplicar, liste TODOS os CHECKs da tabela (inclusive multi-coluna, que
-- este bloco não remove, ex.: ano vs data_inicio — o .4 tem ano=2026 e datas de 2027):
--   SELECT conname, pg_get_constraintdef(oid) FROM pg_constraint
--   WHERE conrelid = 'public.calendario_academico'::regclass;

DO $$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.calendario_academico') IS NULL THEN
    RAISE NOTICE 'public.calendario_academico não existe; nada a fazer.';
    RETURN;
  END IF;

  FOR r IN
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_attribute a
      ON a.attrelid = c.conrelid AND a.attnum = ANY (c.conkey)
    WHERE c.conrelid = 'public.calendario_academico'::regclass
      AND c.contype = 'c'
      AND a.attname = 'periodo'
      AND array_length(c.conkey, 1) = 1
  LOOP
    EXECUTE format(
      'ALTER TABLE public.calendario_academico DROP CONSTRAINT %I', r.conname
    );
  END LOOP;

  ALTER TABLE public.calendario_academico
    ADD CONSTRAINT calendario_academico_periodo_formato_check
    CHECK (periodo ~ '^\d{4}\.[124]$');
END
$$;
