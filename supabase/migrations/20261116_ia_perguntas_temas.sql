-- Temas das perguntas feitas à IA, para FAQ e melhoria do produto (16/11/2026).
-- Aplicar manualmente no SQL Editor do Supabase. Pode ser antes ou depois do
-- deploy do backend: sem esta migration o job de classificação fica inativo
-- (avisa uma vez no log) e o card do dashboard não aparece.
-- Idempotente: pode ser reaplicada.
--
-- Por quê: ai_usage_log.request_excerpt já guarda os primeiros 120 caracteres
-- de cada pergunta desde maio/2026, mas texto livre não agrega — "quais as
-- perguntas mais feitas" pede um tema por pergunta. Um job do backend
-- (services/perguntas_temas_job.ts) classifica em lote, fora do caminho da
-- resposta ao aluno.
--
-- Tamanho: NÃO copia o texto. ai_pergunta_temas tem uma linha curta por
-- pergunta (~100 bytes; ~1.400 perguntas/mês em nov/2026 ≈ 2 MB por ano com o
-- índice). O exemplo mostrado no dashboard vem de ai_usage_log por pergunta_id.
--
-- O que cria:
--   * ai_pergunta_temas: pergunta_id (o mesmo de ai_usage_log), rota, tema,
--     `automatica` (texto gerado por botão do site, não digitado) e `sensivel`
--     (o texto trazia dado pessoal e foi apagado). Sem usuário: o vínculo com o
--     aluno existe só via ai_usage_log.user_id, que a exclusão de conta já anula.
--   * ai_rotas_de_pergunta(): rotas em que o texto é a pergunta do aluno.
--   * ai_perguntas_pendentes(limite, dias): perguntas ainda sem tema.
--   * registrar_ai_pergunta_temas(itens): grava os temas e, nas marcadas como
--     sensíveis, troca request_excerpt por '[removido: dado sensível]' em todas
--     as linhas da pergunta — na mesma transação.
--   * get_ai_perguntas_metrics(dias): o que o dashboard admin lê (escopo
--     'dashboard'): ranking por tema com exemplos e as perguntas fora de escopo.
--   * Tabela e funções de escrita só para service_role.
--
-- REVERSÃO (rodar numa transação; o texto apagado por ser sensível não volta):
--   DROP FUNCTION IF EXISTS public.get_ai_perguntas_metrics(integer);
--   DROP FUNCTION IF EXISTS public.registrar_ai_pergunta_temas(jsonb);
--   DROP FUNCTION IF EXISTS public.ai_perguntas_pendentes(integer, integer);
--   DROP FUNCTION IF EXISTS public.ai_rotas_de_pergunta();
--   DROP TABLE IF EXISTS public.ai_pergunta_temas;

BEGIN;

