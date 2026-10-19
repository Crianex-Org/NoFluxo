# CGU: previsão de tópicos e questões

Data: 2026-10-12. Estado: levantamento do edital e cenários de conteúdo; sem importação/migration/validação paga. Regra aceita do mantenedor: pelo menos 20 questões por tópico específico (DEC-STUDY-003).

## Fonte, método e unidade de contagem

Fonte: [Edital CGU nº 1 de 08/10/2026, item 15.2](https://www.in.gov.br/web/dou/-/edital-cgu-n-1-de-8-de-outubro-de-2026-737675154), publicado em 09/10/2026, lido em 12/10/2026 no navegador. Web fetch não conseguiu abrir; leitura do DOM oficial funcionou. O trecho do programa tem 50.988 caracteres/39 parágrafos não vazios nessa extração. Não houve consulta de retificações subsequentes; este levantamento refere-se à página indicada.

[Dados de contagem](CGU-CONTAGEM.json) guardam URL/data/método, 26 disciplinas, códigos numerados e folhas por disciplina. Não incluem texto integral do edital nem material didático aprovado. Regex reconhece marcadores seguidos de texto com inicial maiúscula; classificações seguem a ordem dos blocos/cargos. Auditoria da extração: nenhum parágrafo de conteúdo não classificado, código duplicado ou parent ausente. A soma de folhas é independente da multiplicação de cenários abaixo.

Contar somente código sem descendentes na mesma disciplina: parent 1 não soma como outro tópico se tem 1.1; 4.2 dá lugar a 4.2.1 na medida estrutural. Parents podem conter conteúdo relevante além do child, e cada folha pode conter várias competências; essa medida descreve a numeração, não a árvore final do app. Referências de leis, números de artigo, itens da prova e cronograma não entram na contagem.

Resultado: **26 disciplinas, 143 itens principais, 618 entradas numeradas incluindo parents e 473 folhas numeradas**. Não multiplicar 618 por 20, pois mistura agrupamentos e conteúdo específico. Não tratar 473 como 473 tópicos canônicos únicos já curados; é a soma de ocorrências no programa, com blocos comuns uma vez e sem deduplicação semântica entre especialidades.

## Distribuição e baseline de vinte questões

| Bloco | Disciplinas | Itens principais | Folhas numeradas | 20 por folha |
|---|---:|---:|---:|---:|
| Básicos comuns | 4 | 24 | 34 | 680 |
| Complementares comuns | 5 | 25 | 60 | 1.200 |
| Específicos Auditoria | 5 | 32 | 89 | 1.780 |
| Específicos Ciência de Dados | 4 | 22 | 81 | 1.620 |
| Específicos Infraestrutura de TI | 4 | 21 | 98 | 1.960 |
| Específicos Desenvolvimento de Sistemas | 4 | 19 | 111 | 2.220 |
| Total, comum uma vez | 26 | 143 | 473 | **9.460** |

Uma trilha inclui básicos + complementares (94 folhas) + específicos:

| Trilha | Folhas com comum | Baseline 20 por folha |
|---|---:|---:|
| Auditoria | 183 | 3.660 |
| Ciência de Dados | 175 | 3.500 |
| Infraestrutura de TI | 192 | 3.840 |
| Desenvolvimento de Sistemas | 205 | 4.100 |

Somar as quatro trilhas daria 15.100 relações de cobertura pergunta-trilha nessa hipótese, mas a biblioteca baseline tem 9.460 questões: **5.640** são repetições do bloco comum (3 × 1.880), não questões novas. Sobreposição adicional entre conteúdos específicos só reduz trabalho após provar equivalência de profundidade/contexto/contrato. Não usar títulos parecidos para descontar conteúdo automaticamente.

Hipótese do baseline: 20 questões dedicadas a cada ocorrência de tópico, sem aproveitar uma questão multitemática para satisfazer quotas de vários tópicos. Assim a multiplicação é orçamento de autoria, não prova de mínimo matemático de IDs globais. No produto, cobertura conta itens distintos realmente elegíveis para cada contrato/subject; a mesma questão pode ter mais de um assessed objetivo validado, sob política explícita. Variantes correlacionadas/families permanecem visíveis.

## Da numeração do edital aos tópicos específicos

Um entry de estatística (Ciência de Dados, primeira disciplina, item 1.1) reúne tipos de dados, frequências, medidas de posição/dispersão, exploração visual, comparação de grupos e identificação de anomalias. Um entry de nuvem (Infraestrutura, segunda disciplina, 1.1) reúne IaaS/PaaS/SaaS. A subdivisão didática precisa distinguir o que será ensinado/testado individualmente, conforme a granularidade discutida.

Proxy mecânico adicional: dividir textos das folhas por ponto e vírgula resulta em **700 fragmentos**, 94 básicos, 111 complementares, 178 Auditoria, 107 Dados, 99 Infra e 111 Desenvolvimento. São fragmentos sintáticos, não conceitos validados: alguns agrupam vários conceitos por vírgula, outros só qualificam o mesmo conceito. Parents excluídos também podem acrescentar escopo. Portanto, 700 × 20 = 14.000 é cenário intermediário, não contagem oficial de tópicos.

| Cenário | Tópicos/proxies | Questões a 20 cada | Evidência |
|---|---:|---:|---|
| Numeração terminal do edital | 473 | 9.460 | Contado, granularidade grosseira |
| Fragmentos separados por ponto e vírgula | 700 | 14.000 | Contado, proxy sintático |
| Dois tópicos didáticos por folha em média | 946 | 18.920 | Sensibilidade hipotética |
| Três tópicos didáticos por folha em média | 1.419 | 28.380 | Sensibilidade hipotética |

**Envelope inicial proposto: 20–30 mil questões para CGU nas quatro especialidades**, antes de variantes extras, simulado específico/discursiva e aumento futuro além do piso 20. Esse envelope é orçamento provisório, não conclusão de que existem exatamente mil tópicos. Curation + mapa edital-entry → contratos didáticos refinam a estimativa. Para uma especialidade, a hipótese 2–3 tópicos por folha dá cerca de 7–12 mil questões contando conteúdo comum, não quatro vezes todo CGU.

Para estimar teoria, usar uma seção por tópico como hipótese de bytes/trabalho, separada do requisito de questões; o mantenedor não aprovou piso numérico de seções por tópico. Question-bank ready coverage precisa mostrar déficits e variedade por objetivos/difficulty/family; drafts, retiradas, anulações e material inadequado ao subject não satisfazem o piso. Vinte no banco não fixa vinte respostas exigidas do aluno, critério de aprendido ou tamanho do diagnóstico.

## Consequências para escala/armazenamento

Dimensionar principalmente por tópicos canônicos distintos e material adotado, não multiplicar todo CGU por cada concurso. Este edital é amplo e multiespecialidade; não representa média de todos os concursos. Tópicos podem se repetir entre editais e disciplinas; equivalência estrita e aplicabilidade definem reuse real.

| Tópicos específicos distintos | Questões dedicadas a 20 cada | Payload de um vector(1024) por questão |
|---|---:|---:|
| 10 mil | 200 mil | 0,8208 GB |
| 50 mil | 1 milhão | 4,104 GB |
| 100 mil | 2 milhões | 8,208 GB |
| 500 mil | 10 milhões | 41,04 GB |

Unidades decimais, só valores dos vetores de questões; fórmula `4 × dimensions + 8` do [pgvector](https://github.com/pgvector/pgvector). Exclui texto, alternativas/solução/fontes, teoria/topics, tuples/TOAST, GIN/HNSW, histórico, outbox, WAL/backups, analytics/tentativas e segunda geração de índice. Não é tamanho medido nem quote de infraestrutura.

Envelope CGU 20–30 mil questões: cerca de 82–123 MB só de question vectors(1024). Em 512 dimensões, cerca de 41–62 MB, dependendo da qualidade medida. Guardar texto/revisões não implica manter todas as versões de embeddings; modelos/dims/ANN serão escolhidos pelo benchmark.

Acrescentar fixture de **2 milhões e stress de 10 milhões de questões** ao gate anterior de 1 milhão, com taxonomy queries amplas/estreitas, adoções multi-subject, contagem/coverage mínimo20, filas de validação/indexação e bytes por componente. São ensaios futuros; não prometer shared Supabase atual dimensionado para isso. Quantidade de tentativas dos alunos e telemetry têm crescimento independente e políticas de retenção próprias.

## Próximo refinamento da previsão

Mapear o edital ao formato canônico, anotando cada entrada numerada como agrupamento, tópico didático ou lista a decompor. Registrar parent scope, tópicos realmente compartilhados, normas/edições e objetivos cobrados. Somente depois comparar custos de geração/validação por modelo e tokens reais; preços de embeddings não estimam o custo de criar/verificar 20–30 mil questões.

Revisão independente: o crítico `independent_alternative` recalculou estrutura de códigos e toda a aritmética do JSON, sem divergência. Confirmou 143 roots/itens principais (145 não terminais no total), proxies e limites de inferência. O JSON não conserva corpos de fonte; a auditoria independente não reproduziu DOM/fragmentação semicolons, que são evidência da leitura primária do agente principal.
