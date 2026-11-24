# Comentários do app: bloqueio, filtro, exclusão pelo autor e moderação (Apple 1.2)

> **Nota de implementação (2026-10-19).** Este plano é o desenho original; a implementação seguiu o
> adendo `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2) e o contrato
> `plans/2026-10-19_contrato-funcoes-0027.md`, que **vencem** o texto abaixo onde divergem.
> - **Telegram:** `TELEGRAM_CHAT_ID` → `TELEGRAM_CHAT_IDS` (lista separada por vírgula), decisão do mantenedor 2026-10-19.
> - **Numeração:** os comentários são a migração `202610120027_study_comment_safety.sql` (não 0022); a
>   exclusão de conta será a **0029** (não 0023). A 0028 (`202610120028_study_university_course.sql`) é uma
>   migração concorrente de curso universitário, sem relação com comentários.
> - **Fatos de produção** (adendo): a API de produção monta a comunidade atrás de `STUDY_COMMENTS_ENABLED`
>   (com degradação), sem role/schema `study_*` presumido, sem simulado na API de produção, sem grant de
>   `public.admins`, CORS de produção em lista fixa. Nada disto está aplicado nem servido em produção.
> - **Seções substituídas pelo adendo (API16):** §1 ("sem role `study_*`"); §5.6 itens 1 e 3; §7 item 8;
>   §7.1 ("schema não existe em produção"); §8.4 (runbook: sem simulado na API de produção, item demo =
>   Cálculo 1 com o predicado `university_review`, recriação de A/B pelo Dashboard passa pelo trigger
>   0026/0027 até existir `/excluir-conta`); §9 (`user_erasure`/`txid_current`, decisão final no adendo da
>   0028/0029); §10 e §11 Q2; PRODUCAO-CONTEUDO 21→25 e hash do bundle. Também D7 (numeração) fica
>   substituída pela nota acima. As tabelas de revisão abaixo permanecem como história.

Data: 2026-10-18. Pedido do mantenedor: deixar os comentários do NoFluxo dos Estudos em
conformidade com a Diretriz 1.2 da App Review (conteúdo gerado por usuário) antes do envio às lojas.
A diretriz pede: (a) filtro de material ofensivo antes da publicação; (b) denúncia e resposta em
tempo hábil; (c) bloqueio de usuários abusivos; (d) contato publicado. A política de UGC do Google
Play é semelhante e pede também o aceite de termos antes de criar conteúdo.

Estado: **v3.1 — revisada (2 rodadas) e verificada (execução em PG 15.8 + PostgREST v14.5, 18/10/2026); pronta para implementar após aprovação do mantenedor**.. Nada implementado. A v1 passou
por duas revisões adversariais (dados/segurança e Apple/UX/filtro) e pela reconciliação com
`plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (revisão SQL/imutabilidade, achado 1). A v2 passou
pela 2ª rodada (`r2-sql-crossplan`, `r2-auth-app-compliance`). Os mapas achado → resolução estão nas
seções "Revisão (v2)" e "Revisão (v3)" no fim. **Este plano é o dono** do desenho único de adopt (§7.1)
e dos textos finais compartilhados com o plano de exclusão (§8.5). Decisões do mantenedor de
2026-10-18 estão marcadas **[decisão]**; padrões que adotei sem decisão explícita estão marcados
**[padrão adotado; mantenedor pode vetar]**.

Classes de evidência: **[lido]** = li a função, arquivo ou SQL no checkout; **[comando]** = rodei
um comando ou consulta somente leitura (Supabase local 127.0.0.1:58422, `BEGIN READ ONLY`);
**[inferido]** = dedução ou proposta; **[rev.]** = verificado por um revisor e não relido por mim
nesta versão (o achado de origem está citado).

## 0. Decisões que esta versão incorpora

| # | Tema | Decisão |
|---|---|---|
| D1 | Prazo de resposta | "em até 24 horas" em todo lugar (app, suporte, regras, notas ao revisor) **[decisão]** |
| D2 | Ocultação automática | 1 denúncia `abuse` de um usuário distinto do autor → `held` na hora; `spam`/`other` → `held` com N=3 denunciantes distintos, contando só denúncias posteriores à última decisão da moderação **[decisão]** |
| D3 | Visão do denunciante | quem denuncia (`abuse`/`spam`/`other`) deixa de ver o comentário na hora **[decisão]** |
| D4 | Motivo | pode subir de gravidade (`ON CONFLICT DO UPDATE` só para motivo mais grave) **[decisão]** |
| D5 | Alerta | bot do Telegram, POST HTTPS best-effort depois do COMMIT, na primeira denúncia `abuse` e em toda entrada em `held`; `TELEGRAM_BOT_TOKEN` e `TELEGRAM_CHAT_ID` no `.env` do backend, nunca no git; payload só com contagens, id do comentário e link da fila. **Fase 1, obrigatório** **[decisão]** |
| D6 | Conta demo | revisores podem apagá-la; o mantenedor recria. Comentário semeado e aceite das regras entram no checklist (§8) **[decisão]** |
| D7 | Numeração | esta migração = `202610120022_study_comment_safety.sql`; exclusão de conta = `202610120023`. O guard de comentários é SECURITY DEFINER para a 0023 estendê-lo com `erasure_grants` **[decisão]** |
| D8 | Texto apagado | trocado na hora, com `request_hash` sobrescrito por sentinela **[padrão adotado; mantenedor pode vetar]** |
| D9 | Links | só domínios com sufixo registrável `gov.br`, `jus.br`, `leg.br`, `cebraspe.org.br`; o resto é recusado **[padrão adotado; mantenedor pode vetar]** |
| D10 | Termos ambíguos | fora da lista de palavra única (`cu`, `rola`, `pau`, `pinto`, `crl`, `fdp`, `matar`, `macaco`, `lixo`…); ameaças só como expressão **[padrão adotado; mantenedor pode vetar]** |
| D11 | Regras | página própria `/estudos/regras`, pública **[padrão adotado; mantenedor pode vetar]** |
| D12 | Suspensão | manual, sem duração **[padrão adotado; mantenedor pode vetar]** |
| D13 | Lista de termos | dono = mantenedor; revisada a cada onda de denúncias **[padrão adotado; mantenedor pode vetar]** |
| D14 | Normalização no app | sem dependência nova: o gerador emite as tabelas NFKC/NFKD das faixas usadas (§3.1); `unorm_dart` sai **[padrão adotado; mantenedor pode vetar]** |
| D15 | Textos compartilhados | `estudos/privacidade`, `estudos/suporte` e `LISTING.md` têm texto final único em §8.5, com etiquetas [C] (este plano) e [E] (exclusão) **[padrão adotado; mantenedor pode vetar]** |

## 1. Ponto de partida

### Backend (`backend/src/services/studies/community.ts`, `community-router.ts`)
- `comments()` lista os comentários `status='visible'` do item, em ordem `created_at DESC, id DESC`,
  com cursor `(created_at,id)` e `LIMIT 51` (páginas de 50). Devolve `own` (`m.user_id=$1`),
  `likes`, `liked`, `spoiler`, `parent_id` e `body` (NULL sem `reveal`). **Não devolve a identidade
  do autor.** [lido]
- `comment()` valida com zod: `event_id`, `parent_id` opcional, `body` com trim de 1 a 2000
  caracteres e `spoiler` (padrão true). Exige `commentsGate` (questão respondida ou teoria lida **na
  revisão publicada atual**). O id do comentário é o `event_id`; o replay compara
  `request_hash = digest({subject,item,event_id,parent_id,body,spoiler})` e devolve
  `EVENT_CONFLICT` se diferir. Limite de 50 comentários por dia; o pai precisa estar `visible` no
  mesmo item. **Não há filtro de conteúdo.** [lido]
- `run()` abre `READ COMMITTED` e trava `pg_advisory_xact_lock(hashtextextended(<chamador>,812041))`
  — a trava é **do chamador**, não do comentário. [lido]
- `react(..., report=true)` grava em `study.comment_reports` (PK `(comment_id,user_id)`) com
  `ON CONFLICT DO NOTHING`, motivos `spoiler|factual|abuse|spam|other`. Nada impede denunciar o
  próprio comentário. [lido]
- `moderate()` e `reports()` checam superadmin com `SELECT 1 FROM public.admins WHERE auth_id=$1 AND
  role='superadmin'`. `moderate()` faz `UPDATE study.comments SET status` (`hidden|visible`) e
  registra em `comment_moderations`. `reports()` lista até 100 comentários com a contagem de
  denúncias, **sem motivos, sem idade e sem filtrar o que já foi revisado**. [lido]
- **Não existe bloqueio de usuário nem exclusão pelo autor.** [lido]
- No router, o código de erro vira status por regex: `NOT_FOUND`→404, `SUPERADMIN_REQUIRED`→403,
  `/INVALID/`→400, `/RATE_LIMIT|TOO_MANY/`→429,
  `/REQUIRED|CONFLICT|DEADLINE|ALREADY|INSUFFICIENT/`→409, **o resto→503**. [lido]
- `admin-router.ts` também expõe `GET /moderation/reports` e `POST /moderation/:id` (montado só com
  `STUDY_ADMIN_ENABLED=true`), e converte **todo** erro em 503 `MODERATION_FAILED` ou 400
  `INVALID_MODERATION`. [lido, linhas 36–37]
- `studies-http.ts` escuta em `127.0.0.1`, aplica `cors(buildCorsOptions())` e o pool exige
  `localhost:58422`. A produção depende de `plans/2026-10-18_estudos-api-deploy-separado.md`, que
  prevê uma role dedicada ao schema `study` (BLOCKER-PROD-STUDY-02). [lido]

### Schema
- Tabelas em `202610120015_study_community_exams.sql` [lido]: `study.comments` (CHECK
  `comments_status_check` `visible|hidden`, `request_hash text NOT NULL`, `parent_id` FK sem
  cascade), `comment_likes`, `comment_reports` (com `created_at`), `comment_moderations`
  (`actor_id NOT NULL`, CHECK `comment_moderations_status_check`). FKs para `auth.users` sem
  cascade. RLS ligado, `REVOKE ALL` de PUBLIC/anon/authenticated e `GRANT ALL TO service_role`.