CREATE TABLE IF NOT EXISTS public.ai_pergunta_temas (
  pergunta_id     uuid PRIMARY KEY,
  -- Quando a pergunta foi feita (não quando foi classificada).
  created_at      timestamptz NOT NULL,
  classificado_em timestamptz NOT NULL DEFAULT now(),
  endpoint        text NOT NULL CHECK (char_length(endpoint) BETWEEN 1 AND 100),
  tema            text NOT NULL CHECK (tema IN (
    'optativas', 'grade_horarios', 'mover_materia', 'pre_requisitos', 'formatura',
    'info_disciplina', 'equivalencias', 'regras_unb', 'uso_do_site',
    'continuacao', 'fora_de_escopo', 'outro'
  )),
  automatica      boolean NOT NULL DEFAULT false,
  sensivel        boolean NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_ai_pergunta_temas_created ON public.ai_pergunta_temas (created_at DESC);
-- O job e o dashboard buscam as linhas de uma pergunta pelo id.
CREATE INDEX IF NOT EXISTS idx_ai_usage_log_pergunta ON public.ai_usage_log (pergunta_id)
  WHERE pergunta_id IS NOT NULL;

ALTER TABLE public.ai_pergunta_temas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ai_pergunta_temas FROM anon, authenticated;
GRANT SELECT, INSERT ON public.ai_pergunta_temas TO service_role;

-- Rotas em que request_excerpt é o que o aluno escreveu. Ficam de fora as
-- chamadas de sistema (dificuldade do plano, memória do chat, embeddings).
CREATE OR REPLACE FUNCTION public.ai_rotas_de_pergunta()
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
AS $function$
  SELECT ARRAY['planejamento-chat', 'assistente-chat', 'chat-send',
               'analyze', 'analyze-sabia', 'analyze-sabia-stream']::text[];
$function$;

CREATE OR REPLACE FUNCTION public.ai_perguntas_pendentes(p_limite integer DEFAULT 40, p_dias integer DEFAULT 45)
 RETURNS TABLE (pergunta_id uuid, endpoint text, texto text, created_at timestamptz)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT p.pergunta_id, p.endpoint, p.request_excerpt, p.created_at
    FROM (
      SELECT DISTINCT ON (l.pergunta_id) l.pergunta_id, l.endpoint, l.request_excerpt, l.created_at
        FROM ai_usage_log l
       WHERE l.pergunta_id IS NOT NULL
         AND l.endpoint = ANY (ai_rotas_de_pergunta())
         AND l.created_at > now() - make_interval(days => GREATEST(1, LEAST(COALESCE(p_dias, 45), 365)))
         AND btrim(COALESCE(l.request_excerpt, '')) <> ''
         AND NOT EXISTS (SELECT 1 FROM ai_pergunta_temas t WHERE t.pergunta_id = l.pergunta_id)
       ORDER BY l.pergunta_id, l.created_at
    ) p
   ORDER BY p.created_at DESC
   LIMIT GREATEST(1, LEAST(COALESCE(p_limite, 40), 200));
$function$;

-- p_itens: [{ pergunta_id, endpoint, created_at, tema, automatica, sensivel }].
-- Devolve quantas linhas entraram (pergunta já classificada é ignorada).
CREATE OR REPLACE FUNCTION public.registrar_ai_pergunta_temas(p_itens jsonb)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_gravadas integer;
BEGIN
  WITH itens AS (
    SELECT (i->>'pergunta_id')::uuid            AS pergunta_id,
           i->>'endpoint'                        AS endpoint,
           (i->>'created_at')::timestamptz       AS created_at,
           i->>'tema'                            AS tema,
           COALESCE((i->>'automatica')::boolean, false) AS automatica,
           COALESCE((i->>'sensivel')::boolean, false)   AS sensivel
      FROM jsonb_array_elements(COALESCE(p_itens, '[]'::jsonb)) AS i
  ), gravadas AS (
    INSERT INTO ai_pergunta_temas (pergunta_id, endpoint, created_at, tema, automatica, sensivel)
    SELECT pergunta_id, endpoint, created_at, tema, automatica, sensivel FROM itens
    ON CONFLICT (pergunta_id) DO NOTHING
    RETURNING pergunta_id
  )
  SELECT count(*) INTO v_gravadas FROM gravadas;

  UPDATE ai_usage_log l
     SET request_excerpt = '[removido: dado sensível]'
    FROM jsonb_array_elements(COALESCE(p_itens, '[]'::jsonb)) AS i
   WHERE COALESCE((i->>'sensivel')::boolean, false)
     AND l.pergunta_id = (i->>'pergunta_id')::uuid;

  RETURN v_gravadas;
END;
$function$;

CREATE OR REPLACE FUNCTION public.get_ai_perguntas_metrics(p_days integer DEFAULT 30)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_dias      integer := GREATEST(1, LEAST(COALESCE(p_days, 30), 365));
  v_resultado jsonb;
BEGIN
  IF NOT public.has_admin_scope('dashboard') THEN
    RAISE EXCEPTION 'forbidden: dashboard scope required';
  END IF;

  WITH perguntas AS (
    -- Texto de cada pergunta: a primeira linha dela numa rota de pergunta.
    SELECT t.pergunta_id, t.created_at, t.endpoint, t.tema, t.automatica, t.sensivel,
           (SELECT l.request_excerpt FROM ai_usage_log l
             WHERE l.pergunta_id = t.pergunta_id AND l.endpoint = ANY (ai_rotas_de_pergunta())
             ORDER BY l.created_at LIMIT 1) AS texto
      FROM ai_pergunta_temas t
     WHERE t.created_at >= now() - make_interval(days => v_dias)
  ), mostraveis AS (
    -- Uma linha por texto digitado (a mais recente), sem as apagadas.
    SELECT DISTINCT ON (tema, lower(btrim(texto))) tema, texto, created_at, endpoint
      FROM perguntas
     WHERE NOT automatica AND NOT sensivel AND btrim(COALESCE(texto, '')) <> ''
     ORDER BY tema, lower(btrim(texto)), created_at DESC
  ), por_tema AS (
    SELECT p.tema,
           count(*) AS perguntas,
           count(*) FILTER (WHERE p.automatica) AS automaticas,
           COALESCE((SELECT jsonb_agg(e.texto ORDER BY e.created_at DESC)
                       FROM (SELECT m.texto, m.created_at FROM mostraveis m
                              WHERE m.tema = p.tema ORDER BY m.created_at DESC LIMIT 5) e), '[]'::jsonb) AS exemplos
      FROM perguntas p
     WHERE p.tema NOT IN ('continuacao', 'fora_de_escopo')
     GROUP BY p.tema
  )
  SELECT jsonb_build_object(
           'dias', v_dias,
           'total', (SELECT count(*) FROM perguntas),
           'digitadas', (SELECT count(*) FROM perguntas WHERE NOT automatica AND tema <> 'continuacao'),
           'automaticas', (SELECT count(*) FROM perguntas WHERE automatica),
           'continuacoes', (SELECT count(*) FROM perguntas WHERE tema = 'continuacao' AND NOT automatica),
           'fora_de_escopo', (SELECT count(*) FROM perguntas WHERE tema = 'fora_de_escopo'),
           'sensiveis_removidas', (SELECT count(*) FROM perguntas WHERE sensivel),
           'ultima_classificacao', (SELECT max(classificado_em) FROM ai_pergunta_temas),
           'pendentes', (SELECT count(*) FROM ai_perguntas_pendentes(200, 45)),
           'por_tema', COALESCE((SELECT jsonb_agg(jsonb_build_object(
                                   'tema', tema, 'perguntas', perguntas,
                                   'automaticas', automaticas, 'exemplos', exemplos)
                                 ORDER BY perguntas DESC, tema) FROM por_tema), '[]'::jsonb),
           'fora_de_escopo_exemplos', COALESCE((
             SELECT jsonb_agg(jsonb_build_object('texto', f.texto, 'created_at', f.created_at, 'endpoint', f.endpoint)
                              ORDER BY f.created_at DESC)
               FROM (SELECT texto, created_at, endpoint FROM mostraveis
                      WHERE tema = 'fora_de_escopo' ORDER BY created_at DESC LIMIT 20) f), '[]'::jsonb))
    INTO v_resultado;

  RETURN v_resultado;
END;
$function$;

REVOKE ALL ON FUNCTION public.ai_perguntas_pendentes(integer, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.registrar_ai_pergunta_temas(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ai_perguntas_pendentes(integer, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.registrar_ai_pergunta_temas(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.get_ai_perguntas_metrics(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_ai_perguntas_metrics(integer) TO authenticated, service_role;

COMMIT;
