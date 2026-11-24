# Fontes primárias e teoria enriquecida no banco local de estudos, com revisor declarado honestamente no `local_review`

Data: 2026-10-16 · Worktree: `nofluxo-dos-estudos-teste-design` · Complementa DEC-STUDY-010/012/014 e o plano `2026-10-15_estudos-conteudo-para-producao.md`
Estado: **v3 — aprovado para implementação** (revisões adversariais v1→v2 em §16 e convergência v2→v3 em §17, sem achados abertos); nenhum código escrito; nenhuma escrita no banco.
Alvo: somente o banco LOCAL compartilhado (`127.0.0.1:58422`, container `supabase_db_nofluxo-studies-local-20261012`), subject `cgu-infra-dev-20261013`.

## 0. Evidência usada e limites

Classes: **[lido]** = função/arquivo lido por inteiro; **[DB]** = consulta READ ONLY em 16/10/2026; **[revisor]** = achado de revisão adversarial, aceito sem reexecução por mim; **[inferido]** = consequência de leitura.

| Fato | Classe | Fonte |
|---|---|---|
| Subject `cgu-infra-dev-20261013` = `0794dbc3-08d1-54f7-9c0c-3bd18a56a519`; head `846d5609-2aa8-56a9-aec5-36db88d0fcdd` (rev. 99); 284 nós, 196 com tópico; 4096 adoções (3900 questões, 196 teorias), todas `mode='local_review'` | DB | `subject_heads`, `resolve_adoptions` |
| Teorias: 1 por nó; donas do subject dev, não compartilhadas; library head = adotada; `{summary, body_markdown}` (média 2868, máx. 4450 chars); 2–9 sources; `teaches` 1–6 keys; 1 placement `theory` | DB | idem |
| `generation_metadata` das teorias do head tem chaves `agent_review` (97), `author_file_sha256` (188), `independent_review_sha256` (94), `historical_agent_review`, `development_dataset`…; `author_label` inclui `Sol autor independente CGU …` | DB | idem |
| `prepareRevision` copia `payload`, `family_id`, `author_label`, `generation_metadata`, alinhamentos e sources, e gera `revision_id` aleatório | lido | `editorial.ts` |
| D15 do plano de produção exporta `generation_metadata` sem reescrita | revisor | plano 2026-10-15 §6.3 |
| Nenhuma source `law`; todas `revision_no=1` | DB | `sources`, `source_revisions` |
| Local em **0018**; 0019–0021 não aplicadas | DB | `schema_migrations` |
| Vetores do head 4292/4292; Voyage no mês 39.226/500.000 µUSD; 12 jobs `unknown`, 65 `pending` | DB | `search_*` |
| Chave `cgu-development-20261013`: `read, stage, validate, publish, load_development`; sem `read_library`/`shared_write` | DB | `editorial_keys` (sem segredo) |
| `.env.study-development` aponta `STUDY_REVIEW_APPROVAL`/`STUDY_AUTHOR_ROOT` para a outra worktree | lido (nomes/host) | arquivo local |
| API learner `:58430` (pid observado 47572) roda a partir da **outra** worktree (`~/.codex/.../backend`, `src/studies-http.ts`) | observado (`lsof`) + revisor | — |
| `materialize`: source sempre nova (`revision_no=1`, checksum do servidor); `content_sources` só com dono em rascunho; source publicada só citável por outro lote se citada no subject ou com `read_library` | lido | `editorial.ts`, 0001 |
| `AgentReviewValidator`: `provider`/`model` constantes Sol; `artifact()` exige `value.model==='gpt-6.1-sol'`; `publish` exige `receipt.provider/model === validator.provider/model` | lido | `agent-review.ts`, `editorial.ts` |
| `validationResultSchema` é `.strict()`; resultado que não parseia vira `uncertain` | lido | `validator.ts`, `editorial.ts validate` |
| `validate`: exceção do validador ⇒ job `unknown` e `VALIDATOR_UNAVAILABLE_RESERVATION_HELD`; novo `validate` no mesmo `batch_id` ⇒ `VALIDATION_OUTCOME_UNKNOWN`; processo morto deixa job `inflight` (`VALIDATION_IN_PROGRESS`) | lido | `editorial.ts validate` |
| `index_cgu_incremental.ts` grava em pasta versionada fixa (`cgu-design-index-20261014/`), começando por `index-before.json` antes dos asserts | lido + revisor | script |
| Pacotes de fonte: `scratchpad/qexp/srcpack_0.json`, `srcpack_1.json`, `srcpack_2_<index>.json` (20–23, 26 presentes; 24, 25, 27–29 em produção); por tópico `{index,node_id,sources:[{title,publisher,url,retrieved_at,license,locator,text,key_rules}], gaps?}`; ~96 sources nos já produzidos, 36 `copyrighted_paraphrased` | observado + revisor | scratchpad |
| Banco também recebe escritas de suítes Jest (fixtures) e tem recibos `local_review` de outros validadores (ex.: `fixture-no-api`, `deterministic-owner-metadata`) | revisor | `editorial_receipts` |

Limites: não executei MCP nem testes; contagem final de sources depende dos pacotes 24–29.

## 1. Objetivo

1. Para ~30 tópicos CGU (nós dos pacotes), gravar **sources primárias novas**: leis em texto literal (domínio público, só de domínios oficiais) e documentação técnica parafraseada ou de licença aberta, com `url`, `locator`, licença e `rights_notes`.
2. Publicar por tópico **uma nova revisão da teoria existente** com a seção **"Regras, condições e exceções"** fundamentada nessas fontes, citando-as (`content_sources`) e mantendo as fontes e o texto anteriores.
3. Adotar no head dev pelo fluxo editorial `local_review`, com **identidade de revisor declarada honestamente** (Claude Code subagent + modelo autodeclarado) e **proveniência de autoria reescrita** (sem herdar marcas Sol na parte ativa).
4. Reindexar (Voyage) as novas teorias.

Fora de escopo: questões novas, prod, Claude API, revisão de sources existentes, edição da outra worktree, migrações.

## 2. Decisões do mantenedor (16/10/2026)

