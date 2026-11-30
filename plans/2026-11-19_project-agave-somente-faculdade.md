---
id: PLAN-2026-11-19-PROJECT-AGAVE-SOMENTE-FACULDADE
status: draft
owner: Otavio Maya
created_at: 2026-11-19
review_by: 2026-11-26
supersedes: PLAN-2026-11-15-PROJECT-AGAVE-MIGRATION
review_rounds: 2 (rodada 1 — 2 revisores, 2 blockers e 11 majors; rodada 2 — 0 blockers, 2 majors de escopo; todos incorporados)
---

# Project Agave somente com matérias da faculdade

## Decisão (19/11/2026, mantenedor)

1. **O Project Agave não migra para o Avali v2.** O plano
   `PLAN-2026-11-15-PROJECT-AGAVE-MIGRATION` fica cancelado. App, API e dados continuam
   no NoFluxo (Supabase `lijmhbstgdinsukovyfl`), com o login NoFluxo de hoje.
2. **O produto passa a oferecer apenas matérias da faculdade** (`study.subjects.kind =
   'university'`). Concursos (CGU · Infraestrutura de TI — Prévia e Perito Criminal ·
   Física e Química), simulados, ocorrência em provas e o filtro Concursos saem do app,
   da API e dos textos públicos.
3. **O conteúdo de concursos fica arquivado, sem nova exclusão.** Ele já saiu da
   produção em 13/11 e existe no backup `.deploy/studies-content-backup-20261113/`
   (`project-agave-conteudo-20261113.zip`, SHA-256 `37bcd2fa…a7b4b`). Tabelas,
   migrations, scripts editoriais e linhas remanescentes de concurso ficam onde estão.

## Evidência do estado atual

| Fato | Classe de evidência |
| --- | --- |
| A limpeza de 13/11 apagou os `subject_heads` dos três cursos, 7.489 de 7.583 revisões, `university_publications`, `university_course_publications`, `correct_solution_publications`, modos de publicação, alinhamentos e índices de busca. Restaram 94 revisões referenciadas por histórico. | Recibos lidos: `production-cleanup.txt`, `completion-receipt.json`. |
| Após a limpeza o catálogo da API retornou `subjects: []`. **Cálculo 1 também saiu da produção.** | `api-after.json` (13/11). Produção não consultada em 19/11. |
| Catálogo antigo: Cálculo 1 `44815c19-4568-5fee-93fb-29c85b9129d7` (`university`), CGU `0794dbc3-…` e Perito `9182acd6-…` (`concurso`). | `measurement.jsonl`, linha 4. |
| Cálculo 1: 34 tópicos, 1.020 questões, 34 teorias, publicado por `university_review`. Conteúdo-fonte fora do Git; existe só no backup. | `CALCULO1-CURSO-PUBLICACAO.md` (branch Agave); backup. |
| O banco recusa `INSERT` de revisão já publicada (`_draft_insert_guard`, `INSERT_DRAFT_ONLY`) e de dependência de revisão selada; `DELETE` em tabelas históricas é bloqueado por `_deny_mutation`/`_temporal_guard`. A limpeza de 13/11 desligou triggers de usuário dentro da transação. | `schema.sql:446-485`, `build_cleanup.py:62-69`, lidos. |
| O catálogo usa `catalogVisibilitySql()` (`learner.ts:135`), mas as rotas por matéria (árvore, download, sessão, revisão, histórico, comentários) usam `context()` (`learner.ts:83-87`, `community.ts:52`), que só exige um `subject_heads`. | Código lido em `ea3ba1d22`. |
| Rotas de simulado não são montadas em produção (`studies-production-http.ts:52`); havia 0 sessões de simulado. | Código e recibo de 13/11. |
| A API servida em 13/11 informa o commit `057175a5…`, ausente do Git local; a branch Agave local está em `ea3ba1d22` (06/11). | `api-after.json`; Git local. |

Consequência: remover concursos sem restaurar Cálculo 1 deixa o app vazio. A
restauração de Cálculo 1 é a primeira entrega.

## Etapa 0 — Pré-condições (somente leitura) — **executada em 19/11**

