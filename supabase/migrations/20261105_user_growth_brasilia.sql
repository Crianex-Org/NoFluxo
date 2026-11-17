-- Dashboard admin: novos cadastros por dia de Brasília, com os dias zerados
-- (05/11/2026). Aplicar manualmente no SQL Editor do Supabase. Idempotente.
--
-- Antes: date_trunc(created_at) no fuso da sessão (UTC) — um cadastro feito
-- depois das 21h em Brasília caía no dia seguinte, desalinhado do gráfico de
-- custo de IA (que já agrupa por dia de Brasília) — e só os dias com cadastro
-- voltavam, de modo que um dia sem cadastro sumia do gráfico. A janela era
-- now() - p_days, que inclui um pedaço do 31º dia.
--
-- Agora: p_days dias corridos de Brasília terminando hoje (p_bucket 'day'),
-- todos presentes, com 0 quando não houve cadastro. 'week'/'month' seguem
-- agrupando a mesma janela. A assinatura não muda.

CREATE OR REPLACE FUNCTION public.get_user_growth(p_days integer DEFAULT 30, p_bucket text DEFAULT 'day'::text)
 RETURNS TABLE(bucket date, novos bigint, acumulado bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_trunc  text := CASE WHEN p_bucket IN ('day','week','month') THEN p_bucket ELSE 'day' END;
  v_hoje   date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_inicio date := v_hoje - (GREATEST(p_days, 1) - 1);
BEGIN
  IF NOT public.has_admin_scope('dashboard') THEN
    RAISE EXCEPTION 'forbidden: dashboard scope required';
  END IF;

  RETURN QUERY
  WITH dias AS (
    SELECT d::date AS dia
    FROM generate_series(v_inicio, v_hoje, interval '1 day') AS d
  ),
  por_dia AS (
    SELECT (u.created_at AT TIME ZONE 'America/Sao_Paulo')::date AS dia, count(*) AS n
    FROM public.users u
    WHERE u.created_at >= (v_inicio::timestamp AT TIME ZONE 'America/Sao_Paulo')
    GROUP BY 1
  ),
  per_bucket AS (
    SELECT date_trunc(v_trunc, d.dia)::date AS b, COALESCE(sum(pd.n), 0)::bigint AS n
    FROM dias d
    LEFT JOIN por_dia pd ON pd.dia = d.dia
    GROUP BY 1
  )
  SELECT pb.b,
         pb.n,
         sum(pb.n) OVER (ORDER BY pb.b)::bigint
  FROM per_bucket pb
  ORDER BY pb.b;
END;
$function$;
