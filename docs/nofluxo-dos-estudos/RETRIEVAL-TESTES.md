# Ensaio de retrieval editorial — Nofluxo dos Estudos

Data: 2026-10-12. Branch: `feat/nofluxo-dos-estudos`. Evidência executada de benchmark, não integração de produção.

## Método e dados congelados

O exporter `scripts/studies/retrieval_inputs.py` leu somente o schema `study` do projeto Docker isolado `nofluxo-studies-local-20261012`, sob transação `READ ONLY`: catálogo committed_seq=238, 100 questões originais revisadas, cinco teorias e cinco contratos de tópico. As 110 projeções estão preservadas em [RETRIEVAL-CORPUS.json](RETRIEVAL-CORPUS.json); títulos/objetivos/escopos/aliases/caminhos classificatórios alimentam tópicos, enunciado/objetivos avaliados/explicação alimentam questões e título/resumo/objetivos alimentam teorias. É a representação `editorial-v1`, com respostas/explicações: **não é export spoiler-safe nem API para alunos**. Opções e corpos completos de teoria não foram vetorizados.

Seis arquivos de gold em `supabase/fixtures/studies-retrieval/` têm 400 consultas em português: 355 positivas e 45 sem conteúdo relevante julgado. Autores subagentes criaram as consultas; críticos independentes revisaram labels/condições e corrigiram omissões antes da vetorização. Não é adjudicação por especialista humano. São 198 consultas dev (178 positivas/20 negativas) e 202 test (177 positivas/25 negativas). Nenhuma família de intenção cruza o split; 34 documentos-alvo aparecem nos dois splits. Não são tópicos novos em test. As referências de relevância foram congeladas antes de comparar encoders; podem omitir outros resultados relevantes.

Cada consulta filtra primeiro tipo de documento e, quando especificado, membership real de subject. Dois comparadores usam FTS PostgreSQL em português: AND estrito (`plainto_tsquery`) e OR de lexemas normalizados. O OR é o comparador principal; o AND sozinho é fraco para consultas conversacionais longas. Candidatos semânticos usam cosine exato em Python, não ANN/HNSW. A fusão ensaiada é RRF(k=60), com peso igual para OR e cosine. Não houve tuning de pesos, reranking ou refinamento de consulta.

As métricas macro hit@K significam pelo menos um alvo julgado entre K resultados; recall@K mede a fração de todos os alvos encontrados e não é sinônimo de hit@K. nDCG usa relevância binária; MRR@50 usa o primeiro alvo julgado. Hit@1 e o subconjunto de **49 consultas positivas test de questões sem subject filter** são os indicadores principais. Tema/teoria têm só cinco documentos globais e às vezes um candidato sob filtro. Em test, 100 consultas positivas têm no máximo 20 candidatos, 66 têm no máximo cinco e 20 têm apenas um: recall/hit altos nesses cortes são triviais. O JSON registra chance uniforme e saturação. Mesmo as 100 questões formam apenas cinco grupos bastante diferentes; este ensaio não prova distinção entre milhares de questões próximas.

Os thresholds de abstention foram escolhidos só em dev, maximizando balanced accuracy, com desempates documentados no evaluator, e congelados em test. O alvo é **a consulta ter algum documento relevante no corpus**, não a correção do primeiro resultado. False accept é uma consulta negativa aceita; false abstain é positiva rejeitada. Contagens de positivos aceitos com top1 errado permanecem explícitas. Thresholds não são autorização para fundir tópicos, publicar material ou inferir equivalência. O score RRF é rank fusion, não confiança semântica: com ramo lexical vazio, o top score é sempre 1/61 qualquer que seja o cosine.

## Execução de modelos, latência e custo

Hosted: `voyage-4` com 512/1024 dimensões e `voyage-4-large` para documentos/`voyage-4-lite` para consultas com 512. Foram enviados somente textos editoriais originais e consultas da fixture; nenhum dado de usuário, banco remoto ou corpus completo do edital. Requests usam `input_type=document/query`, float, `truncation=false`, TLS endpoint fixo, redirects recusados, sem retries. Hosted model names não oferecem commit SHA nesta API; os hashes de inputs/outputs preservam a evidência desta execução, não prometem reproduzir pesos hosted futuros.

