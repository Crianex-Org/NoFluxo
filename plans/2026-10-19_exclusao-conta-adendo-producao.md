# Adendo de produção ao plano de exclusão de conta (v3.1 → v3.2)

Data: 2026-10-19. Complementa `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1). Tudo o que este
adendo não muda continua valendo; em conflito, este adendo vence. Estado: **v2.1 — revisado em 2 rodadas (SQL executado em PG 15.8 descartável); pronto para implementar** — ver as
tabelas no fim.

Evidência: **[prod-RO]** consulta somente leitura no banco hospedado, 2026-10-19, autorizada pelo mantenedor;
**[lido]**; **[executado]** (scratch/local); **[inferido]**.

## 0. Fatos novos

1. O `study` está em produção (ledger `0001–0021, 0024–0026`) e a 0027 (comentários) está implementada e
   aplicada só no banco local; uma 0028 de outro trabalho (`study_university_course`) está nas fontes. **A
   migração `study` deste plano passa a ser `202610120029_study_account_erasure.sql`** (era 0023).
2. A 0026 já apaga os dados de estudo dentro de `BEFORE DELETE ON auth.users`
   (`study.erase_learner_on_auth_delete`, marcador `study_private.user_erasure(xact=txid_current(),user_id)`,
   trigger `_learner_ledger_immutable` nas 8 tabelas de aluno/simulado) [lido]. A 0027 estende essa função
   (tabelas de comunidade, recusas de moderador/editorial/`admin_actions`, marcador `ON CONFLICT DO NOTHING`
   e remoção só do marcador próprio) e o guard de comentários aceita o mesmo marcador [lido; executado local].
   **BLOCKER-PROD-STUDY-01 já está resolvido pela 0026/0027.**
3. [prod-RO] `supabase_auth_admin` (dono de `auth.users`, quem executa o `deleteUser` do GoTrue) **não** tem
   `statement_timeout` próprio (`search_path=auth, idle_in_transaction_session_timeout=60000`);
   `authenticator` tem 8 s + `safeupdate`; 3.725 usuários no Auth, **0** com dados de estudo; 0 autores
   editoriais; 0 `admin_actions`; 0 FKs de `storage` para `auth.users`; `pg_cron` instalado; `postgres` pode
   apagar `auth.audit_log_entries` (106.991 linhas); `public.exclusoes_conta` não existe.

## 1. Decisões (respondem às perguntas (a)–(f) registradas no adendo de comentários)

| # | Pergunta | Decisão |
|---|---|---|
| a | Marcador | **Um só mecanismo:** reaproveitar `study_private.user_erasure` (`txid_current()`). Sai `study.erasure_grants`, sai `_deny_learner_mutation` (o `_learner_ledger_immutable` da 0026 já faz o mesmo) e sai a redefinição do guard de comentários (a 0027 já aceita o marcador). A 0029 **não** redefine nenhum trigger de aluno nem o guard. |
| b | Transferência de autoria | Tabela própria `study_private.authorship_transfer(xact bigint, user_id uuid, PK)` (RLS, REVOKE de todos). `study._content_revision_sealed()` = `_immutable_published` + ramo "só `created_by` muda e há linha em `authorship_transfer` para `OLD.created_by` nesta transação". `transferir_autoria_editorial(p_de, p_sentinela)` como no plano §6.2 d, trocando também `comment_moderations.actor_id` (sem trigger [prod-RO]) e `comment_suspensions.actor_id/lifted_by`, mais `admin_actions.actor_id`. Só `postgres`. |
| c | Um caminho ou dois | **Um corpo só.** A 0029 extrai o corpo do erase para `study._erase_learner(p_user uuid)` (SECURITY DEFINER, só-postgres, insere/remove o marcador com a regra da 0027) e redefine `erase_learner_on_auth_delete()` como `PERFORM study._erase_learner(OLD.id); RETURN OLD;`. `study.apagar_dados_da_conta(p_user)` = `PERFORM study._erase_learner(p_user)` + contagens. As recusas ficam em `study._erase_refusals(p_user)`, chamada por `_erase_learner` **e** pelo lote 1 → o invariante "recusas do lote ⊇ recusas do trigger" vale por construção. O assert de cobertura de FKs passa a olhar `prosrc` de `_erase_learner`. |
| d | Tempo dentro do `deleteUser` | O fluxo D3 apaga **antes** do `deleteUser` (lotes + RPC final sob os 8 s do `authenticator`), então o trigger encontra quase nada. Exclusão pelo Dashboard de um aluno pesado roda tudo sob `supabase_auth_admin`, sem timeout: aceitável (operação do mantenedor), registrado no runbook com o aviso de que trava as escritas do aluno durante a execução. Medir no ensaio: tempo do `DELETE FROM auth.users` de um aluno pesado já apagado pela RPC (alvo < 200 ms) e sem RPC (só informativo). |
| e | Bypass nos lotes | Os lotes usam o mesmo marcador (`INSERT … ON CONFLICT DO NOTHING`, DELETE só do próprio), que o `_learner_ledger_immutable` já aceita. Nenhum bypass novo. Ordem dos lotes conforme correção 4 da v3.1 (cartões → feedback → tentativas → slots → sessões → leituras → `exam_feedback` → `exam_answers` por `accepted_seq DESC` → `exam_slots` → `exam_sessions`). |
| f | Numeração | 0023 → **0029**; `ADOPT_PROBES["202610120029"]` (`to_regprocedure('study._erase_learner(uuid)')`, `…apagar_lote_de_estudo(uuid,integer,integer)`, `…apagar_dados_da_conta(uuid)`, `to_regclass('study_private.authorship_transfer')`); `REQUIRED_OBJECTS`; impressão digital de `_erase_learner` e de `erase_learner_on_auth_delete` pela regra "maior versão ≤ fim do prefixo"; checagens condicionais do `VERIFY_CHAIN` ancoradas em `to_regprocedure('study._erase_learner(uuid)')`. |

## 2. Mudanças no plano v3.1

- §2 D5, §5.2 passos 1/14, §6.2 a–c, §8.2 (testes de `erasure_grants`/guard) **saem**; entram as decisões a–e.
  Os testes de imutabilidade passam a provar: UPDATE em `learner_*`/`exam_*` → 55000; DELETE sem marcador →
  55000 (ou 42501 onde não há grant); marcador de outra transação ou outro usuário não libera; marcador de
  `authorship_transfer` não libera DELETE.
- §5.2 tabela: a ordem real é a de `_erase_learner` (0027), mais as tabelas de comentários que a 0027 já cobre.
  A recusa D7 do plano (`admin_actions`, `content_revisions`, moderações `source<>'author'`, suspensões
  emitidas) é exatamente `_erase_refusals`.
- §6.1 (migração `public`): sem mudança de desenho; `excluir_dados_estudo_lote` chama
  `study.apagar_lote_de_estudo(u,2000,1500)`; `excluir_dados_da_conta` chama `study.apagar_dados_da_conta(u)`;
  "study sem função" → `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` continua (bundle sem 0029). Contagens: correção 3 da
  v3.1 (acumular por lote, mesclar na final).
- §4.4 passo 6 (`deleteUser`): erro do trigger `MODERATOR_ERASURE_REQUIRES_MAINTAINER`/
  `EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER` é impossível depois do lote 1 (mesmas recusas); se ocorrer, é
  defeito → `arquivos_pendentes`-like retry pela reconciliação + alerta. Deadlock 40P01 no `deleteUser`
  (achado SQL5 do adendo de comentários) → contado como erro transitório, até 3 tentativas.
- §6.3/§6.4: o bundle de produção traz 0027 + 0028 + 0029 (ou 0029 sozinho, se 0027/0028 já tiverem sido
  aplicadas). Ordem: migração `public` → deploy do backend com `ACCOUNT_DELETION_ENABLED=false` → bundle
  `study` → smoke → flag. Sem a 0029 a RPC `public` recusa com `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` (o fluxo falha
  fechado, `NADA_APAGADO`).
- §5.4 expurgo de `auth.audit_log_entries`: `pg_cron` existe [prod-RO] → agenda por `pg_cron` (`cron.schedule`
  feito pelo mantenedor no SQL Editor; o script fica no runbook, não na migração).
- §8.3: com 0 alunos de estudo em produção, o ensaio de desempenho usa o fixture pesado em scratch/local, como
  já previsto.
- §11 perguntas restantes: Q5 parcialmente respondida (`pg_cron` sim; sentinela ainda pendente); Q7 respondida
  (§0 item 3). Continuam: `JWT_EXPIRY`, backup/PITR, SMTP/OTP/template (não legíveis por SQL), termos dos
  provedores de IA, e-mail da conta-sentinela.

## 3. Riscos novos

- **Exclusão pelo Dashboard já funciona hoje** (0026) para alunos sem papel editorial: o fluxo
  autoatendimento não é o único caminho; ambos convergem em `_erase_learner`.
- Um `CREATE OR REPLACE` futuro de `erase_learner_on_auth_delete` que esqueça de chamar `_erase_learner` →
  checagem condicional no `VERIFY_CHAIN` (`prosrc` cita `_erase_learner`, `prosecdef`, `search_path=""`).

## Revisão (adendo v2) — achado → resolução (vence o texto acima)

Revisor Opus (2026-10-19) executou uma renderização da 0029 sobre `prodlike_fixture.sql` + bundle 0001–0028 num
`supabase/postgres:15.8.1.135` descartável. Desenho base confirmado; defeitos de integração:

| # | Sev. | Achado | Resolução |
|---|---|---|---|
| 1 | BLOCKER | A checagem da 0027 (ramo `comment_blocks` do `VERIFY_CHAIN`) exige as 4 tabelas no `prosrc` de `erase_learner_on_auth_delete`; com o corpo extraído, `completeness()` falha depois da 0029 [executado] | No ramo `comment_blocks`: se `to_regprocedure('study._erase_learner(uuid)')` existir, as tabelas são exigidas no `prosrc` de `_erase_learner` e o `prosrc` do trigger deve citar `study._erase_learner`; senão, a checagem atual. `prosecdef` + `'search_path=""' = ANY(proconfig)` nas duas. Reescrever `test_verify_chain_never_requires_the_existence_of_a_later_migration_object` (a âncora nova não precede a de `comment_blocks`) |
| 2 | MAJOR | Impressão digital de `_erase_learner` vira `IS DISTINCT FROM NULL` para prefixos 0027/0028 → adopt recusado [executado] | Cada impressão digital só é exigida com `v_last >=` a primeira versão que define a função; teste unitário para prefixos 0027 e 0028 com fontes até 0029 |
| 3 | MAJOR | Em PG15, colunas geradas `STORED` vêm NULL no `NEW` de BEFORE UPDATE (`payload_hash`, `search_text`, `search_fts`): a comparação "só `created_by` muda" recusa toda revisão publicada [executado] | `_content_revision_sealed` compara `to_jsonb(NEW) - ARRAY['created_by','payload_hash','search_text','search_fts']` com o mesmo de `OLD` (lista das colunas geradas lida de `pg_attribute.attgenerated='s'` no teste, para pegar uma coluna gerada futura). Teste com revisão **publicada**; `created_by` não entra em nenhum manifesto/hash [lido] |
| 4 | MAJOR | Ordem de produção sem o deploy da API de estudos exigido pela 0027 | Pré-condição explícita: se o bundle contém 0027, primeiro o deploy da API de estudos com a allowlist da 0027 (adendo de comentários §3.4 passo 1); nunca voltar a imagem para antes dela. Ordem completa: API de estudos (comentários off) → migração `public` → backend principal (`ACCOUNT_DELETION_ENABLED=false`) → bundle `study` (0027–0029) → smoke → flags |
| 5 | MINOR | Resumo (passo 0) com predicado próprio e códigos diferentes → usuário recusado seria banido e receberia `NADA_APAGADO` | Uma função `study._erase_refusal(p_user) RETURNS text` (NULL ou código) usada por `exclusao_conta_resumo`, pelo lote e por `_erase_learner` (que levanta se não NULL). Backend mapeia `EDITORIAL_AUTHOR_ERASURE_REQUIRES_MAINTAINER` → 409 `CONTA_COM_AUTORIA_EDITORIAL` e `MODERATOR_ERASURE_REQUIRES_MAINTAINER` → 409 `CONTA_COM_AUTORIA_EDITORIAL` (texto da página: moderação também é autoria) |
| 6 | MINOR | Assert de cobertura e testes existentes | O assert usa a união do `prosrc` de `_erase_learner` e `_erase_refusal`; atualizar `test_comment_safety.sql:101-106`, `test_build_prod_apply.py` (impressões digitais e `REQUIRED_OBJECTS`), `test_content_import.sql` (`erasure_grants` → `user_erasure`), §6.3 (contagens dinâmicas) |
| 7 | MINOR | Contagens após o DELETE | `_erase_learner(p_user) RETURNS jsonb` com contagens por `GET DIAGNOSTICS`; o trigger ignora o retorno; `apagar_dados_da_conta` devolve-o |
| 8 | MINOR | Lotes sem travas advisory; predicado de `learner_feedback` por `attempt_id` diverge do trigger (`user_id`) | Cada lote toma 714007 e 17 do usuário no início; todos os predicados dos lotes iguais aos de `_erase_learner` (`user_id`) |
| 9 | MINOR | Índices nas colunas referenciadoras ainda não existem em 0001–0028 | A 0029 cria os 8 índices do plano §6.2 e (`learner_cards.last_attempt_id`, `exam_answers.supersedes_event_id` parcial, `exam_answers.user_id`, `learner_feedback.user_id`, `exam_feedback.user_id`, `comments.parent_id`, `comment_likes.user_id`, `comment_reports.user_id`) + parciais `content_revisions(created_by) WHERE created_by IS NOT NULL`, `comment_moderations(actor_id) WHERE actor_id IS NOT NULL`, `comment_suspensions(actor_id)`, `(lifted_by) WHERE lifted_by IS NOT NULL`, `(source_comment_id) WHERE source_comment_id IS NOT NULL`. `EXPLAIN` sem Seq Scan nos checks de RI no teste de desempenho |
| 10 | MINOR | Lote com `study` sem a função → 42883 | Lote e RPC final checam `to_regprocedure` e levantam `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` |

Verificado ok [executado]: um marcador em duas transações (RPC `public` como `service_role` com `safeupdate` e
8 s; depois `DELETE FROM auth.users` como `supabase_auth_admin`, sem USAGE em `study`, alcança `study_private`
pela cadeia definer); extração preserva travas e o ramo `parent_id` do guard; `study_learner` executa só as 13
funções da allowlist depois da 0029; 0028 independente; allowlist final de FKs da migração `public` correta.

## Verificação (adendo v2.1) — 2ª rodada

Verificador Opus (2026-10-19), renderização própria da 0029 e do gerador num PG 15.8 descartável: **linhas 1–10
fechadas** [executado: verify_chain antes/depois da 0029 e em prefixos 0026–0028; adopt 0027/0028/0029;
transferência de revisão publicada; fluxo resumo → lote → final → `DELETE FROM auth.users` com moderador recusado
sem efeito e aluno normal apagado, `deleteUser` 2,9 ms; `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` sobre 0026]. Ajustes que
vencem o texto acima:

1. Índices: também `admin_actions(actor_id)` e `comment_suspensions(user_id)` (o parcial `WHERE lifted_at IS NULL`
   não serve à checagem de FK). O teste de plano usa `SET LOCAL enable_seqscan = off` antes do `EXPLAIN`.
2. `exclusao_conta_resumo` **falha fechado** sem a 0029: se `to_regnamespace('study')` existe e
   `to_regprocedure('study._erase_refusal(uuid)')` não, devolve o bloqueio `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` → 503
   `EXCLUSAO_INDISPONIVEL` no passo 0, sem signOut nem ban. Recusa que surja entre o resumo e o lote (corrida de
   milissegundos, só ex-admins) continua terminando em `NADA_APAGADO`; aceito.
3. Impressões digitais também de `_erase_refusal`, `_content_revision_sealed` e `apagar_lote_de_estudo`.
4. Teste de imutabilidade: `exam_sessions` (só trigger de UPDATE; `service_role` tem GRANT ALL) e `learner_cards`
   (sem trigger) ficam fora da afirmação "DELETE sem marcador → 55000/42501"; registrado como estado preexistente
   (o DELETE direto por `service_role` em `exam_sessions` não é usado por nenhum caminho; fora do escopo).
5. `adopt_rehearsal.sh` volta a ensaiar o prefixo 0028 (k=26) além de 0027 e do completo.

Estado: **v2.1 — revisado em 2 rodadas; pronto para implementar.**

## Preflight de produção (2026-10-19) — tabelas fora do inventário (bloqueante, plano §5.3)

[prod-RO] A consulta de colunas suspeitas e de FKs para `auth.users`/`public.users` achou, além do inventário de
§5.1: `public.ml_risco_scores(id_user bigint NOT NULL → public.users, NO ACTION; 1.144 linhas)`,
`public.grade_montador(id_user bigint, sem FK; 2 linhas)` e `public.chat_conversas(id uuid, session_id →
chat_sessions CASCADE)`, com `chat_items.conversa_id → chat_conversas CASCADE`. `historicos_com_matriz` é view.
Também: `public.users.auth_id → auth.users` é CASCADE em produção; 1 linha legada com `auth_id IS NULL`; bucket
`ticket-attachments` com 15 objetos; 5 superadmins; jobs `pg_cron` já existentes.

Resolução (v2.2, vence §5.1):
- `ml_risco_scores` (score de risco calculado sobre o histórico do aluno): **apagar** por `id_user` antes de
  `public.users`, com guarda `to_regclass`; entra nas contagens; marcar "2ª" não é necessário (FK).
- `grade_montador` (grade montada pelo aluno): **apagar** por `id_user`, guarda `to_regclass`; sem FK → marcar "2ª"
  (a 2ª passagem precisa do `id_user`, então o primeiro DELETE grava o `id_user` resolvido em
  `exclusoes_conta`… **não**: em vez disso a 2ª passagem não cobre `grade_montador` — mesma razão de
  `preferencias_grade` (desvio aceito pelo agente da 0029: sem `public.users` não há como resolver `id_user`);
  o risco residual é uma escrita de grade por um aparelho com JWT antigo nos ~70 min, e o backend que grava
  `grade_montador` resolve `id_user` por `public.users`, que já não existe → a escrita falha.
- `chat_conversas`: apagar explicitamente (antes de `chat_sessions`, depois de `chat_items`), com guarda, e contar.
- A verificação final de FKs já percorre `public.users` também? Conferir: ela deve percorrer FKs para
  `auth.users` **e** para `public.users` (a de `ml_risco_scores` é para `public.users`).
- Preflight repetido logo antes de ligar `ACCOUNT_DELETION_ENABLED`: qualquer tabela nova com `id_user`/`user_id`/
  `auth_id` fora da lista bloqueia a flag.
