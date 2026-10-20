-- Reviewer rendering (rev3) of erasure plan §6.1 (public). NOT the real migration.
-- [RENDER] marks every place where the plan prose was turned into concrete SQL by the reviewer.
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='60s';

-- [RENDER] minimal stand-ins for baseline public tables (scratch only; real ones come from the export)
CREATE TABLE IF NOT EXISTS public.users (id_user bigserial PRIMARY KEY, auth_id uuid REFERENCES auth.users(id), email text, nome text);
CREATE TABLE IF NOT EXISTS public.dados_users (id bigserial PRIMARY KEY, id_user bigint REFERENCES public.users(id_user), payload text);

CREATE TABLE public.exclusoes_conta (
  pedido_id uuid PRIMARY KEY,
  sujeito_sha256 text NOT NULL CHECK (length(sujeito_sha256) = 64),
  auth_id_pendente uuid,
  origem text NOT NULL DEFAULT 'web' CHECK (origem IN ('web')),
  status text NOT NULL CHECK (status IN ('iniciada','apagando','dados_apagados','arquivos_pendentes','login_removido','concluida','falhou_sem_efeito')),
  tentativas int NOT NULL DEFAULT 0,
  ultimo_erro text CHECK (length(ultimo_erro) <= 80),
  contagens jsonb,
  lease_ate timestamptz,
  solicitado_em timestamptz NOT NULL DEFAULT now(),
  apagando_em timestamptz, dados_apagados_em timestamptz, auth_apagado_em timestamptz,
  desbanido_em timestamptz, concluido_em timestamptz);
CREATE UNIQUE INDEX exclusoes_conta_ativa ON public.exclusoes_conta(sujeito_sha256)
  WHERE status IN ('iniciada','apagando','dados_apagados','arquivos_pendentes','login_removido');
CREATE INDEX exclusoes_conta_status ON public.exclusoes_conta(status, solicitado_em);
ALTER TABLE public.exclusoes_conta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.exclusoes_conta FROM PUBLIC, anon, authenticated, service_role;

-- [RENDER] helper for subject hash
CREATE FUNCTION public._exclusao_sujeito(p uuid) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$ SELECT encode(extensions.digest(p::text, 'sha256'), 'hex') $$;

CREATE FUNCTION public.exclusao_conta_iniciar(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE h text := public._exclusao_sujeito(p_auth_id); r public.exclusoes_conta%ROWTYPE;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  SELECT * INTO r FROM public.exclusoes_conta WHERE pedido_id = p_pedido;
  IF FOUND THEN
    IF r.sujeito_sha256 <> h THEN RETURN jsonb_build_object('codigo','PEDIDO_INVALIDO'); END IF;
    RETURN jsonb_build_object('codigo','EXISTENTE','status',r.status);
  END IF;
  SELECT * INTO r FROM public.exclusoes_conta WHERE sujeito_sha256 = h
    AND status IN ('iniciada','apagando','dados_apagados','arquivos_pendentes','login_removido');
  IF FOUND THEN RETURN jsonb_build_object('codigo','PEDIDO_ATIVO','pedido_id',r.pedido_id,'status',r.status); END IF;
  IF (SELECT count(*) FROM public.exclusoes_conta WHERE sujeito_sha256 = h AND solicitado_em > now() - interval '24 hours') >= 5 THEN
    RETURN jsonb_build_object('codigo','LIMITE');
  END IF;
  INSERT INTO public.exclusoes_conta(pedido_id, sujeito_sha256, auth_id_pendente, status) VALUES (p_pedido, h, p_auth_id, 'iniciada');
  RETURN jsonb_build_object('codigo','CRIADO','status','iniciada');
END $fn$;

-- [RENDER] shared precondition check (plan lists it in prose for each function)
CREATE FUNCTION public._exclusao_pre(p_pedido uuid, p_auth_id uuid, p_aceita_dados boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text;
BEGIN
  SELECT e.status INTO st FROM public.exclusoes_conta e
   WHERE e.pedido_id = p_pedido AND e.auth_id_pendente = p_auth_id
     AND ((e.status = 'iniciada' AND e.solicitado_em > now() - interval '15 min') OR e.status = 'apagando'
          OR (p_aceita_dados AND e.status = 'dados_apagados'))
   FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = p_auth_id AND u.banned_until > now()) THEN
    RAISE EXCEPTION 'EXCLUSAO_NAO_AUTORIZADA';
  END IF;
  RETURN st;
END $fn$;

CREATE FUNCTION public.excluir_dados_estudo_lote(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text; r jsonb := jsonb_build_object('restante', false);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  st := public._exclusao_pre(p_pedido, p_auth_id, false);
  IF st = 'iniciada' THEN
    IF EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = p_auth_id) THEN RAISE EXCEPTION 'CONTA_ADMIN'; END IF;
    UPDATE public.exclusoes_conta SET status = 'apagando', apagando_em = now() WHERE pedido_id = p_pedido AND status = 'iniciada';
  END IF;
  IF to_regnamespace('study') IS NOT NULL THEN
    IF to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NULL THEN RAISE EXCEPTION 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO'; END IF;
    EXECUTE 'SELECT study.apagar_lote_de_estudo($1,2000,1500)' INTO r USING p_auth_id;
  END IF;
  RETURN r;
END $fn$;

CREATE FUNCTION public.excluir_dados_da_conta(p_pedido uuid, p_auth_id uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE st text; r jsonb := '{}'; n jsonb := '{}'; c bigint; v_email text; fk record; sobra boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_auth_id::text, 0));
  st := public._exclusao_pre(p_pedido, p_auth_id, true);
  IF EXISTS (SELECT 1 FROM public.admins a WHERE a.auth_id = p_auth_id) THEN RAISE EXCEPTION 'CONTA_ADMIN'; END IF;
  SELECT u.email INTO v_email FROM auth.users u WHERE u.id = p_auth_id;
  -- [RENDER] public part reduced to the two stand-in tables
  DELETE FROM public.dados_users WHERE id_user IN (SELECT id_user FROM public.users WHERE auth_id = p_auth_id OR (auth_id IS NULL AND email = v_email));
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('dados_users', c);
  DELETE FROM public.users WHERE auth_id = p_auth_id OR (auth_id IS NULL AND email = v_email);
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('users', c);
  IF to_regnamespace('study') IS NOT NULL THEN
    IF to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NULL THEN RAISE EXCEPTION 'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO'; END IF;
    EXECUTE 'SELECT study.apagar_dados_da_conta($1)' INTO r USING p_auth_id;
  END IF;
  -- final FK sweep: every FK to auth.users outside auth, any action; allowlist = CASCADE + accepted SET NULL
  FOR fk IN SELECT c2.conrelid::regclass AS tbl, a.attname AS col, c2.confdeltype
      FROM pg_constraint c2 JOIN pg_attribute a ON a.attrelid = c2.conrelid AND a.attnum = c2.conkey[1]
      JOIN pg_class k ON k.oid = c2.conrelid JOIN pg_namespace ns ON ns.oid = k.relnamespace
     WHERE c2.contype = 'f' AND c2.confrelid = 'auth.users'::regclass AND ns.nspname <> 'auth' LOOP
    CONTINUE WHEN fk.confdeltype = 'c'
      OR (fk.tbl::text || '.' || fk.col) IN ('public.tickets.assigned_to','public.ticket_audit_log.actor_id','public.ai_pricing.updated_by','public.admins.created_by');
    EXECUTE format('SELECT EXISTS (SELECT 1 FROM %s WHERE %I = $1)', fk.tbl, fk.col) INTO sobra USING p_auth_id;
    IF sobra THEN RAISE EXCEPTION 'EXCLUSAO_RESTOU_VINCULO %.%', fk.tbl, fk.col; END IF;
  END LOOP;
  UPDATE public.exclusoes_conta SET status = 'dados_apagados', dados_apagados_em = now(),
         contagens = coalesce(contagens, '{}') || n || coalesce(r, '{}')
   WHERE pedido_id = p_pedido AND status IN ('iniciada','apagando','dados_apagados');
  RETURN n || coalesce(r, '{}');