Local: revisões exatas de Voyage Nano (`67fabc9bef010dabc5f6024aa1b1b6b93410426f`) e Qwen3-Embedding-0.6B (`97b0c614be4d77ee51c0cef4e5f07c00f9eb65b3`), prompts document/query publicados, MPS/float32/SDPA. Cada modelo gera 1024 uma vez; 512 reutiliza prefixo normalizado, sem nova inferência. Nano usa somente código custom da revisão pinada; Qwen não usa trust_remote_code. Contexto é verificado antes do encode para recusar truncamento silencioso.

Duas comparações adicionais reutilizam documents Voyage-4 ou Voyage-4-large de 512 com queries Nano512. A [documentação oficial](https://docs.voyageai.com/docs/embeddings) e o [model card Nano](https://huggingface.co/voyageai/voyage-4-nano#shared-embedding-space-with-voyage-4-series) documentam o espaço comum Voyage4. O compose verifica fingerprints, dimensões, família, normas e IDs; mantém proveniência separada por metade. Não houve mais requests, spend ou inferência para compor esses perfis. Qwen não foi misturado ao espaço Voyage.

Latências registram chamadas/batches reais, incluindo tokenização no local e HTTP round trip no hosted. Há um singleton de documento e um de consulta por modelo/configuração, além de batches: 8 no local, até 32 no hosted. Não há amostra suficiente para p95 de consultas individuais; p50/p95 de batches não devem ser apresentados como p50/p95 de usuários. Cosine Python e FTS de tabelas temporárias medem este corpus e não throughput/latência de índices ANN, serviço, mobile ou milhões de itens. Cold download, model load e inference são evidências separadas.

As 57 chamadas hosted completaram, sem falhas/retries. Usage informado: 74.724 tokens; estimativa bruta por preços publicados **US$0,00503522** (cerca de meio centavo de dólar), sem assumir créditos/gratuidade ou verificação de fatura. Reservation conservadora acumulada: US$0,02835334. O limite de US$1 é **por output-directory ledger**, cumulativo em reruns; não é limite global da conta. Perfis derivados não somam custo novamente. [Preços oficiais](https://docs.voyageai.com/docs/pricing).

A chave foi configurada somente no `.env.local` ignorado, owned e mode0600 da worktree. Não está neste relatório, fixtures, vetores ou receipts. Vetores e receipts continuam fora do Git sob `/private/tmp/nofluxo-retrieval/embeddings`, directory0700/files0600. Testes mockados verificam timeout único/no retry, fence de delivery_unknown inclusive após troca de inputs, reserva antes de transporte, reconciliação de custo após crash, rejeição de cache com texto alterado sob os mesmos IDs e ausência de uma chave fake nos artifacts. Não houve acesso ao Supabase hosted.

## Reprodução e verificações

Python3.12.4 isolado com dependências exatas em `scripts/studies/requirements-retrieval.txt`. Nano falhou com Transformers5.19.0/ST6.1.0 por incompatibilidade `create_causal_mask(input_embeds=...)`; a execução bem-sucedida usou Transformers4.57.1/ST5.1.2/Torch2.14.1. O primeiro download Xet ficou parado; foi interrompido e o download HTTP com `HF_HUB_DISABLE_XET=1` concluiu. Esses incidentes locais não foram falhas do endpoint pago. Não se alterou o código pinado do modelo.

```bash
# A stack deve ser a isolada e ter a fixture publicada; o exporter recusa outro alvo.
python3 scripts/studies/retrieval_inputs.py
uv venv --python 3.12 /private/tmp/nofluxo-study-retrieval-venv
uv pip install --python /private/tmp/nofluxo-study-retrieval-venv/bin/python \
  -r scripts/studies/requirements-retrieval.txt

# Cada comando seguinte é sequencial; o runner tem lock exclusivo.
# --hosted faz chamadas pagas se caches/receipts não existirem.
/private/tmp/nofluxo-study-retrieval-venv/bin/python scripts/studies/embed_retrieval.py --preflight
/private/tmp/nofluxo-study-retrieval-venv/bin/python scripts/studies/embed_retrieval.py --hosted
HF_HUB_DISABLE_XET=1 HF_HOME=/private/tmp/nofluxo-retrieval/hf-home \
  /private/tmp/nofluxo-study-retrieval-venv/bin/python scripts/studies/embed_retrieval.py --local-model nano
HF_HUB_DISABLE_XET=1 HF_HOME=/private/tmp/nofluxo-retrieval/hf-home \
  /private/tmp/nofluxo-study-retrieval-venv/bin/python scripts/studies/embed_retrieval.py --local-model qwen
python3 scripts/studies/compose_retrieval.py
python3 scripts/studies/retrieval_benchmark.py \
  --corpus /private/tmp/nofluxo-retrieval/corpus.json \
  --gold supabase/fixtures/studies-retrieval \
  --embeddings /private/tmp/nofluxo-retrieval/embeddings \
  --output /private/tmp/nofluxo-retrieval/retrieval-report.json
python3 -m unittest discover -s scripts/studies -p 'test_retrieval_metrics.py'
python3 -m unittest discover -s scripts/studies -p 'test_embedding_transport.py'
```

Métricas/thresholds são recalculáveis a partir de caches privados e gold congelado. [RETRIEVAL-RESULTADOS.json](RETRIEVAL-RESULTADOS.json) guarda summaries, profiles, fingerprints, measurements e diagnósticos compactos por consulta (top5, hit1/hit5, score e acceptance). O relatório detalhado original permanece no diretório privado e seu SHA256 está no resumo; vetores não foram adicionados ao repositório. A base JSON contém dados editoriais originais, não dados pessoais.

Verificações executadas: 11 testes independentes de métricas/fingerprints/dimensões/scope/calibração e seis de transporte/custo/cache; Black25.11.0 e Flake8 7.3.0. Os 71 checks SQL e a prova concorrente do clock continuam a evidência da fundação anterior: não devem ser contabilizados como testes de qualidade de embeddings. Nenhuma mudança frontend; `check:boundaries` não existe no package deste checkout e não foi substituído por outro guard.

## Limites e ação recomendada

Os resultados orientam um perfil candidato de busca editorial. Nenhum vetor foi persistido no schema study, nenhum índice semântico produtivo criado e nenhum app/admin/MCP transport alterado. Publicação ainda precisa de validação estrutural e semântica independente; inventários, coverage20, árvore e adoções continuam exatos em SQL.

Antes de estabilizar um índice produtivo: ampliar corpus com tópicos próximos/contratos parcialmente sobrepostos, disciplinas reais de Cálculo/CGU incluindo direito, chemistry/MathJax e negativos adversariais; adjudicar qrels completos; testar chunk/projection de teoria; medir ANN filtrado + concorrência em escala e freshness/version replacement. Este corpus não testa o edital CGU inteiro, 300 disciplinas ou milhares de concursos. Reranking e lexical exato para códigos/aliases podem ser avaliados; RRF equal-weight não ganhou neste ensaio e não é default recomendado.

## Resultados held-out

Os percentuais de ranking abaixo usam as 177 consultas positivas de test. As 25 negativas entram somente no ensaio de rejeição; 49 positivas de questões sem subject filter usam todos os 100 documentos de questão como candidatos. Ranking é medido antes do threshold, separadamente do gate.

| Perfil | Hit@1 positivas | Hit@5 positivas | Top1 questões sem filtro | Negativas aceitas | Positivas rejeitadas |
|---|---:|---:|---:|---:|---:|
| FTS português OR | 110/177 (62.1%) | 152/177 (85.9%) | 19/49 (38.8%) | 11/25 | 53/177 |
| Voyage-4 512 | 166/177 (93.8%) | 176/177 (99.4%) | 46/49 (93.9%) | 8/25 | 35/177 |
| Voyage-4 1024 | 165/177 (93.2%) | 176/177 (99.4%) | 44/49 (89.8%) | 6/25 | 43/177 |
| Large docs / Lite queries 512 | 159/177 (89.8%) | 174/177 (98.3%) | 41/49 (83.7%) | 9/25 | 48/177 |
| Large docs / Nano queries 512 | 159/177 (89.8%) | 174/177 (98.3%) | 43/49 (87.8%) | 12/25 | 32/177 |
| Voyage-4 docs / Nano queries 512 | 151/177 (85.3%) | 176/177 (99.4%) | 38/49 (77.6%) | 6/25 | 69/177 |
| Nano local 512 | 153/177 (86.4%) | 175/177 (98.9%) | 38/49 (77.6%) | 5/25 | 86/177 |
| Nano local 1024 | 153/177 (86.4%) | 176/177 (99.4%) | 37/49 (75.5%) | 3/25 | 86/177 |
| Qwen3-0.6B local 512 | 145/177 (81.9%) | 173/177 (97.7%) | 39/49 (79.6%) | 5/25 | 52/177 |
| Qwen3-0.6B local 1024 | 147/177 (83.1%) | 174/177 (98.3%) | 39/49 (79.6%) | 5/25 | 44/177 |

### Latência observada, sem inferir SLO de app

| Perfil de inferência | Singleton de consulta observado | Mediana dos batches de consulta | Quantidade de batches de consulta |
|---|---:|---:|---:|
| Voyage-4 512 | 513.5 ms | 2628.6 ms | 13 |
| Voyage-4 1024 | 1959.5 ms | 1905.8 ms | 13 |
| Large docs / Lite queries 512 | 906.4 ms | 1033.3 ms | 13 |
| Nano local 512 | 41.3 ms | 54.1 ms | 50 |
| Nano local 1024 | 41.3 ms | 54.1 ms | 50 |
| Qwen3-0.6B local 512 | 48.0 ms | 141.0 ms | 50 |
| Qwen3-0.6B local 1024 | 48.0 ms | 141.0 ms | 50 |

Nano/Qwen512 e1024 compartilham a mesma inferência; não são duas amostras independentes. Composições reaproveitam os timings document/query de seus perfis origem e não têm um timing end-to-end próprio. As batches locais são de oito entradas; hosted até32.

### Leitura dos resultados

Voyage-4 512 teve166 acertos top1, contra165 de1024: quatro ganhos e três perdas pareadas, nove identidades top1 alteradas. Isso sugere testar512 como perfil inicial mais econômico em disco, sem alegar superioridade estatística. Large-doc/Nano-query512 permite queries locais e alcançou159/177, o mesmo número de Large-doc/Lite-query512.

Equal-weight OR-RRF piorou hit@1 nos perfis Voyage testados. No Voyage-4 512 caiu de166 para139 acertos; seu gate híbrido aceitou24/25 negativas. Não recomendamos essa fusão como configuração default. A saída JSON mantém todos os20 engines, incluindo os híbridos e o AND estrito.

O gate Voyage-4 512 aceitou142 consultas positivas e8 negativas; nove positivas aceitas tinham top1 fora dos alvos julgados. Relevância do top1 entre todos os aceitos foi133/150=88,67%, diferente da precision de94,67% do alvo "consulta tem documento". Portanto não há gate seguro para equivalência/publicação baseado apenas em cosine.

Recomendação de arquitetura: inventários/membership/cobertura em SQL; embeddings512 como índice derivado de descoberta editorial; IDs/aliases exatos com rota lexical/exata e candidatos semânticos para paráfrases; full inspection/validação antes de reaproveitar tópico ou publicar. Voyage-4 512 é o candidato de qualidade nesta fixture; Nano é alternativa local e Large-doc/Nano-query um tradeoff a avaliar com corpus maior. A comparação Qwen deve ser lida na mesma tabela, sem alterar labels ou thresholds depois de ver test.

## Revisão independente dos resultados

O crítico independente reproduziu summaries, thresholds dev-only/desempates, matrizes de aceitação e contagens de top1 errado em todos os20 engines. Nenhum label foi alterado após observar resultados. Todas as configurações semânticas acertaram32/32 consultas test de tópico; a pequena pool não discrimina modelos. No subconjunto mais informativo de111 consultas positivas de questões, Voyage4 512 acertou101, Voyage4 1024 99, Large/Nano94, Large/Lite93, Nano51288, Nano102487, Voyage4/Nano86, Qwen102481 e Qwen51280. No subconjunto sem filtro de49, Qwen39 supera Nano38/37 por um ou dois casos; isso não prova um vencedor local universal.

As verificações locais de Python e KB são registradas junto dos artifacts nesta mudança. O teste não alterou labels, provider settings ou bancos hosted para favorecer uma configuração.