- **D1** — artefatos `local_review` aceitam revisor `claude-code-subagent` registrando o modelo real; Sol continua válido para o histórico; nunca escrever Sol para trabalho de Claude.
- **D2** — mover o head dev é permitido; pausar a API learner `:58430` durante os lotes e reiniciá-la depois; não editar a outra worktree.
- **D3** — reindexação Voyage incremental aprovada.
- **D4** — sources NOVAS + 1 revisão NOVA de teoria por tópico, enriquecida e citando-as.

## 3. Mudança de código

### 3.1 O que a mudança garante (e o que não garante)

O rótulo do revisor é **autodeclarado e procedimentalmente verificado**, não provado criptograficamente: o validador confere que o artefato, o relatório e a saída bruta do subagente são consistentes entre si e com o pacote (hashes), e que nada declara Sol. Ele **não** é fronteira de segurança: outros scripts/testes definem validadores `local_review` e o banco já contém recibos de `fixture-no-api` e `deterministic-owner-metadata`. O objetivo é impedir proveniência falsa por descuido e tornar a evidência auditável, não impedir um operador malicioso.

### 3.2 Perfis

Em `backend/src/services/studies/agent-review.ts`:

```ts
type ReviewProfile =
  | {kind:'sol-legacy'; provider:'offline-agent-artifact'; model:'gpt-6.1-sol'}
  | {kind:'claude-code-subagent'; provider:'claude-code-subagent'; model:string};
```

- `provider` do perfil Claude = `'claude-code-subagent'`, igual ao `validator` usado pelo plano de produção (alinhamento de strings).
- `provider`/`model` passam a `readonly` definidos no construtor: `new AgentReviewValidator(authorRoot, approvalPath, profile?)`; sem perfil ⇒ `sol-legacy` (testes e scripts atuais inalterados).
- `studies-mcp.ts`:
  - `STUDY_REVIEW_PROFILE` ∈ {ausente, `sol-legacy`, `claude-code-subagent`}; outro valor ⇒ recusa no startup (`UNKNOWN_REVIEW_PROFILE`);
  - qualquer `STUDY_REVIEW_PROFILE`/`STUDY_REVIEW_MODEL` definido com `STUDY_VALIDATOR≠local_review` ⇒ recusa (`REVIEW_PROFILE_REQUIRES_LOCAL_REVIEW`);
  - perfil Claude exige `STUDY_REVIEW_MODEL` com `^claude-[a-z0-9]+(-[a-z0-9.]+)*$` (recusa `gpt-*`, vazio, `unknown`);
  - descrição de `studies_validate_batch` sem "pinned Sol artifacts".
- Perfil fixo por processo (o `publish` compara provider/model do recibo).

### 3.3 Artefatos (schema v3) e verificação

Registro `review-registry.json` (perfil Claude):

```json
{"schema_version":3,"overall":"pass",
 "evidence_class":"independent_agent_review_not_API_semantic_receipt",
 "manifests":[{
   "file":"manifests/batch-01.json","manifest_hash":"…","packet_hash":"…",
   "subject_id":"…","expected_release_id":"…","release_id":"…","batch_id":"…","batch_version":1,
   "reviewer":{"validator":"claude-code-subagent","model_requested":"opus","model_self_reported":"claude-opus-5-5",
     "agent_type":"study-theory-source-reviewer","rubric_version":"theory-source-rubric-v1",
     "rubric_file":"rubric/theory-source-rubric-v1.md","rubric_sha256":"…"},
   "raw_output_file":"review-raw/batch-01.r1.json","raw_output_sha256":"…",
   "review_file":"review-files/batch-01.json","review_sha256":"…",
   "revision_outcomes":[{"revision_id":"…","decision":"pass","answer":null,"reviewed_packet_content_hash":"…","reason":"…"}],
   "topic_outcomes":[]}]}
```

Regras (perfil Claude, só caminho detalhado):
1. v3 **proíbe** `model` no topo do registro (o `artifact()` atual exige `value.model`; passa a exigir `schema_version===3 && !('model' in value)` no perfil Claude e o comportamento atual no Sol). Sem fallback de nível de artefato: `reviewer`, `review_file` e `raw_output_file` são **por entrada de manifesto**.
2. **Exatamente uma** entrada por `manifest_hash` (`REVIEW_MANIFEST_AMBIGUOUS`).
3. Só campos estruturados, por igualdade (sem varredura de texto livre — evita falsos positivos como "solicitação", "solução", "isolamento"): `reviewer.validator==='claude-code-subagent'`; `reviewer.model_self_reported===STUDY_REVIEW_MODEL`; `raw.self_reported_model===reviewer.model_self_reported`; `report.reviewer` deep-equal a `reviewer`; nenhum desses campos, nem `report.model`/`raw.model` se presentes, pode ser `gpt-6.1-sol` ⇒ senão `REVIEW_PROFILE_MISMATCH`.
4. `sha256(rubric_file)===rubric_sha256`; `sha256(raw_output_file)===raw_output_sha256`; a saída bruta (JSON devolvido pelo subagente, sem edição) contém `self_reported_model` igual a `model_self_reported`, `packet_hash`, `manifest_hash` e, por revisão, `{revision_id, decision, reviewed_packet_content_hash}` — tudo idêntico a `revision_outcomes` (`REVIEW_RAW_MISMATCH`). O modelo é o autodeclarado pelo subagente na saída bruta (ou o modelo resolvido registrado pelo Workflow, se disponível); `unknown` ⇒ recusa.
5. O relatório (`review_file`) liga `packet_hash` **e** `manifest_hash` ao pacote atual (impede reaproveitar relatório de outro lote: `REVIEW_REPORT_REUSED`).
6. Alvos com proveniência Sol (checagem de **chaves de topo** e strings explícitas, não substring profunda): para cada revisão-alvo, `generation_metadata` com chave de topo em {`agent_review`, `author_file_sha256`, `independent_review_sha256`, `historical_agent_review`, `historical_author_file_sha256`, `acceptance_campaign`}, ou `author_label` igual a/iniciado por `Sol ` ou contendo `gpt-6.1-sol`, ou qualquer valor string `gpt-6.1-sol` na parte ativa (tudo exceto `prior_revision`) ⇒ `REVIEW_PROFILE_MISMATCH` (§6.2 reescreve esses campos; `source_enrichment.author.author_output_sha256` não colide).
7. `answer===null` para teoria; demais checagens do `detailed()` atual mantidas.
8. Identidade no recibo **sem** mexer no esquema estrito: o resultado devolvido continua no formato de `validationResultSchema`; a identidade vai em `result.reason`/`items[].reason` ("Claude Code subagent artifact replay (model claude-opus-5-5); not Claude API semantic validation") e nas colunas `editorial_receipts.provider='claude-code-subagent'`, `model='claude-opus-5-5'`. `validator.ts` e `editorial.ts` **não** mudam.
9. **Falha sem envenenar o lote**: no perfil Claude, **todo** erro — divergência de artefato, arquivo ausente/ilegível (I/O), JSON inválido, e também o ramo legado não detalhado (manifesto sem `packet_hash`) — é capturado e devolvido como `{decision:'fail', items:[], topics:[], reason:'ARTIFACT_MISMATCH:<código>'}` (recibo `fail`, lote volta a `staged`, revalidável); o validador Claude **nunca** lança. O perfil Sol mantém o comportamento atual. Além disso o driver roda o validador em processo antes (§7).

