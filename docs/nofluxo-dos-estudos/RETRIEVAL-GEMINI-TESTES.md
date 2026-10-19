# Comparação Gemini — retrieval editorial do Nofluxo dos Estudos

Data: 2026-10-12. Branch: `feat/nofluxo-dos-estudos`. Somente Gemini foi chamado nesta rodada; outros providers/modelos ficam suspensos por instrução do usuário. Caches Voyage/Nano/Qwen da rodada anterior foram reavaliados sem novas chamadas.

## Método congelado

Mesmo [corpus de 110 documentos](RETRIEVAL-CORPUS.json), seis arquivos gold e 400 consultas do [ensaio anterior](RETRIEVAL-TESTES.md). São 177 positivas/25 negativas em test, 111 positivas de questões e 49 positivas de questões sem filtro de subject. Nenhum rótulo ou consulta foi alterado. Todos os perfis validam os mesmos hashes de texto bruto; instruções específicas do modelo são metadados da transformação. FTS PostgreSQL em transação local temporária/READ ONLY; cosine exato Python, sem HNSW.

O corpus editorial contém respostas/explicações e somente cinco tópicos; não é uma projeção para alunos. Topic/theory têm cinco candidatos globais ou menos. Labels foram revisados por agentes independentes, sem adjudicação humana especializada. Dev/test separam famílias de intenção, mas compartilham tópicos e alguns documentos. A qualidade medida não comprova recuperação em milhares de tópicos próximos nem produção.

## Perfis e request contract

