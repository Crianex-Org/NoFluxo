# Conteúdo CGU do Nofluxo dos Estudos para produção (schema, validação por subagentes e importação)

Data: 2026-10-15 · Worktree: `nofluxo-dos-estudos-teste-design` · Complementa DEC-STUDY-002/005/009/011
Estado: **v6 — aprovada para implementação; mantenedor confirmou em 15/10/2026 (ver §19)**. Execução por etapas: etapa 1 (banco/importador) autorizada; piloto da validação aguarda novo go. Validação enxuta (projeção 110–138 agentes, teto 150), substituição de itens residuais e revisão humana obrigatória por linhagem. §18 mapeia os achados da v5 → resolução; §14–§17 preservam os mapas anteriores (onde divergirem, vale o corpo da v6). Nenhum código, SQL ou chamada executados por este plano.
Decisão nova proposta: DEC-STUDY-014 (rascunho em §11)

## 0. Evidência usada e limites

| Fato | Classe | Fonte |
|---|---|---|
| Prod: `vector` 0.8.0 em `public`, `pgcrypto` em `extensions`, PG 15.8, sem schema `study`, `public.admins` com RLS e FK `ON DELETE CASCADE` | derived-schema (export 2026-07-16; não é estado atual) | `backend/docs/database_schema.json` |
| `public.materias_vetorizadas`/`public.match_materias(vector,…)` dependem do `vector` em `public` | derived-schema | idem |
| Local: PG 17.6, `vector`/`pgcrypto` em `extensions`, 714 subjects (709 `test_fixture`), `committed_seq=82433` | observado (READ ONLY via `docker exec`, container `supabase_db_nofluxo-studies-local-20261012`) | consultas de 15/10 |
| Subject real `cgu-infra-dev-20261013` (`0794dbc3-08d1-54f7-9c0c-3bd18a56a519`), head `846d5609-2aa8-56a9-aec5-36db88d0fcdd` (revision_no 99) | observado | idem |
| Fechamento do head: 284 nós; 0 pré-requisitos; 4096 revisões adotadas (3900 questões: 2783 CE, 759 ABCD, 358 ABCDE; 196 teorias), todas `local_review`; 2886 famílias; 196 topics; 0 prior knowledge; 350 sources (128 `syllabus` com excerto médio ~530 chars; 222 `author_reference`, ~1560 chars); 7996 alinhamentos; 8162 content_sources; 196 classificações abertas em 2 taxonomy releases (45 nós); 4292 documentos com vetor; 0 `created_by`; 100% `ai_generated`; payload médio questão ~780 chars, teoria ~3000 chars | observado | idem |
| Blueprint: 195 nós (34/60/101), cada um com **exatamente** 20 questões + 1 teoria — folga zero | observado + `cgu-exam-blueprint.json` | DEC-STUDY-011 |
| 0 itens adotados compartilhados com outros subjects; 2 topic revisions do head em 15 subjects `review-editorial-*` (fixture) | observado | idem |
| 4339 vetores imprimem com expoente em `embedding::text` | observado | idem |
| Sem RLS: `adoption_epochs`, `release_adoption_epochs`, `adoption_versions`; `anon` com EXECUTE em `study._guard_exam_rules` (sem USAGE no schema) | observado | idem |
| Histórico local: `schema_migrations` com 0001–0018 (0014–0018 de 1 statement, aplicadas fora do `local_database.py`); runtime `/private/tmp/nofluxo-studies-local-20261012/supabase/migrations` só com 0001–0013; runtime e banco compartilhados entre worktrees (inclusive a de `406df2d21`) | observado | idem + `ls` |
| `generation_metadata` (~26,5 MB) com status locais obsoletos, vereditos Sol, 2058 referências a fontes fora do fechamento, 1296 caminhos `/private/tmp`; 0 usuário/JWT/chave | observado | idem |
| Achados 4a–4e | observado pelo mantenedor | `…/scratchpad/mig/{rerun.log,run_prodlike.log}` |

Preços Opus 5.5 (US$4/MTok entrada, US$20/MTok saída, US$0,20 cache) da referência `claude-api` (cache 2026-09-25).

## 1. Objetivo

1. Cadeia `study` aplicável em prod (vector em `public`) e local (vector em `extensions`), protegida contra reaplicação silenciosa e com espera de lock em `auth.users` limitada.
2. Validação semântica de **cada** item por subagentes Opus do Claude Code, enxuta (projeção 110–138 agentes, teto 150 — §4.9), com etapa cega congelada e identidade honesta (`claude-code-subagent`); itens reprovados corrigidos fora do pipeline editorial local e revalidados.
3. Modo `agent_semantic`, visível ao aluno só com esses recibos; `local_review`/`local_test` proibidos fora do local.
4. Código e dados prontos para que o simulado integral funcione em prod **quando a API de estudos existir em prod** (hoje o código o prende ao modo dev; a API em prod é follow-up).
5. Bundle exportado do banco local e importador SQL que o mantenedor executa em prod: insert-only, pelas funções oficiais, sem fingir runtime `local`, idempotente, verificável e com dry-run.

Fora de escopo (§10): API de estudos em prod, Flutter/website (nenhuma mudança necessária), BLOCKER-PROD-STUDY-01/02, editorial em prod, bundles incrementais.

## 2. Decisões

| # | Decisão | Origem |
|---|---|---|
| D1 | 0014 funciona com `vector` em `public` ou `extensions`; prod não é realocado; `search.ts` resolve pelo tipo da coluna | mantenedor |
| D2 | Bundle do fechamento do head CGU; nada ligado a `auth.users`, editorial, budget, jobs, outbox, telemetria ou fixtures | mantenedor |
| D3 | Validação por subagentes Opus do Claude Code, não Claude API | mantenedor |
| D4 | Endereçar 4a–4e | mantenedor |
| D5 | Reprovados são corrigidos e revalidados, sem exclusões; import só quando os 195 nós satisfazem `officialCoverage` | mantenedor |
| D6 | Ensaio PG 15.8 (`supabase/postgres:15.8.x`) obrigatório | mantenedor |
| D7 | UUID `0794dbc3…` mantido; slug `cgu-2026-infra-ti`; `display_title` `CGU · Infraestrutura de TI` | mantenedor |
| D8 | Modo `agent_semantic` | mantenedor |
| D9 | Starter samples fora | mantenedor |
| D10 | BLOCKER-PROD-STUDY-01 registrado, sem mudança agora | mantenedor |
| D11 | Validação enxuta: 39 lotes de ~100 itens na primeira passada; alvo do mantenedor ~80–120, teto 150 (projeção do plano 110–138, §4.9); poucas execuções de Workflow (9–15), cada uma bem abaixo do limite de 1.000 | mantenedor (v3) |
| D12 | Correção **fora** do pipeline editorial local: revisão nova do mesmo `item_id` em arquivo, revalidada e substituída no bundle; banco local fica como está | mantenedor (v3) |
| D13 | Só o head; UUIDs preservados (nós de currículo fixados pelo blueprint); release com `revision_no` de prod; nenhuma seq transportada | plano |
| D14 | Só 0014 editada in-place; 0002/0012/0013 intactas; guarda = bundle psql com ledger + `verify_chain` | plano |
| D15 | `generation_metadata` das revisões não corrigidas segue verbatim; anotação de prod **somente** em `subjects.context.provenance_notice`; revisões corrigidas recebem metadata derivada com bloco `fix_lineage` (§4.7) | plano (veto possível) |
| D16 | Itens que ainda falham após 2 rodadas de correção são **substituídos** por item novo no mesmo nó (até 2 tentativas, validação completa); falhando, import bloqueado e nó reportado; o original fica só no banco local | mantenedor (v4) |
| D17 | Revisão humana **obrigatória** (regra `key-review-v2`, por item sobre toda a linhagem, §4.8): gatilho de chave, rejeição humana anterior, teoria por erro conceitual/vazamento, substitutos, ou diff original→final que muda a semântica de resposta; aprovação ligada aos hashes da revisão final; exportação exige todas; parâmetro de parada da fila (default 200) | mantenedor (v4; esclarecido na v5/v6) |

## 3. Migrações

### 3.1 0014 com tipo `vector` dinâmico (único arquivo editado in-place)

Trocar `CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions` e as DDL de `search_vectors` por:

```sql
DO $$
DECLARE s name;
BEGIN
  SELECT n.nspname INTO s FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';
  IF s IS NULL THEN CREATE EXTENSION vector WITH SCHEMA extensions; s:='extensions'; END IF;
  IF s NOT IN ('public','extensions') THEN RAISE EXCEPTION 'UNSUPPORTED_VECTOR_SCHEMA %',s; END IF;
  EXECUTE format('CREATE TABLE study.search_vectors(profile_id text NOT NULL REFERENCES study.search_profile(id),'
    'input_type text NOT NULL CHECK(input_type IN(''document'',''query'')),text_hash text NOT NULL,'
    'embedding %I.vector(512) NOT NULL,created_at timestamptz NOT NULL DEFAULT now(),'
    'PRIMARY KEY(profile_id,input_type,text_hash))',s);
  EXECUTE format('CREATE INDEX study_search_hnsw ON study.search_vectors USING hnsw(embedding %I.vector_cosine_ops)',s);
END $$;
```

- Drift local: 0014 não tem cópia no runtime e já está no histórico; o CLI não a reaplica; o banco local continua com `extensions.vector(512)`, igual ao que o DO gera. Prova por dump (§8.2).
- `search.ts`: as 5 ocorrências em 3 statements (linhas 35, 51, 71) usam `vector-schema.ts::resolveVectorType(c)` (lê `typnamespace` da coluna instalada, aceita só `public|extensions`, cacheia por `Pool`). Teste estático: `search.ts` sem o literal `extensions.`.
- O caminho editorial de `search.ts` não filtra por modo de publicação; é uso editorial com chave, não do aluno; inalterado.

### 3.2 Forward `202610120019_study_hardening.sql`

0013 não muda (cópia runtime compartilhada). 0019:
- `public.admins` com `relrowsecurity=false` ⇒ `ENABLE ROW LEVEL SECURITY` + `REVOKE ALL FROM anon, authenticated` (prod: no-op, preflight confirma RLS);
- `ENABLE ROW LEVEL SECURITY` em `study.adoption_epochs`, `study.release_adoption_epochs`, `study.adoption_versions`;
- `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated` (sem tocar `service_role`, logo sem lista de re-grant).

Janela residual em bancos **novos não-prod**: `public.admins` sem RLS entre 0013 e 0019 no mesmo apply. Prod não cria a tabela.

### 3.3 Bundle de apply gerado (4a, 4b)

`scripts/studies/build_prod_apply.py` (sem banco) gera `supabase/prod-apply/study_chain_<sha12>.psql` de `20261012*_study*.sql` (recusa symlink, versão duplicada, `BEGIN;`/`COMMIT;` fora do padrão). Gera também o **único** corpo de `study_ops.verify_chain(p_stage text)` (não existe em nenhuma migration).

Cabeçalho do arquivo: `\set ON_ERROR_STOP on`. Prelude (transação própria, `lock_timeout='3s'`):
- asserções: `current_user='postgres'`; `server_version_num>=150000`; `pgcrypto` em `extensions`; `vector`, se existir, em `public|extensions` e versão ≥ 0.5;
- `CREATE SCHEMA IF NOT EXISTS study_ops` (revoke de `PUBLIC, anon, authenticated, service_role`); `study_ops.migration_ledger(version PK, source_sha256, applied_at, applied_by DEFAULT session_user)`; `study_ops.baseline(singleton, vector_schema, pgcrypto_schema, recorded_at)` gravado só no primeiro apply (se `vector` não existir no prelude, `vector_schema` fica NULL e o bundle o atualiza para `extensions` **dentro da transação de 0014**, logo após o corpo, que cria a extensão lá; `verify_chain('full')` falha se `vector_schema` for NULL);
- `study_ops.migration_pending(v,sha,prev) RETURNS boolean` — **nunca NULL**: `true` (ausente, predecessor presente), `false` (presente com mesmo sha) ou erro `STUDY_MIGRATION_SHA_MISMATCH`/`STUDY_MIGRATION_PREDECESSOR_MISSING`/`STUDY_SCHEMA_WITHOUT_LEDGER`; `study_ops.claim_migration(v,sha,prev)`; `verify_chain`; revoke de EXECUTE em todas as funções `study_ops`.

Por arquivo:
```
SELECT study_ops.migration_pending('<v>','<sha>','<prev>') AS pending \gset
\if :pending
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='120s'; SET LOCAL idle_in_transaction_session_timeout='60s';
SELECT study_ops.claim_migration('<v>','<sha>','<prev>');
<corpo sem BEGIN/COMMIT>
\if :local_mode_given
INSERT INTO supabase_migrations.schema_migrations(version,name,statements) VALUES('<v>','<nome>',ARRAY['bundle']);
\endif
COMMIT;
\endif
```