Recibo: `.deploy/agave-etapa0-20261119/ETAPA0-RECIBO.md`. Resumo:
- Produção igual a 13/11: nenhum `subject_heads`; 12 tabelas de conteúdo preservadas
  idênticas ao backup; 76 triggers `O`.
- Cálculo tem **três** releases (`9870b071-…`, `e2118501-…`, `1bcb8345-…`); todas entram
  no escopo da Etapa A.
- Das 94 revisões mantidas, **69 são de Cálculo** (66 questões, 3 teorias): são
  conciliadas por ID e hash, e suas dependências apagadas em 13/11 (alinhamentos,
  fontes, modos de publicação etc.) voltam na Etapa A. 23 são de CGU e 2 de Perito.
- Histórico: Cálculo tem 39 das 45 sessões e 6 alunos.
- Chaves editoriais: só 2, revogadas, de Perito. Provavelmente Cálculo não tem
  `editorial_batches`; confirmar no ensaio local.
- A API de estudos é servida de `main` (hoje `5f7208b5`, 17/11). Os 7 commits da branch
  Agave (incluindo `/review-counts`) não estão em produção; o 1.0.7 já tolera isso.
- **Decisão do mantenedor (19/11): os 7 commits da branch Agave vão para `main`** junto
  com a Etapa B. Simulação de merge (`git merge-tree`, `origin/main` `b31f4dc6c` ×
  `ea3ba1d22`) sem conflitos, apesar de `main` estar 42 commits à frente da base
  comum. A branch não traz migrations; muda API de estudos, `k8s.studies-api.Dockerfile`
  e app.

Itens originais:

1. Consultar a produção sem escrita: catálogo da API, `study.subjects`,
   `subject_heads`, contagens das 41 tabelas candidatas da limpeza.
2. **Exportar o estado mantido**: IDs e hashes de payload de todas as linhas restantes
   nas 41 tabelas candidatas (as 94 revisões, famílias, fontes e recibos que
   sobreviveram) e digests dessas tabelas. Isso semeia o ensaio local e é a base da
   guarda da Etapa A.
3. Conferir que a `editorial_keys.key_id` usada pelos lotes de Cálculo ainda existe.
4. Localizar a fonte do commit servido `057175a5…`. Se não aparecer, comparar a imagem
   servida com `ea3ba1d22` antes de publicar uma API construída a partir dele.
5. Trabalho em branch nova a partir de `codex/project-agave-branding` (`--no-track`),
   em worktree própria.

## Etapa A — Restaurar Cálculo 1 na produção NoFluxo

**Estado (19/11): aplicada em produção com autorização do mantenedor.** As 53 tabelas de
conteúdo ficaram idênticas ao estado esperado do ensaio; catálogo = só Cálculo 1 (1.020
questões, 34 teorias). Falta conferir a chamada autenticada pelo app. Recibo: `.deploy/agave-etapaA-20261119/ENSAIO-RECIBO.md`. Migration
`restore-calculo.sql` (23.073 linhas em 21 tabelas, ~3 s, sha256 `ab55a97f…`), rollback
`restore-calculo_manual.sql`, aplicação por `apply_restore.py --confirm-production`.
`ANALYZE` dentro da transação é obrigatório (sem ele, 5 min por estatísticas velhas).

**Escopo da extração.** Inserções acontecem **somente nas 41 tabelas candidatas da
limpeza** (`cleanup-plan.json`, `clear` + `partial`). As tabelas preservadas em 13/11
(`subjects`, `curriculum_releases`, `curriculum_nodes`, `curriculum_prerequisites`,
`topics`, `topic_revisions`, `catalog_publications`, `catalog_clock` e as demais
das 39 conferidas) são pontos de partida e só passam pela guarda de digest.

Regras de direção do fechamento:
- **Para baixo**, a partir das linhas de Cálculo: releases com `subject_id =
  44815c19-…` (`9870b071-…`, base `e2118501…` e curso `1bcb8345-…`) → épocas, adoções, versões e
  placements; revisões adotadas → alinhamentos, `content_sources`, modos de
  publicação, soluções, `library_bindings`, recibos de validação; e
  `university_publications`, `university_course_publications`,
  `correct_solution_publications`, lotes e recibos editoriais de Cálculo.