### 3.4 Arquivos

| Arquivo | Mudança |
|---|---|
| `backend/src/services/studies/agent-review.ts` | perfis; construtor; `artifact()` por perfil; `detailed()` v3 (regras 1–9) |
| `backend/src/studies-mcp.ts` | variáveis e recusas de §3.2 |
| `scripts/studies/index_cgu_incremental.ts` | argumento obrigatório `--output-dir <pasta>` (padrão antigo só com flag explícita `--legacy-output`); `index-before.json` gravado **depois** dos asserts iniciais |
| `backend/tests-ts/studies-agent-review.test.ts` | §3.5 |
| `backend/tests-ts/studies-development-guards.test.ts` | caso de recibo Claude no guard |
| `docs/nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md` | perfil, variáveis, v3 |

`validator.ts`, `editorial.ts`, `contracts.ts`: sem mudança.

### 3.5 Testes

Executados só contra subjects de fixture criados pela suíte (padrão `cgu-infra-dev-learner-test-<uuid>`, como as suítes atuais), **nunca** o subject dev real e **nunca** durante a janela de lotes (§8). A suíte salva e restaura `STUDY_REVIEW_PROFILE`, `STUDY_REVIEW_MODEL`, `STUDY_REVIEW_APPROVAL`, `STUDY_VALIDATOR`, `STUDY_ALLOW_LOCAL_REVIEW`.

1. Regressão: testes Sol atuais (`studies-agent-review`, `studies-review-packet-v2`, `studies-review-taxonomy-candidate`, `studies-development-guards`, `studies-editorial`) verdes sem alteração.
2. Claude v3 válido (2 teorias sintéticas) passa; `provider/model` do validador = `claude-code-subagent`/`claude-opus-5-5`; nenhuma razão contém "Sol".
3. Recusas (retornam `fail` com razão `ARTIFACT_MISMATCH:<código>`, não lançam; incluir arquivo ausente e ramo legado sem `packet_hash`): registro com `model` no topo; duas entradas para o mesmo `manifest_hash`; `reviewer` com `gpt-6.1-sol`; `model_self_reported`≠env; `rubric_sha256`/`raw_output_sha256` divergentes; saída bruta com decisão/digest diferente; relatório de outro lote; alvo com `author_label` Sol; alvo com `agent_review` ativo; teoria com `answer` não nulo. Não-recusas: payload/razões com "solicitação", "solução", "isolamento" passam; metadata com `source_enrichment.author.author_output_sha256` passa.
4. Combinações: processo Sol + registro v3 ⇒ recusa; processo Claude + registro Sol ⇒ recusa; perfil desconhecido ⇒ startup recusa; perfil definido com `STUDY_VALIDATOR=claude` ⇒ recusa.
5. Banco (fixture): stage→validate→publish Claude grava recibo `provider='claude-code-subagent'`, `model='claude-opus-5-5'`, `mode='local_review'`; publish por processo Sol de lote validado por Claude ⇒ `VALIDATION_RECEIPT_STALE`; validação `fail` não deixa job `unknown`/`inflight` e permite revalidar.
6. `index_cgu_incremental.ts` sem `--output-dir` recusa; type-check do backend.

## 4. Sources: contrato de entrada e mapeamento

Entrada: `srcpack_0.json`, `srcpack_1.json`, `srcpack_2_<index>.json` (um por tópico 20–29), copiados e congelados (sha) em `srcpacks/`. O `plan` recusa se faltar tópico esperado ou se o JSON não parsear. `gaps` de cada tópico vão ao autor (não inventar regra sem fonte) e ao revisor.

| `license` | `kind` | `excerpt` | Regras extras |
|---|---|---|---|
| `public_domain_official_act` | `law` | literal; supressões `[...]` | só domínios oficiais (`planalto.gov.br`, `in.gov.br`, `gov.br`, `camara.leg.br`, `senado.leg.br`, `tcu.gov.br`, `cgu.gov.br`); conferir dispositivos **revogados/vetados/tachados** (a extração do Planalto perde o tachado) e "Redação dada por…" (ex.: Lei 12.711 tem 8) — usar a redação vigente, marcar `(Redação dada pela Lei X)` no excerto e recusar dispositivo revogado como regra vigente |
| `open_license:U.S. Government work (17 U.S.C. § 105)` (NIST etc.) | `author_reference` | literal ou paráfrase | domínio público nos EUA; `rights_notes` registra 17 U.S.C. § 105 |
| `open_license:<outra>` | `author_reference` | literal ou paráfrase | licença + atribuição |
| `copyrighted_paraphrased` | `author_reference` | **paráfrase** | §4.1 |
| normas pagas (ISO/ABNT etc. sem acesso público) | — | — | **excluídas** |

`key` = `cgu-src-20261016-<slug>-<n>`; `url` https; `locator` do pacote (+ "(paráfrase)"); `reference_date` = `retrieved_at`; `key_rules` não entram no excerto. **Constituição**: uma única source `cgu-src-20261016-cf88-<tópico>` por tópico com só os artigos usados (decisão: não deduplicar entre tópicos, porque cada excerto é um recorte diferente e o checksum é por recorte; a URL repetida é aceitável).

