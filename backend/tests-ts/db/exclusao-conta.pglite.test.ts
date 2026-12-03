/**
 * Exclusão de conta no schema public (PGlite com o schema de produção + supabase/migrations/20261018_exclusao_conta.sql).
 * Plano: plans/2026-10-18_exclusao-de-conta-autoatendimento.md §6.1/§8.1 e adendo plans/2026-10-19_exclusao-conta-adendo-producao.md.
 *
 * O banco tem: o baseline, as tabelas fora do baseline que a exclusão toca (ticket_chat*, preferencias_grade, darcy_cota, ai_saldo),
 * um stub de auth.users (banned_until, raw_app_meta_data) com as FKs que o export omite, os default privileges do Supabase
 * (arwdDxtm/EXECUTE para anon/authenticated/service_role em objetos novos) e a migração nova. O schema `study` real NÃO está aqui
 * (é testado em scripts/studies/test_account_erasure.sql, num PostgreSQL 15 com a cadeia completa): cenários com study usam
 * funções de mentira com a mesma assinatura, só para provar a ligação (precondições, contagens, recusas, falha fechada).
 */

import { lerMigration, Job, Resultado, rodarCenarios } from "./pglite_supabase";

const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const ADM = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const PB = "33333333-3333-4333-8333-333333333333";
const P3 = "44444444-4444-4444-8444-444444444444";

const semTransacao = (nome: string) =>
    lerMigration(nome)
        .replace(/^(BEGIN|COMMIT);$/gm, "")
        .replace(/DO \$realtime\$[\s\S]*?\$realtime\$;/, "")
        .replace(/DO \$cron\$[\s\S]*?\$cron\$;/, "");

/** Antes das migrations: auth.users, default privileges do Supabase, FKs omitidas pelo export, tabelas fora do baseline. */
const PRELUDIO = `
  -- O runner da release já cria auth.users (só o id); aqui entram as colunas que a exclusão usa.
  CREATE TABLE IF NOT EXISTS auth.users (id uuid PRIMARY KEY);
  ALTER TABLE auth.users ADD COLUMN IF NOT EXISTS email text, ADD COLUMN IF NOT EXISTS banned_until timestamptz, ADD COLUMN IF NOT EXISTS raw_app_meta_data jsonb;
  CREATE TABLE auth.audit_log_entries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_at timestamptz NOT NULL DEFAULT now(), payload json);
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon, authenticated, service_role;
  -- FKs para auth.users que o export não traz (ações como no banco hospedado)
  ALTER TABLE public.users ADD CONSTRAINT users_auth_id_fkey FOREIGN KEY (auth_id) REFERENCES auth.users(id);
  ALTER TABLE public.tickets ADD CONSTRAINT tickets_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
  ALTER TABLE public.tickets ADD CONSTRAINT tickets_assigned_to_fkey FOREIGN KEY (assigned_to) REFERENCES auth.users(id) ON DELETE SET NULL;
  ALTER TABLE public.ticket_audit_log ADD CONSTRAINT ticket_audit_log_actor_fkey FOREIGN KEY (actor_id) REFERENCES auth.users(id) ON DELETE SET NULL;
  ALTER TABLE public.system_settings ADD CONSTRAINT system_settings_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id);
  ALTER TABLE public.ai_pricing ADD CONSTRAINT ai_pricing_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
  ALTER TABLE public.admins ADD CONSTRAINT admins_auth_id_fkey FOREIGN KEY (auth_id) REFERENCES auth.users(id) ON DELETE CASCADE;
  ALTER TABLE public.admins ADD CONSTRAINT admins_created_by_fkey FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
  ${semTransacao("ticket_chat.sql")}
  ${semTransacao("ticket_chat_nao_lidas.sql")}
`;

const MIGRATIONS = ["preferencias_grade.sql", "20260929_darcy_cota.sql", "20260930_ai_saldo.sql", "20261018_exclusao_conta.sql"];

/** Tabelas do chat (DDL fora do repositório): session_id texto ou uuid. */
const chat = (tipo: "text" | "uuid") => `
  CREATE TABLE public.chat_sessions (session_id ${tipo} PRIMARY KEY, user_id ${tipo});
  CREATE TABLE public.chat_items (id bigserial PRIMARY KEY, session_id ${tipo} NOT NULL, item jsonb, created_at timestamptz DEFAULT now());
  INSERT INTO public.chat_sessions VALUES ('${A}', '${A}'), ('${B}', '${B}');
  INSERT INTO public.chat_items(session_id, item) VALUES ('${A}', '{}'), ('${A}', '{}'), ('${B}', '{}');
`;

const HELPERS = `
  CREATE FUNCTION pg_temp.try(p_sql text) RETURNS text LANGUAGE plpgsql AS $$
  BEGIN EXECUTE p_sql; RETURN 'ok'; EXCEPTION WHEN OTHERS THEN RETURN SQLSTATE || ':' || SQLERRM; END $$;
  CREATE FUNCTION pg_temp.pedido(p uuid, a uuid, st text, ago interval DEFAULT '0 minutes') RETURNS void LANGUAGE sql AS $$
    INSERT INTO public.exclusoes_conta(pedido_id, sujeito_sha256, auth_id_pendente, status, solicitado_em)
    VALUES (p, public._exclusao_sujeito(a), a, st, now() - ago) $$;
  CREATE FUNCTION pg_temp.estado() RETURNS jsonb LANGUAGE plpgsql AS $$
  DECLARE j jsonb; ca bigint := 0; cb bigint := 0; sa bigint := 0;
  BEGIN
    IF to_regclass('public.chat_items') IS NOT NULL THEN
      EXECUTE 'SELECT count(*) FROM public.chat_items WHERE session_id::text = ''${A}''' INTO ca;
      EXECUTE 'SELECT count(*) FROM public.chat_items WHERE session_id::text = ''${B}''' INTO cb;
      EXECUTE 'SELECT count(*) FROM public.chat_sessions WHERE session_id::text = ''${A}''' INTO sa;
    END IF;
    SELECT jsonb_build_object(
      'a_users', (SELECT count(*) FROM public.users WHERE auth_id = '${A}'),
      'legado_exato', (SELECT count(*) FROM public.users WHERE auth_id IS NULL AND email = 'a@x'),
      'legado_caixa', (SELECT count(*) FROM public.users WHERE auth_id IS NULL AND email = 'A@X'),
      'b_users', (SELECT count(*) FROM public.users WHERE auth_id = '${B}'),
      'dados_users', (SELECT count(*) FROM public.dados_users),
      'historicos', (SELECT count(*) FROM public.historicos_usuarios),
      'notificacoes', (SELECT count(*) FROM public.notificacoes),
      'vagas', (SELECT count(*) FROM public.vaga_assinaturas),
      'prefs', (SELECT count(*) FROM public.preferencias_grade),
      'tickets_a', (SELECT count(*) FROM public.tickets WHERE created_by = '${A}'),
      'tickets_b', (SELECT count(*) FROM public.tickets WHERE created_by = '${B}'),
      'msgs', (SELECT count(*) FROM public.ticket_messages),
      'reads_a', (SELECT count(*) FROM public.ticket_reads WHERE user_id = '${A}'),
      'reads_b', (SELECT count(*) FROM public.ticket_reads WHERE user_id = '${B}'),
      'usage_a', (SELECT count(*) FROM public.ai_usage_log WHERE user_id = '${A}'),
      'usage_total', (SELECT count(*) FROM public.ai_usage_log),
      'usage_excerpt', (SELECT count(*) FROM public.ai_usage_log WHERE request_excerpt IS NOT NULL),
      'uso_a', (SELECT count(*) FROM public.darcy_uso_diario WHERE user_id = '${A}'),
      'uso_b', (SELECT count(*) FROM public.darcy_uso_diario WHERE user_id = '${B}'),
      'conc_a', (SELECT count(*) FROM public.darcy_cota_concessoes WHERE user_id = '${A}'),
      'conc_b', (SELECT count(*) FROM public.darcy_cota_concessoes WHERE user_id = '${B}'),
      'saldo', (SELECT count(*) FROM public.ai_saldo_registros WHERE registrado_por = '${A}'),
      'settings_a', (SELECT count(*) FROM public.system_settings WHERE updated_by = '${A}'),
      'chat_a', ca, 'chat_b', cb, 'sess_a', sa,
      'auth_a', (SELECT count(*) FROM auth.users WHERE id = '${A}'),
      'assigned_a', (SELECT count(*) FROM public.tickets WHERE assigned_to = '${A}')) INTO j;
    RETURN j;
  END $$;
`;

/** Dados de A (o titular, banido), de B (outro aluno) e de ADM (admin). */
const seed = (tipoChat: "text" | "uuid" | null = "text") => `
  ${HELPERS}
  INSERT INTO auth.users(id, email, banned_until) VALUES
    ('${A}', 'a@x', now() + interval '100 years'), ('${B}', 'b@x', NULL), ('${ADM}', 'adm@x', NULL);
  INSERT INTO public.admins(auth_id, role, scopes) VALUES ('${ADM}', 'admin', ARRAY['tickets', 'dashboard']);
  INSERT INTO public.users(email, nome_completo, auth_id) VALUES
    ('a@x', 'A', '${A}'), ('a@x', 'legado exato', NULL), ('A@X', 'legado caixa', NULL), ('a@x', 'de B', '${B}');
  INSERT INTO public.dados_users(id_user) SELECT id_user FROM public.users;
  INSERT INTO public.historicos_usuarios(id_user) SELECT id_user FROM public.users;
  INSERT INTO public.notificacoes(id_user, titulo, mensagem) SELECT id_user, 't', 'm' FROM public.users;
  INSERT INTO public.materias(nome_materia, codigo_materia) VALUES ('M', 'M1');
  INSERT INTO public.vaga_assinaturas(id_user, id_materia, ano_periodo) SELECT id_user, (SELECT min(id_materia) FROM public.materias), '2026.2' FROM public.users;
  INSERT INTO public.preferencias_grade(id_user, codigo_materia) SELECT id_user, 'M1' FROM public.users;
  INSERT INTO public.tickets(id, created_by, assigned_to, title, description, category) VALUES
    (1, '${A}', NULL, 't', 'd', 'bug'), (2, '${B}', '${A}', 't', 'd', 'bug'), (3, '${B}', NULL, 't', 'd', 'bug');
  INSERT INTO public.ticket_messages(ticket_id, author_id, author_role, content) VALUES
    (1, '${A}', 'user', 'm'), (3, '${A}', 'tech', 'resposta de ex-admin em chamado de B');
  INSERT INTO public.ticket_reads(ticket_id, user_id) VALUES (1, '${A}'), (3, '${A}'), (3, '${B}');
  INSERT INTO public.ai_usage_log(user_id, request_excerpt, model) VALUES ('${A}', 'pergunta de A', 'sabia-4'), ('${B}', 'pergunta de B', 'sabia-4'), (NULL, 'antiga', 'sabia-4');
  INSERT INTO public.darcy_uso_diario(user_id, dia, usadas, limite) VALUES ('${A}', current_date, 1, 30), ('${B}', current_date, 2, 30);
  INSERT INTO public.darcy_cota_concessoes(user_id, tipo, quantidade, valida_de, valida_ate, aprovado_por) VALUES
    ('${A}', 'extra', 5, current_date, current_date, '${ADM}'), ('${B}', 'extra', 5, current_date, current_date, '${A}');
  INSERT INTO public.ai_saldo_registros(tipo, valor, registrado_por) VALUES ('recarga', 10, '${A}');
  INSERT INTO public.system_settings(key, value, updated_by) VALUES ('k', '1', '${A}');
  INSERT INTO public.ticket_audit_log(ticket_id, actor_id, action) VALUES (3, '${A}', 'note_updated');
  ${tipoChat ? chat(tipoChat) : ""}
`;

