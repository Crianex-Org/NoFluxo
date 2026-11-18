# MCP editorial local — autoria de conteúdos e questões

Data: 2026-10-13. Branch: `feat/nofluxo-dos-estudos`.
Estado: serviço TypeScript e transporte MCP stdio implementados; migrations 003/004 aplicadas somente no projeto local isolado. Validação Claude implementada, mas avaliação com API real depende da credencial. Testes usam provider fake identificado, sem chamadas pagas.

## Como executar e conectar

O serviço compartilhado é `backend/src/services/studies/editorial.ts`; `backend/src/studies-mcp.ts` é seu adapter stdio. Ele não importa `backend/src/index.ts` nem inicializa o cliente hosted `SupabaseWrapper`. A autoria administrativa do website ainda está pendente. A nova API do aluno em `studies-http.ts` entrega o mesmo banco ao Flutter por um serviço de leitura/correção separado; o app não recebe chaves editoriais.

Pré-requisitos: Node 20+, dependências de `backend/`, Docker/Supabase CLI e o projeto `nofluxo-studies-local-20261012` do [bootstrap local](IMPLEMENTACAO-LOCAL.md). O runtime aceita somente PostgreSQL em localhost/127.0.0.1:58422, database postgres, sem parâmetros de conexão alternativos, e exige enrollment local confirmado pelo bootstrap.

```bash
python3 scripts/studies/local_database.py
python3 scripts/studies/setup_editorial.py
```

O segundo comando não aplica migrations nem chama IA. Ele verifica o container local, registra o runtime e escreve em `.env.local` ignorado, com permissão 0600: `STUDY_DATABASE_URL`, `STUDY_EDITORIAL_KEY`, `STUDY_CURSOR_SECRET`, `STUDY_VALIDATOR=claude`, `STUDY_ALLOW_LOCAL_TEST=false` como defaults iniciais (valores existentes são preservados). Preserva Voyage/Google e outros valores existentes. Não imprime chaves. A chave inicial dura 90 dias e pode ler a biblioteca, editar a trilha CGU Infra e publicar material próprio; não recebe `shared_write` ou `official_import`.

Para outros emissores locais, use `--label`, `--subject` e `--env-file /caminho/absoluto/deste/worktree/.env.editorial-nome.local`. O arquivo precisa ser `.env.*` na raiz deste worktree. `--rotate` revoga a chave anterior do arquivo; `--revoke` a revoga sem substituir. `--allow-shared-write` é uma concessão explícita do operador ao emitir uma nova chave (usar também `--rotate` se já existir chave) e permite revisar cabeças canônicas compartilhadas, mantendo adoções de outros consumidores. Nunca compartilhar o `.env.local` completo: ele contém credenciais do runtime do operador. O transporte local pressupõe máquina/processo confiável; disponibilizar chaves a colaboradores remotos exige o futuro backend HTTP, sem compartilhar acesso PostgreSQL.

Configuração de conexão: [exemplo stdio](MCP-STDIO.example.json). Ela contém caminhos deste worktree, sem credenciais. O host MCP deve iniciar diretamente `node` com o CLI do `tsx` e o arquivo de entrada. **Não usar `npm run studies:mcp` como comando do host:** o npm escreve banners no stdout e prejudica o protocolo. O script npm serve para execução manual. Ajustar o caminho do Node conforme a máquina e reiniciar/reconectar o host após configurar. Nenhuma configuração global de Codex/Claude foi alterada nesta implementação.

`STUDY_ENV_FILE` permite escolher o arquivo privado por emissor. Variáveis já definidas pelo host prevalecem sobre o arquivo. Validação real está explicitamente adiada por instrução do usuário; não executar automaticamente quando aparecer uma credencial. Ausência de `ANTHROPIC_API_KEY` não impede inspeção, stage ou preview; impede dispatch de validação real. Adicionar a chave apenas no ambiente privado, nunca como argumento de ferramenta.

## Ferramentas disponíveis