### 4.1 Paráfrases de material protegido (36 das ~96 sources)

- O texto original capturado é guardado **fora do Git** (`supabase/study-content/cgu-source-enrichment-20261016/private-originals/`, adicionado ao `.git/info/exclude` local, nunca commitado) e entregue ao revisor junto com a paráfrase.
- Checagem mecânica no `plan`: nenhuma sequência de **8+ palavras** (normalizadas) em comum entre paráfrase e original; falha ⇒ source volta ao autor.
- `rights_notes` termina com `paraphrase_fidelity=reviewed_against_original` (revisor viu o original e aprovou) ou `=unverified` (original indisponível); `unverified` só é aceito se o tópico tiver ao menos uma source `law`/aberta para cada regra que a cita; caso contrário a regra sai. Aplicação mecânica no `build`: cada item da seção de regras precisa de ≥1 citação `[F<n>, …]`; todo item que cita uma source `unverified` precisa citar também uma source `law`/aberta; violação ⇒ recusa do tópico. A mesma regra consta da rubrica (§6.3).

## 5. Tamanho, lotes e heads

- Limites: excerto ≤ 200.000 chars; manifesto ≤ 2.000.000 bytes; ≤ 30 sources, ≤ 100 contents/alvos; `nodes` completo (~70 KB).
- ~3,2–4,4 sources/tópico ⇒ ~100–130 ⇒ **4–5 lotes**, empacotamento first-fit por tópico (teto 30 sources, 1,5 MB). Tópico removido de um lote leva junto suas sources (nenhuma source órfã no manifesto).
- Heads sequenciais: lote N+1 só é preparado após publicar o N.

## 6. Autoria, proveniência e revisão

### 6.1 Autor (Sonnet)

Subagente `model:'sonnet'` por tópico, seguindo `GUIA-AUTORIA-QUESTOES.md` (teoria): **preserva o corpo atual byte a byte** e acrescenta ao final `## Regras, condições e exceções` (itens curtos regra → condição → exceção/prazo/competência, cada um com `[F<n>, locator]`); sem HTML/autolinks; corpo total ≤ 7.500 chars; `summary` pode ganhar uma frase. Saída `authors/<tópico>.json` com payload, citações e `self_reported_model`.

Assert mecânico no `build`: `new.body_markdown.startsWith(old.body_markdown)` e a diferença começa por `\n\n## Regras, condições e exceções`; senão recusa.

### 6.2 Proveniência reescrita (bloqueador da v1)

Para cada revisão nova o driver **substitui** o que `prepareRevision` clonou:
- `revision_id` = UUIDv5 planejado (sobrescreve o aleatório);
- `author_label` = `claude-code-subagent enrichment of <item_id> (author <model>)`;
- `generation_metadata` =
  ```json
  {"prior_revision":{"revision_id":"<anterior>","generation_metadata_sha256":"<sha256 do JSON canônico anterior>"},
   "source_enrichment":{"run":"cgu-source-enrichment-20261016",
     "author":{"validator":"claude-code-subagent","model_self_reported":"…","author_output_sha256":"…"},
     "reviewer":{"validator":"claude-code-subagent","model_self_reported":"…","rubric_version":"theory-source-rubric-v1"},
     "new_source_revision_ids":["…"]},
   "authoring_run":"cgu-source-enrichment-20261016","original_material":true,"official_question_reproduction":false,
   "syllabus_key":"<se existia>","development_dataset":true,"claude_api_validation":"pending"}
  ```
  `authoring_run`, `original_material:true` e `official_question_reproduction:false` acompanham a whitelist de metadata do plano de produção. Nenhuma chave de topo `agent_review`, `author_file_sha256`, `independent_review_sha256`, `historical_*`, `acceptance_campaign`, nem string `gpt-6.1-sol` na parte ativa; o bloco anterior só é referenciado por hash (o conteúdo continua na revisão anterior, imutável).
- O contexto do subject dev (`provenance:'offline_sol_artifact_replay'`) **não** é alterado; registrado em `LOAD-RESULTS.json` (o exportador de prod já o substitui por `prod_overrides`).

### 6.3 Revisor (Opus)

Subagente `model:'opus'`, sem ferramentas, independente do autor. Recebe: o `packet.content[i]` do preview (payload novo, alinhamentos, contratos, excertos **integrais**), o **payload anterior e o diff**, os originais privados das paráfrases (§4.1), `gaps` e a rubrica `theory-source-rubric-v1` (cada regra fiel ao excerto citado; nenhuma regra sem fonte; dispositivos revogados/redação vigente; paráfrase não literal; regra apoiada só em paráfrase `unverified` sem source `law`/aberta = reprovação; nada removido do corpo anterior; escopo/objetivos do contrato). Devolve JSON (saída bruta salva sem edição) com `self_reported_model`, `packet_hash`, `manifest_hash` e por revisão `{revision_id, decision, reviewed_packet_content_hash, findings}`. `fail` ⇒ autor corrige ⇒ `studies_replace_batch` ⇒ novo preview ⇒ nova revisão (até 2 rodadas; depois o tópico sai do lote com suas sources).

Recibos: `local_review` (`editorial_receipts`, 24 h) e `editorial_publication_modes.mode='local_review'`. Não é `agent_semantic` nem Claude API.

## 7. Driver `scripts/studies/enrich_sources.ts`

Cliente MCP allow-listed (padrão `cgu_development.cjs`), ferramentas: `studies_subjects, studies_tree, studies_inventory, studies_content, studies_prepare_batch, studies_prepare_revision, studies_stage_batch, studies_replace_batch, studies_preview_batch, studies_validate_batch, studies_publish_batch, studies_recover_batch`. Sem SQL de escrita. Ambiente do filho: como o `dotenv` do MCP **repõe** variáveis ausentes a partir de `.env.study-development` (que aponta `STUDY_REVIEW_APPROVAL`/`STUDY_AUTHOR_ROOT` para a outra worktree), apagar não basta: o driver define **valores explícitos e absolutos** para `STUDY_ENV_FILE`, `STUDY_VALIDATOR=local_review`, `STUDY_ALLOW_LOCAL_REVIEW=true`, `STUDY_REVIEW_PROFILE=claude-code-subagent`, `STUDY_REVIEW_MODEL`, `STUDY_REVIEW_APPROVAL=<esta pasta>/review-registry.json` e `STUDY_AUTHOR_ROOT=<esta pasta>` (dotenv não sobrescreve variáveis definidas); antes de cada sessão, a ação `snapshot` confirma que os caminhos efetivos estão sob esta worktree. `.env.study-development` não é editado.

