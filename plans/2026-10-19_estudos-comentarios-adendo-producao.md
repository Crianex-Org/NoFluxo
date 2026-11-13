# Adendo de produção ao plano de comentários (v3.1 → v3.2)

Data: 2026-10-19. Complementa `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (v3.1, revisado e
verificado). **Tudo o que este adendo não muda continua valendo como está no plano.** Onde houver conflito,
este adendo vence. Estado: **v2.1 — revisado (2 rodadas, SQL executado em PG 15.8 descartável); pronto para implementar**.

Evidência: **[prod-RO]** = consulta somente leitura (`BEGIN READ ONLY`, `default_transaction_read_only=on`)
no banco hospedado `lijmhbstgdinsukovyfl`, em 2026-10-19, autorizada pelo mantenedor; **[lido]** = li o
arquivo no checkout; **[inferido]** = proposta.

## 0. Por que este adendo existe

O plano v3.1 partiu de três premissas que deixaram de valer depois que ele foi escrito e verificado:

1. "O schema `study` não está em produção." **Falso.** O ledger de produção tem `0001–0021, 0024, 0025,
   0026` (24 versões), `verify_chain('full')` = ok, `production_runtime.enabled = true`, 0 comentários; os
   sha256 das 24 fontes do checkout são idênticos aos do ledger [prod-RO]. As migrações 0024–0026 vieram
   da entrega de Cálculo 1 (`docs/nofluxo-dos-estudos/CALCULO1-PRODUCAO.md`) [lido].
2. "A API de estudos não está publicada." **Falso.** `https://no-fluxo-api-estudos.crianex.com` serve
   `features:["study","telemetry"]` com a role dedicada `study_learner` (0024) e o runtime
   `studies-production-http.ts`; comunidade, simulados e moderação **não** estão montados (o app recebe
   404 nos comentários) [lido: `CALCULO1-PRODUCAO.md`, `deployment-receipt.json`, `studies-production-http.ts:29`].
3. "A exclusão de dados do aluno não existe (BLOCKER-PROD-STUDY-01)." **Parcialmente falso.** A 0026 já
   apaga os dados de estudo num `BEFORE DELETE ON auth.users` (`study.erase_learner_on_auth_delete`), com o
   marcador transacional `study_private.user_erasure(xact = txid_current(), user_id)` lido pelo novo trigger
   `study._learner_ledger_immutable` [lido: `202610120026_study_learner_erasure.sql`; prod-RO: trigger presente].

Decisões do mantenedor nesta conversa (2026-10-19): **renumerar** (a migração deste plano passa a 0027 e a
de exclusão a 0028); **estender a 0026 dentro da 0027**; **servir os comentários e a moderação também na API
de produção**; o plano de exclusão terá um adendo próprio, revisado antes do SQL de `study`.

## 1. Numeração, bundle e ledger

- `202610120022_study_comment_safety.sql` → **`202610120027_study_comment_safety.sql`**. Toda referência
  a "0022" no plano lê-se "0027"; "0023" lê-se "0028". As decisões D7 (ordem comentários → exclusão) e o
  guard SECURITY DEFINER continuam.
- Inserir 0022/0023 **antes** de 0024 é impossível: o modo ledgered exige `have = want[1:cardinality(have)]`
  (`build_prod_apply.py:437`) e `migration_pending` exige o predecessor imediato [lido]. Com 0027, o
  predecessor é 0026, que está no ledger de produção.
- Bundle: 25 versões. Regenerar com `--prune-stale` remove `supabase/prod-apply/study_chain_5e2d19c6c4b2.psql`
  (o bundle que foi aplicado em produção) — **pede o OK do mantenedor**. O arquivo continua recuperável
  pelo git; o novo bundle reaplica as 24 versões como no-op (sha conferido) e aplica só a 0027.
- **Produção passa a ser incremental**: `psql -X "$PROD_DIRECT_URL" -f <bundle de 25>` (pelo mantenedor). Não
  existe mais "um bundle único com 0022+0023 aplicado do zero" (§7.1 do plano).
- `scratch_checks.sh`: as contagens de ledger passam de `"24"` para `"25"` (conferir os números atuais no
  arquivo; o plano citava `"21"`/`"22"`, já desatualizados). A tupla do REVOKE final em
  `test_build_prod_apply.py` ganha `0027` (a 0027 termina com
  `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;` + `COMMIT;`).