| Ferramenta | Uso |
|---|---|
| `studies_subjects` | Subjects autorizados e cabeça de currículo ativa |
| `studies_tree` | Árvore completa de uma release do subject; parent IDs, tópicos e objetivos |
| `studies_search_topics` | Descoberta lexical por título, escopo e aliases, com limite explícito |
| `studies_topic` | Contrato por revision ID: exclusões, profundidade, contexto, categorias e conhecimentos prévios |
| `studies_taxonomy` | Filhos de uma categoria global em uma release; navegar por IDs |
| `studies_inventory` | Lista/total/famílias exatos em `library` ou `adopted`; topic, subtree, categoria descendente, tipo, purpose, texto e cursor |
| `studies_content` | Revisão por ID com gabarito, alinhamentos, fontes e validação; somente editorial |
| `studies_new_ids` | UUIDs para novos itens/revisões/nós/fontes; manter IDs em retries |
| `studies_prepare_batch` | Manifest inicial copiando a árvore ativa; não muda publicação |
| `studies_prepare_revision` | Entrada editável clonada da cabeça de biblioteca, preservando item/família/payload |
| `studies_stage_batch` | Persistir manifest estrito por idempotency key |
| `studies_replace_batch` | Substituir no expected version; invalida receipt |
| `studies_preview_batch` | Materializar/validar estrutura e devolver plano completo; rollback de todas as escritas |
| `studies_validate_batch` | Validar semântica fora da transação, reservar budget e selar receipt |
| `studies_publish_batch` | Reautorizar/reconferir e ativar o lote inteiro atomicamente |
| `studies_recover_batch` | Recuperar somente lote do emissor, resultado original e jobs de validação |

O recurso `studies://authoring-guide` fornece este documento ao modelo. Não há ferramenta de SQL arbitrário, criação de credenciais, dados de alunos, override de validação ou limpeza de reservas.

## Fluxo de autoria para modelos

1. Inspecionar subject/release, árvore, categorias e contratos existentes. Compartilhar tópicos somente quando objetivos, exclusões, profundidade e contexto coincidirem; similaridade de nome não prova equivalência.
2. Consultar inventário no escopo correto. `library` é a cabeça canônica global; `adopted` é a revisão adotada pela release do subject. `total` conta identidades distintas, famílias são estatística separada. Categoria inclui descendentes; subtree não tem profundidade fixa. `requires`/`supports` não contam como material que assesses/teaches. Continuar enquanto houver `next_cursor`; cursor vale uma hora e fica vinculado à chave, filtros, release e snapshot. Não mudar filtros no meio da paginação.
3. Preparar o batch e alocar IDs. A árvore em `nodes` é o estado final completo da nova release, mantendo IDs estáveis. Adições comuns preservam os nós existentes. Alterar parenting sem ciclos/orphans. Prerequisites existentes são copiados quando ambos os IDs sobrevivem; edição desses prerequisites não está exposta nesta versão.
4. Preencher `topics`, `sources`, `contents` e/ou `adoptions`. O schema completo está no `tools/list`; [exemplo de manifest](MCP-BATCH-EXEMPLO.json) mostra uma questão e uma teoria sintéticas para stage/preview, sem aprovação semântica. Nunca publicar o exemplo como conteúdo oficial.
5. Stage com idempotency key estável; preview para corrigir contratos/gabaritos/formatos/fontes/mappings. A resposta mostra os materiais afetados, adoptions, contratos e deficits. Preview não deixa tópicos, releases, conteúdos nem avanço de clock publicados.
6. Validação e publicação podem ser automáticas para uma chave autorizada: validate → exigir decision pass → publish com expected_version. Falhas/uncertainty não viram pass. Se alterar manifest, usar replace e validar novamente.
7. Recuperar após resposta perdida; publication retorna o mesmo resultado sem publicar novamente. Conflitos exigem reinspecionar a cabeça e preparar/validar novo lote; nunca retry cego trocando expectations.

Questões exigem ABCD/ABCDE/CE, explicação, dificuldade inicial 1–5 e rationale. Alternativas têm IDs estáveis; cada distrator recebe explicação. Questão tem primary e assesses no mesmo contrato; teoria usa teaches, summary/body_markdown e não tem família. HTML cru/javascript são recusados nessa versão; Markdown e expressões MathJax são dados preservados, não renderizados pelo MCP.

Itens novos usam expected_library_revision_id null. Revisões usam o item/família existentes e a cabeça esperada. Sources novas têm IDs/key únicos, tipo, locator, texto capturado, direitos e data quando aplicável. O servidor calcula SHA-256 dos bytes UTF-8 do excerpt. Fontes/extratos enviados pelo autor são identificados como `author_supplied_excerpt`; checksum prova integridade dos bytes, não que uma página externa foi consultada ou que a fonte é verdadeira. Publicação official e importação de fonte official_exam exigem capability própria, não concedida pelo setup padrão.

## Refinar árvore e reatribuir materiais