IDs determinísticos: UUIDv5 com namespace próprio e nomes com **prefixo de tipo** — `source:<key>`, `source_revision:<key>`, `theory_revision:<item_id>:r<round>`, `release:enrich-<n>:a<attempt>` —; **não** reutilizar `uid()` de `cgu_development.cjs` (seus nomes `release:<i>` já existem no banco). Revisão corretiva/rodada nova muda `round`/`attempt` no nome. `batch_id`/`version` persistidos em `registry.json` após cada chamada; antes de qualquer `stage`, o driver chama `studies_recover_batch` do lote registrado e só reestagia se o lote não existir ou estiver irrecuperável (§ recuperação).

Ações (`backend/node_modules/.bin/tsx scripts/studies/enrich_sources.ts <ação> [lote]`):
1. `plan` — congela pacotes, valida (§4, §4.1), empacota (§5), UUIDv5 (`nofluxo-cgu-source-enrichment-20261016:<chave>`) para sources, revisões, releases; `plan.json`.
2. `build <n>` — head = `expected_release_id` (via `studies_tree`); `studies_prepare_batch`; por tópico `studies_prepare_revision` + §6.1/§6.2 (payload, `revision_id`, `author_label`, metadata), `sources` = antigas + novas, `placements` = atuais copiados na mesma ordem; `manifest.sources`; pré-check `parseManifest` e bytes; grava manifesto + sha.
3. `stage <n>` — `studies_stage_batch` (`idempotency_key='cgu-src-enrich-20261016-<n>'`, ou `-<n>-r<k>` na recuperação); `studies_preview_batch`; asserts (`grounding`, alvos = teorias do lote, `carried_validation` todo `local_review`, `new_topic_revision_ids=[]`); grava preview completo só localmente (fora do Git) e versiona `previews/batch-<n>.summary.json` (hashes, ids, contagens).
4. `review-input <n>` / `register <n>` — `review-input` monta a entrada do revisor já com `packet_hash`, `manifest_hash` e cada `reviewed_packet_content_hash` **pré-calculados**, para eco literal (o revisor não calcula hashes). Após a revisão (Workflow/subagente fora do driver), `register` valida a saída bruta, roda a **checagem de 8 palavras** da saída bruta contra os originais privados (§4.1) — se houver trecho protegido, a revisão é refeita com instrução de não citar o original, ou a saída bruta fica fora do Git e só seu sha é versionado — e faz **upsert por `manifest_hash`** no registro (nunca duplica).
5. `publish <n>` — (a) roda `studies_preview_batch` de novo e exige `digest(packet)===packet_hash` registrado (senão nova revisão); (b) roda `new AgentReviewValidator(…, perfil Claude).validate(packet)` **em processo** e exige `pass`; (c) `studies_validate_batch` (espera `pass`, `mode=local_review`, provider `claude-code-subagent`); (d) `studies_publish_batch` na mesma execução; erros genéricos de lock (`lock_timeout` 5 s) ⇒ `studies_recover_batch` e nova tentativa de `publish` (idempotente; até 3 vezes com espera); grava `published/batch-<n>.json` e confere inventário (4096; 196 teorias) e novo head.
6. `snapshot` — só leitura.

Recuperação documentada: lote com job `unknown`/`inflight` (processo morto) não é reaproveitado: novo `idempotency_key` `-<n>-r<k>` com os **mesmos** IDs determinísticos (o lote antigo nunca publicou, então os IDs estão livres), novo preview/revisão. `SUBJECT_HEAD_CONFLICT` ⇒ parar e investigar escritor concorrente. Retirar um tópico de um lote (fail ou decisão) muda manifesto e `packet_hash`: `studies_replace_batch` com o manifesto reduzido (sem as sources do tópico), novo preview e **nova revisão completa** dos tópicos restantes; aprovações anteriores daquele lote não são reaproveitadas.

## 8. Operação

1. **Preflight (só leitura)**: head esperado; modos do head todos `local_review`; vetores 4292/4292; `pg_stat_activity` sem sessões de Jest/scripts no banco (`application_name`, `query`); outra worktree sem execução ativa (confirmar com o mantenedor); suítes de teste não rodando durante a janela.
2. **Pausar a API learner** (pertence à outra worktree): registrar `lsof -nP -iTCP:58430 -sTCP:LISTEN`, `ps -o pid,command -p <pid>`, `lsof -a -p <pid> -d cwd` (cwd) e variáveis relevantes (`ps eww <pid>`, sem gravar valores de segredo) em `runtime/learner-api-before.json` (fora do Git); parar com `kill <pid>`; ao final reiniciar com o **mesmo comando, cwd e arquivo de env** registrados e conferir que escuta em `:58430`. Nada é editado na outra worktree.
3. **Lotes** 1..N: `build → stage → review-input → (revisão) → register → publish`, em sequência.
4. **Voyage**: a troca de head já cria `search_documents` e jobs `pending`; rodar `index_cgu_incremental.ts --execute-local-index --output-dir supabase/study-content/cgu-source-enrichment-20261016/index`. Custo ≈ 30 docs × 2 k tokens × 0,06 µUSD ≈ 3.600 µUSD. Contingência: falha do provider ⇒ jobs `unknown` ficam com reserva e **não** são re-tentados automaticamente; registrar e decidir reconciliação manual com o mantenedor; enquanto isso a busca degrada para lexical.
5. Reiniciar a API learner; smoke `GET` de uma teoria enriquecida.
6. `LOAD-RESULTS.json`: novo head, IDs, lotes, recibos, e lista de scripts que fixam o head antigo e vão falhar até atualização (`audit_cgu_activation.ts`, `verify_cgu_development.py`, scripts de aceitação da outra worktree).

