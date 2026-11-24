# CGU Infra — ingestão cumulativa, medição e refinamento local

Data: 2026-10-13. Branch: `feat/nofluxo-dos-estudos`.

As quatro etapas autorizadas foram executadas, em ordem, no projeto isolado `nofluxo-studies-local-20261012`, PostgreSQL porta58422. O corpus revisado contém **1.960 questões e98 teorias**. A nova trilha é um **dataset de desenvolvimento**, com modo explícito `local_review`: replay auditado de pareceres independentes Sol, sem validação semântica pela API Claude. Nenhum banco hosted, app de aluno ou produção foi alterado.

## 1. Cadeia cumulativa e recuperação

[Plano congelado](../../supabase/study-content/cgu-infra-development-20261013/plan.json) e [aprovação independente Sol](../../supabase/study-content/cgu-infra-development-20261013/review-approval.json) fixam33 manifests e seus hashes canônicos. O primeiro espera o baseline vazio; cada seguinte espera o head do anterior. A árvore acumula124 nós/98 tópicos populados, em vez de substituir adições anteriores. IDs de conteúdo/revisões/famílias/nós/fontes/tópicos, slugs e source keys têm namespace próprio. O tópico IaaS anteriormente reutilizado recebeu uma cópia explícita do contrato neste namespace; não modifica o canonical original.

`cgu_development.cjs load` usa MCP real: stage, preview, replay de review e ativação **local de desenvolvimento**. A cada release confere o inventário exato63,126,…,2.058 itens. IDs de batch/version/idempotency são salvos antes da ativação e recover recupera o resultado commitado. Depois do refinamento, removemos os oito últimos checkpoints locais e repetimos o import: o banco recuperou os mesmos batches, sem trocar o head refinado, bindings, contagens ou jobs. [Resultado do import](../../supabase/study-content/cgu-infra-development-20261013/LOAD-RESULTS.json), [registro dos batches](../../supabase/study-content/cgu-infra-development-20261013/loaded-registry.json) e [prova runtime](../../supabase/study-content/cgu-infra-development-20261013/RUNTIME-VERIFICATION.json).

## 2. Separação das fixtures e proveniência

O novo subject é `0794dbc3-08d1-54f7-9c0c-3bd18a56a519`, slug `cgu-infra-dev-20261013`. Seu baseline nasce sem adoptions; os21 itens legados do subject CGU original não são carregados. O fingerprint original antes/depois é `e6f6e05ac75955e5147868bc75ad9dc14b73b9d8c2b221f246e026d6662084f6`: inclui subject, head/releases/nós, adoptions/placements, itens/bindings/revisões, alinhamentos e revisões de tópicos/fontes. Relógio global e datasets de outros testes ficam fora dessa comparação. Original segue no mesmo head com21 itens; histórico não foi apagado.

Migration aditiva `202610120005_study_development_review.sql` foi aplicada pela cadeia local verificada. O modo `local_review` é distinto de `semantic` e `local_test` em receipts e publication modes. Serviço e trigger do banco exigem enrollment/projeto local, subject marcado com `local_development_dataset:true` e slug específico, chave vigente e capability `load_development`. A chave original não recebe essa capability. Configuração privada `.env.study-development` é0600 e ignorada pelo Git; não contém nem exige chave Claude/Voyage.

O adapter `AgentReviewValidator` exige aprovação separada do manifest exato, SHA dos arquivos autorais e pareceres, teoria aprovada, ordinais únicos/completos e respostas independentes. Verifica transformação C/E→boolean, payload, identidade/família, objetivos, source refs/excerpts, placements, nodes, targets e contratos dos novos tópicos contra o packet materializado. Ele **reproduz evidência de agente**, sem chamar modelo/API. Novos mappings exigem nova aprovação externa. `semantic` não aceita carried content `local_review`; configuração inválida de validator falha antes de selecionar Claude. O schema é editorial privado; não serve chaves/gabaritos a alunos.