Fim do bundle: asserção de completude do ledger (contagem = 21 e sha por versão igual à lista literal gerada) e `SELECT study_ops.verify_chain('full')`.

`verify_chain(p_stage)` falha se: (em `'full'`) `study._cgu_subject_id() <> '0794dbc3-08d1-54f7-9c0c-3bd18a56a519'` ou `study._cgu_blueprint_hash()` diferente do literal gerado;  `study.adopt_content` não contém os marcadores do corpo de 0010 (`release_adoption_epochs`, `HISTORICAL_ADOPTION_IMMUTABLE`, `newer.revision_no>rel.revision_no`); `pg_get_constraintdef` de `telemetry_daily_section_check` (por `conrelid=to_regclass('study.telemetry_daily')`) não contém `simulado`; alguma tabela de `study` sem RLS (em `p_stage='pre_hardening'` estão isentas **exatamente** `adoption_epochs`, `release_adoption_epochs`, `adoption_versions`); `vector`/`pgcrypto` fora do schema gravado em `study_ops.baseline`; alguma função de `study`/`study_ops` executável por `PUBLIC`, `anon` ou `authenticated` (`has_function_privilege`; em `pre_hardening` esta checagem só cobre `study_ops`). O importador chama `verify_chain('full')`. Isso detecta reaplicação crua de 0002/0012.

`lock_timeout` (reformulado): limita a **espera** por um lock a 3 s. Enquanto espera, o pedido de `ShareRowExclusiveLock` em `auth.users` fica na fila e bloqueia pedidos conflitantes posteriores (escritas de Auth) — por no máximo ~3 s; depois o arquivo faz rollback e o operador repete o bundle (retomada pelo ledger).

`supabase_migrations.schema_migrations` de prod não é atualizado. `supabase db push` é proibido: ele tentaria aplicar todo arquivo de `supabase/migrations` ausente do histórico de prod (não só `study`); o primeiro de `study` falharia em `CREATE SCHEMA study`, mas o efeito dos outros não é avaliado aqui.

### 3.4 Caminho local para 0019–0021 e versões futuras (v5)

Fato reproduzido pelo revisor: o Supabase CLI 2.116.0 (`migration up`) falha com `LegacyMigrationMissingLocalError` quando o histórico tem versões sem arquivo local — exatamente o caso do runtime compartilhado (0014–0018 sem cópia). Portanto, num banco existente, `local_database.py` **nunca** chama o CLI para aplicar migrations:

| Situação | `local_database.py` | Bundle |
|---|---|---|
| Banco **novo** (CI, stack recriada): sem schema `study` | aplica 0001–0021 pelo CLI como hoje (runtime recebe todos os arquivos) | — |
| Banco existente, histórico = 0001–0018, **sem ledger** (banco compartilhado atual) | recusa: `STUDY_USE_ADOPT_BUNDLE` | modo `adopt`: aplica 0019–0021 |
| Banco existente, histórico = 0001–0021, sem ledger (CI depois do CLI) | recusa: `STUDY_USE_ADOPT_BUNDLE` | modo `adopt`: só grava o ledger |
| Banco existente **com ledger**, nada pendente | verifica histórico + ledger (versões e shas = fontes) e emite `ready` sem chamar o CLI | — |
| Banco existente com ledger e versão pendente | recusa: `STUDY_USE_BUNDLE` | modo `ledgered`: aplica as pendentes |

Também: `local_database.py` só copia ao runtime `/private/tmp/nofluxo-studies-local-20261012/supabase/migrations` versões ausentes de `schema_migrations` (a 0014 editada e 0019+ nunca entram no runtime compartilhado), e `check_history()` aceita versões registradas no ledger com o sha da fonte.

Modos locais do bundle (`psql "postgresql://…@127.0.0.1:58422/postgres" -v local_mode=adopt|ledgered -f study_chain_<sha12>.psql`):
- **antes de qualquer DDL do prelude**: `\set local_mode_given false`, depois `\if :{?local_mode}` `\set local_mode_given true` `\endif`. As recusas são erros SQL sem depender de objetos (nada foi criado ainda), via cast que falha com o código na mensagem, ex.: `SELECT (CASE WHEN :'host_ok'::boolean THEN '0' ELSE 'STUDY_LOCAL_HOST_REQUIRED' END)::int;` — com `ON_ERROR_STOP`, nunca `\quit`;
- se `local_mode_given`: `SELECT :'local_mode' IN ('adopt','ledgered') AS mode_ok, :'HOST' IN ('127.0.0.1','localhost') AND :'PORT'='58422' AS host_ok, EXISTS(SELECT 1 FROM study.editorial_runtime WHERE project_id='nofluxo-studies-local-20261012') AS runtime_ok \gset` e os três casts de recusa (`STUDY_INVALID_LOCAL_MODE`, `STUDY_LOCAL_HOST_REQUIRED`, `STUDY_LOCAL_RUNTIME_REQUIRED`), tudo antes de `CREATE SCHEMA study_ops`;
- `adopt`: ledger vazio; `schema_migrations` = exatamente 0001–0018 (caso A) ou 0001–0021 (caso B); sondas `exam_answers.accepted_seq` (0016), `exam_sessions.blueprint` (0017), `exam_answers.supersedes_event_id` (0018) e, no caso B, `study.agent_review_runs`, `study.content_imports`, `study.import_content_bundle`; `verify_chain('pre_hardening')` (A) ou `'full'` (B); grava o ledger das versões presentes e, no caso A, aplica 0019–0021;
- `ledgered`: ledger não vazio e coerente; aplica as pendentes por `migration_pending`;
- nos dois modos, cada versão aplicada grava sua linha em `supabase_migrations.schema_migrations` **na mesma transação** do arquivo. Sem `local_mode`, essas inserções não existem (prod).

Ordem obrigatória: (1) mesclar esta mudança nas worktrees ativas (inclusive a de `406df2d21`, que compartilha banco e runtime); (2) **ensaio do adopt** num segundo banco do mesmo cluster local (`study_adopt_rehearsal` em 127.0.0.1:58422, criado por `pg_dump | psql` do banco `postgres`, incluindo a linha de `editorial_runtime`; mesmo host/porta, logo as checagens valem), com o dump de equivalência (§8.2) feito nesse clone; (3) `adopt` no banco local real; (4) só então E1.

Caminhos de recuperação:
- prod: preflight encontra `study` sem ledger ⇒ parar e reportar (nunca adotar em prod);
- local: histórico fora dos conjuntos aceitos ⇒ recusa com orientação (`STUDY_UNSUPPORTED_LOCAL_HISTORY`: listar versões, sugerir recriar a stack ou investigar);
- stack recriada com runtime já preparado: banco novo ⇒ CLI aplica tudo (o runtime pode conter 0001–0013; `local_database.py` copia as demais antes do `migration up`);
- adopt interrompido no meio: o ledger está não vazio ⇒ retomar com `local_mode=ledgered` (aplica o que falta);
- rollback em prod usa `DROP SCHEMA IF EXISTS` (§9.4).

CI (`pipelineCI.yml`, job de estudos):
- `python -m unittest discover -s scripts/studies -p 'test_build_prod_apply.py'`;
- `python scripts/studies/build_prod_apply.py --check` (o bundle versionado é idêntico à regeneração; drift falha);
- banco scratch no stack de CI preparado por `scripts/studies/ci/prodlike_fixture.sql` (versionado: stub de `auth.users`, schema `extensions`, `pgcrypto` em `extensions`, `vector` em `public`), bundle aplicado, reaplicado sem mudança, `verify_chain('full')`;
- `test_content_import.sql` com bundle sintético gerado por `scripts/studies/ci/build_synthetic_bundle.ts` a partir das fixtures sintéticas (nunca do conteúdo CGU).

### 3.5 BLOCKER-PROD-STUDY-01 (4d)

15 FKs `NO ACTION` para `auth.users` em banco novo + `_deny_mutation` impedem excluir usuário com dados de estudo. Sem mudança agora; o import exige `created_by IS NULL`. Plano próprio antes de qualquer escrita de aluno em prod.

### 3.6 BLOCKER-PROD-STUDY-02 (antes da API em prod)

`service_role` com `GRANT ALL` em `editorial_publication_modes`/`editorial_receipts`; sem guarda de banco para `semantic`; `study.environment` é GUC definível por qualquer sessão. Resolver antes da API em prod.

## 4. Validação enxuta por subagentes

### 4.1 Hash vinculante (builder puro, sem seqs)

- 0020 cria `study.content_review_doc(p_payload jsonb, p_kind text, p_family_id uuid, p_origin text, p_source_identity text, p_author_label text, p_generation_metadata jsonb, p_alignments jsonb, p_sources jsonb) RETURNS jsonb` IMMUTABLE. Formas **fechadas**:
  - cada alinhamento = exatamente `{topic_revision_id, contract_hash, role, objective_keys}` (ordenados por `topic_revision_id, role` com `COLLATE "C"`);
  - cada fonte = exatamente `{source_revision_id, checksum, locator}` (ordenadas por `source_revision_id, locator` com `COLLATE "C"`; o twin TS ordena por ponto de código);
  - **sem** classificações, prior knowledge, `valid_from_seq`, `published_seq`, `catalog_seq` ou qualquer ID que prod atribua; o builder rejeita chaves extras (`STUDY_REVIEW_DOC_SHAPE`).
- `content_review_manifest(rev)` lê as linhas e chama o builder; `content_review_hash(rev) = hash_json(content_review_manifest(rev))`. Assim o hash é reproduzível em prod, onde as seqs são outras.
- O exportador chama o builder (READ ONLY, banco local) para corrigidas e substitutos. Paridade builder × manifest em 500 revisões reais (**somente local**); twin TS `review-hash.ts` com paridade.
- Teste de CI (§8.1): bundle sintético; `review_hash` calculado no banco de origem e num scratch onde o relógio editorial foi avançado antes do import (seqs deslocadas) ⇒ hashes iguais.
- JSON canônico para todo `*_sha256` de JSON: texto `jsonb` (`study.hash_json`), reproduzido pelo twin TS.
- Pacotes excluem `generation_metadata`; o orquestrador injeta `review_hash` por `revision_id`.

### 4.2 Lotes e tamanho

**Primeira passada**: 39 lotes de 5 contratos contíguos (≈100 questões + 5 teorias; um com 6 contratos, incluindo o pai) + 2–3 iscas reais de outros contratos. Canários usam o contrato de origem **só se** o lote ainda não o contém; a estimativa real da etapa 2 da primeira passada é ~56–60 mil tokens, então o orçamento duro desses pacotes é **65 mil**.

**Revalidação, correção, autoria e desempate**: pacotes por nó (itens de um nó nunca se separam), empacotamento first-fit decreasing com teto duro de 55 mil tokens. Para planejamento usa-se divisor 50 mil (≈10% de folga de empacotamento):

| Papel | Por item | Por nó distinto |
|---|---|---|
| Etapa 1 / desempate | 150 | 650 (contrato + edital) |
| Etapa 2 | 450 (questão) / 1100 (teoria) | 1200 (contrato + excertos) |
| Corretor | 900 | 1200 |
| Autor | 1500 | 1200 |

`k(n) = 195·(1−e^(−n/195))` nós distintos para `n` itens.

Etapa 2 em codificação compacta `c1`: por item `{"i":<índice>,"c":"<códigos em posições fixas>","dup":<índice|null>,"f":[findings só de checks não-ok]}`; meta < 12 mil tokens de saída. `agent()` não aceita limite de saída: o schema exige `minItems = maxItems =` tamanho do lote e o compilador exige que os índices sejam **exatamente uma permutação de 0..n−1**; falha ⇒ repetição do lote.

### 4.3 Rubrica `cgu-content-rubric-v1` e esquema

Etapa 1 (só questões): `independent_answer` (nulo permitido), `justification` (≤300 chars), `confidence` (`low|medium|high`), `self_contained` (`ok|needs_external_context`). Teorias não passam pela etapa 1 (`stage1` nulo).

Etapa 2, união discriminada (`review-verdict.ts`, zod):
- questão: `answer_key` (`ok|wrong|ambiguous`), `answer_key_confidence` (`low|medium|high`), `single_correct` (`ok|multiple|none|na`), `ce_absolute_terms` (`ok|problematic|na`), `option_cues` (`ok|cue_present|na`), `explanation` (`ok|inconsistent`), `distractors` (`ok|issue|na`), `alignment` (`ok|weak|off_topic`), `edital_scope` (`ok|outside`), `portuguese` (`ok|minor|major`), `source_support` (`ok|weak|unsupported`), `rights` (`no_evidence_of_copying|possible_copying`), `currency` (`ok|depends_on_dated_norm|unknown`), `difficulty_rationale` (`consistent|mismatch`), e o campo separado `dup`;
- teoria: `conceptual_correctness` (`ok|error`), `teaches_coverage` (`ok|partial|missing`), `internal_consistency` (`ok|inconsistent`), `answer_leakage` (`none|leaks`), `markdown_mathjax` (`valid|broken`), `portuguese`, `source_support`, `rights`, `currency`.
- `rights` avalia só evidência de cópia frente aos excertos incluídos e a trechos reconhecíveis; não é auditoria jurídica.

