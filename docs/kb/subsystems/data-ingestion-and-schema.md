---
id: SUB-data
aliases:
  - DBA SIGAA scraping ingestão
  - banco schema migrations currículo equivalências histórico PDF
watches:
  - nofluxo_estudos/**
  - docs/nofluxo-dos-estudos/**
  - docs/marca-e-posicionamento.md
  - backend/docs/**
  - backend/scripts/export_schema.ts
related:
  - SUB-backend
  - SUB-frontend
  - SUB-ai
  - SUB-security
  - SUB-ops
title: Academic data ingestion and database schema
owns:
  - scripts/studies/**
  - DBA/**
  - supabase/**
status: source-reviewed
last_verified: 2026-10-08
---

# Academic data ingestion and database schema

This subsystem collects the UnB academic catalogue and offerings, transforms them
into Supabase rows, and supplies contracts consumed by the Svelte frontend,
Express API and Darcy services. Its Python PDF parser is retained for tests and
historical reference; the product's current transcript parser runs in the browser.

Scoped study-question tooling review on 2026-11-03: `scripts/studies/` also owns
the exam transcription drafts described in
`docs/nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md`. Explicit local scientific
editorial revisions and independently reviewed direct topic curation preserve
original native evidence; their provenance consumer appends new deterministic
draft revisions. Direct mappings have a separate origin and cannot manufacture
Jev grades or clear scientific/provider/source holds. Existing taxonomy metadata
is pinned to its native snapshot; proposed leaves do not publish the active tree.
This scoped source review does not refresh the academic ingestion review below.

Scoped theory-authoring review on 2026-11-04: `scripts/studies/theory_lessons.py`
authors original Portuguese lessons from frozen topic/source packets, with a
separate Claude review, shared durable US$20 admission cap and native-response
evidence. `prepare_theory_publication.py` verifies the final lesson against that
review input and emits a pinned publication transaction. Migration
`202610120034_study_theory_review.sql` adds private immutable review records and
`record_theory_validation`; it neither enables local validation in production nor
reuses a transcription, university or subagent receipt. The new curriculum shares
unchanged question adoptions and adds one theory item per existing topic. Source
references distinguish bibliographic records/editorial briefs from full text.

**Evidence boundary:** the files and symbols below were reviewed on 2026-10-07.
No scraper, ingestion command, schema export or database query was executed for
this document. `source-reviewed` establishes what the checkout implements, not
that a scheduled job succeeded, a migration was applied, a dataset is complete,
or the live Supabase schema matches these files.

## Code and data map

| Area | Entry points and role |
|---|---|
| Catalogue structures | `DBA/scraping/scraping_ementa.py::scrape_estruturas`, `extract_dados_por_nivel`, `extract_prazos_cargas` collect curricular structures and graduation metadata. |
| Subject relationships | `DBA/scraping/scraping_equivalencias.py::processar_departamento`, `coleta_dados`, `salvar_por_departamento` collect subject details, prerequisites, corequisites and generic/course-specific equivalences. The session visits `SIGAA_HOME_URL` before the component search (without it SIGAA answers the search POST with 302 to `/sigaa/public/` and every department came back empty, #108); a result page with neither `table.listagem` nor the `SIGAA_BUSCA_VAZIA` notice raises and enters the retry loop. HTML parsing is pure: `parse_detalhes_componente` → `extrair_detalhes` (only the `visualizacao` table's own rows) and `extrair_equivalencias_especificas` (each `tr` once, active rows only — no end-of-validity date). |
| Offerings | `DBA/scraping/scraping_turmas.py::main`, `processar_departamento`, `coleta_dados` collect classes for an explicit year/semester. |
| Department inventory | `DBA/scraping/atualizar_departamentos_id.py::coletar_ids_departamento` and `DBA/scraping/departamentos_ID_unb.csv` support department traversal. |
| Academic calendar | `DBA/scraping/scraping_calendario_academico.py::parse_calendario`, `scrape_calendario_academico` collect regular `.1`/`.2` periods from the SAA calendar page. |
| Database synchronization | `DBA/database/01_insert_cursos_matrizes_materias.py` through `06_insert_calendario_eventos.py` provide the ingestion operations described below. |
| Logical expressions | `DBA/database/expressao_parser.py::parse_expression` converts textual subject expressions to JSONB trees; `diff_utils.py::diff_campos` implements field synchronization rules. |
| Retained Python PDF parser | `DBA/parse_pdf/pdf_parser_final.py::upload_pdf` exposes a Flask test/development endpoint. |
| Current browser PDF parser | `frontend/src/lib/services/pdf/pdfParser.ts::parsePdf` orchestrates PDF.js positional discipline extraction and text metadata extraction. |
| Schema evidence | `backend/docs/database_schema.json`, `database_tables.md`, `database_functions.sql`, `database_triggers.sql`, `rls_policies.sql` contain the checked-in export. |
| SQL changes | `supabase/migrations/*.sql` contain a generated baseline and manually applied feature/security changes. |

`DBA/dados/**` is ignored by `.gitignore`, with a tracked exception for
`DBA/dados/cursos-de-graduacao.json`. Consequently a clean checkout is not a
complete catalogue input bundle. The tracked `DBA/turmas_2026_1/` directory is a
dated collection of outputs, not the current default input path for script 03.
The live offering scraper writes to
`DBA/dados/dados_finais_teste_p_depto_20`; relationship scraping writes to
`DBA/dados/materias`; curricular structure input is
`DBA/dados/estruturas-curriculares`. These defaults are defined in
`scraping_turmas.py::DEFAULT_OUTPUT_DIR`,
`scraping_equivalencias.py::OUTPUT_DIR` and `database/config.py`.

## Ingestion operations and write contracts

The numbered scripts express dependencies, not one atomic transaction. The
workflows run catalogue, relationship, offering and calendar synchronization as
separate operations. All five ingestion scripts have `--dry-run`, but dry runs
still initialize the Supabase client and read database state; they are not
offline validation commands.

### Campus and academic units (2026-12-21)

`DBA/scraping/scraping_campus_unidade.py` reads the official Dados Abertos UnB
datasets `cursos-de-graduacao` and `unidades-academicas`. It fills
`public.unidades` (all units; `id_unidade_pai` is NULL when the parent is not in
the dataset) and `cursos.campus`, `cursos.id_unidade` (most specific unit; the
faculty of a department is its parent) and `cursos.id_curso_sigaa`. The bridge
from dataset course id to `cursos.id_curso` is the SIGAA curriculum page, cached
in `mapeamento_opcao_cache.json`. A dataset record matched by code is never
borrowed by name for a homonym; unmatched courses stay NULL.

It is a manual step (dry run by default, `--apply` writes); no workflow runs it,
so newly ingested courses have no campus. The migration
`20261221_cursos_campus_unidade.sql` and the matrix cleanup
`20261221b_limpeza_matrizes_duplicadas.sql` were exercised on a local stack
(`supabase/local-dev/`); this document does not prove they are applied anywhere else.

`get_or_create_curso` identifies a course only by its code. The former lookup by
name, shift and degree attached matrices to homonyms (Enfermagem Ceilândia on the
Darcy course).

### 01 — courses, matrices, subjects and curriculum membership

`01_insert_cursos_matrizes_materias.py::main` loads caches and processes the
curricular structure JSONs. `get_or_create_curso`, `get_or_create_matriz`,
`get_or_create_materia` and `insert_materias_por_curso_batch` insert missing rows.
`get_or_create_materia` can supplement the structure using subject details.

The primary domain contracts are:

- `cursos.id_curso` is the numeric curriculum code before `/`, with no added
  offset for the teaching shift. A curriculum `8150/-4` corresponds to course
  ID `8150`. Explicit insertion of that ID requires a compatible non-IDENTITY
  course column.
- `matrizes.curriculo_completo` is `codigo/versao - periodo`, without `DIURNO`
  or `NOTURNO`. Existing matrices also match by course, version and effective
  year; `build_curriculo_completo_sem_turno` supplies the normalized string.
- `materias_por_curso.tipo_natureza`: `0` means mandatory, `1` means optional.
  `nivel` and `tipo_natureza` accept zero as a meaningful value.
- `normalizar_cursos_id_legado` attempts to rewire matrix and equivalence course
  IDs from the old `codigo_base + 100000` convention and delete the obsolete
  course row. It catches FK-rewiring exceptions and FK-related delete failures,
  so completion is not guaranteed. This operation is a structural database
  change, beyond inserting rows.

The current code also corrects existing rows. `REGRAS_CURSO`, `REGRAS_MATRIZ`,
`REGRAS_MATERIA`, `REGRAS_MPC` select fields, while `flush_updates` persists
accumulated changes. Course name/type/shift, matrix required workloads and
`formatura`, subject workload/description/department, and membership
level/nature can change. `get_or_create_matriz::_update_row` also updates matrix
`status` when the incoming value is not `None` and differs. Subject names are
filled only when currently empty. The matrix version/effective year are
matching keys and are not diff-updated.

`diff_utils.py::diff_campos` preserves existing data when the incoming value is
empty or absent: nonempty strings correct differences, workload changes require
a positive integer, nonempty JSON corrects JSON differences, and the integer
rule permits zero. In `get_or_create_materia`'s fallback lookup path, direct
updates correct description and department whenever a nonempty incoming value
differs; workload is directly filled only when currently missing or zero and
the incoming value is positive. These fallback operations differ from the
cached workload diff, which can also correct a nonzero workload.

**Documentation cleanup completed:** the outdated matrix-only update rule and
missing migration-file reference were removed while reconciling the guides on
2026-10-07. [DBA/database/README.md](../../../DBA/database/README.md) now documents
the actual synchronization and ID contracts; [DBA/README.md](../../../DBA/README.md)
maps the current data paths, automation and test boundaries. That cleanup does
not establish which schema changes have been applied to the live database.

### 02 — prerequisites, corequisites and equivalences

`02_insert_pre_requisitos_equivalencias.py::main` reads subject JSONs, resolves
subject IDs from `materias.codigo_materia`, caches existing relations, parses
expressions and inserts missing relations in batches with row fallback.
Rows whose subject cannot be resolved are skipped; parse failures are counted.

Prerequisite and corequisite deduplication keys are subject ID plus the original
expression. Equivalence keys add course ID and curriculum text
(`_chave_equi`). Generic equivalences omit course/curriculum scope; specific
equivalences resolve a valid course via `id_curso_from_curriculo`, retain
curriculum text, and convert a supplied effective period via `periodo_to_date`.
The `main` path adds missing expression records; it does not replace or delete
outdated relations. A changed expression can therefore coexist with the older
one rather than updating it in place.

`expressao_parser.py` normalizes nonbreaking spaces and Unicode parentheses,
recognizes case-insensitive `E`/`OU`, and uppercases subject codes. The output is
either a code string or `{"operador":"E"|"OU","condicoes":[...]}`. `E` binds
more tightly than `OU`; nested occurrences of the same operator are flattened.
Malformed parentheses and leftover tokens raise `ValueError`. The tokenizer
skips unrecognized characters, so this parser is not a lossless textual grammar
validator. `is_expressao_valida` checks the supported recursive tree shape.

### 03 and 04 — offering synchronization and reconciliation

`03_insert_turmas.py::normalizar_linha_turma` resolves the subject FK, trims
strings, normalizes vacancy numbers, and recalculates remaining vacancies when
offered/occupied counts are present. `flush_upsert` writes on the unique key
`(id_materia, turma, ano_periodo)` (`uq_turmas_oferta`). Rows carry update
timestamps for subsequent reconciliation. Unknown subject codes, incomplete
keys and invalid source files are skipped and reported.

`04_reconciliar_turmas.py::listar_turmas_obsoletas` selects rows for exactly the
requested `--ano-periodo` whose `last_updated_at` precedes the scrape start.
`apagar_turmas` deletes their IDs in batches; `--run-started-at` or
`RUN_STARTED_AT` is mandatory. Previous semesters are outside the selection.

**Completeness gap:** a zero exit code is not sufficient evidence that every
department was scraped and upserted. The scraper only retains departments that
returned offerings; script 03 can return normally when no JSON files exist and
can continue after per-file/per-row errors; `flush_upsert` catches row failures
and reports a partial batch. Script 04 has no independent completeness gate
before deleting untouched rows. The workflow calls reconciliation after the
preceding commands succeed. A partial collection can therefore make valid rows
appear stale. This is a source-level risk, not a reproduced production incident.

### 05 — calendar synchronization

`05_insert_calendario_academico.py::validar` requires `AAAA.1`/`AAAA.2`, an integer
year consistent with the period, and an end date after the start. Dates change
from `DD/MM/YYYY` to ISO dates. Invalid entries are logged and skipped; no valid
periods abort the run. `buscar_existentes` compares dates; changed dates are
logged. `main` upserts on `periodo` when a new period or date change exists.
The generated `limite_matricula_25pct` column is deliberately omitted from
writes. A metadata-only change in `texto_bruto` does not trigger an upsert when
all existing dates are unchanged.

The scraper locates year sections and semester ranges `.1`, `.2` and summer `.4`
in the SAA HTML (summer line observed as `2026.4 (verão): 11/01 a 17/02/2027`,
start without year, crossing the year boundary; `ano` stays 2026). Other special
periods are omitted. Validation accepts `AAAA.[124]`; a local, unapplied migration
relaxes any DB format CHECK, and production RPCs `periodo_letivo_atual()`/
`periodo_letivo_vigente` should ignore `.4` (not verifiable from the repo). This depends on the page's structure
and is not proof of current calendar accuracy.

### 06 — calendar events from SAA PDFs (2026-12-20, source + local tests only)

`DBA/scraping/scraping_calendario_eventos.py` discovers the PDF links on the SAA
calendar page by link text/accordion ("Calendário de Matrícula 2027.1
(15/12/2026)", "Calendário por Atividades …", "Calendário de Verão … – 2026.4
(…)"); the date in parentheses is the PDF version and the newest per
(type, period) wins (URL naming is not trusted). A recognized link without the
"(dd/mm/aaaa)" version is kept as the oldest possible version (used only when no
other link for that period exists; `pdf_versao` null) and raises one
`::warning::` per link. `baixar_pdf` accepts only
`https://saa.unb.br` (no foreign-host redirects, ≤ 2 MB, PDF Content-Type and
`%PDF` signature), in memory. `extrair_paginas_pdf` uses pdfplumber
(`DBA/scraping/requirements.txt`) lazily; parsers are pure functions over
words/tables: `parse_matricula` (x-coordinate columns, 12 events + `periodo_aulas`),
`parse_verao` (table, no rematrícula, year rollover) and best-effort
`parse_atividades` (período letivo/aulas, 25/50/75% marks, retirada,
trancamentos, consolidação de menção, desligamento, legend holidays). Hours come
only from descriptions; otherwise 00:00 / 23:59:59 at -03:00; an end "23h59"
becomes 23:59:59. `validar_evento` drops (with `::warning::`) rows whose
start > end, short-window events > 60 days, **timed** description dates
("HHh … do dia DD/MM") diverging from the date column, or dates outside
[aulas start − 120 d, aulas end + 60 d] — detects the real 2026.2
"30/01 e 31/07/2026" typo. A date quoted without hour mid-sentence ("… vaga na
matrícula até 01/03/2027") that diverges is only a `::warning::`; the event is
kept with the column dates. `ordem`: MMDD of the date for single-day types
(`feriado`, `ponto_facultativo`, `marco_25/50/75pct`; 02/04 → 402), stable when a
PDF rectification inserts a holiday; other types 0, or 0, 1, … by start when a
(periodo, tipo, executor) has several windows.

`DBA/database/06_insert_calendario_eventos.py` upserts into
`public.calendario_academico_eventos` on `(periodo, tipo, executor, ordem)`,
always with `fonte='scraper'`, after reading existing keys and **skipping
`fonte='manual'` rows** (reported count; the table trigger is a second guard).
If a (periodo, tipo, executor) group's new key set differs from the stored one
**and** the group has a manual row, the whole group is not written
(`::warning::`), so a manual edit is never overwritten or duplicated by a shifted
`ordem`; a manual holiday inserted by hand should use `ordem` = MMDD.
One failed PDF is a warning; write failure exits 1; missing table/columns exit 2
with an error naming `supabase/migrations/20261220130000_calendario_academico_eventos.sql`.
Stale scraper rows are not deleted: orphans inside collected groups are reported
as `::warning::`. Manual check on 2026-12-20 (re-run after the review fixes) against the five
downloaded PDFs: 12/12 events for 2026.1 and 2027.1, 11/12 for 2026.2 (the typo
row rejected as intended), Verão 2026.4 17 events, Atividades 2027.1 all target
types. Workflow application and DB state not verified.

## Scheduled pipelines

These are checked-in workflow definitions; their most recent executions were
not inspected.

| Workflow | Trigger and sequence |
|---|---|
| `.github/workflows/scrape_ementa.yml` | Manual or day 1 at 00:00 UTC: curricular scraper → script 01. |
| `.github/workflows/scrape_equivalencias.yml` | Manual or successful `Scrape Ementa`: relationship scraper → script 02. |
| `.github/workflows/scrape_turmas_lite.yml` | Manual, successful `Scrape Equivalencias`, or 30-minute cron: decision RPC → offering scraper → script 03 → script 04. |
| `.github/workflows/scrape_calendario.yml` | Manual or Monday at 02:00 UTC: SAA calendar scraper → script 05 → script 06 (calendar PDFs, `continue-on-error`). |

The offering workflow's `jobDecisao` calls `scraping_turmas_decisao`. Calendar
phase/admin mode determine the cron cadence. `rapida` enables every tick;
`diaria` enables cron ticks during 03:00 UTC's hour; other values skip cron.
Manual and successful chained runs bypass the cadence, including the off mode.
Missing RPC data falls back to daily cadence and, when the period is missing,
the month-based semester formula. `scraping_turmas.py::ano_periodo_atual` has
the same formula as a standalone fallback; workflow-provided arguments take
precedence, and each resulting row retains the period extracted from SIGAA.
In December and January (America/Sao_Paulo), the matrix also includes the summer
period `AAAA.4` (classes in Jan/Feb; in January `AAAA` is the previous year, to
cover extraordinary enrollment) on manual runs,
the monthly chain and the 03:00 UTC cron tick. The calendar now also stores `.4`;
the workflow's "next period" lookup filters `periodo=not.like.*.4`, so summer never
becomes the current or next period, and script 04 reconciles it on its own.

Ementa/equivalence workflows include auto-commit actions for collected JSONs,
while `.gitignore` excludes those dataset paths. Their definitions show the
intended commit step but do not prove successful data publication. Calendar and
offering workflows use read-only repository permissions and keep data in the
database. Uploaded artifacts select scraper logs; comments deliberately exclude
database operation logs that run with privileged credentials.

## Credential and safety boundary

`database/config.py` searches backend/root/current-directory/DBA `.env` files
and selects `SUPABASE_SERVICE_ROLE_KEY`, then `SUPABASE_SERVICE_KEY`, then
`SUPABASE_KEY`. It rejects missing keys, publishable-key prefixes and unknown
formats; it permits secret-key and legacy JWT prefixes. Prefix validation is
not a verification of JWT role or whether an old credential remains valid.
The configured URL has a default, so operating against a different environment
requires checking the intended target explicitly.

The scripts create Supabase clients at import time. Do not import ingestion
modules merely to run an offline smoke test, and do not use their dry runs to
claim no external access. Credentials must remain in environment configuration;
the KB requires no `.env` contents or privileged query output.

## Schema exports, baseline and later migrations

The checked-in `backend/docs/database_tables.md` and
`supabase/migrations/latest_init_from_export.sql` identify their export as
**2026-07-16T23:00:16.419383+00:00**, using RPC. The generated baseline describes
21 tables, one view, 181 functions, five triggers and 35 policies. These numbers
describe that export, not today's database.

`backend/scripts/export_schema.ts::exportSchema` tries the `export_schema` RPC
and can fall back to table/OpenAPI discovery and inferred column information.
It writes the five export documents. Although `parseCliArgs` recognizes
`--write-supabase-migration`, the current `if (true)` block always writes a
baseline migration too. Therefore `cd backend && npm run export-schema` is a
live read plus local documentation/baseline rewrite, not a harmless local
inspection. It was not run during this review.

The generator calls its baseline best-effort. Local test setup can compensate
for omitted constraints/security properties; `ticket_chat.sql`, for example,
adds the ticket audit action CHECK omitted from the export, and
`20260928_rls_catalogo.sql` enables `turmas_historico` RLS omitted from the
generated SQL. Do not replace live schema or migrations based solely on this
baseline.

| Later SQL file | Source-defined contract |
|---|---|
| `20260928_casar_disciplinas_premortem.sql` | Replaces transcript matching and equivalence evaluators; handles matrix ambiguity, expression conjunctions, course/effective-date scope and other-matrix subjects. |
| `20260928_rls_catalogo.sql` | Enables matrix RLS with public SELECT, restores baseline-missing offering-history RLS, conditionally revokes old test-table grants. Leaves `materias_vetorizadas` RLS as an explicit pending item. |
| `20260928_vw_creditos_por_matriz_id_curso.sql` | Adds course ID to `vw_creditos_por_matriz`, retaining `security_invoker`. |
| `20260929_darcy_cota.sql` | Adds AI usage user/question traceability, daily quotas, concessions and reservation/admin RPCs. |
| `20260929b_dashboard_rastreabilidade.sql` | Extends AI cost/support metrics; requires the quota migration and ticket chat SQL. |
| `20260930_ai_saldo.sql` | Adds insufficient-credit markers, manually entered balance/recharge records and balance estimate/configuration RPCs; depends on quota and cost-traceability SQL. |
| `20261116_ai_saldo_sem_creditos_por_modelo.sql` | Re-creates `ai_saldo_status_em` with `sem_creditos.por_modelo` (refusals per model in the window), so the admin alert names Claude or Maritaca instead of assuming Claude; levels and counts unchanged. Requires `20260930_ai_saldo.sql`. |
| `preferencias_grade.sql` | Defines per-user/per-subject shift/teacher preferences. |
| `security_scans.sql` | Defines security scan metadata and admin-only health reporting; findings store fingerprints rather than secret values. |
| `ticket_chat.sql` | Defines ticket messages, permission-checked write/read RPCs, Realtime and retention. |
| `ticket_chat_nao_lidas.sql` | Adds per-user read cursors and unread summaries; requires ticket chat SQL. |
| `casar_disciplinas_function.sql` | Retains another transcript-matching function definition; overlapping definitions must be interpreted with later patches and test bootstrap, not treated as simultaneous authority. |

These SQL files instruct manual application in the Supabase SQL Editor. Their
presence establishes intended changes; application status and rollback history
are unknown. File ordering alone is not a deployment ledger.

**Known missing schema evidence:** `01_insert_cursos_matrizes_materias.py::load_cache_matrizes`
requires `matrizes.status`, `ch_maxima_componentes_eletivos` and `formatura`.
All three are absent from the matrix columns in the checked-in
`backend/docs/database_schema.json` and the baseline table definition; this was
verified directly after the README cleanup. Calendar ingestion also requires
`calendario_academico` (including generated cutoff), and the offering workflow
requires `scraping_turmas_decisao`. Those definitions are
absent from the checked-in July export/baseline and the reviewed migration set.
The exported `periodo_letivo_atual` function still derives the semester from the
month. Current workflow comments describe calendar-based behavior, but the
actual live replacement cannot be established from these files. A future schema
refresh or explicit migration is needed to make those contracts reproducible.

## Tests and what they establish

`DBA/tests/conftest.py` adds the repository root to import paths. The Python CI
suite runs in `DBA/tests`. `pytest.ini` measures `expressao_parser` and
`DBA.parse_pdf.pdf_parser_final`, emits coverage reports and sets a 45% combined
threshold. Its approximate parser/PDF percentages are historical comments, not
newly measured evidence.

- `DBA/tests/test_expressao_parser.py` imports the production parser and covers
  tokenization, normalization, conjunction/disjunction, precedence, flattening,
  malformed parentheses and tree validation.
- `DBA/tests/test_upload_pdf.py` exercises the Flask endpoint's missing-file 400
  response. Its successful PDF upload case is explicitly skipped.
- `DBA/tests/test_scraping_equivalencias.py` imports the production scraper and
  parses `DBA/tests/fixtures/sigaa_componente_CIC0097.html` (trimmed public
  SIGAA page, 27/10/2026): CIC0097's specific equivalence `( FGA0137 )` per
  curriculum without nested-table duplicates, generic vs specific separation,
  E/OU specific expressions through `expressao_parser`, validity filtering, and
  the home warm-up/retry flow with a fake session. Real network behavior is not
  exercised by the suite; the scraper module is not in the coverage gate.
- `DBA/database/test_diff_campos.py` is a standalone assertion script for the
  production diff helper, outside the standard `DBA/tests` suite.
- `backend/tests-ts/db/casar-disciplinas.pglite.test.ts` and
  `catalogo.pglite.test.ts` exercise SQL contracts in local PGlite using baseline
  and patches. They do not establish live Supabase configuration or deployment.

The Python Flask parser tries `pypdf` text extraction and, if empty, uses
`pdf2image` plus `pytesseract` OCR. Its presence and test coverage do not make it
the current user upload route. See `frontend/src/lib/services/pdf/pdfParser.ts`
and the historical plans `10-PDF-UPLOAD.md`, `16-CLIENT-SIDE-PDF-PARSING.md`,
`16-PDF-PARSER-REWRITE.md`, `17-POSITION-BASED-PDF-PARSING.md` for the migration
context; current code determines the active contract.

## Open verification work

The main unresolved questions are dataset completeness and safe reconciliation,
schema reproducibility for calendar and the additional matrix fields,
workflow data-commit behavior under ignored paths, and actual migration/job
state. README rule/path drift was resolved by the documentation cleanup.
`DBA/package.json` also references one-off JS migration scripts under
`dados/expressao_logica` and `scripts` that are not tracked in this checkout;
those npm commands are not established runnable entry points from repository
source alone.

Source review is complete for this page. Tests, scraping acceptance, database
state and production acceptance remain separate evidence stages.


## Confiança curricular e finalidade de dados — 08/10/2026

O plano alinhado à marca mede origem/idade da base, tentativa e sucesso de scrape,
escopo/data/responsável de conferência e ciclo de erro/correção/retorno. Scrape verde
não confere matriz nem demonstra que tickets estejam ligados a cada disciplina.
Esses contratos permanecem propostos, sem migration ou processamento novo.

Analytics institucional não usa trajetória pessoal ou ranking punitivo. Cadastro,
DAU/MAU, alunos matriculados e retorno ao app têm denominadores distintos; nenhuma
inferência causal de evasão foi criada. [Marca](../../marca-e-posicionamento.md).


## Planejamento Nofluxo dos Estudos — 12/10/2026

O [plano do Nofluxo dos Estudos](../../nofluxo-dos-estudos/PLANO.md) prevê domínio de estudos separado do currículo SIGAA, referências opcionais, revisões de conteúdo/progresso e agregados. Mesmo projeto Supabase no destino futuro; migrations/testes só locais, explicitamente autorizados em DEC-STUDY-001. Bootstrap restaurável, schema/prefixo e retenção são escolhas/verificações pendentes. Nenhum SQL novo foi criado ou aplicado.


### Contratos confirmados do app em 12/10/2026

Plano 0.3/DEC-STUDY-002 confirma equivalência estrita de tópicos reutilizados, aprendizado por questões/diagnóstico, prática híbrida, difficulty inicial/reestimada e dados individuais compactos de uso/erro. Critérios numéricos, retenção e aplicação SQL permanecem pendentes. A árvore CGU deve representar quatro especialidades do edital, sem escolher subconjunto implicitamente.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Modelo recomendado separa tópico/contrato, placement/release, item/revisão e adoção temporal por geração de commit. One revision/item/subject/snapshot, status/family/source pinados e SQL distinct para contagens; clock transacional não é nextval. Temporal versus catálogo-release tem gate comparativo; migrations não escritas/aplicadas. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Piso20 por tópico aumenta cenários de question rows/adoções. CGU bruto473 folhas não é contagem de contratos únicos; envelope20–30k é hipótese didática, escala2M/10M gate futuro. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

Dono do schema `study` e de `scripts/studies/**`: duas migrations versionam tópicos/fontes/conteúdo, árvores, adoptions e catálogo temporal. Amostra local: 100 questões/5 teorias/5 tópicos/4 currículos; helpers de bootstrap/load/test/storage guardam projeto isolado. Inventários exatos, cobertura20 e índices/FTS verificados; nenhum SQL hosted/baseline acadêmico reaplicado. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

SUB-data mantém os scripts de preparação/execução em `scripts/studies/**` e as fixtures de conteúdo/gold em `supabase/fixtures/studies*`. O benchmark lexical e de embeddings locais/hosted foi executado sobre 110 documentos editoriais e 400 consultas. Corpus de cinco tópicos e rótulos revisados têm limites de cobertura; a avaliação mede recuperação, não validação semântica de questões. Não houve SQL no Supabase hosted nem integração com alunos, mobile, admin ou MCP.

Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

SUB-data mantém `scripts/studies/embed_gemini.py` e `test_gemini_transport.py`. A rodada executada reutiliza os 110 documentos e 400 consultas congelados de cinco tópicos; novos requests somente Gemini. Perfis 001 em 512/768 e 2 em 512/768/1024 usam dimensões derivadas de vetores válidos; comparadores Voyage/Nano/Qwen anteriores foram reavaliados por cache, sem novas chamadas. Não houve alteração de gold, novas migrations ou SQL no Supabase hosted. Recuperação editorial não valida semanticamente questões nem integra alunos/mobile/admin/MCP.

Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).

Compatibilidade do ambiente compartilhado: `embed_retrieval.load_key` seleciona somente Voyage quando `GOOGLE_API_KEY` também está presente, preservando modo 0600/propriedade/arquivo ignorado e recusando campos inesperados/duplicados. Três testes fake adicionais verificam a seleção e os guards; não houve chamadas novas ao provider Voyage.


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. SUB-data mantém SQL/inventários e scripts de retrieval. Perfil técnico inicial Voyage-4 512 como projeção derivada; índice/worker ainda pendentes. Piso 20 separado de granularidade/famílias e critérios do aluno.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Dono do schema/scripts acompanha split/remap versionado e inventários exatos. IDs de material/tentativas preservados; coverage20/famílias e migração da evidência são contratos separados. Nenhuma migration nova.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Coverage20 é meta editorial; deficit flag não é lifecycle/access gate. Inventários mantêm contagem válida/revisões/famílias; domínio pessoal usa evidência própria. Nenhuma migration nova.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. O review conferiu library_bindings nos inventários atuais: ainda falta adopted scope autorizado/safety. Refinamento batch/receipt completo/grounding são implementação a fazer;71checks anteriores não os provam.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

Migration006 troca novas cópias de memberships por versões imutáveis com intervalos de release, leitor canônico `study.resolve_adoptions(release,seq)` e placements embutidos. Linhas legadas e IDs preservados; novas IDs não devem ser joined a adoption_placements. Carregamento/preview/finalização completos mantêm CAS, histórico e validação de todo candidato. Benchmark1000subjects×20items×12releases: membership16998400B versus134848512B (7,93×), excluindo core/nodes/manifests/learner; não prova capacidade total nem billing. [Método/evidência](../../nofluxo-dos-estudos/SHARED-ADOPTIONS-IMPLEMENTACAO.md).

Migrations007/009 introduzem ledger imutável de aluno, contagem variável apenas em revisão e memberships assessed por slot;008 telemetria compacta com RLS sem grants de cliente, counters/retention e watermarks. Chain001–012 aplicada somente local; rehearsalDDL em schema privado passou e rollback verificado. [Rehearsal](../../nofluxo-dos-estudos/MIGRATION-CHAIN-VERIFICACAO.json). Bootstrap portátil macOS/Linux preserva guards;6unit tests de recusa passaram. Nenhuma migration hosted/exclusão/backfill produtivo.

## Fechamento da revisão Estudos —13/10/2026

Cadeia study001–012 aplicada apenas na stack local enrolled e reensaiada em schema privado novo com rollback. Memberships compartilhados reduziram7,93×essa representação sintética, sem equivalência a toda base/cobrança. Original SHA preservado; development128nodes/98teorias/1.960questões. Nodes/manifests ainda completos; ACK compacto reduz texto lógico, sem medição física total. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

Cadeia study001–018 aplicada localmente; rehearsal privado com rollback sem grants de cliente. Vetores512/FTS e taxonomy_extension append-only; validação de IDs duplicados e pins de revisão completos.2058adoções publicadas continuam iguais; novos24patches CGU não ativados. Inventários SQL são autoritativos para contagens. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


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

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança.

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: conteúdo CGU para produção, etapa 1 — 16/10/2026

[Runbook CGU em produção](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md) e DEC-STUDY-014 (plano `plans/2026-10-15_estudos-conteudo-para-producao.md`, v6 + §19). Fonte lida, evidência `derived-code`/`derived-schema`; nenhuma migration aplicada em banco remoto, nenhum ensaio PG 15.8 registrado como executado, validação por subagentes não iniciada. Migrations: `202610120014_study_search.sql` editada in-place (DO block cria `search_vectors` com o tipo `vector` do schema instalado, `public` ou `extensions`; a extensão nunca é realocada); novas `…0019_study_hardening.sql` (RLS em `public.admins` só se faltar, RLS em `adoption_epochs`/`release_adoption_epochs`/`adoption_versions`, `REVOKE EXECUTE` em `study` de PUBLIC/anon/authenticated), `…0020_study_agent_validation.sql` (builder `content_review_doc` sem seqs, `agent_review_runs`/`agent_review_verdicts`/`content_imports`/`content_import_reports`, recibo e modo `agent_semantic`, `human_rule_version='key-review-v3'`) e `…0021_study_content_import.sql` (`bundle_projection`, `evaluate_official_coverage`, `import_content_bundle`, `verify_content_import`, `_cgu_subject_id`/`_cgu_blueprint_hash`). `scripts/studies/build_prod_apply.py` gera `supabase/prod-apply/study_chain_<sha12>.psql` (ledger `study_ops.migration_ledger`, `baseline`, `verify_chain`, modos locais `adopt`/`ledgered` restritos a 127.0.0.1:58422); `--check` sem drift em 16/10. `local_database.py` não chama o CLI em banco existente (`STUDY_USE_ADOPT_BUNDLE`/`STUDY_USE_BUNDLE`). `scripts/studies/export_content_bundle.ts` exporta o head do banco local em READ ONLY (`staging.csv`, `manifest.json`, `load.psql`, `bundle.sha256`); bundles `UNVALIDATED-DRY` só valem em scratch. Pendente: piloto/campanha, bundle validado, aplicação em produção (manual, pelo mantenedor). Owner/consumidores revisados nesta mudança.

### Estudos: enriquecimento de teorias CGU com fontes primárias — 17/10/2026

Plano `plans/_implemented/2026-10-16_estudos-fontes-primarias-revisor-honesto.md` (§18). Fonte e registros do plano lidos; evidência `derived-code`/`historical`, sem prova de produção. Em 17/10/2026 o banco de estudos **local** recebeu 29 revisões de teoria CGU enriquecidas com a seção "## Regras, condições e exceções", com fontes citadas; autoria Sonnet e revisão independente Opus (rubrica `theory-source-rubric-v1`) pelo provedor `claude-code-subagent` em modo `local_review`. Driver: `scripts/studies/enrich_sources.ts`; pasta da rodada: `supabase/study-content/cgu-source-enrichment-20261016/` (evidência de índice em `index-evidence/`). O tópico T14 ficou fora por falta de fontes abertas/lei. Reindexação Voyage incremental de 29 documentos (4292/4292 vetores prontos) e `verify --require-vectors` com resultado `pass`. Nada foi aplicado em banco remoto/produção; o enriquecimento não entra em bundle validado nem em produção até o fluxo manual do [runbook](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). Owner/consumidores revisados nesta mudança.

### Estudos: ferramentas do piloto de validação CGU — 17/10/2026

Plano `plans/2026-10-15_estudos-conteudo-para-producao.md` §4/§4.10 (piloto autorizado pelo mantenedor em 17/10/2026). Evidência `derived-code` + testes executados (`studies-review-pilot` 42/42; com `studies-review-verdict`/`hash-parity`, 95 passam, 3 só-locais pulados); piloto **não executado**. Scripts em `scripts/studies/`: `review_pilot_lib.ts`, `build_review_packets.ts` (seleção, canários com compromisso `canaries.commit`, pacotes cegos de etapa 1 sem chave/explicação, etapa 2, desempate e correção; acesso READ ONLY ao banco local), `build_workflow_waves.ts` (scripts de workflow pai/filhos; rótulos `<etapa>:<lote>:a<n>:<sha12>`; pai devolve só contagens), `extract_journal.ts` (valida e congela saídas, recusa pacote/mapa divergente), `compile_review_verdicts.ts` (regra §4.4, iscas, canários, equilíbrio de chaves, `key-review-v3`, métricas e projeções §4.9) e `apply_fixes.ts` (revisões corrigidas em arquivo, nunca no banco). Agentes sem ferramentas `.claude/agents/study-content-reviewer.md` (Opus) e `study-content-fixer.md` (Sonnet) — carregam só ao iniciar a sessão (gate E0). Piloto = lotes 1 e 8 (desvio registrado em `selection.json`: lotes 1–7 só têm CE) com 6 canários; saída em `supabase/study-content/cgu-prod-review-20261015/` (`private/` e `runtime/` fora do Git). Revisões independentes Opus da ferramenta sem bloqueios abertos. Nada escrito em banco. Owner/consumidores revisados nesta mudança.

Atualização 17/10/2026 (noite): piloto **executado** — ver [`PILOTO-RESULTADO.md`](../../../supabase/study-content/cgu-prod-review-20261015/PILOTO-RESULTADO.md). Subagentes padrão com auditoria de transcript (0 violações em 9 agentes); 209/210 aprovados após uma rodada de correção, divergência cega 0/206, canários 4/6 (cópia literal e vazamento em teoria não detectados), 3 itens aguardando revisão humana `key-review-v3`; projeção da campanha ≈124 agentes / US$ 99. Nada escrito em banco.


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

SUB-data revisou os tools de freeze/reveal/assembly/stage/export e artefatos por hash. Sem migration nova; stable IDs, famílias, placements, alignments e contratos preservados. As propostas de payload podem afetar evidência em futura publicação, preservando tentativas; estágio atual não altera aprendizagem.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): a amostra de 140 questões e 50 teorias foi rechecada por Sol, com 14 sobreposições reconciliadas. O compilador offline preserva identidade, família, alinhamento e placement do baseline, declara as novas fontes uma única vez e fixa os artefatos por hashes. Foram publicadas localmente as 38 substituições de lote, com 3.769 revisões: 3.676 mudanças de payload e 93 somente de metadados. Isso não amplia a rechecagem à totalidade do banco; vínculos históricos fora da amostra continuam provisórios e Claude permanece pendente.

Os guards de `activate_cgu_acceptance.ts` e `acceptance-contracts.ts` exigem target, carry e adoptions exatos. `acceptanceTableFingerprintSql` calcula o hash de cada linha completa antes da agregação determinística por chave, contagem e versão. A comparação global das oito tabelas ocorreu antes e depois da cadeia; o recorte do subject, incluindo todos os usuários e campos, foi comparado antes e depois de cada lote. O primeiro prepare falhou durante uma leitura, sem publicação, e sua recuperação permanece no histórico. A prova before/after preservou 60 tentativas e duas leituras, com invalidação seletiva das projeções afetadas. Os helpers de API usam SQL somente para leitura e criam sessões QA por ações explícitas na API.

O consumidor `index_cgu_incremental.ts` concluiu 4.292 de 4.292 documentos prontos, com 2.788 hashes novos e nenhum job atual pendente, em execução ou desconhecido. As provas dos modos e dos dois simulados pela API também estão verificadas no registro. As quatro jornadas nativas de aprendizagem e comunidade/simulado passaram no Android e no iOS, com pareceres visuais independentes sem bloqueios no escopo observado. A continuação fria Android preservou o checkpoint original e passou; a retomada fria iOS também passou, com recuperação do checkpoint r3 e limites registrados; a restauração normal foi concluída nas duas plataformas; o parecer independente combinado concluiu 109 checks pass, sem bloqueios, com limites explícitos. Os artefatos duráveis e seus hashes estão no registro. Não houve migration nova; a revisão de fonte e o fechamento documental da KB estão registrados no dossier principal.


### Consolidação Estudos — 18/10/2026

Conteúdo, manifests e evidências das duas árvores foram preservados; migrations atuais do design não foram aplicadas. Guards de workdir/saída privada recusam o checkout também sob /private/tmp. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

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

**SQL (derived-schema).** `supabase/migrations/202610120027_study_comment_safety.sql` cria as tabelas `comment_blocks`, `comment_block_actions`, `comment_suspensions` e `community_terms_acceptances` (e usa/estende `comments`, `comment_reports`, `comment_moderations` preexistentes); funções `SECURITY DEFINER` com `search_path=''` e EXECUTE só para `study_learner` (`comment_report`, `comment_delete_own`, `comment_moderation_queue`, `comment_moderate`, `comment_suspend_author`, `comment_active_suspensions`, `comment_lift_suspension`, `comment_moderation_housekeeping`, privada `_comment_moderator`); políticas `production_comment_*` por comando; sem grants a `service_role` nas tabelas novas; o apagamento pelo Auth (função de erase da 0026) é estendido e recusa remover moderador/autor editorial. Numeração: comentários = 0027; a 0028 (`study_university_course`) é concorrente e independente; a exclusão de conta será 0029. Testes SQL: `scripts/studies/test_comment_safety.sql` (exige banco scratch; ligado em `scripts/studies/ci/scratch_checks.sh`) e `scripts/studies/test_generate_comment_filter_dart.py`; o gerador `scripts/studies/generate_comment_filter_dart.py` produz `nofluxo_estudos/lib/data/comment_filter.g.dart` e `nofluxo_estudos/test/comment_filter_vectors.g.json` a partir do léxico/vetores do backend. A allowlist do `verify()` de runtime usa texto (`oid::regprocedure::text`) e é exercitada por `check_production_runtime_db.cjs`.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Curso universitário completo e selo aditivo — 19/10/2026

`supabase/migrations/202610120028_study_university_course.sql` prepara o selo da expansão sem editar a 0025. Conserva a prova original de Funções a partir de seu contexto imutável e exige tanto os 186 itens herdados quanto os novos itens, as referências, as adoções e o mapeamento do curso. `publish_calculo1_course.cjs` executa primeiro o verificador estrito; `prepare` gera fotografias reais e reverte a transação, `dry-run` exercita o gate completo com rollback e `publish` troca o head esperado atomicamente. A releitura independente dos 28 pacotes de mapeamento é um gate adicional e não é preenchida pelo publicador.

`assemble_calculo1_course.py` monta nove manifests limitados a cem itens para 28 tópicos novos (840 questões e 28 teorias); herda os seis tópicos/186 itens existentes. IDs, revisões e payloads da unidade publicada permanecem herdados. `verify_calculo1_course.py` exige projeção cega congelada, respostas únicas, revisão final atual e correspondência com texto real do provedor. `--draft` não representa aprovação. O bundle `supabase/prod-apply/study_chain_4fda74fbaabd.psql` contém a cadeia desta expansão e exclui a migration concorrente de comentários 0027. O runbook `docs/nofluxo-dos-estudos/CALCULO1-CURSO-PUBLICACAO.md` distingue ensaio e publicação. Em 19/10/2026, o gate estrito passou para os 28 tópicos e todas as 840 questões novas, com os 180 itens objetivos herdados inalterados. A release efetiva vem da composição e do índice montados, não do campo histórico do blueprint. O mapeamento final e o runtime local passaram; a execução produtiva ainda está pendente nesta atualização.


O adaptador de evidência `normalize_provider_questions` exige encoding explícito e trinta chaves exatas para formatos compactos. `keyed-object-v1` reordena os registros completos de `questions_by_key`, conferindo também a chave interna. `verdict-map-v1` interpreta cada certificação explícita `pass` como aprovação da resolução e das quatro refutações, e cada `fail` como reprovação conservadora de ambas; todo fail exige achado real ligado à sua chave. Achados em itens pass, campos mistos, tipos inválidos, chaves ausentes e JSON duplicado são rejeitados. Os textos dos achados são preservados e a comparação com os registros canônicos não pode apagar reprovações ou criar passes ausentes. Vinte e cinco regressões sintéticas em `test_calculo1_provider_encoding.py` verificam essas condições; formatos antigos em array conservam sua comparação original. Esse encoding é um contrato da requisição/revisão, não licença para resumir aprovação inferida de silêncio.


`provider_body` também vincula a presença e o valor de `suggested_fixes` entre o texto real e o recibo; `reviewed` rejeita correções necessárias não resolvidas, mesmo com os outros flags aprovados. Formatos legados em que o campo não existe em nenhum dos dois lados continuam válidos. `calculo_course_review.py` prepara requisições e adapta respostas já executadas, sem enviar à API nem substituir o recibo canônico. Confere hashes de banco/projeção/requisição/resposta, modelo e término completo; preserva texto/uso e omite blocos privados de raciocínio no artefato compartilhável. Seis testes offline cobrem o helper; seu resultado é candidato a revisão, não aprovação automática.


A composição isolada final foi verificada após a normalização de fonte: vinte referências de listas/provas como `author_reference` e duas Stewart como `textbook`. O curso efetivo é identificado por `course-composition.json.release_id` em concordância com `question-banks.index.json.final_release_id`; `course-blueprint.json.release_id` conserva um valor de planejamento. Quatorze regressões do pacote, vinte e cinco de encoding e seis do helper passaram no checkout isolado. A normalização `body_markdown.rstrip() + "\n"` afeta apenas os Markdown derivados e sua comparação; não modifica os payloads brutos revisados nem a release montada. A aprovação do gate de evidências do curso não substitui o gate posterior de mapeamento/publicação.


A extensão `blind-solutions-map-v1` conserva trinta resoluções explícitas do provedor como strings `LETRA | unique/nonunique | derivação`. O adaptador valida a letra e o token de unicidade, preserva literalmente o terceiro segmento (inclusive barras de módulo), exige cobertura completa e não presume uma resposta ou aprovação ausente. `prepare-blind` envia somente chave/título/escopo e a projeção congelada de enunciados/alternativas, sem teoria, gabarito, resolução do autor ou revisão cega anterior; `adapt-blind` vincula hashes/modelo/término e produz apenas candidato para conferência. A rechecagem estrita completa passou novamente após as correções da segunda rodada; os 28 mapeamentos e o ensaio/runtime locais reais passaram, e a publicação e a aceitação produtivas foram registradas separadamente na seção seguinte.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. `migration-receipt.json`, `production-dry-run.json`, `production-publish.json` e `published-proof.json` separam aplicação guardada, rollback, publicação e releitura. `cleanup-receipt.json` confirma os 1.054 conteúdos presentes e os 186 itens originais inalterados após os testes.

## Exclusão de conta autoatendimento — 19/10/2026

**Schema (derived-schema).** Duas migrações: `supabase/migrations/20261018_exclusao_conta.sql` (`public`; aplicada **manualmente** no SQL Editor/`psql -f`, nunca por `supabase migration up`, que dispara `STUDY_LEDGER_HISTORY_MISMATCH` no banco local; idempotente, com reversão documentada no cabeçalho) e `supabase/migrations/202610120029_study_account_erasure.sql` (`study`, só pelo bundle gerado por `scripts/studies/build_prod_apply.py`). A 0029 cria `study._erase_refusal`, `study._erase_learner`, `study.apagar_lote_de_estudo`, `study.apagar_dados_da_conta`, `study.transferir_autoria_editorial`, `study._content_revision_sealed` (permite só a troca de `created_by` com linha em `study_private.authorship_transfer`; compara `to_jsonb` sem as colunas geradas), redefine `erase_learner_on_auth_delete()` para delegar a `_erase_learner` e cria 15 índices nas colunas referenciadoras de FKs `NO ACTION`. Resolve na fonte o BLOCKER-PROD-STUDY-01 (junto com 0026/0027). O `build_prod_apply.py` ganha `ADOPT_PROBES["202610120029"]`, `REQUIRED_OBJECTS`, impressões digitais de `_erase_learner`, `_erase_refusal`, `_content_revision_sealed`, `apagar_lote_de_estudo` e `erase_learner_on_auth_delete`, e checagens condicionais no `VERIFY_CHAIN`; teste SQL `scripts/studies/test_account_erasure.sql` e `test_build_prod_apply.py` ampliado. Fatos [prod-RO] (19/10): 3.725 usuários no Auth, 0 com dados de estudo, 0 autores editoriais, 0 `admin_actions`, 0 FKs de `storage` para `auth.users`, `pg_cron` instalado, `postgres` pode apagar `auth.audit_log_entries` (106.991 linhas), `supabase_auth_admin` sem `statement_timeout`.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos pendentes (só o mantenedor obtém): `JWT_EXPIRY` do projeto, retenção de backup/PITR, SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), termos dos provedores de IA e payload do `mcp_agent`, e-mail da conta-sentinela editorial, preflight de colunas suspeitas (plano §5.3). **Item aberto (bundle).** `supabase/prod-apply/` contém um bundle avulso, `study_chain_4fda74fbaabd.psql` (0001-0021, 0024-0026, 0028; **sem 0027 e sem 0029**), que **não deve ser aplicado**. Falta regenerar o bundle correto (`study_chain_f41da1264b9d.psql`, com 0027-0029) com `scripts/studies/build_prod_apply.py`, o que aguarda OK explícito do mantenedor; sem `--prune-stale` sem esse OK. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. **Ordem de produção planejada (adendo v2, linha 4):** API de estudos com a allowlist da 0027 -> migração `public` `20261018_exclusao_conta.sql` no SQL Editor -> backend principal com `ACCOUNT_DELETION_ENABLED=false` -> bundle `study` 0027-0029 -> smoke -> flags. Runbook completo (preflight, sentinela, `pg_cron`, contas demo): `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

[Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): o esquema e os payloads publicados permanecem os existentes. A nova projeção pós-ACK reutiliza `payload.explanation` e `distractor_explanations` da revisão imutável referenciada pelo slot, inclusive para histórico; não reescreve o banco para adicionar etapas. Os marcadores são conteúdo das strings e o parser Flutter conserva textos legados em uma etapa. Nenhuma migration, publicação de conteúdo ou escrita produtiva pertence a esta prévia local. Os guias passam a instruir nova autoria/revisão dos cinco textos sem exigir reautoria retroativa.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): a implantação alterou somente a projeção do serviço do aluno, sem migration nem conteúdo republicado. O smoke conferiu 1.020 questões públicas nos 34 tópicos e preservação da release `e2118501-0e6e-5f98-9954-4181e812170f`; duas respostas retornaram as quatro refutações exatas da revisão do slot. Os dois usuários sintéticos foram excluídos e uma consulta somente de leitura encontrou zero linhas relacionadas em sete tabelas de estudo/telemetria e nove referências públicas. Essa amostra HTTP não é reauditoria produtiva de todas as 4.080 refutações.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

[Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): o pacote `calculo1-step-solutions-pilot-20261019` contém 30 soluções propostas e payloads originais preservados, sem modificar os manifests publicados. Verificação cruza hashes individuais, snapshot congelado, revisões cegas/finais e renderização. A estrutura fica apenas na resolução correta; as 120 refutações são idênticas ao acervo. Não houve SQL, migration, nova release ou alteração de tentativas; publicação futura exige novas revisões e verificação da política de evidência/progresso.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

DEC-STUDY-022 amplia o piloto para 1.020 questões/34 tópicos, alterando somente `payload.explanation`: 2.063 etapas, 1.020 conceitos e 4.080 refutações intactas; 30 soluções do piloto idênticas. Os manifests antigos permanecem imutáveis; o pacote `supabase/study-content/calculo1-step-solutions-20261019/` recebe revisões novas e recibos cruzados de todos os itens. `verify_calculo1_steps.py` vincula fontes, cobertura, banco congelado e revisão; 14 testes Python e sete guards Node passaram. Revisão independente dos 34 documentos SQL reais conferiu payload/família/origem/fontes/contratos/alinhamentos/placements, com hashes canônicos recalculados.

A migration `202610120030_study_correct_solution_revisions.sql` sela apenas mudanças de resolução correta. `learning_payload_hash` retorna o hash completo da revisão original somente para equivalências seladas, preservando a identidade de evidência; não remove globalmente explicações dos hashes. `build_prod_apply.py` acrescenta fingerprints/ACLs/RLS e gera `study_chain_9f62e7b00e20.psql`, substituindo o bundle anterior no checkout. Passaram 28 checks SQL, 48 testes do builder e aplicação/replay em banco vazio, além de publicação/idempotência do curso real em scratch com dez tabelas de aprendizado preservadas. O lock local durou 18,721 s; não é medida produtiva. O recibo de produção desta nova release ainda está pendente.

[Registro, recibos e limites](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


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

A migration 0031 agrupa revisões/alinhamentos/fontes antes de chamar o mesmo construtor canônico e obter o mesmo hash de release. Não altera conteúdo, selos ou wrapper de elegibilidade. O ensaio real passou 17 checks TAP/16 subtestes e preservou docs/hashes das três releases, além de recusas; mediana local 1.114,55→385,94 ms (65,37% menor), distinta da medição HTTP. Builder 49 e cadeia vazia/apply/replay passaram. A aplicação produtiva durou 2.304 ms, preservando os 28 hashes de ledger anteriores, três hashes/gates, atributos/ACLs, dez fingerprints de aprendizado e cabeça do curso. O bundle corrente é `study_chain_a7898b7ff999.psql`.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Revisão de primeiro acesso e prévia CGU — 2026-11-01

DEC-STUDY-026 dispensa a campanha semântica/humana apenas para o snapshot CGU de 4.096 itens identificado no runbook da prévia. Exportação local READ ONLY congela fonte/hashes. Migration 0032 adiciona autorização restrita, recibos estruturais not_run, selo imutável, proteção das adoções e projeção para learner. Importador recusa sobrescrita de dependência divergente, confere payload/contratos e publica em lotes de 32, deixando o curso invisível até o selo final. PG17 (dois ensaios) e PG15.8 produziram o mesmo selo; maior transação do ensaio PG15 ~3,1s. Nenhum gabarito foi revalidado semanticamente. Estado produtivo depende do recibo final.

Detalhes e limites: [primeiro acesso](../../nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) e [prévia CGU](../../nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md). Esta nota revisa apenas os caminhos desta entrega; não renova evidência de áreas alheias.


## Persistência local durante retomada dos Estudos — 02/11/2026

A otimização em `StudyController.get` adiciona somente memória temporária para projeções acadêmicas já autorizadas; preserva o SQLite por dono e a fila durável existente. Troca de conta, retomada, POST e ACK invalidam a memória; cada consumidor recebe sua cópia, e dados obtidos como fallback offline não ganham novo prazo de frescor. Não houve alteração de schema, migration, ingestão, conteúdo publicado nem aplicação de SQL. [Revisão e testes](../_provenance/LOADING_RECOVERY_20261102.md).


## Superfícies das respostas e rolagem da explicação — 02/11/2026

A correção dos leitores de alternativas e explicação não altera conteúdo, migrations, SQLite, fila de respostas nem persistência. O enunciado fracionário reproduzido no teste é uma fixture local; não foi editado banco de questões produtivo.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).

Pós-voo da prévia CGU, 02/11/2026: publicação e rollout verificados após CI, com o mesmo selo do snapshot. Catálogo autenticado retorna CGU (validação pendente) e Cálculo 1; o curso anterior, sua taxonomia e os dados de estudo foram preservados. Namespace separado para as taxonomias locais evita sobrescrever dependências publicadas. Somente o Studies API recebeu nova imagem; UI de primeiro acesso ainda é fonte local e não houve submissão de loja ou merge. [Recibo delimitado](../../nofluxo-dos-estudos/evidence/cgu-production-20261102.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

`scripts/studies/transcription_pilot.py` e seus testes implementam apenas um piloto local de extração/registro. Pacotes e resultados selados, cobertura A–E e regiões visuais são verificados; inventário completo, AST produtivo, reconciliação de gabarito e importação continuam propostos. Nenhum SQL ou dado publicado foi modificado. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Dono conferido para os novos módulos `scripts/studies/transcription_*`: extração/reconciliação exata de gabaritos, top60/Jev com referências versionadas, etapas e exportação local. Oito gabaritos têm 567 respostas e 43 anulações; onze discursivas ficam fora da chave objetiva. Sem SQL, migration, ingestão produtiva ou alteração da transcrição original. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.

Benchmark delimitado PEFOCE 2012 Física: os mesmos módulos agora preservam
revalidação local de JSON já cobrado, perfil JSON Schema opcional e auditoria
diagnóstica separada. O transporte permite apenas quarentena administrativa
explícita de entrega desconhecida, conservando `unknown`, custo desconhecido e
reserva integral no teto original. Consumidores `export_transcription_enrichment`
e parser de explicações não recebem promoção automática. Ver contrato e limites
no documento acima; nenhuma publicação, SQL ou implantação é inferida deste ensaio.


Comparação delimitada de cinco itens PEFOCE: Gemini nativo com metering de
pensamentos e fonte reutilizada explicitamente após `RECITATION`; OpenAI Responses
preparado somente offline, sem credencial válida em Avali ou inferência viva.
Fonte, transporte, custo incremental e aprovação editorial continuam evidências
separadas. O consumidor de exportação agora mostra a proveniência da fonte.
Detalhes e limites no documento de fluxo completo, sem renovação integral do dossier.


Após autorização específica da chave Job Scribe Connect, o ensaio GPT de cinco itens
foi executado com fonte nova/composição explícita de correção de figuras, fidelidade,
chave nativa, embeddings/Jev e pareceres. A conta inclui escrita automática de cache
com TTL padrão inferido, recuperação sem reenvio e reconciliação financeira guardada.
Foram US$0,032012353 por uso; dois candidatos editoriais e três retidos. Metadados,
source-only geometry, parser e exportador foram revisados; o protocolo não converte
letra coincidente em prova científica nem permite publicação. Ver o documento de
fluxo completo para custos, auditoria, testes e limites desta revisão delimitada.

Escolha do mantenedor após os ensaios: DEC-STUDY-027 mantém Claude nos passos LLM,
com o modelo do piloto e a rota padrão conferidos na fonte. Adaptadores GPT/Gemini
permanecem experimentais, sem fallback automático; Voyage/top60/Jev preservados.
Contratos e consumidor de exportação foram revistos; estados retidos e orçamento
continuam independentes da escolha do provedor. Esta nota é revisão delimitada.

### Estudos: rascunhos de transcrição com prova de origem

`transcription_provenance.py::provenance_bundle/import_sql` prepara fontes e
rascunhos no schema Estudos existente, com identidade da prova/caderno/item,
PDF/assets verificados, metadados de páginas/gabaritos e snapshots didáticos.
Identidades são por ocorrência do arquivo; importação idêntica é idempotente,
correções acrescentam revisão. SQL exige alvo explícito e preservação de relógio,
publicações, biblioteca e adoções; não publica conteúdo. Consulte
[fluxo completo](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md).
A preparação local, o rehearsal, a aplicação no alvo e o postflight independente
são evidências distintas. `transcription_stage_transport.bounded_claude_policy`
limita requests Sonnet conhecidos sem renovar o teto compartilhado nem mudar
receipts históricos; respostas científicas com desigualdades são aceitas pela
guarda de texto, com proibição de HTML preservada.

## Estudos — proveniência das transcrições, 03/11/2026

`scripts/studies/transcription_provenance.py` prepara vínculos de prova/caderno,
questão/número/tipo, PDF/hash, páginas com prova explícita e gabaritos nas relações
existentes `study.sources/source_revisions/content_items/content_revisions/content_sources`.
Todas as ocorrências permanecem draft, incluindo as retidas; snapshots posteriores
são append-only e preservam os passos/pareceres públicos disponíveis. Sem migration,
publicação, adoção ou upload de mídia. Dono e consumidores backend/editorial,
segurança e leitor foram revistos: não muda autorização, formato servido ou gates.
Contrato e limites em [proveniência no banco](../../nofluxo-dos-estudos/TRANSCRICAO-PROVENIENCIA-DB.md).
A preparação do SQL e o ensaio local não comprovam sua aplicação no destino.

Em03/11/2026, a execução autorizada gravou10 fontes/revisões de prova e761
ocorrências/revisões/vínculos em draft, com postflight de conexão independente e
igualdade de todos os campos do pacote. Relógio13.284,6.170 revisões publicadas e
fingerprints de catálogo/heads/biblioteca/adoções permaneceram iguais. Isto comprova
persistência da proveniência, sem publicação nem implantação; detalhes/receipts
no fluxo completo. A continuação API parou no teto compartilhado por reserva:
US$19,909542 contabilizados/reservados, incluindo2 entregas desconhecidas.


## Questões de perícia — revisão delimitada de 03/11/2026

A migration 0033 adiciona recibos privados de transcrição revisada e congela os drafts usados. Publicação deriva 182 revisões de aluno dos drafts com hash, gabaritos e fontes preservados; taxonomia/percurso novos não reescrevem os existentes.

[Contrato, fontes e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). Esta nota não renova a revisão integral do dossier.


## Concursos e estatísticas — revisão pontual 04/11/2026

Migration 0035 separa provas/questões originais, mapeamentos por revisão e corpus por release/relação/cobertura. O importador deriva 182 questões/253 mapeamentos de três fontes oficiais publicadas sem nova IA. Registros são imutáveis; cobertura completa exige prova. Esquema e seed ensaiados localmente, não aplicados em produção. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): Consumidor dos dados históricos revisado para gráficos: denominadores por prova permanecem separados; zero explícito não substitui célula ausente. Rankings e dispersão usam os mesmos mapeamentos/percentuais, sem nova migration ou cálculo produtivo. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).


## Supabase local do app — 28/11/2026

`supabase/local-app/` cria uma pilha local isolada (`project_id` `nofluxo-app-local`, portas 5843x, Postgres 15 como a produção) para testar app, DBA e as migrations da UFRN (EPIC #394) sem homologação hospedada. Migrations locais: `00000000000000_extensoes.sql` (`vector` e `pg_trgm` em `public`, onde a produção os tem, pelo export) e um dump só de schema da produção (`supabase db dump --schema public`), gerado pelo mantenedor e ignorado pelo Git. `supabase/seed.sql` traz catálogo sintético no formato da UnB (2 cursos, 12 matérias, requisitos, equivalências, 28 turmas em 2026.2/2027.1, calendário e usuário de teste); `seed_ufrn_ficticio.sql` só roda depois de `20261125_universidade_multi_tenant.sql` e `20261125b_contas_sigaa.sql`. `sql.sh` executa SQL no contêiner local e recusa outro alvo. Evidência `verified-local` (28/11/2026, CLI 3.4.0, Postgres 15.20, dump da produção do mesmo dia via `supabase db dump --remote`, só leitura): `supabase start` aplica extensões, schema e seed; `casar_disciplinas` da produção casa o histórico de teste; `20261125_universidade_multi_tenant.sql` e `20261125b_contas_sigaa.sql` entram sobre o schema real, inclusive reaplicadas (`cursos.id_curso` era `bigint` sem IDENTITY e ganhou a faixa de 1.000.000.000; `calendario_academico` recebeu a coluna); logins dos dois usuários de teste e RLS de `users` conferidos pela API local. A chave `anon` lista cursos das duas universidades até o filtro da F2. Nada aplicado em banco remoto. Contrato e passos: [README](../../../supabase/local-app/README.md).


## Scripts 01 a 05 presos à UnB (EPIC #394, F1 PR2) — 28/11/2026

`config.UNIVERSIDADE = "unb"`: os scripts 01 a 05 filtram por ela toda leitura e escrita em `cursos`, `matrizes`, `materias` e `calendario_academico`, e a gravam explícita nos inserts; `turmas` e requisitos ficam presos pelas matérias e matrizes lidas com o filtro. 04 seleciona via join `materias!inner(universidade)`. 05 faz upsert com `on_conflict="universidade,periodo"`: enquanto existir a unicidade global de `periodo`, período de outra universidade faz o upsert falhar (`23505`) em vez de sobrescrever. `normalizar_cursos_id_legado` só pega cursos da UnB com ID entre 100000 e 999999999, porque o IDENTITY da migration 20261125 gera a partir de 1.000.000.000 (antes, os cursos da UFRN e os gerados pelo fallback de insert seriam tratados como legado). Workflows não mudam: chamam os mesmos scripts. Exige a migration 20261125 em produção antes do deploy. Evidência: `DBA/tests/test_escopo_universidade.py` (7 casos, todos falham com os scripts anteriores) e `verified-local` no Supabase local com o seed da UFRN: o 04 antigo listaria 20 turmas em 2026.2 (14 UnB + 6 UFRN), o novo apagou 14; normalização, 05 e caches de 01/02/03 deixaram o retrato das linhas da UFRN idêntico. Unicidades globais e `on_conflict` dos demais scripts ficam para o PR3. Contrato: [DBA/database/README.md](../../../DBA/database/README.md#operações-de-ingestão).


## `20261125b_contas_sigaa.sql` ajustada para o backend da F5 — 28/11/2026

Ainda não aplicada em produção. `sigaa_oauth_states` perdeu `code_verifier` (o cliente do SIGAA não envia `code_challenge`; a troca usa o `client_secret`) e `contas_sigaa` ganhou `login_externo` (até 64 caracteres) para a tela mostrar "Conectado como". Evidência: `backend/tests-ts/db/contas-sigaa.pglite.test.ts` (aplica e reaplica sobre 20261125; FK composta recusa conta da UFRN para usuário da UnB; conta externa única por universidade; RLS do dono; `authenticated` sem acesso a tokens e states; cascade ao apagar o usuário) e `verified-local` (tabelas recriadas no Supabase local, migration aplicada duas vezes, ensaio do backend). Uso pelo backend: [SUB-backend](backend-api-and-motor2.md).


## Unicidades compostas por universidade (EPIC #394, F1 PR3) — 28/11/2026

A migration `20261125c_unicidades_compostas.sql` remove as unicidades globais em `materias.codigo_materia` (`materias_codigo_materia_key`) e `matrizes.curriculo_completo` (`matrizes_curriculo_completo_key`), mantendo as unicidades compostas por `(universidade, ...)` criadas em `20261125_universidade_multi_tenant.sql`. No `calendario_academico`, substitui a chave primária antiga em `(periodo)` pela chave primária composta `(universidade, periodo)` via `calendario_academico_pkey`. Evidência: `backend/tests-ts/db/unicidades-compostas.pglite.test.ts` (6 casos em PGlite cobrindo códigos, currículos e períodos homônimos entre universidades, rejeição de duplicatas dentro da mesma universidade e idempotência de reaplicação).

## Catálogo da UFRN pela API (EPIC #394, F3 PR10) — 28/11/2026

Com `dados.ufrn.br` fora do ar, `DBA/ufrn/importar_catalogo.py` (sobre `DBA/ufrn/api_ufrn.py`, token M2M) carrega cursos, currículos, componentes, grade, pré/co-requisitos e equivalências só com `universidade = 'ufrn'`. Contrato em [`DBA/database/README.md`](../../../DBA/database/README.md); identidade por `id_externo`, matérias por `(universidade, codigo_materia)`, obrigatória quando `semestre-oferta > 0`. Recusa Supabase remoto sem `--permitir-remoto`. Evidência: `DBA/tests/test_ufrn_importar_catalogo.py` (11 casos) e carga real do currículo 133797961 no Supabase local, idempotente e sem tocar a UnB; a `20261125c` foi aplicada no banco local para isso. Nada disso está em produção.

## `casar_disciplinas` por universidade (EPIC #394, PR7) — 29/11/2026

`supabase/migrations/20261129_casar_disciplinas_universidade.sql` (depois da `20261125`; recusa aplicar sem `matrizes.universidade`) recria a função a partir da definição da produção do dump de 28/11, que tem o campo `turma` ausente da `20260928_casar_disciplinas_premortem.sql` do repositório (drift: não reaplicar a de setembro). Lê `users.universidade` por `auth.uid()` (sem login, UnB) e restringe a ela as três listas de `cursos_disponiveis`, a busca por palavras-chave e por nome, o curso escolhido por id e o fallback código/versão. Teste PGlite: `backend/tests-ts/db/casar-disciplinas-universidade.pglite.test.ts` (8 cenários); a suíte antiga roda sobre a cadeia nova sem mudança. Aplicada só no banco local.