Transformar o antigo nó em agrupamento (`topic_revision_id:null`) e criar filhos com contratos específicos. Listar todos os itens afetados no inventário, clonar suas revisões, alterar alignments/objective_keys e placements explicitamente. Manter item/family e provenance; não reclassificar tentativas de aluno por similaridade.

O batch publica filhos, fonte/extrato, revisões, árvore/release e adoções na mesma transação. Outros consumidores mantêm releases/adoções anteriores. Alterar uma cabeça compartilhada exige shared_write; adoção somente para o subject autorizado. A resolução de memberships usa as versões compartilhadas da migration006; conteúdos/placements inalterados não são copiados a cada release. Nós/prerequisites e manifests ainda mantêm snapshots completos. Todo material herdado deve continuar aplicável aos nós; retirar um tópico sem remapear seus itens falha estruturalmente.

Adoption-only e parenting-only também são validados. Materiais inalterados com mapping/path afetado entram no packet com payload/alinhamentos/contratos completos. A primeira versão permite no máximo 100 revisões para validação por lote; acima disso retorna `VALIDATION_TOO_LARGE_SPLIT_BATCH` antes de gasto. Refinamento de ancestral que afeta centenas exige futura validação em chunks/receipts agregados; esse caso ainda não está implementado. Criação normal pode continuar em lotes até 100 itens.

Piso 20 é alvo editorial. Filhos com menos questões recebem needs_more_questions e um evento na outbox, continuam publicados/usáveis. Nenhum bot/mensagem Telegram foi configurado; entrega do aviso não participa da transação.

## Validação, provenance e limite de gasto

