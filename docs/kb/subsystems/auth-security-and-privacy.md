---
id: SUB-security
aliases:
  - segurança autenticação JWT RLS privacidade
  - auth service role quotas anonymous
title: Authentication, security, and privacy boundaries
status: source-reviewed
last_verified: 2026-10-08
owns:
  - SECURITY.md
  - .gitleaks.toml
  - .gitignore
watches:
  - nofluxo_estudos/**
  - scripts/studies/**
  - docs/nofluxo-dos-estudos/**
  - .claude/settings.json
  - .claude/skills/**
  - docs/marca-e-posicionamento.md
  - frontend/**
  - backend/**
  - mcp_agent/**
  - supabase/**
related:
  - SUB-frontend
  - SUB-backend
  - SUB-ai
  - SUB-data
  - SUB-ops
---

# Authentication, security, and privacy boundaries

## Scope and evidence level

Scoped Studies review on 2026-11-04: theory publication replays real Claude API
reviews in `study.theory_reviews`, with topic/payload/request/response bindings.
The table and receipt writer deny learner, anon, authenticated and service-role
access; an offline postgres operator publishes the exact sealed package. The
native-authoring journal reserves all concurrent calls against one explicit cap,
records usage before accepting content, and retains uncertain-delivery funds.
No local receipt or public write endpoint is introduced by this flow.

This document describes controls and data movement visible in the local source on
2026-10-07. `source-reviewed` means the cited implementations and relevant tests
were inspected; it does not assert that SQL migrations are applied, deployment
environment variables are safe, secrets are rotated, or a public service has
passed a penetration test. No `.env` values, live user records, or provider state
were read for this document.

## Identity and trust boundaries

| Boundary | Identity/control in source | Evidence |
| --- | --- | --- |
| Browser → Supabase Auth | Email/password, Google OAuth/PKCE, password recovery, session refresh | `frontend/src/lib/services/auth.service.ts`: `AuthService.signIn`, `signUp`, `exchangeCodeForSessionAndHandleCallback`, `verifyRecoveryToken`, `refreshSession` |
| Browser → Supabase tables/RPCs | Public browser client key plus session; user isolation depends on database policies/functions | `frontend/src/lib/supabase/client.ts`: `createSupabaseBrowserClient`; `frontend/src/lib/services/supabase-data.service.ts`: `saveFluxogramaData`; `supabase/migrations/latest_init_from_export.sql`: `users_select_own`, `dados_users_*_own` |
| Browser → Express user operations | Supabase token checked server-side, with application `User-ID` validated for appropriate handlers | `backend/src/utils.ts`: `Utils.getAuthenticatedUser`, `Utils.checkAuthorization` |
| Express → Supabase | Shared service-role client; application authorization must precede user-specific queries/writes | `backend/src/supabase_wrapper.ts`: `SupabaseWrapper.init` |
| Express → guarded paid chat/recommendation paths | Login, route-specific IP limiter, cached daily cost check, atomic daily question reservation | `backend/src/config/rate_limit.ts`: `ROTAS_IA_PAGA`; `backend/src/utils/ia_acesso.ts`: `exigirLoginIA`, `reservarPerguntaIA` |
| Express → Python Darcy | Shared `X-API-Key`; Python endpoints validate with constant-time comparison | `backend/src/services/sabia.service.ts`: `SabiaService.buildHeaders`; `mcp_agent/api_producao.py`: `verificar_api_key` |
| Python → Supabase/providers | Service-role Supabase client, Google embedding client, Maritaca OpenAI-compatible client | `mcp_agent/api_producao.py`: global client initialization |

The backend's service-role connection and browser RLS protections are different
boundaries. A policy protecting direct browser access does not authorize an
Express handler: that handler must independently bind operations to the verified
user. Conversely, frontend route guards control navigation, while database RLS
and authenticated backend handlers control data access.

## Frontend navigation and session state

`frontend/src/hooks.server.ts` is deliberately empty. The static SPA runs its
guards in the browser. The effective public-route classifier is
`frontend/src/lib/guards/authGuard.ts:isPublicRoute`: it includes the exact landing,
login, signup, recovery, callback, terms, privacy, accessibility, and introduction
routes, plus `/fluxogramas`, `/disciplinas`, and `/meu-fluxograma` and their nested
paths. `frontend/src/lib/config/routes.ts` still labels the last three as protected
and exposes a separate `requiresAuth`; those constants should not be mistaken for
the effective classifier used by the guards.

The protected route group's `frontend/src/routes/(protected)/+layout.ts:load`
calls `guardProtectedRoute` before page mount. It waits for
`AuthService.ensureSessionBootstrapped`, checks authenticated session validity,
then applies `decideProtectedRouteAccess`. Anonymous mode can enter routes such
as `/assistente`; `/upload-historico` (history import, #469), `/plano-formatura`,
`/simulador-ira`, `/suporte`, and `/admin` require a real authenticated user. Access to the assistant screen does
not grant paid model access: the backend requires login for those requests.

Admin navigation maps `/admin/tickets` to `tickets`, `/admin/configuracoes` to
`settings`, and the remaining `/admin` area to `dashboard` using
`requiredAdminScope`; `hasAdminScope` allows a superadmin in every scope.
`AuthService.enrichWithAdmin` reads `get_my_admin` and falls back to non-admin on
error. The older `checkAuth` helper has an early anonymous allow; the stronger
protected-layout decision must therefore be retained when interpreting admin
navigation. `frontend/src/lib/guards/authGuard.test.ts` specifically covers
anonymous admin denial and scope decisions.

`frontend/src/lib/stores/auth.ts:getInitialState` hydrates `nofluxo_user` from
localStorage only when it has a positive numeric user ID and an email-like value.
That record contains the user model, including a token when populated, academic
state, and admin fields; hydration alone is not token verification.
`checkSessionStillValid` consults Supabase session expiry before allowing an
authenticated guarded route. Browser Supabase cookies use `SameSite=Lax`, `/`, a
seven-day default lifetime, and `Secure` on HTTPS; they are written through
`document.cookie` by `frontend/src/lib/supabase/client.ts:criarCliente`.

## Backend authorization and development impersonation

`Utils.getAuthenticatedUser` validates the supplied token through Supabase
`auth.getUser`. `Utils.checkAuthorization` additionally requires `User-ID`, looks
up `users.id_user`, and compares its email to the authenticated token's email.
This is email-based application-user binding in this helper, rather than an
`auth_id` comparison. The user-profile routes in
`backend/src/controllers/users_controller.ts` use verified token identity:
`criarUsuario` derives email/auth ID from the token, and `get-user-by-email`
rejects a query email that differs from the authenticated user's email.

`backend/src/controllers/fluxograma_controller.ts` checks `checkAuthorization`
before `upload-dados-fluxograma` and `delete-fluxograma` manipulate `dados_users`.
`backend/src/controllers/PlanejamentoController.ts` also checks it for the
user-bound plan and grade-preference handlers. These are per-handler checks;
the Express bootstrap does not install a universal authentication middleware.
Public catalog/calculation handlers should therefore be assessed individually.

Local impersonation is explicitly gated twice: the browser's
`frontend/src/routes/dev/impersonar/+page.ts:load` rejects production/non-development
builds, while the backend requires both `NODE_ENV !== 'production'` and
`ALLOW_DEV_IMPERSONATE === 'true'`. The `X-Dev-Impersonate` email must match the
database row selected by `User-ID`. `usuarioDevImpersonado` additionally requires
that row's `auth_id` for paid IA identity. The frontend's developer session-validity
bypass does not by itself enable the backend bypass. Actual deployed environment
settings remain unknown.

`backend/src/controllers/chat_controller.ts:send` chooses the authenticated user's
UUID for its `SupabaseSession`, rather than accepting an arbitrary user session
ID. `backend/src/services/chat/supabase_session.ts` persists `chat_sessions` and
`chat_items` with the service-role client. The migrations named for these tables
in `docs/chatbot-orquestrador.md` are absent from the current tracked migration
set, and the export baseline does not include them; their live schema, grants,
RLS, and retention cannot be confirmed from that baseline.

## Request, cost, and service controls

`backend/src/index.ts` applies Helmet, the CORS allowlist, rate limits, then body
parsers before mounting the route registry. `buildCorsOptions` permits fixed
application/legacy domains, additive `ALLOWED_ORIGINS`, requests without Origin,
and localhost/127.0.0.1 on any port. Disallowed origins omit browser CORS headers;
CORS is not an authentication boundary. Credentials are disabled in this Express
CORS configuration. The allowed-header list includes `Authorization` and
`User-ID` but does not list `X-Dev-Impersonate`.

`resolveTrustProxy` defaults to one hop and is configurable with `TRUST_PROXY`.
The source defaults are 120 requests per minute per IP globally and 20 on paid
IA routes; `/` and `/health` skip the global limiter. These are in-process
`express-rate-limit` instances with no external shared store configured here.
The effective IP boundary depends on the deployed proxy topology.

`backend/src/config/body_limit.ts:applyBodyParsers` imposes a 1 MB default,
5 MB on the two fluxogram JSON endpoints, and 2 MB on plan generation/chat.
Parser errors return brief 413/400 JSON responses. Paid IA input validation and
quota code are separate from these byte limits. `backend/src/services/darcy_cota.service.ts`
defaults to 30 questions per user per Brasília day and R$15 in daily recorded IA
cost, configurable with `AI_COTA_DIARIA` and `AI_TETO_DIARIO_RS`.
`tetoGlobalAtingido` reads `darcy_custo_ia_hoje` through a process-local 60-second
cache and returns false when that cost RPC fails: the cost check fails open.
It checks accumulated recorded spend, not an atomic reservation of future model
cost, so the configured value is not proof of a hard financial ceiling.
`reservarPerguntaIA` returns 503 when the cached daily cost reaches the threshold
or the atomic user-question reservation fails; the latter fails closed. It returns
429 for exhausted daily user quota. Its refund callback is idempotent. Failure
refunds and disconnect semantics depend on controller call placement; the stream
cases are covered in `backend/tests-ts/darcy-login-cota.test.ts`.

The control set does not encompass every paid provider operation.
`PlanejamentoController`'s authenticated `/planejamento/modulo-livre-sugestoes`
handler validates the user, theme, and curriculum, then calls
`backend/src/services/chat/actuators/modulo_livre_actuator.ts:sugerirModuloLivre`.
That calls `SabiaService.buscarMaterias`, which reaches Python `/buscar-materias`
and performs Gemini semantic embeddings. This handler does not reserve a daily
question or check the daily cost threshold, and its path is absent from
`ROTAS_IA_PAGA`; it receives the global IP limiter, not the tighter paid-route
limiter. It also does not create `executarComContextoIA` context: standalone
embedding usage can therefore be recorded without user/question attribution.
This is a verified source coverage boundary, not a claim about observed abuse
or deployed spend.

Python's `/buscar-materias`, `/recomendar`, and `/recomendar-stream` declare
`Depends(verificar_api_key)`. Missing configured server key produces 503, while
missing/mismatched request key produces 401. `/health` is intentionally public
and returns service/version/commit metadata; this is process health, not proof
that every downstream credential, database policy, or model call works. Python
CORS uses its own comma-separated `ALLOWED_ORIGINS`, localhost defaults,
credentials enabled, POST/GET, and unrestricted request-header names. It does not
share the Express allowlist automatically.

## Database authorization and unresolved source gaps

The baseline `supabase/migrations/latest_init_from_export.sql` contains own-user
RLS policies for `users`, `dados_users`, `historicos_usuarios`, notifications, and
vacancy subscriptions. Admin functions `get_my_admin`, `has_admin_scope`,
`is_superadmin`, and `is_ticket_admin` resolve the authenticated UUID against
`admins`. Dashboard metrics and settings functions check their respective
scopes, while ticket policies use owner-or-ticket-admin conditions.

`supabase/migrations/ticket_chat.sql` adds SELECT-only message policies and
authenticated RPC grants. `get_ticket_messages` and `ticket_add_message` enforce
ticket ownership or ticket-admin access; the latter checks content length,
resolved status, and a three-second author/ticket rate interval. The quota
migration `20260929_darcy_cota.sql` grants reservation/refund/state/cost RPCs to
`service_role`, while selected support/admin RPCs require authenticated callers
and check permissions internally. A `SECURITY DEFINER` function needs its own
permission check and appropriate EXECUTE grants; table RLS alone is insufficient.

The following are source gaps, not confirmed live vulnerability diagnoses:

| Gap | Evidence and limit |
| --- | --- |
| Vector catalog deliberately remains without RLS in the catalog patch | `20260928_rls_catalogo.sql` explicitly leaves `materias_vetorizadas` pending until ingestion jobs consistently require service-role keys; `backend/tests-ts/db/catalogo.pglite.test.ts` preserves and tests this exception. Live grants were not queried. |
| Grade preference table migration contains no RLS enable/policies | `supabase/migrations/preferencias_grade.sql` creates `preferencias_grade` with application user IDs; the backend checks users before its preference handlers. Direct database exposure still depends on live grants/schema. |
| Export is a snapshot, not applied-state proof | Baseline policies and subsequent SQL files do not establish what has been manually applied to Supabase. |
| Session schema is not reconstructible from tracked migration files | Runtime `SupabaseSession` names tables absent from the baseline and references historical migration names via the orchestrator document. |

## Academic data, chat content, logs, and deletion

The current upload path parses the PDF in-browser using
`frontend/src/lib/services/upload.service.ts:parsePdfLocally` and the PDF parser.
`validatePdfFile` in `frontend/src/lib/utils/fileValidation.ts` limits files to
10 MB, checks extension/MIME, and requires `%PDF-` within the first 1024 bytes.
`casarDisciplinas` strips `full_text` before sending the extracted JSON to the
Supabase RPC. Local PDF parsing does not mean all extracted data stays local.

`saveFluxogramaData` directly upserts the current academic state in `dados_users`
and, when metadata is supplied, inserts a snapshot in `historicos_usuarios`:
matrícula, course/curriculum, semester, IRA, weighted average, workload, suspensions,
and flowchart/progress information. A snapshot failure logs a warning after the
current-state save. `deleteFluxogramaData` deletes the current `dados_users` row;
this operation alone is not proof that academic history, chat items, tickets,
usage logs, backups, or an Auth account are deleted.

`SupabaseSession.addItems` stores complete agent input items. `logAiUsage` in
`backend/src/utils/ai_usage_logger.ts` records authenticated user/question IDs,
token counts, duration/success, and the first 120 characters of `requestExcerpt`.
The baseline restricts IA usage reads to dashboard admins. A backend job
(`backend/src/services/perguntas_temas.service.ts`) sends those excerpts to the
classification model in batches and stores only a theme per question in
`ai_pergunta_temas`; excerpts the model flags as carrying personal data are
overwritten in `ai_usage_log`. The flag is model output, not a guarantee that
every sensitive excerpt is caught. Python logs include
search terms and, on the non-stream recommendation path, the raw generated
response. User-controller logs include email/application user identifiers.
No evidence here establishes that every log sink redacts personal data.

`frontend/src/routes/privacidade/+page.svelte` contains statements about local/API
processing, necessary retention, user rights, and advertising cookies. Those are
published policy text in source, not an independently verified compliance or
provider-retention audit. `ticket_chat.sql` contains a dedicated message-retention
section; it should not be generalized into a retention policy for academic data,
all chat paths, or usage logs. The ticket schedules only install when `pg_cron`
exists: daily auto-resolution only of tickets in `aguardando_info` with
`updated_at` older than 14 days, and weekly
deletion of messages on tickets resolved more than six months ago. Applied
scheduling and actual deletions were not verified.

## Secret scanning and reporting guidance

`.gitleaks.toml` extends default detector rules and adds Supabase secret-key and
legacy service-role patterns. It allowlists generated/dependency files and public
publishable-key/placeholders. `.github/workflows/security_scan.yml` pins Gitleaks,
scans full Git history against a baseline on main pushes, daily schedule, and
manual dispatch, uses redacted reports, and writes selected finding metadata to
`security_scans`. New findings fail the job. A baseline suppresses known findings
for that check; it does not prove credential rotation, safe deployed secrets,
or absence of secrets outside the scanner's rules.

`SECURITY.md` now states that this checkout has no confirmed confidential reporting
channel. The unsupported private/draft-PR instructions and response timeline were
removed during cleanup; maintainers must confirm a confidential channel before
sensitive material is sent. No private GitHub feature is assumed enabled.
This KB pass did not execute that workflow, send reports, scan secret values,
or perform remediation.

## Verification map

Inspected tests include frontend `authGuard.test.ts`, `auth.service.test.ts`,
`assistente.service.auth.test.ts`, and `fileValidation.test.ts`; backend
`users_controller.test.ts`, `darcy-login-cota.test.ts`, `cors-origins.test.ts`,
`rate-limit.test.ts`, `body-limit.test.ts`, and the catalog/quota/dashboard/saldo
PGlite suites under `backend/tests-ts/db/`. Controller mocks validate application
decisions, and PGlite checks local SQL behavior; neither verifies live Supabase
configuration. No test run result is claimed by this document. The current Python
unit files exercise parsing and Sabiá utilities; a dedicated HTTP integration
suite proving API-key rejection on every Python endpoint was not found in this
source inspection. Full live authorization, retention, cross-user attack tests,
provider settings, and deployed proxy/IP behavior remain unverified.

## Publication-base recheck

The upstream `SobreNosSection.svelte` change only updates a team GitHub username.
It does not change the reviewed authentication or privacy contracts. No application
runtime change is introduced relative to the PR's current main base.


## Configuração compartilhada e analytics proposto — 08/10/2026

A configuração Claude compartilhada delimita Bash por comandos; deny precede allow.
Isso não é sandbox completo nem comprovação de bloqueio de todas as invocações
equivalentes. Skills não conferem autorização de deploy/SQL ou gasto remoto.
O novo material financeiro é local ignorado, sem credenciais ou nomes individuais
exportados à documentação compartilhada.

O Plano de Monitoramento v1.1 preserva HMAC como pseudonimização, estado de coorte
por 35 dias, finalidade operacional e autorização por escopo institucional futuro.
Limiar 20 + supressão complementar é proposta a testar, não prova de anonimização.
Telemetry best-effort não substitui ledger transacional para faturamento. Nenhum
controle novo de produção ou produto institucional foi implementado nesta revisão.


## Planejamento Nofluxo dos Estudos — 12/10/2026

O [plano do Nofluxo dos Estudos](../../nofluxo-dos-estudos/PLANO.md) exige estudar identidade externa à UnB, isolamento por usuário, cache por conta, escopos editoriais/admin, MCP somente local em desenvolvimento e telemetria compacta sem conteúdo pessoal. MathJax requer conteúdo sanitizado e ponte WebView limitada. Ranking aceito é de dungeon na fase 2, não de desempenho acadêmico. Contratos propostos; nenhuma autorização/runtime/RLS foi alterada.


### Rechecagem documental da base herdada em 12/10/2026

Reconciliação herdada da fonte CORS: `no-fluxo.com`/`www.no-fluxo.com` já não estão nas origens padrão; `ALLOWED_ORIGINS` ainda permite acréscimos. Os testes de origem foram alterados no upstream, mas não executados nesta etapa. A revisão não confirma registro/domínio servido nem compatibilidade das atualizações de dependências de `backend/package.json`/lockfile.


### Contratos confirmados do app em 12/10/2026

DEC-STUDY-002 confirma mesma conta NoFluxo, sem convidado, admin humano superadmin, analytics obrigatório com agregado e uso/erro por usuário e chave MCP independente de acesso ao repositório. Dados continuam limitados à finalidade/campos explicitados; publicação não dá acesso a alunos. Políticas propostas, sem grants/RLS alterados.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

A arquitetura detalha capabilities para biblioteca compartilhada, autoria scoped e revogação global de material, distintas de publish.question. Resources/leitura direta/recover/cursors reautorizam; projection editorial não vai para aluno. Stdio não protege segredo de runtime comprometido. Propostas, sem alteração de grants/RLS/configuração. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Contagem mínima usa material elegível/autorizado/adotado e exclui inválidos; piso20 e levantamento CGU não autorizam provider/SQL/produção. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

SQL novo concede schema privado somente a service_role confiável; roles de aluno não recebem conteúdo/solução. Publicações/filhos selados, recibos stale/CAS/idempotência e scoping de adoção testados. `local_structural` e GUC local não são gate seguro de publicação de produção; MCP capabilities, API validation e delivery antispoiler continuam pendentes. Helpers guardam Docker local, projeto/porta/image, sem URL remota. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

O ensaio autorizado enviou ao provider somente documentos/consultas editoriais, no corpus de 110 documentos/400 consultas; não usou dados de alunos nem SQL hosted. Credencial em arquivo ignorado, pertencente ao usuário e com modo 0600, lida apenas em runtime; vetores, recibos e ledger ficam privados, fora do Git. Transporte não segue redirects nem faz retry automático. A reserva cumulativa limita cada ledger de diretório a US$1, inclusive reruns; não constitui teto de gasto da conta inteira. Estado `delivery_unknown` impede reenvio silencioso.

Esta evidência sucede a etapa histórica sem provider apenas para o benchmark; não comprova segurança do futuro MCP, autorização de publicação ou validação por IA. Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

Credencial Google somente em `.env.local` ignorado, owned 0600 e lido em runtime; header de autenticação, HTTPS fixo e redirects recusados. Vetores/recibos ficam privados. Cap Gemini compartilhado de US$0,50 abrange modelos, diretórios e reruns; reserva de falhas é mantida. Custo combinado estimado/conservador US$0,03047125 e reserva acumulada US$0,05922945 não são fatura nem teto de toda a conta.

Falhas param o runner, sem retry automático. Resposta inválida e HTTP429 tiveram reconciliação manual específica sob autorização, preservando estado/hash disponível e custo conservador integral; primeira falha não reteve diagnóstico suficiente para atribuir causa. `started`/`delivery_unknown` continuam bloqueados; pacing compartilhado não modifica quota da conta. Somente material editorial, sem dados de alunos ou Supabase hosted. Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).

Compatibilidade do ambiente compartilhado: `embed_retrieval.load_key` seleciona somente Voyage quando `GOOGLE_API_KEY` também está presente, preservando modo 0600/propriedade/arquivo ignorado e recusando campos inesperados/duplicados. Três testes fake adicionais verificam a seleção e os guards; não houve chamadas novas ao provider Voyage.


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Contagens/busca mantêm capacidades/visibilidade e rechecagem SQL. Projeção editorial com respostas não vira delivery ao aluno; provider não recebe progresso/telemetria. Retenção individual e conflitos offline são N08/N13.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Escopos de chave preservam consumidores compartilhados; Claude não recebe dados de aluno nem chave de publicação. Erros individuais30/agregados180 aceitos; raw/demais dados/exclusão seguem abertos. Retenção ainda não aplicada.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Telegram destinatário/chat/setup depois, sem broadcast presumido ou dados individuais de aluno/soluções. Segredos no backend e notificações sem impacto de access. Não criou bot, mensagem ou automação.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Scope keys/reads/commit e sources/receipts são gates da primeira fatia. Dados/sync/exclusão e cache/spoiler são gates do piloto com alunos, sem alterar domínio nem expor dados ao MCP.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

Entry HTTP separado não carrega env hosted; privado .env.study-learner0600/ignorado, contas QA sintéticas apenas Auth local. Aplicativo recebe URL/chave anon públicas, nunca chave editorial/serviço/DB; material público não contém gabaritos. Identidade vem de JWT verificado; User-ID/body não concede acesso; sessões/histórico/filas e caches têm dono. Local_review só é entregue mediante opt-in/slug/marcador/enrollment local, sem promoção a semantic. Telemetria rejeita payload livre, impede replay/gaps e conserva somente counters limitados; RLS/grants não permitem cliente direto ao schema study. [Contrato/testes](../../nofluxo-dos-estudos/ALUNO-BACKEND-LOCAL.md) e [jornada](../../nofluxo-dos-estudos/JORNADA-LOCAL.md). Auditoria final/nativa e rotação de quatro senhas QA foram executadas e registradas na jornada; não há prova de produção.

## Fechamento da revisão Estudos —13/10/2026

JWT/localtarget/grants/escopos/epochs e ACKs foram revistos com negativas de acesso. Telemetria mandatory tem enums, retenção30/180 e cap8devices; comentários/reset/exclusão global continuam policy/implementação futura. Sem credenciais/provider no cliente e sem endpoint hosted autorizado. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

AdminJWT exige freshDBsuperadmin; conteúdo/editorial privado não é payload de aluno. Gate anti-spoiler e feedback só final errado, cache/queue por owner/epoch e devices tombstoned. Key de desenvolvimento não recebeu shared_write;24patches/taxonomia bloqueados de publicação por falta de autorização explícita. Analytics obrigatório compacto preserva retenção existente. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


## Estudos — ativação local autorizada em14/10/2026

Autorização explícita do mantenedor resolveu o gate anterior.25batches rebased e aprovados por revisão Sol fresh foram publicados somente no Supabase enrolled local:3900questões/196teorias,4096adoções,284nós/196contratos,195folhas com20/1. Taxonomia28 conserva17anteriores; chave temporária exclusiva/shared_write revogada imediatamente, chave regular inalterada. Auditoria READ ONLY preservou fingerprint original e verificou25receipts/jobs local_review/API0. Preset CGU170/5h real passou smoke de Auth/seleção/CAS/clear/score/aprendizagem final. Claude API e vetores incrementais do novo material permanecem pendentes. Registro atual: [ativação e limites](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md); artefatos em `supabase/study-content/cgu-activation-20261014/`. Status bloqueados anteriores são história datada. Sem hosted/push/merge/deploy.


Verificação complementar desta ativação:198regressões backend/20suítes e30capture regressions passaram; iOS/Android executaram o preset normal170/5h com offline/revision/clear/ACK/finish/result, aprovados por crítico de stills/motion sem bloqueios. O captor Android agora confere starttime de PID e trata somente zombie correspondente como encerrado sem sinal. Builds main normais sem defines QA restaurados, bytes privados conhecidos ausentes. Artefatos/limites e runs rejeitados em [registro de ativação](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md).


### Estudos: indexação scoped, label e polish —14/10/2026

[Registro da execução e design](../../nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md): indexSubject autoriza chave/subject/head e preserva cache/budget;2.132novos vetores/cobertura4.292, metadata-only root title sem invalidar conteúdos, pesquisa Appllama real e UI Flutter com tokens web.202regressões backend passaram; gates nativos do polish no registro. Sem Claude real ou estado hosted. Owner/consumidores desta área revisados junto da mudança.


### Guia ilustrado dos fluxos Estudos —14/10/2026

[PDF e fonte LaTeX](../../nofluxo-dos-estudos/guia-fluxos/README.md) documentam acesso, estudo, revisão, offline, simulado, comentários, autoria/admin/MCP, manutenção da árvore e telemetria. Capturas reais locais com dados sintéticos, origem e recortes registrados; telas históricas qualificadas e recursos pendentes separados. Documento de apresentação da implementação, sem mudança de runtime nem promoção a produção. Fonte e consumidores desta área conferidos no guia.


### Estudos: segunda revisão visual e movimento — 14/10/2026

[Relatório e evidências](../../nofluxo-dos-estudos/DESIGN-MOVIMENTO-20261014.md) registram a pesquisa Appllama e o polish Flutter: títulos sem duplicação, composição por tokens web, feedback semântico e transições nativas. 77 testes Flutter, 34 regressões do captor e seis jornadas locais aprovadas; builds normais reinstalados com auditoria de bytes privados. Esta atualização do owner/consumidores trata apresentação e testes; contratos de dados, Auth, telemetria, aprendizado e provedores permanecem os documentados. Não comprova deploy ou performance física.


### Estudos: logo do website e guia LaTeX revisado —14/10/2026

[Guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md): PDF de 28 páginas, capturas da segunda revisão e quadros/vídeos de navegação. Wordmark do frontend aplicado a Login/Conta com fonte local e cores dos tokens;79 testes Flutter e 36 regressões de captura aprovados. Corrida ps/proc ao encerrar o recorder Android corrigida com rechecagem limitada e proteção contra PID reutilizado. Builds normais reinstalados. Mudança de marca/apresentação e documentação, sem alteração dos contratos de aprendizado, Auth, editorial ou telemetria. Owner/consumidores revisados nesta superfície.


Refinamento de marca no [guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md),14/10/2026: NOFLX sem UNB; acesso com “dos Estudos”, sem repetir NoFluxo. Sete testes afetados/analyzer e jornadas motion-r11 nas duas plataformas aprovados; PDF e capturas atualizados. Owner/consumidores conferidos; mudança de apresentação local, sem novos contratos de dados ou estado hosted.


[Crítica visual independente dos Estudos](../../nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md),14/10/2026: três subagentes, pesquisa live Appllama e confronto com fonte/capturas. Hierarquia, estados e identidade ainda precisam refinamento; direção proposta, sem alteração de runtime ou contrato. Owner/consumidores revisados; testes técnicos anteriores não encerram aceitação estética.

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança. `/activity` só expõe dados do próprio JWT, `Cache-Control: private, no-store`; a visão de atividade diária (42 dias) fica em cache SQLite por owner e entra no escopo de reset de DEC-STUDY-008; não alimenta admin, analytics ou ranking. `.gitignore` passa a cobrir `/.env.study-*`. A porta 58433 é exceção explícita somente para `API_BASE_URL` local (loopback/HTTP, Auth continua 58421).

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: RLS, grants e bloqueios para produção — 16/10/2026

DEC-STUDY-014, [Runbook CGU em produção](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). Derivado da fonte (`…0019`, `…0020`, `…0021`, `build_prod_apply.py`); não demonstra estado hosted. A 0019 habilita RLS nas três tabelas de adoção que não tinham e em `public.admins` apenas se estiver sem RLS (no-op esperado em produção, a confirmar no preflight); `0019`, `0020` e `0021` terminam com `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated`; `import_content_bundle`, `verify_content_import` e `record_agent_validation` são revogadas também de `service_role`. `study_ops` é criado sem acesso para PUBLIC/anon/authenticated/service_role e `verify_chain('full')` falha se função de `study`/`study_ops` for executável por esses papéis ou se faltar RLS. O importador recusa `study.environment` definido, banco com `editorial_runtime` e bundle de ensaio/sintético fora de scratch (`study_ops.scratch_marker`, que nunca deve existir em produção). Conteúdo importado tem `created_by NULL`. Continuam abertos, sem mudança nesta etapa: BLOCKER-PROD-STUDY-01 (FKs `NO ACTION` para `auth.users` e `_deny_mutation` impedem excluir usuário com dados de estudo) e BLOCKER-PROD-STUDY-02 (`service_role` com `GRANT ALL` em `editorial_publication_modes`/`editorial_receipts`, sem guarda de banco para `semantic`, `study.environment` definível por qualquer sessão). A validação `agent_semantic` não é validação pela Claude API. Owner/consumidores revisados nesta mudança.


### Estudos: preferência de agrupamento — 17/10/2026

`StudyPrefs.courseGroup` reutiliza as preferências SQLite por owner e o reset/epoch de `StudyController` ao trocar conta. O filtro atua somente sobre o catálogo já autorizado recebido de `GET /studies/subjects` ou cache daquele owner; não altera entitlement, consulta do servidor, Auth ou grants. Tipos desconhecidos ficam visíveis em Outros percursos. A jornada nativa de agrupamento usa Auth/HTTP sintéticos e SQLite em memória, sem credencial ou escrita em serviço. [Contrato](../../../nofluxo_estudos/README.md#agrupamento-de-percursos-dec-study-015); isolamento A/B e retorno de seleção têm regressão executável. Revisão limitada à nova preferência e seus consumidores; não promove o drift independente de segurança/editorial a revisado.


### Estudos: piloto de Cálculo 1 — 17/10/2026

[Relatório do piloto](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md): leitura produtiva
restrita à ementa MAT0025; seis teorias e exatamente 30 questões do primeiro tópico
em `supabase/study-content/calculo1-unidade1-20261017/`. Verificações offline e revisão
independente executadas. Revisão 2 refez os mesmos 30 itens pelas quatro listas,
quatro imagens do teste e duas fotos da P1; guia geral v3.0 encaminha ao perfil
universitário, com prática deliberada, dificuldade matemática e adaptação ABCDE
explicitadas. Revisão 1 permanece histórica e não é retroaprovada. Sem escrita
em banco, indexação, API paga ou publicação. Scripts/pacote pertencem a data; consumidores
conferidos para parser/learner, leitor Flutter, fonte, segurança e operação.
Snapshot renovado só para os caminhos deste piloto; drift de trabalhos simultâneos
não é promovido a revisão ou aceitação.


### Estudos: unidade 1 de Cálculo 1 concluída — 18/10/2026

Atualiza o escopo do piloto acima: seis teorias e 180 questões (30 por tópico),
180 resoluções destinadas ao aluno e 720 refutações. [Relatório atual](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md).
Guias geral v3.1 e universitário exigem explicações completas. Revisão cega inicial
por tópico e releitura integral após correções têm hashes em `reviews/unit1/` do
pacote. Dois lotes offline encadeados respeitam o limite de 100 conteúdos (96+90).
Parser/learner/ACK e ausência de spoilers foram testados; leitor Flutter/MathJax
renderizado a 320/390 px, com contenção de fórmulas largas. Ementa deriva da consulta
readonly anterior. Sem nova consulta produtiva, SQL, importação, indexação, API paga
ou publicação. Data é dono; consumidores de parser, aluno, leitor, fonte, segurança
e operação foram conferidos. Snapshot só deste escopo; drift simultâneo permanece separado.


### Estudos: composição orientada ao estudo —14/10/2026

[Terceira revisão visual](../../nofluxo-dos-estudos/DESIGN-COMPOSICAO-20261014.md): arte original por tokens web, currículo antes de utilidades, teoria→prática→correção, progresso por IDs canônicos/release compatível, estados vazios e loading reconhecíveis. Owner/consumidores revisados; contratos de dados/Auth/ACK/domínio/analytics continuam os existentes. Evidência de simuladores e source/testes separada de publicação/produção; anterior406df2d21 publicada, revisão atual local. Gates e limites específicos no relatório/ledger.

### Estudos: guia visual edição 3 — 14/10/2026

[Guia PDF e LaTeX atuais](../../nofluxo-dos-estudos/guia-fluxos/README.md): somente a composição atual do Flutter, capturas nativas e quadros de navegação; administração/MCP por esquemas identificados. 28 páginas renderizadas e revisadas, fontes incorporadas e referências resolvidas. Owner e consumidores conferidos quanto à apresentação dos fluxos; esta edição não altera código, contratos, banco, permissões ou estado hosted. Evidências e limites em verification.json; checks do app reutilizados do ledger da composição atual.

### Estudos: provas anteriores e candidato editorial staged —14/10/2026

[Registro e pacote para revisão](../../nofluxo-dos-estudos/CGU-PROVAS-ANTERIORES-STAGED.md):35referências oficiais/gabaritos finais,57propostas (14revisões/43novas) em31tópicos, solves Sol e correções de redação/rating/família. Uma triagem heurística percorreu3.900questões; não se confunde com revisão semântica de todo o banco. Stage/preview/MCP local, chave restrita read/stage/official_import; estado publicado e budget preservados, Claude/API pendente. Owner e consumidores conferidos quanto aos contratos de fonte/família/objetivo, publicação, learning evidence e apresentação; nenhuma mudança runtime do app/backend ou hosted.


### Estudos: benchmark histórico e revisão integral staged — 14/10/2026

[Revisão integral e limites](../../nofluxo-dos-estudos/CGU-BENCHMARK-BANCO-STAGED.md): 46 âncoras oficiais verificadas, 3.900 decisões individuais com revisão final Sol, 3.763 propostas em 39 lotes staged/preview locais e 137 itens mantidos. 2.267 itens mudam enunciado ou alternativas; 94 propostas mudam só proveniência e preservam payload/evidência de aprendizagem. Rubrica por dimensão, objetivos e versões exatos; revisões conscientes das versões anteriores e histórico de rejeições explícitos. O painel intencional não demonstra frequência, holdout, calibração empírica ou fidelidade de prova completa. Banco publicado, budgets, receipts e heads preservados por auditoria READ ONLY; Claude/API pendente, sem hosted/push/deploy. O candidato anterior de 57 propostas permanece separado, com 14 sobreposições documentadas.

Consumidor conferido: chave local temporária restrita, segredo fora do Git, export de conteúdo sem dados de estudantes e proofs sem receipt. Scopes de stage não autorizam validação/publicação; claims fonte/Sol não promovidos a Claude.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): o consumidor SUB-security conferiu confinamento de manifests e artefatos, rejeição de symlinks nos pontos guardados, configuração privada e separação entre autorização de escopo e aprovação do candidato. A publicação local dos 38 lotes está verificada, com comparação global das oito tabelas antes/depois da cadeia e do subject antes/depois de cada lote. A falha inicial foi de leitura, sem publicação. Os helpers limitam ações a Auth/API loopback e identidades QA sintéticas; SQL é somente leitura, enquanto criação de sessões e respostas são escritas QA explícitas via API.

As provas before/after, modos e dois simulados pela API foram verificadas sem publicar JWTs, credenciais, respostas escolhidas ou textos de conteúdo. O preparo bruto privado de 2,2 MB permanece fora do repositório; a cópia durável contém resumo reduzido e hashes. Os modos fixam release e prova anterior, limitaram a execução a três sessões e 30 eventos e conferiram FSRS e retry idempotente. `verify_full_cgu.ts` exige execução explícita, recusa sobrescrever prova e não grava as escolhas controladas no artefato. A correção de cache rejeita sessão malformada, 401/403 e troca de conta como motivo de fallback offline, com 114 testes Flutter, 12 focados e analyzer sem issues.

Aprendizagem e comunidade/simulado passaram nas duas plataformas, com provas de offline e fronteira de conta e pareceres visuais independentes no escopo observado. A continuação fria Android preservou evento/corpo, owner, dispositivo, conteúdo e simulado; a continuação iOS passou com checkpoint original recuperado, sem novo prepare, sem resultado do driver original e sem alegar término explícito. A restauração normal passou, enquanto o parecer independente combinado concluiu 109 checks pass, sem bloqueios, com limites explícitos. Os artefatos duráveis foram inspecionados sem copiar logs de autenticação ou env privados; o manifesto conserva nomes de arquivo com caso exato e hashes dos bytes. O coordenador frio valida campos, tamanho, hashes e checkpoint e exige novo processo; captura nativa não recebe chaves de provider no ambiente. Os helpers de prova, continuação e restauração não executam dispositivos ao importar; os 29 testes host mais recentes são separados de runtime. O scanner normal procura valores secretos conhecidos e marcadores QA exatos nos bytes completos em UTF-8/UTF-16, permite apenas o asset público esperado e distingue os IDs de pacote de cada plataforma. A fixture de resposta pública rejeita gabaritos; a suíte Flutter posterior tem 125 passes. Voyage está completo, mas não substitui revisão editorial: Claude permanece pendente. O snapshot final depende do fechamento pelo root, e não há declaração de produção.

A prova final de restauração confirma 13 valores secretos conhecidos e zero matches nos bytes completos, sem marcadores QA, defines QA ou driver. A configuração pública continua permitida; nenhum segredo desconhecido é declarado ausente. Capturas normais foram inspecionadas antes da cópia, sem env privado, auth stream ou `.previous-build`.


### Consolidação Estudos — 18/10/2026

Snapshot de WIP do design escaneado sem achados de credenciais pelos controles da migração. Arquivos privados ignorados não foram incluídos. Sessão em cache mantém epoch/owner; helpers de captura usam o fluxo autenticado e encerram a gravação antes do logout. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

### Estudos: runtime produtivo e Cálculo 1 — 18/10/2026

DEC-STUDY-016 e [registro de execução](../../nofluxo-dos-estudos/CALCULO1-PRODUCAO.md):
24 migrations ensaiadas em PG15.8 e aplicadas por bundle com verify_chain full/ok,
role study_learner sem privilégios editoriais, RLS por usuário autenticado e
exclusão de dados de aluno no ciclo Auth. Runtime separado na porta3326, target
explícito studies-api e hostname autorizado; all mantém os três alvos anteriores.
Publicação universitária distingue revisão independente de campanha CGU e sela
seis tópicos/180 questões/seis teorias; guias exigem resoluções para o aluno.
33 verificações de serviço/banco isolado (60 respostas), seis negativas, sete HTTP
com mocks e 1.122 regressões backend passaram. Owner/consumidores revisados para
fonte, SQL, Auth, leitor/app e operação. Os186 conteúdos estão publicados; HTTPS público serve commit4f4f486d1,
27 checks reais de API/60 respostas e uma jornada iOS passaram. Exclusão dos dois
usuários sintéticos preservou o conteúdo. Build normal sem QA instalado/iniciado;
recibos e limites (comunidade/simulados ausentes, sem publicação em lojas) no registro.
Aceitação limitada ao core de estudo; fonte, ensaio e produção têm provas separadas. Drift simultâneo
fora deste escopo permanece preservado.


### Estudos: contexto e proposta na abertura do guia — 18/10/2026

DEC-STUDY-017: o [guia de fluxos](../../nofluxo-dos-estudos/guia-fluxos/README.md)
passa a explicar a reunião relatada pelo mantenedor com a diretora do Centro de
Tecnologia da UFRN, a continuidade do uso durante o semestre e a união com o app
CGU de Otavio. Duas páginas de abertura apresentam prática, explicações,
repetição espaçada e gamificação, além de gratuidade universitária e proposta
futura de R$ 5 por matéria/R$ 15 por concurso. Valores sem periodicidade definida;
sem cobrança implementada. A diretriz de marca registra essa proposta específica,
sem mudar a gratuidade do planejamento acadêmico. Estado final do guia passa a
reconhecer Cálculo 1/API em produção e preserva a origem local das capturas.
Revisão documental dos owners/consumidores; nenhum runtime, pagamento ou deploy
é alterado. Compilação, PDF renderizado e fontes editáveis no recibo da edição.


Reorganização do [guia de fluxos, edição 5](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026: Parte I reúne jornada, design, navegação e movimento do estudante;
Parte II fica ao final, com três páginas que explicam criação de percursos,
referências e guias de IA antes das operações administrativas A01–A07.
Edital oficial/retificações delimitam concursos, com provas identificadas para
calibrar a forma de cobrar; ementa e materiais fornecidos pelos estudantes
orientam cursos universitários. A explicação foi conferida nos guias geral e de
matemática: perfis distintos, resoluções/distratores, revisão cega e publicação
vinculada à versão. Documentação de processo, sem novo upload no app, geração
autônoma, autorização editorial ou runtime implementado. Owner/consumidores
conferidos; capturas e evidências de aplicação conservam seus escopos anteriores.


Expansão do [guia de fluxos, edição 6](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026 (DEC-STUDY-018): divulgação nas salas de Cálculo 1 apresenta o app e
o planejamento no site; gratuidade para parceiros, UnB como início pretendido,
pilotos em outros campi e negociação institucional após uso demonstrável.
A proposta de histórico acadêmico explica conferência de instituição/vínculo e
reaproveitamento dos dados na mesma conta do site, com revisão pelo estudante.
Importação existente não comprova autenticidade ou matrícula ativa; elegibilidade
integrada e contratos permanecem propostas. Owner/consumidores revisados: nenhuma
mudança de autenticação, upload, pagamento, runtime ou produção nesta edição.


Transferência complementar para `Documents/GitHub/NoFluxo`, 19/10/2026:
[registro](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Integrados
runtime/API produtiva e configuração do app dos commits originais 4f4f486d1/7613a2b46,
registro/evidências de Cálculo 1 e guia edição 6, incluindo DEC-STUDY-016–018.
As melhorias já presentes na branch privada e as histórias anteriores foram
preservadas. Owner/consumidores revistos para merge de fonte e documentação;
nenhuma credencial, banco, migration remota ou novo deploy nesta transferência.

## Segurança de comentários do Estudos — 19/10/2026

**Fonte e SQL.** Superfície de UGC: filtro antes da publicação (backend e app), denúncia (1 `abuse` de usuário distinto oculta na hora; `spam`/`other` com 3 denunciantes), bloqueio, exclusão do próprio comentário com troca do texto, suspensão manual, aceite versionado das regras, moderação restrita a superadmin (`_comment_moderator`). RLS/políticas `production_comment_*` para `study_learner`; sem grants a `service_role`; `app.study_user` é confiável só porque a API é o único principal (mesmo modelo da 0024). O apagamento pelo Auth (trigger da 0026 estendido pela 0027) recusa remover moderadores (`MODERATOR_ERASURE_REQUIRES_MAINTAINER`) e autores editoriais (`EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER`). Privacidade: o alerta do Telegram leva só contagens, id do comentário e link da fila; retenção do contador diário de bloqueios de até ~2 dias (purga preguiçosa + housekeeping horário); segredos `TELEGRAM_*` apenas em `.env` fora do Git. A flag de produção recusa ligar sem `TELEGRAM_*` ou sem os objetos da 0027.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Fronteiras da expansão universitária — 19/10/2026

O contrato opcional de preparação é projeção pública estrita de metadados já ligados ao release; não transporta contexto privado, autorização ou conhecimento presumido. Pular uma unidade altera preferência local da conta e não concede aprendizado ou recompensa. A árvore descarta progresso de epochs anteriores, inclusive na sequência A→B→A.

Na entrega isolada de Cálculo, a migration 0028 foi ensaiada sobre a allowlist de cinco funções da API restrita e não concedeu tabelas de revisão ou funções novas de publicação à role do aluno. As capacidades adicionais de comentários da tarefa paralela são descritas na seção própria, sem serem atribuídas a essa migration. O publicador aceita somente o scratch explicitamente permitido ou o destino de produção esperado, com CA e confirmação de modo via ambiente. A chave Anthropic é lida em runtime do `.env.production` ignorado; não entra no pacote, app ou recibos versionados. O runner de custo preserva reservas de resultado incerto e falha fechado no teto interno de US$45, inferior aos US$50 autorizados. Revisões, evidência local e autorização humana não substituem verificação de isolamento e explicações na API efetivamente publicada.


A compatibilidade matemática do manifest não remove a fronteira de markup: `contracts.ts::hasUnsafeMarkup` verifica strings e chaves recursivamente e mantém bloqueio de tags, comentários e esquemas executáveis dentro ou fora do TeX. A revisão separou comparações em campos distintos, evitando falso positivo por concatenação JSON, com regressões de segurança específicas. A apresentação continua usando o sanitizador do leitor; autoria não deve introduzir HTML para contornar notação.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. `cleanup-receipt.json` e `public-cleanup-receipt.json` registram a exclusão dos dois usuários sintéticos e zero linhas relacionadas nos sete conjuntos de estudo/telemetria e nas nove referências públicas verificados. `live-api-test.json` comprova isolamento e ausência de gabarito antes da resposta; refutações editoriais continuam fora do ACK.

## Exclusão de conta autoatendimento — 19/10/2026

**Fonte e SQL (derived-code, derived-schema).** Fluxo de exclusão de conta autoatendimento para o site e o app Estudos. Camada `public`: `supabase/migrations/20261018_exclusao_conta.sql` cria `public.exclusoes_conta` (registro pseudonimizado por sha256 do id, retido 5 anos; RLS ligada e **sem** privilégio para `anon`/`authenticated`/`service_role`) e funções `SECURITY DEFINER` (`search_path` vazio, `EXECUTE` só para `service_role`) que impõem o fluxo: a service key só apaga uma conta inteira, depois de banir o usuário e de abrir um pedido registrado. Camada `study`: `supabase/migrations/202610120029_study_account_erasure.sql` reaproveita o marcador `study_private.user_erasure` (`txid_current()`) da 0026/0027, sem novo bypass; um corpo único `study._erase_learner` serve ao trigger `BEFORE DELETE` em `auth.users` e à RPC; `study._erase_refusal` recusa moderador/autor editorial (409 `CONTA_COM_AUTORIA_EDITORIAL`; admin do site: 409 `CONTA_ADMIN`); autoria editorial vai para uma conta-sentinela por `study.transferir_autoria_editorial` (marcador próprio `study_private.authorship_transfer`, só `postgres`). Backend `/conta/*` (`conta_controller.ts`, `conta_exclusao.service.ts`) autentica pelo token, atrás de `ACCOUNT_DELETION_ENABLED` (padrão desligado) e de limites de taxa; a exclusão-status é sem auth e responde 404 uniforme. Reautenticação no frontend sem tocar o `authStore` e sem listener de auth (regra do deadlock do auth-js); conta diferente da esperada aborta e desloga. Retenções divulgadas: registro do pedido (5 anos), logs e `auth.audit_log_entries` (6 meses; expurgo por `pg_cron` agendado pelo mantenedor), backups até a rotação.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos conhecidos (decisão do mantenedor / Management API somente leitura, 2026-10-19; não verificados por esta revisão): `JWT_EXPIRY` de produção = 3600 s (`EXCLUSAO_JWT_EXPIRY_S=3600`); plano Supabase Pro com backups diários retidos por 7 dias e sem PITR (confirmar a troca de plano no Dashboard antes de ligar a exclusão); provedores de IA só no site: Gemini pago (sem uso para melhoria, logs até 55 dias) e Maritaca (conteúdo descartado após a resposta, logs de erro até 30 dias, logs técnicos 18 meses). Fatos pendentes (só o mantenedor obtém): SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), conta-sentinela editorial (endereço escolhido: `editorial@crianex.com`; criação pelo mantenedor no Dashboard). Resolvidos em 19/10/2026: payload do `mcp_agent` (lido no código: só termos de busca, texto digitado e dados de catálogo; nenhum id/e-mail/sessão) e preflight de colunas [prod-RO] (achou `ml_risco_scores`, `grade_montador`, `chat_conversas`; cobertas na migração `public` v2.2). **Bundle.** Regenerado com OK do mantenedor em 19/10/2026: `supabase/prod-apply/study_chain_f41da1264b9d.psql` (0001-0021, 0024-0029; `--check` ok). O avulso `study_chain_4fda74fbaabd.psql` foi removido; o `5e2d19c6c4b2` (aplicado em produção) foi removido antes, sem OK, e só existe no histórico git. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. **Ordem de produção planejada (adendo v2, linha 4):** API de estudos com a allowlist da 0027 -> migração `public` `20261018_exclusao_conta.sql` no SQL Editor -> backend principal com `ACCOUNT_DELETION_ENABLED=false` -> bundle `study` 0027-0029 -> smoke -> flags. Runbook completo (preflight, sentinela, `pg_cron`, contas demo): `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

[Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): antes da tentativa, a questão pública permanece sem soluções/refutações. Depois de ACK aceito, as refutações são hidratadas da revisão do slot autorizado do próprio usuário, com allowlist de alternativas e filtro de valores textuais; replay/sessão/histórico seguem a mesma identidade. O cache offline reabre apenas o ACK sincronizado; a escolha local ainda pendente não desbloqueia conteúdo. O visualizador mantém sanitização Markdown/TeX e CSP sem rede/HTML arbitrário; animação altera apresentação, não o conteúdo ou a revisão. Sem novas credenciais, permissões de banco ou deploy nesta prévia.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): em produção, 1.020 questões públicas foram conferidas sem soluções/refutações pré-resposta; duas tentativas aceitas retornaram apenas o feedback esperado da revisão do slot, com replay e recuperação exatos. A outra conta recebeu 404 para sessão/evento alheios e histórico separado. Os dois usuários de teste foram excluídos, com zero linhas nas sete tabelas e nove referências públicas verificadas. Asserções locais de cache pendente, sanitização e CSP permanecem separadas do smoke HTTP; não houve privilégio novo de banco nem alteração de schema.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

[Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): preparação e revisão exclusivamente locais, sem Auth, dados pessoais, contas sintéticas produtivas ou chamada paga. A alteração proposta é somente a resolução correta; enunciados, chaves e 120 refutações permanecem preservados. O teste de HTML usa sanitização/CSP existentes, sem novo acesso no cliente. A publicação futura precisa preservar a revisão imutável das tentativas e o controle pós-resposta; o pacote não reescreve histórico nem publica conteúdo por si só.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

A migration 0030 usa tabelas/recibos imutáveis com RLS, sem acesso direto de `anon`, `authenticated`, `service_role` ou `study_learner`; o helper de hash é a exceção EXECUTE mínima para o runtime. O mantenedor editorial e os hashes exatos do banco/qualidade/mapeamento são exigidos para selar revisão exclusivamente da resolução correta. O bundle verifica corpos, segurança/owner/search_path e ACLs; não amplia genericamente a equivalência de questões.

A ponte conserva isolamento por usuário/matéria/item e o gate pós-resposta dos comentários; não herda leitura de teoria por aproximação. Os guards Node recusam fixtures não atribuíveis, limpeza fora do escopo, vazamento de spoilers e feedback divergente. Ensaios em PostgreSQL real preservaram ledger/cartões/progresso e histórico; são contas sintéticas locais. O preflight produtivo somente leitura e o dry-run de adaptador constam em recibos separados; ainda não há prova de escrita/publicação ou smoke produtivo desta release. Nenhum segredo foi acrescentado ao pacote.

[Registro, recibos e limites](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).

A raiz `.dockerignore` passa a excluir `.env*` e `**/.env*` de todo contexto Docker, incluindo arquivos de produção em qualquer profundidade. A alteração não copia nem exporta credenciais.


#### Execução produtiva das resoluções corretas — 19/10/2026

A atualização posterior à fonte local foi implantada pela imagem imutável
`sha256:d9e8b3894a97c8a5278f570812b3a608f29c868627435405209514a8ddfde46d`,
fonte `855a221cc19deaf76ecb5b73af2eb253da7c4549`, preservando configuração fora da
imagem e comentários/moderação. Migration 0030, prepare/dry-run com rollback,
revisão operacional, publicação da release `1bcb8345-4c45-5b65-8845-67f2f37d3e87`,
repetição idempotente e releitura têm recibos separados. O dry-run teve lock de 42,253 s
e a publicação 42,489 s; não há garantia de interrupção zero ou de duração máxima.
Os dez fingerprints produtivos eram de tabelas vazias; a preservação com histórico
não vazio foi exercitada separadamente no scratch.

O smoke autenticado passou 34 tópicos/1.020 questões públicas sem spoilers e 68 respostas
(34 corretas/34 erradas), cada uma com a resolução e quatro refutações exatas, além
de replay, recuperação, histórico e isolamento. A consulta usou `limit=100` para 68 registros, sem
travessia de múltiplas páginas nesta execução. Duas contas sintéticas
foram excluídas e a limpeza foi verificada. A amostra de feedback é de dois itens
por tópico; revisão matemática/mapeamento dos 1.020 e renderização estática integral
continuam evidências próprias. Nenhuma publicação em loja ou nova jornada nativa
autenticada produtiva foi realizada. DEC-STUDY-022 está `verified-production` para
API e conteúdo; os estados pendentes na seção anterior descrevem o checkpoint
de fonte anterior à execução.

[Recibos e limites finais](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


### Cálculo 1: carregamento e hashes canônicos em lote — 20/10/2026

As projeções leves conservam autorização por conta/matéria, visibilidade e lock transacional. A migration 0031 mantém SECURITY DEFINER, owner postgres, STABLE, search_path vazio e ACLs revogadas; não introduz cache de autorização. Provas locais exercitaram docs/hashes e recusas; a aplicação produtiva confirmou os mesmos atributos e estado. O smoke conferiu 1.020 questões sem spoilers, duas respostas com feedback exato e isolamento; duas contas sintéticas excluídas, zero linhas nas 16 referências verificadas.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Revisão de primeiro acesso e prévia CGU — 2026-11-01

`study_setup_v1` é personalização em user_metadata, nunca autorização. `updateUser` modifica somente essa chave e exige acknowledgement igual ao pedido, preservando nome e consentimentos; épocas de conta e geração de identidade recusam retorno tardio. Barreiras de perfil social/Apple e exclusão permanecem. A migration 0032 vincula a dispensa do mantenedor a um único snapshot CGU; recibos são estruturais, `semantic_status=not_run`. A role learner recebe somente SELECT na projeção de catálogo habilitada; não lê a aprovação nem escreve/valida/sela. A allowlist de 14 EXECUTEs permanece igual. Sem retenção global, credenciais novas ou revisão paga.

Detalhes e limites: [primeiro acesso](../../nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) e [prévia CGU](../../nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md). Esta nota revisa apenas os caminhos desta entrega; não renova evidência de áreas alheias.


## Barreira de sessão dos Estudos — 02/11/2026

`SupabaseAuthGateway.accessToken` usa a renovação concorrente do SDK fixado, com espera máxima de 12 segundos por chamada e margem de expiração de 60 segundos. Falha transitória preserva a sessão; revogação segue o encerramento do SDK. `StudyApi.request` verifica o dono antes do envio, depois de obter a credencial e depois da resposta; 401 admite uma repetição com o mesmo payload, 403/5xx/timeout não são repetidos automaticamente. Guardas de perfil social, Apple, onboarding e exclusão permanecem.

A nova memória de estudo é delimitada pela época/geração da conta, não inclui controles de moderação, consentimento, aparelhos, sessões ou exames e não promove fallback offline a resposta recém-verificada. Nenhum token novo é persistido fora do armazenamento seguro existente. [Recibos e limites](../_provenance/LOADING_RECOVERY_20261102.md).


## Superfícies das respostas e rolagem da explicação — 02/11/2026

A correção visual dos leitores conserva sanitização, CSP sem rede e MathJax local. Sinais `resize` não concluem readiness antes do sinal `ready`, não repetem ACK de leitura e só afetam a geração atual. Não há nova superfície de autorização, credencial, dados ou publicação.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).

Pós-voo da prévia CGU, 02/11/2026: publicação e rollout verificados após CI, com o mesmo selo do snapshot. Catálogo autenticado retorna CGU (validação pendente) e Cálculo 1; o curso anterior, sua taxonomia e os dados de estudo foram preservados. Namespace separado para as taxonomias locais evita sobrescrever dependências publicadas. Somente o Studies API recebeu nova imagem; UI de primeiro acesso ainda é fonte local e não houve submissão de loja ou merge. [Recibo delimitado](../../nofluxo-dos-estudos/evidence/cgu-production-20261102.json).


Preparação da entrega Estudos 1.0.3/build24 (02/11/2026): integra as correções de
carregamento/sessão e leitor/explicações com a base de primeiro acesso. Push e
submissão às lojas autorizados pelo mantenedor. Evidência de fonte/testes,
artefatos assinados e estados de loja são distintos; ver
[recibo delimitado](../_provenance/STORE_RELEASE_1_0_3_20261102.md).

Pós-voo 1.0.3/build24: Apple `WAITING_FOR_REVIEW` com liberação automática após
aprovação e Google production24/commit aceito, hash do bundle conferido.
Disponibilidade pública depende das lojas; [recibo](../../nofluxo-dos-estudos/store/release-receipt-20261102-1.0.3.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

O piloto mantém segredo somente no coordenador, usa resposta/uso duráveis antes do parse e conserva reserva de entrega incerta. Identidade de agente é afirmação do coordenador, não atestação; os subagentes compartilharam filesystem com limites por instrução. Sandbox real, allowlist de paths e política de direitos para transcrição oficial continuam pendentes. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Consumidor conferido para pacotes fonte-only, chaves runtime-only e separação autor/revisor. URLs externas de provedores são fixas, sem redirects/retries, sem ferramentas comandadas por documentos. O journal conserva entrega incerta e interrompe admissões; identidade de agentes diretos é declaração do host, não isolamento ou atestação criptográfica. Sem credenciais copiadas, dados privados novos ou provider calls nesta etapa. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.


## Questões de perícia — revisão delimitada de 03/11/2026

A publicação de transcrições usa autoridade postgres delimitada e recibos privados; não amplia SELECT/EXECUTE do learner. Leitor só permite PNG data URI com limites de bytes/resolução, descartando URLs remotas, SVG e atributos de execução.

[Contrato, fontes e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). Esta nota não renova a revisão integral do dossier.


## Concursos e estatísticas — revisão pontual 04/11/2026

A estatística de uso entre contas cruza RLS somente na SECURITY DEFINER topic_usage_statistics, com head/tópicos restritos, search_path vazio e EXECUTE apenas study_learner. Cada agregado exige cinco usuários/vinte respostas; não expõe identidades nem concede leitura ampla. Allowlist de runtime passa a quinze funções; publicar API antes do grant. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): Os gráficos continuam suprimindo amostras insuficientes; dispersão exige pelo menos dois tópicos com os dois conjuntos válidos. Identidades e respostas individuais continuam ausentes. A mudança é de apresentação, sem privilégios ou endpoints novos. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).


## Project Agave — alteração pontual de identidade (04/11/2026)

DEC-STUDY-031 renomeia somente o app de estudos e suas referências visíveis,
preservando design tokens, fontes, ícone, navegação e identidade de instalação.
Nome em Android/iOS, wordmark, consentimento, suporte/regras/privacidade e
materiais das lojas foram alinhados na fonte. IDs OAuth, banco local, chaves de
autenticação e a conta compartilhada não mudam. A seleção de IPA valida um único
artefato independentemente do nome do arquivo, mantendo os guards existentes.
[Escopo, testes e limites](../../nofluxo-dos-estudos/PROJECT-AGAVE.md). Versão
1.0.6/build27 preparada localmente; nenhuma nova submissão/implantação nesta fatia.
Esta revisão não renova o restante do dossier.


## "Conectar SIGAA": state e refresh token (EPIC #394, F5) — 28/11/2026

`/sigaa/status`, `/sigaa/iniciar`, `/sigaa/concluir` e `/sigaa/desconectar` exigem o bearer do Supabase (`Utils.getAuthenticatedUser`) e só atendem `users.universidade = 'ufrn'` com `UFRN_CLIENT_ID`/`UFRN_CLIENT_SECRET` e `SIGAA_TOKEN_KEYS` presentes. State: 32 bytes aleatórios; o banco guarda só o sha256 (`sigaa_oauth_states`), válido por 10 minutos, de uso único (apagado ao ser lido), descartado no próximo `iniciar` do usuário e preso ao `id_user` do bearer. Refresh token: AES-256-GCM (`backend/src/utils/sigaa_cripto.ts`), nonce de 12 bytes, AAD `sigaa_tokens:<id_user>`, chaves versionadas em `SIGAA_TOKEN_KEYS` (fora do banco e do Git); o access token é descartado e nenhuma rota devolve token ao navegador. Erros da UFRN passam por `sanitizarErro`; perfil em formato inesperado loga só os nomes dos campos. RLS: o dono lê `contas_sigaa`; `sigaa_tokens` e `sigaa_oauth_states` só para service_role. Sem revogação na UFRN (o cliente não oferece): desconectar apaga a única cópia do token. As rotas `/ufrn/callback` e `/ufrn/login-scrape` (commit `01ea7928`) continuam sem login do NoFluxo e devolvendo tokens ao cliente; `login-scrape` recebe a senha do SIGAA. O botão não as usa e a decisão sobre elas está pendente no [plano](../../../plans/2026-11-28_ufrn-plano-de-acao.md). Evidência: `backend/tests-ts/sigaa-conexao.test.ts`, `backend/tests-ts/db/contas-sigaa.pglite.test.ts` e `verified-local` no Supabase local com cliente SIGAA falso (token em `bytea` sem texto puro, state reusado recusado, 409 para conta já conectada). Não verificado: troca real de código na UFRN.

## "Conectar SIGAA" em teste fechado — 28/11/2026

Decisão do mantenedor: enquanto o OAuth normal não está disponível, a conexão aceita usuário e senha do SIGAA (`POST /sigaa/conectar-scrape`), com permissão temporária da UFRN segundo o mantenedor, e fica em teste fechado. `SIGAA_EMAILS_PERMITIDOS` (fora do Git; vazia = ninguém, `*` = todas as contas da UFRN) é comparada com o email confirmado do usuário do Supabase Auth validado pelo bearer, não com `users.email`, que o papel `authenticated` pode alterar. Fora da lista: `status` responde `disponivel: false` e iniciar, concluir, senha, vínculos e seleção respondem 403 `SIGAA_TESTE_FECHADO` antes de qualquer chamada à UFRN; desconectar continua valendo. A lista é lida a cada pedido, mas vem do ambiente: mudar exige reiniciar o backend. Evidência: `backend/tests-ts/sigaa-conexao.test.ts` (dois testes falham sem a checagem) e `verified-local` com uma conta da UFRN fora da lista. Registrado como trecho temporário da [DEC-UFRN-002](../../../PROJECT_WIDE_DECISIONS.md).

## Login por senha do SIGAA com limite de tentativas; `/ufrn/*` removidas — 28/11/2026

`POST /sigaa/conectar-scrape` tem dois limites de 15 minutos, em memória e por pod: 10 por IP (`createSigaaScrapeLimiter` em `backend/src/config/rate_limit.ts`, antes da autenticação) e 5 por usuário autenticado (`criarLimitePorChave` no controller, contando toda tentativa); ambos respondem 429 `MUITAS_TENTATIVAS`. Ajustáveis por `RATE_LIMIT_SIGAA_SCRAPE_IP_PER_15MIN` e `RATE_LIMIT_SIGAA_SCRAPE_USUARIO_PER_15MIN`. O `ufrn_auth_controller.ts` (rotas `/ufrn/*` sem login no NoFluxo, devolvendo tokens, com `login-scrape` aberto) foi removido; `ufrn_sigaa.service.ts` continua como cliente das rotas `/sigaa/*`. Evidência: `backend/tests-ts/rate-limit-sigaa.test.ts` e `backend/tests-ts/sigaa-conexao.test.ts` (6ª tentativa do mesmo usuário leva 429 sem chamar o serviço; `index.ts` sem o controller antigo).

## Histórico do SIGAA: token do aluno, nada de notas em log — 28/11/2026

A importação usa o access token do próprio aluno, obtido do refresh token cifrado e descartado depois; a API da UFRN recusa o token M2M em `/matriculas-componentes`. O backend não grava o histórico (o fluxograma é salvo pelo fluxo do upload) e só registra em log contagens e ids de situação, nunca nota, matrícula ou nome. O token M2M fica restrito ao importador do catálogo, que é público. Evidência: `backend/tests-ts/sigaa-conexao.test.ts` (log sem nota, código ou matrícula).

## Primeiro acesso: universidade declarada pelo aluno — 28/11/2026

`AuthService.signUp`, `signIn` e `handleOAuthCallback` não gravam mais `public.users`: sem a linha, devolvem `primeiroAcesso` e o formulário/callback leva a `/primeiro-acesso` (rota pública no `isPublicRoute`, que confere a sessão sozinha). Lá `concluirPrimeiroAcesso` insere `email`, nome (metadata do login ou começo do email), `auth_id` e `universidade` sob `users_insert_own` (`auth_id = auth.uid()`). A universidade é declarada pelo aluno: o papel `authenticated` já podia inserir essa coluna e continua sem UPDATE nela, então a página não abre privilégio novo. Ela filtra catálogo; não autoriza o SIGAA, que segue preso a `SIGAA_EMAILS_PERMITIDOS` e ao login real na UFRN. Login com conta sem linha (cadastro interrompido) volta à escolha, em vez do antigo "Contate o suporte". `PUBLIC_UNIVERSIDADES` (lida só em `EscolhaUniversidade.svelte`) define as opções; sem ela, só UnB, gravada sem perguntar. Evidência: `frontend/src/lib/services/auth.service.primeiro-acesso.test.ts`, `frontend/src/lib/components/auth/EscolhaUniversidade.a11y.test.ts` e `verified-local` no Supabase local (cadastro novo sem linha até escolher; `ufrn` gravado; conta interrompida volta à escolha no login).
