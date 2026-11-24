# CGU em produção: runbook do mantenedor (etapa 1)

Escrito em 16/10/2026, branch `nofluxo-dos-estudos-teste-design`, a partir do plano aprovado `plans/2026-10-15_estudos-conteudo-para-producao.md` (v6 + confirmação do mantenedor em §19) e da leitura do código da etapa 1. Complementa DEC-STUDY-002/005/009/011 e registra DEC-STUDY-014. Nenhum comando deste documento foi executado contra banco remoto; nenhum push, merge, deploy ou aplicação de SQL em produção é autorizado por ele. Quem executa em produção é o mantenedor, manualmente.

Convenção de evidência: **[código]** = lido no checkout; **[plano]** = intenção do plano, ainda não demonstrada; **[não feito]** = não existe no checkout. Código e testes presentes não são testes executados; o resultado de ensaios (PG 17 local, PG 15.8) não está registrado em nenhum artefato versionado e deve ser anexado ao relatório da etapa antes de qualquer execução em produção.

## 1. O que a etapa 1 entrega

Execução por etapas (plano §19): a etapa 1 é só banco/importador/ferramentas. O piloto e a campanha de validação exigem novo "go" do mantenedor.

| Entrega | Onde | Evidência |
|---|---|---|
| 0014 com tipo `vector` dinâmico (`public` ou `extensions`; a extensão nunca é realocada) | `supabase/migrations/202610120014_study_search.sql` (DO block com `format('%I.vector(512)')`) | [código] |
| 0019 endurecimento: RLS em `public.admins` só se estiver sem RLS (no-op em prod), RLS nas 3 tabelas de adoção sem RLS, `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated` | `…0019_study_hardening.sql` | [código] |
| 0020 recibos `agent_semantic`: `content_review_doc/manifest/hash`, `agent_review_runs`, `agent_review_verdicts`, `content_imports`, `content_import_reports`, `record_agent_validation`, modo de publicação `agent_semantic`, gatilho `_agent_publication_guard` | `…0020_study_agent_validation.sql` | [código] |
| 0021 importador: `bundle_projection`, `evaluate_official_coverage`, `import_content_bundle`, `verify_content_import`, helpers `_cgu_subject_id`/`_cgu_blueprint_hash`, `_uuid_v5` | `…0021_study_content_import.sql` | [código] |
| Bundle psql da cadeia (todas as fontes `20261012*_study*.sql`: 21 migrações na etapa 1; **25** com 0024–0027; **26** com a 0028 do curso de Cálculo 1; ledger, `verify_chain`) | `supabase/prod-apply/study_chain_<sha12>.psql` (o nome muda a cada edição das fontes), gerado por `scripts/studies/build_prod_apply.py` | [código]; `build_prod_apply.py --check` retorna `OK` em 16/10 (comando local, sem banco) |
| `local_database.py` sem CLI em banco existente (`STUDY_USE_ADOPT_BUNDLE`, `STUDY_USE_BUNDLE`, ledger verificado) | `scripts/studies/local_database.py` | [código] |
| Exportador de conteúdo (lê o banco **local** em READ ONLY; escreve `staging.csv`, `manifest.json`, `load.psql`, `bundle.sha256`) | `scripts/studies/export_content_bundle.ts` | [código] |
| Gêmeos TypeScript e regras | `backend/src/services/studies/{vector-schema,review-hash,review-verdict,search-document}.ts`; `community.ts` exporta `CGU_SUBJECT_ID`, `OFFICIAL_COVERAGE_SQL`, `evaluateOfficialCoverage`, `visibleModes` | [código] |
| Ensaios | `scripts/studies/rehearse_pg15.sh` (contêiner `supabase/postgres` 15.8, só 127.0.0.1), `rehearse_prod_import.sh` (URL loopback `study_scratch_*`), `ci/scratch_checks.sh`, `test_content_import.sql`, `ci/prodlike_fixture.sql`, `ci/build_synthetic_bundle.ts` | [código]; execuções não registradas |
| CI | `.github/workflows/pipelineCI.yml`: `test_build_prod_apply.py`, `build_prod_apply.py --check`, `scratch_checks.sh`; filtro `studies` inclui `supabase/prod-apply/**` e `scripts/studies/ci/**` | [código] |

Nome do bundle: `study_chain_<sha12>.psql`, onde `sha12` deriva do texto gerado e dos shas das migrações. Qualquer edição futura em `20261012*_study*.sql` (ou no blueprint CGU) muda o nome; o CI falha por drift (`--check`) até regenerar. Use sempre o arquivo versionado na revisão que for aplicada.

### Regras da revisão humana e metadados (plano §19)

- Regra de revisão humana **`key-review-v3`** (substitui a v2): revisão obrigatória só para itens cuja resposta correta mudou na linhagem (letra, veredito C/E ou formato; união dos diffs adjacentes) e para todos os substitutos. `human_rule_version CHECK (= 'key-review-v3')` em `agent_review_runs`; `humanReviewRequired` em `review-verdict.ts` implementa as duas razões (`replacement`, `answer_changed`) [código]. Demais reescritas vão à amostra estratificada (30, escalável a 100). Risco residual aceito pelo mantenedor.
- `generation_metadata` das revisões não corrigidas segue **verbatim**; o aviso de proveniência vai só em `subjects.context.provenance_notice` (o exportador substitui o `context` do subject) [código].
- Voyage autorizada para indexar revisões corrigidas/substitutas na exportação, teto US$0,10, `VOYAGE_API_KEY` do `.env` local. O exportador lê vetores de um arquivo `--vectors` (`text_hash`, `embedding_text`); o script que o gera (`embed_bundle_documents.ts`) ainda não existe [não feito].

## 2. Princípios de execução

1. Banco de destino: PostgreSQL 15.8, `vector` em `public`, `pgcrypto` em `extensions` (export de 16/07/2026; **não** é estado atual, o preflight confirma).
2. `psql -X` (ignora `.psqlrc`), sempre pela **conexão direta (porta 5432)**; sem IPv6, pelo **pooler de sessão na 5432**. **Nunca** o pooler de transação (6543): `\gset`, `\if`, `\copy` e `SET LOCAL` dependem de sessão estável.
3. Como `postgres`, fora de horário de pico (o prelúdio recusa outro `current_user`, `STUDY_PRELUDE_NOT_POSTGRES`).
4. Todo `.psql` gerado começa com `\set ON_ERROR_STOP on`. Proibido: colar `.psql` no SQL Editor (meta-comandos não funcionam), aplicar arquivos de migração crus, `supabase db push`.
5. O histórico `supabase_migrations.schema_migrations` de produção **não** é atualizado pelo bundle (só o é com `local_mode`, exclusivo do banco local).
6. Credenciais ficam em variável de ambiente (`PROD_DIRECT_URL`), fora do shell history compartilhado e fora de qualquer saída registrada. Registre saídas sem URL/senha.
7. Se o preflight achar o schema `study` sem ledger (`study_ops.migration_ledger`): **parar e reportar**. Nunca adotar em produção.