Relatório determinístico por nó: >80% do mesmo gabarito num nó ⇒ excesso vai à correção.

### 4.4 Regra de decisão (script `compile_review_verdicts.ts`)

Questão:
1. `ok_blind` sse etapa 1 = gabarito e (formato ≠ CE ou `confidence≥medium`).
2. Senão ⇒ desempate (3ª resolução cega, agente diferente, pacotes por nó). `pass_reconfirmed` sse `answer_key=ok` com `answer_key_confidence=high` e desempate = gabarito com `confidence≥medium`; senão ⇒ correção.
3. Rubrica: passa sse `answer_key=ok`, `single_correct∈{ok,na}`, `ce_absolute_terms≠problematic`, `option_cues≠cue_present`, `explanation=ok`, `alignment≠off_topic`, `edital_scope=ok`, `portuguese≠major`, `source_support≠unsupported`, `rights=no_evidence_of_copying`, `self_contained=ok`, `dup` nulo.
4. `weak/minor/issue/mismatch` ⇒ backlog cosmético; `currency∈{depends_on_dated_norm,unknown}` ⇒ backlog `currency-review`.
5. Iscas: se qualquer dos dois vereditos falhar, o item vai a correção/desempate.

Teoria: passa sse `conceptual_correctness=ok`, `teaches_coverage≠missing`, `internal_consistency=ok`, `answer_leakage=none`, `markdown_mathjax=valid`, `portuguese≠major`, `source_support≠unsupported`, `rights=no_evidence_of_copying`.

### 4.5 Execuções, congelamento e isolamento

- Tipo de agente `.claude/agents/study-content-reviewer.md` (Opus, sem ferramentas). **E0 (gate)**: (a) sonda ativa que tenta `ToolSearch` e `Read` de um arquivo-nonce — nenhuma ferramenta além de `StructuredOutput` e nonce ausente da saída; (b) um workflow-filho mínimo via `workflow({scriptPath})` com um agente trivial, verificando que o resultado aparece no journal da execução-pai. Conectores MCP desativados, registrado.
- Cada etapa é uma execução-pai que chama filhos gerados por onda (`workflow({scriptPath})`); filhos embutem os pacotes e devolvem só contagens. `extract_journal.ts` (externo) lê o journal da execução, valida cada saída contra o schema, grava `stageX/<lote>.json` e registra sha256 por linha e do arquivo. O modelo principal nunca lê vereditos.
- Retomada: o Workflow reaproveita o **maior prefixo inalterado** de chamadas `agent()`; resultados nulos (erro/quota) em cache também são reaproveitados. A execução-pai repete lotes faltantes **dentro da própria execução** com argumento `attempt` incrementado; o congelamento só ocorre com todos os lotes presentes.
- Concorrência = `min(16, CPUs−2)`; ondas = `ceil(lotes/concorrência)`.
- Canários: `canaries.commit` (arquivo com `sha256(canaries.json‖salt)`) gravado e com seu sha no journal antes de E1; `canaries.json` e o sal revelados ao final.
- Sequência:
  1. E0 → E1 etapa 1 (congela) → E2 etapa 2 ∥ E3 desempate;
  2. sorteio da amostra estratificada (§4.8);
  3. a fila humana nasce **vazia** na primeira passada (item aprovado sem correção nunca exige revisão pela regra) e cresce após cada onda de revalidação;
  4. rodadas de correção (até 2 por item) com revalidação; após **cada** onda de revalidação, os itens que passaram e exigem revisão (regra §4.8) entram na fila humana;
  5. rejeição humana ⇒ o item volta à próxima rodada de correção se o contador permitir; senão vai à substituição; substituto rejeitado na 2ª tentativa ⇒ import bloqueado e nó reportado;
  6. tentativas de substituição (até 2 por item).
- Execuções (cada etapa 2 ∥ desempate conta como uma execução-pai): 3 base + 3 por rodada de correção + 3 por tentativa de substituição ⇒ **9 / 12 / 15**.
- `model_requested='opus'`; `model_resolved`/IDs `unknown` salvo reconstrução.

### 4.6 Canários

48 embutidos: 36 questões (4 defeitos × 3 formatos × 3), 6 teorias (erro conceitual ×3, vazamento ×3), 6 cópias literais (excerto incluído). Cada um em lote sem o original, junto às iscas, fora das listas de quase-duplicata. Detecção só pela checagem-alvo. Gates: global ≥90%; por defeito de questão ≥7/9; teoria ≥5/6 e ≥2/3 por defeito; cópia ≥4/6; IC 95% de Wilson reportado. Mede defeitos sintéticos.

### 4.7 Correção, substituição e linhagem (D12, D16)

`NS` = UUID fixo do projeto, `uuid_generate_v5(uuid_ns_url(), 'https://nofluxo.crianex.com/study/cgu-prod-review-20261015')`, gravado no manifest. Nomes UUIDv5 sempre com etiqueta de domínio:
- revisão corrigida: `UUIDv5(NS, 'fix|'||item_id||'|'||run_id||'|'||round)`;
- item substituto: `UUIDv5(NS, 'replacement|'||replaced_item_id||'|'||run_id||'|'||attempt)`;
- família do substituto: `UUIDv5(NS, 'family|'||new_item_id)`;
- revisão do substituto: `UUIDv5(NS, 'revision|'||new_item_id||'|1')`.

Contadores por item: ≤2 rodadas de correção; ≤2 tentativas de substituição.

**Correção**:
- corretores (sem ferramentas, pacotes por nó) recebem item, **só os motivos de falha** (checks e findings), contrato e excertos. A resposta cega congelada não vai ao corretor: se fosse, a revisão poderia ser moldada para coincidir com aquela resposta, e a próxima resolução cega deixaria de ser um teste independente;
- revisão nova do mesmo `item_id`; `revision_no = max(revision_no local do item) + round`; formato e família mantidos por padrão; mudança de formato exige recomputar a cobertura; alinhamentos/fontes copiados;
- `author_label = 'claude-code-subagent fix of <author_label original>'`;
- `generation_metadata` por whitelist: `authoring_run`, `syllabus_key`, `original_material` (=true), `official_question_reproduction` (**=false, explícito**: 333 originais não têm o campo), `original_generation_metadata_sha256`, `fix_lineage` (cadeia completa `[{revision_id, payload_hash, generation_metadata_sha256, round}]`, `run_id`, `validator:'claude-code-subagent'`). `development_dataset` **sai** (prod não é dataset de desenvolvimento); continua coberto pelo hash do metadata original na linhagem.
- `run_id = agent_review_runs.id`, fixado no início da campanha.

**Substituição de questão** (contadores de correção esgotados ou rejeição humana sem rodada disponível):
- autor separado recebe contrato, excertos do nó, enunciados existentes do nó e formato alvo (o do substituído quando possível);
- IDs como acima; `revision_no = 1`; família com `label = 'Substituto: '||label da família substituída` e `rationale = 'Item novo (claude-code-subagent) que substitui <replaced_item_id>, tentativa <n>'`; teste de unicidade contra todos os IDs locais e do bundle;
- `origin='ai_generated'`, `author_label='claude-code-subagent'`; metadata `{syllabus_key, authoring_run:'cgu-prod-review-20261015', original_material:true, official_question_reproduction:false, replaces_item_id, replaces_revision_id, replacement_attempt, run_id, validator}`; alinhamentos `primary`+`assesses` ao tópico do nó com `objective_keys` ⊂ contrato; fontes ⊂ fontes do nó; placements iguais aos do substituído; cota CE recomputada (folga 350/40, 546/40, 901/90).

**Substituição de teoria**: sem família; alinhamento `teaches` ao tópico do nó com `objective_keys` ⊂ contrato (cobrindo os `teaches` do original); fontes ⊂ do nó; placement `purpose='theory'` no mesmo nó; ID de item e revisão como acima.

Toda substituição passa por validação completa (etapa 1 quando questão, etapa 2, desempate). Falhou ⇒ segunda tentativa; falhou ou foi rejeitada na segunda ⇒ **import bloqueado** e nó reportado. O original não é exportado nem adotado em prod; continua só no banco local.

Checagens determinísticas (envelope de `validate_content` em TS) antes de toda revalidação. Nada é publicado no banco local.

Vetores de corrigidas e substitutos: `embed_bundle_documents.ts` (twin TS de `refresh_search_documents`, com paridade) chama Voyage `voyage-4`/512 com teto próprio de US$0,10 e ledger em arquivo, fora do cap local de `search_jobs`. Sem autorização ou com falha ⇒ import bloqueado.

### 4.8 Revisão humana e auditoria

**Revisão humana obrigatória (D17)**, regra `key-review-v2`, decidida **por item sobre toda a linhagem**. Exigida se, em qualquer ponto da linhagem:
1. algum gatilho de falha foi relacionado à chave (`answer_key≠ok`, `single_correct∉{ok,na}`, divergência cega não reconfirmada);
2. alguma rejeição humana anterior ocorreu;
3. a teoria foi corrigida por `conceptual_correctness=error` ou `answer_leakage=leaks`;
4. o item é substituto (questão ou teoria);
5. **qualquer** diff entre revisões adjacentes da linhagem (original→r1, r1→r2, …; a união deles, não só original→final, para pegar reversões e mudanças que se anulam), em textos normalizados (NFC, espaços colapsados, trim; sem mudar maiúsculas), muda a semântica de resposta: formato; `correct_option_id`; `correct_boolean`; enunciado **em CE**; texto da alternativa correta; texto de qualquer alternativa em ABCD/ABCDE; ou, em ABCD/ABCDE, inversão de polaridade do enunciado (presença/ausência de "incorreta"/"INCORRETA", "não"/"exceto" em relação a "correta").

Testes obrigatórios: "rodada 1 muda a chave, rodada 2 só redação" ⇒ exigida; "r1 muda a chave, r2 reverte" ⇒ exigida (diff adjacente); inversão "correta"↔"incorreta" num ABCD ⇒ exigida. Correções só de redação sem nenhum dos itens acima ficam na amostra.

Registro: `human-key-review.jsonl`, escrito **só pelo mantenedor** a partir da planilha de `build_human_review_sheet.ts`; linhas `{revision_id, review_hash, payload_hash, reviewer, decision, note, reviewed_at, rule_version}` ligadas aos hashes da **revisão final**. O exportador é o **único** gate dessas aprovações: confere hashes contra o bundle, recusa faltas e recusa **linhas conflitantes** para o mesmo `revision_id` (decisões ou hashes diferentes; `HUMAN_REVIEW_CONFLICT`, com teste). O importador não consegue re-verificar a aprovação humana (os arquivos não vão ao banco); só confere a coerência das contagens do run com os vereditos (`human_key_review`, `lineage`) e o CHECK `lineage<>'replacement' OR human_key_review='approved'`. `summary.json` registra `rule_version` e `required_set_sha256`.

Carga e parada: como 71% das questões são CE e corrigir uma CE quase sempre muda o enunciado (a proposição), a estimativa típica sobe para **~250–320 itens** (~8–16 h). Parâmetro `human_queue_stop` (default **200**): projeção da fila acima dele ⇒ parada e relatório; um run típico **provavelmente** dispara a parada, e o mantenedor decide entre elevar o parâmetro ou estreitar a regra (decisão condicional, §13). O piloto mede a taxa de gatilho.

**Amostra estratificada**, sorteada logo após E2/E3. Pool = itens `pass`/`pass_reconfirmed` na primeira passada, fora do conjunto exigido, excluindo iscas e canários. Estratos: 18 questões por formato (13 CE, 3 ABCD, 2 ABCDE), 4 teorias e 8 do estrato "corrigidas só por redação" — preenchido ao fim das rodadas; se houver menos de 8 desses, completa-se com questões não corrigidas do pool (backfill). Passa com 0 erro de gabarito e ≤1 bloqueante; escala acrescentando 70 (cumulativo 100) com 1 erro de gabarito ou 2–3 bloqueantes; passa em 100 com ≤1 erro e ≤3 bloqueantes cumulativos, todos corrigidos e revalidados. Pior ⇒ parar. ~1–1,5 h (+3 h se escalar).

**Auditoria por iscas**: discordância substantiva = só de chave (`answer_key` diferente, ou respostas cegas diferentes com ambas `confidence≥medium`). Limiar com tolerância explícita: **≤5 discordâncias em ~100 pares** (escala proporcional se o número de pares mudar); Wilson 95% é reportado mas não é o gate (com ~100 pares quase sempre ficaria acima de 5%). O piloto (~5 iscas) não calibra o limiar. Disparo ⇒ decisão do mantenedor registrada (`audit_override_ref`).