## 9. Arquivos

Versionados em `supabase/study-content/cgu-source-enrichment-20261016/`: `AUTHORIZATION.json`, `RIGHTS.md` (licença por source, paráfrases e `paraphrase_fidelity`), `srcpacks/` (congelados + sha), `plan.json`, `authors/`, `manifests/`, `previews/*.summary.json`, `review-input/` (sem originais protegidos), `rubric/theory-source-rubric-v1.md`, `review-raw/` (saídas brutas/journal), `review-files/`, `review-registry.json`, `registry.json`, `published/`, `index/`, `LOAD-RESULTS.json`.
Não versionados: `private-originals/`, previews completos, `runtime/`. Nada de segredo/JWT/caminho de `.env`.

## 10. Verificação (SQL READ ONLY)

```sql
BEGIN READ ONLY;
-- head novo
SELECT h.release_id, r.revision_no FROM study.subject_heads h JOIN study.curriculum_releases r ON r.id=h.release_id
 WHERE h.subject_id='0794dbc3-08d1-54f7-9c0c-3bd18a56a519';
-- diff de adoções: só itens enriquecidos mudam, com placements idênticos
WITH o AS (SELECT * FROM study.resolve_adoptions('846d5609-2aa8-56a9-aec5-36db88d0fcdd')),
     n AS (SELECT * FROM study.resolve_adoptions('<novo head>'))
SELECT count(*) FILTER (WHERE o.revision_id<>n.revision_id) changed,
       count(*) FILTER (WHERE o.revision_id<>n.revision_id AND NOT (o.placements @> n.placements AND n.placements @> o.placements)) placement_changed,  -- comparação sem ordem; o driver também copia na mesma ordem
       count(*) FILTER (WHERE o.item_id IS NULL OR n.item_id IS NULL) membership_changed,
       bool_and(o.revision_id=n.revision_id OR r.generation_metadata ? 'source_enrichment') only_enriched
FROM o FULL JOIN n USING(item_id) LEFT JOIN study.content_revisions r ON r.id=n.revision_id;  -- ~30 | 0 | 0 | t
-- cada revisão enriquecida: ≥1 source nova, fontes anteriores mantidas, integridade, seção, library head
SELECT r.id,
  count(*) FILTER (WHERE s.source_key LIKE 'cgu-src-20261016-%') n_new,
  bool_and(sr.status='published' AND sr.checksum=encode(sha256(convert_to(sr.excerpt,'UTF8')),'hex')) integ,
  (SELECT bool_and(EXISTS(SELECT 1 FROM study.content_sources c2 WHERE c2.content_revision_id=r.id AND c2.source_revision_id=c1.source_revision_id AND c2.locator=c1.locator))
     FROM study.content_sources c1 WHERE c1.content_revision_id=(r.generation_metadata->'prior_revision'->>'revision_id')::uuid) prior_kept,
  position('## Regras, condições e exceções' in r.payload->>'body_markdown')>0 secao,
  EXISTS(SELECT 1 FROM study.library_bindings b WHERE b.item_id=r.item_id AND b.valid_to_seq IS NULL AND b.revision_id=r.id) lib_head
FROM study.content_revisions r JOIN study.content_sources cs ON cs.content_revision_id=r.id
JOIN study.source_revisions sr ON sr.id=cs.source_revision_id JOIN study.sources s ON s.id=sr.source_id
WHERE r.generation_metadata ? 'source_enrichment' GROUP BY r.id;            -- n_new≥1, integ/prior_kept/secao/lib_head = t
-- proveniência: nenhuma marca Sol ativa
SELECT count(*) FROM study.content_revisions r WHERE r.generation_metadata ? 'source_enrichment'
 AND (r.author_label LIKE 'Sol %' OR r.author_label LIKE '%gpt-6.1-sol%'
   OR r.generation_metadata ?| ARRAY['agent_review','author_file_sha256','independent_review_sha256','historical_agent_review','historical_author_file_sha256','acceptance_campaign']
   OR EXISTS(SELECT 1 FROM jsonb_path_query(r.generation_metadata - 'prior_revision','lax $.**') v WHERE v = '"gpt-6.1-sol"'::jsonb));  -- 0 (chaves de topo + string exata; sem substring)
-- recibos
SELECT pm.mode, er.provider, er.model, count(*) FROM study.editorial_publication_modes pm
 JOIN study.editorial_receipts er ON er.id=pm.receipt_id JOIN study.content_revisions r ON r.id=pm.revision_id
 WHERE r.generation_metadata ? 'source_enrichment' GROUP BY 1,2,3;          -- local_review | claude-code-subagent | claude-opus-5-5
SELECT r.kind, count(*) FROM study.resolve_adoptions('<novo head>') a JOIN study.content_revisions r ON r.id=a.revision_id GROUP BY 1; -- 3900/196
SELECT s.kind, count(*) FROM study.sources s WHERE s.source_key LIKE 'cgu-src-20261016-%' GROUP BY 1;
-- vetores
WITH cur AS (SELECT revision_id FROM study.resolve_adoptions('<novo head>') UNION
  SELECT topic_revision_id FROM study.curriculum_nodes WHERE release_id='<novo head>' AND topic_revision_id IS NOT NULL)
SELECT count(*), count(v.text_hash) FROM cur JOIN study.search_documents d ON d.revision_id=cur.revision_id
 LEFT JOIN study.search_vectors v ON v.text_hash=d.text_hash AND v.input_type='document' AND v.profile_id='voyage-4-512-v1'; -- 4292/4292
ROLLBACK;
```

Mais: `studies_inventory` adotado = 4096; `studies_content` de uma teoria nova mostra as sources novas; testes da §3.5 verdes.

## 11. KB e documentação

- `docs/nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md` (perfil, variáveis, v3, recuperação) e `PRODUCAO-CONTEUDO.md` (novas revisões entram na campanha; `RIGHTS.md`).
- `docs/kb/subsystems/data-ingestion-and-schema.md` e `backend-api-and-motor2.md`; `docs/kb/INDEX.md` (contagens de sources/teorias); `npm run kb:check` e snapshot; registrar no relatório a consulta `npm run kb:query -- "study editorial publish source revision theory local_review"` usada no desenho.
- `PROJECT_WIDE_DECISIONS.md`: nota sob DEC-STUDY-014 registrando D1–D4.
- Ao concluir, mover este plano para `plans/_implemented/`.