## 3. Preflight somente leitura (SQL Editor do Supabase de produção)

Estas consultas são de leitura e podem ir no SQL Editor (o `.psql` não). Execute uma a uma e guarde o resultado. [plano §9.1, ampliado com os pontos que o prelúdio e o `verify_chain` realmente checam [código]]

```sql
-- 1) Identidade e versão. Esperado: current_user = postgres; versão 15.8 (o prelúdio exige >= 15).
SELECT current_user, session_user, current_setting('server_version') AS versao, current_setting('server_version_num')::int >= 150000 AS pg_ok;

-- 2) Papéis, auth.users e extensões. Esperado: roles = 3; auth_users = true;
--    pgcrypto em extensions; vector em public (aceito: public ou extensions, versão >= 0.5).
SELECT (SELECT count(*) FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role')) AS roles,
       to_regclass('auth.users') IS NOT NULL AS auth_users;
SELECT e.extname, n.nspname AS schema, e.extversion
FROM pg_extension e JOIN pg_namespace n ON n.oid = e.extnamespace
WHERE e.extname IN ('vector','pgcrypto');

-- 3) Estado do study. Primeira aplicação: study e study_ops nulos.
--    Reaplicação: study_ops presente e ledger preenchido (consulta 4). study presente SEM study_ops = PARAR.
SELECT to_regnamespace('study') AS study, to_regnamespace('study_ops') AS study_ops,
       to_regclass('study_ops.migration_ledger') AS ledger,
       to_regclass('study_ops.scratch_marker') AS scratch_marker;   -- scratch_marker DEVE ser nulo em produção

-- 4) Somente se o ledger não for nulo:
SELECT version, left(source_sha256, 12) AS sha12, applied_at, applied_by FROM study_ops.migration_ledger ORDER BY version;

-- 5) public.admins com RLS (esperado true; a 0019 é no-op nesse caso).
SELECT relrowsecurity FROM pg_class WHERE oid = 'public.admins'::regclass;

-- 6) Transações longas (esperado: nenhuma relevante; espere-as terminar ou adie).
SELECT pid, usename, state, now() - xact_start AS idade, left(query, 80) AS consulta
FROM pg_stat_activity WHERE xact_start < now() - interval '30 seconds' ORDER BY idade DESC;

-- 7) Locks não triviais em auth.users (esperado: nenhum).
SELECT l.pid, l.mode, l.granted, a.usename, now() - a.xact_start AS idade
FROM pg_locks l JOIN pg_stat_activity a USING (pid)
WHERE l.relation = 'auth.users'::regclass AND l.mode <> 'AccessShareLock';

-- 8) Pertencimento a papel (se false, as consultas 6 e 7 podem não enxergar sessões de outros usuários; interprete "nenhuma linha" com cautela).
SELECT pg_has_role(current_user, 'pg_read_all_stats', 'member') AS ve_consultas_de_outros;

-- 9) Tamanho do banco (referência para o relatório).
SELECT pg_size_pretty(pg_database_size(current_database()));
```

Por que `scratch_marker` precisa ser nulo: em um banco **chamado `study_scratch_*`** a presença de `study_ops.scratch_marker` desliga, em `verify_chain('full')`, a conferência das constantes CGU e permite ao importador aceitar bundles `UNVALIDATED_DRY_NOT_FOR_PRODUCTION`/`synthetic_ci` [código: `VERIFY_CHAIN` em `build_prod_apply.py` e passo 0 de `import_content_bundle`]. Em qualquer outro banco (inclusive o `postgres` de produção) o marcador é **inerte** (`current_database() LIKE 'study\_scratch\_%'` é parte da condição), e o prelúdio do bundle em modo produção ainda **recusa** (`STUDY_PRELUDE_SCRATCH_MARKER_PRESENT`) se ele existir. A tabela só é criada por `rehearse_*.sh`/CI, nunca pelo bundle; a criação em banco com outro nome é recusada pelos scripts (`STUDY_SCRATCH_MARK_REFUSED`), e `scratch_constants.sql` recusa-se fora de `study_scratch_*` com marcador (`STUDY_SCRATCH_CONSTANTS_REFUSED`).

Confirme também, fora do SQL: backup diário recente do projeto (Pro, 7 dias, sem PITR), janela de baixo tráfego e ausência de deploy em andamento.

## 4. Aplicar a cadeia (bundle com todas as migrações das fontes)

Comando [código: cabeçalho do bundle]:

```bash
psql -X "$PROD_DIRECT_URL" -f supabase/prod-apply/study_chain_<sha12>.psql
```

Sem `-v local_mode=…` em produção (esse parâmetro existe só para o banco local 127.0.0.1:58422; o bundle recusa outros hosts). Também não use `-v allow_bare=1`: é o caminho de ensaio para um banco **vazio** (sem `public.admins`/`vector` em `public`) e só funciona em banco `study_scratch_*` (`ci/scratch_checks.sh` o usa nos casos de banco pelado e de `public.admins` sem RLS).

Estrutura do arquivo [código]:

1. Prelúdio em transação própria (`lock_timeout=3s`): asserções (`postgres`, PG >= 15, `auth.users`, 3 roles, `pgcrypto` em `extensions`, `vector` em `public|extensions` e >= 0.5, **ledger sem versões que o bundle desconhece**) e, em **modo produção** (sem `-v local_mode` nem `-v allow_bare`), as exigências do NoFluxo hospedado: sem `scratch_marker`, `public.admins` existente **com RLS** e `vector` instalado **em `public`**. Tudo isso recusa **antes de qualquer DDL**. Depois cria `study_ops` (revoga de `PUBLIC, anon, authenticated, service_role`), `migration_ledger`, `baseline` (grava onde estão `vector`/`pgcrypto` no primeiro apply), `migration_pending`, `claim_migration`, `verify_chain`.
2. Para cada migração das fontes (21 na etapa 1; 25 com a 0027 de comentários; 26 com a 0028): `migration_pending(versão, sha, predecessor)`; se pendente, `BEGIN`, `SET LOCAL lock_timeout='3s'`/`statement_timeout='120s'`/`idle_in_transaction_session_timeout='60s'`, `claim_migration` (advisory lock + linha no ledger), corpo sem `BEGIN/COMMIT`, `COMMIT`. A 0014 atualiza `baseline.vector_schema` na mesma transação se criou a extensão.
3. Fim: asserção de completude (uma linha no ledger por fonte, com os shas exatos), a checagem de **objetos obrigatórios** (`REQUIRED_OBJECTS`: tabelas, funções, trigger e policies da 0027; falta → `STUDY_CHAIN_INCOMPLETE (missing …)`) e `SELECT study_ops.verify_chain('full')`.

