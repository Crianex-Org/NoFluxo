-- "Conectar SIGAA": vínculo do usuário com a conta institucional e refresh token guardado (EPIC #394, fase F5;
-- DEC-UFRN-001) — 25/11/2026.
--
-- Depende de 20261125_universidade_multi_tenant.sql. Aplicar manualmente, primeiro na homologação, junto com o backend da F5;
-- antes disso as tabelas ficam vazias e nada as usa. Idempotente.
--
-- Decisões do mantenedor (25/11/2026): o login continua no Supabase; o SIGAA entra como botão "Conectar SIGAA"; o refresh token
-- é guardado para ressincronizar o histórico sem novo consentimento.
--
-- O que cria:
--   1. public.contas_sigaa: uma conta institucional por usuário e um usuário por conta institucional. O dono lê a própria linha
--      (para a tela mostrar "Conectado como ..."); só o backend escreve. A FK composta (id_user, universidade) obriga a conta a
--      ser da mesma universidade do usuário e impede trocar users.universidade sem desconectar antes.
--   2. public.sigaa_tokens: refresh token CIFRADO PELO BACKEND (AES-256-GCM, chave em env, nunca no banco), com versão da chave
--      para rotação. RLS ligada, sem policy e sem privilégio para anon/authenticated: nem o dono lê.
--   3. public.sigaa_oauth_states: hash do state do início do fluxo, de uso único e validade curta. O backend só aceita o código
--      com o bearer do Supabase e um state emitido para o mesmo usuário. Mesmo isolamento da tabela de tokens. Sem PKCE: o
--      cliente do SIGAA (backend/src/services/ufrn_sigaa.service.ts) não envia code_challenge; a troca usa o client_secret.
--
-- Sem tabela de importação temporária: com o token guardado, o frontend chama o backend autenticado e recebe p_dados direto.
-- Exclusão de conta: as três tabelas saem por ON DELETE CASCADE a partir de public.users, aceito pela verificação final de
-- excluir_dados_da_conta. O backend deve revogar o token na UFRN antes de apagar (se a API oferecer revogação).
--
-- REVERSÃO (numa transação; apaga as conexões e os tokens):
--   DROP TABLE IF EXISTS public.sigaa_oauth_states;
--   DROP TABLE IF EXISTS public.sigaa_tokens;
--   DROP TABLE IF EXISTS public.contas_sigaa;
--   ALTER TABLE public.users DROP CONSTRAINT IF EXISTS users_id_user_universidade_key;

BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
  IF to_regtype('public.universidade') IS NULL THEN
    RAISE EXCEPTION 'Aplicar antes 20261125_universidade_multi_tenant.sql';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.users'::regclass AND conname = 'users_id_user_universidade_key') THEN
    ALTER TABLE public.users ADD CONSTRAINT users_id_user_universidade_key UNIQUE (id_user, universidade);
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 1. Vínculo com a conta institucional
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.contas_sigaa (
  id_user              bigint PRIMARY KEY,
  universidade         public.universidade NOT NULL,
  id_usuario_externo   text NOT NULL CHECK (length(id_usuario_externo) BETWEEN 1 AND 64),
  id_discente_externo  text CHECK (length(id_discente_externo) <= 64),   -- vínculo de graduação escolhido
  id_matriz_externo    text CHECK (length(id_matriz_externo) <= 64),     -- id-matriz-curricular do discente
  matricula            text CHECK (length(matricula) <= 32),
  login_externo        text CHECK (length(login_externo) <= 64),         -- login no SIGAA, para "Conectado como ..."
  escopos              text[] NOT NULL DEFAULT '{}',
  conectado_em         timestamptz NOT NULL DEFAULT now(),
  ultima_importacao_em timestamptz,
  CONSTRAINT contas_sigaa_usuario_fkey FOREIGN KEY (id_user, universidade)
    REFERENCES public.users (id_user, universidade) ON DELETE CASCADE,
  CONSTRAINT contas_sigaa_externo_key UNIQUE (universidade, id_usuario_externo)
);

ALTER TABLE public.contas_sigaa ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.contas_sigaa FROM anon, authenticated;
GRANT SELECT ON public.contas_sigaa TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.contas_sigaa TO service_role;

DROP POLICY IF EXISTS contas_sigaa_select_own ON public.contas_sigaa;
CREATE POLICY contas_sigaa_select_own ON public.contas_sigaa
  FOR SELECT TO authenticated
  USING (id_user IN (SELECT u.id_user FROM public.users u WHERE u.auth_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- 2. Refresh token (cifrado pelo backend)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sigaa_tokens (
  id_user        bigint PRIMARY KEY REFERENCES public.contas_sigaa (id_user) ON DELETE CASCADE,
  refresh_token  bytea NOT NULL,                       -- nonce || texto cifrado || tag (AES-256-GCM)
  chave_versao   smallint NOT NULL CHECK (chave_versao > 0),
  expira_em      timestamptz,                          -- validade do refresh token, se a UFRN informar
  atualizado_em  timestamptz NOT NULL DEFAULT now()    -- muda a cada rotação do refresh token
);

ALTER TABLE public.sigaa_tokens ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sigaa_tokens FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sigaa_tokens TO service_role;

-- ---------------------------------------------------------------------------
-- 3. State do OAuth (uso único, validade curta)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.sigaa_oauth_states (
  state_hash     text PRIMARY KEY CHECK (length(state_hash) = 64),   -- sha256 hex do state enviado à UFRN
  id_user        bigint NOT NULL REFERENCES public.users (id_user) ON DELETE CASCADE,
  universidade   public.universidade NOT NULL,
  expira_em      timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS sigaa_oauth_states_expira_em_idx ON public.sigaa_oauth_states (expira_em);

ALTER TABLE public.sigaa_oauth_states ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.sigaa_oauth_states FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.sigaa_oauth_states TO service_role;

COMMENT ON TABLE public.contas_sigaa IS
  'Conta institucional conectada pelo botão "Conectar SIGAA" (DEC-UFRN-001). Dono lê; só o backend escreve.';
COMMENT ON TABLE public.sigaa_tokens IS
  'Refresh token do SIGAA cifrado pelo backend (AES-256-GCM, chave fora do banco). Só service_role acessa.';
COMMENT ON TABLE public.sigaa_oauth_states IS
  'Hash do state do fluxo OAuth; apagado no concluir, no próximo iniciar do usuário ou ao vencer. Só service_role acessa.';

COMMIT;