Um gate mais estrito encontrou um verdict de teoria desatualizado em `nuvem-2-3`, remanescente da correção MathJax. Sol rechecado também identificou ambiguidade no enunciadoQ2. A pergunta foi restringida à consequência técnica da remoção da coluna; D foi novamente resolvida. Só o enunciado mudou; os outros19 itens, teoria e contrato permanecem byte-identical. Parecer anterior e delta foram preservados no histórico, e drafts/manifests foram regenerados antes da aprovação cumulativa.

## 3. Armazenamento e consultas medidos

[Resultados e relações por tabela](../../supabase/study-content/cgu-infra-development-20261013/STORAGE-QUERY-RESULTS.json). Sem embeddings/ANN/Voyage nesta rodada.

| Medida | Resultado | Interpretação |
|---|---:|---|
| JSONB médio de questão |677,01 bytes | `pg_column_size(payload)` do datum armazenado; não representa linha completa/índices. |
| JSONB médio de teoria |1.978,13 bytes | Mesma medida; TOAST/representação ficam discriminados nos tamanhos físicos. |
| Domínio principal de conteúdo, amortizado por questão |6.566,14 bytes ≈6,41KiB | Inclui98 teorias, famílias, alignments, sources refs, bindings, receipts estruturais e índices das tabelas listadas. |
| Snapshot atribuído ao head |25,0625MiB |1 currículo atual,2.058 itens; também retém33 manifests/receipts e eventos de publicação da coorte. Não é apenas conteúdo atual. |
| Snapshot atribuído com histórico de import |63MiB |34 releases (baseline+33),35.322 adoptions, índices e audit selecionada. |
| Delta físico do schema compartilhado durante import |92,8203125MiB | Inclui alocação/bloat/índices/efeitos dos previews. Não atribuir como custo puro do corpus. |

Snapshots `study_cgu_head_20261013` e `study_cgu_history_20261013` copiam os registros selecionados, tipos/colunas geradas/checks/índices com `LIKE INCLUDING ALL`, inserção preservando identity e `VACUUM ANALYZE`. Foreign keys, triggers, RLS e ACL não são clonados; schema é privado com acesso de clientes revogado. Budget/chaves/relógio/taxonomia global não entram. Outbox selecionada por entidades de content revision omite eventos de cobertura associados ao batch; o footprint não é auditoria/runtime completos. Copy mantém definicões de índices, mas realoca páginas; delta live e cópia atribuída respondem perguntas diferentes. Não são preços de billing nem teste de capacidade em escala.

Consultas MCP stdio reais: autorização+SQL+serialização, processo aquecido,15 amostras, contagem exata+um item (`limit1`).

| Escopo | Contagem | Mediana | P95 da amostra |
|---|---:|---:|---:|
| Tópico específico |20 |31,68ms |62,67ms |
| Disciplina Redes e descendentes |420 |34,79ms |47,60ms |
| Subject completo |1.960 |19,34ms |26,66ms |

A listagem completa foi medida separadamente: **20 páginas de100,1.960 revisões distintas,365,51ms**, sem faltas/duplicações. Com15 amostras, P95 é a maior observação. Não mede cache frio, rede móvel, concorrência, hosted ou SLA.

## 4. Refinamento via MCP

[Proposta e lista exata de reassignment](../../supabase/study-content/cgu-infra-development-20261013/refinement-proposal.json), [aprovação separada Sol](../../supabase/study-content/cgu-infra-development-20261013/refinement-review-approval.json), [preview](../../supabase/study-content/cgu-infra-development-20261013/REFINEMENT-PREVIEW.json) e [execução](../../supabase/study-content/cgu-infra-development-20261013/REFINEMENT-RESULTS.json).