- **Para cima**, só para dependências sem coluna de matéria (`sources`,
  `source_revisions`, `question_families`, `content_items`,
  `university_review_artifacts`) exigidas por uma linha já no escopo.
- Nunca descer a partir de uma linha compartilhada alcançada para cima: isso traria
  `source_revisions`/`content_sources` de CGU ou Perito de volta.
- **Nunca** entram `editorial_outbox`, `search_jobs` nem `search_documents`.
- Asserção após a inserção: nenhuma revisão inserida é adotada por release que não
  seja de Cálculo.

**Migration de dados**, numa única transação curta:
1. `SET LOCAL lock_timeout`; `LOCK` em modo `SHARE ROW EXCLUSIVE` nas tabelas alvo e
   nas tabelas de conteúdo preservadas, para o digest valer até o `COMMIT`.
2. Guarda que falha fechada se: as tabelas de conteúdo preservadas divergirem dos
   digests do backup (`cleanup-apply.sql:20-44`); as tabelas candidatas divergirem dos
   digests da Etapa 0; existir qualquer `subject_heads`; qualquer PK alvo já existir
   (exceto as linhas mantidas, conciliadas por ID e hash); a chave editorial faltar.
3. `ALTER TABLE … DISABLE TRIGGER USER` exatamente nas tabelas alvo, como na limpeza.
   O trigger de busca `_search_on_head` fica desligado no `INSERT` de `subject_heads`.
4. `INSERT` em ordem gerada do grafo de FKs, preservando UUIDs, payloads, hashes e
   `published_seq`. Ciclos não adiáveis (`editorial_batches.receipt_id` ↔
   `editorial_receipts.batch_id`): lote com `receipt_id` nulo, recibo, depois `UPDATE`.
5. O manifesto de PKs inseridas é gerado de forma determinística pelo extrator
   (backup + exportação da Etapa 0) e guardado com os recibos; nenhuma tabela nova em
   produção.
6. `ENABLE TRIGGER USER` e asserção de que os 76 triggers de usuário do schema
   `study` (contagem de `verify-after.sql`) voltaram a `'O'`;
   asserção de contagens de `search_documents`/`search_jobs` inalteradas;
   asserção de `study.university_release_is_reviewed('1bcb8345-…')` verdadeira.

**Rollback em dois níveis** (`_manual`):
- Nível 1, a qualquer momento: `DELETE FROM study.subject_heads WHERE subject_id =
  '44815c19-…'` — esconde o curso sem tocar em histórico.
- Nível 2, só antes da primeira escrita de aluno no conteúdo restaurado: apaga
  apenas as PKs do manifesto, com triggers desligados, em ordem inversa; nunca as
  linhas mantidas de 13/11.

**Ensaio local obrigatório**: restaurar o backup em container isolado, reproduzir o
estado pós-limpeza da produção a partir da exportação da Etapa 0 (não a partir do
ensaio local antigo, que manteve 2 revisões e não 94), e então aplicar → conferir →
nível 1 → nível 2 → reaplicar. A API local deve listar só Cálculo 1 e servir teoria,
prática, revisão, pré-cálculo opcional e histórico.

**Busca**: medir se alguma jornada de Cálculo depende de `search_documents`/vetores.
Indexação não está montada em produção; qualquer reindexação paga tem orçamento
aprovado à parte.

**Aplicação remota pelo mantenedor**: mostrar SQL, alvo e rollback; aplicar em
produção só com aprovação explícita no chat ou pelo próprio mantenedor.

Aceite: produção lista só Cálculo 1; contagens e hashes do escopo iguais aos do backup;
alunos com histórico em Cálculo veem o progresso anterior.

## Etapa B — API somente faculdade

**Estado (19/11): implementada localmente na branch `feat/agave-somente-faculdade`
(merge de `ea3ba1d22` sobre `origin/main` `b31f4dc6c`, sem conflitos); não publicada.**
Como foi feita, com dois desvios deliberados do texto abaixo:
- A restrição é a flag `universityOnly` do alvo de produção (`PRODUCTION_STUDY_TARGET`),
  aplicada por `subjectKindGate` em `catalogVisibilitySql` e nos dois `context()`.
  **Desvio 1:** o caminho local `cgu-infra-dev`/`local_review` e o código de simulados
  ficam no repositório. Eles atravessam ~10 arquivos de fonte (pipeline editorial,
  validador, MCP) e ~11 suítes; produção nunca os habilita e a flag já recusa qualquer
  matéria `concurso`. Remover isso não reduz o que o produto oferece e aumentaria o risco.