## 12. Interação com o plano de produção (2026-10-15)

- **Gate duro**: o enriquecimento só roda **antes** do congelamento da etapa 1 da campanha de validação daquele plano; se a etapa 1 já tiver congelado pacotes contendo essas teorias, é obrigatório re-empacotar esses nós (decisão explícita do mantenedor registrada em `LOAD-RESULTS.json`). O exportador exige veredito `agent_semantic` com `review_hash` igual para cada revisão final; as ~30 revisões novas precisam de veredito próprio.
- `validator`/provider: perfil Claude usa `claude-code-subagent`, mesma string do plano de produção.
- O bundle leva as sources citadas: `RIGHTS.md` e `rights_notes` são pré-requisito do export; paráfrases `unverified` precisam de decisão antes de prod.
- `generation_metadata` reescrito (§6.2) é exportado como está (D15) sem marcas Sol na parte ativa.
- Gate de cobertura inalterado; export continua bloqueado até o `adopt` local de 0019–0021 (este plano não aplica migrações).

## 13. Riscos

| Risco | Mitigação |
|---|---|
| Proveniência Sol herdada pelo clone | §6.2 + regra 6 de §3.3 + consulta de §10 |
| Rótulo do revisor tido como prova | §3.1: autodeclarado e consistente por hash; saída bruta e rubrica versionadas; não é fronteira de segurança |
| Resultado `uncertain` por esquema estrito | identidade só em `reason` e colunas do recibo (§3.3 item 8) |
| Lote envenenado por exceção/processo morto | validação em processo antes; divergência ⇒ `fail`; recuperação `-r<k>` |
| Paráfrase que copia original / sem verificação | originais privados ao revisor; checagem de 8 palavras; `paraphrase_fidelity` |
| Dispositivo revogado ou redação antiga | domínio oficial; checagem de tachado/"Redação dada"; rubrica |
| Texto anterior perdido | assert `startsWith` + diff ao revisor |
| `BATCH_TOO_LARGE`/30 sources | pré-check e empacotamento com folga |
| Escritores concorrentes (Jest, outra worktree, learner) | preflight `pg_stat_activity`; API pausada; retry idempotente do publish; `SUBJECT_HEAD_CONFLICT` para |
| Evidência DEC-STUDY-012 sobrescrita pelo indexador | `--output-dir` obrigatório |
| Falha Voyage | jobs `unknown` sem retry; busca lexical; decisão manual |
| Scripts que fixam head quebram | listados em `LOAD-RESULTS.json` |
| Bundle de prod sem veredito | gate de §12 |
| SQL direto | proibido (`legacy_structural` quebraria validações futuras) |

## 14. Rollback

Insert-only: nada é apagado. Desfazer = publicar **revisão corretiva** do mesmo item (payload e sources anteriores, metadata com `prior_revision`) em novo lote revisado; o histórico preserva tudo. Sources sem citação adotada ficam inertes e fora do bundle. Reverter o código é revert de commit; recibos Claude gravados permanecem como histórico.

## 15. Questões abertas

1. Se o Workflow expuser o modelo resolvido, ele substitui o autodeclarado em `model_self_reported`? Proposta: guardar os dois; recusar divergência.
2. Revisor deve sinalizar questões existentes do tópico contraditórias às novas regras? Proposta: `findings` não bloqueante, listado em `LOAD-RESULTS.json` para triagem.

## 16. Revisão (v2) — achado → resolução

| # | Achado (revisores) | Resolução |
|---|---|---|
| B1 | Clone herda `author_label`/`generation_metadata` com marcas Sol (94 teorias com `agent_review.model='gpt-6.1-sol'`), exportadas verbatim (D15) | §6.2 reescreve `revision_id` (UUIDv5), `author_label` e metadata (`prior_revision` por hash + `source_enrichment`); §3.3 regra 6 recusa alvo com Sol ativo; teste em §3.5(3); consulta em §10 |
| M2 | `validationResultSchema` estrito ⇒ `uncertain` se `reviewer` entrar em `results` | §3.3 item 8: identidade em `reason` e colunas `provider/model`; `validator.ts`/`editorial.ts` intactos |
| M3 | Overclaim de honestidade; hashes decorativos; validador não é fronteira | §3.1 reescrito; §3.3 item 4: rubrica e saída bruta versionadas e verificadas por hash, modelo autodeclarado cruzado com `revision_outcomes`, `unknown` recusado; §9 versiona `review-raw/` |
| M4 | Exceção do validador envenena o lote; processo morto deixa `inflight` | §3.3 item 9 (`fail` em vez de exceção); §7 passo 5(a) validação em processo; `register` com upsert; recuperação `-<n>-r<k>` com mesmos IDs; texto falso da v1 removido |
| M5 | Indexador grava em pasta versionada de DEC-STUDY-012 e antes dos asserts | §3.4 `--output-dir` obrigatório e `index-before` após asserts; §8.4 usa pasta própria |
| M6 | Paráfrases não verificáveis; normas pagas; leis fora de domínio oficial; dispositivos revogados/tachados | §4 (domínios oficiais, exclusão de normas pagas, redação vigente) e §4.1 (originais privados, checagem 8 palavras, `paraphrase_fidelity`); rubrica em §6.3 |
| m1 | Reviewer por entrada; uma entrada por `manifest_hash`; sem fallback; proibir `model` no topo | §3.3 itens 1–2 |
| m2 | Relatório deve ligar `packet_hash`+`manifest_hash` | §3.3 item 5; teste de reuso |
| m3 | Higiene de ambiente | §3.2 (perfil desconhecido, perfil com validador não local), §7 (driver define/apaga `STUDY_REVIEW_*`), §3.5 (lista de restauração) |
| m4 | Testes só em fixtures, fora da janela; casos faltantes | §3.5 (padrão de fixture, combinações Sol/Claude, razões sem "Sol", recibo armazenado, perfil desconhecido, metadata) |
| m5 | "Nada removido" sem verificação | §6.1 assert `startsWith`; payload anterior + diff ao revisor (§6.3) |
| m6 | SQL de verificação incompleta | §10: diff de adoções, ≥1 source nova, fontes anteriores mantidas, library head, filtro `profile_id`, consulta de proveniência |
| m7 | API learner é da outra worktree | §0 e §8.2: registrar comando/cwd/env antes de parar e reiniciar igual; pausa mantida por D2 |
| m8 | Escritores concorrentes e `lock_timeout` | §8.1 `pg_stat_activity`; §7 retry idempotente do publish |
| m9 | Falha Voyage | §8.4 contingência |
| m10 | Contrato de entrada real e `gaps`; Constituição; NIST | §4 (arquivos `srcpack_0/1`, `srcpack_2_<index>`; `gaps`; CF por tópico; 17 U.S.C. § 105) |
| m11 | Tópico removido deixa sources | §5 e §6.3 |
| m12 | Não versionar previews completos | §7 passo 3 e §9 (`*.summary.json`) |
| m13 | Scripts que fixam head | §8.6 |
| m14 | Gate vs campanha de prod; string do provider | §12 e §3.2 (`claude-code-subagent`) |
| m15 | `PRODUCAO-CONTEUDO.md`, contagens do INDEX, registro do kb:query | §11 |
| m16 | Contexto do subject com `offline_sol_artifact_replay` | §6.2: registrado, não alterado |