`redes-1-1` foi descoberto pela inventory do MCP; suas20 questões foram clonadas por `studies_prepare_revision`, preservando item/família/payload/gabarito/fontes e os quatro propósitos de prática. Uma nova revisão remapeia cada item a um filho e a um subconjunto coerente dos objetivos. Sol leu os20 mappings e aprovou o manifest completo, fixando head e dependencies; a revisão original das questões não autorizou silenciosamente esse novo mapping.

| Novo filho | Questões | Faltam até20 | Teorias próprias |
|---|---:|---:|---:|
| Modelos TCP/IP e OSI |3 |17 |0 |
| Endereçamento IPv4 e IPv6 |4 |16 |0 |
| DNS e DHCP |6 |14 |0 |
| Roteamento, segmentação, balanceamento e QoS |7 |13 |0 |

Todos os filhos retornam `needs_more_questions:true`; isso não impediu a ativação do dataset. A teoria ampla permanece no pai. O último filho ainda agrupa conceitos: prova de refinamento, não granularidade máxima. Parent subtree continua com20 questões e prática geral com1.960. A release anterior continua acessível com os20 itens antigos; conteúdo/famílias/identidades foram comparados por hash. Não há ainda tabelas de tentativas/scheduler/domínio: preservação de histórico de aluno não é uma execução comprovada aqui.

[Armazenamento após o refinamento](../../supabase/study-content/cgu-infra-development-20261013/REFINEMENT-STORAGE.json): snapshot reconstruído com histórico cresceu **2.842.624 bytes ≈2,71094MiB**. Contém35 releases e1.980 question revisions (20 revisões novas+1.960 anteriores), mantendo1.960 questões atuais. Crescimento inclui a nova cópia completa de2.058 adoptions,20 revisions, bindings, audit e páginas/índices; não é o custo de20 payloads isolados.

## Verificação, reprodução e próximos gates

49 testes em 4 suítes passaram com PostgreSQL local e transport/provider simulado; type-check passou. Incluem replay de pareceres, alterações adversariais de mappings/payload/fontes/targets, capability/context e trigger negando uso fora do dataset, `semantic` negando carry `local_review`, configuração inválida sem fallback Claude e workflows editoriais existentes. O comando obrigatório frontend `check:boundaries` não existe neste checkout (nenhum código cliente alterado). Zero chamadas reais de provider;34 jobs do dataset são replay de artefatos, settled/custo0. Claude API segue pendente.

```bash
# Offline: gera pedido de revisão; nunca gera sua própria aprovação.
node scripts/studies/cgu_development.cjs plan
# Depois da aprovação externa: setup local privado e import cumulativo.
python3 scripts/studies/setup_cgu_development.py
# before antecede o primeiro import; after cria schemas de cópia uma vez.
node scripts/studies/measure_cgu_development.cjs before
node scripts/studies/cgu_development.cjs load
node scripts/studies/measure_cgu_development.cjs after
# Prepare só no head de import; apply requer aprovação separada do manifest.
node scripts/studies/refine_cgu_development.cjs prepare
node scripts/studies/refine_cgu_development.cjs apply
node scripts/studies/measure_cgu_development.cjs refinement
STUDY_INTEGRATION=1 npm --prefix backend run test:studies
npm --prefix backend run type-check
```

Os snapshots recusam sobrescrever schemas existentes. Não repetir `before` depois do import para criar um baseline falso; não executar `plan` para refazer a aprovação de um run já carregado. Recover/import repetido preserva o head refinado. Não usar `local_review` como liberação semântica/produtiva.

**Gate de escala identificado:** snapshots completos de adoptions/placements a cada release amplificam histórico. Antes de carga de muitas disciplinas/concursos, projetar e medir compartilhamento de snapshots imutáveis ou deltas de currículo, preservando leitura histórica e correções. O corpus atual mede uma trilha; não comprova milhares de subjects. A próxima fatia de produto continua a jornada Flutter com login/trilha/teoria/questão/tentativa/progresso/offline/telemetria; API do aluno, comentários/admin, Voyage index e FSRS não foram implementados por este trabalho.