- **Desvio 2:** as fixtures de teste continuam `concurso`, porque o runtime local não
  define a flag; em vez de migrar fixtures, o teste novo
  `studies-university-only.test.ts` usa o alvo local com `universityOnly:true`.
- Verificação (Node 22, `CI=true`, stack Supabase local isolada): estudos 1.001
  aprovados / 0 falhas (linha de base 998 + 3 novos); backend inteiro 1.926 / 0;
  `tsc` limpo; frontend Vitest 1.039 / 0 com as variáveis sintéticas do CI.
  `kb:check` já falha em `origin/main` (615 erros) e não roda no CI; a branch fica com 617.
- `DEC-STUDY-032` registrada em `PROJECT_WIDE_DECISIONS.md`; nota no dossier
  `backend-api-and-motor2`.

**Caminho de entrega:** branch nova a partir de `origin/main` (`--no-track`), com merge
de `codex/project-agave-branding` (`ea3ba1d22`) e depois as mudanças abaixo, num PR
para `main`. Merge em `main` dispara o deploy da `studies-api` em produção quando o CI
fica verde (`deploy.yml` via `workflow_run`); por isso o PR só é aberto/mergeado com
autorização explícita do mantenedor, e depois da Etapa A ou junto com ela. Testes do
backend e do app rodam sobre o resultado do merge, não só sobre a branch Agave.

- Um predicado único `s.kind = 'university'` em `catalogVisibilitySql()` **e** nos dois
  `context()` (`learner.ts:83-87`, `community.ts:52`). Assim, conhecer o UUID de um
  concurso não dá acesso a árvore, download, sessão, revisão, histórico ou comentários.
- Retirar o caminho de desenvolvimento `cgu-infra-dev-*` (`learner.ts:97-99,136`;
  `community.ts:53`) e o modo `local_review` em `eligibleRosterSql`.
- Retirar do runtime da API: `past-exam-occurrence.ts` e suas chamadas
  (`learner.ts:172,200`), os métodos de simulado de `StudyCommunity`
  (`community.ts:120-135`, `CGU_SUBJECT_ID`, `OFFICIAL_COVERAGE_SQL`) e
  `createExamsRouter`. `exam-blueprint.ts`, `cgu-exam-blueprint.json` e
  `index-campaign-contracts.ts` **ficam** no repositório, porque scripts editoriais e
  o exportador de bundle os importam; só deixam de ser importados pela API.
- Fixtures de teste do backend que criam matérias `concurso`
  (`studies-learner`, `studies-editorial`, `studies-review-learner`,
  `studies-shared-adoptions`, `studies-review-editorial`,
  `helpers/study-community-fixture.ts`) passam para `university`, sem exercitar
  `past_exam_*` nem `concurso_exam_corpora` (o guard exige `kind='concurso'`,
  `schema.sql:777`). Testes só de concurso saem; `studies-production-comments.test.ts` (404 em `/studies/exams`) fica.
- Testes novos: matéria `concurso` com head publicado devolve `NOT_FOUND` em catálogo,
  árvore, download, revisões, sessão, histórico e comentários.
- Leituras de tabelas `exam_*` em progresso e atividade continuam (tabelas vazias).
  XP e sequência de concursos já não contam desde 13/11; isso não é regressão.

Efeito nos apps 1.0.7 instalados: o **conteúdo** fica só de faculdade assim que a
etapa B estiver no ar. A interface 1.0.7 ainda mostra o objetivo Concursos na
configuração e o chip Concursos, com a mensagem "Nenhum percurso de concursos
disponível por enquanto". Esse resíduo permanece até o 1.0.8; não há atualização
forçada.

## Etapa C — App 1.0.8 somente faculdade

Retirar:
- simulado: `lib/ui/exam_ui.dart`, `ExamScreen` em `community.dart`, rota `/exam/:id`
  em `main.dart`, `prepareExam`/`answerExam`/`examFeedback` e ramos de sync em
  `controller.dart`, preset `cgu_2026_infra_objective_v1`, "Simulados salvos" na Conta;