END $fn$;

CREATE FUNCTION public.exclusao_conta_marcar(p_pedido uuid, p_status text, p_erro text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE a uuid; st text; mudou boolean := false;
BEGIN
  IF p_status <> 'falhou_sem_efeito' THEN RAISE EXCEPTION 'STATUS_INVALIDO'; END IF;   -- [RENDER] only use described
  SELECT auth_id_pendente INTO a FROM public.exclusoes_conta WHERE pedido_id = p_pedido;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF a IS NOT NULL THEN PERFORM pg_advisory_xact_lock(hashtextextended(a::text, 0)); END IF;
  SELECT status INTO st FROM public.exclusoes_conta WHERE pedido_id = p_pedido FOR UPDATE;
  IF st = 'iniciada' THEN
    UPDATE public.exclusoes_conta SET status = 'falhou_sem_efeito', ultimo_erro = left(p_erro, 80) WHERE pedido_id = p_pedido AND status = 'iniciada';
    mudou := true; st := 'falhou_sem_efeito';
  END IF;
  RETURN jsonb_build_object('mudou', mudou, 'status', st);
END $fn$;

CREATE FUNCTION public.exclusao_conta_desbanido(p_pedido uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  UPDATE public.exclusoes_conta SET desbanido_em = now(), auth_id_pendente = NULL
   WHERE pedido_id = p_pedido AND status = 'falhou_sem_efeito';
END $fn$;

CREATE FUNCTION public.exclusao_conta_status(p_pedido uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT status FROM public.exclusoes_conta WHERE pedido_id = p_pedido $$;

DO $g$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['public._exclusao_sujeito(uuid)','public._exclusao_pre(uuid,uuid,boolean)',
    'public.exclusao_conta_iniciar(uuid,uuid)','public.excluir_dados_estudo_lote(uuid,uuid)','public.excluir_dados_da_conta(uuid,uuid)',
    'public.exclusao_conta_marcar(uuid,text,text)','public.exclusao_conta_desbanido(uuid)','public.exclusao_conta_status(uuid)'] LOOP
    EXECUTE format('ALTER FUNCTION %s OWNER TO postgres', f);
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  -- [RENDER] internal helpers not part of the API
  REVOKE EXECUTE ON FUNCTION public._exclusao_pre(uuid,uuid,boolean), public._exclusao_sujeito(uuid) FROM service_role;
END $g$;

DO $chk$ DECLARE r text; p text; f record; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
    FOREACH p IN ARRAY ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER'] LOOP
      IF has_table_privilege(r, 'public.exclusoes_conta', p) THEN RAISE EXCEPTION 'EXCLUSAO_ACL % %', r, p; END IF;
    END LOOP;
  END LOOP;
  FOR f IN SELECT p2.oid::regprocedure AS fn FROM pg_proc p2 WHERE p2.pronamespace = 'public'::regnamespace
      AND (p2.proname LIKE 'exclus%' OR p2.proname LIKE 'excluir%' OR p2.proname LIKE '\_exclusao%') LOOP
    IF has_function_privilege('anon', f.fn, 'EXECUTE') OR has_function_privilege('authenticated', f.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'EXCLUSAO_EXEC %', f.fn; END IF;
  END LOOP;
END $chk$;
COMMIT;