Gemini Embedding 001 foi solicitado com 768 dimensões, RETRIEVAL_DOCUMENT/RETRIEVAL_QUERY; 512 reutiliza prefixo e normalização L 2. Gemini Embedding 2 foi solicitado com 1024; 768/512 reutilizam prefixo normalizado. Textos 2 usam `title: none | text: ...` e `task: search result | query: ...`, conforme [guia oficial](https://ai.google.dev/gemini-api/docs/embeddings). Cada Content tem um único texto, cada request representa uma entrada; 001 usa batch síncrono de requests separados,2 usa 510 requests individuais porque o metadata real não anuncia batchEmbedContents; cardinalidade/dimensões/norma são verificadas. Modelos 001/2 têm espaços diferentes e nunca são misturados. Dimensões derivadas não são novas chamadas nem inferências mais rápidas.

O payload mantém nested embedContentConfig/autoTruncate=false; 001 também espelha os campos legados taskType/outputDimensionality com valores iguais. Os campos legados continuam descritos na [referência REST](https://ai.google.dev/api/embeddings). O primeiro payload nested-only recebeu JSON mas falhou na validação, sem diagnóstico retido: não é possível atribuir retrospectivamente a falha exclusivamente à dimensão. O payload corrigido produziu vetores válidos de 768. Names hosted não pinam pesos; hashes de inputs, profiles, vetores e recibos guardam a evidência histórica.

## Resultados held-out

Ranking antes do threshold. Hit@1/5 significa haver algum alvo julgado no corte; não é recall de todos os alvos. Negativas e rejeições usam threshold ajustado somente em dev e congelado em test.

| Perfil | Hit@1 positivas | Hit@5 positivas | Top 1 questões (111) | Top 1 questões sem filtro (49) | Negativas aceitas | Positivas rejeitadas |
|---|---:|---:|---:|---:|---:|---:|
| FTS português OR | 110/177 (62.1%) | 152/177 | 47/111 | 19/49 | 11/25 | 53/177 |
| Voyage-4 512 (cache) | 166/177 (93.8%) | 176/177 | 101/111 | 46/49 | 8/25 | 35/177 |
| Voyage-4 1024 (cache) | 165/177 (93.2%) | 176/177 | 99/111 | 44/49 | 6/25 | 43/177 |
| gemini-embedding-001 512 | 167/177 (94.4%) | 176/177 | 101/111 | 42/49 | 1/25 | 29/177 |
| gemini-embedding-001 768 | 169/177 (95.5%) | 176/177 | 103/111 | 43/49 | 1/25 | 27/177 |
| gemini-embedding-2 512 | 167/177 (94.4%) | 176/177 | 102/111 | 46/49 | 0/25 | 36/177 |
| gemini-embedding-2 768 | 167/177 (94.4%) | 176/177 | 101/111 | 47/49 | 1/25 | 29/177 |
| gemini-embedding-2 1024 | 169/177 (95.5%) | 176/177 | 103/111 | 47/49 | 2/25 | 28/177 |

## Gate e fusão

| Perfil | Threshold dev | Positivas aceitas com top 1 errado | Top 1 julgado relevante entre todos aceitos | Hit@1 após OR-RRF |
|---|---:|---:|---:|---:|
| Voyage-4 512 (cache) | 0.437815 | 9 | 133/150 | 139/177 |
| Voyage-4 1024 (cache) | 0.456905 | 9 | 125/140 | 142/177 |
| gemini-embedding-001 512 | 0.680712 | 9 | 139/149 | 137/177 |
| gemini-embedding-001 768 | 0.688603 | 7 | 143/151 | 140/177 |
| gemini-embedding-2 512 | 0.738212 | 8 | 133/141 | 142/177 |
| gemini-embedding-2 768 | 0.711501 | 9 | 139/149 | 145/177 |
| gemini-embedding-2 1024 | 0.707230 | 8 | 141/151 | 143/177 |

O gate testa se a consulta tem algum alvo no corpus, não a correção do top 1 nem equivalência de tópicos. False accept/abstain e top 1 errado continuam separados. OR-RRF equal-weight usa score de rank fusion, não confiança semântica. Nenhum threshold autoriza reutilizar/fundir tópico ou publicar material sem inspeção de contrato e validação independente.

## Execução, custo e privacidade

Recibos nesta rodada: **532 tentativas**, estados `{'completed': 530, 'reconciled_invalid_response': 1, 'reconciled_rate_limit': 1}`. Custo bruto estimado/conservador acumulado: **US$0.03047125**. Reserva cumulativa nunca liberada: **US$0.05922945**, dentro do teto compartilhado **US$0,50**, independente de modelos/output dirs/reruns. Todo erro reconciliado foi cobrado pelo limite conservador integral. Tokens informados pela API: 25.340; recibos sem usage usam bytes UTF-8+overhead como bound conservador, não contagem de tokens medida. Não se consultou fatura, saldo, tier ou créditos; esses valores não são uma cobrança comprovada.

Tarifas padrão de referência:2 US$0,20/M texto na [página atual](https://ai.google.dev/gemini-api/docs/pricing#gemini-embedding-2); 001 US$0,15/M no [resultado oficial espanhol em cache](https://ai.google.dev/gemini-api/docs/pricing?hl=es), capturado no mês anterior. A página recém-aberta omite 001; portanto esse rate é uma estimativa documentada com limite de atualização. batchEmbedContents síncrono não recebe desconto da Batch API assíncrona neste cálculo.

Falhas param o runner e bloqueiam a sequência; não há retry automático. A resposta JSON inválida foi reconciliada pelo operador/agente sob a autorização do usuário, preservando hash/estado original e custo integral. O status exato/dimensões da primeira resposta não foram retidos, e essa limitação consta no recibo. Depois, HTTP 429 suspendeu a sequência; a reserva do lote rejeitado foi mantida. Resume de rate-limit exige registro manual específico 429; o lote é dividido sob novas identidades e jamais reenvia a identidade original. Started/delivery_unknown/outras falhas seguem bloqueados. Pacing compartilhado limita janela móvel; não muda a quota da conta.

Credencial Google somente no .env.local ignorado pelo Git, pertencente ao usuário e com modo 0600; header x-goog-api-key, endpointHTTPS fixo, redirects recusados. Vetores/recibos/ledger privados fora do Git. Somente conteúdo editorial original, sem dados de alunos/Supabase hosted. Gemini harness não implementa MCP produtivo nem altera schema/app/website/Darcy.

## Latência observada

| Perfil de inferência | Singletons query: n/mediana/p 95 | Mediana batch query | Batches query |
|---|---:|---:|---:|
| gemini-embedding-001 | 1 / 542.4ms / amostra insuficiente | 1440.2ms | 13 |
| gemini-embedding-2 | 400 / 567.0ms / 762.8ms | não aplicável | 0 |

Timings incluem round trip HTTP e processamento do endpoint; pacing pré-request é separado. 001 tem só um singleton query e não estima cauda.2 tem 400 singletons reais; p 95 usa interpolação inclusive dos timings HTTP, sem pacing. São latências de criação de embedding, não end-to-end do app. Mediana de batch não é latência individual nem SLO do app. O banco ANN e a stack futura ainda exigem medição própria.

## Reprodução

```bash
python3 scripts/studies/embed_gemini.py --preflight
# Próximo comando chama API paga se cache ausente; cap fixo cumulativo, sem reset.
/private/tmp/nofluxo-study-retrieval-venv/bin/python scripts/studies/embed_gemini.py
python3 scripts/studies/retrieval_benchmark.py \
  --corpus /private/tmp/nofluxo-retrieval/corpus.json \
  --gold supabase/fixtures/studies-retrieval \
  --embeddings /private/tmp/nofluxo-retrieval/embeddings \
  --output /private/tmp/nofluxo-retrieval/retrieval-gemini-report.json
python3 -m unittest discover -s scripts/studies -p test_gemini_transport.py
```

Python 3.12.4/runtime isolado já registrado em requirements-retrieval.txt; o runner novo usa stdlib e helpers. Fonte/tests e resultados numéricos receberam revisão independente. O [JSON durável](RETRIEVAL-GEMINI-RESULTADOS.json) mantém 16 engines selecionados, 6.400 query diagnostics, custos/receipts sem vetores e SHA do relatório completo de 30 engines. A [rodada anterior](RETRIEVAL-RESULTADOS.json) preserva os demais comparadores e proveniência original.

## Interpretação e próximo candidato

Gemini Embedding 2 em 512 dimensões é um candidato compacto para o próximo piloto: 102/111 questões no top 1, 46/49 sem filtro de assunto e nenhum dos 25 casos negativos aceito pelo threshold congelado. Voyage-4 512 teve 101/111, 46/49 e oito negativos aceitos. Essas diferenças pequenas de ranking não demonstram superioridade geral. O gate Gemini 2 512 ainda rejeitou 36/177 consultas positivas e aceitou oito positivas cujo top 1 estava fora dos alvos julgados: zero falsos positivos no pequeno conjunto negativo não autoriza equivalência automática.

Gemini 001 em 768 e Gemini 2 em 1024 empataram em 169/177 e 103/111 questões, mas trocaram cinco ganhos/cinco perdas no top 1. Na busca de questões com filtro de assunto, 001 768 teve 60/62, contra 56/62 de 2 1024; sem filtro, 001 768 teve 43/49, contra 47/49 de 2 1024. É uma escolha por comportamento, não uma ordenação única de modelos. O JSON preserva os diagnósticos por consulta para ampliar a avaliação sem mudar os rótulos existentes.

Gemini 2 1024 ganhou dois casos top 1 e não perdeu nenhum contra seu próprio perfil 512. Seu payload de vetor float ocupa aproximadamente o dobro de 512 antes do overhead de linha/índice. Este ensaio não mediu tamanho físico ou recall ANN dos vetores Gemini em PostgreSQL. O perfil 768 também merece preservação como comparador; não é necessário adotar dimensões maiores só pelo nome/modelo mais recente.

Propõe-se manter perfis pluggable, considerar Gemini 2 512 para o piloto com menor payload e preservar Voyage-4 512/Gemini 001 768 como comparadores. Fechar provider produtivo exige corpus mais amplo de tópicos próximos e avaliação de escopo/rejeição. SQL permanece autoritativo para árvore, membership, IDs, inventário e contagens; embeddings são índice derivado de descoberta. A fusão OR-RRF equal-weight reduziu hit@1 em todos os cinco perfis Gemini; não é default recomendado. Não se alterou o índice produtivo nem se implementou o MCP nesta rodada.

## Verificações executadas

- 19 testes offline de transporte/pacing/budget Gemini, 11 de métricas e nove de transporte mockado/credenciais compartilhadas: 39 testes passaram, sem chamadas pagas pelos testes.
- Black 25.11.0 verificou 53 arquivos; Flake8 7.3.0 passou.
- Revisão independente reproduziu rankings, thresholds dev-only, matrizes de rejeição e contagens de top 1 fora dos alvos julgados em todos os 30 engines. Nenhum rótulo mudou.
- A soma dos 532 recibos confere com o ledger: 530 completos e dois reconciliados com reserva integral mantida. Perfis válidos somam US$0,03040615; o ledger inclui também US$0,00006510 da primeira resposta descartada, totalizando US$0,03047125. Não se duplica custo entre dimensões ou cosine/hybrid.
- O comando obrigatório `npm --prefix frontend run check:boundaries` foi tentado e retornou `Missing script: check:boundaries` neste checkout. É limitação da verificação do repositório; esta rodada não altera código cliente.

Compatibilidade de credenciais: o runner anterior seleciona somente Voyage quando Google/Voyage coexistem no `.env.local`, mantendo guards de modo, propriedade, Git-ignore, campos duplicados e encoding. Três regressões novas usam somente chaves fake; nenhuma chamada Voyage foi realizada. Todos os cinco caches Gemini reais também foram reabertos com loader de chave e transporte substituídos por falha explícita, comprovando reuse sem credencial/rede.