- **`study.comments` não tem trigger de usuário** (só RI) [comando; rev. DS-verificados].
- O schema `study` não tem default ACL; tabela nova não recebe grant implícito [rev. DS#9].
- 0019, 0020 e 0021 terminam com
  `REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;`, e
  `test_build_prod_apply.py::test_0020_and_0021_end_with_the_blanket_revoke` exige isso. [lido]
- `Migration._strip` exige `BEGIN;` isolado no início e `COMMIT;` no fim, e recusa linhas internas
  que sejam exatamente `END;`/`BEGIN;`/`COMMIT;`/`ROLLBACK;` [rev. DEL#2]. Corpos plpgsql terminam
  em `END` + `$fn$;`.
- `study_ops.verify_chain('full')` falha se alguma tabela de `study` estiver sem RLS ou se alguma
  função for executável por public/anon/authenticated. [lido]
- Bundle: `load_migrations()` carrega `20261012*_study*.sql`. O adopt aceita só
  `ADOPT_CASE_A_LAST=0018` e `ADOPT_CASE_B_LAST=0021` (`build_prod_apply.py:36-37,384-424`;
  `local_database.py:48-49,376-392`). [lido]
- Local: `schema_migrations` 0001–0018, sem ledger. [comando]
- Dados locais: 1021 comentários com **5 textos distintos** (fixtures); 12 denúncias, **todas de
  autodenúncia**; 24 moderações. Acervo publicado: **20.779 revisões de questão e 984 de teoria**.
  [comando, 2026-10-18]
- Não existe role `study_*` local; só `service_role` [comando].

### App Flutter
- `lib/ui/community.dart` `CommentsScreen`: card por comentário, `Você`/`Participante`, "Em resposta
  a um comentário anterior", botões `Curtir`, `Responder`, `Denunciar` (bottom sheet Material,
  sem retorno de sucesso). Envio sempre com `spoiler: true`. [lido]
- Os comentários são carregados por `widget.c.get('$path?reveal=$reveal', refresh: true)`
  (community.dart:70, 88). `StudyController.get` grava **toda** resposta em `store.cache(account,
  path, value)` (SQLite) e, em erro transitório, devolve a cópia em cache. [lido:
  controller.dart:58-85, store.dart:65-78]. Portanto comentários exibidos **são** guardados no
  aparelho.
- `run()` mostra erros num `Notice` no topo da lista, enquanto o campo de texto fica no rodapé;
  `Notice` não tem `Semantics(liveRegion:)`. [lido: common.dart:240-256; rev. UX#13]
- `friendlyError`: qualquer 409 vira "Não há questões disponíveis…"; `ApiFailure.transient` inclui
  429, então `COMMENT_RATE_LIMIT` aparece como "Sem conexão" (bug). [lido]
- Conta (`AccountScreen` em `screens.dart`): "Dados e aparelhos" e "Ajuda e privacidade"
  (`StudyLinks.support/privacy/deletion`). Não há contato dentro do app, só links externos. [lido]
- `_section` mapeia por caminho (`/comments`→`comments`). [lido]

### Site
- `estudos/suporte`: contato `contato@crianex.com`; FAQ promete revisão em "2 dias úteis"; exclusão
  só por email. [lido]
- `estudos/privacidade`: `versao = '18 de outubro de 2026'`; autor "Participante"; todo comentário é
  spoiler; diz que o aparelho guarda "comentários exibidos" para uso offline (linha 92) —
  **verdadeiro**, ver App Flutter acima. [lido]
- `/termos` não tem regras de conduta. [lido]
- `authGuard.ts` `PUBLIC_ROUTES_EXACT` tem `/estudos/privacidade` e `/estudos/suporte`;
  `lib/config/routes.ts` `PUBLIC_ROUTES` não tem rotas `/estudos/*`. [lido]
- Aba "Moderação" em `/admin/estudos` usa `studyAdmin('/moderation/...')` →
  `/studies/admin/moderation/*`; `studyAdmin` exige `env.PUBLIC_STUDIES_API_URL`, que não aparece em
  Dockerfile, `.env.example` nem `deploy.yml` [lido; rev. UX#5].
- Backend sem email/webhook. [comando]
- CI (`pipelineCI.yml`): filtro `flutter` = `nofluxo_estudos/**`, `frontend/src/app.css`,
  `scripts/design/**`; `studies` inclui `backend/**` e `scripts/studies/**`. [lido]

## 2. Bloqueio de autores

### 2.1 Semântica
- Menu "⋯" do comentário → "Bloquear autor". O servidor deriva `blocked_id` de `comment_id`. **A
  resposta é só `{blocked:true}` (mais `replayed:true` no replay); nunca contém `blocked_id` nem o id
  da linha.** [inferido]
- **Unidirecional.** Quem bloqueia deixa de ver tudo o que o bloqueado escreve, em todos os itens. O
  bloqueado não é avisado e continua vendo e respondendo. Bloqueio mútuo revelaria o bloqueio.
- Respostas de terceiros a um comentário de autor bloqueado continuam visíveis. Curtidas de
  bloqueados continuam em `likes` (agregado anônimo). **Invariante:** qualquer contagem futura de
  comentários aplica os mesmos predicados de §2.3.

### 2.2 Regras contra oráculo de autoria
O bloqueio por comentário revela, por construção, que comentários que somem juntos têm o mesmo
autor. O plano limita isso ao mínimo inerente:
- **Rota sob o item**: `POST /subjects/:s/content/:i/comments/:id/block`, com `commentsGate` do item.
  O comentário precisa estar `visible`, pertencer ao item e **passar o mesmo predicado de
  visibilidade de `comments()` para o chamador** (§2.3: autor não bloqueado, comentário não
  denunciado por ele). Caso contrário → `NOT_FOUND`. Assim, ids de comentários `held`/`hidden`/
  apagados vistos via `parent_id` não servem para bloquear.
- Replay: se já existe bloqueio `(chamador, autor)` **com `source_comment_id` = este comentário** →
  `{blocked:true, replayed:true}` (toque duplo). Se o bloqueio existente veio de outro comentário,
  este comentário já está oculto para o chamador → `NOT_FOUND`, o mesmo que a listagem já mostra.
- **Id do bloqueio independente do comentário**: `gen_random_uuid()` na criação; não é devolvido
  pelo `block`, só pela lista.
- **Cota diária: 20 bloqueios por dia** (dia de São Paulo) em `study.comment_block_actions`
  → `BLOCK_QUOTA_REACHED` (409 explícito). Cada ciclo bloquear/desbloquear consome 1 da cota, então
  ela limita o agrupamento a 20 tentativas/dia. **Desbloquear nunca é recusado** (não prender a
  pessoa num bloqueio); ver a resolução de DS#5 na tabela final.
- Limite de 500 bloqueios ativos → `BLOCK_LIMIT_REACHED` (409 explícito). Não pode bloquear a si
  mesmo → `INVALID_OWN_COMMENT_TARGET` (400).
- **Texto público** (privacidade e regras): "Ao bloquear um autor, todos os comentários dele somem
  para você — por isso você pode perceber quais comentários são da mesma pessoa. O autor não é
  avisado. A moderação vê o comentário que motivou o bloqueio."

### 2.3 Predicado de visibilidade em `comments()` (antes do `LIMIT 51`)
```sql
WHERE m.subject_id=$2 AND m.item_id=$3
  AND (m.status='visible' OR (m.user_id=$1 AND m.status IN ('held','hidden')))
  AND NOT EXISTS (SELECT 1 FROM study.comment_blocks b
                  WHERE b.blocker_id=$1 AND b.blocked_id=m.user_id)
  AND NOT EXISTS (SELECT 1 FROM study.comment_reports r
                  WHERE r.comment_id=m.id AND r.user_id=$1
                    AND r.reason IN ('abuse','spam','other'))
  AND <cursor>
```
Índices: `comment_blocks UNIQUE(blocker_id,blocked_id)`; `comment_reports` PK `(comment_id,user_id)`.
`deleted_by_author` nunca aparece, nem para o autor.

**`hidden_by_you`** (substitui `blocked_hidden`, que era ambíguo): booleano calculado por um EXISTS
separado sobre a **mesma janela do cursor** — de `before` (ou +∞ na primeira página) até o
`(created_at,id)` da última linha devolvida (ou −∞ na última página) — de comentários `visible` do
item que o predicado acima removeu por bloqueio ou denúncia do chamador. Só usa dados do próprio
chamador; não vaza nada ao bloqueado. [inferido; testado em §8]

### 2.4 Sinal para a moderação
Cada bloqueio é um sinal na fila: `reports()` conta `blocks` por `source_comment_id` criados depois
da última decisão (§5.3), e o comentário fica `pending`. Cobre o pedido "blocking should also notify
the developer" (texto de rejeição citado por desenvolvedores; sem fonte primária [rev. UX#18]). Não
dispara Telegram (só a fila).

### 2.5 Tela "Autores bloqueados" (Conta → Comunidade)
- `GET /studies/community/blocks` → `[{id, created_at, kind:'question'|'theory'|null, has_excerpt}]`.
- Trecho (até 80 caracteres do comentário de origem) só com `?reveal=true`, e o app só pede depois de
  "Mostrar trecho". Origem apagada, ocultada ou `NULL` (exclusão de conta): "Comentário
  indisponível".
- Essa resposta **não é gravada no cache** (`get(..., persist:false)`, §6.5): texto ofensivo não
  fica no aparelho.
- `POST /studies/community/blocks/:id/unblock`: idempotente, `DELETE` da linha (preferência do
  usuário, não registro histórico). Invalida o cache de comentários (§6.5).

### 2.6 Suspensão pelo serviço (moderador)
- `POST /studies/moderation/:id/suspend-author {reason}` (superadmin). Ordem de travas, igual em
  todos os caminhos (advisory antes de linha):
  1. trava do moderador (`run`);
  2. lê `user_id` do comentário (imutável, sem trava de linha);
  3. `pg_advisory_xact_lock(hashtextextended(<alvo>,812041))` — a mesma trava que `comment()` e
     `react()` do alvo tomam, então nenhum comentário do alvo comita no meio;
  4. `INSERT study.comment_suspensions` (índice parcial único → `SUSPENSION_ALREADY_ACTIVE` 409);
  5. `UPDATE study.comments SET status='hidden' WHERE user_id=<alvo> AND status IN ('visible','held')
     RETURNING id` e uma linha `comment_moderations(source='suspension', actor_id=moderador)` por id.
- Com suspensão ativa: `comment()` → `COMMENT_SUSPENDED` (403 explícito). **Denúncias de suspensos
  são gravadas (o denunciante deixa de ver o comentário), mas não contam para N, não fazem `held` e
  não disparam alerta**; a fila as mostra marcadas "denunciante suspenso".
- `GET /studies/moderation/suspensions` (ativas: id, created_at, reason, source_comment_id) e
  `POST /studies/moderation/suspensions/:id/lift`. Comentários não voltam sozinhos.
- Suspensão manual, sem duração (D12).
- **Evasão por nova conta:** se o suspenso excluir a conta, a suspensão é apagada (§9) e uma conta
  nova com o mesmo email começa limpa. **Risco aceito e documentado**: não guardamos hash de email
  (exigiria sal, base legal e retenção próprias). Mitigação: filtro, `held` com 1 `abuse`, alerta
  Telegram e nova suspensão.

## 3. Filtro na publicação

[inferido/proposta; o servidor decide e o cliente só avisa]

### 3.1 Arquivos
- `backend/src/services/studies/comment-filter.ts` (função pura `checkComment(text)` →
  `{verdict:'ok'|'terms'|'contact', tokens}`) e `comment-filter.pt-BR.json`
  `{version, block:[...], block_phrases:[...], block_substring:[...], allow:[...],
  allowed_link_domains:[...], link_tlds:[...], bare_hosts:[...], ddd:[...], phone_context:[...],
  social_context:[...], invisible_fillers:[...], confusables:{...}}` (as chaves novas da v3 estão em
  §3.2–§3.3).
- `comment-filter.vectors.json` (mesma pasta): vetores dourados `{input, tokens, verdict}` —
  normalização, limites de palavra, falsos positivos de edital/TI e todos os casos de PII de §3.3.
  **Consumido pelo Jest e pelo `flutter test`.**
- Gerador `scripts/studies/generate_comment_filter_dart.py` → `nofluxo_estudos/lib/data/
  comment_filter.g.dart` (listas, com cabeçalho SHA256 do JSON) e
  `nofluxo_estudos/test/comment_filter_vectors.g.json` (cópia dos vetores, com SHA). `--check`
  falha se algo divergir. Modelo: `scripts/design/generate_flutter_tokens.py` [lido].
- Normalizadores escritos à mão em TS e Dart (`lib/data/comment_filter.dart`); a paridade é provada
  pelos vetores, não pelo SHA (que cobre só as listas).
- **Normalização no Dart sem dependência nova (D14).** O `RegExp(unicode: true)` do Dart já suporta
  `\p{Cf}`, `\p{Mn}` e `\p{L}`; só a NFKC/NFKD precisa de tabelas [revisão r2-auth #13]. O gerador
  `generate_comment_filter_dart.py` emite, a partir do `unicodedata` do Python, um mapa de composição de
  compatibilidade e de decomposição para as faixas que importam: Latin-1 Supplement, Latin Extended-A/B,
  Formas de Largura Total (FF00–FFEF), Símbolos Alfanuméricos Matemáticos (1D400–1D7FF), letras
  sobrescritas/subscritas e os confusáveis do JSON. O cabeçalho do `.g.dart` registra o
  `unicodedata.unidata_version` e o SHA. Os vetores provam a equivalência com o servidor, que usa
  `String.prototype.normalize` (ICU do Node).
  - Fora dessas faixas, o app pode deixar passar algo que o servidor recusa. Isso só custa uma ida à
    rede, porque o servidor sempre decide. Os vetores usam só caracteres dentro das faixas.
  - `unorm_dart` **não** entra. O mantenedor pode vetar este padrão e preferir o pacote ou o filtro só no
    servidor.
- `study.comments.filter_version` guarda a versão aplicada.
- **CI:** filtro `flutter` ganha `backend/src/services/studies/comment-filter*` e
  `scripts/studies/generate_comment_filter_dart.py`; o job `testes-flutter` e o `testes-studies`
  rodam `generate_comment_filter_dart.py --check`. KB: `deployment-ci-and-operations.md` (dono de
  `.github/**`).

### 3.2 Pipeline exato (idêntico em TS e Dart)
Etapa A — vale para PII e para termos:
1. `s1 = NFKC(texto)`; remover todos os caracteres da categoria **Cf** (zero-width, bidi, soft
   hyphen) e os **preenchedores invisíveis** que não são Cf: U+3164 (Hangul Filler, categoria Lo),
   U+115F, U+1160, U+FFA0 e U+2800 (Braille em branco). A lista fica no JSON (`invisible_fillers`)
   [revisão r2-auth #12: U+3164 separava tokens].

Etapa B — **PII e links sobre `s1`** (antes de qualquer leet; `@`→`a` quebraria email), §3.3.

Etapa C — termos, a partir de `s1`:
2. mapa de confusáveis (cirílico/grego parecidos com latim: `а е о р с у х і ѕ ԁ ӏ α ο ν`…) do JSON;
3. NFKD e remoção da categoria **Mn** (diacríticos);
4. minúsculas (independente de locale; depois de 2–3 o alvo é ASCII);
5. tokenização: separa em `[^a-z0-9@!|$]+`, guardando o separador entre tokens. **Sem `\b`/`\w`**
   (em JS são só ASCII mesmo com `u`; em Dart diferem) — só classes explícitas;
6. junção de letras isoladas: 3+ tokens consecutivos de **1 caractere** separados por exatamente um
   de `espaço . - * _` viram um token (`p u t a`, `p.u.t.a` → `puta`; `a, b, c` não junta);
7. leet só em tokens com ≥1 letra `a-z`: `4@→a, 3→e, 1!|→i, 0→o, 5$→s, 7→t` (`put@`→`puta`;
   `8112` fica). **Pontuação de borda** [revisão r2-auth #11: `porra!` → `porrai` → `porai` passava]:
   para cada token, o filtro avalia **duas formas**: (a) o token inteiro com leet, e (b) o token sem as
   sequências de `[!|$@]` no começo e no fim, com leet no que sobra. O token bate se **qualquer** das
   formas cair em `block`, em `block_phrases` ou em `block_substring`. Só remover as bordas quebraria
   `put@`/`idiot@` (o `@` final é a letra); só aplicar leet nas bordas quebraria `porra!`. As duas formas
   só aumentam acertos de palavras que já estão na lista. As expressões usam a forma (b) de cada token.
   Vetores dourados: `porra!`, `Que porra!`, `seu idiota!!!`, `merda!!`, `p0rr@!`, `put@`, `idiot@`,
   `|diota`;
8. colapso de **2+** letras iguais em uma, nos dois lados (`porrraaa`→`pora`, `porra`→`pora`). As
   entradas do JSON são normalizadas pela mesma função no gerador;
9. correspondência: token ∈ `block`; ou 2–3 tokens consecutivos (com espaço) ∈ `block_phrases`; ou,
   só para `block_substring` (termos longos, ≥7 caracteres normalizados, sem uso legítimo), a
   concatenação dos tokens contém o termo (pega aglutinações). `allow` (tokens e expressões) tem
   precedência sobre a ocorrência que cobre.

**Checagem de colisão** (gerador, falha o build): duas entradas de `block` colapsando no mesmo
normalizado é aviso; entrada de `block` igual a entrada de `allow` é erro; e o scan do acervo (§3.5)
falha se algum token normalizado do acervo cair em `block` ou se algum `block_substring` aparecer.

### 3.3 Dados pessoais e links (sobre `s1`)

A v3 corrige falsos positivos e negativos medidos pelo revisor com um protótipo das regras da v2
[revisão r2-auth #12: executado em `scratchpad/r2/filt.py`]. Todos os casos abaixo entram em
`comment-filter.vectors.json`.

- **Sequências de dígitos:** `(?<![\p{L}\p{N}])\+?\d(?:[\s.\-()]{0,2}\d)*(?![\p{L}\p{N}])`
  (lookarounds de dígito e letra — JS e Dart suportam). Extrai os dígitos e guarda a **forma** da
  sequência (separadores e posição deles).
  - **Exclusões, antes de qualquer regra de telefone:**
    - a sequência tem forma de milhar: `^\d{1,3}(\.\d{3})+(,\d+)?$` (`R$ 1.234.567.890`,
      `25.000.000`, `10.000.000`);
    - a sequência vem logo depois de `R$`, `US$`, `€` ou `£` (com ou sem espaço);
    - mais de 13 dígitos nunca é telefone.
  - **CPF:** forma `ddd.ddd.ddd-dd` ou 11 dígitos contíguos, dígitos verificadores válidos, não todos
    iguais.
  - **Telefone** (plano de numeração brasileiro): sem `+55`/`0`+operadora iniciais; DDD na lista oficial
    do JSON (`ddd`); 11 dígitos → 3º dígito `9`; 10 dígitos → 3º dígito `2–5`. Além disso, a sequência
    só conta como telefone com **contexto ou formatação**:
    - **formatação de telefone:** DDD entre parênteses (`(61) …`), hífen antes dos 4 últimos dígitos
      (`98765-4321`), prefixo `+55`, ou separador entre **todos** os dígitos (`6 1 9 8 7 …`, ofuscação
      deliberada); ou
    - **contexto:** uma palavra de `phone_context` (`zap`, `whats`, `wpp`, `tel`, `fone`, `celular`,
      `liga`, `contato`, `telefone`, `numero`, `número`) a até 3 tokens. Contexto **não** vale para uma
      sequência com forma de milhar (exclusão acima).
    - Números locais de 8 dígitos (`2–5…`) ou 9 (`9…`) exigem contexto **e** a forma `dddd-dddd`/
      `ddddd-dddd` ou contígua.
  - Resultado esperado — **passam**: `INT_MAX = 2147483647`, `1234567890`, `R$ 1.234.567.890`,
    `numero 25.000.000`, `2^32 = 4294967296`, `1697040000`, `20231018143000`, UUIDs
    (`a456-426614174000` é colado em letra), `18446744073709551616`, `192.168.0.1`, `Lei 8.112/1990`,
    `10.000.000`, `R$ 1.234,56`, `00190.100123/2023-45`, CNPJ, e também `61987654321` **sem** contexto.
    **Recusados**: `(61) 98765-4321`, `61 98765-4321`, `+55 61 987654321`, `6 1 9 8 7 6 5 4 3 2 1`,
    `zap 98765-4321`, `meu whats 61987654321`, CPF válido.
  - Custo aceito: um celular contíguo de 11 dígitos sem nenhuma palavra de contexto passa. Fica para a
    denúncia; recusá-lo derrubaria constantes de programação e números de edital.
- **Email:** `(?<![a-z0-9._%+\-])[a-z0-9._%+\-]+@[a-z0-9\-]+(?:\.[a-z0-9\-]+)*\.(<link_tlds>)(?![a-z0-9\-])`
  sobre `s1` em minúsculas. Ignorado quando cercado por `<…>` (exemplo de protocolo, `RCPT TO:<a@b.c>`)
  ou no formato scp `usuario@host:caminho` (`git@github.com:org/repo.git`). Email ofuscado:
  `<palavra> (arroba|(at)|[at]) <palavra> (ponto|dot) (com|br|net|org)` → contato.
- **Perfis de rede social** [revisão r2-auth #12: falso negativo]: `@[a-z0-9._]{3,30}` (sem domínio
  depois) a até 3 tokens de uma palavra de `social_context` (`insta`, `instagram`, `ig`, `tiktok`,
  `twitter`, `telegram`, `discord`, `face`, `facebook`, `perfil`, `segue`, `me segue`) → contato.
  `meu insta é @fulano.estuda` é recusado; `@Override` e `@param` (sem contexto) passam.
- **Links.** Três formas, com regras diferentes:
  - **com esquema ou `www.`** (`https?://<host>`, `www.<host>`): qualquer TLD de `link_tlds` (lista
    curada: `com net org br info xyz site online app dev link me ly gg tv co io` e segundo nível `*.br`);
  - **host nu** (sem esquema nem `www.`) só para: `*.com.br` e outros segundos níveis `*.br`; `*.com`; e
    os hosts exatos de `bare_hosts` (encurtadores e contato: `bit.ly`, `wa.me`, `t.me`, `youtu.be`,
    `discord.gg`, `linktr.ee`, `t.co`). TLDs `net`, `io`, `me`, `co` e os demais **não** valem como host
    nu [revisão r2-auth #12: `ASP.NET`, `VB.NET`, `Socket.io`, `errei.me ajuda`];
  - **host nu `.com`** exige o TLD em minúsculas no texto **original** e **não** pode ser seguido de
    espaço + letra (a frase continua). Assim `questao.Com certeza` e `errei.com certeza` (falta de espaço
    depois do ponto, comum ao digitar) passam, e `fulano.com`, `fulano.com/x` e `fulano.com.` são
    recusados.
  - TLDs que colidem com extensões de arquivo de TI (`py sh md rs pl js ts cs go`) continuam fora de
    tudo. Host nu não pode vir depois de `@` ou `/`.
  - Host = autoridade sem `userinfo` nem porta; URL com `userinfo` (`https://gov.br@evil.com`) ou
    host não-ASCII/punycode → recusado; `www.` removido.
  - Permitido só se `host == d` ou `host` termina em `"." + d`, para `d` ∈ `gov.br`, `jus.br`,
    `leg.br`, `cebraspe.org.br` (D9). `gov.br.evil.com` e `evilgov.br` → recusados.
  - Vetores: `bit.ly/x`, `wa.me/5561…`, `fulano.com.br`, `fulano.com`, `www.fulano.net`,
    `https://x.io` → recusados; `ASP.NET`, `VB.NET`, `Socket.io`, `Node.js`, `setup.py`, `README.md`,
    `errei.me ajuda`, `questao.Com certeza`, `errei.com certeza` → passam;
    `planalto.gov.br/…`, `stj.jus.br` → permitidos.
- **CPF de exemplo de livro** (`529.982.247-25`, DV válido) continua **recusado**: não há como
  distinguir um exemplo de um CPF real, e a mensagem pede para reescrever. Fica registrado como falso
  positivo aceito.
- Ordem: PII primeiro; se bater, `INVALID_COMMENT_CONTACT` sem avaliar termos.

### 3.4 Léxico
- Palavra única só para termos **sem uso legítimo em edital ou TI**: insultos, xingamentos sexuais
  explícitos, injúrias raciais, homofóbicas e capacitistas.
- **Fora** (D10): vocabulário jurídico/técnico (`estupro`, `homicídio`, `racismo`, `drogas`,
  `aborto`, `kill`, `abort`, `dump`, `master/slave`) e ambíguos (`cu`, `rola`, `pau`, `pinto`,
  `crl` — Certificate Revocation List, `fdp` — função densidade de probabilidade, `matar` — "matar
  processo", `macaco` — Chaos Monkey, `lixo` — lixo eletrônico). Ficam para a denúncia.
- Ameaças **só como expressão** em `block_phrases`, incluindo as variantes sujeito-verbo-objeto
  [revisão r2-auth #12: `vou matar você` passava]: `vou te matar`, `vou matar voce`, `vou matar vc`,
  `vou matar tu`, `te mato`, `mato voce`, `te matar`, `vou te pegar`, `vou te bater`, `vou bater em
  voce`, `voce vai morrer`, `vc vai morrer`. Depois da normalização, "você" vira `voce`.
- **Palavras com sentido legítimo fora de `block` e `block_substring`** [revisão r2-auth #12]:
  `arrombado` ("cofre arrombado", furto qualificado), `piranha` (o peixe) e `bicha` (verme). Entram só
  como expressões ofensivas inequívocas em `block_phrases` (por exemplo `seu arrombado`, `sua piranha`).
  `bicha` fica de fora, porque mesmo as expressões curtas são ambíguas; os casos homofóbicos ficam para
  a denúncia. O scan do acervo (§3.5) deve pegar `arrombado`; se pegar, isso confirma a regra.
- Dono da lista: mantenedor; revisão a cada onda de denúncias (D13); mudança = nova `version`.

### 3.5 Scan do acervo (script separado, não Jest)
- `scripts/studies/scan_comment_filter_corpus.ts` (mesmo runner dos outros `.ts` de
  `scripts/studies`; conferir na implementação): lê `supabase/study-content/**` (no repo) e,
  opcionalmente, as revisões publicadas do banco local (`BEGIN READ ONLY`). Imprime contagem por
  termo, expressão, substring e detector de PII, e sai ≠0 se houver acerto.
- Base local hoje: **20.779 revisões de questão + 984 de teoria** [comando]. Resultados do revisor
  com a v1: regex de telefone/CPF pegava 2 documentos (`18446744073709551616`); `matar` aparecia 3
  vezes [rev. UX#8, UX#10]. **Os números da v2 são registrados no PR e neste plano antes de
  implementar a UI** (zero acertos é condição necessária, não suficiente — o acervo não tem URLs nem
  `@`).
- Modo `--comments` (somente leitura): lista ids de comentários `visible` que passariam a bater com
  uma lista nova, para o moderador decidir. Não há ocultação retroativa automática.

### 3.6 O que acontece quando bate
- Recusa sem gravar nada: `INVALID_COMMENT_TERMS` ou `INVALID_COMMENT_CONTACT` (400). O app mostra a
  mensagem **no campo** (§6.4) e mantém o texto:
  - termos: "Seu comentário tem palavras que não são permitidas nas Regras da comunidade.
    Reescreva sem ofensas.";
  - contato/link: "Para proteger você, comentários não podem ter email, telefone, CPF ou links fora
    de sites oficiais (gov.br, jus.br, leg.br, cebraspe.org.br)."
  - O termo encontrado não é repetido.
- Cliente roda o mesmo filtro ao tocar "Enviar" (tabelas geradas, D14); servidor sempre decide.

## 4. Apagar o próprio comentário

[inferido/proposta]
- `POST /studies/comments/:id/delete`, só o autor, sem `commentsGate`.
  1. `run(autor)`; `SELECT user_id, status FROM study.comments WHERE id=$1 FOR UPDATE` (serializa com
     `moderate`, auto-`held` e suspensão);
  2. outro autor ou inexistente → `NOT_FOUND`; já `deleted_by_author` → `{accepted:true,
     replayed:true}`;
  3. `UPDATE study.comments SET status='deleted_by_author', deleted_at=clock_timestamp(),
     body='[removido pelo autor]', request_hash='deleted' WHERE id=$1` (D8);
  4. `comment_moderations(source='author', actor_id=autor, status='deleted_by_author')`.
- **Replay do `event_id` de criação** depois de apagar: se a linha é do chamador e está
  `deleted_by_author`, responde `{replayed:true}` **sem comparar hash** (não há mais o que comparar —
  e o sentinela fecha o oráculo de igualdade sobre o texto). Outro usuário → `EVENT_CONFLICT`, como
  hoje.
- Respostas de terceiros sob um comentário apagado continuam visíveis; respostas novas a ele →
  `INVALID_REPLY_PARENT`. Curtidas e denúncias continuam ligadas por FK.
- `moderate()` passa a fazer `UPDATE … WHERE id=$1 AND status<>'deleted_by_author' RETURNING id`;
  0 linhas → existe? `COMMENT_ALREADY_DELETED` (409 por `/ALREADY/`) : `NOT_FOUND`. Sem 503 por
  corrida.
- As rotas de moderação de `admin-router.ts` (linhas 36–37) **saem**: o painel passa a usar o router
  da comunidade, e não deve existir um segundo caminho com outro mapeamento de erro.
- **Guarda no banco** (§7): trigger `BEFORE UPDATE OR DELETE` com `study._comment_update_guard()`,
  **SECURITY DEFINER, dono `postgres`, `search_path=''`**, para a 0023 poder estendê-la (D7):
  - nega `DELETE` (a 0023 abre exceção só sob `erasure_grants`);
  - nega mudança em `id`, `user_id`, `subject_id`, `item_id`, `revision_id`, `parent_id`, `spoiler`,
    `created_at`, `filter_version` (a 0023 abre `parent_id → NULL` só sob grant);
  - `deleted_by_author` é definitivo;
  - `body`, `request_hash` e `deleted_at` só mudam na transição para `deleted_by_author`, e só para
    os valores sentinela;
  - erro `IMMUTABLE: comments`, ERRCODE `55000`.

## 5. Denúncia e resposta em até 24 horas

### 5.1 App
- Depois de denunciar (`abuse`/`spam`/`other`): o comentário **some na hora** (D3) e aparece o
  SnackBar "Denúncia enviada. A moderação analisa em até 24 horas." com a ação "Bloquear autor".
  Para `spoiler`/`factual`, o comentário fica e o SnackBar é "Obrigado. A moderação vai revisar."
- O próprio comentário não mostra "Denunciar"; o servidor recusa (`INVALID_OWN_COMMENT_TARGET`).

### 5.2 Servidor (`react(..., report=true)`)
```sql
-- dentro de run(denunciante); travas: advisory do denunciante → linha do comentário
SELECT user_id, status FROM study.comments
 WHERE id=$1 AND subject_id=$2 AND item_id=$3 FOR UPDATE;      -- serializa denunciantes distintos
-- exige status='visible' e passar o predicado de §2.3 (senão NOT_FOUND); user_id<>$4 (senão INVALID_OWN_COMMENT_TARGET)
INSERT INTO study.comment_reports(comment_id,user_id,reason) VALUES ($1,$4,$5)
ON CONFLICT (comment_id,user_id) DO UPDATE
   SET reason=EXCLUDED.reason, created_at=clock_timestamp()
 WHERE array_position(ARRAY['spoiler','factual','other','spam','abuse'], EXCLUDED.reason)
     > array_position(ARRAY['spoiler','factual','other','spam','abuse'], study.comment_reports.reason);
WITH last AS (
  SELECT max(created_at) t FROM study.comment_moderations
   WHERE comment_id=$1 AND source IN ('moderator','suspension'))
SELECT count(*) FILTER (WHERE r.reason='abuse') AS abuse,
       count(*) FILTER (WHERE r.reason IN ('abuse','spam','other')) AS serious
  FROM study.comment_reports r, last
 WHERE r.comment_id=$1 AND r.user_id<>$6 /* autor: exclui autodenúncias legadas */
   AND (last.t IS NULL OR r.created_at>last.t)
   AND NOT EXISTS (SELECT 1 FROM study.comment_suspensions s
                    WHERE s.user_id=r.user_id AND s.lifted_at IS NULL);
-- se abuse>=1 OR serious>=3:
UPDATE study.comments SET status='held' WHERE id=$1 AND status='visible' RETURNING id;
-- só se voltou linha:
INSERT INTO study.comment_moderations(comment_id,actor_id,status,source) VALUES ($1,NULL,'held','auto_reports');
```
- Como a linha do comentário está travada, B e C não contam "2" ao mesmo tempo; o `UPDATE … WHERE
  status='visible' RETURNING` evita `held` e registro em dobro.
- Constantes (`N_SERIOUS=3`, `N_ABUSE=1`, versão dos termos) em TS, não no banco.
- `held` some para todos menos o autor, que vê o selo "Em análise pela moderação"; `hidden` aparece
  para o autor como "Ocultado pela moderação" (`status` só vem nos próprios comentários).

### 5.3 Fila (`GET /studies/moderation/reports?state=pending|all`)
- `last_decision(m)` = última `comment_moderations` com `source IN ('moderator','suspension')`.
- **Pendente** = `m.status='held'` **ou** existe denúncia (qualquer motivo, de não-autor) **ou**
  bloqueio com `source_comment_id=m.id` com `created_at > last_decision`. `auto_reports` e `author`
  não contam como decisão — um `held` automático continua pendente até um humano decidir.
- Por item: `id`, `body`, `status`, `subject_id`, `item_id`, `created_at`, contagem por motivo,
  `blocks`, `reporters_suspended`, `oldest_pending_at`, `age_hours`.
- Ordem: `held` primeiro, depois `oldest_pending_at` mais antigo.
- Ações: "Manter visível" (`visible`; um `held` volta a `visible` e as denúncias anteriores deixam de
  contar), "Ocultar" (`hidden`), "Suspender autor" (§2.6).

### 5.4 Painel `/admin/estudos` (aba "Moderação")
1. `studyModeration()` nova em `studies-admin.service.ts`, chamando `/studies/moderation/*` (router
   da comunidade; não depende de `STUDY_ADMIN_ENABLED`).
2. Motivos, bloqueios, idade em horas e selo **"> 24 h"** em vermelho.
3. Contador de pendentes e de `held` no topo; lista de suspensões ativas com "Encerrar".

### 5.5 Alerta Telegram (fase 1, D5)
- `backend/src/services/studies/moderation-alert.ts`: `notifyModeration(event)` chamada **depois do
  COMMIT** (fora de `run`), fire-and-forget com timeout de 3 s, sem retry.
- Dispara quando: um comentário entra em `held` (automático) — o que inclui a primeira `abuse`
  válida — ou quando chega uma denúncia `abuse` válida num comentário que já estava `held`/`hidden`
  e ainda não tinha `abuse` desde a última decisão.
- `POST https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/sendMessage` com `chat_id` e texto:
  "NoFluxo Estudos — comentário <uuid> em análise (abuse). Pendentes: X · Em análise: Y. Fila:
  https://no-fluxo.crianex.com/admin/estudos". **Nunca** texto do comentário, ids de usuário, motivo
  livre ou email.
- Throttle em memória: no máximo 1 mensagem a cada 30 s; eventos suprimidos entram como contagem na
  próxima.
- **Resumo de 12 horas para qualquer pendência** [revisão r2-auth #14]. O alerta imediato cobre `abuse`
  e `held`, mas uma denúncia `spam`/`other` isolada ou um bloqueio nunca alertavam, e nos fins de semana
  dependeriam de alguém abrir a fila. O job `moderation-housekeeping` da API de estudos roda **a cada
  hora** (`setInterval`, com `pg_try_advisory_lock(hashtextextended('moderation-housekeeping',812041))`
  para não rodar em dois pods ao mesmo tempo):
  - conta os itens pendentes (§5.3) com `oldest_pending_at < now() - 12 h`;
  - se houver algum e o último resumo tiver sido enviado há mais de 12 h, envia: "NoFluxo Estudos —
    pendentes há mais de 12 h: X (mais antigo: Y h). Fila: https://no-fluxo.crianex.com/admin/estudos".
    Só contagens, sem ids nem texto;
  - a hora do último resumo fica em memória. Depois de um reinício, o primeiro ciclo pode repetir um
    resumo; um alerta duplicado é inofensivo, e isso evita mexer no SQL da 0022 já testado;
  - o mesmo job faz a purga do contador de bloqueios (§8.4).
  - Com isso, um item fica no máximo ~13 h sem alerta, antes do prazo de 24 h.
- Sem `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_ID`: no-op com um aviso no boot. O token fica só no `.env`
  (fora do git); `backend/.env.example` ganha as duas chaves **vazias**. Logs de erro nunca imprimem
  a URL (contém o token).
- Pré-requisito de produção: egress HTTPS da API de estudos para `api.telegram.org` (plano de
  deploy). O domínio do link exige verificação de deploy (CLAUDE.md).

### 5.6 Pré-requisitos para a moderação funcionar em produção
Todos entram no checklist de envio (§8) e são coordenados com
`plans/2026-10-18_estudos-api-deploy-separado.md`:
1. **Superadmin:** a role dedicada da API não lê `public.admins`. Padrão adotado (mantenedor pode
   vetar): `GRANT SELECT (auth_id, role) ON public.admins TO <role da API de estudos>` na migração que
   cria a role (BLOCKER-02). Alternativa: `study.moderators`.
2. `PUBLIC_STUDIES_API_URL` como build ARG de `k8s.frontend-svelte.Dockerfile` e em `deploy.yml`.
3. `https://no-fluxo.crianex.com` na allowlist de CORS da API de estudos (`buildCorsOptions`).
4. Egress para `api.telegram.org`; bot criado e `TELEGRAM_*` no secret do pod.
5. Teste em produção: denúncia `abuse` com a conta demo → mensagem no Telegram → item no painel.

Sem 1–3 a promessa de 24 horas fica só no email e no Telegram. Como os comentários dependem da mesma
API, nada disso é independente do lançamento do app.

## 6. App (Flutter)

### 6.1 Menu e diálogos
- "⋯" por comentário: `IconButton`, `symbol(context, CupertinoIcons.ellipsis, Icons.more_vert)`,
  tooltip **"Mais ações do comentário"**. iOS: `showCupertinoModalPopup` + `CupertinoActionSheet`
  com `cancelButton: Cancelar`; Android: `showModalBottomSheet`.
  - Próprio: "Apagar comentário" (destrutivo).
  - Alheio: "Denunciar…", "Bloquear autor" (destrutivo).
  - `Curtir` e `Responder` continuam botões; `Denunciar` sai do Wrap.
- **Motivos da denúncia** também em `CupertinoActionSheet` no iOS (hoje é `ListView` Material), com
  a última ação "Escrever para a moderação" (`mailto:contato@crianex.com` com assunto "Denúncia de
  comentário" e o id do comentário no corpo).
- Confirmações com `showAdaptiveDialog` + `AlertDialog.adaptive`: iOS
  `CupertinoDialogAction(isDestructiveAction: true)`; Android `FilledButton` com
  `colorScheme.error`/`onError` (o precedente `finish()` usa `FilledButton` simples).
  - Apagar: "Apagar comentário? Ele some para todos e não pode ser recuperado. Respostas de outras
    pessoas continuam visíveis." [Cancelar] [Apagar]
  - Bloquear: "Bloquear este autor? Você deixa de ver os comentários e respostas dele em todo o app.
    Ele não é avisado. Você pode desbloquear em Conta → Autores bloqueados." [Cancelar] [Bloquear]
- Depois: invalida cache (§6.5), recarrega e SnackBar ("Comentário apagado." / "Autor bloqueado.",
  com "Desfazer" só no bloqueio). Reduzir Movimento (`MediaQuery.disableAnimationsOf`): sem animação;
  senão `AnimatedSize` curto.
- Cards continuam `Card` nesta mudança (restilizar para `StudyPanel` fica fora de escopo).

### 6.2 Estados vazios
- "Ainda não há comentários aqui. Seja o primeiro a comentar."
- `hidden_by_you`: "Alguns comentários estão ocultos porque você bloqueou o autor ou denunciou o
  comentário."
- Bloqueados vazio: "Você não bloqueou ninguém."

### 6.3 Regras da comunidade (aceite ao **abrir** os comentários)
- `GET .../comments` devolve `terms_required` e `terms_version`; com `terms_required=true` devolve
  `items: []`. O app mostra o sheet adaptativo **antes** da lista:
  > **Regras dos comentários**
  > Para ver e escrever comentários, você concorda com as Regras da comunidade do NoFluxo dos Estudos:
  > • Não há tolerância para conteúdo ofensivo, discriminatório, sexual, violento, ameaças,
  > assédio, spam ou dados pessoais seus ou de outras pessoas.
  > • Comentários que violem as regras são removidos, e quem os escreve perde o acesso aos
  > comentários.
  > • Você pode denunciar comentários e bloquear autores. A moderação analisa denúncias em até 24
  > horas.
  > [Ler as regras] [Cancelar] [Concordo]
- "Concordo" → `POST /studies/community/terms {version}` → invalida cache → recarrega. "Cancelar"
  fecha a tela de comentários.
- `POST .../comments` continua recusando com `COMMENT_TERMS_REQUIRED` (409) como reforço; o app abre o
  mesmo sheet e, ao concordar, reenvia com o mesmo `event_id`. Esse fluxo roda **fora** da guarda
  `busy` de `run()` (reestruturar `run()`).
- Aceite no servidor, por conta e versão. `COMMUNITY_TERMS_VERSION` em TS; teste Jest confere que a
  página `/estudos/regras` mostra a mesma versão.

### 6.4 Erros (pré-mapeamento em `CommentsScreen`, antes de `friendlyError` e de `transient`)
| Código | Status | Onde | Texto |
|---|---|---|---|
| `INVALID_COMMENT_TERMS` / `INVALID_COMMENT_CONTACT` | 400 | campo | §3.6 |
| `COMMENT_RATE_LIMIT` | 429 | campo | "Você atingiu o limite de 50 comentários por dia. Tente amanhã." |
| `COMMENT_SUSPENDED` | 403 | campo | "Sua conta não pode comentar no momento. Fale com contato@crianex.com." |
| `COMMENT_TERMS_REQUIRED` | 409 | sheet | §6.3 |
| `INVALID_REPLY_PARENT` | 400 | campo | "Esse comentário não aceita mais respostas." |
| `INVALID_OWN_COMMENT_TARGET` | 400 | SnackBar | "Não é possível denunciar ou bloquear o próprio comentário." |
| `BLOCK_QUOTA_REACHED` | 409 | SnackBar | "Você atingiu o limite de 20 bloqueios por dia. Tente amanhã." |
| `BLOCK_LIMIT_REACHED` | 409 | SnackBar | "Você já bloqueou 500 autores. Desbloqueie alguém em Conta → Autores bloqueados." |
| `COMMENT_ALREADY_DELETED` | 409 | SnackBar | "Este comentário já foi apagado." |
| `NOT_FOUND` (bloquear/denunciar/apagar) | 404 | SnackBar + recarregar | "Este comentário não está mais disponível." |
| `COMMENT_BUSY` | 503 | SnackBar | "Tente de novo em instantes." (trava ocupada por uma exclusão de conta concorrente, §9) |

- Mensagens "no campo" usam `InputDecoration.errorText` do `comment-text` e
  `SemanticsService.announce(msg, TextDirection.ltr)`. `Notice(error:true)` ganha
  `Semantics(liveRegion: true)`.
- No router: mapa explícito **antes** das regex — `COMMENT_SUSPENDED`→403,
  `BLOCK_LIMIT_REACHED`→409, `BLOCK_QUOTA_REACHED`→409, `SUSPENSION_ALREADY_ACTIVE`→409,
  `COMMENT_BUSY`→503. O serviço converte 23503 em alvo `study.comments` para `NOT_FOUND` e 55P03 para
  `COMMENT_BUSY` (§9).

### 6.5 Cache local
- `Store.evictComments(owner)`: `DELETE FROM cache WHERE owner=? AND key LIKE 'subjects/%/comments%'`.
- Chamado depois de bloquear, desbloquear, denunciar, apagar e aceitar os termos, **antes** do
  recarregamento. Se o recarregamento falhar, não há cópia para o fallback de
  `StudyController.get` → o erro aparece em vez dos comentários do bloqueado.
- `get(path, {persist:false})` para `community/blocks*` (não grava trecho no aparelho).

### 6.6 Conta
- Nova seção **"Comunidade"**: `StudyTile` "Autores bloqueados" → `/blocked`
  (`BlockedAuthorsScreen` em `community.dart`) e `_LinkTile` "Regras da comunidade"
  (`StudyLinks.rules`).
- Em "Ajuda e privacidade": tile **"Fale conosco"** → `mailto:contato@crianex.com` (contato dentro do
  app).

### 6.7 Telemetria
`_section`: `community/`→`comments` e `comments/<id>/`→`comments`. Sem seção nova. Recusa do filtro
conta como `unexpected` (não guarda texto).

## 7. Migração `202610120022_study_comment_safety.sql`

[nomes de constraints confirmados por consulta; **este SQL compila em PG 15.8 exatamente como está**,
sobre `prodlike_fixture.sql` + o bundle 8ce1; `verify_chain('full')` continua ok; trigger
`study_comments_guard` com `prosecdef=t` e dono `postgres` (revisão r2-sql, "Verified resolved":
executado; cópia em `scratchpad/rev2/202610120022_study_comment_safety.sql`)]
```sql
BEGIN;
-- 1. comments
ALTER TABLE study.comments
  DROP CONSTRAINT comments_status_check,
  ADD CONSTRAINT comments_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN filter_version text CHECK (filter_version IS NULL OR length(filter_version) BETWEEN 1 AND 40),
  ADD CONSTRAINT comments_deleted_consistent CHECK ((status='deleted_by_author') = (deleted_at IS NOT NULL));
-- 2. moderations: origem explícita; default só para preencher as linhas antigas
ALTER TABLE study.comment_moderations
  DROP CONSTRAINT comment_moderations_status_check,
  ADD CONSTRAINT comment_moderations_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN source text NOT NULL DEFAULT 'moderator',
  ADD CONSTRAINT comment_moderations_source_check CHECK (source IN ('moderator','auto_reports','author','suspension')),
  ALTER COLUMN actor_id DROP NOT NULL,
  ADD CONSTRAINT comment_moderations_actor CHECK ((source='auto_reports') = (actor_id IS NULL));
ALTER TABLE study.comment_moderations ALTER COLUMN source DROP DEFAULT;
-- 3. bloqueios
CREATE TABLE study.comment_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES auth.users(id),
  blocked_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT comment_blocks_pair UNIQUE (blocker_id, blocked_id),
  CONSTRAINT comment_blocks_not_self CHECK (blocker_id <> blocked_id));
CREATE INDEX study_comment_blocks_blocked ON study.comment_blocks(blocked_id);
CREATE INDEX study_comment_blocks_source ON study.comment_blocks(source_comment_id, created_at)
  WHERE source_comment_id IS NOT NULL;
CREATE TABLE study.comment_block_actions (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  day date NOT NULL,
  actions int NOT NULL CHECK (actions BETWEEN 1 AND 20),
  PRIMARY KEY (user_id, day));
-- 4. suspensões
CREATE TABLE study.comment_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lifted_at timestamptz, lifted_by uuid REFERENCES auth.users(id),
  CONSTRAINT comment_suspensions_lift CHECK ((lifted_at IS NULL) = (lifted_by IS NULL)));
CREATE UNIQUE INDEX study_comment_suspensions_active ON study.comment_suspensions(user_id) WHERE lifted_at IS NULL;
-- 5. aceite das regras
CREATE TABLE study.community_terms_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, version));
-- 6. índices da fila (a 0023 NÃO recria índice em comment_moderations(comment_id))
CREATE INDEX study_comment_reports_comment_created ON study.comment_reports(comment_id, created_at);
CREATE INDEX study_comment_moderations_comment ON study.comment_moderations(comment_id, created_at DESC);
-- 7. guarda (SECURITY DEFINER para a 0023 poder ler erasure_grants)
CREATE FUNCTION study._comment_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id OR NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.revision_id IS DISTINCT FROM OLD.revision_id OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.spoiler IS DISTINCT FROM OLD.spoiler OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.filter_version IS DISTINCT FROM OLD.filter_version
     OR OLD.status = 'deleted_by_author' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'deleted_by_author' THEN
    IF NEW.body <> '[removido pelo autor]' OR NEW.request_hash <> 'deleted' OR NEW.deleted_at IS NULL THEN
      RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.body IS DISTINCT FROM OLD.body OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
        OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$fn$;
ALTER FUNCTION study._comment_update_guard() OWNER TO postgres;
CREATE TRIGGER study_comments_guard BEFORE UPDATE OR DELETE ON study.comments
  FOR EACH ROW EXECUTE FUNCTION study._comment_update_guard();
-- 8. RLS e grants: padrão 0015 até existir a role de BLOCKER-PROD-STUDY-02 (explícito, tabela por tabela)
ALTER TABLE study.comment_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_block_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.community_terms_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.comment_blocks, study.comment_block_actions, study.comment_suspensions,
  study.community_terms_acceptances FROM PUBLIC, anon, authenticated;
GRANT ALL ON study.comment_blocks, study.comment_block_actions, study.comment_suspensions,
  study.community_terms_acceptances TO service_role;
-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
```
- Nenhuma linha interna é `END;` isolado (regra de `Migration._strip`). Grants: a role dedicada de
  BLOCKER-02 recebe os mesmos grants das tabelas antigas quando for criada; até lá, teste sob `SET
  ROLE service_role` (§8) prova que o SQL novo funciona sem `postgres`/bypassrls.
- **7 FKs novas para `auth.users`** e ACCESS EXCLUSIVE em `comments`/`comment_moderations`. Com o
  `lock_timeout` de 3 s do bundle, o apply pode falhar se `auth.users` estiver ocupado; **repetir é
  seguro** (transação única). Anotar no runbook.

### 7.1 Bundle, adopt e ensaio

**Bundle: cada PR regenera** [revisão r2-sql #8]. A v2 dizia "quem mesclar por último regenera", o que
está errado: o passo 0 do `scratch_checks` roda `--check` e falha com qualquer divergência entre fontes e
bundle.
- A ordem é fixa: **0022 (este plano) antes da 0023**. A 0023 faz `CREATE OR REPLACE` do guard daqui,
  referencia as tabelas daqui, e o ledger exige a 0022 como predecessora.
- O PR da 0022 roda `python scripts/studies/build_prod_apply.py --prune-stale`, que gera o bundle de 22
  versões e **apaga** `supabase/prod-apply/study_chain_8ce1edc072ac.psql`.
- O PR da 0023 roda de novo e apaga o bundle da 0022.
- **Cada remoção pede o OK explícito do mantenedor**, nas duas vezes (regra global de não remover
  arquivos; §11 Q3).

**Adopt: um só desenho para os dois planos (este é o dono)** [revisão r2-sql #2, #3]. Hoje uma stack
recriada pelo CLI (0001–0021, sem ledger) é adotável pelo caso B. Depois da 0022 ela teria 0001–0022, e
depois da 0023, 0001–0023. Sem mudança, as duas cairiam em `STUDY_UNSUPPORTED_LOCAL_HISTORY` [lido:
`handle_existing_chain`, `adopt_block`]. O plano de exclusão retirou o seu "caso C" e só contribui a
sonda e os objetos da 0023.
- **`build_prod_apply.py adopt_block`:** aceita `hist` = **qualquer prefixo das fontes com comprimento ≥
  caso B** (0001–0021, 0001–0022, 0001–0023…). Grava no ledger exatamente o prefixo; os blocos de arquivo
  aplicam o resto.
- **`ADOPT_PROBES`**, um dicionário por versão > 0021. O build **falha** se uma versão > 0021 não tiver
  sonda:
  - `"202610120022"`: `to_regclass('study.comment_blocks') IS NOT NULL AND
    to_regclass('study.comment_block_actions') IS NOT NULL AND
    to_regprocedure('study._comment_update_guard()') IS NOT NULL`;
  - `"202610120023"` (contribuição do plano de exclusão): `to_regclass('study.erasure_grants') IS NOT NULL
    AND to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NOT NULL AND
    to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NOT NULL`.
  - O adopt aplica as sondas de todas as versões do prefixo, depois `verify_chain('full')`, depois grava.
- **`VERIFY_CHAIN`: checagens novas só se o objeto existir.** O `adopt_block` roda `verify_chain('full')`
  num prefixo **antes** de os blocos de arquivo aplicarem o resto. Uma checagem que exija a existência de
  um objeto de uma versão posterior quebra o adopt. O revisor rodou isso: com as funções da 0023 na lista
  "maintainer-only", que emite `function_missing`, um banco 0001–0021 falhou com
  `STUDY_VERIFY_CHAIN_FAILED … function_missing:study.apagar_dados_da_conta(uuid), …` [revisão r2-sql #2:
  executado]. Regra:
  - toda checagem nova (desta migração ou da 0023) é da forma "**se existe**, então tem a propriedade":
    `_comment_update_guard` com `prosecdef`; funções só-`postgres` não executáveis por `service_role`;
    tabelas novas com RLS (a checagem de RLS já é genérica e passa num prefixo);
  - as três funções maintainer-only que já existem continuam exigindo existência, como hoje.
- **Existência só no `completeness()`.** Ele roda depois de todos os blocos de arquivo. Ganha um bloco
  gerado a partir de `REQUIRED_OBJECTS[versão]` para as versões presentes nas fontes. Para a 0022:
  `comment_blocks`, `comment_block_actions`, `comment_suspensions`, `community_terms_acceptances`,
  `_comment_update_guard()` e o trigger `study_comments_guard`. A 0023 acrescenta os dela. Falta →
  `STUDY_CHAIN_INCOMPLETE (missing …)`.
- **`local_database.py handle_existing_chain`:** mesma regra de prefixo para emitir
  `STUDY_USE_ADOPT_BUNDLE`; atualizar `UNSUPPORTED_MESSAGE` ("0001-0018 ou um prefixo das fontes a
  partir de 0001-0021").
- **Testes:**
  - `test_ledger_bootstrap.py`: 0001–0022 sem ledger → adopt; 0001–0021 continua; 0001–0020 →
    unsupported;
  - `test_build_prod_apply.py`: adopt de prefixo 0022 grava 22 linhas; versão sem sonda falha o build; o
    `VERIFY_CHAIN` gerado não exige a existência de nenhum objeto de versão > 0021;
  - **adopt contra o bundle final**, no `rehearse_pg15.sh` (PG 15.8): um scratch 0001–0021 sem ledger e
    outro 0001–0022 sem ledger, ambos adotados pelo bundle **final** (o de 22 versões neste PR; o de 23
    no PR da exclusão), terminando com o ledger completo e `verify_chain('full')` ok.

**Contagens e tuplas.**
- `scripts/studies/ci/scratch_checks.sh:79,95`: `"21"` → `"22"` nesta mudança; a 0023 leva a `"23"`.
- `test_build_prod_apply.py`: tupla do REVOKE final passa a `0020, 0021, 0022` (a 0023 acrescenta a
  sua).
- PRODUCAO-CONTEUDO §§1–4 e §7: "21 migrações" → 22 (23 depois da exclusão); nota de lock_timeout.

**Ensaio e bancos.**
- Ensaio: `rehearse_pg15.sh` (PG 15.8) com a cadeia completa e `verify_chain('full')` verde. O revisor
  já compilou esta 0022 em PG 15.8 como está: `verify_chain('full')` continua ok e `Migration._strip`
  aceita o arquivo [revisão r2-sql: executado].
- Local: fazer o adopt pendente (§7 do runbook; o banco local está em 0018 sem ledger [comando]) e
  depois `-v local_mode=ledgered` aplica 0019–0022.
- **Nota de runbook: a 0022 quebra o `moderate()` atual até o código desta mudança chegar** [revisão
  r2-sql #12]. `community.ts:34` faz `INSERT INTO study.comment_moderations(comment_id,actor_id,status)`
  sem `source` [lido]. A 0022 torna `source` NOT NULL sem default, então esse INSERT dá 23502. Código e
  migração saem juntos, então em produção não há janela. Mas o banco local é compartilhado por várias
  worktrees: depois de migrar o banco local para 0022, as worktrees que ainda tiverem o `community.ts`
  antigo quebram ao moderar. Regra: mesclar o código desta mudança nessas worktrees **antes** de migrar o
  banco local, ou avisar que a moderação local fica quebrada até lá.
- Produção: o schema `study` ainda não existe lá; sem migração de dados.

## 8. API, cliente, testes e documentação

### 8.1 Endpoints (todos em `createCommunityRouter`, autenticados, `Cache-Control: private, no-store`)
| Método e caminho | Serviço | Mudança / erros novos (status) |
|---|---|---|
| `GET /subjects/:s/content/:i/comments` | `comments` | predicado §2.3; `status` nos próprios; `hidden_by_you`; `terms_required`, `terms_version` |
| `POST /subjects/:s/content/:i/comments` | `comment` | aceite, suspensão, filtro, `filter_version`; replay de apagado; `COMMENT_TERMS_REQUIRED` 409, `COMMENT_SUSPENDED` 403*, `INVALID_COMMENT_TERMS`/`INVALID_COMMENT_CONTACT` 400 |
| `POST /subjects/:s/content/:i/comments/:id/report` | `react` | §5.2; `INVALID_OWN_COMMENT_TARGET` 400, `NOT_FOUND`; alerta pós-commit |
| `POST /subjects/:s/content/:i/comments/:id/block` | `block` | §2.2; `INVALID_OWN_COMMENT_TARGET` 400, `BLOCK_QUOTA_REACHED` 409*, `BLOCK_LIMIT_REACHED` 409*, `NOT_FOUND` |
| `POST /comments/:id/delete` | `deleteOwn` | §4; `NOT_FOUND` |
| `GET /community/blocks[?reveal=true]` / `POST /community/blocks/:id/unblock` | `blocks` / `unblock` | — |
| `GET /community/terms` / `POST /community/terms` | `terms` / `acceptTerms` | `INVALID_REQUEST` (versão diferente da vigente) |
| `GET /moderation/reports?state=pending\|all` | `reports` | §5.3 |
| `POST /moderation/:id` | `moderate` | `COMMENT_ALREADY_DELETED` 409 |
| `POST /moderation/:id/suspend-author` | `suspend` | `SUSPENSION_ALREADY_ACTIVE` 409*, `SUPERADMIN_REQUIRED` 403 |
| `GET /moderation/suspensions` / `POST /moderation/suspensions/:id/lift` | `suspensions` / `lift` | `SUPERADMIN_REQUIRED` 403 |

\* mapa explícito no router (as regex dariam 503). Rotas de moderação de `admin-router.ts` removidas.
Sem colisão com `learner-router.ts` [rev. DS-verificados].

### 8.2 Cliente e arquivos
Backend: `community.ts`, `community-router.ts`, `admin-router.ts` (remoção), `comment-filter.ts`,
`comment-filter.pt-BR.json`, `comment-filter.vectors.json`, `moderation-alert.ts`, `.env.example`.
Flutter: `community.dart` (menu, sheets, aceite, erros, estados vazios, `BlockedAuthorsScreen`),
`main.dart` (`/blocked`), `screens.dart` (seção Comunidade, Fale conosco), `common.dart`
(`Notice` liveRegion), `controller.dart` (`persist`, `_section`), `store.dart` (`evictComments`),
`comment_filter.dart` + `.g.dart` (com as tabelas NFKC/NFKD geradas; sem dependência nova), `links.dart`
(`rules`). Frontend: `estudos/regras/+page.svelte`, `authGuard.ts` (+ teste), `lib/config/routes.ts`,
`static/sitemap.xml`, `estudos/suporte`, `estudos/privacidade`, `admin/estudos/+page.svelte`,
`studies-admin.service.ts`. Scripts: `generate_comment_filter_dart.py`,
`scan_comment_filter_corpus.ts`, `build_prod_apply.py`, `local_database.py`, `ci/scratch_checks.sh`.
CI: `pipelineCI.yml` (filtros e `--check`). Deploy (coordenado): `k8s.frontend-svelte.Dockerfile`,
`deploy.yml`, CORS da API.

### 8.3 Testes
**Testes existentes que quebram e mudam** [rev. DS#10; lido]:
- `studies-community.test.ts:11` denuncia o próprio comentário (`react(user, …first.id,
  {reason:'factual'}, true)`) → passa a usar outro usuário; a autodenúncia vira caso de
  `INVALID_OWN_COMMENT_TARGET`.
- O mesmo teste afirma que o autor não vê o próprio comentário ocultado → passa a ver com
  `status:'hidden'`.
- Testes que usem `/studies/admin/moderation/*` (conferir `grep` na implementação).
- `test_0020_and_0021_end_with_the_blanket_revoke` (tupla), `scratch_checks.sh` (contagem),
  `test_ledger_bootstrap.py` (mensagem de unsupported).

**Jest unitário** (`studies-comment-filter.test.ts`): consome `comment-filter.vectors.json`
(normalização passo a passo: NFKC, Cf, confusáveis, acentos, leet, colapso 2+, letras separadas,
`put@`, zero-width, cirílico); falsos positivos fixos (`circuito`, `cuidado`, `paulista`, `Cu`,
`estupro`, `homicídio`, `kill -9`, `matar processo`, `CRL`, `fdp da normal`, `Chaos Monkey`,
`lixo eletrônico`, `setup.py`, `README.md`, `git@github.com:org/repo.git`, `RCPT TO:<a@b.c>`,
`2^32 = 4294967296`, epoch, UUID, 2^64, IP, leis, valores, processos, CNPJ); verdadeiros (telefones
com/sem DDD com contexto, espaçados, CPF válido, email, email ofuscado, `bit.ly/x`, `fulano.com.br`,
`gov.br.evil.com`, `evilgov.br`, `https://gov.br@evil.com`); permitidos (`www.planalto.gov.br/…`,
`stj.jus.br`, `cebraspe.org.br`); router (mapa explícito e regex); alerta Telegram (payload sem
texto/ids de usuário, no-op sem env, throttle, chamado só depois do COMMIT, URL não logada);
versão dos termos = página de regras. **Vetores novos da v3:** pontuação de borda (`porra!`,
`Que porra!`, `seu idiota!!!`, `p0rr@!`, com `put@`/`idiot@` ainda recusados); U+3164 e os outros
preenchedores; PII (`INT_MAX = 2147483647`, `1234567890`, `R$ 1.234.567.890`, `numero 25.000.000`
passam; `61 98765-4321`, `meu whats 61987654321` recusados); links (`ASP.NET`, `VB.NET`, `Socket.io`,
`errei.me ajuda`, `questao.Com certeza`, `errei.com certeza` passam; `fulano.com`, `wa.me/…`,
`www.x.net` recusados); `@handle` com e sem contexto; ameaças SVO; `cofre arrombado` e `piranha` (o
peixe) passam. **Job de manutenção:** resumo de 12 h só com pendência antiga, sem texto/ids, no máximo um
a cada 12 h; purga do contador de bloqueios; `pg_try_advisory_lock` impede dois pods.

**Jest de integração** (`studies-community.test.ts`, `STUDY_INTEGRATION=1`):
- bloqueio: oculta autor em comentários e respostas e na paginação com timestamps iguais; resposta
  sem `blocked_id` e sem id; replay pelo mesmo comentário; `NOT_FOUND` para comentário de autor já
  bloqueado, `held`, `hidden`, apagado ou sem `commentsGate`; cota de 20 (o 21º → 409), desbloquear
  com cota esgotada funciona; limite de 500; `hidden_by_you` na página certa (primeira, meio, última);
  bloqueio aparece como sinal `pending` na fila;
- denúncia: some para o denunciante (abuse/spam/other) e não some (spoiler/factual); upgrade de
  motivo e não-downgrade; 1 `abuse` → `held`; 2 `spam` não, 3 → `held`; autodenúncia legada não
  conta; denunciante suspenso não conta; após "Manter visível", denúncias antigas não re-seguram e
  uma nova `abuse` segura de novo; **corrida**: duas conexões denunciando ao mesmo tempo com
  `serious` = 2 → 3 terminam em exatamente um `held` e uma linha `auto_reports`;
- fila: `held` automático continua `pending`; ordem; contagens por motivo;
- apagar: dono, outro (`NOT_FOUND`), idempotente, texto e `request_hash` trocados, replay do
  `event_id` com outro texto → `replayed:true`; trigger nega DELETE, mudança de `user_id`/`parent_id`,
  volta de `deleted_by_author`; corrida `moderate` × `deleteOwn` → 409, nunca 503;
- suspensão: recusa postar; oculta `visible`/`held`; corrida com `comment()` do alvo (comentário
  concorrente termina oculto ou recusado); lift;
- aceite: GET com `terms_required` e `items: []`; POST recusa sem aceite; por versão;
- contador de bloqueios: `block()` apaga as linhas do próprio chamador com `day` anterior a ontem; o job
  apaga as de todos;
- comentário-alvo apagado por uma exclusão de conta concorrente (simulada com um `DELETE` sob grant numa
  outra conexão): curtir/responder/bloquear devolvem `NOT_FOUND` (ou `COMMENT_BUSY` explícito se a
  trava passar de 5 s), nunca o 503 genérico (§9);
- `all new private ledgers reject direct browser roles` estendido às 4 tabelas novas;
- **sob `SET ROLE service_role`** (pool cujo `connect` executa `SET ROLE service_role`): bloquear,
  desbloquear, denunciar com `held`, apagar, suspender e aceitar funcionam; se alguma tabela antiga
  não tiver grant suficiente, registrar como achado para BLOCKER-02 em vez de alargar grants aqui.

**SQL e Python:** `test_build_prod_apply.py` (tupla, sondas, prefixo), `test_ledger_bootstrap.py`
(prefixo), `--check` verde, `test_migration_chain.py`/`rehearse_pg15.sh` com `verify_chain('full')`.

**Scan do acervo:** `scan_comment_filter_corpus.ts` com saída registrada (não é teste de CI).

**Flutter** (`nofluxo_estudos/test/community_safety_test.dart`, `MockClient`):
- vetores `comment_filter_vectors.g.json` e `--check` do `.g.dart` (tabelas de normalização incluídas);
- menu próprio × alheio; action sheets e diálogos adaptativos (iOS/Android via
  `debugDefaultTargetPlatformOverride`); estilos destrutivos;
- sheet de regras ao abrir; Cancelar fecha a tela; aceite → recarrega; 409 no POST → sheet → reenvio
  com o mesmo `event_id`;
- erros no campo (`errorText`) para filtro, limite e suspensão, com anúncio de acessibilidade; nunca
  "Sem conexão" para `COMMENT_RATE_LIMIT`; 409 de bloqueio nunca vira "Não há questões…";
- denúncia `abuse` remove o card; SnackBar com "24 horas";
- **cache:** bloquear → recarregamento com `MockClient` 503 → comentários do bloqueado **não**
  voltam; `community/blocks` não é gravado;
- tela de bloqueados com trecho sob demanda, "Desfazer", vazio;
- Conta: seção Comunidade e "Fale conosco" (mailto);
- Reduzir Movimento; **320 pt / texto 2,0x** sem overflow no action sheet, sheet de motivos, sheet de
  regras e tela de bloqueados.

**Frontend:** Vitest da fila (motivos, bloqueios, selo "> 24 h", suspensões), teste do `authGuard`
para `/estudos/regras` público, `npm run check`.

### 8.4 Documentação (mesma mudança)
- **`estudos/regras`** (nova, pública): conduta, tolerância zero, consequências (remoção,
  suspensão), denúncia e bloqueio, prazo de 24 horas, contato `contato@crianex.com`, versão. Entra em
  `PUBLIC_ROUTES_EXACT` (`authGuard.ts`), `PUBLIC_ROUTES` (`lib/config/routes.ts`), `sitemap.xml` e
  `PageMeta`; link em suporte, privacidade, no app (`StudyLinks.rules`) e no campo de EULA/descrição
  da App Store.
- **`estudos/privacidade`, `estudos/suporte` e `LISTING.md`:** aplicar os parágrafos **[C]** do texto
  final de §8.5 (o plano de exclusão aplica os **[E]**).
- **Purga do contador diário de bloqueios (promessa de "até 2 dias")** [revisão r2-auth #15, r2-sql #1].
  A v2 prometia a retenção sem mecanismo. Agora há dois, ambos com `WHERE` (`safeupdate`):
  - **preguiçoso, em `block()`:** dentro da mesma transação, antes de contar a cota,
    `DELETE FROM study.comment_block_actions WHERE user_id=$1 AND day < (now() AT TIME ZONE
    'America/Sao_Paulo')::date - 1`;
  - **job:** o `moderation-housekeeping` (§5.5), a cada hora, faz
    `DELETE FROM study.comment_block_actions WHERE day < (now() AT TIME ZONE 'America/Sao_Paulo')::date - 1`
    para todos.
  - Assim, nenhuma linha passa de ~2 dias mais 1 h. A exclusão de conta também apaga as linhas do
    titular (plano de exclusão §5.2, passo 6a).
- **Runbook único: preparar/recriar contas demo** (vai para `PRODUCAO-CONTEUDO.md`; junta o checklist
  pré-envio deste plano com a recriação do plano de exclusão) [revisão r2-auth #17]. Executado pelo
  mantenedor antes de cada envio e depois de cada rodada de revisão:
  1. **Contas.** **A** (navegar, comentários) e **B** (testar a exclusão) existem em produção, com
     email/senha do LISTING (a senha fica fora do git). Uma terceira conta **C**, só do mantenedor e fora
     das notas, é a autora do comentário semeado. Se o revisor excluiu A ou B, recriar pelo cadastro do
     site e confirmar o email.
  2. **Progresso.** A e B respondem algumas questões e leem teorias **na revisão publicada atual** do item
     usado nas notas (o mesmo predicado de `commentsGate`); A conclui um simulado.
  3. **A sem aceite das regras**, para o revisor ver a tela de aceite.
  4. **Comentário de C** no item, `visible`, nem denunciado nem bloqueado por A. Se uma rodada anterior o
     deixou `held`/`hidden`, o moderador o devolve a `visible` pelo painel ("Manter visível"). Se A já
     denunciou ou bloqueou C, ou já aceitou as regras, o caminho mais simples é excluir A pela própria
     página `/excluir-conta` e recriá-la.
  5. Mensagem de teste no Telegram; painel de moderação em produção (§5.6).
  6. Login no app com A e com B.
  - Consulta somente leitura (`:demo` = A, `:other` = C, `:item`):
    ```sql
    BEGIN READ ONLY;
    SELECT m.id, m.status,
      NOT EXISTS (SELECT 1 FROM study.community_terms_acceptances WHERE user_id=:demo) AS demo_sem_aceite,
      NOT EXISTS (SELECT 1 FROM study.comment_blocks WHERE blocker_id=:demo AND blocked_id=:other) AS demo_nao_bloqueou,
      NOT EXISTS (SELECT 1 FROM study.comment_reports WHERE user_id=:demo AND comment_id=m.id) AS demo_nao_denunciou
      -- + coluna demo_respondeu_revisao_atual: copiar o predicado de commentsGate (community.ts) na implementação
    FROM study.comments m WHERE m.user_id=:other AND m.item_id=:item;
    ROLLBACK;
    ```
- **`LISTING.md`, itens que não são texto ao revisor:**
  - Classificação etária (registrar as respostas): App Store — conteúdo gerado por usuário: **sim**;
    mensagens/chat entre usuários: **não** (comentários públicos sob itens). IARC/Google Play —
    "usuários interagem": **sim**; compartilha localização: não; compras digitais: não. [inferido;
    conferir os textos atuais dos questionários na hora do envio]
  - Tirar a pendência "Bloqueio de usuários / exclusão do próprio comentário (Apple 1.2)" quando
    terminar.
- **KB** (`docs/kb/_PROTOCOL.md`): `backend-api-and-motor2.md`, `data-ingestion-and-schema.md`,
  `frontend-and-academic-planning.md`, `project-and-documentation.md`,
  `auth-security-and-privacy.md` e **`deployment-ci-and-operations.md`**; `npm run kb:check` e
  `kb:snapshot`; `DEC-STUDY-0xx` só depois do aceite.

### 8.5 Textos finais compartilhados (dono: este plano)

[revisão r2-auth #16, D15] Os dois planos editam as mesmas páginas. O texto final fica escrito **só
aqui**; o plano de exclusão o referencia (§7 de lá). Etiquetas: **[C]** = aplicado pelo PR deste plano;
**[E]** = aplicado pelo PR da exclusão. Cada PR aplica as suas etiquetas sobre o texto atual. O PR que
entrar por último aplica as dele e grava `versao` com a sua data. Antes do [E], o texto atual sobre
exclusão por email continua valendo. O contato é sempre `contato@crianex.com`.

**`estudos/privacidade`**

- `versao` [C][E]: a data da implementação de quem entrar por último.
- **§2 "Comentários"** [C] (substitui o parágrafo atual, que diz que não dá para apagar pelo app):
  > Se você comentar uma questão ou teoria, guardamos o texto, as curtidas e as denúncias que você
  > fizer. Comentários são vistos por outros alunos que já responderam ou leram o mesmo conteúdo e pela
  > moderação. Seu nome e seu email não aparecem para outros alunos: o autor é exibido como
  > “Participante”. Ainda assim, o texto em si é visível, então evite escrever dados pessoais. Todo
  > comentário é publicado como spoiler (fica oculto até o leitor escolher mostrá-lo).
  >
  > Para ver e escrever comentários, você aceita as [Regras da comunidade](/estudos/regras); guardamos
  > a versão aceita e a data. Antes da publicação, um filtro automático — feito com listas de palavras e
  > padrões, sem inteligência artificial — recusa textos com ofensas, email, telefone, CPF ou links fora
  > de sites oficiais. O texto recusado não é guardado.
  >
  > Você pode apagar um comentário seu pelo app: o texto é removido na hora, e fica só um registro
  > mínimo (data e item). Você também pode denunciar comentários e bloquear autores. Ao bloquear um
  > autor, todos os comentários dele somem para você — por isso você pode perceber quais comentários
  > são da mesma pessoa. O autor não é avisado. A moderação vê o comentário que motivou o bloqueio.
  >
  > Uma denúncia de abuso, ou três denúncias por outros motivos, oculta o comentário automaticamente
  > até a revisão humana, feita em até 24 horas. Essa ocultação é uma decisão automatizada: se um
  > comentário seu foi ocultado, você pode pedir a revisão pelo contato abaixo (LGPD, art. 20). A
  > moderação pode ocultar comentários e suspender quem viola as regras.
  >
  > Ao excluir a conta, seus comentários (inclusive os denunciados ou ocultados) e as denúncias que
  > você fez são apagados. Respostas de outras pessoas a seus comentários continuam visíveis, sem o
  > comentário original.
- **§2 "No seu aparelho"** — acrescentar [C], ao fim do parágrafo atual:
  > As cópias locais de comentários são apagadas do aparelho quando você bloqueia ou desbloqueia um
  > autor, denuncia ou apaga um comentário ou aceita as regras. A lista de autores bloqueados não é
  > guardada no aparelho.

  e trocar [E] a última frase ("A cópia local permanece até você desinstalar o app.") por:
  > A cópia local permanece até você desinstalar o app ou limpar os dados do app nas configurações do
  > sistema.
- **§4 "Compartilhamento"** — acrescentar [E] ao fim:
  > A Darcy, assistente de inteligência artificial, é um recurso do site NoFluxo, e não do app. O que
  > você pergunta a ela no site segue a [política do site](/privacidade), que lista os provedores de
  > IA. O app não envia seus dados a serviços de inteligência artificial.

  (A frase de §3 "Seus dados, respostas e comentários não são enviados a serviços de inteligência
  artificial pelo app" continua.)
- **§5 "Por quanto tempo guardamos"** — itens novos [C]:
  > - Bloqueios de autores: até você desbloquear ou excluir a conta.
  > - Contador diário de bloqueios (usado no limite de 20 por dia): até 2 dias.
  > - Aceite das Regras da comunidade: enquanto a conta existir.
  > - Suspensões, incluindo o motivo escrito pela moderação: enquanto a conta existir.
  > - Denúncias e registros de moderação: enquanto o comentário existir. As denúncias que você fez são
  >   apagadas ao excluir a conta.
  > - Comentário apagado por você: o texto sai na hora; fica um registro mínimo (data e item) até a
  >   exclusão da conta.

  Itens [E]:
  > - Ao excluir a conta em [no-fluxo.crianex.com/excluir-conta](https://no-fluxo.crianex.com/excluir-conta),
  >   os dados da conta, do estudo, os comentários e as métricas são apagados na hora. Dados gravados
  >   por um aparelho ainda conectado no momento da exclusão são apagados em até cerca de 1 h 10 min.
  > - Registro do pedido de exclusão (protocolo, datas, situação, contagens e um código derivado do
  >   identificador da conta, sem email nem nome): 5 anos após a conclusão, como prova do atendimento
  >   (LGPD, art. 7º, II e VI, e art. 16, I; Código de Defesa do Consumidor, art. 27). Pedidos que não
  >   tiveram efeito: 6 meses.
  > - Cópias de segurança (backups) do banco: até a rotação, em até <N> dias (prazo do plano do
  >   Supabase, confirmado no preflight do plano de exclusão).

  e trocar [E] dois itens atuais:
  > - Registros de acesso (IP, data e hora) e eventos de login (incluindo email e IP): 6 meses, como
  >   exige o Marco Civil da Internet (Lei nº 12.965/2014, art. 15).
  > - Conta, atividade de estudo, simulados e comentários: enquanto sua conta existir. Ao excluir a
  >   conta, são apagados na hora, ressalvadas as hipóteses de guarda previstas em lei.
- **§7 "Seus direitos"** — trocar [E] o parágrafo do pedido:
  > Para excluir sua conta, use a página [no-fluxo.crianex.com/excluir-conta](https://no-fluxo.crianex.com/excluir-conta):
  > entre com a conta, confirme sua identidade e confirme a exclusão. Ela vale para o site e para o app,
  > que usam a mesma conta. Para exercer outros direitos, para excluir só os dados do app, ou se a
  > página não funcionar (por exemplo, se você nunca confirmou o email), escreva para
  > contato@crianex.com a partir do email da sua conta, com o assunto “Privacidade — NoFluxo dos
  > Estudos”. Podemos pedir uma confirmação para ter certeza de que o pedido é seu. Respondemos em até
  > 15 dias, informando o que foi feito ou o motivo legal que impeça o atendimento. O passo a passo
  > está na [página de suporte](/estudos/suporte#excluir-conta).

**`estudos/suporte`**

- Dica do contato [C] (troca "Respondemos em dias úteis."):
  > Conte o que aconteceu, o modelo do aparelho, o sistema (iOS ou Android) e a versão do app.
  > Denúncias (pelo app ou por email): até 24 horas. Demais assuntos: dias úteis.
- FAQ da denúncia [C] (troca "2 dias úteis"):
  > No comentário, toque em ⋯ → Denunciar… e escolha o motivo (Spoiler, Erro de conteúdo, Abuso, Spam
  > ou Outro motivo). O comentário some para você na hora, e a moderação analisa a denúncia em até 24
  > horas. Uma denúncia de abuso oculta o comentário para todos até a análise. Você também pode
  > escrever para o email acima; denúncias por email também são analisadas em até 24 horas.
- FAQs novas [C]:
  > **Como apago um comentário meu?** No seu comentário, toque em ⋯ → Apagar comentário. O texto some
  > para todos na hora e não pode ser recuperado; respostas de outras pessoas continuam visíveis.
  >
  > **Como bloqueio ou desbloqueio um autor?** No comentário, toque em ⋯ → Bloquear autor. Você deixa
  > de ver tudo o que ele escreve, e ele não é avisado. Para desbloquear: Conta → Comunidade → Autores
  > bloqueados.
  >
  > **Onde estão as regras dos comentários?** Em [Regras da comunidade](/estudos/regras).
  >
  > **Meu comentário aparece como “Em análise pela moderação”.** Ele recebeu uma denúncia e está oculto
  > para as outras pessoas até a revisão humana, em até 24 horas. Se discordar, escreva para o email
  > acima.
- Seção `#excluir-conta` [E] (substitui a atual, que é só por email):
  > **Excluir sua conta ou seus dados**
  >
  > Para excluir sua conta NoFluxo, use a página
  > [no-fluxo.crianex.com/excluir-conta](https://no-fluxo.crianex.com/excluir-conta): entre com a sua
  > conta, confirme sua identidade e digite EXCLUIR. A exclusão vale para o site e para o app, que usam
  > a mesma conta. No app, Conta → Excluir conta abre a mesma página.
  >
  > São apagados: email e acesso à conta; atividade de estudo (respostas, teorias lidas, revisões,
  > simulados e notas); seus comentários, curtidas e as denúncias que você fez; bloqueios e o aceite
  > das regras; métricas de uso e registros de aparelhos; e os dados do site NoFluxo ligados à conta.
  > Respostas de outras pessoas a seus comentários continuam visíveis, sem o comentário original.
  >
  > Ficam guardados: o registro do pedido (protocolo, datas e situação, sem email nem nome) por 5 anos;
  > registros de acesso e de login por 6 meses (Marco Civil da Internet); cópias de segurança até a
  > rotação. Detalhes na [política de privacidade do app](/estudos/privacidade).
  >
  > Pelo email: se a página não funcionar, se você administra o NoFluxo, se nunca confirmou o email ou
  > se quer excluir só os dados do app, escreva para contato@crianex.com a partir do email da conta,
  > com o assunto “Privacidade — NoFluxo dos Estudos”. Respondemos em até 15 dias.
  >
  > No aparelho: desinstale o app NoFluxo dos Estudos ou limpe os dados do app nas configurações do
  > sistema para apagar a cópia local.

**`docs/nofluxo-dos-estudos/store/LISTING.md`**

- Tabela de URLs [E]: `| Exclusão de conta (Play) | https://no-fluxo.crianex.com/excluir-conta |`.
- Seção "Revisão" [C][E]: "Fornecer **duas** contas demo no ambiente de produção: **conta A** (navegar
  e testar comentários) e **conta B** (testar a exclusão de conta). Email/senha: a criar pelo
  mantenedor (não versionar a senha). Preparar pelo runbook único (plano de comentários §8.4)."
- Notas ao revisor, **uma só nota pt/en** (as frases [C] entram com este plano; as [E], com a
  exclusão):
  > O NoFluxo dos Estudos usa a conta do site NoFluxo (https://no-fluxo.crianex.com). As contas são
  > criadas só no site; o app só faz login. Use a **conta A** para navegar e a **conta B** para testar
  > a exclusão. Para testar: Estudar → CGU · Infraestrutura de TI → abra um cartão do percurso → Ler
  > teoria / Praticar 10 questões. Simulado: raiz do percurso → Começar simulado. Estatísticas: raiz →
  > Mais → Estatísticas. [C] Comentários são discussões sob cada item de estudo, não chat: numa questão
  > já respondida → Comentários; aceite as regras mostradas na primeira abertura; ative "Mostrar
  > spoilers" para ler o texto. No comentário de outra conta, toque em ⋯ → Denunciar (ele some para você
  > na hora) ou Bloquear autor; no seu comentário, ⋯ → Apagar. Para desbloquear: Conta → Comunidade →
  > Autores bloqueados. Contato: Conta → Fale conosco. Denúncias são analisadas em até 24 horas. [E]
  > Exclusão de conta: entre com a conta B e toque em Conta → Excluir conta (abre
  > https://no-fluxo.crianex.com/excluir-conta). Recriamos as duas contas depois de cada revisão.
  >
  > The app uses the NoFluxo website account; accounts are created only on the website, and the app
  > only signs in. Use **account A** to browse and **account B** to test account deletion. [C]
  > Comments are threaded discussions under each study item, not chat: open an answered question →
  > Comentários, accept the community rules shown on first open, and turn on "Mostrar spoilers" to read
  > comment text. On a comment from another account, tap ⋯ → Denunciar (it disappears for you
  > immediately) or Bloquear autor; on your own comment, ⋯ → Apagar. Unblock in Conta → Comunidade →
  > Autores bloqueados. Contact: Conta → Fale conosco. Reports are reviewed within 24 hours. [E]
  > Account deletion: sign in with account B and tap Conta → Excluir conta (opens
  > https://no-fluxo.crianex.com/excluir-conta). We recreate both demo accounts after each review.
- Pendências: [C] tira "Bloqueio de usuários / exclusão do próprio comentário (Apple 1.2)"; [E] tira
  "fluxo real de exclusão de conta"; [C] troca "Conta demo em produção com conteúdo" por "Contas demo
  A e B em produção (runbook único, plano de comentários §8.4)".

## 9. Interação com a exclusão de conta (`202610120023_study_account_erasure.sql`)

[conforme reconciliação DEL#1, decisão D7 e a 2ª rodada (r2-sql, r2-auth). O revisor SQL executou a
ordem de exclusão de ponta a ponta sobre esta 0022 em PG 15.8 scratch; o que segue é o contrato que
esta migração oferece, alinhado ao plano de exclusão v3.]
- **Ordem:** 0022 (este) antes de 0023. A 0023 faz `CREATE OR REPLACE FUNCTION
  study._comment_update_guard()` mantendo SECURITY DEFINER, dono `postgres`, `search_path=''` e
  todas as regras de §4, e acrescenta dois ramos sob `study.erasure_grants` para
  `pg_current_xact_id()`:
  - `DELETE` só se há grant para `OLD.user_id`;
  - `UPDATE` cuja única mudança é `parent_id → NULL` só se o dono do pai tem grant (vale também para
    linhas `deleted_by_author`).
- **Sem GUC** e **sem reaproveitar `deleteOwn`** (a v1 sugeria os dois; ambos removidos: GUC qualquer
  sessão define, e `deleteOwn` mantém `user_id` e a FK para `auth.users`).
- O que a exclusão apaga, nesta ordem relativa aos objetos desta migração: `comment_blocks` onde o
  usuário é `blocker_id` **ou** `blocked_id`; `comment_block_actions` do usuário (incluída no plano de
  exclusão v3, §5.2 passo 6a; sem ela, `DELETE FROM auth.users` falhava com 23503 [revisão r2-sql #1:
  executado]); `community_terms_acceptances`; `comment_suspensions`
  com `user_id` = usuário; curtidas e denúncias feitas por ele ou sobre os comentários dele;
  moderações sobre os comentários dele e as com `actor_id`=usuário e `source='author'`;
  `parent_id → NULL` nas respostas de outros; `DELETE` dos comentários dele.
- `source_comment_id` é `ON DELETE SET NULL` em `comment_blocks` e `comment_suspensions`: bloqueios
  de outras pessoas e suspensões não impedem o `DELETE` (e a tela de bloqueados mostra "Comentário
  indisponível").
- **Recusa "editorial/admin"**: linhas `comment_moderations` com `source='author'` **não** tornam o
  usuário editor/admin; contam `source IN ('moderator','suspension')` com `actor_id` = usuário e
  `comment_suspensions.actor_id`/`lifted_by`.
- `comment_moderations_actor` impede anular `actor_id` em linhas de moderador: a exclusão apaga, não
  anonimiza [rev. DS#2].
- Evasão de suspensão por nova conta: risco aceito (§2.6).
- **FKs:** esta migração cria **7** FKs `NO ACTION` para `auth.users` (`comment_blocks` 2,
  `comment_block_actions` 1, `comment_suspensions` 3, `community_terms_acceptances` 1). O plano de
  exclusão usa a mesma contagem.
- Índices: a 0022 cria `comment_blocks(blocked_id)` e `comment_moderations(comment_id, created_at
  DESC)`; a 0023 não duplica nenhum dos dois [revisão r2-sql #7].
- **Concorrência com a exclusão** [revisão r2-sql #10]: a exclusão de A toma
  `pg_advisory_xact_lock(hashtextextended(A,812041))` e `FOR UPDATE` nos comentários de A. Uma
  curtida, resposta, denúncia ou bloqueio de B sobre um comentário de A espera e, depois do commit,
  falha com 23503 (FK do alvo) ou encontra 0 linhas. Mudança aqui: `comment()`, `react()` e `block()`
  convertem 23503 cujo `constraint` aponta para `study.comments` em `NOT_FOUND`. O 55P03 (`lock_timeout`
  de 5 s do `run()`) vira 503 `COMMENT_BUSY` explícito, com o texto "Tente de novo em instantes." Nenhum
  dos dois cai no 503 genérico do mapa por regex. Teste em §8.3.
- Ledger e testes: 21 → 22 → 23 (§7.1). O desenho de adopt é um só e mora aqui (§7.1); a 0023
  contribui `ADOPT_PROBES["202610120023"]`, `REQUIRED_OBJECTS` e as checagens condicionais.
- Textos de privacidade, suporte e LISTING editados pelos dois planos: texto final único em §8.5.

## 10. Riscos

- **Moderação em produção** depende de §5.6 (role com leitura de `public.admins`, URL da API no
  build do painel, CORS, egress Telegram). Sem isso a promessa de 24 horas fica só no email.
- **24 horas em fins de semana**: depende do Telegram chegar ao mantenedor; `held` imediato por
  `abuse` cobre o grave antes da revisão humana.
- **Falsos positivos/negativos do filtro:** mitigados pelos vetores, pelo scan do acervo e pela
  lista curta. Ofuscações criativas passam e ficam para a denúncia.
- **Abuso da ocultação automática** (1 `abuse` basta): qualquer conta que passou pelo
  `commentsGate` pode segurar um comentário legítimo até a revisão. Mitigado pelo alerta, pela fila
  com `held` no topo e pela suspensão de denunciantes abusivos (cujas denúncias deixam de contar).
- **Oráculo de autoria residual do bloqueio:** inerente; limitado pela cota de 20/dia e declarado
  nos textos.
- **Evasão de suspensão por nova conta:** aceito (§2.6).
- **Lista no binário do app:** expõe os termos; o servidor decide.
- **Tabelas de normalização geradas (D14):** fora das faixas cobertas, a pré-checagem do app pode
  divergir do servidor; o servidor sempre decide (só UX).
- **Falsos negativos aceitos do filtro:** celular contíguo de 11 dígitos sem palavra de contexto;
  `.com` seguido de espaço e palavra. Ficam para a denúncia (§3.3).
- **0022 antes do código nas worktrees locais:** quebra `moderate()` (23502) até o código chegar;
  nota de runbook em §7.1.
- **Lock timeout no apply** (7 FKs para `auth.users`): repetir é seguro.
- **Banco local sem adopt:** seguir §7 do runbook antes da 0022; mesclar em todas as worktrees que
  compartilham o banco.
- **Revisor da Apple sem estado de teste**: coberto pelo runbook único de contas demo (§8.4), refeito
  a cada envio; duas contas nas notas, para a exclusão de B não impedir outro revisor.

## 11. Perguntas para o mantenedor

Resolvidas por decisão ou padrão adotado: ver §0. Abertas:
1. Vetar ou não o padrão D14 (tabelas de normalização geradas, sem `unorm_dart`)?
2. Superadmin em produção: `GRANT SELECT (auth_id, role) ON public.admins` para a role da API
   (padrão adotado) ou `study.moderators`?
3. OK para `--prune-stale` remover `supabase/prod-apply/study_chain_8ce1edc072ac.psql` no PR desta
   0022 (e, no PR da 0023, o bundle de 22 versões)?
4. Criar o bot do Telegram e o chat de destino, e pôr `TELEGRAM_*` no `.env`/secret.
5. Confirmar as respostas de classificação etária (§8.4) na hora do envio.
6. Vetar ou não o padrão D15 (texto final único em §8.5, com etiquetas [C]/[E]).

## 12. Fora de escopo

Exclusão de conta (plano próprio; aqui só o contrato de §9); filtro por IA ou serviço externo;
nomes ou apelidos públicos; edição de comentário; notificações push; contagem de comentários na
trilha; restilizar os cards de comentário; moderação de outras superfícies (não há outro UGC no app
[lido]); trocar o `GRANT ALL` de `service_role` das tabelas antigas (BLOCKER-PROD-STUDY-02); hash de
email para evasão de suspensão.

## Verificação prevista

`npm test` (incluindo `STUDY_INTEGRATION=1` no banco local depois do adopt, e o bloco sob `SET ROLE
service_role`), `python -m unittest discover -s scripts/studies -p 'test_*.py'`,
`build_prod_apply.py --check`, `generate_comment_filter_dart.py --check`, `rehearse_pg15.sh`,
`scratch_checks.sh`, `scan_comment_filter_corpus.ts` (saída registrada), `flutter test`/`flutter
analyze`, `npm run check` e Vitest no frontend, conferência visual no simulador iOS e no Android
(claro/escuro, Reduzir Movimento, 320 pt / 2,0x) e `npm run kb:check`.

## Revisão (v2) — achado → resolução

Revisões: **DS** = `comments-data-security.md` (correção, dados, segurança); **UX** =
`comments-apple-ux-filter.md` (lojas, filtro, UX); **DEL** = `deletion-sql-immutability.md` (só os
itens que tocam este plano).

| Achado | Resolução |
|---|---|
| DS#1 (BLOCKER) mesma migração 0022 nos dois planos; índice duplicado | D7: este = 0022, exclusão = 0023; índice de `comment_moderations` só aqui (§7, §9) |
| DS#2 (BLOCKER) guard × exclusão; GUC; deleteOwn; FKs `source_comment_id`; hash de `user_id`; `actor_id` | Guard SECURITY DEFINER para a 0023 estender com `erasure_grants`; GUC e deleteOwn removidos; `source_comment_id` nullable `ON DELETE SET NULL`; suspensões apagadas; moderações apagadas, não anonimizadas; `source='author'` não conta como admin (§4, §7, §9) |
| DS#3 (MAJOR) corrida da ocultação automática | `FOR UPDATE` na linha do comentário antes de inserir/contar; `UPDATE … WHERE status='visible' RETURNING` + log só se voltou linha; teste de corrida (§5.2, §8.3) |
| DS#4 (MAJOR) definição de pendente; re-trigger | Pendente = `held` ou sinal depois da última decisão `moderator`/`suspension`; N conta só depois dela (§5.2, §5.3) |
| DS#5 (MAJOR) oráculo de autoria no bloqueio | `visible` + `commentsGate` + predicado de visibilidade; id independente e não devolvido; replay só pelo mesmo comentário; cota de 20 bloqueios/dia; texto público (§2.2). **Parcial, deliberado:** a cota conta só bloqueios (cada ciclo consome um), desbloquear nunca é recusado — mesmo limite ao oráculo sem prender o usuário |
| DS#6 (MAJOR) adopt com histórico completo | "Caso B generalizado" (prefixo ≥ 0021) em `adopt_block` e `handle_existing_chain`, sondas por versão, testes (§7.1) |
| DS#7 (MAJOR) bloqueio não avisa o desenvolvedor; prazo | Bloqueio vira sinal `pending` na fila (§2.4); 24 h (D1); `held` com 1 `abuse` (D2) |
| DS#8 (MAJOR) corrida da suspensão; denúncias de suspensos | Trava advisory do alvo antes do insert/hide, ordem de travas única; denúncias de suspensos não contam (§2.6, §5.2) |
| DS#9 (MAJOR) grants para role que a API não usa | Mantido o padrão 0015 até BLOCKER-02; teste sob `SET ROLE service_role`; grant de `public.admins` para a role dedicada como pré-requisito (§5.6, §7, §8.3) |
| DS#10 (MINOR) testes existentes quebram; autodenúncias legadas | Listados em §8.3; autodenúncias excluídas de N e de pendente (§5.2) |
| DS#11 (MINOR) oráculo pelo `request_hash` | Sentinela `'deleted'`; replay do dono sem comparar hash (§4, §7) |
| DS#12 (MINOR) corrida `moderate` × `deleteOwn` → 503; admin-router | `FOR UPDATE`/`WHERE status<>'deleted_by_author' RETURNING` → 409; rotas de moderação do admin-router removidas (§4) |
| DS#13 (MINOR) `--prune-stale`, scratch_checks, RLS explícito, DEFAULT, lock_timeout | Todos em §7/§7.1; remoção do bundle antigo pede OK (§11 Q3) |
| DS#14 (MINOR) `blocked_hidden` ambíguo | `hidden_by_you` por janela do cursor (§2.3) |
| DS#15 (MINOR) LGPD: retenção, art. 20, cache "comentários exibidos" | Retenção e art. 20 em §8.4. **Não adotado** o "corrigir texto de cache": o texto está correto — `StudyController.get` grava toda resposta, inclusive páginas de comentários [lido: controller.dart:58-85, store.dart:65-78, community.dart:70]; acrescentei a invalidação e o não-armazenamento da lista de bloqueados |
| UX#1 (BLOCKER) 24 h e alerta só na fase 2 | D1 + D5 (Telegram na fase 1) + D2; notas ao revisor (§5, §8.4) |
| UX#2 (MAJOR) denúncia não remove da visão | Predicado em `comments()` + teste (§2.3, D3) |
| UX#3 (MAJOR) N=3 quase nunca dispara; re-hold; upgrade | D2 (1 `abuse`), contagem após última decisão, `ON CONFLICT DO UPDATE` só para mais grave (§5.2) |
| UX#4 (BLOCKER) colisão com exclusão; evasão | Igual a DS#1/DS#2; evasão: risco aceito, sem hash de email (§2.6, §9) |
| UX#5 (BLOCKER) ferramenta de moderação em produção | Pré-requisitos (a)(b)(c) + egress Telegram em §5.6 e no checklist |
| UX#6 (MAJOR) aceite só ao publicar; conta demo | `terms_required` no GET, sheet ao abrir, POST como reforço, checklist "demo sem aceite", link no EULA (§6.3, §8.4) |
| UX#7 (MAJOR) `/estudos/regras` atrás de login | `PUBLIC_ROUTES_EXACT`, `PUBLIC_ROUTES`, sitemap, PageMeta, teste do guard (§8.4) |
| UX#8 (MAJOR) regex de PII | Lookarounds, DV de CPF, plano de numeração, contexto para números locais, TLD real, exclusões `git@`/`<…>`, host nu por lista de TLD, sufixo registrável, PII antes do leet (§3.3) |
| UX#9 (MAJOR) normalização ambígua | Pipeline exato com NFKC, Cf, confusáveis, NFKD/Mn, minúsculas, tokenização explícita, junção, leet, colapso 2+ nos dois lados; checagem de colisão; `block_substring` (§3.2) |
| UX#10 (MAJOR) léxico com termos de edital | D10; ameaças só como expressão; termos no conjunto de falsos positivos (§3.4, §8.3) |
| UX#11 (MAJOR) teste do acervo mal dimensionado | Script separado com contagens reais (20.779 + 984 [comando]); fixture curada no Jest (§3.5) |
| UX#12 (MAJOR) paridade e filtros de CI | Vetores dourados compartilhados; filtros `flutter` e `--check` nos jobs; KB de CI (§3.1) |
| UX#13 (MAJOR) erros fora de vista | `errorText` no campo, `SemanticsService.announce`, `Notice` liveRegion (§6.4) |
| UX#14 (MAJOR) cache traz de volta o bloqueado | `evictComments` antes de recarregar; teste com 503 (§6.5) |
| UX#15 (MINOR) códigos caem em texto genérico; `busy` | Tabela completa de códigos, 409s incluídos; aceite fora de `busy` (§6.3, §6.4) |
| UX#16 (MINOR) menu e diálogos | Cupertino action sheet para motivos, tooltip, estilos destrutivos, seção Comunidade, 320 pt/2,0x. Cards: **não adotado** restilizar agora (fora de escopo, §12) |
| UX#17 (MINOR) testabilidade do revisor | Revisão atual + consulta, "Mostrar spoilers", "Fale conosco" no app e no sheet de denúncia, classificação etária (§6, §8.4) |
| UX#18 (MINOR) bloqueio "notify developer"; "não é chat" | Sinal na fila (§2.4); frase nas notas ao revisor (§8.4) |
| UX#19 (MINOR) `versao` e retenção | §8.4 |
| DEL#1 (BLOCKER) reconciliação | §9 segue a ordem da reconciliação; acrescenta `comment_block_actions` (tabela nova da v2) à lista da exclusão |
| DEL#2 (MAJOR) regras de `_strip` | Arquivo com `BEGIN;`/`COMMIT;`, corpo terminando em `END` + `$fn$;` (§7) |
| DEL#3 (MAJOR) trigger SECURITY DEFINER | Já na 0022 (§7) |
| DEL#4 (MAJOR) índices | `comment_blocks(blocked_id)` aqui; demais índices são da 0023 |
| DEL#13 (MINOR) teste de lock | Lock relevante é o das 7 FKs desta migração; documentado "repetir é seguro" (§7) |

**Não resolvido nesta versão:** (1) confirmação em fonte primária da Apple do texto "24 hours" e
"notify the developer" (citações de fórum e de terceiros; adotado por cautela); (2) números do scan
do acervo com a lista v2, que só existem depois de escrever a lista e o script (§3.5); (3) se as
tabelas antigas têm grants suficientes para `service_role` executar os endpoints inteiros (§8.3
registra como achado se não tiverem); (4) as perguntas abertas de §11.

## Revisão (v3) — achado → resolução

Revisões da 2ª rodada: **r2-sql** = `r2-sql-crossplan.md` (SQL, migração, bundle, cruzado; a 0022 foi
compilada e exercitada em PG 15.8 scratch); **r2-auth** = `r2-auth-app-compliance.md` (auth, app,
conformidade, filtro, cruzado; protótipo do filtro executado). Achados que só tocam o plano de exclusão
estão listados com a referência de onde foram resolvidos.

**r2-sql**

| # | Sev. | Resolução |
|---|---|---|
| 1 | MAJOR | A exclusão v3 apaga `comment_block_actions` (§5.2 passo 6a de lá); contagem de **7** FKs confirmada nos dois planos (§9). A retenção de "2 dias" ganhou mecanismo: DELETE preguiçoso em `block()` + job `moderation-housekeeping` a cada hora (§8.4, §5.5). |
| 2 | MAJOR | Checagens novas do `VERIFY_CHAIN` só "se o objeto existir"; existência exigida só no `completeness()`, via `REQUIRED_OBJECTS` (§7.1). Testes: adopt de 0001–0021 e 0001–0022 contra o bundle final no `rehearse_pg15.sh` e checagem de que o `VERIFY_CHAIN` gerado não exige objetos de versões > 0021 (§7.1). |
| 3 | MAJOR | Um só desenho de adopt, com dono aqui (§7.1): prefixo ≥ caso B + `ADOPT_PROBES` por versão > 0021; o plano de exclusão retirou o "caso C" e só contribui `ADOPT_PROBES["202610120023"]`, `REQUIRED_OBJECTS` e checagens condicionais. |
| 4 | MAJOR | Do plano de exclusão (`statement_timeout` de 8 s, lotes, `safeupdate`); resolvido lá (§4.7). Aqui: as purgas e o DELETE preguiçoso têm `WHERE` (§8.4). |
| 5 | MAJOR | Do plano de exclusão (`REVOKE` de `service_role` em `exclusoes_conta`); resolvido lá (§6.1). |
| 6 | MINOR | Do plano de exclusão (42501 no DELETE de `learner_*`); resolvido lá (§6.2, §8.2). |
| 7 | MINOR | Confirmado: a 0022 cria `study_comment_blocks_blocked`; a 0023 não o repete; sem outras duplicatas (§9). |
| 8 | MINOR | Cada PR regenera o bundle; ordem fixa 0022 → 0023; cada PR poda o anterior, com OK do mantenedor a cada vez (§7.1, §11 Q3). |
| 9 | MINOR | Do plano de exclusão (fixture `auth.users`); resolvido lá (§8.2). |
| 10 | MINOR | Contrato de concorrência em §9: a exclusão toma `(A,812041)` + `FOR UPDATE`; aqui, 23503 no alvo → `NOT_FOUND` e 55P03 → `COMMENT_BUSY` explícito (§6.4, §9); teste de integração (§8.3). |
| 11 | MINOR | Do plano de exclusão (FKs de `storage`); resolvido lá (§4.4, §6.1, §6.4). |
| 12 | MINOR | Nota de runbook: a 0022 quebra o INSERT de `moderate()` (`community.ts:34`, sem `source` → 23502) até o código chegar; mesclar o código nas worktrees que compartilham o banco local antes de migrá-lo (§7.1, §10). |

**r2-auth**

| # | Sev. | Resolução |
|---|---|---|
| 1–10 | — | Do plano de exclusão (ban/unban, `marcar` sob trava, troca de conta entre abas, `comment_block_actions`, `RETURN OLD`, `PEDIDO_ATIVO`, Google, OTP, protocolo, ban preexistente); resolvidos lá. O item 4 também está em §9 aqui. |
| 11 | MAJOR | Pontuação de borda: cada token é avaliado em duas formas (inteiro com leet; sem as sequências `[!|$@]` das bordas, com leet), e bate se qualquer uma bater. **Não adotado** o "só remover as bordas" puro nem o "leet só entre alfanuméricos", porque quebrariam `put@`/`idiot@`. Vetores `porra!`, `Que porra!`, `seu idiota!!!`, `p0rr@!` (§3.2 passo 7, §8.3). |
| 12 | MAJOR | Falsos positivos: exclusão de milhar e de valores após `R$`/`US$`/`€`/`£`; telefone só com contexto ou formatação (`INT_MAX`, `1234567890` passam); `net`/`io`/`me`/`co` e os demais fora do host nu; host nu só `*.br`, `.com` (minúsculo, sem frase depois) e `bare_hosts` exatos; casos de ponto sem espaço passam (§3.3). Falsos negativos: `@handle` com contexto social; variantes SVO de ameaça; U+3164 e outros preenchedores removidos (§3.2, §3.3, §3.4). Léxico: `arrombado`, `piranha` só em expressões; `bicha` fora (§3.4). Todos nos vetores (§8.3). **Não adotado:** liberar o CPF de exemplo de livro (`529.982.247-25`), porque um CPF com DV válido não se distingue de um real (§3.3). |
| 13 | MINOR | Sem dependência nova: o gerador emite as tabelas NFKC/NFKD das faixas usadas a partir do `unicodedata`, com a versão Unicode no cabeçalho; `unorm_dart` sai (D14, **padrão adotado; mantenedor pode vetar**; §3.1, §11 Q1). |
| 14 | MINOR | Resumo no Telegram para qualquer pendência com mais de 12 h, no máximo um a cada 12 h, pelo job horário (§5.5). Suporte: "Denúncias (app ou email): até 24 horas. Demais assuntos: dias úteis." (§8.5). |
| 15 | MINOR | Purga do contador diário de bloqueios: DELETE preguiçoso em `block()` + job horário (§8.4). |
| 16 | MINOR | (a) Dono único dos textos: este plano, §8.5, com etiquetas [C]/[E] (D15). (b) Política do app: a Darcy é do site; o app não envia dados a IA (§8.5, §4 [E]). (c) Sempre `contato@crianex.com` (§8.5). (d) "As denúncias que você fez são apagadas ao excluir a conta" em §2 e §5 (§8.5). (e) Linha do LISTING → `/excluir-conta`; uma só nota pt/en (§8.5). |
| 17 | MINOR | Duas contas demo (A navegar, B excluir) nas notas; runbook único em §8.4, com as tentativas na revisão atual e a volta do comentário `held` a `visible` (§8.4, §8.5). |
| 18 | MINOR | Do plano de exclusão (h1 com o título exato da loja); resolvido lá (D1, §3.1). |

**Ainda não verificado (a fazer na implementação):** os números do scan do acervo com a lista v3
(§3.5); os vetores novos de PII/links rodando no protótipo do revisor; a equivalência das tabelas
geradas de NFKC/NFKD com o ICU do Node nas faixas cobertas; o comportamento de 23503/55P03 sob a
exclusão concorrente (teste de integração em §8.3).

## Verificação final (v3.1) — 18/10/2026

Verificador Opus executou o SQL da v3 (0022 verbatim; 0023 e migração `public` renderizados a partir dos esboços, trechos inventados marcados `[RENDER]`) num PG 15.8.1.135 descartável e num PostgREST v14.5 descartável, ambos removidos depois. Arquivos renderizados (referência para a implementação; trechos marcados `[RENDER]` precisam de revisão): `plans/2026-10-18_anexos-verificacao-sql/` [comando]. Veredito: **pronto para implementar**, sem bloqueadores. Resultados executados:

- `safeupdate` (pré-carregado no `authenticator`) **vale dentro de plpgsql SECURITY DEFINER**, `EXECUTE` dinâmico e funções SQL: DELETE sem WHERE → `21000`; como `postgres` é permitido. Todo statement da 0023/`public` passou. O `statement_timeout` de 8 s do `authenticator` corta o RPC como `service_role` (`57014`) [comando] — substitui o "inferido do mecanismo" de §4.7.
- Aluno pesado (100k tentativas/100k slots/10k sessões/3,7k cartões/20k feedback/5k leituras): lotes 1,55/1,56/1,54/1,06 s; rechamada `{0,false}` em 40 ms; chamada final 0,59 s, idempotente; via PostgREST 1,51/0,49 s [comando].
- Transições `iniciada→apagando→dados_apagados`, `marcar` sob lock (esperou 3,0 s um lote em voo e devolveu `{mudou:false,status:apagando}`), pré-condições (`EXCLUSAO_NAO_AUTORIZADA` em todos os casos negativos), recusa editorial e `transferir_autoria_editorial`, privilégios (`service_role` 42501 em `exclusoes_conta`, `erasure_grants` e funções de `study`; EXECUTE só nas 6 funções públicas), imutabilidade (UPDATE learner 55000; DELETE learner 42501; exam/comments 55000; postgres sem grant → IMMUTABLE), lock da seção de comentários (curtida concorrente esperou 2,0 s e falhou com 23503; exclusão confirmou), outros usuários intactos, `DELETE FROM auth.users` depois OK, adopt por prefixo 0001–0021 e 0001–0022 → ledger 23 com `verify_chain('full')` ok [comando].

Correções de texto adotadas nesta versão (achados MINOR da verificação; vencem qualquer trecho anterior em contrário):

1. Assert de CI "toda tabela de `study` com FK para `auth.users` aparece no código da exclusão": comparar com a **união** do `prosrc` de `apagar_dados_da_conta`, `_recusa_editorial` e `apagar_lote_de_estudo` (sozinha, `apagar_dados_da_conta` não cita `content_revisions` nem `admin_actions`).
2. Teste "orçamento mínimo devolve `restante=true`": semear ≥ 20k linhas (com 1k tentativas o lote termina em ~70 ms com `restante=false`), ou testar a retomada com `p_limite=100` e contagens por tabela.
3. Contagens: cada lote acumula as contagens por tabela em `exclusoes_conta.contagens` na mesma transação; a chamada final **mescla** (soma) em vez de substituir; uma reexecução idempotente nunca zera o registro.
4. Volume de simulados/comentários: o lote também cobre `exam_feedback`, depois `exam_answers` em ordem `accepted_seq DESC` (exigido pela auto-FK `supersedes_event_id`), depois `exam_slots` e `exam_sessions`; fixture de desempenho com simulados completos de 170 questões (≥ 20k respostas; medido 1,49 s para 22,6k respostas + 7,5k feedback + 10k comentários na chamada final sem lote) e gate de 2 s por chamada. O preflight de produção mede a velocidade do host antes de ligar `ACCOUNT_DELETION_ENABLED`.
5. Adopt local por prefixo: além das sondas de existência, comparar uma impressão digital de `supabase_migrations.schema_migrations.statements` (ou do corpo aplicado) com a fonte para 0022/0023; se divergir (rascunho aplicado numa worktree), recusar com orientação para recriar o banco local. Só afeta o banco local.
6. Evidência de `safeupdate` em §4.7 atualizada conforme acima.