/** Pedido do titular A pronto para a exclusão: iniciada (A já banido). */
const pronto = (st = "iniciada", ago = "0 minutes", pedido = P1) => `${seed()} SELECT pg_temp.pedido('${pedido}', '${A}', '${st}', interval '${ago}');`;

/** schema study de mentira: as três funções que a exclusão chama, com contadores. */
const STUDY_STUB = (opts: { refusal?: string | null; semFinal?: boolean; semLote?: boolean; semRefusal?: boolean } = {}) => `
  CREATE SCHEMA study;
  CREATE TABLE study.chamadas (fn text, n int DEFAULT 1);
  ${opts.semRefusal ? "" : `CREATE FUNCTION study._erase_refusal(p uuid) RETURNS text LANGUAGE sql AS $$ SELECT ${opts.refusal ? `'${opts.refusal}'::text` : "NULL::text"} $$;`}
  ${
      opts.semLote
          ? ""
          : `CREATE FUNCTION study.apagar_lote_de_estudo(p uuid, l int, o int) RETURNS jsonb LANGUAGE plpgsql AS $$
         DECLARE k int; BEGIN
           INSERT INTO study.chamadas(fn) VALUES ('lote'); SELECT count(*) INTO k FROM study.chamadas WHERE fn = 'lote';
           RETURN jsonb_build_object('contagens', jsonb_build_object('learner_attempts', 3), 'restante', k < 2);
         END $$;`
  }
  ${
      opts.semFinal
          ? ""
          : `CREATE FUNCTION study.apagar_dados_da_conta(p uuid) RETURNS jsonb LANGUAGE plpgsql AS $$
         BEGIN INSERT INTO study.chamadas(fn) VALUES ('final'); RETURN jsonb_build_object('comments', 2, 'learner_attempts', 1); END $$;`
  }
`;

/** Executa a chamada num statement próprio (o SELECT final enxerga o efeito dela; dentro do mesmo SELECT o snapshot não enxerga). */
const cap = (nome: string, expr: string) => `CREATE TEMP TABLE ${nome} AS SELECT (${expr}) AS v;`;
const comoService = (sql: string, setup: string): Job => ({ setup: `${setup} SET LOCAL ROLE service_role;`, query: sql });


/** Tabelas achadas no preflight de produção (19/10/2026), com as formas de produção: ml_risco_scores (FK NO ACTION para public.users),
 * grade_montador (sem FK), chat_sessions (user_id -> auth.users CASCADE), chat_conversas e chat_items (CASCADE). Dados: A tem um
 * id_user pelo auth_id e outro legado (email exato); B tem o seu. */
const PROD = `
  CREATE TABLE public.ml_risco_scores (id bigserial PRIMARY KEY, id_user bigint NOT NULL REFERENCES public.users(id_user), risk numeric,
    model_version text, computed_at timestamptz DEFAULT now());
  CREATE TABLE public.grade_montador (id bigserial PRIMARY KEY, id_user bigint, ano_periodo text, estado jsonb, versao int,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());
  CREATE TABLE public.chat_sessions (session_id text PRIMARY KEY, user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE);
  CREATE TABLE public.chat_conversas (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id text NOT NULL REFERENCES public.chat_sessions(session_id) ON DELETE CASCADE,
    titulo text, mensagens jsonb, inicio timestamptz, fim timestamptz, created_at timestamptz DEFAULT now());
  CREATE TABLE public.chat_items (id bigserial PRIMARY KEY, session_id text NOT NULL REFERENCES public.chat_sessions(session_id) ON DELETE CASCADE,
    item jsonb, created_at timestamptz DEFAULT now(), conversa_id uuid REFERENCES public.chat_conversas(id) ON DELETE CASCADE);
  INSERT INTO public.ml_risco_scores(id_user, risk, model_version)
    SELECT id_user, 0.5, 'v1' FROM public.users WHERE auth_id = '${A}' OR (auth_id IS NULL AND email = 'a@x');
  INSERT INTO public.ml_risco_scores(id_user, risk, model_version) SELECT id_user, 0.1, 'v1' FROM public.users WHERE auth_id = '${B}';
  INSERT INTO public.grade_montador(id_user, ano_periodo, estado, versao)
    SELECT id_user, '2026.2', '{}', 1 FROM public.users WHERE auth_id = '${A}' OR auth_id = '${B}';
  INSERT INTO public.chat_sessions VALUES ('${A}', '${A}'), ('${B}', '${B}');
  INSERT INTO public.chat_conversas(id, session_id, titulo) VALUES
    ('dddddddd-dddd-4ddd-8ddd-dddddddddddd', '${A}', 'a'), ('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', '${B}', 'b');
  INSERT INTO public.chat_items(session_id, item, conversa_id) VALUES
    ('${A}', '{}', 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'), ('${A}', '{}', NULL), ('${B}', '{}', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee');
`;
const contagemProd = `
  SELECT jsonb_build_object(
    'ml_a', (SELECT count(*) FROM public.ml_risco_scores m JOIN public.users u USING (id_user) WHERE u.auth_id = '${A}' OR (u.auth_id IS NULL AND u.email = 'a@x')),
    'ml_total', (SELECT count(*) FROM public.ml_risco_scores),
    'grade_total', (SELECT count(*) FROM public.grade_montador),
    'grade_b', (SELECT count(*) FROM public.grade_montador g JOIN public.users u USING (id_user) WHERE u.auth_id = '${B}'),
    'conv_a', (SELECT count(*) FROM public.chat_conversas WHERE session_id = '${A}'),
    'conv_b', (SELECT count(*) FROM public.chat_conversas WHERE session_id = '${B}'),
    'items_a', (SELECT count(*) FROM public.chat_items WHERE session_id = '${A}'),
    'items_b', (SELECT count(*) FROM public.chat_items WHERE session_id = '${B}'),
    'sess_a', (SELECT count(*) FROM public.chat_sessions WHERE session_id = '${A}'),
    'sess_b', (SELECT count(*) FROM public.chat_sessions WHERE session_id = '${B}'))`;

const lote = `public.excluir_dados_estudo_lote('${P1}', '${A}')`;
const final = `public.excluir_dados_da_conta('${P1}', '${A}')`;

