-- Exclusão de conta por autoatendimento (site NoFluxo + app NoFluxo dos Estudos) — schema public (18/10/2026).
-- Planos: plans/2026-10-18_exclusao-de-conta-autoatendimento.md (v3.1, §6.1) e plans/2026-10-19_exclusao-conta-adendo-producao.md
-- (v2.2; o adendo vence; inclui ml_risco_scores, grade_montador e chat_conversas achados no preflight de produção de 19/10/2026;
-- a verificação final percorre as FKs para auth.users E para public.users). Aplicar manualmente no SQL Editor do Supabase ANTES do deploy do backend com a rota /conta/*
-- (o backend sobe com ACCOUNT_DELETION_ENABLED=false; sem esta migração GET /conta/exclusao-resumo e POST /conta/excluir
-- recusam com 503 EXCLUSAO_INDISPONIVEL, antes de qualquer efeito, ao receber PGRST202 do PostgREST).
-- NÃO usar `supabase migration up` para este arquivo: ele grava a versão em schema_migrations e dispara
-- STUDY_LEDGER_HISTORY_MISMATCH no banco local (aplicar com `psql -f`). Idempotente: pode ser reaplicado.
--
-- O que cria:
--   1. public.exclusoes_conta: registro pseudonimizado (sha256 do auth_id) de cada pedido, retido por 5 anos (LGPD art. 7 II/VI,
--      art. 16 I; CDC art. 27). O auth_id fica em claro (auth_id_pendente) só enquanto há trabalho pendente. RLS ligada, sem
--      policy, e SEM nenhum privilégio para anon/authenticated/service_role: toda escrita passa pelas funções abaixo.
--   2. Funções SECURITY DEFINER (dono postgres, VOLATILE, search_path vazio, EXECUTE só para service_role):
--        exclusao_conta_resumo(uuid)                  -> {bloqueio, contagens}: só leitura
--        exclusao_conta_iniciar(uuid, uuid)           -> {codigo: CRIADO|EXISTENTE|PEDIDO_ATIVO|PEDIDO_INVALIDO|LIMITE, ...}
--        excluir_dados_estudo_lote(uuid, uuid)        -> {restante, contagens}: lotes do schema study (statement_timeout de 8 s)
--        excluir_dados_da_conta(uuid, uuid)           -> apaga o resto do study e todo o public numa transação só
--        exclusao_conta_marcar(uuid, text, text)      -> {mudou, status}
--        exclusao_conta_desbanido(uuid), exclusao_conta_login_removido(uuid), exclusao_conta_segunda_passagem(uuid)
--        exclusao_conta_reivindicar(int)              -> pedidos com lease de 5 min (reconciliação)
--        exclusao_conta_status(uuid)                  -> {status, desbanido_em} ou NULL (id desconhecido)
--      expurgar_auth_audit_log(int) é só do postgres (agendada por pg_cron pelo mantenedor; não é chamada pelo backend).
--   Funções auxiliares _exclusao_*: só chamadas pelas funções acima (nenhum papel de cliente executa).
--
-- A garantia real: quem tem a service key consegue apagar UMA conta inteira, mas só depois de banir o usuário e de abrir um
-- pedido registrado pelas funções (ambos auditáveis; a tabela não aceita escrita direta nem do service_role). Não consegue apagar
-- linhas soltas, nem dados de estudo sem passar pela conta toda, nem alterar ou apagar o registro do pedido. Isso não protege de
-- um vazamento da service key, que já permite deleteUser.
--
-- O schema study é opcional: sem ele as funções só tratam o public; com ele, exigem study._erase_refusal /
-- study.apagar_lote_de_estudo / study.apagar_dados_da_conta (migração 202610120029, pelo bundle) e, se faltarem, recusam com
-- ESTUDOS_SEM_SUPORTE_A_EXCLUSAO sem apagar nada (o fluxo falha fechado: NADA_APAGADO / 503).
-- Todo DELETE/UPDATE tem WHERE (pg-safeupdate está pré-carregado no papel authenticator, que o PostgREST usa).
--
-- REVERSÃO (rodar numa transação; o registro dos pedidos só deve ser descartado se o mantenedor decidir):
--   DROP FUNCTION IF EXISTS public.expurgar_auth_audit_log(integer);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_status(uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_reivindicar(integer);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_segunda_passagem(uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_login_removido(uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_desbanido(uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_marcar(uuid, text, text);
--   DROP FUNCTION IF EXISTS public.excluir_dados_da_conta(uuid, uuid);
--   DROP FUNCTION IF EXISTS public.excluir_dados_estudo_lote(uuid, uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_iniciar(uuid, uuid);
--   DROP FUNCTION IF EXISTS public.exclusao_conta_resumo(uuid);
--   DROP FUNCTION IF EXISTS public._exclusao_limpar_sem_fk(uuid);
--   DROP FUNCTION IF EXISTS public._exclusao_pre(uuid, uuid, boolean);
--   DROP FUNCTION IF EXISTS public._exclusao_ids_user(uuid);
--   DROP FUNCTION IF EXISTS public._exclusao_del(text, text, uuid);
--   DROP FUNCTION IF EXISTS public._exclusao_col(text, text);
--   DROP FUNCTION IF EXISTS public._exclusao_somar(jsonb, jsonb);
--   DROP FUNCTION IF EXISTS public._exclusao_sujeito(uuid);
--   DROP TABLE IF EXISTS public.exclusoes_conta;   -- perde a prova de atendimento: não fazer sem decisão do mantenedor

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

-- ---------------------------------------------------------------------------
-- 1. Registro dos pedidos
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.exclusoes_conta (
  pedido_id         uuid PRIMARY KEY,
  sujeito_sha256    text NOT NULL CHECK (length(sujeito_sha256) = 64),
  auth_id_pendente  uuid,
  origem            text NOT NULL DEFAULT 'web' CHECK (origem IN ('web')),
  status            text NOT NULL CHECK (status IN ('iniciada', 'apagando', 'dados_apagados', 'arquivos_pendentes',
                                                    'login_removido', 'concluida', 'falhou_sem_efeito')),
  tentativas        integer NOT NULL DEFAULT 0,
  ultimo_erro       text CHECK (length(ultimo_erro) <= 80),
  contagens         jsonb CHECK (contagens IS NULL OR jsonb_typeof(contagens) = 'object'),
  lease_ate         timestamptz,
  solicitado_em     timestamptz NOT NULL DEFAULT now(),
  apagando_em       timestamptz,
  dados_apagados_em timestamptz,
  auth_apagado_em   timestamptz,
  desbanido_em      timestamptz,
  concluido_em      timestamptz
);
-- no máximo um pedido ativo por sujeito
CREATE UNIQUE INDEX IF NOT EXISTS exclusoes_conta_ativa ON public.exclusoes_conta (sujeito_sha256)
  WHERE status IN ('iniciada', 'apagando', 'dados_apagados', 'arquivos_pendentes', 'login_removido');
CREATE INDEX IF NOT EXISTS exclusoes_conta_status ON public.exclusoes_conta (status, solicitado_em);
ALTER TABLE public.exclusoes_conta ENABLE ROW LEVEL SECURITY;
-- o pg_default_acl do public dá arwdDxtm a anon/authenticated/service_role em tabela nova: sem este REVOKE a service key
-- inseriria um pedido direto (pulando o limite e a checagem de sujeito) e alteraria a prova de 5 anos
REVOKE ALL ON public.exclusoes_conta FROM PUBLIC, anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2. Auxiliares (nenhum papel de cliente executa)
-- ---------------------------------------------------------------------------

-- sha256 simples, não HMAC: a entrada é um UUID v4 (122 bits aleatórios), então não há ataque de dicionário que um segredo impeça
CREATE OR REPLACE FUNCTION public._exclusao_sujeito(p uuid) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT encode(sha256(convert_to(p::text, 'UTF8')), 'hex')
$fn$;

-- soma, chave a chave, dois objetos jsonb de contagens
CREATE OR REPLACE FUNCTION public._exclusao_somar(a jsonb, b jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $fn$
  SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    FROM (SELECT s.k, sum(s.v)::bigint AS v
            FROM (SELECT e.key AS k, e.value::numeric AS v FROM jsonb_each(coalesce(a, '{}'::jsonb)) e WHERE jsonb_typeof(e.value) = 'number'
                  UNION ALL
                  SELECT e.key, e.value::numeric FROM jsonb_each(coalesce(b, '{}'::jsonb)) e WHERE jsonb_typeof(e.value) = 'number') s
           GROUP BY s.k) t
$fn$;

-- tipo da coluna (NULL se a tabela ou a coluna não existe): tabelas criadas fora do repositório são sempre acessadas com guarda
CREATE OR REPLACE FUNCTION public._exclusao_col(p_tbl text, p_col text) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $fn$
  SELECT format_type(a.atttypid, NULL) FROM pg_catalog.pg_attribute a
   WHERE a.attrelid = to_regclass(p_tbl) AND a.attname = p_col AND a.attnum > 0 AND NOT a.attisdropped
$fn$;

-- DELETE FROM <tbl> WHERE <col> = <id> se a tabela e a coluna existem; devolve as linhas apagadas (coluna uuid ou text)
CREATE OR REPLACE FUNCTION public._exclusao_del(p_tbl text, p_col text, p_id uuid) RETURNS bigint
LANGUAGE plpgsql VOLATILE SET search_path = '' AS $fn$
DECLARE t text := public._exclusao_col(p_tbl, p_col); c bigint := 0;
BEGIN
  IF t IS NULL THEN RETURN 0; END IF;
  IF t = 'uuid' THEN
    EXECUTE format('DELETE FROM %s WHERE %I = $1', to_regclass(p_tbl), p_col) USING p_id;
  ELSE
    EXECUTE format('DELETE FROM %s WHERE %I::text = $1', to_regclass(p_tbl), p_col) USING p_id::text;
  END IF;
  GET DIAGNOSTICS c = ROW_COUNT;
  RETURN c;
END
$fn$;

-- linhas de public.users do titular: pelo auth_id, ou a legada sem auth_id com o email exato (sem lower(); nunca outro auth_id)
CREATE OR REPLACE FUNCTION public._exclusao_ids_user(p_auth_id uuid) RETURNS bigint[]
LANGUAGE plpgsql VOLATILE SET search_path = '' AS $fn$
DECLARE v_email text; v_ids bigint[];
BEGIN
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = p_auth_id;
  SELECT coalesce(array_agg(x.id_user), '{}') INTO v_ids FROM public.users x
   WHERE x.auth_id = p_auth_id OR (x.auth_id IS NULL AND v_email IS NOT NULL AND x.email = v_email);
  RETURN v_ids;
END
$fn$;

-- Precondições comuns, sob o advisory lock do chamador: pedido do MESMO auth_id num status permitido E usuário banido.
-- Devolve o status lido (com a linha travada FOR UPDATE). Qualquer falha: EXCLUSAO_NAO_AUTORIZADA, sem efeito.
CREATE OR REPLACE FUNCTION public._exclusao_pre(p_pedido uuid, p_auth_id uuid, p_aceita_dados boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text;
BEGIN
  IF p_pedido IS NULL OR p_auth_id IS NULL THEN RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA'; END IF;
  SELECT e.status INTO st FROM public.exclusoes_conta e
   WHERE e.pedido_id = p_pedido AND e.auth_id_pendente = p_auth_id
     AND ((e.status = 'iniciada' AND e.solicitado_em > now() - interval '15 minutes') OR e.status = 'apagando'
          OR (p_aceita_dados AND e.status IN ('dados_apagados', 'arquivos_pendentes')))
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_auth_id AND u.banned_until > now()) THEN
    RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA';
  END IF;
  RETURN st;
END
$fn$;

-- Tabelas do public SEM foreign key para o usuário (o JWT antigo ainda grava nelas depois do deleteUser); usada pela exclusão e pela
-- 2ª passagem. preferencias_grade (id_user) fica fora: depois que public.users some o backend não resolve mais o id_user.
CREATE OR REPLACE FUNCTION public._exclusao_limpar_sem_fk(p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE n jsonb := '{}'; c bigint;
BEGIN
  c := public._exclusao_del('public.ticket_reads', 'user_id', p_auth_id);
  n := n || jsonb_build_object('ticket_reads', c);
  -- anonimiza em vez de apagar: o custo de IA continua contábil; a pergunta e o vínculo com a conta saem
  c := 0;
  IF public._exclusao_col('public.ai_usage_log', 'user_id') IS NOT NULL THEN
    EXECUTE 'UPDATE public.ai_usage_log SET user_id = NULL, request_excerpt = NULL WHERE user_id = $1' USING p_auth_id;
    GET DIAGNOSTICS c = ROW_COUNT;
  END IF;
  n := n || jsonb_build_object('ai_usage_log_anonimizadas', c);
  c := public._exclusao_del('public.darcy_uso_diario', 'user_id', p_auth_id);
  n := n || jsonb_build_object('darcy_uso_diario', c);
  c := public._exclusao_del('public.darcy_cota_concessoes', 'user_id', p_auth_id);
  n := n || jsonb_build_object('darcy_cota_concessoes', c);
  -- chat: items, depois conversas, depois sessões (DDL fora do repositório). Em produção chat_sessions.user_id -> auth.users e
  -- chat_conversas/chat_items -> chat_sessions são CASCADE, mas apagamos explicitamente e contamos. A sessão do titular é a de
  -- session_id = id do usuário (backend/src/services/chat/supabase_session.ts grava session_id = user_id = uuid do usuário) ou
  -- qualquer sessão com user_id dele; items/conversas saem por essas sessões.
  c := 0;
  IF public._exclusao_col('public.chat_items', 'session_id') IS NOT NULL THEN
    IF public._exclusao_col('public.chat_sessions', 'user_id') IS NOT NULL AND public._exclusao_col('public.chat_sessions', 'session_id') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.chat_items WHERE session_id::text = $1 OR session_id::text IN '
              || '(SELECT s.session_id::text FROM public.chat_sessions s WHERE s.user_id::text = $1)' USING p_auth_id::text;
    ELSE
      EXECUTE 'DELETE FROM public.chat_items WHERE session_id::text = $1' USING p_auth_id::text;
    END IF;
    GET DIAGNOSTICS c = ROW_COUNT;
  END IF;
  n := n || jsonb_build_object('chat_items', c);
  c := 0;
  IF public._exclusao_col('public.chat_conversas', 'session_id') IS NOT NULL THEN
    IF public._exclusao_col('public.chat_sessions', 'user_id') IS NOT NULL AND public._exclusao_col('public.chat_sessions', 'session_id') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.chat_conversas WHERE session_id::text = $1 OR session_id::text IN '
              || '(SELECT s.session_id::text FROM public.chat_sessions s WHERE s.user_id::text = $1)' USING p_auth_id::text;
    ELSE
      EXECUTE 'DELETE FROM public.chat_conversas WHERE session_id::text = $1' USING p_auth_id::text;
    END IF;
    GET DIAGNOSTICS c = ROW_COUNT;
  END IF;
  n := n || jsonb_build_object('chat_conversas', c);
  c := public._exclusao_del('public.chat_sessions', 'session_id', p_auth_id)
     + public._exclusao_del('public.chat_sessions', 'user_id', p_auth_id);
  n := n || jsonb_build_object('chat_sessions', c);
  RETURN n;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 3. API (service_role)
-- ---------------------------------------------------------------------------

-- Só leitura. bloqueio: NULL | CONTA_ADMIN | código de recusa do study | ESTUDOS_SEM_SUPORTE_A_EXCLUSAO (study sem a 0029).
CREATE OR REPLACE FUNCTION public.exclusao_conta_resumo(p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE v_b text := NULL; v_ids bigint[]; n jsonb := '{}'; c bigint;
BEGIN
  IF p_auth_id IS NULL THEN RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA'; END IF;
  IF EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = p_auth_id) THEN
    v_b := 'CONTA_ADMIN';
  ELSIF to_regnamespace('study') IS NOT NULL THEN
    IF to_regprocedure('study._erase_refusal(uuid)') IS NULL THEN
      v_b := 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO';
    ELSE
      EXECUTE 'SELECT study._erase_refusal($1)' INTO v_b USING p_auth_id;
    END IF;
  END IF;
  v_ids := public._exclusao_ids_user(p_auth_id);
  SELECT count(*) INTO c FROM public.historicos_usuarios h WHERE h.id_user = ANY (v_ids);
  n := n || jsonb_build_object('historicos', c);
  SELECT count(*) INTO c FROM public.notificacoes x WHERE x.id_user = ANY (v_ids);
  n := n || jsonb_build_object('notificacoes', c);
  SELECT count(*) INTO c FROM public.vaga_assinaturas x WHERE x.id_user = ANY (v_ids);
  n := n || jsonb_build_object('assinaturas_de_vaga', c);
  SELECT count(*) INTO c FROM public.tickets t WHERE t.created_by = p_auth_id;
  n := n || jsonb_build_object('chamados_de_suporte', c);
  IF to_regclass('study.learner_attempts') IS NOT NULL THEN
    EXECUTE 'SELECT count(*) FROM study.learner_attempts WHERE user_id = $1' INTO c USING p_auth_id;
    n := n || jsonb_build_object('estudo_tentativas', c);
    EXECUTE 'SELECT count(*) FROM study.learner_cards WHERE user_id = $1' INTO c USING p_auth_id;
    n := n || jsonb_build_object('estudo_cartoes', c);
    EXECUTE 'SELECT count(*) FROM study.exam_sessions WHERE user_id = $1' INTO c USING p_auth_id;
    n := n || jsonb_build_object('estudo_simulados', c);
    EXECUTE 'SELECT count(*) FROM study.comments WHERE user_id = $1' INTO c USING p_auth_id;
    n := n || jsonb_build_object('estudo_comentarios', c);
  END IF;
  RETURN jsonb_build_object('bloqueio', v_b, 'contagens', n);
END
$fn$;

-- Abre o pedido (sob o advisory lock do titular). Nunca viola o índice único: detecta o pedido ativo antes do INSERT.
CREATE OR REPLACE FUNCTION public.exclusao_conta_iniciar(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE h text; r public.exclusoes_conta%ROWTYPE;
BEGIN
  IF p_pedido IS NULL OR p_auth_id IS NULL THEN RETURN jsonb_build_object('codigo', 'PEDIDO_INVALIDO'); END IF;
  h := public._exclusao_sujeito(p_auth_id);
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  SELECT * INTO r FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido;
  IF FOUND THEN
    IF r.sujeito_sha256 <> h THEN RETURN jsonb_build_object('codigo', 'PEDIDO_INVALIDO'); END IF;
    RETURN jsonb_build_object('codigo', 'EXISTENTE', 'status', r.status);
  END IF;
  SELECT * INTO r FROM public.exclusoes_conta e WHERE e.sujeito_sha256 = h
     AND e.status IN ('iniciada', 'apagando', 'dados_apagados', 'arquivos_pendentes', 'login_removido');
  IF FOUND THEN
    RETURN jsonb_build_object('codigo', 'PEDIDO_ATIVO', 'pedido_id', r.pedido_id, 'status', r.status);
  END IF;
  IF (SELECT count(*) FROM public.exclusoes_conta e WHERE e.sujeito_sha256 = h AND e.solicitado_em > now() - interval '24 hours') >= 5 THEN
    RETURN jsonb_build_object('codigo', 'LIMITE');
  END IF;
  INSERT INTO public.exclusoes_conta (pedido_id, sujeito_sha256, auth_id_pendente, status)
    VALUES (p_pedido, h, p_auth_id, 'iniciada');
  RETURN jsonb_build_object('codigo', 'CRIADO', 'status', 'iniciada');
END
$fn$;

-- Um lote das tabelas volumosas do aluno (study). O primeiro lote aplica as recusas e grava `apagando` na MESMA transação: as
-- recusas ainda acontecem com o status `iniciada` e sem efeito; daí em diante o pedido só anda para a frente.
CREATE OR REPLACE FUNCTION public.excluir_dados_estudo_lote(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text; r jsonb := jsonb_build_object('restante', false, 'contagens', '{}'::jsonb); v_code text;
BEGIN
  IF p_pedido IS NULL OR p_auth_id IS NULL THEN RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  st := public._exclusao_pre(p_pedido, p_auth_id, false);
  IF to_regnamespace('study') IS NOT NULL
     AND (to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NULL
          OR to_regprocedure('study._erase_refusal(uuid)') IS NULL) THEN
    RAISE EXCEPTION 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO';
  END IF;
  IF st = 'iniciada' THEN
    IF EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = p_auth_id) THEN RAISE EXCEPTION 'CONTA_ADMIN'; END IF;
    IF to_regnamespace('study') IS NOT NULL THEN
      EXECUTE 'SELECT study._erase_refusal($1)' INTO v_code USING p_auth_id;
      IF v_code IS NOT NULL THEN RAISE EXCEPTION '%', v_code; END IF;
    END IF;
    UPDATE public.exclusoes_conta SET status = 'apagando', apagando_em = now() WHERE pedido_id = p_pedido AND status = 'iniciada';
  END IF;
  IF to_regnamespace('study') IS NOT NULL THEN
    EXECUTE 'SELECT study.apagar_lote_de_estudo($1, 2000, 1500)' INTO r USING p_auth_id;
    -- cada lote acumula as suas contagens no registro, na mesma transação
    UPDATE public.exclusoes_conta SET contagens = public._exclusao_somar(contagens, r -> 'contagens')
     WHERE pedido_id = p_pedido;
  END IF;
  RETURN r;
END
$fn$;

-- Chamada final e atômica: o resto do study (simulados, comunidade, telemetria) e todo o public. Idempotente em `dados_apagados`.
CREATE OR REPLACE FUNCTION public.excluir_dados_da_conta(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text; r jsonb := '{}'; n jsonb := '{}'; c bigint; v_ids bigint[]; v_code text; fk record; sobra boolean;
BEGIN
  IF p_pedido IS NULL OR p_auth_id IS NULL THEN RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  st := public._exclusao_pre(p_pedido, p_auth_id, true);
  IF EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = p_auth_id) THEN RAISE EXCEPTION 'CONTA_ADMIN'; END IF;
  IF to_regnamespace('study') IS NOT NULL THEN
    IF to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NULL OR to_regprocedure('study._erase_refusal(uuid)') IS NULL THEN
      RAISE EXCEPTION 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO';
    END IF;
    EXECUTE 'SELECT study._erase_refusal($1)' INTO v_code USING p_auth_id;
    IF v_code IS NOT NULL THEN RAISE EXCEPTION '%', v_code; END IF;
  END IF;
  v_ids := public._exclusao_ids_user(p_auth_id);
  -- chamados do titular (mensagens, leituras e trilha vão por CASCADE); leituras dele em chamados de outros
  c := public._exclusao_del('public.ticket_reads', 'user_id', p_auth_id);
  n := n || jsonb_build_object('ticket_reads', c);
  DELETE FROM public.tickets WHERE created_by = p_auth_id;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('tickets', c);
  -- dados do site: filhos antes de public.users (dados_users é NO ACTION)
  DELETE FROM public.historicos_usuarios WHERE id_user = ANY (v_ids);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('historicos_usuarios', c);
  DELETE FROM public.notificacoes WHERE id_user = ANY (v_ids);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('notificacoes', c);
  DELETE FROM public.vaga_assinaturas WHERE id_user = ANY (v_ids);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('vaga_assinaturas', c);
  IF to_regclass('public.preferencias_grade') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.preferencias_grade WHERE id_user = ANY ($1)' USING v_ids;
    GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('preferencias_grade', c);
  END IF;
  -- fora do inventário original (preflight de produção de 19/10/2026): ml_risco_scores tem FK NO ACTION para public.users;
  -- grade_montador não tem FK (por isso fica fora da 2ª passagem, como preferencias_grade: sem public.users não há id_user)
  IF public._exclusao_col('public.ml_risco_scores', 'id_user') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.ml_risco_scores WHERE id_user = ANY ($1)' USING v_ids;
    GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('ml_risco_scores', c);
  END IF;
  IF public._exclusao_col('public.grade_montador', 'id_user') IS NOT NULL THEN
    EXECUTE 'DELETE FROM public.grade_montador WHERE id_user = ANY ($1)' USING v_ids;
    GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('grade_montador', c);
  END IF;
  DELETE FROM public.dados_users WHERE id_user = ANY (v_ids);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('dados_users', c);
  DELETE FROM public.users WHERE id_user = ANY (v_ids);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('users', c);
  -- ex-admin: system_settings.updated_by é NO ACTION
  UPDATE public.system_settings SET updated_by = NULL WHERE updated_by = p_auth_id;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('system_settings_desvinculadas', c);
  n := public._exclusao_somar(n, public._exclusao_limpar_sem_fk(p_auth_id));
  IF to_regnamespace('study') IS NOT NULL THEN
    EXECUTE 'SELECT study.apagar_dados_da_conta($1)' INTO r USING p_auth_id;
  END IF;
  -- Verificação final: toda FK para auth.users fora de `auth`, qualquer ação, precisa estar vazia para este titular. Allowlist:
  -- as ações CASCADE, as quatro SET NULL de colunas anuláveis cujo efeito é aceito e o schema storage (os arquivos saem no passo 5
  -- do backend, antes do deleteUser). tickets.created_by (NOT NULL + SET NULL) NÃO está na allowlist.
  FOR fk IN SELECT c2.conrelid::regclass AS tbl, a.attname AS col, c2.confdeltype, ns.nspname
      FROM pg_constraint c2
      JOIN pg_attribute a ON a.attrelid = c2.conrelid AND a.attnum = c2.conkey[1]
      JOIN pg_class k ON k.oid = c2.conrelid JOIN pg_namespace ns ON ns.oid = k.relnamespace
     WHERE c2.contype = 'f' AND c2.confrelid = 'auth.users'::regclass AND ns.nspname <> 'auth' LOOP
    CONTINUE WHEN fk.confdeltype = 'c' OR fk.nspname = 'storage'
      OR (fk.tbl::text || '.' || fk.col) IN ('public.tickets.assigned_to', 'public.ticket_audit_log.actor_id', 'public.ai_pricing.updated_by',
                                              'public.admins.created_by');
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', fk.tbl, fk.col) INTO sobra USING p_auth_id;
    IF sobra THEN RAISE EXCEPTION 'EXCLUSAO_RESTOU_VINCULO %.%', fk.tbl, fk.col; END IF;
  END LOOP;
  -- idem para FKs que apontam para public.users(id_user) (ex.: ml_risco_scores, NO ACTION): nenhuma linha dos id_user apagados pode
  -- restar. As próprias linhas de public.users (autorreferência) e as ações CASCADE ficam de fora, como acima.
  FOR fk IN SELECT c2.conrelid::regclass AS tbl, a.attname AS col, c2.confdeltype
      FROM pg_constraint c2
      JOIN pg_attribute a ON a.attrelid = c2.conrelid AND a.attnum = c2.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = c2.confrelid AND ra.attnum = c2.confkey[1]
     WHERE c2.contype = 'f' AND c2.confrelid = 'public.users'::regclass AND ra.attname = 'id_user'
       AND c2.conrelid <> 'public.users'::regclass LOOP
    CONTINUE WHEN fk.confdeltype = 'c';
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = ANY ($1))', fk.tbl, fk.col) INTO sobra USING v_ids;
    IF sobra THEN RAISE EXCEPTION 'EXCLUSAO_RESTOU_VINCULO %.%', fk.tbl, fk.col; END IF;
  END LOOP;
  -- as contagens do lote já estão no registro; esta chamada soma as dela (uma reexecução idempotente nunca zera o registro)
  UPDATE public.exclusoes_conta
     SET status = CASE WHEN status IN ('iniciada', 'apagando') THEN 'dados_apagados' ELSE status END,
         dados_apagados_em = coalesce(dados_apagados_em, now()),
         contagens = public._exclusao_somar(contagens, public._exclusao_somar(n, r))
   WHERE pedido_id = p_pedido;
  RETURN public._exclusao_somar(n, r);
END
$fn$;

-- Marca o pedido. Toma o mesmo advisory lock das RPCs de exclusão (espera qualquer uma em curso), depois relê a linha FOR UPDATE.
--   'falhou_sem_efeito' só se a linha ainda é `iniciada` (nada foi apagado); NÃO zera auth_id_pendente (a varredura de unban o usa).
--   'arquivos_pendentes' só se a linha é `dados_apagados`.
CREATE OR REPLACE FUNCTION public.exclusao_conta_marcar(p_pedido uuid, p_status text, p_erro text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE a uuid; st text; mudou boolean := false;
BEGIN
  IF p_status IS NULL OR p_status NOT IN ('falhou_sem_efeito', 'arquivos_pendentes') THEN RAISE EXCEPTION 'STATUS_INVALIDO'; END IF;
  SELECT e.auth_id_pendente INTO a FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF a IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(a::text, 0)); END IF;
  SELECT e.status INTO st FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido FOR UPDATE;
  IF p_status = 'falhou_sem_efeito' AND st = 'iniciada' THEN
    UPDATE public.exclusoes_conta SET status = 'falhou_sem_efeito', ultimo_erro = left(p_erro, 80)
     WHERE pedido_id = p_pedido AND status = 'iniciada';
    mudou := true; st := 'falhou_sem_efeito';
  ELSIF p_status = 'arquivos_pendentes' AND st = 'dados_apagados' THEN
    UPDATE public.exclusoes_conta SET status = 'arquivos_pendentes', ultimo_erro = left(p_erro, 80)
     WHERE pedido_id = p_pedido AND status = 'dados_apagados';
    mudou := true; st := 'arquivos_pendentes';
  END IF;
  RETURN jsonb_build_object('mudou', mudou, 'status', st);
END
$fn$;

-- Unban confirmado: grava desbanido_em e zera auth_id_pendente (só para `falhou_sem_efeito`).
CREATE OR REPLACE FUNCTION public.exclusao_conta_desbanido(p_pedido uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  UPDATE public.exclusoes_conta SET desbanido_em = now(), auth_id_pendente = NULL
   WHERE pedido_id = p_pedido AND status = 'falhou_sem_efeito';
END
$fn$;

-- deleteUser feito: `login_removido`. Mantém auth_id_pendente (a 2ª passagem o usa). Só depois de os dados terem sido apagados.
CREATE OR REPLACE FUNCTION public.exclusao_conta_login_removido(p_pedido uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE a uuid; st text;
BEGIN
  SELECT e.auth_id_pendente INTO a FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido;
  IF NOT FOUND THEN RAISE EXCEPTION 'PEDIDO_DESCONHECIDO'; END IF;
  IF a IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(a::text, 0)); END IF;
  SELECT e.status INTO st FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido FOR UPDATE;
  IF st IN ('dados_apagados', 'arquivos_pendentes') THEN
    UPDATE public.exclusoes_conta SET status = 'login_removido', auth_apagado_em = now()
     WHERE pedido_id = p_pedido AND status IN ('dados_apagados', 'arquivos_pendentes');
    RETURN jsonb_build_object('mudou', true, 'status', 'login_removido');
  ELSIF st IN ('login_removido', 'concluida') THEN
    RETURN jsonb_build_object('mudou', false, 'status', st);
  END IF;
  RAISE EXCEPTION 'STATUS_INVALIDO';
END
$fn$;

-- 2ª passagem (depois da validade do JWT): apaga de novo as tabelas sem FK por auth_id_pendente e fecha o pedido. Só age se o usuário
-- não existe mais em auth.users, ou seja, só limpa resíduo de usuário inexistente.
CREATE OR REPLACE FUNCTION public.exclusao_conta_segunda_passagem(p_pedido uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE a uuid; st text; n jsonb;
BEGIN
  SELECT e.auth_id_pendente INTO a FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido;
  IF NOT FOUND THEN RAISE EXCEPTION 'PEDIDO_DESCONHECIDO'; END IF;
  IF a IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(a::text, 0)); END IF;
  SELECT e.status INTO st FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido FOR UPDATE;
  IF st = 'concluida' THEN RETURN jsonb_build_object('mudou', false, 'status', st); END IF;
  IF st <> 'login_removido' OR a IS NULL THEN RAISE EXCEPTION 'STATUS_INVALIDO'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users u WHERE u.id = a) THEN RAISE EXCEPTION 'USUARIO_AINDA_EXISTE'; END IF;
  n := public._exclusao_limpar_sem_fk(a);
  UPDATE public.exclusoes_conta
     SET status = 'concluida', concluido_em = now(), auth_id_pendente = NULL, contagens = public._exclusao_somar(contagens, n)
   WHERE pedido_id = p_pedido AND status = 'login_removido';
  RETURN jsonb_build_object('mudou', true, 'status', 'concluida');
END
$fn$;

-- Reconciliação: pedidos parados, com lease de 5 minutos (SKIP LOCKED: pods sobrepostos e o CLI não pegam o mesmo pedido).
-- O filtro de idade é de piso; o backend decide o resto (ex.: 2ª passagem só depois de JWT_EXPIRY + 10 min).
CREATE OR REPLACE FUNCTION public.exclusao_conta_reivindicar(p_limite integer DEFAULT 20)
RETURNS TABLE (pedido_id uuid, status text, auth_id_pendente uuid, solicitado_em timestamptz, apagando_em timestamptz,
               dados_apagados_em timestamptz, auth_apagado_em timestamptz, desbanido_em timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
#variable_conflict use_column
BEGIN
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100 THEN RAISE EXCEPTION 'LIMITE_INVALIDO'; END IF;
  RETURN QUERY
  WITH c AS (
    SELECT e.pedido_id FROM public.exclusoes_conta e
     WHERE (e.lease_ate IS NULL OR e.lease_ate < now())
       AND ((e.status = 'iniciada' AND e.solicitado_em < now() - interval '2 minutes')
         OR (e.status = 'falhou_sem_efeito' AND e.desbanido_em IS NULL AND e.auth_id_pendente IS NOT NULL
             AND e.solicitado_em < now() - interval '2 minutes')
         OR (e.status = 'apagando' AND coalesce(e.apagando_em, e.solicitado_em) < now() - interval '2 minutes')
         OR (e.status IN ('dados_apagados', 'arquivos_pendentes')
             AND coalesce(e.dados_apagados_em, e.apagando_em, e.solicitado_em) < now() - interval '2 minutes')
         OR (e.status = 'login_removido' AND e.auth_apagado_em < now() - interval '10 minutes'))
     ORDER BY (e.status = 'login_removido'), e.solicitado_em
     LIMIT p_limite FOR UPDATE SKIP LOCKED)
  UPDATE public.exclusoes_conta t SET lease_ate = now() + interval '5 minutes', tentativas = t.tentativas + 1
    FROM c WHERE t.pedido_id = c.pedido_id
  RETURNING t.pedido_id, t.status, t.auth_id_pendente, t.solicitado_em, t.apagando_em, t.dados_apagados_em, t.auth_apagado_em, t.desbanido_em;
END
$fn$;

-- Status público (o backend aplica o mapa e a regra do unban): NULL para id desconhecido.
CREATE OR REPLACE FUNCTION public.exclusao_conta_status(p_pedido uuid) RETURNS jsonb
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
  SELECT jsonb_build_object('status', e.status, 'desbanido_em', e.desbanido_em)
    FROM public.exclusoes_conta e WHERE e.pedido_id = p_pedido
$fn$;

-- Expurgo de auth.audit_log_entries (log de acesso, 6 meses; Marco Civil art. 15). Só o postgres: o mantenedor agenda por pg_cron
--   SELECT cron.schedule('expurgo-auth-audit', '17 3 * * *', $$SELECT public.expurgar_auth_audit_log(20000)$$);
-- Pré-requisito (preflight): has_table_privilege('postgres', 'auth.audit_log_entries', 'DELETE').
CREATE OR REPLACE FUNCTION public.expurgar_auth_audit_log(p_limite integer DEFAULT 20000) RETURNS bigint
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE c bigint;
BEGIN
  IF p_limite IS NULL OR p_limite < 1 OR p_limite > 100000 THEN RAISE EXCEPTION 'LIMITE_INVALIDO'; END IF;
  DELETE FROM auth.audit_log_entries
   WHERE ctid = ANY (ARRAY(SELECT l.ctid FROM auth.audit_log_entries l WHERE l.created_at < now() - interval '6 months' LIMIT p_limite));
  GET DIAGNOSTICS c = ROW_COUNT;
  RETURN c;
END
$fn$;

-- ---------------------------------------------------------------------------
-- 4. Donos e privilégios
-- ---------------------------------------------------------------------------

DO $g$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public._exclusao_sujeito(uuid)', 'public._exclusao_somar(jsonb,jsonb)', 'public._exclusao_col(text,text)',
    'public._exclusao_del(text,text,uuid)', 'public._exclusao_ids_user(uuid)', 'public._exclusao_pre(uuid,uuid,boolean)',
    'public._exclusao_limpar_sem_fk(uuid)', 'public.expurgar_auth_audit_log(integer)',
    'public.exclusao_conta_resumo(uuid)', 'public.exclusao_conta_iniciar(uuid,uuid)', 'public.excluir_dados_estudo_lote(uuid,uuid)',
    'public.excluir_dados_da_conta(uuid,uuid)', 'public.exclusao_conta_marcar(uuid,text,text)', 'public.exclusao_conta_desbanido(uuid)',
    'public.exclusao_conta_login_removido(uuid)', 'public.exclusao_conta_segunda_passagem(uuid)',
    'public.exclusao_conta_reivindicar(integer)', 'public.exclusao_conta_status(uuid)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY[
    'public.exclusao_conta_resumo(uuid)', 'public.exclusao_conta_iniciar(uuid,uuid)', 'public.excluir_dados_estudo_lote(uuid,uuid)',
    'public.excluir_dados_da_conta(uuid,uuid)', 'public.exclusao_conta_marcar(uuid,text,text)', 'public.exclusao_conta_desbanido(uuid)',
    'public.exclusao_conta_login_removido(uuid)', 'public.exclusao_conta_segunda_passagem(uuid)',
    'public.exclusao_conta_reivindicar(integer)', 'public.exclusao_conta_status(uuid)'] LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END
$g$;

-- Última verificação: nenhuma função nova é executável por PUBLIC/anon/authenticated; só as dez da API são executáveis por
-- service_role; e a tabela não tem privilégio nenhum para anon/authenticated/service_role (o pg_default_acl do public dá EXECUTE e
-- arwdDxtm a esses papéis em objetos novos).
DO $chk$
DECLARE r text; p text; f record;
BEGIN
  FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.exclusoes_conta', p) THEN RAISE EXCEPTION 'EXCLUSAO_ACL_TABELA % %', r, p; END IF;
    END LOOP;
  END LOOP;
  FOR f IN SELECT p2.oid::regprocedure AS fn, p2.proname FROM pg_proc p2
            WHERE p2.pronamespace = 'public'::regnamespace
              AND (p2.proname LIKE 'exclusao\_conta\_%' OR p2.proname LIKE 'excluir\_dados\_%'
                   OR p2.proname LIKE '\_exclusao\_%' OR p2.proname = 'expurgar_auth_audit_log') LOOP
    IF has_function_privilege('public', f.fn, 'EXECUTE') OR has_function_privilege('anon', f.fn, 'EXECUTE')
       OR has_function_privilege('authenticated', f.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'EXCLUSAO_ACL_FUNCAO_CLIENTE %', f.fn;
    END IF;
    IF (f.proname LIKE '\_exclusao\_%' OR f.proname = 'expurgar_auth_audit_log') AND has_function_privilege('service_role', f.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'EXCLUSAO_ACL_FUNCAO_INTERNA %', f.fn;
    END IF;
    IF NOT (f.proname LIKE '\_exclusao\_%' OR f.proname = 'expurgar_auth_audit_log') AND NOT has_function_privilege('service_role', f.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'EXCLUSAO_ACL_FUNCAO_API_SEM_SERVICE_ROLE %', f.fn;
    END IF;
  END LOOP;
END
$chk$;

COMMIT;