## 17. Revisão (v3) — achado → resolução (convergência)

| # | Achado | Resolução |
|---|---|---|
| N1 (blocker) | `source_enrichment.author.author_file_sha256` colidia com a regra 6 e com a consulta de §10 | renomeado para `author_output_sha256` (§6.2); regra 6 (§3.3) e §10 checam **chaves de topo** + string exata `gpt-6.1-sol` + `author_label` `Sol …`, sem substring profunda; teste de não-recusa em §3.5(3) |
| N2 (major) | Varredura de substring `sol` gera falso positivo em português | regra 3 (§3.3) compara só campos estruturados (`reviewer.*`, `self_reported_model`, `report.reviewer`, `report.model`/`raw.model`) por igualdade/`gpt-6.1-sol`; teste com "solicitação/solução/isolamento" |
| N3 | Whitelist de metadata de prod | §6.2 inclui `authoring_run`, `original_material:true`, `official_question_reproduction:false` |
| N4 | `dotenv` repõe variáveis apagadas a partir de `.env.study-development` | §7: valores explícitos e absolutos para todas as `STUDY_*` relevantes; `snapshot` confirma caminhos sob esta worktree |
| N5 | Perfil Claude ainda podia lançar (I/O, ramo legado) | §3.3 item 9: todo erro vira `fail` com código; nunca lança; testes em §3.5(3) |
| N6 | Revisor calculando hashes | §7 passo 4: `review-input` traz `packet_hash`, `manifest_hash` e `reviewed_packet_content_hash` pré-calculados para eco literal |
| N7 | Saída bruta versionada pode conter trecho protegido | §7 passo 4: checagem de 8 palavras no `register`; refazer revisão ou manter bruta fora do Git com só o sha versionado |
| N8 | Razões de falha distinguíveis; pacote pode mudar entre revisão e validação | razões `ARTIFACT_MISMATCH:<código>` (§3.3 item 9); §7 passo 5(a) re-preview e comparação com `packet_hash` antes de `studies_validate_batch` |
| N9 | Nomes de UUIDv5 colidindo com `uid()` existente; corretivas; recuperação | §7: prefixos de tipo, namespace próprio, sem `uid()` de `cgu_development.cjs`, `round`/`attempt` no nome; `batch_id`/`version` persistidos e `studies_recover_batch` antes de reestagiar |
| N10 | Regra de paráfrase `unverified` não aplicada | §4.1: checagem mecânica por item `[F<n>]` no `build`; rubrica em §6.3 |
| N11 | Comparação de placements dependente de ordem | §10 compara por contenção mútua; §7 copia na mesma ordem |
| N12 | Retirar tópico muda o pacote | §7 recuperação: `studies_replace_batch` reduzido, novo preview e nova revisão completa |

Sem achados abertos: plano **aprovado para implementação** (respeitando o gate de §12 e as pausas de §8).

## 18. Execução (2026-10-17) — banco LOCAL

- Packs reclassificados (licenças abertas verificadas; decisões `allow` em `AUTHORIZATION.json`); paráfrases do T18 reescritas sem sobreposição de 8+ palavras com os originais privados; `plan` sem bloqueios (30 tópicos, 125 fontes, 5 lotes).
- **T14 excluído** (`build 3 --exclude 14`): só fontes de paráfrase não verificadas; nenhuma regra passaria na §4.1. Fica como pendência de fonte aberta/lei.
- Autoria: Sonnet (`claude-sonnet-5-5`); revisão independente: Opus (`claude-opus-5-5`, rubrica `theory-source-rubric-v1`). Todos os 5 lotes tiveram reprovações na 1ª revisão (14 achados de fidelidade: "pode" vs "deve", qualificadores omitidos, dever atribuído ao órgão errado, citação de dispositivo ausente do excerto, cláusula sustentada só por paráfrase); corrigidos em `round: 2`, reestagiados e aprovados por inteiro.
- Publicados lotes 1–5: **29 teorias enriquecidas**, head final `98c43134-66fc-5b0c-bcaf-d913dfea0201`; API learner :58430 pausada e retomada pelo driver.
- Reindexação Voyage incremental: 29 documentos, 4292/4292 vetores, custo de lista US$ 0,0027 (teto autorizado US$ 0,10). Evidência em `supabase/study-content/cgu-source-enrichment-20261016/index-evidence/`.
- `verify --require-vectors`: **pass** (29 alterados, só enriquecidos, sem mudança de placement/membership, 0 marcas Sol, recibos `local_review`/`claude-code-subagent`). Bug corrigido no próprio `verify`: `pubs.sort().pop()` mutava a lista e descontava o último lote do esperado; agora usa cópia.
- Nada foi aplicado em banco remoto.