const CENARIOS = {
    // ---- privilégios ----
    acls: {
        setup: seed(null),
        query: `SELECT
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'exclusao\\_conta\\_%' OR p.proname LIKE 'excluir\\_dados\\_%' OR p.proname LIKE '\\_exclusao\\_%' OR p.proname = 'expurgar_auth_audit_log')
             AND (has_function_privilege('public', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE')
                  OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))) AS cliente,
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'exclusao\\_conta\\_%' OR p.proname LIKE 'excluir\\_dados\\_%') AND has_function_privilege('service_role', p.oid, 'EXECUTE')) AS api,
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE '\\_exclusao\\_%' OR p.proname = 'expurgar_auth_audit_log') AND has_function_privilege('service_role', p.oid, 'EXECUTE')) AS internas,
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'exclusao\\_conta\\_%' OR p.proname LIKE 'excluir\\_dados\\_%' OR p.proname LIKE '\\_exclusao\\_%' OR p.proname = 'expurgar_auth_audit_log')
             AND (NOT p.prosecdef AND p.proname NOT IN ('_exclusao_sujeito', '_exclusao_somar', '_exclusao_col', '_exclusao_del', '_exclusao_ids_user'))) AS sem_definer,
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'exclusao\\_conta\\_%' OR p.proname LIKE 'excluir\\_dados\\_%' OR p.proname LIKE '\\_exclusao\\_%' OR p.proname = 'expurgar_auth_audit_log')
             AND p.provolatile = 'v' AND p.proname NOT IN ('_exclusao_sujeito', '_exclusao_somar', '_exclusao_col')) AS volateis,
          (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
             AND (p.proname LIKE 'exclusao\\_conta\\_%' OR p.proname LIKE 'excluir\\_dados\\_%' OR p.proname LIKE '\\_exclusao\\_%' OR p.proname = 'expurgar_auth_audit_log')
             AND (pg_get_userbyid(p.proowner) <> 'postgres' OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""'])) AS dono_ou_path_errado,
          (SELECT count(*) FROM unnest(ARRAY['anon','authenticated','service_role']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER']) p
             WHERE has_table_privilege(r, 'public.exclusoes_conta', p)) AS privilegios_tabela,
          (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.exclusoes_conta'::regclass) AS rls`,
    },
    service_insert_direto: comoService(
        `SELECT pg_temp.try($q$INSERT INTO public.exclusoes_conta(pedido_id, sujeito_sha256, status) VALUES ('${P1}', repeat('a', 64), 'iniciada')$q$) AS r`,
        seed(null)
    ),
    service_update_direto: comoService(
        `SELECT pg_temp.try($q$UPDATE public.exclusoes_conta SET status = 'concluida' WHERE pedido_id = '${P1}'$q$) AS r`,
        pronto()
    ),
    service_select_direto: comoService(`SELECT pg_temp.try($q$SELECT * FROM public.exclusoes_conta$q$) AS r`, seed(null)),
    service_auxiliar: comoService(`SELECT pg_temp.try($q$SELECT public._exclusao_pre('${P1}', '${A}', true)$q$) AS r`, seed(null)),
    service_expurgo: comoService(`SELECT pg_temp.try($q$SELECT public.expurgar_auth_audit_log(10)$q$) AS r`, seed(null)),
    anon_executa: {
        setup: `${seed(null)} SET LOCAL ROLE anon;`,
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_status('${P1}')$q$) AS r`,
    },
    authenticated_executa: {
        setup: `${seed(null)} SET LOCAL ROLE authenticated;`,
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_iniciar('${P1}', '${A}')$q$) AS r`,
    },
    service_executa_api: comoService(`SELECT public.exclusao_conta_iniciar('${P1}', '${A}') AS r`, seed(null)),

    // ---- resumo ----
    resumo_normal: { setup: seed(null), query: `SELECT public.exclusao_conta_resumo('${A}') AS r` },
    resumo_admin: { setup: seed(null), query: `SELECT public.exclusao_conta_resumo('${ADM}') AS r` },
    resumo_study_sem_suporte: {
        setup: `${seed(null)} CREATE SCHEMA study;`,
        query: `SELECT public.exclusao_conta_resumo('${A}') AS r`,
    },
    resumo_study_recusa_moderador: {
        setup: `${seed(null)} ${STUDY_STUB({ refusal: "MODERATOR_ERASURE_REQUIRES_MAINTAINER" })}`,
        query: `SELECT public.exclusao_conta_resumo('${A}') AS r`,
    },
    resumo_study_recusa_editorial: {
        setup: `${seed(null)} ${STUDY_STUB({ refusal: "EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER" })}`,
        query: `SELECT public.exclusao_conta_resumo('${A}') AS r`,
    },
    resumo_study_ok: {
        setup: `${seed(null)} ${STUDY_STUB()}`,
        query: `SELECT public.exclusao_conta_resumo('${A}') AS r`,
    },
    resumo_sem_alterar: { setup: seed(), query: `SELECT public.exclusao_conta_resumo('${A}') AS r, pg_temp.estado() AS e` },

    // ---- iniciar ----
    iniciar_novo: {
        setup: `${seed(null)} ${cap("c1", `public.exclusao_conta_iniciar('${P1}', '${A}')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r,
                       (SELECT jsonb_build_object('status', status, 'auth', auth_id_pendente, 'hash', sujeito_sha256 = encode(sha256(convert_to('${A}', 'UTF8')), 'hex'),
                                                  'origem', origem, 'tentativas', tentativas) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    iniciar_mesmo_pedido: {
        setup: `${seed(null)} SELECT public.exclusao_conta_iniciar('${P1}', '${A}');`,
        query: `SELECT public.exclusao_conta_iniciar('${P1}', '${A}') AS r, (SELECT count(*) FROM public.exclusoes_conta) AS n`,
    },
    iniciar_outro_pedido_ativo: {
        setup: `${seed(null)} SELECT public.exclusao_conta_iniciar('${P1}', '${A}');`,
        query: `SELECT public.exclusao_conta_iniciar('${P2}', '${A}') AS r, (SELECT count(*) FROM public.exclusoes_conta) AS n`,
    },
    iniciar_pedido_de_outro_sujeito: {
        setup: `${seed(null)} SELECT public.exclusao_conta_iniciar('${PB}', '${B}');`,
        query: `SELECT public.exclusao_conta_iniciar('${PB}', '${A}') AS r, (SELECT count(*) FROM public.exclusoes_conta) AS n`,
    },
    iniciar_pedido_encerrado: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'falhou_sem_efeito');`,
        query: `SELECT public.exclusao_conta_iniciar('${P1}', '${A}') AS r`,
    },
    iniciar_apos_falha_novo_pedido: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'falhou_sem_efeito');`,
        query: `SELECT public.exclusao_conta_iniciar('${P2}', '${A}') AS r`,
    },
    iniciar_limite_5_em_24h: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido(gen_random_uuid(), '${A}', 'falhou_sem_efeito') FROM generate_series(1, 5);`,
        query: `SELECT public.exclusao_conta_iniciar('${P2}', '${A}') AS r, (SELECT count(*) FROM public.exclusoes_conta) AS n`,
    },
    iniciar_4_em_24h_passa: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido(gen_random_uuid(), '${A}', 'falhou_sem_efeito') FROM generate_series(1, 4);`,
        query: `SELECT public.exclusao_conta_iniciar('${P2}', '${A}') AS r`,
    },
    iniciar_limite_ignora_velhos: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido(gen_random_uuid(), '${A}', 'falhou_sem_efeito', interval '25 hours') FROM generate_series(1, 5);`,
        query: `SELECT public.exclusao_conta_iniciar('${P2}', '${A}') AS r`,
    },
    iniciar_argumento_nulo: { setup: seed(null), query: `SELECT public.exclusao_conta_iniciar(NULL, '${A}') AS r` },

    // ---- precondições (lote e chamada final): nada é apagado ----
    pre_sem_pedido: {
        setup: seed(),
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final, pg_temp.estado() AS e`,
    },
    pre_pedido_velho: {
        setup: pronto("iniciada", "16 minutes"),
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final, pg_temp.estado() AS e,
                       (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    pre_usuario_nao_banido: {
        setup: `${pronto()} UPDATE auth.users SET banned_until = NULL WHERE id = '${A}';`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final, pg_temp.estado() AS e`,
    },
    pre_ban_vencido: {
        setup: `${pronto()} UPDATE auth.users SET banned_until = now() - interval '1 second' WHERE id = '${A}';`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final`,
    },
    pre_outro_auth_id: {
        setup: `${pronto()} UPDATE auth.users SET banned_until = now() + interval '1 year' WHERE id = '${B}';`,
        query: `SELECT pg_temp.try($q$SELECT public.excluir_dados_estudo_lote('${P1}', '${B}')$q$) AS lote,
                       pg_temp.try($q$SELECT public.excluir_dados_da_conta('${P1}', '${B}')$q$) AS final, pg_temp.estado() AS e`,
    },
    pre_status_falhou: {
        setup: pronto("falhou_sem_efeito"),
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final`,
    },
    pre_status_concluida: {
        setup: pronto("concluida"),
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final`,
    },
    pre_lote_nao_aceita_dados_apagados: {
        setup: pronto("dados_apagados"),
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS lote, pg_temp.try($q$SELECT ${final}$q$) AS final`,
    },
    pre_pedido_inexistente_nulo: {
        setup: seed(null),
        query: `SELECT pg_temp.try($q$SELECT public.excluir_dados_estudo_lote(NULL, '${A}')$q$) AS lote, pg_temp.try($q$SELECT public.excluir_dados_da_conta('${P1}', NULL)$q$) AS final`,
    },

    // ---- lote ----
    lote_sem_study: {
        setup: `${pronto()} ${cap("c1", lote)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT jsonb_build_object('status', status, 'apagando', apagando_em IS NOT NULL) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha, pg_temp.estado() AS e`,
    },
    lote_admin_recusa_antes_de_apagar: {
        setup: `${seed()} INSERT INTO public.admins(auth_id, role) VALUES ('${A}', 'admin'); SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada');`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status, pg_temp.estado() AS e`,
    },
    lote_apagando_repete: {
        setup: `${pronto("apagando", "1 hour")} ${cap("c1", lote)} ${cap("c2", lote)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS r2, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    lote_study_acumula_contagens: {
        setup: `${pronto()} ${STUDY_STUB()} ${cap("c1", lote)} ${cap("c2", lote)}`,
        query: `SELECT (SELECT v FROM c1) AS r1, (SELECT v FROM c2) AS r2,
                       (SELECT contagens FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS contagens,
                       (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    lote_study_recusa_antes_de_apagar: {
        setup: `${pronto()} ${STUDY_STUB({ refusal: "MODERATOR_ERASURE_REQUIRES_MAINTAINER" })}`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status,
                       (SELECT count(*) FROM study.chamadas) AS chamadas`,
    },
    lote_study_sem_funcao_de_lote: {
        setup: `${pronto()} ${STUDY_STUB({ semLote: true })}`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    lote_study_sem_refusal: {
        setup: `${pronto()} ${STUDY_STUB({ semRefusal: true })}`,
        query: `SELECT pg_temp.try($q$SELECT ${lote}$q$) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    lote_como_service_role: comoService(`SELECT ${lote} AS r`, pronto()),

    // ---- chamada final ----
    final_apaga_tudo_do_titular: {
        setup: `${pronto()} CREATE TEMP TABLE antes AS SELECT pg_temp.estado() AS v; ${cap("c1", final)}`,
        query: `SELECT (SELECT v FROM antes) AS antes, (SELECT v FROM c1) AS r, pg_temp.estado() AS depois,
                       (SELECT jsonb_build_object('status', status, 'em', dados_apagados_em IS NOT NULL, 'contagens', contagens, 'auth', auth_id_pendente)
                          FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    final_e_depois_delete_do_auth_users: {
        setup: `${pronto()} ${cap("c1", final)} CREATE TEMP TABLE c2 AS SELECT pg_temp.try($q$DELETE FROM auth.users WHERE id = '${A}'$q$) AS v;`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS del, pg_temp.estado() AS depois,
                       (SELECT count(*) FROM public.tickets WHERE assigned_to IS NULL) AS sem_atribuido`,
    },
    final_sem_apagar_antes_o_delete_falha: {
        setup: pronto(),
        query: `SELECT pg_temp.try($q$DELETE FROM auth.users WHERE id = '${A}'$q$) AS del`,
    },
    final_chat_uuid: {
        setup: `${seed("uuid")} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada'); ${cap("c1", final)}`,
        query: `SELECT (SELECT v FROM c1) AS r, pg_temp.estado() AS depois`,
    },
    final_sem_tabelas_opcionais: {
        setup: `${pronto()} DROP TABLE public.preferencias_grade; DROP TABLE public.chat_items; DROP TABLE public.chat_sessions;
                DROP TABLE public.darcy_cota_concessoes; DROP TABLE public.darcy_uso_diario; DROP TABLE public.ticket_reads;
                ALTER TABLE public.ai_usage_log DROP COLUMN user_id; ${cap("c1", final)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT count(*) FROM public.users WHERE auth_id = '${A}') AS users_a`,
    },
    final_admin_recusa: {
        setup: `${seed()} INSERT INTO public.admins(auth_id, role) VALUES ('${A}', 'admin'); SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada');`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e`,
    },
    final_idempotente_em_dados_apagados: {
        setup: `${pronto()} ${cap("c1", final)} ${cap("c2", final)}`,
        query: `SELECT (SELECT v FROM c1) AS r1, (SELECT v FROM c2) AS r2,
                       (SELECT jsonb_build_object('status', status, 'contagens', contagens) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    final_em_arquivos_pendentes_nao_regride: {
        setup: `${pronto("arquivos_pendentes", "1 hour")} ${cap("c1", final)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    final_ticket_remanescente_e_pego: {
        // um trigger faz o DELETE em tickets não apagar nada: o ticket (created_by NOT NULL + SET NULL) sobraria
        setup: `${pronto()}
          CREATE FUNCTION public.zz_pula() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NULL; END $$;
          CREATE TRIGGER zz_pula BEFORE DELETE ON public.tickets FOR EACH ROW EXECUTE FUNCTION public.zz_pula();`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e`,
    },
    final_tabela_nova_com_fk_e_pega: {
        setup: `${pronto()}
          CREATE TABLE public.zz_nova (id serial PRIMARY KEY, u uuid REFERENCES auth.users(id));
          INSERT INTO public.zz_nova(u) VALUES ('${A}');`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e`,
    },
    final_tabelas_de_producao: {
        setup: `${seed(null)} ${PROD} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada'); CREATE TEMP TABLE antes AS ${contagemProd} AS v; ${cap("c1", final)}`,
        query: `SELECT (SELECT v FROM antes) AS antes, (SELECT v FROM c1) AS r, (${contagemProd}) AS depois, pg_temp.estado() AS e,
                       (SELECT contagens FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS contagens,
                       pg_temp.try($q$DELETE FROM auth.users WHERE id = '${A}'$q$) AS del`,
    },
    final_ml_risco_remanescente_e_pego: {
        // FK para public.users adiada: o DELETE de public.users passa, mas a linha de A sobra e a verificação final tem de pegá-la
        setup: `${seed(null)}
          CREATE TABLE public.zz_ml (id serial PRIMARY KEY, id_user bigint REFERENCES public.users(id_user) DEFERRABLE INITIALLY DEFERRED);
          INSERT INTO public.zz_ml(id_user) SELECT id_user FROM public.users WHERE auth_id = '${A}';
          SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada');`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e, (SELECT count(*) FROM public.zz_ml) AS zz`,
    },
    segunda_passagem_apaga_chat_de_producao: {
        setup: `${seed(null)} ${PROD} SELECT pg_temp.pedido('${P1}', '${A}', 'login_removido');
          UPDATE public.exclusoes_conta SET auth_apagado_em = now() - interval '2 hours' WHERE pedido_id = '${P1}';
          DELETE FROM public.ml_risco_scores WHERE id > 0; DELETE FROM public.chat_sessions WHERE session_id = '${A}';
          DELETE FROM public.ticket_reads WHERE true; DELETE FROM public.ticket_messages WHERE true; DELETE FROM public.tickets WHERE created_by = '${A}';
          UPDATE public.tickets SET assigned_to = NULL WHERE assigned_to = '${A}';
          DELETE FROM public.ticket_audit_log WHERE actor_id = '${A}'; UPDATE public.system_settings SET updated_by = NULL WHERE true;
          DELETE FROM public.darcy_cota_concessoes WHERE true; UPDATE public.ai_pricing SET updated_by = NULL WHERE true;
          DELETE FROM public.dados_users WHERE true; DELETE FROM public.historicos_usuarios WHERE true; DELETE FROM public.notificacoes WHERE true;
          DELETE FROM public.vaga_assinaturas WHERE true; DELETE FROM public.preferencias_grade WHERE true; DELETE FROM public.users WHERE true;
          DELETE FROM public.admins WHERE true; DELETE FROM auth.users WHERE id = '${A}';
          INSERT INTO public.chat_sessions VALUES ('${A}', NULL);
          INSERT INTO public.chat_conversas(session_id, titulo) VALUES ('${A}', 'tardia');
          INSERT INTO public.chat_items(session_id, item) VALUES ('${A}', '{}');
          ${cap("c1", `public.exclusao_conta_segunda_passagem('${P1}')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (${contagemProd}) AS depois,
                       (SELECT contagens FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS contagens`,
    },
    final_fk_cascade_nao_e_pega: {
        setup: `${pronto()}
          CREATE TABLE public.zz_cascata (id serial PRIMARY KEY, u uuid REFERENCES auth.users(id) ON DELETE CASCADE);
          INSERT INTO public.zz_cascata(u) VALUES ('${A}');`,
        query: `SELECT ${final} AS r`,
    },
    final_fk_storage_e_allowlist: {
        setup: `${pronto()}
          CREATE SCHEMA storage;
          CREATE TABLE storage.objects (id serial PRIMARY KEY, owner uuid REFERENCES auth.users(id));
          INSERT INTO storage.objects(owner) VALUES ('${A}');`,
        query: `SELECT ${final} AS r, (SELECT count(*) FROM storage.objects) AS objetos`,
    },
    final_fk_set_null_fora_da_allowlist_e_pega: {
        setup: `${pronto()}
          CREATE TABLE public.zz_setnull (id serial PRIMARY KEY, u uuid REFERENCES auth.users(id) ON DELETE SET NULL);
          INSERT INTO public.zz_setnull(u) VALUES ('${A}');`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r`,
    },
    final_study_sem_funcao_recusa_sem_efeito: {
        setup: `${pronto()} ${STUDY_STUB({ semFinal: true })}`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    final_study_recusa_sem_efeito: {
        setup: `${pronto()} ${STUDY_STUB({ refusal: "EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER" })}`,
        query: `SELECT pg_temp.try($q$SELECT ${final}$q$) AS r, pg_temp.estado() AS e`,
    },
    final_study_mescla_contagens: {
        setup: `${pronto()} ${STUDY_STUB()} ${cap("c1", lote)} ${cap("c2", lote)} ${cap("c3", final)}`,
        query: `SELECT (SELECT v FROM c1) AS lote1, (SELECT v FROM c2) AS lote2, (SELECT v FROM c3) AS r,
                       (SELECT contagens FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS contagens,
                       (SELECT jsonb_agg(fn ORDER BY fn) FROM study.chamadas) AS chamadas`,
    },
    final_como_service_role: comoService(`SELECT ${final} AS r`, pronto()),

    // ---- marcar / desbanido / login_removido ----
    marcar_iniciada: {
        setup: `${pronto()} ${cap("c1", `public.exclusao_conta_marcar('${P1}', 'falhou_sem_efeito', repeat('x', 200))`)}
                ${cap("c2", `public.exclusao_conta_marcar('${P1}', 'falhou_sem_efeito', 'de novo')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS r2,
                       (SELECT jsonb_build_object('status', status, 'auth', auth_id_pendente, 'erro', length(ultimo_erro)) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    marcar_apagando_nao_muda: {
        setup: `${pronto("apagando")} ${cap("c1", `public.exclusao_conta_marcar('${P1}', 'falhou_sem_efeito', 'x')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    marcar_dados_apagados_nao_muda: {
        setup: pronto("dados_apagados"),
        query: `SELECT public.exclusao_conta_marcar('${P1}', 'falhou_sem_efeito', 'x') AS r`,
    },
    marcar_arquivos_pendentes: {
        setup: `${pronto("dados_apagados")} ${cap("c1", `public.exclusao_conta_marcar('${P1}', 'arquivos_pendentes', 'storage')`)}
                ${cap("c2", `public.exclusao_conta_marcar('${P1}', 'arquivos_pendentes', 'storage')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS r2,
                       (SELECT jsonb_build_object('status', status, 'erro', ultimo_erro) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    marcar_arquivos_pendentes_so_de_dados_apagados: {
        setup: pronto("apagando"),
        query: `SELECT public.exclusao_conta_marcar('${P1}', 'arquivos_pendentes', 'storage') AS r`,
    },
    marcar_status_invalido: {
        setup: pronto(),
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_marcar('${P1}', 'concluida', 'x')$q$) AS a,
                       pg_temp.try($q$SELECT public.exclusao_conta_marcar('${P1}', 'apagando', 'x')$q$) AS b,
                       pg_temp.try($q$SELECT public.exclusao_conta_marcar('${P1}', NULL, 'x')$q$) AS c`,
    },
    marcar_desconhecido: { setup: seed(null), query: `SELECT public.exclusao_conta_marcar('${P1}', 'falhou_sem_efeito', 'x') AS r` },
    desbanido_zera_o_id: {
        setup: `${pronto("falhou_sem_efeito")} SELECT public.exclusao_conta_desbanido('${P1}');`,
        query: `SELECT true AS ok,
                       (SELECT jsonb_build_object('desbanido', desbanido_em IS NOT NULL, 'auth', auth_id_pendente) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    desbanido_so_de_falhou: {
        setup: `${pronto("apagando")} SELECT public.exclusao_conta_desbanido('${P1}');`,
        query: `SELECT true AS ok,
                       (SELECT jsonb_build_object('desbanido', desbanido_em IS NOT NULL, 'auth', auth_id_pendente IS NOT NULL) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    login_removido_depois_dos_dados: {
        setup: `${pronto("dados_apagados")} ${cap("c1", `public.exclusao_conta_login_removido('${P1}')`)} ${cap("c2", `public.exclusao_conta_login_removido('${P1}')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS r2,
                       (SELECT jsonb_build_object('status', status, 'em', auth_apagado_em IS NOT NULL, 'auth', auth_id_pendente IS NOT NULL) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    login_removido_de_arquivos_pendentes: {
        setup: pronto("arquivos_pendentes"),
        query: `SELECT public.exclusao_conta_login_removido('${P1}') AS r`,
    },
    login_removido_recusa_antes_dos_dados: {
        setup: pronto("iniciada"),
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_login_removido('${P1}')$q$) AS a, pg_temp.try($q$SELECT public.exclusao_conta_login_removido('${P2}')$q$) AS b`,
    },

    // ---- 2ª passagem ----
    segunda_passagem_limpa_residuo: {
        setup: `${seed()} SELECT pg_temp.pedido('${P1}', '${A}', 'login_removido');
          UPDATE public.exclusoes_conta SET auth_apagado_em = now() - interval '2 hours' WHERE pedido_id = '${P1}';
          DELETE FROM public.ticket_reads WHERE true; DELETE FROM public.ticket_messages WHERE true; DELETE FROM public.tickets WHERE created_by = '${A}';
          UPDATE public.tickets SET assigned_to = NULL WHERE assigned_to = '${A}';
          DELETE FROM public.ticket_audit_log WHERE actor_id = '${A}'; UPDATE public.system_settings SET updated_by = NULL WHERE true;
          DELETE FROM public.darcy_cota_concessoes WHERE true; UPDATE public.ai_pricing SET updated_by = NULL WHERE true;
          DELETE FROM public.dados_users WHERE true; DELETE FROM public.historicos_usuarios WHERE true; DELETE FROM public.notificacoes WHERE true;
          DELETE FROM public.vaga_assinaturas WHERE true; DELETE FROM public.preferencias_grade WHERE true; DELETE FROM public.users WHERE true;
          DELETE FROM public.admins WHERE true; DELETE FROM auth.users WHERE id = '${A}';
          INSERT INTO public.ticket_reads(ticket_id, user_id) VALUES (3, '${A}');
          INSERT INTO public.darcy_uso_diario(user_id, dia, usadas, limite) VALUES ('${A}', current_date - 1, 1, 30);
          INSERT INTO public.darcy_cota_concessoes(user_id, tipo, quantidade, valida_de, valida_ate, aprovado_por) VALUES ('${A}', 'extra', 1, current_date, current_date, '${B}');
          INSERT INTO public.ai_usage_log(user_id, request_excerpt, model) VALUES ('${A}', 'tardia', 'sabia-4');
          INSERT INTO public.chat_items(session_id, item) VALUES ('${A}', '{}');
          ${cap("c1", `public.exclusao_conta_segunda_passagem('${P1}')`)} ${cap("c2", `public.exclusao_conta_segunda_passagem('${P1}')`)}`,
        query: `SELECT (SELECT v FROM c1) AS r, (SELECT v FROM c2) AS r2, pg_temp.estado() AS e,
                       (SELECT jsonb_build_object('status', status, 'auth', auth_id_pendente, 'fim', concluido_em IS NOT NULL) FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS linha`,
    },
    segunda_passagem_usuario_ainda_existe: {
        setup: `${seed()} SELECT pg_temp.pedido('${P1}', '${A}', 'login_removido');`,
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_segunda_passagem('${P1}')$q$) AS r, pg_temp.estado() AS e,
                       (SELECT status FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS status`,
    },
    segunda_passagem_status_errado: {
        setup: pronto("dados_apagados"),
        query: `SELECT pg_temp.try($q$SELECT public.exclusao_conta_segunda_passagem('${P1}')$q$) AS r, pg_temp.try($q$SELECT public.exclusao_conta_segunda_passagem('${P2}')$q$) AS desconhecido`,
    },

    // ---- reivindicar (lease) ----
    reivindicar_filtra_idade_e_status: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada', interval '3 minutes');
          SELECT pg_temp.pedido('${P2}', '${B}', 'iniciada', interval '30 seconds');
          SELECT pg_temp.pedido('${PB}', '${ADM}', 'concluida', interval '3 hours');
          SELECT pg_temp.pedido('${P3}', gen_random_uuid(), 'falhou_sem_efeito', interval '3 hours');
          UPDATE public.exclusoes_conta SET desbanido_em = now() WHERE pedido_id = '${P3}';`,
        query: `SELECT (SELECT jsonb_agg(pedido_id) FROM public.exclusao_conta_reivindicar(20)) AS r`,
    },
    reivindicar_lease_exclusivo: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada', interval '3 minutes');
                ${cap("c1", "SELECT count(*) FROM public.exclusao_conta_reivindicar(20)")} ${cap("c2", "SELECT count(*) FROM public.exclusao_conta_reivindicar(20)")}`,
        query: `SELECT (SELECT v FROM c1) AS primeira, (SELECT v FROM c2) AS segunda,
                       (SELECT tentativas FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS tentativas,
                       (SELECT lease_ate > now() + interval '4 minutes' FROM public.exclusoes_conta WHERE pedido_id = '${P1}') AS lease`,
    },
    reivindicar_lease_vencido_volta: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada', interval '3 minutes');
                SELECT count(*) FROM public.exclusao_conta_reivindicar(20);
                UPDATE public.exclusoes_conta SET lease_ate = now() - interval '1 second' WHERE pedido_id = '${P1}';`,
        query: `SELECT (SELECT count(*) FROM public.exclusao_conta_reivindicar(20)) AS n`,
    },
    reivindicar_todos_os_status: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido('${P1}', gen_random_uuid(), 'login_removido', interval '5 hours');
          UPDATE public.exclusoes_conta SET auth_apagado_em = now() - interval '2 hours' WHERE pedido_id = '${P1}';
          SELECT pg_temp.pedido('${P2}', gen_random_uuid(), 'apagando', interval '1 hour');
          UPDATE public.exclusoes_conta SET apagando_em = now() - interval '10 minutes' WHERE pedido_id = '${P2}';
          SELECT pg_temp.pedido('${PB}', gen_random_uuid(), 'arquivos_pendentes', interval '1 hour');
          UPDATE public.exclusoes_conta SET dados_apagados_em = now() - interval '10 minutes' WHERE pedido_id = '${PB}';
          SELECT pg_temp.pedido('${P3}', gen_random_uuid(), 'falhou_sem_efeito', interval '10 minutes');`,
        query: `SELECT (SELECT jsonb_agg(status ORDER BY status) FROM public.exclusao_conta_reivindicar(20)) AS r`,
    },
    reivindicar_login_removido_por_ultimo: {
        setup: `${seed(null)}
          SELECT pg_temp.pedido('${P1}', gen_random_uuid(), 'login_removido', interval '5 hours');
          UPDATE public.exclusoes_conta SET auth_apagado_em = now() - interval '2 hours' WHERE pedido_id = '${P1}';
          SELECT pg_temp.pedido('${P2}', gen_random_uuid(), 'apagando', interval '1 hour');
          UPDATE public.exclusoes_conta SET apagando_em = now() - interval '10 minutes' WHERE pedido_id = '${P2}';
          SELECT pg_temp.pedido('${PB}', gen_random_uuid(), 'arquivos_pendentes', interval '1 hour');
          UPDATE public.exclusoes_conta SET dados_apagados_em = now() - interval '10 minutes' WHERE pedido_id = '${PB}';`,
        query: `SELECT (SELECT jsonb_agg(status ORDER BY status) FROM public.exclusao_conta_reivindicar(2)) AS r`,
    },
    reivindicar_login_removido_muito_novo_nao: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'login_removido', interval '5 minutes');
                UPDATE public.exclusoes_conta SET auth_apagado_em = now() - interval '1 minute' WHERE pedido_id = '${P1}';`,
        query: `SELECT (SELECT count(*) FROM public.exclusao_conta_reivindicar(20)) AS n`,
    },
    reivindicar_limite: {
        setup: `${seed(null)} SELECT pg_temp.pedido(gen_random_uuid(), gen_random_uuid(), 'iniciada', interval '5 minutes') FROM generate_series(1, 5);`,
        query: `SELECT (SELECT count(*) FROM public.exclusao_conta_reivindicar(3)) AS n,
                       pg_temp.try($q$SELECT * FROM public.exclusao_conta_reivindicar(0)$q$) AS zero,
                       pg_temp.try($q$SELECT * FROM public.exclusao_conta_reivindicar(101)$q$) AS grande`,
    },
    reivindicar_campos: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada', interval '3 minutes');`,
        query: `SELECT to_jsonb(x) AS r FROM public.exclusao_conta_reivindicar(20) x`,
    },
    reivindicar_service_role: comoService(
        `SELECT count(*) AS n FROM public.exclusao_conta_reivindicar(20)`,
        `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'iniciada', interval '3 minutes');`
    ),

    // ---- status ----
    status_conhecido: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'falhou_sem_efeito');`,
        query: `SELECT public.exclusao_conta_status('${P1}') AS r`,
    },
    status_com_desbanido: {
        setup: `${seed(null)} SELECT pg_temp.pedido('${P1}', '${A}', 'falhou_sem_efeito'); UPDATE public.exclusoes_conta SET desbanido_em = now() WHERE pedido_id = '${P1}';`,
        query: `SELECT (public.exclusao_conta_status('${P1}') ->> 'desbanido_em') IS NOT NULL AS tem`,
    },
    status_desconhecido: { setup: seed(null), query: `SELECT public.exclusao_conta_status('${P1}') IS NULL AS nulo` },

    // ---- expurgo do audit log ----
    expurgo_audit: {
        setup: `${seed(null)}
          INSERT INTO auth.audit_log_entries(created_at) SELECT now() - interval '7 months' FROM generate_series(1, 5);
          INSERT INTO auth.audit_log_entries(created_at) SELECT now() - interval '5 months' FROM generate_series(1, 2);
          ${cap("c1", "public.expurgar_auth_audit_log(3)")} ${cap("c2", "public.expurgar_auth_audit_log(100)")} ${cap("c3", "public.expurgar_auth_audit_log(100)")}`,
        query: `SELECT (SELECT v FROM c1) AS a, (SELECT v FROM c2) AS b, (SELECT v FROM c3) AS c,
                       (SELECT count(*) FROM auth.audit_log_entries) AS restam,
                       pg_temp.try($q$SELECT public.expurgar_auth_audit_log(0)$q$) AS zero`,
    },

    // ---- auxiliares ----
    somar: {
        setup: seed(null),
        query: `SELECT public._exclusao_somar('{"a":1,"b":2}', '{"b":3,"c":4,"d":"x"}') AS r, public._exclusao_somar(NULL, '{"a":1}') AS s, public._exclusao_somar(NULL, NULL) AS t`,
    },
    sujeito_hash: { setup: seed(null), query: `SELECT public._exclusao_sujeito('${A}') = encode(sha256(convert_to('${A}', 'UTF8')), 'hex') AS ok, length(public._exclusao_sujeito('${A}')) AS n` },
} satisfies Record<string, Job>;

let leitor: (nome: keyof typeof CENARIOS) => Resultado;
beforeAll(() => {
    leitor = rodarCenarios(MIGRATIONS, CENARIOS, PRELUDIO);
}, 600_000);

function linha(nome: keyof typeof CENARIOS): Record<string, any> {
    const r = leitor(nome);
    if (r.error !== undefined) throw new Error(`cenário ${nome} falhou: ${r.error}`);
    return r.rows[0];
}
/** Resultado de pg_temp.try: 'ok' ou 'SQLSTATE:mensagem'. */
const recusou = (texto: string, mensagem: string, estado?: string) => {
    expect(texto).toContain(mensagem);
    if (estado) expect(texto.startsWith(`${estado}:`)).toBe(true);
};

describe("privilégios e estrutura", () => {
    it("só as dez funções da API são executáveis por service_role; nada por PUBLIC/anon/authenticated; as internas por ninguém", () => {
        const r = linha("acls");
        expect(r.cliente).toBe(0);
        expect(r.api).toBe(10);
        expect(r.internas).toBe(0);
        expect(r.sem_definer).toBe(0);
        expect(r.dono_ou_path_errado).toBe(0);
        expect(r.rls).toBe(true);
    });

    it("service_role não tem nenhum privilégio de tabela em exclusoes_conta (INSERT/UPDATE/SELECT direto -> 42501)", () => {
        expect(linha("acls").privilegios_tabela).toBe(0);
        recusou(linha("service_insert_direto").r, "permission denied", "42501");
        recusou(linha("service_update_direto").r, "permission denied", "42501");
        recusou(linha("service_select_direto").r, "permission denied", "42501");
    });

    it("service_role não executa as auxiliares nem o expurgo; anon e authenticated não executam a API", () => {
        recusou(linha("service_auxiliar").r, "permission denied", "42501");
        recusou(linha("service_expurgo").r, "permission denied", "42501");
        recusou(linha("anon_executa").r, "permission denied", "42501");
        recusou(linha("authenticated_executa").r, "permission denied", "42501");
        expect(linha("service_executa_api").r.codigo).toBe("CRIADO");
    });

    it("as funções de estado são VOLATILE", () => {
        expect(linha("acls").volateis).toBe(15);
    });
});

describe("exclusao_conta_resumo", () => {
    it("sem bloqueio devolve só números e não altera nada", () => {
        const r = linha("resumo_normal").r;
        expect(r.bloqueio).toBeNull();
        expect(r.contagens).toMatchObject({ historicos: 2, notificacoes: 2, assinaturas_de_vaga: 2, chamados_de_suporte: 1 });
        for (const v of Object.values(r.contagens)) expect(typeof v).toBe("number");
        const s = linha("resumo_sem_alterar");
        expect(s.e).toMatchObject({ a_users: 1, tickets_a: 1, dados_users: 4 });
        expect(s.r.bloqueio).toBeNull();
    });

    it("admin -> CONTA_ADMIN", () => {
        expect(linha("resumo_admin").r.bloqueio).toBe("CONTA_ADMIN");
    });

    it("study presente sem a função de recusa -> ESTUDOS_SEM_SUPORTE_A_EXCLUSAO (falha fechado)", () => {
        expect(linha("resumo_study_sem_suporte").r.bloqueio).toBe("ESTUDOS_SEM_SUPORTE_A_EXCLUSAO");
    });

    it("study com a função: devolve o código de recusa, ou NULL", () => {
        expect(linha("resumo_study_recusa_moderador").r.bloqueio).toBe("MODERATOR_ERASURE_REQUIRES_MAINTAINER");
        expect(linha("resumo_study_recusa_editorial").r.bloqueio).toBe("EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER");
        expect(linha("resumo_study_ok").r.bloqueio).toBeNull();
    });
});

describe("exclusao_conta_iniciar", () => {
    it("cria o pedido (hash do sujeito, auth_id pendente, origem web) e é idempotente para o mesmo pedido", () => {
        const n = linha("iniciar_novo");
        expect(n.r).toEqual({ codigo: "CRIADO", status: "iniciada" });
        expect(n.linha).toEqual({ status: "iniciada", auth: A, hash: true, origem: "web", tentativas: 0 });
        const m = linha("iniciar_mesmo_pedido");
        expect(m.r).toEqual({ codigo: "EXISTENTE", status: "iniciada" });
        expect(m.n).toBe(1);
    });

    it("outro pedido ativo do mesmo sujeito -> PEDIDO_ATIVO com o pedido e o status (sem violar o índice único)", () => {
        const r = linha("iniciar_outro_pedido_ativo");
        expect(r.r).toEqual({ codigo: "PEDIDO_ATIVO", pedido_id: P1, status: "iniciada" });
        expect(r.n).toBe(1);
    });

    it("pedido_id de outro sujeito -> PEDIDO_INVALIDO; argumento nulo também", () => {
        const r = linha("iniciar_pedido_de_outro_sujeito");
        expect(r.r).toEqual({ codigo: "PEDIDO_INVALIDO" });
        expect(r.n).toBe(1);
        expect(linha("iniciar_argumento_nulo").r).toEqual({ codigo: "PEDIDO_INVALIDO" });
    });

    it("pedido encerrado (falhou_sem_efeito) -> EXISTENTE com o status; um pedido novo é aceito", () => {
        expect(linha("iniciar_pedido_encerrado").r).toEqual({ codigo: "EXISTENTE", status: "falhou_sem_efeito" });
        expect(linha("iniciar_apos_falha_novo_pedido").r.codigo).toBe("CRIADO");
    });

    it("no máximo 5 pedidos por sujeito em 24 h", () => {
        const l = linha("iniciar_limite_5_em_24h");
        expect(l.r).toEqual({ codigo: "LIMITE" });
        expect(l.n).toBe(5);
        expect(linha("iniciar_4_em_24h_passa").r.codigo).toBe("CRIADO");
        expect(linha("iniciar_limite_ignora_velhos").r.codigo).toBe("CRIADO");
    });
});

describe("precondições: pedido do mesmo auth_id em status permitido E usuário banido", () => {
    const naoAutorizado = (nome: keyof typeof CENARIOS, campos: string[] = ["lote", "final"]) => {
        const r = linha(nome);
        for (const c of campos) recusou(r[c], "EXCLUSAO_NAO_AUTORIZADA");
        return r;
    };

    it("sem pedido: lote e final recusam e nada é apagado", () => {
        const r = naoAutorizado("pre_sem_pedido");
        expect(r.e).toMatchObject({ a_users: 1, legado_exato: 1, tickets_a: 1, uso_a: 1, chat_a: 2, usage_a: 1 });
    });

    it("pedido iniciada com mais de 15 min: recusa e nada é apagado", () => {
        const r = naoAutorizado("pre_pedido_velho");
        expect(r.e).toMatchObject({ a_users: 1, tickets_a: 1 });
        expect(r.status).toBe("iniciada");
    });

    it("usuário não banido, ou com ban vencido: recusa e nada é apagado", () => {
        expect(naoAutorizado("pre_usuario_nao_banido").e).toMatchObject({ a_users: 1, tickets_a: 1, auth_a: 1 });
        naoAutorizado("pre_ban_vencido");
    });

    it("pedido de A não autoriza apagar B (outro auth_id), mesmo B banido", () => {
        const r = naoAutorizado("pre_outro_auth_id");
        expect(r.e).toMatchObject({ b_users: 1, tickets_b: 2, uso_b: 1 });
    });

    it("status fora do permitido: falhou/concluida recusam; dados_apagados não serve ao lote", () => {
        naoAutorizado("pre_status_falhou");
        naoAutorizado("pre_status_concluida");
        const r = linha("pre_lote_nao_aceita_dados_apagados");
        recusou(r.lote, "EXCLUSAO_NAO_AUTORIZADA");
        expect(r.final.startsWith("ok")).toBe(true);
    });

    it("argumentos nulos recusam", () => {
        naoAutorizado("pre_pedido_inexistente_nulo");
    });
});

describe("excluir_dados_estudo_lote", () => {
    it("sem study: grava `apagando` na mesma transação e devolve restante=false", () => {
        const r = linha("lote_sem_study");
        expect(r.r).toMatchObject({ restante: false });
        expect(r.linha).toEqual({ status: "apagando", apagando: true });
        expect(r.e).toMatchObject({ a_users: 1, tickets_a: 1 });
    });

    it("admin: recusa com CONTA_ADMIN ANTES de gravar `apagando` (a linha continua iniciada)", () => {
        const r = linha("lote_admin_recusa_antes_de_apagar");
        recusou(r.r, "CONTA_ADMIN");
        expect(r.status).toBe("iniciada");
        expect(r.e).toMatchObject({ a_users: 1 });
    });

    it("pedido já em `apagando` (sem limite de tempo) segue aceitando lotes", () => {
        const r = linha("lote_apagando_repete");
        expect(r.r.restante).toBe(false);
        expect(r.r2.restante).toBe(false);
        expect(r.status).toBe("apagando");
    });

    it("com study: chama study.apagar_lote_de_estudo e acumula as contagens de cada lote no registro", () => {
        const r = linha("lote_study_acumula_contagens");
        expect(r.r1).toMatchObject({ restante: true });
        expect(r.r2).toMatchObject({ restante: false });
        expect(r.contagens).toEqual({ learner_attempts: 6 });
        expect(r.status).toBe("apagando");
    });

    it("recusa do study (moderador/editorial) vem antes de apagar: status continua iniciada e o study não é chamado", () => {
        const r = linha("lote_study_recusa_antes_de_apagar");
        recusou(r.r, "MODERATOR_ERASURE_REQUIRES_MAINTAINER");
        expect(r.status).toBe("iniciada");
        expect(r.chamadas).toBe(0);
    });

    it("study sem a função de lote ou sem a de recusa: ESTUDOS_SEM_SUPORTE_A_EXCLUSAO, sem efeito", () => {
        for (const n of ["lote_study_sem_funcao_de_lote", "lote_study_sem_refusal"] as const) {
            const r = linha(n);
            recusou(r.r, "ESTUDOS_SEM_SUPORTE_A_EXCLUSAO");
            expect(r.status).toBe("iniciada");
        }
    });

    it("service_role consegue chamar (com o usuário banido)", () => {
        expect(linha("lote_como_service_role").r.restante).toBe(false);
    });
});

describe("excluir_dados_da_conta", () => {
    it("apaga tudo do titular e nada de outro usuário; a linha legada com email exato também", () => {
        const r = linha("final_apaga_tudo_do_titular");
        expect(r.antes).toMatchObject({
            a_users: 1, legado_exato: 1, legado_caixa: 1, b_users: 1, dados_users: 4, historicos: 4, notificacoes: 4, vagas: 4, prefs: 4,
            tickets_a: 1, tickets_b: 2, msgs: 2, reads_a: 2, reads_b: 1, usage_a: 1, usage_total: 3, uso_a: 1, uso_b: 1, conc_a: 1, conc_b: 1,
            saldo: 1, settings_a: 1, chat_a: 2, chat_b: 1, sess_a: 1, assigned_a: 1,
        });
        expect(r.depois).toMatchObject({
            a_users: 0, legado_exato: 0, legado_caixa: 1, b_users: 1, // caixa diferente e outro auth_id com o mesmo email: intocados
            dados_users: 2, historicos: 2, notificacoes: 2, vagas: 2, prefs: 2,
            tickets_a: 0, tickets_b: 2, reads_a: 0, reads_b: 1,
            usage_a: 0, usage_total: 3, // anonimizada, não apagada
            uso_a: 0, uso_b: 1, conc_a: 0, conc_b: 1, // concessão de B aprovada por A fica
            saldo: 1, // registro contábil retido
            settings_a: 0, chat_a: 0, chat_b: 1, sess_a: 0,
            assigned_a: 1, // SET NULL só quando o auth.users sai
        });
        expect(r.depois.msgs).toBe(1); // a resposta de ex-admin em chamado de B fica
        expect(r.depois.usage_excerpt).toBe(2); // 'pergunta de B' e 'antiga'; a de A perdeu o excerpt
        expect(r.linha).toMatchObject({ status: "dados_apagados", em: true, auth: A });
        expect(r.linha.contagens).toMatchObject({ users: 2, dados_users: 2, tickets: 1, ticket_reads: 2, darcy_uso_diario: 1, chat_items: 2 });
        expect(r.r).toMatchObject({ users: 2, tickets: 1 });
    });

    it("depois dela, DELETE FROM auth.users funciona (nenhuma FK restante) e os SET NULL agem; sem ela, o DELETE falha", () => {
        const r = linha("final_e_depois_delete_do_auth_users");
        expect(r.del).toBe("ok");
        expect(r.depois).toMatchObject({ auth_a: 0, assigned_a: 0 });
        expect(r.sem_atribuido).toBe(2); // tickets 2 (desvinculado do A) e 3, ambos de B (o 1 foi apagado)
        recusou(linha("final_sem_apagar_antes_o_delete_falha").del, "violates foreign key constraint", "23503");
    });

    it("chat com session_id uuid também é limpo; tabelas opcionais ausentes não quebram", () => {
        expect(linha("final_chat_uuid").depois).toMatchObject({ chat_a: 0, sess_a: 0, chat_b: 1 });
        expect(linha("final_sem_tabelas_opcionais").users_a).toBe(0);
    });

    it("admin: recusa com CONTA_ADMIN e nada é apagado", () => {
        const r = linha("final_admin_recusa");
        recusou(r.r, "CONTA_ADMIN");
        expect(r.e).toMatchObject({ a_users: 1, tickets_a: 1, uso_a: 1 });
    });

    it("é idempotente em `dados_apagados` e as contagens do registro somam (nunca zeram)", () => {
        const r = linha("final_idempotente_em_dados_apagados");
        expect(r.r1.users).toBe(2);
        expect(r.r2.users).toBe(0);
        expect(r.linha.status).toBe("dados_apagados");
        expect(r.linha.contagens.users).toBe(2);
        expect(r.linha.contagens.tickets).toBe(1);
    });

    it("em `arquivos_pendentes` pode ser reexecutada sem regredir o status", () => {
        const r = linha("final_em_arquivos_pendentes_nao_regride");
        expect(r.status).toBe("arquivos_pendentes");
    });

    it("a verificação final pega um ticket remanescente e uma tabela nova com FK qualquer, e desfaz tudo", () => {
        const a = linha("final_ticket_remanescente_e_pego");
        recusou(a.r, "EXCLUSAO_RESTOU_VINCULO public.tickets.created_by");
        expect(a.e).toMatchObject({ a_users: 1, tickets_a: 1, uso_a: 1 });
        const b = linha("final_tabela_nova_com_fk_e_pega");
        recusou(b.r, "EXCLUSAO_RESTOU_VINCULO public.zz_nova.u");
        expect(b.e).toMatchObject({ a_users: 1, tickets_a: 1, uso_a: 1 });
        recusou(linha("final_fk_set_null_fora_da_allowlist_e_pega").r, "EXCLUSAO_RESTOU_VINCULO public.zz_setnull.u");
    });

    it("tabelas achadas no preflight de produção: apaga ml_risco_scores, grade_montador e o chat (items, conversas, sessões) só do titular", () => {
        const r = linha("final_tabelas_de_producao");
        expect(r.antes).toMatchObject({ ml_a: 2, ml_total: 3, grade_total: 2, grade_b: 1, conv_a: 1, conv_b: 1, items_a: 2, items_b: 1, sess_a: 1, sess_b: 1 });
        expect(r.depois).toMatchObject({ ml_a: 0, ml_total: 1, grade_total: 1, grade_b: 1, conv_a: 0, conv_b: 1, items_a: 0, items_b: 1, sess_a: 0, sess_b: 1 });
        expect(r.r).toMatchObject({ ml_risco_scores: 2, grade_montador: 1, chat_items: 2, chat_conversas: 1, chat_sessions: 1 });
        expect(r.contagens).toMatchObject({ ml_risco_scores: 2, grade_montador: 1, chat_items: 2, chat_conversas: 1, chat_sessions: 1 });
        expect(r.e).toMatchObject({ a_users: 0, legado_exato: 0, b_users: 1 });
        expect(r.del).toBe("ok");
    });

    it("a verificação final percorre FKs para public.users e pega uma linha remanescente (ex.: ml_risco_scores), desfazendo tudo", () => {
        const r = linha("final_ml_risco_remanescente_e_pego");
        recusou(r.r, "EXCLUSAO_RESTOU_VINCULO public.zz_ml.id_user");
        expect(r.e).toMatchObject({ a_users: 1, legado_exato: 1, tickets_a: 1 });
        expect(r.zz).toBe(1);
    });

    it("a 2ª passagem apaga items, conversas e sessão de chat tardios de produção", () => {
        const r = linha("segunda_passagem_apaga_chat_de_producao");
        expect(r.r).toEqual({ mudou: true, status: "concluida" });
        expect(r.depois).toMatchObject({ conv_a: 0, items_a: 0, sess_a: 0, conv_b: 1, items_b: 1, sess_b: 1 });
        expect(r.contagens).toMatchObject({ chat_items: 1, chat_conversas: 1, chat_sessions: 1 });
    });

    it("FK CASCADE e FK de storage (allowlist) não bloqueiam", () => {
        expect(linha("final_fk_cascade_nao_e_pega").r.users).toBe(2);
        const s = linha("final_fk_storage_e_allowlist");
        expect(s.r.users).toBe(2);
        expect(s.objetos).toBe(1);
    });

    it("study presente sem a função final, ou com recusa: recusa sem apagar nada", () => {
        const a = linha("final_study_sem_funcao_recusa_sem_efeito");
        recusou(a.r, "ESTUDOS_SEM_SUPORTE_A_EXCLUSAO");
        expect(a.e).toMatchObject({ a_users: 1, tickets_a: 1 });
        expect(a.status).toBe("iniciada");
        const b = linha("final_study_recusa_sem_efeito");
        recusou(b.r, "EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER");
        expect(b.e).toMatchObject({ a_users: 1, tickets_a: 1 });
    });

    it("com study: chama o lote e a final do study e MESCLA (soma) as contagens de lote e da final", () => {
        const r = linha("final_study_mescla_contagens");
        expect(r.r).toMatchObject({ comments: 2, learner_attempts: 1, users: 2 });
        expect(r.contagens).toMatchObject({ learner_attempts: 7, comments: 2, users: 2, tickets: 1 });
        expect(r.chamadas).toEqual(["final", "lote", "lote"]);
    });

    it("service_role consegue chamar", () => {
        expect(linha("final_como_service_role").r.users).toBe(2);
    });
});

describe("marcar, desbanido, login_removido", () => {
    it("falhou_sem_efeito só se a linha ainda é iniciada; devolve {mudou,status}; trunca o erro; NÃO zera auth_id_pendente", () => {
        const r = linha("marcar_iniciada");
        expect(r.r).toEqual({ mudou: true, status: "falhou_sem_efeito" });
        expect(r.r2).toEqual({ mudou: false, status: "falhou_sem_efeito" });
        expect(r.linha).toEqual({ status: "falhou_sem_efeito", auth: A, erro: 80 });
        expect(linha("marcar_apagando_nao_muda").r).toEqual({ mudou: false, status: "apagando" });
        expect(linha("marcar_dados_apagados_nao_muda").r).toEqual({ mudou: false, status: "dados_apagados" });
    });

    it("arquivos_pendentes só a partir de dados_apagados", () => {
        const r = linha("marcar_arquivos_pendentes");
        expect(r.r).toEqual({ mudou: true, status: "arquivos_pendentes" });
        expect(r.r2).toEqual({ mudou: false, status: "arquivos_pendentes" });
        expect(r.linha).toEqual({ status: "arquivos_pendentes", erro: "storage" });
        expect(linha("marcar_arquivos_pendentes_so_de_dados_apagados").r).toEqual({ mudou: false, status: "apagando" });
    });

    it("status inválido -> STATUS_INVALIDO; pedido desconhecido -> NULL", () => {
        const r = linha("marcar_status_invalido");
        for (const c of ["a", "b", "c"]) recusou(r[c], "STATUS_INVALIDO");
        expect(linha("marcar_desconhecido").r).toBeNull();
    });

    it("desbanido grava desbanido_em e zera auth_id_pendente, só para falhou_sem_efeito", () => {
        expect(linha("desbanido_zera_o_id").linha).toEqual({ desbanido: true, auth: null });
        expect(linha("desbanido_so_de_falhou").linha).toEqual({ desbanido: false, auth: true });
    });

    it("login_removido: de dados_apagados ou arquivos_pendentes; mantém auth_id_pendente; idempotente; recusa antes dos dados", () => {
        const r = linha("login_removido_depois_dos_dados");
        expect(r.r).toEqual({ mudou: true, status: "login_removido" });
        expect(r.r2).toEqual({ mudou: false, status: "login_removido" });
        expect(r.linha).toEqual({ status: "login_removido", em: true, auth: true });
        expect(linha("login_removido_de_arquivos_pendentes").r.status).toBe("login_removido");
        const e = linha("login_removido_recusa_antes_dos_dados");
        recusou(e.a, "STATUS_INVALIDO");
        recusou(e.b, "PEDIDO_DESCONHECIDO");
    });
});

describe("2ª passagem", () => {
    it("limpa o resíduo das tabelas sem FK por auth_id_pendente, fecha o pedido e zera o id", () => {
        const r = linha("segunda_passagem_limpa_residuo");
        expect(r.r).toEqual({ mudou: true, status: "concluida" });
        expect(r.r2).toEqual({ mudou: false, status: "concluida" });
        expect(r.e).toMatchObject({ reads_a: 0, uso_a: 0, conc_a: 0, usage_a: 0, chat_a: 0, sess_a: 0 });
        expect(r.e.usage_total).toBe(4); // 3 do seed + a tardia, anonimizadas: as linhas ficam
        expect(r.linha).toEqual({ status: "concluida", auth: null, fim: true });
    });

    it("só age se o usuário não existe mais em auth.users; só em login_removido", () => {
        const r = linha("segunda_passagem_usuario_ainda_existe");
        recusou(r.r, "USUARIO_AINDA_EXISTE");
        expect(r.e).toMatchObject({ uso_a: 1 });
        expect(r.status).toBe("login_removido");
        const s = linha("segunda_passagem_status_errado");
        recusou(s.r, "STATUS_INVALIDO");
        recusou(s.desconhecido, "PEDIDO_DESCONHECIDO");
    });
});

describe("exclusao_conta_reivindicar", () => {
    it("só pedidos parados: iniciada > 2 min; ignora iniciada recente, concluida e falhou já desbanido", () => {
        expect(linha("reivindicar_filtra_idade_e_status").r).toEqual([P1]);
    });

    it("lease de 5 min: a segunda chamada não devolve o mesmo pedido; conta a tentativa; lease vencido volta", () => {
        const r = linha("reivindicar_lease_exclusivo");
        expect(r.primeira).toBe(1);
        expect(r.segunda).toBe(0);
        expect(r.tentativas).toBe(1);
        expect(r.lease).toBe(true);
        expect(linha("reivindicar_lease_vencido_volta").n).toBe(1);
    });

    it("cobre todos os status pendentes; com limite menor, login_removido (que pode não estar vencido) fica por último", () => {
        expect(linha("reivindicar_todos_os_status").r).toEqual(["apagando", "arquivos_pendentes", "falhou_sem_efeito", "login_removido"]);
        expect(linha("reivindicar_login_removido_por_ultimo").r).toEqual(["apagando", "arquivos_pendentes"]);
    });

    it("login_removido muito recente não é reivindicado; limite validado; devolve os campos que o backend lê", () => {
        expect(linha("reivindicar_login_removido_muito_novo_nao").n).toBe(0);
        const l = linha("reivindicar_limite");
        expect(l.n).toBe(3);
        recusou(l.zero, "LIMITE_INVALIDO");
        recusou(l.grande, "LIMITE_INVALIDO");
        const c = linha("reivindicar_campos").r;
        expect(Object.keys(c).sort()).toEqual(
            ["apagando_em", "auth_apagado_em", "auth_id_pendente", "dados_apagados_em", "desbanido_em", "pedido_id", "solicitado_em", "status"].sort()
        );
        expect(c).toMatchObject({ pedido_id: P1, status: "iniciada", auth_id_pendente: A });
    });

    it("service_role consegue chamar", () => {
        expect(linha("reivindicar_service_role").n).toBe(1);
    });
});

describe("exclusao_conta_status e expurgo", () => {
    it("devolve {status, desbanido_em} ou NULL para id desconhecido", () => {
        expect(linha("status_conhecido").r).toEqual({ status: "falhou_sem_efeito", desbanido_em: null });
        expect(linha("status_com_desbanido").tem).toBe(true);
        expect(linha("status_desconhecido").nulo).toBe(true);
    });

    it("expurgar_auth_audit_log apaga só o que passa de 6 meses, em lotes, e valida o limite", () => {
        const r = linha("expurgo_audit");
        expect([r.a, r.b, r.c]).toEqual([3, 2, 0]);
        expect(r.restam).toBe(2);
        recusou(r.zero, "LIMITE_INVALIDO");
    });
});

describe("auxiliares", () => {
    it("_exclusao_somar soma chave a chave, ignora o que não é número", () => {
        const r = linha("somar");
        expect(r.r).toEqual({ a: 1, b: 5, c: 4 });
        expect(r.s).toEqual({ a: 1 });
        expect(r.t).toEqual({});
    });

    it("o hash do sujeito é o sha256 do uuid em texto (o mesmo do backend: hashCurto)", () => {
        const r = linha("sujeito_hash");
        expect(r.ok).toBe(true);
        expect(r.n).toBe(64);
    });
});

describe("a própria migração", () => {
    it("é idempotente: aplicar de novo (com os default privileges do Supabase) não falha e mantém os privilégios", () => {
        const dupla = rodarCenarios(
            [...MIGRATIONS, "20261018_exclusao_conta.sql"],
            { acls: CENARIOS.acls },
            PRELUDIO
        )("acls");
        if (dupla.error !== undefined) throw new Error(dupla.error);
        expect(dupla.rows[0]).toMatchObject({ cliente: 0, api: 10, internas: 0, privilegios_tabela: 0 });
    }, 300_000);

    it("o bloco DO final recusa quando um papel de cliente ficaria com privilégio", () => {
        const texto = lerMigration("20261018_exclusao_conta.sql");
        const chk = texto.match(/DO \$chk\$[\s\S]*?\$chk\$;/)![0];
        const cen: Record<string, Job> = {
            ok: { query: `SELECT pg_temp.try($q$${chk}$q$) AS r`, setup: seed(null) },
            tabela_service: { setup: `${seed(null)} GRANT SELECT ON public.exclusoes_conta TO service_role;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            tabela_anon: { setup: `${seed(null)} GRANT INSERT ON public.exclusoes_conta TO anon;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            funcao_anon: { setup: `${seed(null)} GRANT EXECUTE ON FUNCTION public.exclusao_conta_status(uuid) TO anon;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            funcao_public: { setup: `${seed(null)} GRANT EXECUTE ON FUNCTION public.exclusao_conta_status(uuid) TO PUBLIC;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            interna_service: { setup: `${seed(null)} GRANT EXECUTE ON FUNCTION public._exclusao_pre(uuid, uuid, boolean) TO service_role;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            expurgo_service: { setup: `${seed(null)} GRANT EXECUTE ON FUNCTION public.expurgar_auth_audit_log(integer) TO service_role;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
            api_sem_service: { setup: `${seed(null)} REVOKE EXECUTE ON FUNCTION public.exclusao_conta_status(uuid) FROM service_role;`, query: `SELECT pg_temp.try($q$${chk}$q$) AS r` },
        };
        const v = rodarCenarios(MIGRATIONS, cen, PRELUDIO);
        const r = (n: string) => (v(n) as { rows: Record<string, any>[] }).rows[0].r as string;
        expect(r("ok")).toBe("ok");
        recusou(r("tabela_service"), "EXCLUSAO_ACL_TABELA service_role SELECT");
        recusou(r("tabela_anon"), "EXCLUSAO_ACL_TABELA anon INSERT");
        recusou(r("funcao_anon"), "EXCLUSAO_ACL_FUNCAO_CLIENTE");
        recusou(r("funcao_public"), "EXCLUSAO_ACL_FUNCAO_CLIENTE");
        recusou(r("interna_service"), "EXCLUSAO_ACL_FUNCAO_INTERNA");
        recusou(r("expurgo_service"), "EXCLUSAO_ACL_FUNCAO_INTERNA");
        recusou(r("api_sem_service"), "EXCLUSAO_ACL_FUNCAO_API_SEM_SERVICE_ROLE");
    }, 300_000);

    it("texto: LF, REVOKE da tabela, e todo DELETE/UPDATE dos corpos tem WHERE (pg-safeupdate)", () => {
        const texto = lerMigration("20261018_exclusao_conta.sql");
        expect(texto).not.toMatch(/\r/);
        expect(texto).toMatch(/REVOKE ALL ON public\.exclusoes_conta FROM PUBLIC, anon, authenticated, service_role;/);
        const corpos = texto.split("$fn$").filter((_, i) => i % 2 === 1);
        expect(corpos.length).toBeGreaterThan(15);
        for (const c of corpos) {
            for (const stmt of c.split(";")) {
                if (/^\s*(DELETE FROM|UPDATE)\s/i.test(stmt)) expect(stmt).toMatch(/\bWHERE\b/i);
            }
        }
        for (const dyn of texto.match(/EXECUTE '(DELETE|UPDATE)[^']*'/g) ?? []) expect(dyn).toMatch(/WHERE/);
        expect(texto).toMatch(/^BEGIN;$/m);
        expect(texto.trimEnd().endsWith("COMMIT;")).toBe(true);
    });
});