Saída esperada [código: `\echo` e `scratch_checks.sh`]:

- uma linha `study_chain: applying 2026101200NN_<nome>` por migração aplicada (todas na primeira vez; só as pendentes numa reaplicação);
- ao final `study_chain: complete` e a tabela de `verify_chain` com `{"stage": "full", "status": "ok", "scratch": false}`;
- reaplicar o mesmo arquivo **não imprime nenhuma linha `applying`** (idempotente pelo ledger); a CI verifica isso.

Falhas esperadas e o que significam [código]:

| Mensagem | Significado / ação |
|---|---|
| `canceling statement due to lock timeout` | Esperou >3 s por lock (p. ex. `auth.users`). A transação do arquivo faz rollback; repetir o mesmo comando retoma pelo ledger. A fila de lock em `auth.users` bloqueia escritas de Auth por ~3 s no máximo. |
| `STUDY_SCHEMA_WITHOUT_LEDGER` | `study` existe e o ledger está vazio/ausente. **Parar e reportar.** |
| `STUDY_MIGRATION_SHA_MISMATCH` | Uma migração aplicada difere do arquivo. **Parar.** |
| `STUDY_MIGRATION_PREDECESSOR_MISSING` | Ordem quebrada no ledger. **Parar.** |
| `STUDY_PRELUDE_LEDGER_NEWER_THAN_BUNDLE (<versões>)` | O ledger já contém versões que este bundle não conhece: um bundle **mais antigo** que o aplicado. Aplicar o bundle mais novo; rodar o antigo rebaixaria as funções `study_ops`. **Parar.** |
| `STUDY_PRELUDE_SCRATCH_MARKER_PRESENT` | Existe `study_ops.scratch_marker` no banco-alvo (modo produção). Não pertence a produção; investigar quem o criou antes de qualquer outra ação. **Parar e reportar.** |
| `STUDY_PRELUDE_ADMINS_MISSING` / `STUDY_PRELUDE_ADMINS_WITHOUT_RLS` | `public.admins` não existe, ou existe sem RLS. O alvo não parece o NoFluxo hospedado (lá a tabela tem RLS ligada e a 0019 é no-op). Confirmar o destino; **não** habilitar RLS por fora para "passar". |
| `STUDY_PRELUDE_VECTOR_NOT_IN_PUBLIC (<schema|not installed>)` | `vector` fora de `public` ou ausente. Em produção o preflight 2 espera `public`. Confirmar o destino; não mover a extensão. |
| `STUDY_PRELUDE_ALLOW_BARE_REQUIRES_SCRATCH_DATABASE` | `-v allow_bare=1` só vale em banco `study_scratch_*` (ensaio de banco "pelado"). Nunca usar em produção. |
| `STUDY_PRELUDE_*` (demais) | Pré-condição de ambiente (usuário, versão, roles, extensões). Corrigir a causa; nada foi criado além do que o prelúdio já gravou. |
| `STUDY_VERIFY_CHAIN_FAILED stage=full problems=…` | Reaplicação crua de 0002/0012, RLS ausente, função executável por `PUBLIC/anon/authenticated`, vector/pgcrypto fora do baseline etc. Reportar a lista. |

Verificação depois [plano §9.2, consultas em código]:

```sql
SELECT count(*) FROM study_ops.migration_ledger;                 -- uma por fonte (25 com a 0027; 26 com a 0028)
SELECT study_ops.verify_chain('full');                            -- {"stage":"full","status":"ok",...}
SELECT format_type(atttypid, atttypmod) FROM pg_attribute
 WHERE attrelid = 'study.search_vectors'::regclass AND attname = 'embedding';  -- vector(512) (tipo de public)
```

Compare os 12 primeiros caracteres dos shas do ledger com a linha `-- Chain:` do cabeçalho do arquivo. Faça um smoke das telas/consultas públicas do produto antes e depois (o bundle só mexe em `study`, `study_ops` e, se faltar RLS, em `public.admins`).

Após aplicar, produção tem as tabelas e funções, mas **nenhum conteúdo**: sem bundle importado, nenhum subject do `study` existe.

### 4.1 Produção já tem a cadeia: aplicação incremental da 0027 (comentários)

[adendo `plans/2026-10-19_estudos-comentarios-adendo-producao.md`; ledger de produção em 19/10/2026: 0001–0021, 0024, 0025, 0026 (24 versões), `verify_chain('full')` ok, 0 comentários, sha256 das 24 fontes iguais aos do ledger [prod-RO]]

- O bundle novo contém **todas** as fontes. As 24 versões do ledger são reaplicadas como **no-op** (`migration_pending` confere o sha e devolve `false`); só as pendentes (0027 e, se já estiver no checkout, 0028) são aplicadas, cada uma na própria transação. Não existe mais "um bundle único aplicado do zero": o modo ledgered local exige `have = want[1:n]` e a 0027 tem a 0026 como predecessora.
- Gerar o bundle novo (`python scripts/studies/build_prod_apply.py --prune-stale`) **apaga** o arquivo `study_chain_5e2d19c6c4b2.psql`, o bundle que foi aplicado em produção. **Só com OK explícito do mantenedor**; o arquivo continua recuperável pelo git. Depois: `build_prod_apply.py --check` verde e `bash scripts/studies/ci/scratch_checks.sh`/`rehearse_pg15.sh`.
- **Preflight somente leitura extra** (esperado 0 nas duas; a 0027 recusa apagar usuários que tenham essas linhas): `SELECT count(*) FROM study.admin_actions;` e `SELECT count(*) FROM study.comment_moderations;`.
- **lock_timeout e repetição.** A 0027 cria 7 FKs `NO ACTION` para `auth.users` (`comment_blocks` 2, `comment_block_actions` 1, `comment_suspensions` 3, `community_terms_acceptances` 1) e toma `ACCESS EXCLUSIVE` em `comments`/`comment_moderations`. Com o `lock_timeout` de 3 s do bundle, o apply pode abortar com `canceling statement due to lock timeout` se `auth.users`/`comments` estiverem ocupadas. A transação da 0027 faz rollback inteiro e **repetir o mesmo comando é seguro** (retoma pelo ledger). Repita em janela de baixo tráfego; a fila de lock em `auth.users` bloqueia escritas de Auth por ~3 s no máximo.
- **Ordem de rollout (obrigatória).** A API de produção chama `verify()` em **toda** requisição e recusa `EXECUTE` da role `study_learner` fora de uma allowlist; aplicar a 0027 antes do código novo derruba a API em 503. (1) deploy da API com o código novo e `STUDY_COMMENTS_ENABLED=false` (a allowlist nova é superconjunto e passa com o banco em 0026); (2) o mantenedor aplica o bundle; (3) smoke somente leitura + `/health`, liga `STUDY_COMMENTS_ENABLED=true` e testa com a conta demo. Rollback: desligar a flag (as rotas voltam a 404); a 0027 fica (não há down migration em produção) e **não** se volta a imagem para um build anterior à allowlist da 0027.
- **O que a 0027 faz com a exclusão de conta pelo Auth.** Estende o trigger da 0026: apaga bloqueios, contadores, aceites e suspensões do titular, reaproveita o marcador `study_private.user_erasure`, e **recusa** (`EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER`, `MODERATOR_ERASURE_REQUIRES_MAINTAINER`) apagar quem tem autoria editorial, `admin_actions`, decisões de moderador ou suspensões emitidas/encerradas. Um `deleteUser` que falhe com deadlock (40P01) pode ser repetido.
- Constantes `N_ABUSE=1`/`N_SERIOUS=3` ficam **fixas dentro** de `study.comment_report` (a decisão `held` é atômica com a contagem); mudar exige migração nova.