- **Adopt por prefixo** (§7.1 do plano, inalterado na regra): prefixo das fontes com comprimento ≥ caso B.
  As fontes agora são `…0021, 0024, 0025, 0026, 0027`, então `ADOPT_PROBES` precisa de entrada para **toda**
  versão > 0021 presente nas fontes (o build falha se faltar):
  - `202610120024`: `to_regclass('study.production_runtime') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_roles WHERE rolname='study_learner')`;
  - `202610120025`: `to_regclass('study.university_review_items') IS NOT NULL AND to_regprocedure('study.university_release_is_reviewed(uuid)') IS NOT NULL`;
  - `202610120026`: `to_regclass('study_private.user_erasure') IS NOT NULL AND to_regprocedure('study.erase_learner_on_auth_delete()') IS NOT NULL`;
  - `202610120027`: as do plano (`comment_blocks`, `comment_block_actions`, `_comment_update_guard()`) mais
    `to_regprocedure('study.comment_report(uuid,uuid,uuid,text)') IS NOT NULL`.
- **Impressão digital (correção 5 da v3.1).** Para versões > 0026, o builder extrai do arquivo-fonte o
  corpo (`$fn$…$fn$`) de `study._comment_update_guard` e de `study.erase_learner_on_auth_delete` e embute o
  `md5` esperado; o adopt compara com `md5(prosrc)`; divergência → `STUDY_ADOPT_FINGERPRINT_MISMATCH
  (recrie o banco local)`. Para 0024–0026, só as sondas (já estão em produção; não há rascunho a temer).
- `REQUIRED_OBJECTS["202610120027"]`: os objetos do plano + as funções de §3.2 abaixo + as policies
  `study_learner` de §3.1 (por nome, em `pg_policies`).
- Banco local: hoje `0001–0018`, sem ledger [comando]. Caminho: adopt caso A (inalterado) e depois os blocos
  de arquivo aplicam 0019–0021, 0024–0027. A 0024 cria a role `study_learner` no banco local (sem LOGIN) e a
  tabela `production_runtime` **vazia** — não inserir linha `enabled=true` no banco compartilhado: o trigger
  `_production_publication_authority` passaria a recusar escrita editorial local.

## 2. 0027 estende a 0026 (exclusão do Auth continua funcionando)

Sem isto, depois da 0027, apagar no Auth um usuário que tenha comentário falha (o guard nega DELETE), e
apagar quem tenha bloqueio, contador, aceite ou suspensão falha com 23503 (as 7 FKs NO ACTION novas) — a 0026
não conhece essas tabelas [lido].