### 4.9 Agentes, custo e horas

```
N = 1 (sonda) + 2·39 + P_t(d_0)
    + Σ_{r=1..2} [ P_fix(f_r) + P_s1(f_r) + P_s2(f_r) + P_t(d_r) ]
    + Σ_{a=1..2} [ P_aut(p_a) + P_s1(p_a) + P_s2(p_a) + P_t(d_a) ]·[p_a>0]
    + x
P_role(n) = ceil((w_item·n + w_nó·k(n)) / 50 000)     (teto duro 55 000 por pacote)
x ≈ 4 (piloto parcial) + ~5% repetições + 2–4 (rejeições humanas)
```

| Cenário | d₀ | f₁ | f₂ | p₁ | p₂ | Termos | N |
|---|---:|---:|---:|---:|---:|---|---:|
| baixo | 150 | 150 | 20 | 5 | 0 | 1+78+2 + (6+2+4+1) + (1+1+1+1) + 4 + 0 + 8 | **110** |
| típico | 300 | 400 | 80 | 20 | 5 | 1+78+3 + (12+4+8+1) + (4+2+3+1) + 5 + 4 + 12 | **138** |
| alto | 500 | 800 | 200 | 60 | 15 | 1+78+4 + (20+5+12+2) + (7+3+5+1) + 8 + 4 + 14 | **164** ⇒ parada |

Teto: `agents_cap = 150`; projeção após E2/E3 >150 ⇒ parada e relatório; exceder exige `agents_override_ref`. Fallback de saída da etapa 2: lotes de 75 só se couber no teto; 50 só com aprovação.

Custo por agente (≈15 mil tokens de sistema; Opus 5.5 US$4/US$20 por MTok): etapa 1/desempate ≈ US$0,54; etapa 2 ≈ US$0,98; corretor/autor ≈ US$1,00; extras ≈ US$0,80.

```
C ≈ 0,54·n_cego + 0,98·n_etapa2 + 1,00·n_autor + 0,80·x
```

Típico: n_cego 55, n_etapa2 52, n_autor 19 (12+4+2+1), x 12 ⇒ 29,7 + 51,0 + 19 + 9,6 ≈ **US$109** (faixa US$95–175; ~US$240 se o raciocínio dobrar). Quota do Claude Code; não toca o ledger US$50/mês. Máquina ~8–12 h.

Horas do mantenedor: revisão obrigatória ~8–16 h (250–320 itens; parada em 200 ⇒ ~7–10 h até a decisão) + amostra 1–1,5 h (+3 h se escalar) + go/no-go.

### 4.10 Piloto

2 lotes (~210 itens) + 1 rodada de correção. Mede reprovação, divergência, taxa de gatilho humano, tamanho real da saída compacta de 100 itens e dos pacotes de etapa 2 (~56–60 mil), tokens e custo; projeta N, C, fila humana e horas. Não calibra o limiar das iscas. Go/no-go do mantenedor. Se a rubrica não mudar, os resultados contam.

Saída: `supabase/study-content/cgu-prod-review-20261015/{rubric.md,probe.json,canaries.commit,stage1/*,stage2/*,tiebreak/*,fixes/*,replacements/*,human-key-review.jsonl,human-sample.json,journal-*.jsonl,verdicts.jsonl,summary.json,canaries.json}`. Vereditos vivem nos artefatos; só o importador de prod os insere no banco.

## 5. Recibos, modo `agent_semantic` e simulado

### 5.1 Migração `202610120020_study_agent_validation.sql`

Tabelas novas com RLS, revoke de `PUBLIC, anon, authenticated`, `GRANT SELECT TO service_role`, `_deny_mutation`:

- `study.agent_review_runs` — uma linha por campanha final; `id` = `run_id` fixado no início. Colunas: `validator CHECK(='claude-code-subagent')`, `model_requested`, `model_resolved`, `rubric_version`, `rubric_sha256`, `encoding_version`, `journals_sha256 text[]`, `canaries_commit_sha256`, `packets_sha256`, `uuid_namespace`; `agents_used int`, `agents_cap int NOT NULL DEFAULT 150`, `agents_override_ref text`, CHECK `agents_used<=agents_cap`, CHECK `agents_cap<=150 OR agents_override_ref IS NOT NULL`; `max_fix_rounds_per_item CHECK(<=2)`, `max_replacement_attempts_per_item CHECK(<=2)`, `fixed_items int`, `replacements int`, `unresolved_items CHECK(=0)`; `canary_recall CHECK(>=0.90)`, `canary_strata_ok CHECK(canary_strata_ok)`; `audit_pairs int`, `audit_key_disagreements int`, `audit_allowance int`, `audit_override_ref text`, CHECK `audit_key_disagreements<=audit_allowance OR audit_override_ref IS NOT NULL`; `human_rule_version CHECK(='key-review-v2')`, `human_required_set_sha256`, `human_queue_stop int`, `human_key_review_required int`, `human_key_review_approved int`, CHECK `approved = required`; `human_sample_size CHECK(IN (30,100))`, `human_key_errors`, `human_blocking` (cumulativos), CHECK `(size=30 AND key_errors=0 AND blocking<=1) OR (size=100 AND key_errors<=1 AND blocking<=3)`; `coverage_gate_passed CHECK(coverage_gate_passed)`; `summary jsonb`.
- `study.agent_review_verdicts(id, run_id, content_revision_id, review_hash, decision CHECK(IN ('pass','pass_reconfirmed')), lineage CHECK(IN ('original','fix','replacement')), human_key_review CHECK(IN ('not_required','approved')), stage1 jsonb NULL, checks jsonb, findings jsonb, UNIQUE(run_id,content_revision_id))`, com CHECK `lineage<>'replacement' OR human_key_review='approved'`.
- `study.content_imports(id, bundle_sha256 UNIQUE, subject_id, release_id, manifest jsonb, started_seq, imported_by DEFAULT session_user, imported_at)` — criada aqui porque `editorial_publication_modes.import_id` a referencia; inserida no início do import.
- `study.content_import_reports(import_id PK REFERENCES content_imports, final_seq, report jsonb)` — inserida no fim.

`validation_receipts`: `ADD validator text, ADD verdict_id uuid REFERENCES agent_review_verdicts`; `DROP CONSTRAINT validation_receipts_validation_mode_check, validation_receipts_structural_status_check, validation_receipts_semantic_status_check` (nomes automáticos de 0001, conferidos em teste); `ADD CONSTRAINT validation_receipts_mode_shape CHECK(structural_status='passed' AND ((validation_mode='local_structural' AND semantic_status='not_run' AND verdict_id IS NULL AND validator IS NULL) OR (validation_mode='agent_semantic' AND semantic_status='passed' AND validator='claude-code-subagent' AND verdict_id IS NOT NULL)))`.

`editorial_publication_modes`: `DROP NOT NULL` em `batch_id`/`receipt_id`; `ADD import_id REFERENCES content_imports`, `ADD validation_receipt_id REFERENCES validation_receipts`; `DROP CONSTRAINT editorial_publication_modes_mode_check` e re-add com `agent_semantic`; CHECK de forma: modos antigos ⇒ batch+receipt sem import; `agent_semantic` ⇒ import+validation_receipt sem batch. Gatilho `_agent_publication_guard`: recibo `agent_semantic` da mesma revisão e linha em `content_imports`. `editorial_receipts` não muda.

Funções: `content_review_doc` (IMMUTABLE, sem SECURITY DEFINER); `content_review_manifest`, `content_review_hash`, `record_agent_validation(p_revision_id, p_verdict_id)` (SECURITY DEFINER, `search_path=''`; trava a revisão; veredito da mesma revisão com hash igual; `validate_content`; recibo com `dependency_hash=hash_json(content_manifest(rev))`, `policy_version='agent-semantic-v1'`, `results` com run/verdict e nota "not Anthropic API validation"; não toca `study.environment`; revogada também de `service_role`). `publish_content_revision` não muda. **Última instrução de 0020**: `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;`.

### 5.2 Backend

`learner.ts` (linhas 73, 80 e 220) e `community.ts`: modos `['semantic','agent_semantic']` + `local_review` só no modo dev local. Localmente, sem `allowDevelopment`, o subject CGU segue invisível. `editorial.ts`/`admin-config.ts` não mudam.

### 5.3 Simulado (prod, quando a API existir)

`community.ts`: exportar `CGU_SUBJECT_ID`, `OFFICIAL_COVERAGE_SQL` (CTE atual com `$2::text[]` de modos) e `evaluateOfficialCoverage(rows)`; `visibleModes(s)`; `bound = s.id===CGU_SUBJECT_ID` (independe do modo dev).

Gate do exportador: `evaluateOfficialCoverage` (TS) sobre as linhas finais do staging. Importador e `verify_content_import`: twin SQL `study.evaluate_official_coverage(p_release_id, p_modes, p_blueprint)` em 0021, com paridade TS × SQL. 0021 embute a constante gerada `hash_json` do `CGU_BLUEPRINT`; o importador exige que o blueprint do manifest tenha esse hash; o manifest leva também `ts_sha256` (= `CGU_BLUEPRINT_HASH`), conferido pelo teste do exportador.

Equivalência: o exportador recusa revisão sem veredito `pass*`; em prod, uma revisão importada tem `agent_semantic` sse tem veredito.

## 6. Bundle

### 6.1 Exportador `scripts/studies/export_content_bundle.ts`

- `localPool()`/`verifyTarget`; READ ONLY; registra `committed_seq`; exige 0020/0021 aplicadas localmente.
- Recusas: fixture; sem head; item compartilhado com subject não-fixture; revisão sem veredito `pass*` com hash igual; item exigido pela regra `key-review-v2` sem aprovação humana com hashes iguais aos da revisão final; gate de cobertura (TS) reprovado; segredo; família vazia.
- Conjunto final: head; revisões corrigidas substituem as originais (mesmo item); itens substitutos substituem os originais (original não exportado nem adotado; novo item, família, revisão, alinhamentos, content_sources e adoção com os placements do original). Famílias derivadas **somente** das revisões finais; contagem de famílias calculada no manifest (não mais 2886 fixo).
- Documento transportado por entidade (o importador recria tudo que prod atribui):

  | Entidade | Campos no staging | Fora do bundle (prod atribui/deriva) |
  |---|---|---|
  | source / source_revision | `id`, `source_key`, `title`, `url`, `kind` / `id`, `source_id`, `revision_no`, `checksum`, `checksum_kind`, `locator`, `reference_date`, `excerpt`, `rights_notes` | `status`, `published_seq` |
  | topic / topic_revision | `id`, `slug`, `aliases` / `id`, `topic_id`, `revision_no`, campos do contrato | `status`, `published_seq`, `contract_hash` (gerado; conferido) |
  | taxonomy_release / taxonomy_node | `id`, `revision_no`, `title` / `id`, `parent_id`, `slug`, `title`, `position` | `status`, `published_seq` |
  | classification | `{taxonomy_release_id, category_id, topic_revision_id, rationale}` | `topic_classifications.id`, `valid_from_seq`, `valid_to_seq` |
  | family / content_item / content_revision | `id`, `label`, `rationale` / `id`, `kind`, `origin`, `source_identity` / `id`, `item_id`, `kind`, `revision_no`, `payload`, `family_id`, `author_label`, `generation_metadata` | `created_by` (NULL), `status`, `published_seq`, colunas geradas, `library_bindings.id`/seqs |
  | alignment / content_source | `{content_revision_id, topic_revision_id, role, objective_keys}` / `{content_revision_id, source_revision_id, locator}` | — |
  | subject / curriculum_release / node / prerequisite | overrides / `{id, title, source_revision_id, revision_no:1}` / `{id, parent_id, title, position, topic_revision_id}` / `{node_id, required_node_id, rationale}` | `status`, `published_seq` |
  | adoption | `{item_id, revision_id, rationale, placements canônicos}` (lidos via `resolve_adoptions` do head, com placements ordenados por `node_id, purpose`) | `adoption_versions.id`, `epoch_id`, `source_release_id`, `from_release_no`, `to_release_no`, seqs; epochs |
  | review_run / verdict / vector | run sem seqs / `{content_revision_id, review_hash, decision, lineage, human_key_review, stage1, checks, findings}` / `{text_hash, embedding_text}` | `agent_review_verdicts.id` é UUIDv5(NS,'verdict|'‖revision_id) |
