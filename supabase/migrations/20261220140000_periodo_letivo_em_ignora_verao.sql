-- periodo_letivo_em passa a ignorar o verão (AAAA.4) da tabela calendario_academico.
--
-- Por quê: a migration 20261220120000 permite gravar o .4 em calendario_academico
-- (o scraper passa a coletá-lo). Sem este filtro, periodo_letivo_em devolveria o
-- verão como período letivo: em 20/12/2026 (férias) o ".4" é a próxima linha a
-- começar (11/01/2027, antes de 2027.1 em 15/03), e entre 11/01 e 17/02/2027 é a
-- linha que "contém hoje". Isso contaminaria periodo_letivo_atual,
-- periodo_letivo_vigente e scraping_turmas_decisao (cadência do scraping de
-- turmas e painel admin), que derivam tudo desta função. O verão é tratado à
-- parte (scrape_turmas_lite.yml, passo 3; backend periodoVerao).
--
-- Mudança: somente o filtro `ca.periodo NOT LIKE '%.4'` nas duas buscas; o corpo
-- e a assinatura são os mesmos da versão em produção (lida em 2026-12-20).
-- periodo_letivo_atual, periodo_letivo_vigente e scraping_turmas_decisao NÃO
-- precisam mudar: dependem desta função e o JOIN de periodo_letivo_vigente usa o
-- período que ela devolve (nunca .4 depois desta migration).
--
-- Idempotente (CREATE OR REPLACE). NÃO aplicada automaticamente: aplique à mão
-- no SQL Editor, ANTES de o scrape_calendario.yml gravar o .4.

CREATE OR REPLACE FUNCTION public.periodo_letivo_em(p_hoje date)
 RETURNS text
 LANGUAGE sql
 STABLE
 SET search_path TO 'public'
AS $function$
  SELECT COALESCE(
    (SELECT ca.periodo
       FROM public.calendario_academico ca
      WHERE p_hoje BETWEEN ca.data_inicio AND ca.data_fim
        AND ca.periodo NOT LIKE '%.4'
      ORDER BY ca.data_inicio
      LIMIT 1),
    (SELECT ca.periodo
       FROM public.calendario_academico ca
      WHERE ca.data_inicio > p_hoje
        AND ca.periodo NOT LIKE '%.4'
      ORDER BY ca.data_inicio
      LIMIT 1),
    extract(year from p_hoje)::text || '.' ||
      (CASE WHEN extract(month from p_hoje) <= 6 THEN '1' ELSE '2' END)
  );
$function$;
