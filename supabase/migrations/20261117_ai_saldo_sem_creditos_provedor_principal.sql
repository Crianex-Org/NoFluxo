-- Alerta "Créditos acabaram" só para o provedor principal (17/11/2026).
-- Aplicar manualmente no SQL Editor do Supabase DEPOIS de 20260930_ai_saldo.sql.
-- Substitui 20261116_ai_saldo_sem_creditos_por_modelo.sql (traz o por_modelo
-- dela): quem ainda não aplicou aquela pode aplicar só esta. Idempotente.
--
-- Por quê: desde 13/11/2026 a Darcy responde pela Claude. Uma única recusa da
-- Maritaca (sabiazinho-4, consolidação de memória do chat, 16/11 às 22h36)
-- acendeu "Créditos acabaram" por 24 h no topo do dashboard, com a Claude
-- respondendo normalmente e com saldo.
--
-- O que muda em ai_saldo_status_em:
--   * 'sem_creditos' só entra em `alertas`/`nivel` quando a recusa é de um
--     modelo de ai_saldo_config.modelos_maritaca — a lista do provedor cujo
--     saldo este painel acompanha (hoje, os modelos da Claude).
--   * sem_creditos.eventos_principal: quantas recusas são desse provedor.
--   * sem_creditos.eventos / ultimo_evento / por_modelo continuam contando
--     todas as recusas da janela; o dashboard usa por_modelo para uma nota
--     discreta quando quem recusou foi um provedor secundário.
--   O resto da função é cópia de 20261116_ai_saldo_sem_creditos_por_modelo.sql.
--
-- REVERSÃO: reaplicar 20261116_ai_saldo_sem_creditos_por_modelo.sql.
-- Privilégios não mudam: CREATE OR REPLACE os mantém.

BEGIN;