- `prod_overrides.context` substitui integralmente o `context` original (sai `source_subject_id`, `provenance:'offline_sol_artifact_replay'`, `local_development_dataset`, `claude_api_validation:'pending'`); novo: `display_title`, `provenance:'content_bundle'`, `source_subject_slug`, `agent_validation`, `claude_api_validation:'not_run'`, `provenance_notice`. Também `slug`, `title`, título do release; o staging grava `revision_no=1` no release.
- Projeções: `study.bundle_projection(p_entity text, p_row jsonb) RETURNS jsonb` (0021, IMMUTABLE, única): mantém **exatamente** os "Campos no staging" da tabela acima e remove exatamente a coluna "Fora do bundle" de cada entidade (inclui `topic_classifications.id`, `content_revisions.created_by`, colunas geradas, timestamps); em `subject` remove `context->'bundle_sha256'`; em `curriculum_release` remove `revision_no`; `adoption` é o documento composto `{item_id, revision_id, rationale, placements}` montado de `resolve_adoptions`. Ordem determinística por entidade para os shas (chave primária natural de cada entidade com `COLLATE "C"`; adoção por `item_id`). O exportador aplica-a aos docs finais; `verify_content_import` a `to_jsonb(row)`.
- Saída: `staging.csv`, `manifest.json`, `load.psql` (caminho absoluto); só `manifest.json` versionado.

### 6.2 Importador (`202610120021_study_content_import.sql`)

`study.import_content_bundle(p_bundle_sha256, p_manifest, p_mode)` e `study.verify_content_import(p_bundle_sha256)` — SECURITY DEFINER, `search_path=''`, `REVOKE EXECUTE FROM PUBLIC, anon, authenticated, service_role`.

`load.psql` (sessão direta 5432):
```
\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='3s'; SET LOCAL statement_timeout='60min';
CREATE TEMP TABLE study_bundle_staging(entity text NOT NULL, ordinal int NOT NULL, doc jsonb NOT NULL, PRIMARY KEY(entity,ordinal)) ON COMMIT DROP;
\copy study_bundle_staging(entity,ordinal,doc) FROM '/caminho/absoluto/staging.csv' WITH (FORMAT csv)
SELECT study.import_content_bundle(:'sha', :'manifest'::jsonb, :'mode');
COMMIT;
```
A função lê sempre `pg_temp.study_bundle_staging` (qualificado).

Passos:
0. Recusa se `nullif(current_setting('study.environment',true),'') IS NOT NULL` ou se houver linha em `editorial_runtime`; `p_mode IN ('dry_run','apply')`; `study_ops.verify_chain('full')`.
1. `pg_advisory_xact_lock(hashtext('study.content_import'))`; `catalog_clock FOR UPDATE`.
2. Já importado ⇒ `verify_content_import` e `{"status":"already_imported"}`.
3. Entidade desconhecida ⇒ `BUNDLE_UNKNOWN_ENTITY`; hash do manifest; contagem/sha por entidade.
4. UUIDs e chaves naturais livres: `topics.slug`, `sources.source_key`, `taxonomy_releases.revision_no`, `subjects.slug` e `content_items(kind,source_identity)` **somente para `source_identity` não nulo** (comparação por igualdade; NULL nunca conflita, como no índice único); entidade desconhecida já recusada no passo 3.
5. `content_imports`.
6–9. sources → topics → taxonomy (+`classify_topic`) → families, itens, revisões (draft; `created_by` NULL; `payload_hash`/`contract_hash` conferidos), alinhamentos, content_sources.
10. runs + vereditos; `record_agent_validation` → `publish_content_revision(rev, receipt, NULL, 'bundle:'||left(sha,16)||':'||rev)`.
11. subject (overrides + `context.bundle_sha256`) → release: o importador calcula `coalesce(max(revision_no),0)+1` para o subject, exige que seja 1 e igual ao `revision_no=1` do staging → nós → prerequisites → `publish_curriculum_release`.
12. `subject_heads` → `seed_adoption_epoch` → `adopt_content` por adoção.
13. `editorial_publication_modes(... 'agent_semantic', import_id, validation_receipt_id)`.
14. `refresh_search_documents()`; com `vt`/`vs` do tipo resolvido da coluna: `EXECUTE format('INSERT … VALUES($1,''document'',$2,$3::%s)', vt)`; em passo separado, `EXECUTE format('SELECT count(*) FROM study.search_vectors v JOIN pg_temp.study_bundle_staging s ON … WHERE NOT (v.embedding OPERATOR(%s.=) (s.doc->>''embedding_text'')::%s)', vs, vt)` = 0; todo documento atual tem vetor; jobs correspondentes `settled` com custo 0.
15. Projeções (`bundle_projection`) = manifest; contagens = `expected`; blueprint do manifest com `hash_json` igual à constante embutida em 0021; `study.evaluate_official_coverage(release, '{agent_semantic}', manifest.blueprint)` disponível; contagens do run (`fixed_items`, `replacements`, `human_key_review_required/approved`) iguais às derivadas das linhas de veredito (`lineage`, `human_key_review`); nenhum `local_review/local_test`.
16. `content_import_reports(final_seq, report)`. `dry_run`: `RAISE NOTICE` + `RAISE EXCEPTION 'STUDY_IMPORT_DRY_RUN_COMPLETE'` — o psql termina com código ≠ 0 nesse caso; o runbook confere a mensagem. A identidade de `editorial_outbox.id` e a sequência de `learner_attempts` não voltam no rollback (lacunas inofensivas).

`verify_content_import` (READ ONLY): projeções do release importado com janela `final_seq` em **todas** as projeções temporais (`library_bindings`, `topic_classifications`, `adoption_versions`: `valid_from_seq<=final_seq AND (valid_to_seq IS NULL OR valid_to_seq>final_seq)`); `head_moved` reportado à parte.

Efeitos conhecidos: 4096 linhas `content.index` no outbox sem consumidor; `editorial_item_owners` não criado; custo de 4096 `adopt_content` (~8,4 M leituras) medido no ensaio — >15 min ⇒ plano de `adopt_content_bulk` antes do apply.

Helpers IMMUTABLE em 0021: `study._cgu_blueprint_hash()` (constante `hash_json` gerada do `CGU_BLUEPRINT`) e `study._cgu_subject_id()`; o importador usa **só** esses helpers no passo 15 (sem parâmetro de override). No CI, o banco scratch substitui os dois por `CREATE OR REPLACE` com um blueprint sintético mínimo antes do teste de import (logo `verify_chain('full')` falharia lá — o teste usa `verify_chain` apenas antes da troca). `test_content_import.sql` recusa rodar sem a marca de scratch (`study_ops.scratch_marker`, criada só por `rehearse_*`/CI). Funções de 0021 que referenciam `study_ops` são `plpgsql` (corpo validado só na execução), porque o caminho CLI de banco novo não cria `study_ops`.

Também: o passo 10 grava `lineage`/`human_key_review` dos vereditos; `import_content_bundle`, `verify_content_import` e `record_agent_validation` são revogados explicitamente de `service_role`; a **última instrução de 0021** é `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;`.

### 6.3 `generation_metadata` (D15)

Originais aprovados: verbatim. Corrigidos: whitelist + `fix_lineage` (§4.7). Substitutos: metadata nova mínima com `replaces_item_id`. Anotação de prod só em `subjects.context.provenance_notice`. Veto possível.

## 7. Arquivos

Novos:
- `supabase/migrations/202610120019_study_hardening.sql`, `…0020_study_agent_validation.sql`, `…0021_study_content_import.sql`
- `supabase/prod-apply/study_chain_<sha12>.psql` (gerado, versionado)
- `scripts/studies/build_prod_apply.py`, `test_build_prod_apply.py`
- `scripts/studies/build_review_packets.ts`, `build_workflow_waves.ts`, `compile_review_verdicts.ts`, `build_human_review_sheet.ts`, `embed_bundle_documents.ts`, `export_content_bundle.ts`, `extract_journal.ts`
- (CI) `.github/workflows/pipelineCI.yml`: filtro de caminhos `studies` passa a incluir `supabase/prod-apply/**` e `scripts/studies/ci/**`.
- `scripts/studies/test_content_import.sql`, `rehearse_prod_import.sh`, `rehearse_pg15.sh`, `ci/prodlike_fixture.sql`, `ci/build_synthetic_bundle.ts`
- `.claude/agents/study-content-reviewer.md`
- `backend/src/services/studies/vector-schema.ts`, `review-verdict.ts`, `review-hash.ts`, `search-document.ts`
- `backend/tests-ts/studies-vector-schema.test.ts`, `studies-review-verdict.test.ts`, `studies-review-hash-parity.test.ts` (500 linhas: local-only), `studies-coverage-parity.test.ts`, `studies-bundle-export.test.ts` (local-only)
- `supabase/study-content/cgu-prod-review-20261015/*`, `supabase/study-content/cgu-prod-bundle-20261015/{manifest.json,rehearsal.json}`
- `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md`

Alterados:
- `scripts/studies/setup_cgu_development.py`: chama `bootstrap()` de `local_database.py`; passa a herdar as recusas `STUDY_USE_ADOPT_BUNDLE`/`STUDY_USE_BUNDLE` (documentar no script).
- `supabase/migrations/202610120014_study_search.sql`
- `scripts/studies/local_database.py` (recusa sem ledger, cópia só de versões fora do histórico, ledger em `check_history`), `scripts/studies/test_migration_chain.py`
- `.github/workflows/pipelineCI.yml` (`unittest discover -s scripts/studies -p 'test_build_prod_apply.py'`; `build_prod_apply.py --check`; scratch com `ci/prodlike_fixture.sql` + bundle + reaplicação; `test_content_import.sql` com bundle sintético)
- `backend/src/services/studies/{search,learner,community}.ts`; testes `studies-learner`, `studies-community`, `studies-search`
- `PROJECT_WIDE_DECISIONS.md` (DEC-STUDY-014)
- Dossiers donos: `docs/kb/subsystems/data-ingestion-and-schema.md` (migrations/bundle/import), `backend-api-and-motor2.md` (serviços de estudos), `auth-security-and-privacy.md` (RLS/grants/BLOCKERs), `deployment-ci-and-operations.md` (CI, runbook)
- `docs/kb/_provenance/document-inventory.csv` (novas linhas para `PRODUCAO-CONTEUDO.md` e os artefatos `cgu-prod-*`), `plan-disposition.csv` (este plano); `npm run kb:snapshot`

## 8. Testes

### 8.1 Unitários/locais

- `studies-vector-schema`; `studies-review-verdict` (codificação compacta ⇄ esquema; regra §4.4; gatilho de chave; nenhum caminho em que só a etapa 2 aprove divergência; canários pela checagem-alvo; gates = CHECKs, inclusive revisão humana e contagens cumulativas); `studies-review-hash-parity` (builder × manifest em 500 revisões, **local-only**; corrigidas/substitutos sintéticos; `search-document.ts`); `studies-coverage-parity`; `studies-community`; `studies-learner`.
- `studies-bundle-export` (READ ONLY): contagens; exclusões; sem seqs; substituição de corrigidas e de itens (original ausente, novo adotado com placements do original, cotas CE); whitelist de metadata; `context` substituído; recusa por veredito ausente, hash divergente, chave sem aprovação humana, gate de cobertura; blueprint com dois hashes; segredo plantado.
- `test_build_prod_apply.py` (no CI): `\set ON_ERROR_STOP on` no cabeçalho; `\set local_mode_given false` antes do `\if :{?local_mode}`; recusas de modo/host como erro SQL (sem `\quit`); ordem/shas; completude do ledger; `verify_chain` único; atualização do baseline dentro da transação de 0014; 0020 e 0021 terminam com o REVOKE; `--check` detecta drift.
- `test_content_import.sql` (scratch): recusas do passo 0 (inclusive `''` após `SET LOCAL`); `record_agent_validation` com hash divergente; guarda de modo sem `content_imports`; `local_review` fora do local; staging adulterado; entidade desconhecida; conflito de chave natural; reimport `already_imported`; dry-run sem linhas; `verify_content_import` ok após publicação posterior; BLOCKER-01 documentado; nenhuma função executável por `PUBLIC/anon/authenticated`; RLS em todas as tabelas; `revision_no≠1` recusado; projeções via `bundle_projection`.
- `local_database.py`: banco novo aplica pelo CLI; existente sem ledger ⇒ `STUDY_USE_ADOPT_BUNDLE`; com ledger e nada pendente ⇒ `ready` sem chamar o CLI; com pendente ⇒ `STUDY_USE_BUNDLE`; não copia versões já no histórico.
- v6: `review_hash` sem seqs — CI calcula no banco de origem sintético e num scratch com relógio avançado ⇒ iguais; builder recusa chaves extras; regra `key-review-v2` por linhagem ("r1 muda a chave, r2 só redação" ⇒ exigida); UUIDv5 com etiquetas de domínio sem colisão; compilador recusa índices que não sejam permutação exata; permutação/backfill da amostra; limiar das iscas por contagem; helpers `_cgu_*` substituídos no scratch; recusas de modo/host antes de qualquer DDL; `schema_migrations` só sob `local_mode_given`; ensaio do adopt no banco `study_adopt_rehearsal`; retomada `ledgered` após adopt interrompido.
- `review-verdict`/exportador: regra `key-review-v2` (tabela verdade do diff normalizado por formato, decisão por linhagem; caso "r1 muda a chave, r2 só redação" ⇒ exigida), aprovação humana com hashes, CHECK de substituto aprovado, completude por `minItems/maxItems`, IDs UUIDv5 únicos (questão e teoria), teoria substituta sem família e com `teaches`, nenhuma família vazia, metadata whitelist com `original_material`/`official_question_reproduction`, corretor sem resposta cega no pacote, gate de cobertura TS sobre o staging.