## 5. Importação do conteúdo (executada depois da campanha de validação)

[código] O importador existe e é testável com bundles sintéticos; [não feito] não há ainda bundle validado.

**Exige bundle VALIDADO.** Camadas que recusam bundle sem validação:

- O exportador sem `--allow-unvalidated-dry` exige `--review-dir` com `verdicts.jsonl`, `summary.json` e `human-key-review.jsonl`, veredito `pass`/`pass_reconfirmed` com `review_hash` igual para cada revisão final, aprovação humana com hashes iguais nas revisões obrigatórias, gate de cobertura (TS) sobre as linhas finais e o run dentro dos gates (`assertRunGates`).
- Bundles de ensaio (`--allow-unvalidated-dry`, pasta com `UNVALIDATED-DRY` no nome, `bundle_kind: UNVALIDATED_DRY_NOT_FOR_PRODUCTION`, `unvalidated_dry: true`) e bundles `synthetic_ci` são **recusados** pelo importador (`STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED`) em qualquer banco que não seja `study_scratch_*` com `study_ops.scratch_marker`, ou seja, em produção. A recusa também olha o **`review_run` staged** (preso ao manifest pelo sha esperado): `summary.unvalidated_dry = true`, `rubric_version LIKE 'UNVALIDATED%'` ou `model_resolved = 'none'` são recusados (`STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED (review_run)`) mesmo que alguém remova os flags do manifest e recalcule o sha.
- O CHECK de `agent_review_runs` impõe `unresolved_items=0`, `canary_recall>=0.90`, `human_rule_version='key-review-v3'`, `human_key_review_approved = human_key_review_required`, `coverage_gate_passed`, `agents_used<=agents_cap`, amostra humana 30 (0 erro de gabarito, <=1 bloqueante) ou 100 (<=1 erro, <=3 bloqueantes); o importador ainda confere as contagens do run com os vereditos e `evaluate_official_coverage` (195 nós do blueprint) [código].

Guardas do passo 0 do importador [código]: recusa se `study.environment` estiver definido (não vazio), se houver qualquer linha em `study.editorial_runtime` (logo **não roda no banco local da stack de estudos**), se o manifest não bater com o `bundle_sha256` (`hash_json`), e executa `study_ops.verify_chain('full')`. Serializa com `pg_advisory_xact_lock(hashtext('study.content_import'))` e `catalog_clock FOR UPDATE`. É insert-only, usa as funções oficiais (`publish_*`, `classify_topic`, `record_agent_validation`, `adopt_content`), exige UUIDs e chaves naturais livres e `revision_no=1` do release, e faz tudo em **uma transação** (`load.psql`).

Sequência prevista (plano §9.2), com o diretório do bundle gerado pelo exportador:

```bash
# 1) dry-run: DEVE terminar com código != 0 e a mensagem abaixo; não deixa linhas
psql -X -v mode=dry_run "$PROD_DIRECT_URL" -f <dir-do-bundle>/load.psql
#    esperado: NOTICE STUDY_IMPORT_DRY_RUN {relatório}  +  ERROR: STUDY_IMPORT_DRY_RUN_COMPLETE
# 2) apply
psql -X -v mode=apply "$PROD_DIRECT_URL" -f <dir-do-bundle>/load.psql
#    esperado: {"status": "imported", "report": {...}}
# 3) verificação (somente leitura)
psql -X "$PROD_DIRECT_URL" -c "SELECT study.verify_content_import('<conteúdo de bundle.sha256>')"
#    esperado: {"status": "ok", ... "head_moved": false ...}
# 4) repetir o passo 2: {"status": "already_imported", ...}
```

Observação: o `dry_run` de um bundle **já importado** não termina com `STUDY_IMPORT_DRY_RUN_COMPLETE`: devolve `{"status": "already_imported", ...}` com **exit 0** (o passo "já importado" vem antes de qualquer escrita). Portanto "exit != 0" no passo 1 só vale para o primeiro dry-run; um exit 0 com `already_imported` significa que o bundle já está no banco, não que o dry-run falhou. Depois do apply, `verify_content_import` do passo 3 é a prova.

Notas [código]:

- `load.psql` embute **caminhos absolutos** de `manifest.json` e `staging.csv` (`\copy` roda no cliente). Execute-o na máquina e no diretório onde o exportador gerou o bundle, ou regenere. Sem `-v mode=…` o script falha com `STUDY_BUNDLE_MODE_REQUIRED`.
- O relatório do dry-run (tempos por passo em `step_ms`, `entities`, `coverage`) deve ser igual ao do ensaio PG 15.8. Registre o `bundle_sha256`, o `final_seq` e os tempos, sem URL/credencial.
- `verify_content_import` recalcula as projeções do release importado na janela `final_seq` e compara com o manifest; `head_moved` informa se o head andou depois. Depois: `committed_seq = count(catalog_publications)` e todos os modos de publicação do release devem ser `agent_semantic` [plano §9.3].
- Efeitos conhecidos: ~4096 linhas `content.index` no outbox sem consumidor; `editorial_item_owners` não é criado; custo de `adopt_content` por item é medido no ensaio, e se passar de ~15 min o plano exige `adopt_content_bulk` **antes** do apply [plano].
- Os itens originais substituídos e as revisões originais das corrigidas continuam só no banco local; produção recebe a revisão final (divergência aceita em DEC-STUDY-014).