CREATE OR REPLACE FUNCTION public.ai_saldo_status_em(p_agora timestamptz)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  c                 public.ai_saldo_config;
  v_moeda           text;
  v_base            public.ai_saldo_registros;
  v_ultimo          public.ai_saldo_registros;
  v_ultimo_nome     text;
  v_ultimo_email    text;
  v_recargas        numeric := 0;
  v_n_recargas      integer := 0;
  v_saldo_base      numeric;
  v_custo           numeric := 0;
  v_saldo           numeric;
  v_sem_preco       jsonb := '[]'::jsonb;
  v_hoje            date := (p_agora AT TIME ZONE 'America/Sao_Paulo')::date;
  v_hoje_ts         timestamptz;
  v_inicio_janela   date;
  v_primeiro_dia    date;
  v_dias_completos  integer;
  v_horas_hoje      numeric;
  v_dias            numeric;
  v_custo_janela    numeric;
  v_media           numeric;
  v_dias_restantes  numeric;
  v_ult_sem_cred    timestamptz;
  v_n_sem_cred      integer;
  v_sem_cred_modelo jsonb := '{}'::jsonb;
  v_n_sem_cred_princ integer := 0;
  v_dias_desde      numeric;
  v_alertas         text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO c FROM public.ai_saldo_config WHERE id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ai_saldo_config sem linha: reaplique 20260930_ai_saldo.sql';
  END IF;

  SELECT COALESCE(max(currency), 'BRL') INTO v_moeda FROM public.ai_pricing;

  -- Base: último saldo informado + recargas registradas depois dele.
  SELECT * INTO v_base FROM public.ai_saldo_registros r
   WHERE r.tipo = 'saldo_atual' AND r.registrado_em <= p_agora
   ORDER BY r.registrado_em DESC, r.id DESC LIMIT 1;

  SELECT * INTO v_ultimo FROM public.ai_saldo_registros r
   WHERE r.registrado_em <= p_agora
   ORDER BY r.registrado_em DESC, r.id DESC LIMIT 1;

  IF v_ultimo.id IS NOT NULL THEN
    SELECT u.nome_completo, u.email INTO v_ultimo_nome, v_ultimo_email
      FROM public.users u WHERE u.auth_id = v_ultimo.registrado_por
     LIMIT 1;
    v_dias_desde := round((EXTRACT(EPOCH FROM (p_agora - v_ultimo.registrado_em)) / 86400.0)::numeric, 1);
  END IF;

  IF v_base.id IS NOT NULL THEN
    SELECT COALESCE(sum(r.valor), 0), count(*) INTO v_recargas, v_n_recargas
      FROM public.ai_saldo_registros r
     WHERE r.tipo = 'recarga' AND r.registrado_em <= p_agora
       AND (r.registrado_em, r.id) > (v_base.registrado_em, v_base.id);

    SELECT COALESCE(sum(
             (l.prompt_tokens / 1000.0) * COALESCE(p.input_per_1k, 0)
           + (l.completion_tokens / 1000.0) * COALESCE(p.output_per_1k, 0)), 0),
           COALESCE(jsonb_agg(DISTINCT l.model) FILTER (
             WHERE p.model IS NULL OR (p.input_per_1k = 0 AND p.output_per_1k = 0)), '[]'::jsonb)
      INTO v_custo, v_sem_preco
      FROM public.ai_usage_log l
      LEFT JOIN public.ai_pricing p ON p.model = l.model
     WHERE l.model = ANY (c.modelos_maritaca)
       AND l.created_at >= v_base.registrado_em
       AND l.created_at <= p_agora;

    v_saldo_base := v_base.valor + v_recargas;
    v_saldo := v_saldo_base - v_custo;
  END IF;

  -- Previsão: dias completos de Brasília [hoje - janela, hoje - 1]; só hoje,
  -- proporcional às horas passadas, quando o log ainda não tem dia completo.
  v_hoje_ts := v_hoje::timestamp AT TIME ZONE 'America/Sao_Paulo';

  SELECT min((l.created_at AT TIME ZONE 'America/Sao_Paulo')::date) INTO v_primeiro_dia
    FROM public.ai_usage_log l
   WHERE l.model = ANY (c.modelos_maritaca) AND l.created_at <= p_agora;

  IF v_primeiro_dia IS NOT NULL THEN
    IF v_primeiro_dia < v_hoje THEN
      v_inicio_janela  := GREATEST(v_primeiro_dia, v_hoje - c.janela_previsao_dias);
      v_dias_completos := v_hoje - v_inicio_janela;
      v_dias           := v_dias_completos;
    ELSE
      v_inicio_janela  := v_hoje;
      v_dias_completos := 0;
      v_horas_hoje     := GREATEST(EXTRACT(EPOCH FROM (p_agora - v_hoje_ts)) / 3600.0, 1);
      v_dias           := v_horas_hoje / 24.0;
    END IF;

    SELECT COALESCE(sum(
             (l.prompt_tokens / 1000.0) * COALESCE(p.input_per_1k, 0)
           + (l.completion_tokens / 1000.0) * COALESCE(p.output_per_1k, 0)), 0)
      INTO v_custo_janela
      FROM public.ai_usage_log l
      LEFT JOIN public.ai_pricing p ON p.model = l.model
     WHERE l.model = ANY (c.modelos_maritaca)
       AND l.created_at >= (v_inicio_janela::timestamp AT TIME ZONE 'America/Sao_Paulo')
       AND l.created_at <= p_agora
       AND (v_horas_hoje IS NOT NULL OR l.created_at < v_hoje_ts);
    v_media := v_custo_janela / v_dias;
  END IF;

  IF v_saldo IS NOT NULL AND v_media > 0 THEN
    v_dias_restantes := round(GREATEST(v_saldo, 0) / v_media, 1);
  END IF;

  -- Erro real de falta de créditos.
  SELECT max(l.created_at), count(*) INTO v_ult_sem_cred, v_n_sem_cred
    FROM public.ai_usage_log l
   WHERE l.erro_codigo = 'ai_sem_creditos'
     AND l.created_at > p_agora - make_interval(hours => c.sem_creditos_horas)
     AND l.created_at <= p_agora;

  -- Quem recusou: o mesmo marcador vale para a Claude e para a Maritaca
  -- (isMaritacaSemCreditos), e o texto do alerta depende do provedor.
  SELECT COALESCE(jsonb_object_agg(m.model, jsonb_build_object(
           'eventos', m.n, 'ultimo_evento', m.ultimo)), '{}'::jsonb)
    INTO v_sem_cred_modelo
    FROM (SELECT l.model, count(*) AS n, max(l.created_at) AS ultimo
            FROM public.ai_usage_log l
           WHERE l.erro_codigo = 'ai_sem_creditos'
             AND l.created_at > p_agora - make_interval(hours => c.sem_creditos_horas)
             AND l.created_at <= p_agora
           GROUP BY l.model) m;

  -- O alerta só acende por recusa do provedor acompanhado neste painel
  -- (ai_saldo_config.modelos_maritaca). Recusa de outro modelo segue em
  -- sem_creditos.por_modelo, para o dashboard mostrar uma nota discreta.
  SELECT count(*) INTO v_n_sem_cred_princ
    FROM public.ai_usage_log l
   WHERE l.erro_codigo = 'ai_sem_creditos'
     AND l.model = ANY (c.modelos_maritaca)
     AND l.created_at > p_agora - make_interval(hours => c.sem_creditos_horas)
     AND l.created_at <= p_agora;

  IF v_n_sem_cred_princ > 0 THEN
    v_alertas := array_append(v_alertas, 'sem_creditos');
  END IF;
  IF v_saldo IS NOT NULL THEN
    IF v_saldo < c.urgente_reais OR v_dias_restantes < c.urgente_dias THEN
      v_alertas := array_append(v_alertas, 'urgente');
    ELSIF v_saldo < c.atencao_reais OR v_dias_restantes < c.atencao_dias THEN
      v_alertas := array_append(v_alertas, 'atencao');
    END IF;
  END IF;
  IF v_ultimo.id IS NULL
     OR p_agora - v_ultimo.registrado_em > make_interval(days => c.desatualizado_dias) THEN
    v_alertas := array_append(v_alertas, 'desatualizado');
  END IF;

  RETURN jsonb_build_object(
    'moeda',            v_moeda,
    'agora',            p_agora,
    'configurado',      v_base.id IS NOT NULL,
    'saldo_estimado',   round(v_saldo, 2),
    'saldo_base',       round(v_saldo_base, 2),
    'custo_desde_base', round(v_custo, 4),
    'base', CASE WHEN v_base.id IS NULL THEN NULL ELSE jsonb_build_object(
      'valor',          v_base.valor,
      'registrado_em',  v_base.registrado_em,
      'recargas',       v_recargas,
      'n_recargas',     v_n_recargas) END,
    'ultimo_registro', CASE WHEN v_ultimo.id IS NULL THEN NULL ELSE jsonb_build_object(
      'tipo',           v_ultimo.tipo,
      'valor',          v_ultimo.valor,
      'registrado_em',  v_ultimo.registrado_em,
      'registrado_por', v_ultimo.registrado_por,
      'nome',           v_ultimo_nome,
      'email',          v_ultimo_email,
      'observacao',     v_ultimo.observacao,
      'dias_atras',     v_dias_desde) END,
    'previsao', jsonb_build_object(
      'janela_dias',       c.janela_previsao_dias,
      'dias_considerados', COALESCE(v_dias_completos, 0),
      'horas_hoje',        round(v_horas_hoje, 1),
      'parcial',           COALESCE(v_dias_completos, 0) < c.janela_previsao_dias,
      'custo_janela',      round(COALESCE(v_custo_janela, 0), 4),
      'media_diaria',      round(v_media, 4),
      'dias_restantes',    v_dias_restantes),
    'sem_creditos', jsonb_build_object(
      'janela_horas',  c.sem_creditos_horas,
      'eventos',       v_n_sem_cred,
      'ultimo_evento', v_ult_sem_cred,
      'por_modelo',    v_sem_cred_modelo,
      'eventos_principal', v_n_sem_cred_princ),
    'modelos_maritaca',           to_jsonb(c.modelos_maritaca),
    'modelos_maritaca_sem_preco', v_sem_preco,
    'limiares', jsonb_build_object(
      'urgente_reais',      c.urgente_reais,
      'urgente_dias',       c.urgente_dias,
      'atencao_reais',      c.atencao_reais,
      'atencao_dias',       c.atencao_dias,
      'desatualizado_dias', c.desatualizado_dias),
    'alertas', to_jsonb(v_alertas),
    'nivel',   COALESCE(v_alertas[1], 'ok')
  );
END;
$function$;

COMMIT;