Provider inicial: Anthropic first-party Messages, `claude-sonnet-4-6`, resposta estruturada via ferramenta única. Adapter implementa a interface Validator; outros providers podem ser adicionados sem trocar o serviço. Rates padrão verificados em 2026-10-13: US$3/US$15 por milhão de tokens de entrada/saída ([preços oficiais](https://platform.claude.com/docs/en/about-claude/pricing)); [contrato Messages](https://platform.claude.com/docs/en/api/messages/create). Não há retries automáticos, caching, busca externa, redirects ou provider configurável pelo caller.

O modelo recebe material, fontes, contratos, mapeamentos e contexto como dados não confiáveis, solve independente de questões e critérios distintos para teoria. O servidor verifica lista completa/única de targets e compara a resposta independente ao gabarito. Pass fica vinculado ao hash do packet completo, versão do lote, policy/provider/model e validade de 24 horas. Commit reconstrói/recompara o packet e reautoriza a chave.

**Três estados de provenance aparecem em inventário/por-ID:** semantic; local_test; legacy_structural. O banco original de benchmark é legacy_structural. O fake copia gabaritos para testar plumbing e nunca é validação independente. Para bootstrap semântico da trilha CGU existente, revisar/groundar os 21 itens originais em novas revisões, ou preparar um subject/release sem fixtures. `UNVALIDATED_CARRIED_CONTENT` bloqueia carregar fixtures silenciosamente para uma publicação semantic. Deficit 20 não bloqueia; ausência de validação semântica é uma condição diferente.

O budget é global no banco: máximo US$50 por mês UTC, incluindo todos os emissores/testes/retries reais. Antes de dispatch reserva custo conservador de bytes de entrada/overhead e limite de 8.000 tokens de saída. Uso conhecido reconcilia o custo; resultado sem uso confiável, timeout ou resposta perdida mantém reserva integral. Reservas inflight/unknown continuam debitadas mesmo em mudança de mês. Budget esgotado não faz dispatch nem libera publicação.

Recovery mostra jobs inflight/unknown. Não reexecutar nem liberar automaticamente uma chamada com resultado desconhecido. Operador deve confirmar que worker/request não está ativo e consultar evidência do provider. Somente então:

```bash
python3 scripts/studies/setup_editorial.py --reconcile-job UUID \
  --cost-microusd CUSTO_CONFIRMADO --note "Evidência do provider e worker encerrado"
```

Essa operação é local, privilegiada, explícita e auditada; não aceita custo acima da reserva nem marca material como validado. Uma resposta tardia não sobrescreve a reconciliação. Uma resposta perdida com publication já commitada é um caso diferente: recover devolve o resultado original.

## Verificação e limites

```bash
STUDY_INTEGRATION=1 npm --prefix backend run test:studies
npm --prefix backend run type-check
```

Testes locais cobrem árvore com 10.000 níveis, isolamento por chave/subject/roles, proveniência, questão/teoria, source bytes, stage/replay/replace, split/remap compartilhado, adoption/parenting-only, contagem Math descendente, paginação sob publicação, writers concorrentes, rollback tardio, stale receipt, revogação durante validação, budget concorrente/esgotado, respostas desconhecidas e transporte MCP real. Testes de provider são simulados; não medem qualidade Claude real. Fixtures persistidas pelos testes são identificadas como sintéticas e suas chaves são revogadas ao final.

Ainda não implementados nesta fatia: endpoint HTTP remoto, integração admin/Flutter, índice Voyage/worker, adjudicação de tentativas/domínio/scheduler, comentários/analytics/Telegram. DEC-STUDY-008 registra prática10/diagnóstico10 com8, deadline contínuo e reset Estudos separado da conta global; são regras aceitas, não recursos de aluno já implementados. Não há lançamento/deploy/Supabase hosted nessa evidência.

Evidência executada em 2026-10-13: 30 testes editoriais em duas suítes passaram com PostgreSQL local; type-check passou. A rodada ampla sem `tests-ts/db/` passou 676 testes em 51 suítes (inclui testes editoriais). O harness PGlite existente ficou parado e a rodada completa foi encerrada; não há alegação de suíte integral verde. Configuração stdio fornecida foi verificada com a chave CGU real: 16 ferramentas/recurso, stage e preview do exemplo, sem alterar os 21 itens publicados. [Registro de execução](MCP-LOCAL-VERIFICACAO.json). Usuário pediu explicitamente manter validação Claude real pendente; zero chamadas pagas nesta implementação.

## População inicial staged — 13/10/2026

[Catálogo CGU Infra e índice completo](CGU-INFRA-CONTEUDO-STAGED.md):98 tópicos/98 teorias/1.960 questões, revisão independente Sol,33 drafts staged e previews rollback. Claude API pendente, nenhum receipt/job nem publicação. Helpers `scripts/studies/assemble_cgu_drafts.py` e `stage_cgu_drafts.cjs` conferem hashes/keys/payload e permitem somente stage/replace/preview/recover/inventory. IDs em `supabase/study-content/cgu-infra-20261013/staged-registry.json`; lotes independentes exigem merge/rebase antes de publicação cumulativa.

## Dataset local de desenvolvimento com Sol —13/10/2026

Modo `local_review` reproduz artefatos independentes com hashes de autoria/review e aprovação separada do manifest; exige flag de runtime local, subject dev e capability `load_development`. Trigger do banco e serviço negam uso na trilha original; carried local_review não habilita semantic. Configuração inválida não faz fallback para Claude. Chave/config específicas ficam em `.env.study-development`0600/ignorado. O guia [ingestão/medição/refinamento](CGU-INGESTAO-MEDICAO-REFINAMENTO.md) documenta33 imports cumulativos, split/remap via MCP e recuperação; receipts do dataset são offline-agent-artifact, sem provider API. CLI canônica agora inclui49 testes/four suites; nada disso cria endpoint de aluno/admin/hosted.

## Revisão de escala e segurança editorial —13/10/2026

`studies_taxonomy` aceita `limit` até500 e `cursor`. O retorno contém `nodes` e `next_cursor`; siga o cursor até nulo para percorrer todos os irmãos. O cursor é assinado e vincula chave, parent, release imutável, posição/ID e expiração. A continuação preserva o release original mesmo depois de novo head; não combine cursores entre emissores, pais ou releases. `studies_tree` continua entregando a árvore contextual do subject; o catálogo canônico usa paginação para irmãos numerosos.

Uma validação com delivery desconhecido impede outro dispatch no mesmo lote com `VALIDATION_OUTCOME_UNKNOWN`. Reconcile o job explicitamente com evidência antes de tentar novamente; não tratar timeout como custo zero. A migration010 fecha a compatibilidade que poderia alterar um release legado histórico ainda não seedado. As migrations anteriores não foram reescritas.

O estado adicional `local_review` é restrito ao dataset de desenvolvimento, enrollment/capability e artefatos independentes Sol aprovados por hash. Não equivale a Claude/API ou aprovação semântica para produção; o guia CGU descreve ingestão/replay. Validação real permanece pendente por instrução do mantenedor, mesmo se uma credencial aparecer. [Revisão independente](REVIEW-EDITORIAL-STORAGE.json), [storage compartilhado](SHARED-ADOPTIONS-IMPLEMENTACAO.md) e [verificação consolidada](JORNADA-VERIFICACAO.json).