## 6. Rollback

[plano §9.4; **não** coberto por `scratch_checks.sh` nem por outro teste do checkout; ensaiar no PG 15.8 antes de depender dele.] Só vale enquanto não houver dados de aluno em `study`. O `DROP SCHEMA` leva `AccessExclusiveLock` em `auth.users` (via FKs) e bloqueia até leituras/logins enquanto durar: janela de baixo tráfego e repetir o preflight de locks imediatamente antes.

```sql
BEGIN;
SET LOCAL lock_timeout = '3s';
DO $$ DECLARE r record; n bigint; BEGIN
  FOR r IN SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
    WHERE c.contype = 'f' AND c.confrelid = 'auth.users'::regclass AND c.connamespace = 'study'::regnamespace LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I IS NOT NULL', r.tbl, r.col) INTO n;
    IF n > 0 THEN RAISE EXCEPTION 'STUDY_ROLLBACK_USER_DATA_PRESENT % (%)', r.tbl, n; END IF;
  END LOOP;
END $$;
DROP SCHEMA IF EXISTS study CASCADE;
DROP SCHEMA IF EXISTS study_ops CASCADE;
COMMIT;
```

- O laço de verificação aborta se qualquer coluna de FK para `auth.users` tiver valor. Atenção: o conteúdo importado tem `created_by IS NULL`, então o import por si só não impede o rollback; dados de estudo de usuários impedem.
- **Nunca** `DROP` em `public.admins`, na extensão `vector` ou em `pgcrypto`; `public.materias_vetorizadas`/`public.match_materias(vector,…)` dependem do `vector` em `public`.
- Se o rollback for necessário **com** dados de aluno, é preciso plano próprio (ver BLOCKER-PROD-STUDY-01).
- Depois: smoke público e conferência de que `vector`, `public.admins` e `match_materias` seguem intactos.
- Para desfazer só o import (sem desfazer a cadeia) não há procedimento: as tabelas de conteúdo são seladas (`_deny_mutation`) e o import é insert-only. A alternativa é o rollback acima, enquanto não houver dados de aluno.

## 7. Banco local: adotar a cadeia (antes de qualquer etapa seguinte)

Contexto [código: `local_database.py`, docstring e `handle_existing_chain`]: o Supabase CLI 2.116 falha (`LegacyMigrationMissingLocalError`) quando o histórico tem versões sem arquivo local, caso do runtime compartilhado (0014–0018 aplicadas fora do `local_database.py`). Por isso, num banco **existente** o `local_database.py` nunca chama o CLI para aplicar migrações:

| Situação do banco local | Resultado |
|---|---|
| Sem schema `study` (CI, stack recriada) | aplica 0001–0021 pelo CLI, como antes (copia ao runtime só versões fora do histórico) |
| `study` sem ledger, histórico = 0001–0018 ou **qualquer prefixo das fontes a partir de 0001–0021** (0001–0021, 0001–0024, …, 0001–0026, todas) | recusa com `STUDY_USE_ADOPT_BUNDLE` |
| `study` sem ledger, histórico fora desses conjuntos (p. ex. 0001–0020, ou com buraco) | recusa com `STUDY_UNSUPPORTED_LOCAL_HISTORY` (recriar a stack ou investigar) |
| Ledger com versão pendente | recusa com `STUDY_USE_BUNDLE` |
| Ledger completo, shas iguais às fontes e `schema_migrations` igual às versões | emite `ready` sem chamar o CLI; sha divergente: `STUDY_LEDGER_SHA_MISMATCH`; histórico divergente: `STUDY_LEDGER_HISTORY_MISMATCH` |

`setup_cgu_development.py` chama `bootstrap()` e herda essas recusas.

Procedimento do plano §3.4 (ordem obrigatória) [plano; mecânica do bundle em código]:

1. **Mesclar** esta mudança em todas as worktrees ativas, inclusive a do commit `406df2d21`, que compartilha banco e runtime com esta. Sem isso, a worktree antiga ainda tenta o CLI.
2. **Ensaio do adopt num clone**: criar `study_adopt_rehearsal` no mesmo cluster (127.0.0.1:58422) por `pg_dump | psql` do banco `postgres`, **incluindo** a linha de `study.editorial_runtime`; rodar o bundle no clone com `-v local_mode=adopt`; fazer o dump `--schema-only -n study` de equivalência (cadeia nova × clone adotado: diferença só do ledger). Os nomes `study_adopt_rehearsal*`, `study_scratch*`, `study_migration_dryrun*` são os únicos bancos extras aceitos por `Bootstrap.sql` [código].
3. **Adopt no banco local real**: `psql -X "postgresql://postgres:<senha local>@127.0.0.1:58422/postgres" -v local_mode=adopt -f supabase/prod-apply/study_chain_<sha12>.psql`.
4. Só então a etapa seguinte (E1 da campanha).

Ensaios automatizados do adopt (rodam o bundle **final** contra estados "como o CLI deixa": os arquivos crus 0001..k aplicados um a um, `schema_migrations` preenchido, sem `study_ops`): `scripts/studies/ci/adopt_rehearsal.sh`, chamado por `ci/scratch_checks.sh` (só no cluster loopback 58422, o único que os modos locais aceitam) e por `rehearse_pg15.sh` (o contêiner PG 15.8 escuta a porta 58422 dentro do próprio namespace e o psql roda com `docker exec`). Cenários: prefixos 0001–0018 (caso A), 0001–0021, 0001–0024, 0001–0026 e a cadeia inteira; cada um termina com o ledger completo, `verify_chain('full')` ok e um segundo passe `ledgered` sem nenhuma linha `applying`; recusas: histórico 0001–0020 (`STUDY_UNSUPPORTED_LOCAL_HISTORY`), corpo divergente das funções da 0027 (`STUDY_ADOPT_FINGERPRINT_MISMATCH`), trigger da 0026 ausente (`STUDY_ADOPT_PROBE_FAILED (0026 objects missing)`).

**Nota: a 0027 quebra o `moderate()` antigo no banco local compartilhado.** A 0027 torna `comment_moderations.source` NOT NULL sem default, e o `community.ts` anterior fazia `INSERT INTO study.comment_moderations(comment_id,actor_id,status)` sem `source` (23502); a moderação passa a ser a função `study.comment_moderate` (contrato `plans/2026-10-19_contrato-funcoes-0027.md`). Código e migração saem juntos, então em produção não há janela, mas o banco local é compartilhado por várias worktrees: **mesclar o código novo de `community.ts` nessas worktrees antes de migrar o banco local, ou aceitar que a moderação local fique quebrada nelas até lá.** Depois da 0027 o aluno de produção (`study_learner`) também ganha as policies de `comments`, `comment_likes` etc. (adendo §3.1), sem nenhum grant novo para `service_role`.