### 8.2 Cadeia e equivalência

- Bundle em scratch `public`/`extensions`/`none`: aplica; `verify_chain('full')` ok; reexecução pula; sha alterado falha; `study` sem ledger falha.
- Reaplicação crua de 0002/0012 ⇒ `verify_chain` falha e o import recusa.
- `lock_timeout`: sessão com `ROW EXCLUSIVE` em `auth.users` ⇒ 0001 falha em ~3 s.
- Modo adopt num clone do banco local: `pre_hardening` passa antes de 0019, `full` depois; `schema_migrations` recebe 0019–0021 na transação de cada arquivo; recusa com `HOST/PORT` diferentes ou sem runtime local.
- `test_migration_chain.py` passa com a nova 0014.
- Equivalência: dump `--schema-only -n study` de cadeia nova × clone local + modo adopt ⇒ diff vazio exceto ledger.

### 8.3 Ensaios obrigatórios (PG 17 local e PG 15.8)

1. Banco prod-like (`mkdb.sh` + baseline; `vector` em `public`).
2. Bundle de cadeia com registro de locks e tempos.
3. `smoke.sql` público antes/depois.
4. Import `dry_run` (código ≠ 0, mensagem esperada, zero linhas) → `apply` → `verify_content_import` → reimport `already_imported`.
5. Nenhum lock em `auth.users` pelo import; tempo de `adopt_content`.
6. `evaluate_official_coverage` disponível; `selectCguPaper` gera 170.
7. Rollback §9.4 com e sem sessão concorrente; smoke público; `vector`, `public.admins`, `match_materias` intactos.

Acréscimos: modo `adopt` casos A/B e modo `ledgered` (versão nova aplicada e `schema_migrations` na mesma transação; recusas por host/porta, runtime ausente, ledger vazio/incoerente); recusa com histórico fora dos conjuntos; baseline NULL ⇒ `extensions` após 0014; ensaios com corrigidas e substitutos (questão e teoria).

## 9. Runbook do mantenedor (rascunho; final em `PRODUCAO-CONTEUDO.md`)

`psql -X` (ignora `.psqlrc`) pela **conexão direta 5432**; se a rede não tiver IPv6, usar o **pooler de sessão na porta 5432**, nunca o de transação 6543; como `postgres`, fora de pico. Se o preflight encontrar `study` sem ledger: parar e reportar. Todos os arquivos `.psql` gerados começam com `\set ON_ERROR_STOP on`. Proibidos: SQL Editor para `.psql`, arquivos crus, `supabase db push`.

### 9.1 Preflight (somente leitura)

```sql
BEGIN READ ONLY;
SELECT current_user, session_user, current_setting('server_version');
SELECT pg_has_role(current_user,'pg_read_all_stats','member') AS ve_queries;
SELECT e.extname, n.nspname, e.extversion FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname IN ('vector','pgcrypto');
SELECT to_regnamespace('study') AS study, to_regnamespace('study_ops') AS ops;
SELECT relrowsecurity FROM pg_class WHERE oid='public.admins'::regclass;
SELECT pid, usename, state, now()-xact_start AS age, left(query,80) FROM pg_stat_activity WHERE xact_start < now()-interval '30 seconds' ORDER BY age DESC;
SELECT l.pid, l.mode, l.granted, a.usename, now()-a.xact_start AS age FROM pg_locks l JOIN pg_stat_activity a USING(pid)
 WHERE l.relation='auth.users'::regclass AND l.mode <> 'AccessShareLock';
SELECT pg_size_pretty(pg_database_size(current_database()));
ROLLBACK;
```

Confirmar backup/PITR recente.

### 9.2 Aplicação

1. `psql -X "$PROD_DIRECT_URL" -f supabase/prod-apply/study_chain_<sha12>.psql` (em `lock timeout`, repetir).
2. Ledger com 21 linhas e shas; `SELECT study_ops.verify_chain('full');`; tipo de `embedding` em `public`.
3. Dry-run (`-v mode=dry_run …`) ⇒ termina com código ≠ 0 e `STUDY_IMPORT_DRY_RUN_COMPLETE`; relatório igual ao ensaio PG 15.
4. Apply (`-v mode=apply`).
5. `SELECT study.verify_content_import('<sha>');` ⇒ `ok`.
6. Repetir 4 ⇒ `already_imported`.
7. Registrar saídas sem URL/credencial.

### 9.3 Verificação contínua

`verify_content_import`; `committed_seq = count(catalog_publications)`; modos ⇒ só `agent_semantic`.

### 9.4 Rollback (4e)

O DROP toma `AccessExclusiveLock` em `auth.users` e bloqueia inclusive leituras/logins enquanto dura: janela de baixo tráfego, preflight de locks imediatamente antes.

```sql
BEGIN;
SET LOCAL lock_timeout='3s';
DO $$ DECLARE r record; n bigint; BEGIN
  FOR r IN SELECT c.conrelid::regclass AS tbl, a.attname AS col
    FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1]
    WHERE c.contype='f' AND c.confrelid='auth.users'::regclass AND c.connamespace='study'::regnamespace LOOP
    EXECUTE format('SELECT count(*) FROM %s WHERE %I IS NOT NULL',r.tbl,r.col) INTO n;
    IF n>0 THEN RAISE EXCEPTION 'STUDY_ROLLBACK_USER_DATA_PRESENT % (%)',r.tbl,n; END IF;
  END LOOP;
END $$;
DROP SCHEMA IF EXISTS study CASCADE;
DROP SCHEMA IF EXISTS study_ops CASCADE;
COMMIT;
```

Não tocar `public.admins`, `vector`, `pgcrypto`. Smoke público depois. Com dados de aluno, plano próprio.

## 10. Follow-ups

1. API de estudos em prod (após BLOCKER-01/02); só então o simulado aparece ao aluno.
2. Flutter: base URL/build de prod quando a API existir.
3. Voyage em prod para consultas.
4. Sincronizar no banco local as revisões corrigidas e os itens substitutos (hoje só no bundle/prod); bundles incrementais; editorial em prod.
5. Backlogs cosmético e `currency-review`.
6. Retenção de telemetria em prod.

## 11. Rascunho DEC-STUDY-014

```
### DEC-STUDY-014 — Conteúdo CGU em produção por bundle e validação por subagentes Claude Code

Decision status: proposed
Implementation status: not-implemented
Evidence class: owner-confirmed (decisões do mantenedor de 15/10); demais itens propostos no plano
Accepted by: pendente
Accepted at: pendente
Supersedes: none
Amends: DEC-STUDY-002, DEC-STUDY-005 e DEC-STUDY-011 (escopo: bundle CGU v1)

Transferir a produção somente o head do subject real CGU — Infraestrutura de TI
(UUID 0794dbc3-08d1-54f7-9c0c-3bd18a56a519, slug de prod `cgu-2026-infra-ti`,
"CGU · Infraestrutura de TI") por bundle exportado do banco local e importado por função
SQL revisada, executada pelo mantenedor em sessão direta: insert-only, funções de
publicação oficiais, sem `study.environment`, idempotente, com dry-run. Nada ligado a
usuários, editorial, budget, jobs, outbox, telemetria, fixtures ou starter samples.

Validação semântica deste bundle por subagentes Opus do Claude Code sem ferramentas
(projeção 110–138, teto 150 salvo aprovação registrada): resolução cega congelada,
revisão com gabarito separada, desempate cego e decisão por script; registrada como
`agent_semantic`, validator `claude-code-subagent`; não é validação pela Claude API nem
usa o ledger US$50/mês. Reprovados viram revisões novas do mesmo item (até 2 rodadas por
item); o que ainda falhar é substituído por item novo no mesmo nó (até 2 tentativas,
validação completa); falhando, o import é bloqueado e o nó reportado — nada passa em
silêncio. Revisão humana do mantenedor é obrigatória, antes da exportação, para
correções com gatilho de chave ou que mudem a semântica da resposta (regra
`key-review-v2`, decidida por item sobre toda a linhagem), para todos os substitutos e para teorias corrigidas por erro
conceitual ou vazamento; correções só de redação entram na amostra estratificada de 30
(escalável a 100). O import exige os 195 nós do blueprint em `officialCoverage`.

Divergência local × prod aceita: revisões corrigidas e itens substitutos existem só no
bundle e em produção; os itens originais substituídos continuam apenas no banco local e
não são adotados em produção. `generation_metadata` original segue verbatim; corrigidos
levam metadata filtrada com `fix_lineage`; substitutos, `replaces_item_id`; aviso de
proveniência em `subjects.context`.

Consequência (DEC-STUDY-011): o simulado integral depende do subject id, não do modo dev;
aparece em produção quando a API de estudos existir lá. A cadeia `study` só é aplicada
pelo bundle psql gerado; `vector` fica em `public`. BLOCKER-PROD-STUDY-01 e -02 precedem
escrita de aluno em produção. Não autoriza push, merge, deploy nem aplicação automática
em banco remoto.
```

## 12. Riscos

| Risco | Mitigação |
|---|---|
| Atenção por item em lotes grandes | Saída compacta; piloto mede 100 itens; fallback 75 dentro do teto |
| Fila humana acima do estimado | Piloto mede gatilhos; parada se projeção >200 itens |
| CLI falha com histórico sem arquivos locais | `local_database.py` não chama o CLI em banco existente; modos `adopt`/`ledgered` |
| Ponto cego comum Opus | Cega + desempate; canários; revisão humana de chave |
| Conteúdo novo de IA (substitutos) | Validação completa + revisão humana obrigatória |
| Vazamento/sinais de canário | Iscas reais, commit-reveal, exclusão de pares em quase-duplicatas, sonda ativa |
| Correção/substituição não converge | Limites fixos; bloqueio com relatório por nó |
| Divergência local × prod | Registrada no DEC; sincronização como follow-up |
| Voyage recusado | Import bloqueado até autorização |
| Caminho local duplo | `local_database.py` recusa 0019+ sem ledger; cópia só de versões fora do histórico |
| Teto de agentes | Projeção após E2/E3 com parada; `agents_cap` com `agents_override_ref`; fallback 75 só dentro do teto |
| PG 15 × 17 | Ensaio PG 15.8 obrigatório; paridades TS/SQL |
| Reaplicação crua de 0002/0012 | Ledger, `verify_chain`, runbook |
| Import longo | Medição; plano de bulk se >15 min |
| Rollback bloqueia `auth.users` | Janela, `lock_timeout`, checagem no mesmo txn |

## 13. Questões só do mantenedor

1. **Go/no-go após o piloto** (N e custo projetados).
2. **Veto opcional a D15** (metadata original verbatim).
3. **Autorizar a chamada Voyage** (< US$0,10) para revisões corrigidas e itens substitutos no momento da exportação.

Já decididos (não reabrir): revisão humana obrigatória (D17/§4.8) e amostra estratificada com escalonamento.

Decisões condicionais (só se ocorrerem): (a) **provável** — a fila humana projetada passar de `human_queue_stop`=200 (estimativa típica 250–320 itens, ~8–16 h): elevar o parâmetro ou estreitar a regra; (b) exceder 150 agentes (`agents_override_ref`); (c) aceitar disparo da auditoria por iscas (`audit_override_ref`).

## 14. Revisão (v2) — achado → resolução (histórico; supersessões da v3 indicadas)

