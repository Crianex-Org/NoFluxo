-- Analytics de uso no dashboard admin: usuários ativos por dia (DAU) e
-- acessos por rota (#353) (17/11/2026).
-- Aplicar manualmente no SQL Editor do Supabase ANTES do deploy do backend
-- com o AnalyticsController (sem a migration, o backend registra um aviso no
-- log e descarta os acessos; o card do dashboard pede para aplicá-la).
-- Idempotente: pode ser reaplicada.
--
-- Por quê: não há visibilidade de quantas pessoas usam o app por dia nem de
-- quais telas concentram o uso. Isso serve para validar lançamentos e
-- priorizar melhorias com dado real.
--
-- Desenho (sem tabela de eventos brutos):
--   * analytics_acessos_dia(dia, rota, acessos): um contador por dia e rota,
--     somado com INSERT ... ON CONFLICT. A leitura do dashboard soma poucas
--     linhas (≤ rotas × dias), sem contagem sobre tabela transacional, sem
--     view materializada nem job.
--   * analytics_usuarios_dia(dia, usuario_hash): uma linha por usuário logado
--     por dia, para o DAU = count(*). O hash é HMAC-SHA256(segredo, dia + id)
--     calculado no backend (ANALYTICS_HASH_SECRET): não dá para voltar ao
--     usuário sem o segredo e o mesmo aluno gera um hash diferente a cada
--     dia, então não se segue ninguém entre dias.
--   * rota: o padrão da rota do SvelteKit, normalizado no cliente e
--     revalidado no backend (ex.: /meu-fluxograma/:courseName). Nunca
--     guarda IDs, query string, hash, payload, IP ou user-agent. Rota fora
--     do formato vira '/outros'.
--   * Teto de 200 rotas distintas por dia: o endpoint de ingestão é público,
--     e sem teto alguém poderia criar uma linha por rota inventada até
--     encher o banco. Rota nova depois do teto conta em '/outros'. O app tem
--     bem menos de 200 telas.
--   * Dia no fuso de Brasília, como o resto do dashboard.
--
-- O que cria:
--   1. analytics_acessos_dia e analytics_usuarios_dia (RLS ligada, sem acesso
--      para anon/authenticated: só pelas funções abaixo).
--   2. registrar_acesso(rota, usuario_hash, dia): só service_role (backend).
--      O dia vem do backend, o mesmo usado no hash: na virada da meia-noite o
--      aluno não cai num dia com o hash do outro. Dia fora de ±1 do dia de
--      Brasília no banco é ignorado (usa o do banco).
--   3. get_analytics_acessos(inicio, fim): só has_admin_scope('dashboard').
--      Janela máxima de 366 dias.
--   4. limpar_analytics_acessos(manter_dias): expurgo, só service_role.
--      Agendado diariamente no pg_cron (job 'analytics_acessos_expurgo',
--      mantém 400 dias) se a extensão estiver instalada. Sem pg_cron, rode à
--      mão: SELECT public.limpar_analytics_acessos(400);
--
-- Exclusão de conta: as tabelas não têm user_id, então não há o que apagar
-- por usuário (o hash do dia não é ligável à conta sem o segredo).
--
-- REVERSÃO (rodar numa transação):
--   SELECT cron.unschedule('analytics_acessos_expurgo');  -- se houver pg_cron
--   DROP FUNCTION IF EXISTS public.limpar_analytics_acessos(integer);
--   DROP FUNCTION IF EXISTS public.get_analytics_acessos(date, date);
--   DROP FUNCTION IF EXISTS public.registrar_acesso(text, text, date);
--   DROP TABLE IF EXISTS public.analytics_usuarios_dia;
--   DROP TABLE IF EXISTS public.analytics_acessos_dia;

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.analytics_acessos_dia (
  dia      date    NOT NULL,
  rota     text    NOT NULL,
  acessos  integer NOT NULL DEFAULT 0 CHECK (acessos >= 0),
  PRIMARY KEY (dia, rota),
  CONSTRAINT analytics_acessos_rota_formato CHECK (rota ~ '^/[A-Za-z0-9/:_-]{0,80}$')
);

CREATE TABLE IF NOT EXISTS public.analytics_usuarios_dia (
  dia           date NOT NULL,
  usuario_hash  text NOT NULL,
  PRIMARY KEY (dia, usuario_hash),
  CONSTRAINT analytics_usuarios_hash_formato CHECK (usuario_hash ~ '^[0-9a-f]{64}$')
);

ALTER TABLE public.analytics_acessos_dia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.analytics_usuarios_dia ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.analytics_acessos_dia FROM anon, authenticated;
REVOKE ALL ON public.analytics_usuarios_dia FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.analytics_acessos_dia TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.analytics_usuarios_dia TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Escrita (backend)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.registrar_acesso(
  p_rota text,
  p_usuario_hash text DEFAULT NULL,
  p_dia date DEFAULT NULL
)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_dia  date := CASE
    WHEN p_dia BETWEEN v_hoje - 1 AND v_hoje + 1 THEN p_dia
    ELSE v_hoje
  END;
  v_rota text := CASE
    WHEN p_rota ~ '^/[A-Za-z0-9/:_-]{0,80}$' THEN p_rota
    ELSE '/outros'
  END;
BEGIN
  -- Teto de rotas distintas no dia (ver cabeçalho): rota nova além dele vai
  -- para '/outros'; as que já existem continuam somando.
  IF v_rota <> '/outros'
     AND NOT EXISTS (SELECT 1 FROM public.analytics_acessos_dia WHERE dia = v_dia AND rota = v_rota)
     AND (SELECT count(*) FROM public.analytics_acessos_dia WHERE dia = v_dia) >= 200 THEN
    v_rota := '/outros';
  END IF;

  INSERT INTO public.analytics_acessos_dia AS a (dia, rota, acessos)
  VALUES (v_dia, v_rota, 1)
  ON CONFLICT (dia, rota) DO UPDATE SET acessos = a.acessos + 1;

  IF p_usuario_hash ~ '^[0-9a-f]{64}$' THEN
    INSERT INTO public.analytics_usuarios_dia (dia, usuario_hash)
    VALUES (v_dia, p_usuario_hash)
    ON CONFLICT DO NOTHING;
  END IF;
END;
$function$;

-- ---------------------------------------------------------------------------
-- 3. Leitura (dashboard admin)
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.get_analytics_acessos(p_inicio date DEFAULT NULL, p_fim date DEFAULT NULL)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_hoje   date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_fim    date := LEAST(COALESCE(p_fim, v_hoje), v_hoje);
  v_inicio date := COALESCE(p_inicio, v_fim - 29);
  v_dias   jsonb;
  v_rotas  jsonb;
BEGIN
  IF NOT public.has_admin_scope('dashboard') THEN
    RAISE EXCEPTION 'forbidden: dashboard scope required';
  END IF;

  IF v_inicio > v_fim THEN
    v_inicio := v_fim;
  END IF;
  -- Janela máxima de 366 dias: a consulta continua barata em qualquer filtro.
  v_inicio := GREATEST(v_inicio, v_fim - 365);

  SELECT jsonb_agg(
           jsonb_build_object(
             'dia', d.dia,
             'usuarios', COALESCE(u.usuarios, 0),
             'acessos', COALESCE(a.acessos, 0)
           ) ORDER BY d.dia)
    INTO v_dias
    FROM (SELECT generate_series(v_inicio, v_fim, interval '1 day')::date AS dia) d
    LEFT JOIN (
      SELECT dia, count(*)::int AS usuarios
        FROM public.analytics_usuarios_dia
       WHERE dia BETWEEN v_inicio AND v_fim
       GROUP BY dia
    ) u ON u.dia = d.dia
    LEFT JOIN (
      SELECT dia, sum(acessos)::int AS acessos
        FROM public.analytics_acessos_dia
       WHERE dia BETWEEN v_inicio AND v_fim
       GROUP BY dia
    ) a ON a.dia = d.dia;

  SELECT COALESCE(jsonb_agg(jsonb_build_object('rota', r.rota, 'acessos', r.acessos)
                            ORDER BY r.acessos DESC, r.rota), '[]'::jsonb)
    INTO v_rotas
    FROM (
      SELECT rota, sum(acessos)::int AS acessos
        FROM public.analytics_acessos_dia
       WHERE dia BETWEEN v_inicio AND v_fim
       GROUP BY rota
       ORDER BY sum(acessos) DESC, rota
       LIMIT 20
    ) r;

  RETURN jsonb_build_object(
    'inicio', v_inicio,
    'fim', v_fim,
    'dias', COALESCE(v_dias, '[]'::jsonb),
    'rotas', v_rotas
  );
END;
$function$;

-- ---------------------------------------------------------------------------
-- 4. Expurgo
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.limpar_analytics_acessos(p_manter_dias integer DEFAULT 400)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_corte date := (now() AT TIME ZONE 'America/Sao_Paulo')::date - GREATEST(p_manter_dias, 30);
  v_a integer;
  v_u integer;
BEGIN
  DELETE FROM public.analytics_acessos_dia WHERE dia < v_corte;
  GET DIAGNOSTICS v_a = ROW_COUNT;
  DELETE FROM public.analytics_usuarios_dia WHERE dia < v_corte;
  GET DIAGNOSTICS v_u = ROW_COUNT;
  RETURN v_a + v_u;
END;
$function$;

REVOKE EXECUTE ON FUNCTION public.registrar_acesso(text, text, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.registrar_acesso(text, text, date) TO service_role;
REVOKE EXECUTE ON FUNCTION public.limpar_analytics_acessos(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.limpar_analytics_acessos(integer) TO service_role;
REVOKE EXECUTE ON FUNCTION public.get_analytics_acessos(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_analytics_acessos(date, date) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Expurgo diário via pg_cron (só se a extensão existir; cron.schedule com
--    o mesmo nome sobrescreve o agendamento, então o bloco é idempotente).
-- ---------------------------------------------------------------------------

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.schedule(
      'analytics_acessos_expurgo',
      '15 4 * * *',
      $cron1$ SELECT public.limpar_analytics_acessos(400); $cron1$
    );
  ELSE
    RAISE NOTICE 'pg_cron não instalado — habilite em Dashboard → Database → Extensions e reaplique esta migration para agendar o expurgo dos acessos (ou rode SELECT public.limpar_analytics_acessos(400); à mão).';
  END IF;
END
$cron$;

COMMIT;