Estado registrado (19/10/2026, ensaio no clone `study_adopt_rehearsal` por `pg_dump | psql` do banco `postgres`, depois no banco real, ambos com o bundle de 25 versões das fontes sem a 0028): adopt caso A (0001–0018) aplicou 0019–0021 e 0024–0027; ledger com 25 linhas, `schema_migrations` com 25, `verify_chain('full')` ok; o dump `--schema-only -n study` do clone adotado é idêntico ao de uma cadeia nova (diferem só os tokens `\restrict`). Com a 0028 (curso de Cálculo 1) no checkout, o `local_database.py` pedirá `STUDY_USE_BUNDLE` (ledgered) até o bundle de 26 versões ser gerado e aplicado.

Mecânica dos modos locais [código: `LOCAL_GUARD` e `adopt_block`]:

- As recusas ocorrem **antes de qualquer DDL** (erro SQL via cast, sem `\quit`): `STUDY_INVALID_LOCAL_MODE` (modo fora de `adopt|ledgered`), `STUDY_LOCAL_HOST_REQUIRED` (host não `127.0.0.1`/`localhost` ou porta diferente de 58422), `STUDY_LOCAL_RUNTIME_REQUIRED` (sem linha em `study.editorial_runtime` para `nofluxo-studies-local-20261012`).
- `adopt`: exige ledger vazio e `schema_migrations` exatamente 0001–0018 (caso A) ou um **prefixo das fontes de comprimento ≥ 0001–0021** (caso B); sondas dos objetos de 0016–0018, de 0019–0021 e **uma sonda por versão acima da 0021** contida no prefixo (`ADOPT_PROBES`; o build falha se uma fonte > 0021 não tiver sonda); `verify_chain('pre_hardening')` (A) ou `'full'` (B); **impressão digital** para prefixos que chegam à 0027 ou além: o `md5` do corpo de `study._comment_update_guard` e de `study.erase_learner_on_auth_delete` no banco tem de ser o do arquivo-fonte (maior versão ≤ fim do prefixo que define a função), senão `STUDY_ADOPT_FINGERPRINT_MISMATCH (recrie o banco local)` — protege contra um rascunho da 0027 aplicado à mão; prefixos que terminam em 0024–0026 são só-sonda; grava no ledger exatamente o prefixo e, nos demais casos, os blocos de arquivo aplicam o resto.
- `ledgered`: ledger não vazio e prefixo coerente com a lista de versões; aplica as pendentes. Também é o caminho para **retomar** um adopt interrompido.
- Com `local_mode`, cada migração aplicada grava sua linha em `supabase_migrations.schema_migrations` (`statements = ['bundle']`) na **mesma transação** do arquivo.

## 8. Bloqueios antes de qualquer uso por aluno

- **BLOCKER-PROD-STUDY-01** (plano §3.5): 15 FKs `NO ACTION` para `auth.users` em banco novo (o teste `test_content_import.sql` exige `>= 14` FKs `NO ACTION` do schema `study` para `auth.users`) e `_deny_mutation` impedem excluir usuário com dados de estudo. **Sem mudança nesta etapa**; o importador exige `created_by IS NULL`. Plano próprio é necessário antes de qualquer escrita de aluno em produção.
  - **Atualização 19/10/2026: resolvido na fonte** pela 0026 (apagamento dentro do `BEFORE DELETE` em `auth.users`), pela 0027 (comentários, recusas de moderador/editorial) e pela 0029 (corpo único `study._erase_learner`, ver §11). Resolvido no checkout, **não em produção**: a 0027 e a 0029 não foram aplicadas lá.
- **BLOCKER-PROD-STUDY-02** (plano §3.6): `service_role` com `GRANT ALL` em `editorial_publication_modes`/`editorial_receipts`; sem guarda de banco para o modo `semantic`; `study.environment` é um GUC que qualquer sessão pode definir. Resolver **antes** da API de estudos em produção. A 0019 e o `REVOKE` final de 0020/0021 fecham `anon/authenticated`/`PUBLIC`, não o `service_role`.

## 9. O que NÃO está feito

- **Validação por subagentes**: nem piloto nem campanha (plano §4). Não existem `supabase/study-content/cgu-prod-review-20261015/` nem `cgu-prod-bundle-20261015/` (`manifest.json`, `rehearsal.json`), nem `.claude/agents/study-content-reviewer.md`, nem os scripts `build_review_packets.ts`, `build_workflow_waves.ts`, `compile_review_verdicts.ts`, `build_human_review_sheet.ts`, `embed_bundle_documents.ts`, `extract_journal.ts` (verificado por `ls`). Piloto e campanha exigem novo "go" do mantenedor; custo e horas do plano (projeção de 110–138 agentes, teto 150, ~US$95–175, fila humana provavelmente acima de 200 itens em `key-review-v2`, esperada menor em v3) são projeções, não medidas.
- **Bundle de conteúdo validado**: só se produz após a campanha; hoje só é possível gerar bundle de ensaio `UNVALIDATED-DRY`, que o importador recusa fora de scratch.
- **Aplicação em produção**: a cadeia não foi aplicada; o preflight acima não foi executado.
- **API de estudos em produção**: não existe; o código ainda a prende ao modo dev. O simulado integral depende só do `subject id` (`bound = s.id === CGU_SUBJECT_ID`), então aparece quando a API existir em produção, depois dos BLOCKERs.
- **Flutter com configuração de produção**: base URL/build de produção só quando houver API; nenhuma mudança de Flutter/website é necessária para esta etapa.
- Follow-ups do plano §10: Voyage em produção para consultas, sincronizar no banco local as revisões corrigidas/substitutas, bundles incrementais, editorial em produção, backlogs cosmético e `currency-review`, retenção de telemetria.
- Ensaios (PG 15.8 `rehearse_pg15.sh`, `rehearse_prod_import.sh` com bundle real, adopt no clone) têm scripts, mas **resultados não registrados** em artefato versionado.

## 10. Referências

- Plano: `plans/2026-10-15_estudos-conteudo-para-producao.md` (§19 = decisões do mantenedor; onde divergir, vale §19 e o código).
- Decisão: DEC-STUDY-014 em `PROJECT_WIDE_DECISIONS.md`.
- Dossiers: `docs/kb/subsystems/data-ingestion-and-schema.md` (dono), `backend-api-and-motor2.md`, `auth-security-and-privacy.md`, `deployment-ci-and-operations.md`.
- Gerador e verificação do bundle: `scripts/studies/build_prod_apply.py` (`--check`), `scripts/studies/test_build_prod_apply.py`, `scripts/studies/ci/scratch_checks.sh`.