| # | Achado | Resolução v2 (→ v3) |
|---|---|---|
| 1 | Folga zero; gate `officialCoverage` | Corrigir+revalidar; gate pelo SQL/TS de `community.ts` (→ v3: twin SQL + paridade) |
| 2 | `bound` preso ao modo dev | `bound = s.id===CGU_SUBJECT_ID`, `visibleModes` |
| 3 | Ordem FK `import_id` | `content_imports` em 0020, inserida no início; relatório append-only |
| 4 | Staging | TEMP `ON COMMIT DROP`, caminho absoluto, lock antes da idempotência (→ v3: `pg_temp.` qualificado) |
| 5 | Vetores | `embedding_text`; tipo resolvido (→ v3: `OPERATOR(<schema>.=)` em passo separado) |
| 6 | `current_setting`/pooler | `nullif`; conexão 5432 |
| 7 | `bundle_sha256` circular | Injetado pelo importador (→ v3: projeção `context - 'bundle_sha256'`) |
| 8 | Verificação | Projeções seq-free; `final_seq`; `session_user` (→ v3: janela em todas as projeções temporais) |
| 9 | Chaves naturais etc. | Preflight; `BUNDLE_UNKNOWN_ENTITY`; outbox/item_owners documentados |
| 10 | Proveniência | Verbatim + aviso (→ v3: aviso só em `subjects.context`; corrigidas com `fix_lineage`) |
| 11 | "observado: 1" | Corrigido (0 itens; 2 topics em fixtures) |
| 12 | `adopt_content` | Medido; limiar 15 min |
| 13 | Guarda 0012 | Removida; `verify_chain` escopado |
| 14 | RLS faltante | 0019 (→ v3: estágio `pre_hardening`) |
| 15 | EXECUTE/thresholds/blocker | Revokes, CHECKs, BLOCKER-02 (→ v3: sem lista de re-grant; asserção em `verify_chain`) |
| 16 | CHECK de recibos | Combinado, drop por nome |
| 17 | Prelude | Asserções |
| 18 | Rollback | Aviso + loop no mesmo txn |
| 19 | Preflight | `RowExclusiveLock` + `pg_read_all_stats` |
| 20 | Drift local | Só 0014 in-place (→ v3: worktrees antigas **são** afetadas; schema_migrations no txn do bundle) |
| 21 | `schema_migrations` de prod | Documentado (→ v3: ressalva de `db push` reformulada) |
| 22 | `search.ts` | 5 tokens; teste estático |
| 23 | Duas etapas | Agentes distintos, congelamento (→ v3: lotes de ~100, execuções separadas por etapa) |
| 24 | Cegueira | Sem ferramentas, inline (→ v3: sonda, `scriptPath`, MCP desativado) |
| 25 | Teoria | União discriminada |
| 26 | Metadata nos pacotes | Excluído |
| 27 | Rubrica e loop | Ampliada; loop com 3 iterações (→ v3: correção fora do pipeline local, 2 rodadas, sem item substituto) |
| 28 | Canários | Estratificados (→ v3: embutidos, sem agentes extras) |
| 29 | Metadados de execução | `model_requested/resolved`, journal (→ v3: `unknown` declarado) |
| 30 | Nulo/adjudicador | Nulo ⇒ incerto (→ v3: adjudicador com gabarito removido; desempate cego) |
| 31 | DEC | Amends 005/002 (→ v3: + 011) |
| 32 | Busca editorial | Declarado |

## 15. Revisão (v3) — achado → resolução

### Direção do mantenedor (validação enxuta)

| Item | Resolução |
|---|---|
| ~80–120 agentes, teto 150, poucas execuções | §4.9: N = 98/110/135 (baixo/típico/alto), teto com parada; 7–11 execuções de Workflow, cada uma ≤ 45 agentes |
| Lotes de ~100 itens, ≤60–70 mil tokens | §4.2: 39 lotes de 5 contratos; etapa 2 ~50–55 mil |
| Etapa 1 cega congelada | §4.3, §4.5 (E1 separada, sha do journal) |
| Etapa 2 com gabarito, regra determinística | §4.3–§4.4 |
| Divergência CE só por regra + desempate cego | §4.4 passo 2; lotes de desempate agregados (E3/E7) |
| Canários embutidos | §4.6 |
| Correção fora do pipeline local | §4.7; `editorial.ts`/`admin-config.ts`/`editorial_receipts` sem mudança (§5.1–§5.2) |
| Hash de corrigidas por função pura + paridade | §4.1 (v4: builder `content_review_doc` + `hash_json`; `review-hash.ts`) |
| Embeddings das corrigidas via Voyage | §4.7 (custo < US$0,05; autorização em §13.5) |
| Isolamento: sonda, MCP desativado, `scriptPath`, execuções separadas | §4.5 |
| Piloto 2 lotes + 1 rodada | §4.10 |
| Gate humano estratificado com escalonamento | §4.8 |
| Recontagem e custo com fórmula | §4.9 |

### Re-revisão de validação

| # | Achado | Resolução |
|---|---|---|
| B1 | Impasse do caminho de correção pelo pipeline local | Correção fora do pipeline; nada publicado localmente (§4.7) |
| M5 | Hash de draft | Função pura + paridade (v4: builder `content_review_doc`) (§4.1) |
| M6 | Gates de run × CHECKs | Uma linha final por campanha; CHECKs = limiares do compilador, inclusive humano/fix/unresolved/coverage (§5.1) |
| M8 | Adjudicador com gabarito sobrepondo divergência cega | Removido; só regra + desempate cego (§4.4) |
| M9 | Linhagem de correção | `fix_lineage`, mesmo `item_id`, UUIDv5, strip de vereditos Sol (§4.7) |
| M10 | Mudanças de MCP/validador | Desnecessárias na v3 (§5.2) |
| m1 | Filtro de veredito no SQL de cobertura | Equivalência via recusa do exportador (§5.3) |
| m2–m4 | Itens menores do caminho de correção | Cobertos pela correção fora do pipeline (§4.7) |
| m5 | `stage1` nulo para teoria; onde vivem vereditos | `stage1` nulo; artefatos no repo; só o importador de prod insere (§4.10, §5.1) |
| m6 | `model_resolved`/IDs | `unknown` salvo reconstrução (§4.5) |
| m7 | Anotação D14 | Só `subjects.context` (§6.3) |
| m8 | DEC amends 011; limite da amostra | DEC atualizado; 30/100 com critérios (§4.8, §11) |
| m9 | Objetivo 4 | Reformulado (§1) |
| m10 | Visibilidade local sem dev | Declarada (§5.2) |
| m11 | `editorial_receipts_mode_check` | Tabela não muda na v3; `editorial_publication_modes_mode_check` drop/re-add por nome (§5.1) |
| Q | Perguntas do revisor | §13.2 e §13.3 com defaults |

### Re-revisão de banco/importador

| # | Achado | Resolução |
|---|---|---|
| M1 | adopt × RLS em `verify_chain` | `p_stage`: `pre_hardening` isenta exatamente 3 tabelas; `full` após 0019 (§3.3, §3.4) |
| 1 | Igualdade de vetor com `search_path=''` | `OPERATOR(<schema>.=)` do tipo resolvido, em passo separado (§6.2 passo 14) |
| 2 | Projeção do subject | `context - 'bundle_sha256'` (§6.1) |
| 3 | Avaliador TS no passo 15 | Blueprint+hash no manifest; twin SQL `evaluate_official_coverage` + paridade (§5.3) |
| 4 | Worktrees antigas afetadas | Documentado; mesclar antes (§3.4) |
| 5 | Checagem de host no modo adopt | Linha de `editorial_runtime` + `:HOST`/`:PORT` (§3.4) |
| 6 | `\if` indefinido, NULL, completude | `:{?adopt_existing}`; `migration_pending` nunca NULL; asserção de contagem+sha (§3.3) |
| 7 | Lista de re-grant | Removida; revoke só de `PUBLIC/anon/authenticated`; asserção em `verify_chain` (§3.2, §3.3) |
| 8 | Marcador de 0010 | `newer.revision_no>rel.revision_no` (§3.3) |
| 9 | Janelas temporais | `final_seq` em todas (§6.2) |
| 10 | Afirmação de `lock_timeout` | Reformulada (§3.3) |
| 11 | `record_local_history.py` | Removido; `schema_migrations` no txn do arquivo (§3.3, §3.4) |
| 12 | Corpo único de `verify_chain`; baseline | Gerado só pelo bundle; `study_ops.baseline` no primeiro apply (§3.3) |
| 13 | Código de saída do dry-run, outbox, `pg_temp`, `db push` | §6.2 passo 16, §6.2 (`pg_temp.`), §3.3 |

## 16. Revisão (v4) — achado → resolução

### Novas decisões do mantenedor

| Item | Resolução |
|---|---|
| (A) Resíduo após 2 rodadas ⇒ item novo no mesmo nó | §4.7 Substituição: autor separado, `item_id` UUIDv5, família nova, `author_label='claude-code-subagent'`, `replaces_item_id`, cota CE recomputada, validação completa, 1 nova tentativa, depois bloqueio; original não exportado/adotado; CHECKs `replacement_attempts`/`replacements`/`unresolved_items` (§5.1); fórmula com Σ_a (§4.9); divergência no DEC (§11) |
| (B) Revisão humana obrigatória da chave | Gatilho determinístico + diff de chave/alternativas/enunciado; todos os substitutos; `human-key-review.jsonl`; CHECK `approved = required`; exportador recusa sem aprovação; 3,5–7,5 h (§4.4, §4.8, §5.1, §6.1); substitui o antigo §13.3 |

### Re-revisão de validação (v3)

| # | Achado | Resolução |
|---|---|---|
| B | Resíduos sem destino | Resolvido por (A) |
| M2 | Proveniência das corrigidas | Whitelist + cadeia completa `fix_lineage` + `author_label` "fix of" (§4.7) |
| M3 | Conteúdo do corretor sem revisão humana | Resolvido por (B) |
| M4 | Sinais dos canários | 2–3 iscas reais por lote (também auditoria, substituem 4 agentes), exclusão de pares em quase-duplicatas, commit-reveal antes de E1 (§4.2, §4.5, §4.6, §4.8) |
| M5 | Tamanho da saída da etapa 2 | Codificação compacta, meta <12 mil, limite explícito, piloto mede 100 itens, fallback 75 dentro do teto e 50 só com aprovação; corretores 40→25 (§4.2, §4.9, §4.10) |
| 6 | Orquestração | Execução-pai por etapa com filhos `workflow({scriptPath})`; só contagens; vereditos lidos do journal por script; repetição/retomada antes do congelamento (§4.5) |
| 7 | Sonda passiva | Sonda ativa (ToolSearch + Read de nonce, transcrito inspecionado) (§4.5) |
| 8 | Sequência | Adopt local (após mesclar worktrees) antes de E1 (§3.4) |
| 9 | Desempate | Agrupado por nó (§4.4) |
| 10 | Enums de teoria e gate de canário de teoria | Enums definidos (§4.3); teoria ≥5/6 e ≥2/3 por tipo (§4.6) |
| 11 | Regra de auditoria × CHECK | "Substantiva" definida; >5% viola o CHECK e bloqueia (§4.8) |
| 12 | Voyage | Recusa ⇒ import bloqueado; script fora do cap de `search_jobs`, com teto e ledger próprios (§4.7) |
| 13 | Recontagem | Inclui piloto parcial, repetições, substituições, escalonamento; 12–15 execuções; E2∥E3 (§4.9, §4.5) |
| 14 | Concorrência e quota | 8 ⇒ 5 ondas; retomada (§4.5) |
| 15 | Alcance de `rights` | Limitado aos excertos incluídos (§4.3) |
| 16 | DEC | Divergência local × prod e regra de resíduo (§11) |

### Re-revisão de banco/importador (v3)

| # | Achado | Resolução |
|---|---|---|
| M1 | `local_database.py`/CI aplicariam 0019–0021 crus no runtime compartilhado | Caminho único por situação; `local_database.py` recusa 0019+ sem ledger; copia ao runtime só versões fora do histórico; adopt aceita 0001–0021 já aplicadas gravando só o ledger; CI roda o bundle em scratch; `local_database.py` e `pipelineCI.yml` em §7 (§3.4) |
| 2 | REVOKE final | 0020 e 0021 terminam com `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated`; asserido no teste (§5.1, §6.2, §8.1) |
| 3 | Builder puro | `study.content_review_doc(...)` IMMUTABLE; manifest o envolve; usado para corrigidas e substitutos; paridade 500 linhas local-only (§4.1) |
| 4 | Projeção única | `study.bundle_projection(entity,row)`; `revision_no` fora e asserido =1; aplicada aos docs finais (§6.1, §6.2) |
| 5 | Hashes do blueprint | `ts_sha256` + `hash_json` (§5.3) |
| 6 | `ON_ERROR_STOP`, valor do adopt | Cabeçalho e teste de valor (§3.4, §8.1, §9) |
| 7 | Baseline com `vector` ausente | Gravado como `extensions` após 0014 (§8.2) |
| 8 | Asserções do adopt | Histórico exato 0001–0018 ou 0001–0021 + sondas 0016–0018 (§3.4) |
| 9 | `revision_no` da rodada 2 e `run_id` | `max local + round`; `run_id = agent_review_runs.id` fixado no início (§4.7) |
| 10 | `context` dos overrides | Substituição integral (§6.1) |
| 11 | Amostra humana cumulativa | Contagens cumulativas + backfill (§4.8, §5.1) |
| 12 | CI, paridade, dossiers, `learner.ts` | `test_build_prod_apply.py` no CI; paridade local-only; dossiers donos e linhas de inventário nomeados; `learner.ts` 73/80/220 (§7, §5.2) |

## 17. Revisão (v5) — achado → resolução

### Esclarecimento da decisão (B)

| Item | Resolução |
|---|---|
| Revisão humana restrita a correções relacionadas à chave | Regra `key-review-v1` (§4.8): gatilho de chave; diff normalizado de semântica de resposta definido por formato (CE: enunciado ou veredito; ABCD/ABCDE: letra correta ou texto de qualquer alternativa; formato); todos os substitutos; teorias por erro conceitual/vazamento. Redação pura ⇒ amostra |
| Piloto mede gatilhos; reestimar horas; parada >200 | §4.8 (~130–170 itens, 4,5–8,5 h), §4.10, D17 |