1. **Guard de comentários** (`study._comment_update_guard`, §4/§7 do plano) ganha, no topo, os ramos de
   exclusão, com `RETURN` próprio (lição r2-auth #5):
   - `DELETE` → `RETURN OLD` se `EXISTS (SELECT 1 FROM study_private.user_erasure e WHERE e.xact =
     txid_current() AND e.user_id = OLD.user_id)`;
   - `UPDATE` cuja única mudança é `parent_id → NULL` (`to_jsonb(NEW) - 'parent_id' = to_jsonb(OLD) -
     'parent_id'`) → `RETURN NEW` se o dono do **pai** tem o marcador nesta transação.
   - O resto do corpo é o da v3.1 verbatim. Mesmo marcador e mesma função de xact que a 0026 usa
     (`txid_current()`), para não existirem dois mecanismos. O plano de exclusão (0028) reaproveita esse
     marcador em vez de criar `erasure_grants` (decisão a confirmar no adendo dele).
2. **`CREATE OR REPLACE FUNCTION study.erase_learner_on_auth_delete()`** na 0027 = corpo da 0026 com, na ordem:
   - logo depois da recusa editorial existente: `IF EXISTS (SELECT 1 FROM study.comment_suspensions WHERE
     actor_id = OLD.id OR lifted_by = OLD.id) THEN RAISE EXCEPTION
     'MODERATOR_ERASURE_REQUIRES_MAINTAINER'; END IF;` (FK NO ACTION; apagar suspensões feitas por um
     moderador soltaria os suspensos sem decisão humana);
   - as três travas da 0026 continuam (714007, 17, 812041) e o `FOR UPDATE` nos comentários do titular é
     acrescentado logo depois da trava 812041 (§5.2 passo 5a do plano de exclusão; prova de concorrência na
     verificação v3.1);
   - antes da seção de comentários: `DELETE comment_blocks WHERE blocker_id = OLD.id OR blocked_id = OLD.id`;
     `DELETE comment_block_actions WHERE user_id = OLD.id`; `DELETE community_terms_acceptances WHERE
     user_id = OLD.id`; `DELETE comment_suspensions WHERE user_id = OLD.id`;
   - os DELETEs de likes/reports/moderations/comments e o `UPDATE … parent_id = NULL` da 0026 ficam como
     estão (o guard agora aceita os dois pelo marcador). `comment_blocks.source_comment_id` e
     `comment_suspensions.source_comment_id` de terceiros são anulados pelo `ON DELETE SET NULL`.
   - Todo DELETE/UPDATE com `WHERE` (`safeupdate`).
3. `verify_chain('full')`, checagem condicional: **se** `study.erase_learner_on_auth_delete()` existir, o
   `prosrc` cita `comment_blocks`, `comment_block_actions`, `community_terms_acceptances` e
   `comment_suspensions` (`erasure_function_incomplete:<tabela>`); **se** `_comment_update_guard` existir,
   `prosecdef = true` e o `prosrc` cita `user_erasure`.
4. **Assert de CI** (correção 1 da v3.1, adaptado): toda tabela de `study` com FK para `auth.users` aparece no
   `prosrc` de `erase_learner_on_auth_delete` ou é uma das três de telemetria (CASCADE) ou
   `content_revisions`/`admin_actions` (tratadas por recusa/DELETE explícito na 0026). Pegaria uma 0029 que
   esqueça uma tabela.
5. Teste (SQL, em `scratch_checks`/`rehearse_pg15.sh`): com A tendo comentário `deleted_by_author`,
   comentário denunciado e `held`, resposta de B, bloqueio A→B e B→A, contadores dos dois, aceite, suspensão
   de A com `source_comment_id` e um bloqueio de C cuja origem é comentário de A: `DELETE FROM auth.users
   WHERE id = A` funciona; nada de B/C some; a resposta de B fica com `parent_id NULL`; o bloqueio de C fica
   com `source_comment_id NULL`; um moderador com suspensão emitida → `MODERATOR_ERASURE_REQUIRES_MAINTAINER`.
   Concorrência: curtida de B no comentário de A durante a exclusão espera e falha com 23503.

## 3. Servir comentários e moderação na API de produção

### 3.1 Modelo de acesso (`study_learner`, RLS)

A API de produção conecta como `study_learner` (sem BYPASSRLS) e grava o usuário em
`set_config('app.study_user', <sub do token>, true)` dentro da transação; `PRODUCTION_STUDY_TARGET.verify()`
recusa a requisição se a role tiver privilégio em tabela sem RLS ou EXECUTE em função fora de uma allowlist
[lido: `production.ts:16-31`]. Regra deste adendo: **escritas sobre linhas de outro usuário só por função
SECURITY DEFINER**; o resto por SQL direto com policy de dono. `app_user` abaixo =
`nullif(current_setting('app.study_user',true),'')::uuid` (mesma expressão da 0024).

| Tabela | Grant a `study_learner` | Policy (`TO study_learner`) |
|---|---|---|
| `comments` | SELECT, INSERT | SELECT `USING (status='visible' OR user_id=app_user)`; INSERT `WITH CHECK (user_id=app_user AND status='visible')`. **Sem UPDATE/DELETE** (o autor não pode reverter `hidden`; apagar é função) |
| `comment_likes` | SELECT, INSERT, DELETE | SELECT `USING (true)` (contagem agregada); INSERT/DELETE `user_id=app_user` |
| `comment_reports` | SELECT | SELECT `USING (user_id=app_user)` (predicado §2.3 e `hidden_by_you`); escrita só por `comment_report` |
| `comment_blocks` | SELECT, INSERT, DELETE | todas `blocker_id=app_user` |
| `comment_block_actions` | SELECT, INSERT, UPDATE, DELETE | todas `user_id=app_user` |
| `community_terms_acceptances` | SELECT, INSERT | `user_id=app_user` |
| `comment_suspensions` | SELECT | `user_id=app_user` (checagem `COMMENT_SUSPENDED`) |
| `comment_moderations` | — | — (só funções) |

- Policies por comando (`FOR SELECT`, `FOR INSERT`…), nomes `production_comment_*`, criadas na 0027.
- As colunas `user_id` de terceiros ficam visíveis para a role em comentários `visible` (necessário para
  derivar `blocked_id` e o `own`); a API continua não devolvendo identidade de autor.
- `comment()` com `event_id` de um comentário **de outro usuário** já `hidden`/`held`: a policy esconde a
  linha, o SELECT de replay não acha e o INSERT falha com 23505 em `comments_pkey` → o serviço converte em
  `EVENT_CONFLICT` (mesmo resultado de hoje).
- (Removido na v2.1: sem grants a `service_role` nas tabelas novas — API15.)

### 3.2 Funções SECURITY DEFINER (0027)

Todas: dono `postgres`, `SET search_path=''`, nomes qualificados, `VOLATILE`, usuário **lido de
`app.study_user`** (nunca parâmetro; `NULL` → `RAISE 'LOGIN_REQUIRED'`), todo DELETE/UPDATE com `WHERE`,
`REVOKE EXECUTE … FROM PUBLIC, anon, authenticated, service_role` e `GRANT EXECUTE … TO study_learner`
(local: o pool `postgres` também executa). Validação de entrada repetida no SQL (enum de motivo/status,
tamanho do `reason`).

| Função | Faz | Notas |
|---|---|---|
| `study.comment_report(p_comment, p_subject, p_item, p_reason) → jsonb` | §5.2 inteiro: `FOR UPDATE` na linha, recusa autor (`INVALID_OWN_COMMENT_TARGET`), exige `visible` (senão `NOT_FOUND`), upsert com upgrade de motivo, contagem pós-decisão sem autodenúncia nem suspensos, `held` + `auto_reports` | Devolve `{held_now, first_abuse_since_decision, pending, held}` para o alerta pós-COMMIT. O `commentsGate` e o predicado de visibilidade são checados no TS **antes**, na mesma transação. |
| `study.comment_delete_own(p_comment) → jsonb` | §4 passos 1–4 | `NOT_FOUND` para outro dono; replay idempotente |
| `study.comment_moderation_queue(p_state text) → jsonb` | §5.3 | exige moderador |
| `study.comment_moderate(p_comment, p_status) → jsonb` | §4 (`moderate()` sem 503 por corrida) | exige moderador; grava `source='moderator'`, `actor_id=app_user` |
| `study.comment_suspend_author(p_comment, p_reason) → jsonb` | §2.6, mesma ordem de travas | exige moderador; `SUSPENSION_ALREADY_ACTIVE` |
| `study.comment_suspensions() → jsonb` / `study.comment_lift_suspension(p_id) → jsonb` | §2.6 | exige moderador |
| `study.comment_moderation_housekeeping() → jsonb` | purga global de `comment_block_actions` (§8.4) e contagem de pendentes > 12 h (§5.5) | `pg_try_advisory_xact_lock(hashtextextended('moderation-housekeeping',812041))`; devolve `{ran, purged, pending_over_12h, oldest_hours}`; só contagens |
| `study._comment_moderator() → uuid` (privada) | `app_user` se `EXISTS public.admins WHERE auth_id=app_user AND role='superadmin'`, senão `RAISE 'SUPERADMIN_REQUIRED'` | EXECUTE revogado de todos; só chamada pelas outras. Resolve o pré-requisito §5.6 item 1 **sem** dar à role leitura de `public.admins` [prod-RO: hoje `has_table_privilege('study_learner','public.admins','SELECT') = false`] |

Os códigos de erro do SQL usam `RAISE EXCEPTION '<CODIGO>'` com ERRCODE `P0001`; o serviço TS mapeia a
mensagem para `EditorialError` (lista fechada de códigos conhecidos, como `errors.ts`).

### 3.3 Código

- `StudyCommunity` recebe `target: StudyRuntimeTarget` (padrão `LOCAL_STUDY_TARGET`), como `LearnerService`.
  `run()`: `BEGIN ISOLATION LEVEL READ COMMITTED` → `target.verify(c, user)` → `SET LOCAL lock_timeout='5s'`
  → `set_config('app.study_user', user, true)` (também no alvo local, para as funções) → `SET LOCAL
  study.environment='local'` **só** no alvo local → trava advisory do chamador.
- `content()` aceita o modo `university_review` quando `target.universityReviews` (mesma cláusula de
  `learner.ts:73`). Sem isso, todo item de Cálculo 1 daria `NOT_FOUND` nos comentários em produção.
- Comunidade passa a usar as funções de §3.2 para denúncia, apagar, moderação e housekeeping, nos dois alvos
  (um só caminho de código).
- `createProductionStudyApp`: monta **só** as rotas de comentários, comunidade (bloqueios, termos) e
  moderação de `createCommunityRouter` — simulados continuam fora (separar o router em
  `createCommentsRouter` + `createExamsRouter`, ou um filtro de rotas; o router local continua montando
  tudo). Atrás de `STUDY_COMMENTS_ENABLED=true`; com a flag desligada as rotas respondem 404 como hoje.
  `features` no `/health` ganha `comments` quando ligado.
- `production.ts` `verify()`: allowlist de `extra_function` ganha as 8 funções públicas de §3.2.
- Job horário `moderation-housekeeping` (§5.5) roda nos dois runtimes; no de produção, com `verify(c)` sem
  usuário; Telegram como no plano.
- `deploy_config.py` `studies-api`: `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` e `STUDY_COMMENTS_ENABLED` como
  chaves **opcionais** (conferir se `deploy_env_keys` aceita ausência; se não, campo novo de chaves
  opcionais). Segredos só no `.env` privado.
- Frontend: `PUBLIC_STUDIES_API_URL=https://no-fluxo-api-estudos.crianex.com` como build ARG do
  `k8s.frontend-svelte.Dockerfile`/`deploy.yml` (§5.6 item 2). CORS já permite `https://no-fluxo.crianex.com`
  [lido: `studies-production-http.ts:18`].

### 3.4 Ordem de rollout (evita derrubar a API em produção)

`verify()` roda em **toda** requisição e recusa EXECUTE fora da allowlist. Se a 0027 for aplicada antes do
código novo, a API atual passa a responder 503 em tudo (estudo inclusive). Ordem obrigatória:
1. Deploy da API com o código novo e `STUDY_COMMENTS_ENABLED=false` (a allowlist nova é superconjunto; com a
   0026 o `verify()` continua passando).
2. Mantenedor aplica o bundle de 25 versões (0027).
3. Smoke somente leitura + `/health`; liga `STUDY_COMMENTS_ENABLED=true`; teste da conta demo (§5.6 item 5).
Rollback: desligar a flag (as rotas voltam a 404); a 0027 fica (não há down migration em produção).

## 4. Testes (mudanças em relação a §8.3 do plano)

- O bloco "sob `SET ROLE service_role`" vira **"sob `SET ROLE study_learner`"** com
  `set_config('app.study_user', …, true)`, que é a role real de produção: listar, comentar, curtir,
  bloquear/desbloquear, denunciar até `held`, apagar, aceitar termos funcionam; o autor **não** consegue
  `UPDATE study.comments SET status='visible'` (42501); `SELECT` de comentário `hidden` alheio → 0 linhas;
  moderação sem superadmin → `SUPERADMIN_REQUIRED`; `service_role`/`anon`/`authenticated` não executam
  nenhuma função nova.
- `PRODUCTION_STUDY_TARGET.verify()` passa contra o banco local migrado (teste em transação revertida que
  insere a linha `production_runtime` e faz `SET ROLE study_learner`), e falha se uma função extra tiver
  EXECUTE para a role.
- `createProductionStudyApp` (Jest, Supertest, pool falso ou local): com a flag desligada, comentários 404;
  ligada, rotas de comentários e moderação montadas e simulados ainda 404; `/health` lista `comments`.
- Item de Cálculo 1 (`university_review`) aceita comentários no alvo de produção.
- Testes de §2 (exclusão via Auth) entram em `scratch_checks`/`rehearse_pg15.sh`.
- Adopt: scratch 0001–0021 sem ledger e 0001–0026 sem ledger adotados pelo bundle de 25; prefixo com
  rascunho divergente da 0027 → `STUDY_ADOPT_FINGERPRINT_MISMATCH`.

## 5. Fatos de produção registrados [prod-RO, 2026-10-19]

PG 15.8; `authenticator` `statement_timeout=8s, lock_timeout=8s, session_preload_libraries=safeupdate`;
`authenticated` 8 s; `anon` 3 s; `study_learner` sem configuração própria (o pool da API usa 30 s); 0 FKs de
`storage` para `auth.users`; FKs para `auth.users`: auth 10, public 9, study 17; `pg_cron` instalado;
`postgres` tem DELETE em `auth.audit_log_entries` (106.991 linhas); `study_learner` não lê `public.admins`.
JWT expiry, backup/PITR, SMTP/OTP e a conta-sentinela continuam pendentes (plano de exclusão §11).

## 6. Fora deste adendo

Simulados na API de produção; o adendo do plano de exclusão (0028); executar o deploy ou aplicar o bundle
(mantenedor).

## Revisão (adendo v2) — achado → resolução (vence o texto acima)

Revisores (2026-10-19): **SQL** = crítico SQL/RLS/ledger (executou uma 0027 de rascunho num
`supabase/postgres:15.8.1.135` descartável sobre `prodlike_fixture.sql` + bundle `5e2d`); **API** = crítico
API/app/lojas/cruzado (simulou express + express-rate-limit 8.7.0; rodou os testes existentes).

| # | Sev. | Achado | Resolução |
|---|---|---|---|
| SQL1/API1 | BLOCKER | A allowlist de `verify()` usa literais `'…'::regprocedure`: com o banco em 0026, a função nova não existe e o cast falha em toda requisição (crash-loop, 503). `to_regprocedure` com NULL no array faria `<> ALL` virar NULL e **desligaria** a checagem [executado] | A allowlist vira texto: `p.oid::regprocedure::text <> ALL($1::text[])`, com a lista em TS. Teste (estender `scripts/studies/check_production_runtime_db.cjs` + Jest) roda o `verify()` novo contra scratch em 0026 **e** em 0027, e prova que uma função extra com EXECUTE ainda é recusada. §3.4 ganha: "nunca voltar a imagem para um build anterior à allowlist da 0027 depois de aplicar a 0027; o rollback é a flag" |
| SQL2 | MAJOR | A checagem condicional "se `erase_learner_on_auth_delete` existe, cita as tabelas novas" dispara num prefixo 0001–0026 (a função existe desde a 0026) e quebra o adopt; em prod, se a 0027 falhar depois do prelúdio, `verify_chain('full')` fica falhando e bloqueia `import_content_bundle` | Âncora em objeto da 0027: `IF to_regclass('study.comment_blocks') IS NOT NULL THEN` (checa corpo do erase e do guard). Checa também `prosecdef` e `proconfig` com `search_path=` da função de erase (o `CREATE OR REPLACE` precisa repetir `SECURITY DEFINER SET search_path=''`) |
| SQL3/API4 | MAJOR | `comment_moderation_housekeeping()` exige `app.study_user` e o job roda sem usuário → `LOGIN_REQUIRED` toda hora; antes da 0027 a função nem existe | Exceção explícita: housekeeping não lê usuário (só contagens e a purga com `WHERE`). O job só roda com `STUDY_COMMENTS_ENABLED=true` **e** a função presente. Teste sob `study_learner` com `app.study_user=''` |
| SQL4/API6 | MAJOR | Apagar um moderador pelo Auth apaga as decisões `source='moderator'` dele (0026 apaga `comment_moderations WHERE actor_id=…`) [executado]: perde-se a trilha e o `last_decision`, e denúncias antigas voltam a contar; contradiz §9 do plano e D7 da exclusão | O erase da 0027 **recusa** com `MODERATOR_ERASURE_REQUIRES_MAINTAINER` se existir `comment_moderations` com `actor_id=OLD.id AND source IN ('moderator','suspension')` ou `comment_suspensions` com `actor_id`/`lifted_by`=OLD.id; o DELETE de moderações fica `comment_id IN (comentários do titular) OR (actor_id=OLD.id AND source='author')`. `admin_actions`: a 0027 **recusa** (`EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER`) em vez de apagar, como `content_revisions` (mesma regra de responsabilização de D7); [prod-RO] a API de produção não monta admin, então não há linhas a perder. Invariante para o adendo da 0028: as recusas do lote 1 da RPC ⊇ as recusas do trigger (teste) |
| API8 | MAJOR | Marcador: a 0026 faz `INSERT` simples e `DELETE` no fim; se a 0028 inserir o mesmo marcador antes de `DELETE FROM auth.users` na mesma transação → 23505, ou o trigger apaga o marcador do chamador | No erase da 0027: `INSERT … ON CONFLICT DO NOTHING RETURNING` e o `DELETE` do marcador só se este trigger o inseriu |
| API2 | MAJOR | Montar comunidade e aprendiz sob `/studies`, cada um com `router.use(auth)`, chama `getUser` 2× e conta 2× no limitador (quota efetiva ~60/min) [simulado] | Autenticação uma vez: `app.use('/studies', auth)` e routers sem auth própria (parâmetro opcional; o local também passa a autenticar uma vez). Teste: uma chamada de auth e uma contagem por requisição |
| API3 | MAJOR | Com a flag desligada o app mostra "Não foi possível carregar" — o revisor da loja veria UGC quebrado | `GET /studies/community/status` (autenticado, sempre montado) → `{comments:boolean, rules_version}`; com a flag desligada as rotas de comentário respondem 404 `COMMENTS_DISABLED`. O app consulta o status (sem cache persistente) e **esconde** os botões "Comentários" e a seção Comunidade quando `comments=false` ou em erro. Entra no escopo Flutter e nos testes |
| API5 | MAJOR | Flag ligada sem `TELEGRAM_*` → alerta obrigatório (D5) some em silêncio | Startup recusa `STUDY_COMMENTS_ENABLED=true` sem `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`; `/health` expõe só `moderation_alerts:true|false`. `deploy_env_optional_keys` (já existe, `deploy_config.py:51`) recebe as três chaves |
| SQL5 | MINOR | Deadlock (40P01) suspensão × exclusão pelo Auth (advisory do alvo × trava da linha de `auth.users`) [executado] | Serviço mapeia 40P01 → `COMMENT_BUSY` (além de 55P03); runbook: um `deleteUser` que falhe com deadlock pode ser repetido; caso no teste de concorrência |
| SQL6/API9 | MINOR | Teste de §2 item 5 esperava o bloqueio de C com `source_comment_id NULL` — impossível (`blocked_id` = autor = A, a linha é apagada); likes/reports de B **sobre** A também somem | Asserções reescritas: o bloqueio C→A some; likes/reports de B nos comentários de A somem; o resto de B/C fica |
| SQL7/API7 | MINOR | Impressão digital quebra com a 0028 (que redefine as funções) | md5 esperado = corpo da **maior versão ≤ fim do prefixo** que define a função; arquivos LF (teste) |
| SQL8 | MINOR | Sondas: `pg_roles` é global ao cluster; 0026 sem sonda de trigger | 0024: só a tabela pesa; 0026: também `EXISTS pg_trigger tgname='study_erase_learner_before_auth_delete'` |
| SQL9 | MINOR | Razão errada em §1 (em prod `migration_pending` não bloquearia) | Texto: o que impede 0022/0023 é o modo ledgered local (`have = want[1:n]`) e a adaptação à 0026; renumerar continua certo |
| SQL10 | MINOR | `postgres` não pode `SET ROLE study_learner` (42501) [executado] | Testes rodam como `supabase_admin` ou, em scratch, `ALTER ROLE study_learner LOGIN` como em `check_production_runtime_db.cjs` (estender esse script) |
| SQL11 | MINOR | `comment_likes USING(true)` expõe likes de comentários ocultos; `app.study_user` é confiável só porque a API é o único principal | Policy: `user_id=app_user OR EXISTS (SELECT 1 FROM study.comments m WHERE m.id=comment_id)` (RLS aninhada em `comments`). Nota de modelo de confiança: quem injeta SQL na API pode trocar `app.study_user` (mesmo modelo da 0024) |
| SQL12 | NIT | `study.comment_suspensions()` homônima da tabela | `study.comment_active_suspensions()` |
| API10 | MINOR | `modes()` alimenta também a cobertura de simulados | `university_review` com `study.university_release_is_reviewed(release)` só em `content()` |
| API11 | MINOR | `PUBLIC_STUDIES_API_URL` e o painel em produção | `deploy_config.py` frontend `build_arg_static` + `ARG` no `k8s.frontend-svelte.Dockerfile`; `/admin/estudos` abre na aba Moderação e esconde/avisa as abas editoriais quando `/studies/admin/*` responde 404 |
| API12 | MINOR | `/health` anuncia `comments` só pela env | Startup recusa a flag se os objetos da 0027 não existirem; `/health` lista `comments` só com flag + objetos |
| API13 | MINOR | Dry-run de redeploy do `deploy_local.py` imprime env real; timer | Mascarar o dry-run como em `:500`; `clearInterval` + `unref()` do job no SIGTERM. Egress para `api.telegram.org`: conferir no primeiro deploy (mensagem de teste) |
| API14 | MINOR | Limitador externo 600/min é global (IP do proxy) | Registrado como risco; sem mudança agora; medir depois do lançamento |
| API15 | MINOR | `GRANT ALL TO service_role` nas tabelas novas é desnecessário | **Não** conceder a `service_role` (como a 0024 fez com escrita editorial). O backend local usa o pool `postgres` |
| API16 | MINOR | Trechos do plano-base invalidados | Corrigidos na implementação (docs + plano movido para `_implemented/`): §1 "sem role `study_*`"; §5.6 itens 1 e 3, §10, §11 Q2 (sem grant de `public.admins`; CORS de produção é lista fixa, já correta); §7 item 8; §7.1 "schema não existe em produção"; runbook §8.4 (sem simulado na API de produção; item demo = Cálculo 1 com o predicado `university_review`; recriação de A/B pelo Dashboard passa pelo trigger 0026/0027 até existir `/excluir-conta`); §9 (`user_erasure`/`txid_current`, decisão final no adendo da 0028); PRODUCAO-CONTEUDO 21→25, bundle 8ce1→novo |

**Para o adendo da 0028 (exclusão), registrado aqui:** (a) reaproveitar `study_private.user_erasure` ou
substituir guard + erase; (b) onde fica a finalidade "transferência de autoria"; (c) RPC e trigger do Auth como
uma ou duas funções, com o assert de cobertura de FKs por caminho; (d) o trigger roda dentro do `deleteUser`
do GoTrue: medir o `statement_timeout` de `supabase_auth_admin` (preflight RO) e o tempo de um aluno pesado;
(e) se os lotes ainda precisam de bypass próprio, dado `_learner_ledger_immutable`; (f) 0023 → 0028 e contagens.

## Verificação (adendo v2.1) — 2ª rodada

Verificador Opus (2026-10-19) executou as resoluções num `supabase/postgres:15.8.1.135` descartável (cadeia
`5e2d`, `postgres` não-superuser, `study_learner` com LOGIN em scratch). **Todas as linhas v2 fechadas**;
veredito "pronto para implementar" com os ajustes abaixo, que vencem a tabela v2:

- **N1 (MINOR, executado):** a allowlist em texto depende do `search_path`. Forma adotada, independente dele:
  `p.oid NOT IN (SELECT r FROM (SELECT to_regprocedure(x)::oid r FROM unnest($1::text[]) x) s WHERE r IS NOT NULL)`,
  com os nomes qualificados `study.*` em TS. Teste com `SET search_path=study,public` e com nome ausente.
- **N2 (NIT, executado):** `proconfig` guarda `{search_path=""}`; a checagem condicional usa
  `'search_path=""' = ANY(proconfig)`.
- **N3 (MINOR):** em vez de recusar o startup (derrubaria estudo e telemetria; `replicas=1`), **degradar**:
  com a flag ligada mas `TELEGRAM_*` ausente ou objetos da 0027 ausentes, a API sobe com comentários
  desligados, `/health` mostra `comments` ausente e `moderation_alerts:false` com motivo, e loga em destaque.
  D5 continua: não há comentário sem alerta.
- **N4 (NIT):** com `app.use('/studies', auth)`, retirar o `auth` explícito da montagem de telemetria; o teste
  "uma autenticação por requisição" cobre telemetria.
- **N5 (NIT):** o extrator da impressão digital aceita `$fn$…$fn$` e `$$…$$`; prefixos que terminam em
  0024–0026 são só-sonda.
- **N6 (NIT):** a extensão de `check_production_runtime_db.cjs` grava num arquivo de resultado próprio, sem
  sobrescrever `supabase/study-content/calculo1-unidade1-20261017/production/runtime-test-result.json`.
- Texto: apagar a última linha de §3.1 ("Grants da role antiga…"), contradita por API15. Preflight RO antes
  do apply: `SELECT count(*) FROM study.admin_actions` e `… FROM study.comment_moderations` (esperado 0; a
  ausência de linhas era inferência por código).

Estado: **v2.1 — revisado em 2 rodadas; pronto para implementar.**