## 11. Exclusão de conta por autoatendimento: ordem, preflight e runbooks (19/10/2026)

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, §6.4, §8.4, §8.7) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1; vence o plano-base). Convenção de evidência deste capítulo: **[código]** lido no checkout; **[prod-RO]** consulta somente leitura em produção feita em 19/10/2026 pelo mantenedor, registrada no adendo §0 (não repetida por esta documentação); **[pendente]** fato que só o mantenedor pode obter. **Nada abaixo foi aplicado ou implantado em produção**: nem `supabase/migrations/20261018_exclusao_conta.sql`, nem a 0029, nem o backend com `/conta/*`, nem o frontend `/excluir-conta`. Os comandos são texto para o mantenedor; nenhum é executado pela documentação.

### 11.1 Ordem de produção (adendo v2, linha 4; vence o §6.4 do plano-base)

1. **API de estudos** com a allowlist da 0027 e `STUDY_COMMENTS_ENABLED=false` (a API chama `verify()` em toda requisição; aplicar o bundle antes derruba a API em 503). Nunca voltar a imagem para antes dessa allowlist (§4.1).
2. **Migração `public`** `supabase/migrations/20261018_exclusao_conta.sql` no SQL Editor (`psql -f` localmente; **não** usar `supabase migration up`: o arquivo grava versão em `schema_migrations` e dispara `STUDY_LEDGER_HISTORY_MISMATCH` no banco local). Idempotente. Antes dela, `GET /conta/exclusao-resumo` e `POST /conta/excluir` recusam com 503 `EXCLUSAO_INDISPONIVEL` sem efeito [código].
3. **Backend principal** com `/conta/*` e `ACCOUNT_DELETION_ENABLED=false` (rota presente, fluxo desligado; chaves `EXCLUSAO_MAX_LOTES`, `EXCLUSAO_JWT_EXPIRY_S` em `backend/.env.example`).
4. **Bundle `study` 0027-0029** aplicado pelo mantenedor (ou 0029 sozinha se 0027/0028 já estiverem lá), cada versão na própria transação, ledger no-op para as já aplicadas (§4.1). Sem a 0029 a RPC `public` recusa com `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` e o resumo falha fechado (503 no passo 0, sem signOut nem ban): o fluxo nunca apaga pela metade.
5. **Smoke** com uma conta de teste (inclusive uma com volume de estudo, quando existir), depois **flags**: `ACCOUNT_DELETION_ENABLED=true` e, separadamente, `STUDY_COMMENTS_ENABLED=true`.
6. **Frontend** com `/excluir-conta` e trocar a URL no Play Console (Data safety) e no app (`nofluxo_estudos/lib/data/links.dart` já aponta para `https://no-fluxo.crianex.com/excluir-conta` [código]).

**Bundle de produção: situação aberta.** `supabase/prod-apply/` contém hoje `study_chain_4fda74fbaabd.psql` (0001-0021, 0024-0026, 0028; **sem** 0027 e **sem** 0029), um bundle avulso que **não deve ser aplicado**. O bundle correto (`study_chain_f41da1264b9d.psql`, com 0027-0029) depende de regenerar com `scripts/studies/build_prod_apply.py`, o que exige OK explícito do mantenedor. **Não rodar `--prune-stale` sem esse OK** (apaga bundles anteriores; recuperáveis por git). Depois da geração: `build_prod_apply.py --check` verde e `scripts/studies/ci/scratch_checks.sh`/`rehearse_pg15.sh`.

### 11.2 Preflight somente leitura (plano §6.4 com as emendas do adendo)

Fatos já conhecidos [prod-RO, adendo §0 item 3] (não precisam ser refeitos, só reconferidos no dia):

- `supabase_auth_admin` (dono de `auth.users`, executa o `deleteUser` do GoTrue) **sem** `statement_timeout` próprio (`search_path=auth`, `idle_in_transaction_session_timeout=60000`); `authenticator` com 8 s e `safeupdate`. O orçamento dos lotes (1,5 s, 2.000 linhas) vale para 8 s.
- 3.725 usuários no Auth, **0** com dados de estudo; 0 autores editoriais; 0 `admin_actions`; **0 FKs de `storage` para `auth.users`**; `pg_cron` instalado; `postgres` pode apagar `auth.audit_log_entries` (106.991 linhas); `public.exclusoes_conta` não existe.

Conhecido (decisão do mantenedor / leitura somente leitura pela Management API, 2026-10-19):