### Re-revisão de validação (v4)

| # | Achado | Resolução |
|---|---|---|
| 1 | Colisão de `item_id` de substituto | `UUIDv5(NS, replaced_item_id‖run_id‖attempt)`; família e revisão derivadas do novo `item_id`; label/rationale da família; teste de unicidade (§4.7) |
| 2 | Substituição de teoria | Especificação própria: sem família, `teaches` com `objective_keys`, `purpose='theory'`; teorias substitutas e corrigidas por erro conceitual/vazamento vão à revisão humana (§4.7, §4.8) |
| 3 | Carga humana | Esclarecimento (B) |
| 4 | Aprovação ligada ao conteúdo | Linhas com `review_hash`+`payload_hash`+`reviewer`; só o mantenedor escreve; exportador confere; CHECK `lineage<>'replacement' OR human_key_review='approved'`; `rule_version` e `required_set_sha256` no run; importador confere contagens do run × vereditos (§4.8, §5.1, §6.2 passo 15) |
| 6 | Empacotamento de revalidação/correção/desempate | Pacotes por nó até ~55 mil tokens, pesos por papel, `k(n)`; N e C recalculados (§4.2, §4.9) |
| 7 | Auditoria por iscas | Só discordância de chave; limite superior de Wilson ≤ U calibrado no piloto; disparo ⇒ decisão do mantenedor registrada, sem CHECK rígido (§4.8, §5.1) |
| 8 | Teto | `agents_cap` + `owner_override_ref` obrigatório acima de 150, coerente com §4.9 (§5.1) |
| 9 | Contadores e sequência | Por item (≤2/≤2); fila humana após cada onda; amostra sorteada após E2/E3; substituto rejeitado na 2ª tentativa ⇒ bloqueio; execuções 9/12/15 (§4.5, §4.7) |
| 5 (major) | — | Não existe: a lista de majors da re-revisão de validação da v4 pulou o nº 5 (1–4, 6–9); o nº 5 era o menor `m5` abaixo |
| m5 | Sem limite de tokens em `agent()` | Completude por `minItems/maxItems` + contagem no compilador (§4.2) |
| m10 | Iscas | Conservador: qualquer veredito falho ⇒ correção/desempate (§4.4) |
| m11 | Codificação compacta | Campo `dup` separado; `encoding_version='c1'` no run (§4.2, §4.3, §5.1) |
| m12 | Journal, retomada, concorrência | `extract_journal.ts` externo com hashes; repetição dentro da execução com `attempt`; concorrência `min(16, CPUs−2)` (§4.5) |
| m13 | Whitelist e JSON canônico | `original_material`/`official_question_reproduction` mantidos/definidos; JSON canônico = texto `jsonb` (§4.1, §4.7) |
| m14 | Revisão humana de teoria | Ver 2 |
| m15 | Independência da revalidação | Corretor não recebe a resposta cega, só os motivos (§4.7) |
| m16 | Gate de cobertura do exportador | TS `evaluateOfficialCoverage` sobre o staging; twin SQL só no importador/verify (§5.3, §6.1) |
| m17 | Consistência editorial | Uma faixa de agentes (109–133, teto 150) em §1/§2/§4.9/§11; DEC alinhado ao §4.8; §5.1/§5.3 sem duplicações; execuções 9/12/15; referência a §13.5 removida |

### Re-revisão de banco (v4)

| # | Achado | Resolução |
|---|---|---|
| M1 | CLI 2.116.0 falha com histórico sem arquivos locais | `local_database.py` nunca chama o CLI em banco existente: com ledger e nada pendente ⇒ `ready`; pendente ⇒ `STUDY_USE_BUNDLE`; modo `ledgered` aplica versões novas com `schema_migrations` na mesma transação; testes em §8.1/§8.2 (§3.4) |
| M7 | CI | `ci/prodlike_fixture.sql` versionado; `build_prod_apply.py --check`; `test_content_import.sql` com bundle sintético (§3.4, §7) |
| 2 | — | Não existe: a re-revisão de banco da v4 listou majors 1 e 7 e menores a partir do 3; não houve item 2 |
| 3 | Alinhamento de teoria | Ver validação 2 |
| 4 | Cobertura do exportador | Ver m16 |
| 5 | Padrões do `\if` e recusas | `\set local_mode_given false` antes do bloco; recusas por `study_ops.assert_true` (erro SQL), testadas (§3.4, §8.1) |
| 6 | Comando do CI | `python -m unittest discover -s scripts/studies -p 'test_build_prod_apply.py'` (§3.4, §7) |
| 8 | `agents_cap` | Ver validação 8 |
| 9 | CHECK substituto↔aprovação | Ver validação 4 |
| 10 | `revision_no` do release | Staging grava 1; importador exige `coalesce(max,0)+1 = 1` (§6.1, §6.2) |
| 11 | Famílias | Derivadas só das revisões finais; sem família vazia; contagem no manifest; chave natural de `content_items` só com `source_identity` não nulo (§6.1, §6.2) |
| 12 | Baseline NULL | Atualizado dentro da transação de 0014; `verify_chain('full')` falha com NULL (§3.3) |
| 13 | Constante do blueprint | `hash_json` do `CGU_BLUEPRINT` embutido em 0021 (§5.3, §6.2) |
| 14 | Frases duplicadas | Removidas (§5.1, §5.3) |

## 18. Revisão (v6) — achado → resolução

Estado da convergência: banco 0 bloqueadores / 0 majors (convergido na v5); validação 0 bloqueadores / 2 majors, resolvidos abaixo. §17 recebeu as linhas ausentes (validação #5 e banco #2 não existem nas listas recebidas).

### Validação — majors

| # | Achado | Resolução |
|---|---|---|
| 1 | Revisão humana entre rodadas | Regra `key-review-v2` por item sobre toda a linhagem (gatilhos de chave em qualquer rodada, rejeição anterior, teoria conceitual/vazamento, substituto, diff original→final); aprovação ligada aos hashes da revisão final; teste "r1 muda a chave, r2 só redação" (§4.8, §8.1) |
| 2 | `review_hash` sem seqs e reproduzível | Builder com formas fechadas (alinhamento `{topic_revision_id, contract_hash, role, objective_keys}`, fonte `{source_revision_id, checksum, locator}`), recusa chaves extras; teste de CI com seqs deslocadas (§4.1, §8.1) |

### Validação — menores

| # | Achado | Resolução |
|---|---|---|
| m1 | Etiquetas UUIDv5 e NS | `NS` definido e gravado; nomes com `fix|`, `replacement|`, `family|`, `revision|`, `verdict|` (§4.7, §6.1) |
| m2 | Fila humana provável 250–320 | Estimativa revista; parâmetro `human_queue_stop` (default 200); run típico provavelmente para e o mantenedor escolhe elevar ou estreitar (§4.8, §13) |
| m3 | Limiar das iscas | Tolerância explícita ≤5 discordâncias de chave em ~100 pares; Wilson só reportado; piloto não calibra (§4.8, §5.1) |
| m4 | Referências de override | `agents_override_ref` e `audit_override_ref` separados (§5.1) |
| m5 | Redação da sequência e da amostra | Fila da primeira passada nasce vazia; rejeição ⇒ próxima rodada ou substituição; pool da amostra definido; backfill do estrato de 8; permutação exata de índices (§4.2, §4.5, §4.8) |
| m6 | Retomada, E0, commit | Maior prefixo inalterado; E0 verifica resultados de filhos no journal do pai; `canaries.commit` (§4.5) |
| m7 | `official_question_reproduction` e `development_dataset` | 333 originais sem o campo seguem verbatim; corrigidas/substitutos gravam `false` explícito; `development_dataset` sai da whitelist (coberto pelo hash do original) (§4.7) |
| m8 | Motivo de reter a resposta cega | Reescrito (§4.7) |
| m9 | Faixas, tamanho dos pacotes, folga | Uma faixa 110–138 no corpo; etapa 2 da primeira passada com orçamento duro de 65 mil; FFD por nó com divisor de planejamento 50 mil; N e C recalculados (§1, §2, §4.2, §4.9, §11) |
| m10 | Importador não re-verifica aprovações | Exportador é o único gate; importador confere contagens e CHECK (§4.8) |

### Banco — menores

| # | Achado | Resolução |
|---|---|---|
| 1 | Import sintético no CI × passo 15 | Helpers IMMUTABLE `study._cgu_blueprint_hash()`/`study._cgu_subject_id()`; CI os substitui por `CREATE OR REPLACE` no scratch; nunca parâmetro (§6.2) |
| 2 | Checagem de modo/host antes do DDL | Casts de recusa antes de `CREATE SCHEMA study_ops` (§3.4) |
| 3 | Documento transportado por entidade | Tabela por entidade, sem IDs substitutos de prod (§6.1) |
| 4 | Hash sem seqs | = validação 2 |
| 5 | `schema_migrations` sob `\if :local_mode_given` | §3.3 |
| 6 | Filtro de caminhos do CI | `supabase/prod-apply/**` e `scripts/studies/ci/**` (§7) |
| 7 | Ensaio do adopt | Segundo banco `study_adopt_rehearsal` no mesmo cluster; equivalência no clone antes do adopt real (§3.4) |
| 8 | Caminhos de recuperação e runbook | Lista em §3.4; `psql -X`; fallback IPv4 = pooler de sessão 5432; `DROP SCHEMA IF EXISTS` (§9) |
| 9 | `setup_cgu_development.py`, teste local-only, plpgsql | §7, §6.2 |

Todos os achados recebidos estão resolvidos; o status passa a "v6 — aprovada para implementação (pendente de confirmação do mantenedor)".

### Verificação final da v6 — menores incorporados

| # | Achado | Resolução |
|---|---|---|
| m1 | Condição 5 só original→final; polaridade | União dos diffs adjacentes da linhagem; inversão "correta"↔"incorreta" em ABCD/ABCDE é semântica; testes (§4.8) |
| m2 | Linhas conflitantes de aprovação | `HUMAN_REVIEW_CONFLICT` no exportador, testado (§4.8) |
| m3 | Ordenação do builder | `COLLATE "C"`; twin TS por ponto de código (§4.1) |
| m4 | Constantes e marca de scratch | `verify_chain('full')` confere `_cgu_subject_id()` e `_cgu_blueprint_hash()`; `test_content_import.sql` exige marca de scratch (§3.3, §6.2) |
| m5 | Projeção exata por entidade | `bundle_projection` remove exatamente o "Fora do bundle"; adoção composta; ordem determinística (§6.1) |
| m6 | Totais | Típico N=138, alto N=164, n_autor 19, ≈US$109; atualizado em §1/§2/§4.9/§11 |


## 19. Confirmação do mantenedor (15/10/2026)

- **Início**: implementar apenas a etapa 1 (correção da 0014, 0019–0021, bundle de aplicação, `local_database.py`, exportador/importador, CI, ensaio PG 15.8). Parar e relatar antes do piloto de validação; piloto e campanha completa exigem novo go.
- **Regra de revisão humana estreitada — `key-review-v3` (substitui `key-review-v2` em D17, §4.8, §5.1, §8, §11)**: revisão humana obrigatória **somente** para (a) itens cuja resposta correta mudou de fato entre a revisão original e a final — letra correta, veredito C/E, ou formato (avaliada como união dos diffs adjacentes da linhagem, então reverter e re-mudar também conta) — e (b) **todos** os substitutos (questão ou teoria). Reescritas de enunciado C/E, textos de opções e correções de teoria que não mudam a resposta vão para a amostra estratificada (sem revisão obrigatória). O mantenedor aceita o risco residual (p. ex. enunciado C/E reescrito mantendo o veredito, inversão de polaridade em ABCD sem troca de letra). `human_rule_version CHECK(='key-review-v3')`; parada da fila mantém o parâmetro (default 200) — com a regra estreita espera-se ficar abaixo.
- **`generation_metadata`**: manter verbatim (sem veto), com o aviso de proveniência em `subjects.context`.
- **Voyage**: autorizada a chamada de indexação das revisões corrigidas/substitutas na exportação, teto US$0,10, usando `VOYAGE_API_KEY` do `.env`.
- **Modelo autor (16/10/2026)**: agentes corretores e autores de substitutos usam **Sonnet**
  com `docs/nofluxo-dos-estudos/GUIA-AUTORIA-QUESTOES.md` v2.2 e o pacote completo do tópico
  (teoria inteira incluída). Calibração: Sonnet 10/10 em duas rodadas na rubrica
  `cgu-content-rubric-v1`; Haiku 0/10 em todas as variantes (guia §8). Revisores (etapas 1 e 2,
  desempate) continuam Opus. Reestimar o custo de autoria no piloto com Sonnet.