- ocorrência em provas: ordenação "Mais frequentes nas provas", rótulos e legenda,
  aba "Nas provas" e gráficos de prova (`topic_statistics.dart`,
  `statistics_charts.dart`), ordem `occurrence` em `StudyPrefs.fromJson`;
- grupo Concursos: chip e grupo (`course_groups.dart`, `course_catalog.dart`),
  rótulo "CONCURSO" (`common.dart`), limpeza "— Provas anteriores" (`curriculum.dart`);
- passo de objetivo da configuração de estudo; segue direto para matérias.

Compatibilidade:
- O 1.0.8 continua gravando `study_setup_v1` com `version: 1` e grupo `university`.
  Lê `all` e `concursos` antigos como faculdade, sem regravar só por abrir o app. A
  lista de valores aceitos e a conferência de ida e volta ao salvar
  (`auth.dart:477-483`) aceitam o valor mapeado. Assim o 1.0.7 em outro aparelho
  continua lendo a configuração.
- `course_group = concursos` e `unit_order = occurrence` em `meta` são normalizados
  na leitura.
- SQLite v4: apagar `cache` e `saved_studies`/`saved_study_slots` com chave
  `exams/%`, `exam-start/%` e as que referenciam os IDs de CGU e Perito; apagar
  operações pendentes `exam`/`exam_feedback` (a produção já responde 404). Definir
  `onDowngrade` para não travar um rollback interno para 1.0.7.
- Telas de histórico e progresso toleram matéria ausente do catálogo (a API já
  devolve 404 para concursos desde 13/11).
- IDs de pacote/bundle, OAuth, deep links e armazenamento seguro sem mudança.

Mantém: `preparation_ui.dart` e `OptionalPreparation` (pré-cálculo de Cálculo 1),
comunidade, revisão, teoria e estatísticas sem a parte de provas.

Aceite: `flutter analyze` e testes verdes, com testes de concurso retirados e testes
de configuração/grupos atualizados; teste de migração SQLite v3→v4; conta com setup
`concursos` abre direto no catálogo de faculdade; prévia em simulador iOS e Android
com Cálculo 1.

## Etapa D — Textos públicos e lojas

- Privacidade (`estudos/privacidade/+page.svelte:57,117,140,227,276`), suporte
  (`estudos/suporte/+page.svelte:40-41,82,128`) e exclusão de conta
  (`excluir-conta/+page.svelte:32`, `ExcluirContaFluxo.svelte:580`): retirar
  concursos e simulados, mantendo a descrição de retenção e exclusão dos dados já
  coletados. A data da política muda; nenhuma versão de consentimento muda. As notas
  do 1.0.8 avisam a mudança, como promete a seção 9 da política.
- Admin `estudos`, `nofluxo_estudos/README.md`, gerador de screenshots
  (`tool/store_screenshots/generate.py`) e notas de versão.
- Descrição e screenshots das lojas: preparados junto com o 1.0.8; envio às lojas só
  com aprovação explícita do mantenedor.

## Etapa E — Registro

- Nova decisão em `PROJECT_WIDE_DECISIONS.md` (escopo somente faculdade; concursos
  arquivados) e atualização dos dossiers afetados na branch Agave.
- Avali v2: `plans/active/2026-11-15_project-agave-migration.md` sai de `active/`
  para `_retired/` pelo ledger daquele repositório, com confirmação do mantenedor.
- Ao concluir, este plano vai para `plans/_implemented/`.

## Ordem de entrega

Etapa 0 → A (Cálculo volta) → B (API) → C e D juntos (1.0.8 e textos) → E.
A e B podem ir ao ar no mesmo dia; B antes de A só faz sentido se a produção ganhar
algum head de concurso, o que não está previsto.

## Fora do escopo

- Apagar tabelas, migrations, scripts editoriais ou linhas de concurso.
- Novas matérias da faculdade além de Cálculo 1.
- Reprocessamento pago de busca, embeddings ou revisão por agentes.

## Pendências

- Confirmar no ensaio local que nenhum `editorial_batches` de Cálculo depende de chave
  editorial ausente em produção.