- `JWT_EXPIRY` de produção = 3600 s (Management API) → `EXCLUSAO_JWT_EXPIRY_S=3600`; texto público "cerca de 1 h 10 min".
- Plano Supabase: Pro, backups diários retidos por 7 dias, PITR desligado — decisão do mantenedor 2026-10-19; **confirmar a troca de plano no Dashboard antes de ligar a exclusão**.
- Provedores de IA (só o site/Darcy): Google Gemini no plano pago (sem uso para melhorar produtos; registro de até 55 dias para abuso/obrigação legal; https://ai.google.dev/gemini-api/terms) e Maritaca/Sabiá (conteúdo descartado após a resposta; logs de erro até 30 dias; logs técnicos 18 meses; residência no Brasil; https://www.maritaca.ai/en/privacy). O app não envia dados a IA.

Ainda a executar ou obter (**[pendente]**):

- colunas suspeitas contra a allowlist do plano §5.3 (qualquer coluna fora da lista bloqueia o deploy); linhas legadas (`users.auth_id IS NULL`); colunas de `chat_*`; `storage.buckets`; `cron.job`; `pg_stat_activity`;
- `SELECT count(*) FROM study.comment_moderations;` (a 0027 recusa apagar quem tem essas linhas);
- SMTP próprio, template "Magic Link" **só** com `{{ .Token }}`, `MAILER_OTP_LENGTH` e intervalo mínimo entre emails (não legíveis por SQL);
- payload que o `mcp_agent` envia aos provedores de IA, para confirmar que não leva id de conta;
- e-mail da conta-sentinela (§11.3).

### 11.3 Conta-sentinela editorial e `transferir_autoria_editorial`

A exclusão recusa (409 `CONTA_COM_AUTORIA_EDITORIAL`) quem tem autoria editorial (`content_revisions.created_by`, `admin_actions`) ou histórico de moderação/suspensão emitida (`study._erase_refusal`). O mantenedor transfere essa autoria a uma conta-sentinela e só então o titular pode excluir. Hoje há 0 autores editoriais [prod-RO]; criar a sentinela é pré-requisito para o primeiro caso, não para ligar a flag.

1. Criar a conta pelo Dashboard (Auth > Add user) com um e-mail do domínio que o mantenedor controla (**[pendente]**: definir o e-mail) e marcá-la: `UPDATE auth.users SET raw_app_meta_data = raw_app_meta_data || '{"nofluxo_sentinela":"editorial"}'::jsonb WHERE id = '<uuid-da-sentinela>';` (a função exige exatamente esse marcador [código]).
2. Transferir, como `postgres`, numa sessão do SQL Editor: `SELECT study.transferir_autoria_editorial('<uuid-do-titular>', '<uuid-da-sentinela>');`. Troca `content_revisions.created_by`, `admin_actions.actor_id`, `comment_moderations.actor_id` (moderador/suspensão) e `comment_suspensions.actor_id/lifted_by`; devolve as contagens. O marcador próprio `study_private.authorship_transfer` autoriza só esse UPDATE, nunca um DELETE de aluno [código; adendo decisão b].
3. O titular repete a exclusão em `/excluir-conta`.

Não existe exclusão de **admin** do site por autoatendimento (409 `CONTA_ADMIN`).

### 11.4 Exclusão pelo Dashboard de um aluno pesado

A exclusão de usuário no Dashboard (e qualquer `deleteUser` do GoTrue) executa o trigger `BEFORE DELETE` da 0026, que passa a delegar a `study._erase_learner`, **sob `supabase_auth_admin`, sem `statement_timeout`**. Para um aluno com muito histórico isso trava as escritas dele (e a fila de lock em `auth.users`) durante toda a execução. É operação do mantenedor, aceita pelo adendo (decisão d). Prefira que o titular use `/excluir-conta` (lotes sob 8 s, depois `deleteUser` quase instantâneo) ou, para um aluno pesado, faça a exclusão em janela de baixo tráfego. Meta de ensaio: `DELETE FROM auth.users` de um aluno pesado já apagado pela RPC em menos de 200 ms (resultado do ensaio **não registrado** aqui).

### 11.5 Expurgo de `auth.audit_log_entries` por `pg_cron` (texto para o mantenedor; não aplicado)

A migração `public` cria `public.expurgar_auth_audit_log(p_limite integer DEFAULT 20000)` (só `postgres`; apaga entradas com mais de 6 meses em lotes de até `p_limite` e devolve a contagem). Ela **não** agenda nada. O agendamento fica com o mantenedor, depois da migração, no SQL Editor:

```sql
-- NÃO APLICADO. Executar como postgres depois de 20261018_exclusao_conta.sql.
SELECT cron.schedule('expurgar-auth-audit-log', '17 3 * * *', $$SELECT public.expurgar_auth_audit_log(20000)$$);
-- conferir:   SELECT jobid, schedule, command FROM cron.job WHERE jobname = 'expurgar-auth-audit-log';
-- desfazer:   SELECT cron.unschedule('expurgar-auth-audit-log');
```

Há 106.991 linhas hoje [prod-RO]; a primeira passada pode exigir várias execuções (uma por dia) ou chamadas manuais repetidas até a contagem zerar. O prazo de 6 meses é o do texto de privacidade (Marco Civil art. 15).

### 11.6 Runbook único das contas demo (comentários §8.4 + exclusão §8.4, ajustado pelo adendo de comentários API16)

Executado pelo mantenedor antes de cada envio às lojas e depois de cada rodada de revisão. O revisor **pode** excluir a conta demo; não há recusa especial.

1. **Contas.** **A** (navegar: estudo, comentários, denúncia, bloqueio) e **B** (testar a exclusão) existem em produção com e-mail/senha do `store/LISTING.md` (senha fora do git). Conta **C**, só do mantenedor e fora das notas, é autora do comentário semeado.
2. **Item da demo.** O item das notas é um item de **Cálculo 1** com o gate `university_review` (a API de produção ainda não oferece simulado integral; o plano-base falava de simulado e foi corrigido pelo adendo de comentários, API16). A e B respondem algumas questões e leem teorias **na revisão publicada atual** desse item (mesmo predicado de `commentsGate` em `community.ts`).
3. **A sem aceite das regras** (o revisor vê a tela de aceite) e sem bloqueio/denúncia sobre C; comentário de C no item, `visible` (se uma rodada anterior o deixou `held`/`hidden`, o moderador o devolve a `visible` pelo painel).
4. **Recriar A e/ou B** quando o revisor as excluiu ou quando A já aceitou/denunciou/bloqueou: cadastro pelo site e confirmação do e-mail. Excluir a conta antiga **pelo Dashboard** (Auth > Users > Delete) funciona hoje: roda o trigger da 0026/0027 (e, depois da 0029, `study._erase_learner`) e apaga os dados de estudo; mas o trigger cuida só do `study`; o lado `public` e o Storage dependem das FKs/cascatas existentes e não passam pelas funções de `exclusao_conta_*` [inferido; conferir no ensaio antes de confiar].  Depois que `/excluir-conta` estiver no ar, excluir pela própria página (é também o teste do fluxo). Ver §11.4 para o aviso de tempo.
5. Mensagem de teste no Telegram e painel de moderação em produção (plano de comentários §5.6); login no app com A e com B.
6. Consulta somente leitura de conferência: a do plano de comentários §8.4 (`BEGIN READ ONLY; ... ROLLBACK;`), com `:demo`=A, `:other`=C, `:item`.

### 11.7 Checklist manual pós-implantação (plano §8.7)

Conta de teste: página abre deslogada com h1 e passos no HTML; fluxo com senha -> resumo -> reautenticação -> protocolo -> EXCLUIR -> 200 e o mesmo protocolo; consultas somente leitura (nenhuma linha do `auth_id`, `exclusoes_conta` em `login_removido` e depois `concluida` com `auth_id_pendente NULL`, Storage vazio, usuário ausente do Auth); outra aba e o app deslogam; repetir com Google (incluindo escolher **outra** conta, que deve abortar) e com o código por e-mail aberto em outro aparelho; admin -> 409; autor editorial -> 409, transferência (§11.3), nova tentativa -> 200; flag desligada -> 503; duas abas com troca de conta -> nenhuma exclusão; recriar as contas demo (§11.6).

### 11.8 Estado

Fonte e testes presentes no checkout (backend `conta_exclusao*.ts`, `conta_controller.ts`, `reconciliar_exclusoes.ts`; frontend `excluir-conta/`, `components/conta/`, serviços de reautenticação; SQL `test_account_erasure.sql`); o gate local do GoTrue (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`) existe, mas seus resultados e os dos ensaios SQL **não** estão registrados em artefato versionado por este capítulo. Produção: nada aplicado, nada implantado, nenhuma flag ligada.
