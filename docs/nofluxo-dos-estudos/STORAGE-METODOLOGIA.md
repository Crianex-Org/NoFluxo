# Medição física de armazenamento da biblioteca de estudos

Estado: procedimento executável de medição local; números dependem da execução. Não houve chamada de embedding nem validação pedagógica por API neste procedimento.

O helper `scripts/studies/measure_storage.py` mede o PostgreSQL do projeto local dedicado `nofluxo-studies-local-20261012`. Confere Docker por socket Unix local, nome de container, as duas labels de projeto, working directory e porta publicada 58422 antes de acessar o banco. Usa `docker exec`/`psql` sem transportar credenciais. Não aceita URL remota nem nome de alvo fornecido pelo chamador.

## Inventário real, sem escrita

```bash
python3 scripts/studies/measure_storage.py --inventory > /private/tmp/nofluxo-study-inventory.json
```

O JSON enumera as relações de `study`, heap principal, tabela incluindo TOAST/FSM/VM, índices individuais, soma física por relação e soma do schema. `toast_bytes_including_its_indexes` é componente explicativo já incluído em `table_bytes_including_toast_fsm_vm`; não somar ambos novamente. O total inclui página alocada e overhead físico, não apenas o JSON do enunciado. Registra versão do PostgreSQL/pgvector, block size e contagens exatas de itens/revisões de questões/teorias.

Um banco com cem questões e várias estruturas compartilhadas não determina sozinho o custo marginal de vinte mil questões. Não dividir todo o banco da amostra por cem e extrapolar como se fontes/taxonomia se duplicassem integralmente.

## Ensaio sintético de questões

Carregar primeiro os cinco fixtures e publicar seus tópicos no schema `study`. Executar em terminal com acesso ao Docker local:

```bash
python3 scripts/studies/measure_storage.py --benchmark --vectors --vector-rows 5000 > /private/tmp/nofluxo-study-storage-report.json
```

O comando cria **somente um schema novo `study_benchmark`** e recusa sobrescrever/apagar um ensaio anterior. Não publica questões sintéticas em `study`. Reexecução de inventário não modifica o ensaio; limpeza eventual deve ser autorizada e limitada ao schema de benchmark.

O ensaio reaproveita cem templates originais dos cinco fixtures de Cálculo, Matemática Discreta, Estatística e Nuvem. Registra checksums/bytes dos arquivos usados. Cada cópia tem IDs e número de instância próprios. Mantém famílias correlacionadas por grupo de templates. Mede estágios cumulativos de **1.000, 10.000, 20.000 e 30.000 questões**, com VACUUM/ANALYZE antes de medir cada estágio.

As onze relações de domínio são clonadas via `LIKE study.<tabela> INCLUDING ALL`: itens, revisões, famílias, alinhamentos, fontes de material, bindings da biblioteca, recibos, publicações, outbox, adoções e posições de adoção. Isso preserva layout, colunas geradas e índices da migration efetivamente instalada. Não copia FKs, triggers, políticas RLS nem grants: o ensaio é um análogo físico isolado, não prova de autorização ou throughput de publicação.

Para cada questão, há uma revisão, um binding aberto, os alinhamentos e ligações de fontes da questão realmente publicada, recibo estrutural original, dois registros de ledger (publicação e adoção), outbox `content.index`, uma adoção e seus quatro propósitos (guided/general/review/diagnostic). Copia payload, autor, metadados e referências da questão publicada pelo loader, não o JSON bruto do fixture. Exige exatamente uma adoção original por template; não presume suporte a mais consumidores nesse ensaio. Fontes/famílias e instâncias sintéticas não representam novas questões pedagógicas verificadas. IDs, source identity e metadados recebem marca/instância sintética. O recibo copiado é dado de medição, sem nova validação do conteúdo.

`question_domain_total_bytes` soma apenas essas onze relações; `question_domain_bytes_per_question` divide pelo volume do estágio. `schema_total_bytes` inclui também as tabelas auxiliares dos templates e mapeamento do ensaio. Esses números não são intercambiáveis. O JSON registra distribuição do tamanho do payload, FTS e texto gerado, além de EXPLAIN ANALYZE/BUFFERS de um join de inventário/alinhamento/classificação.

## Vetores opcionais

`--vectors` adiciona tabelas separadas de 512 e 1024 dimensões float32, com primary key, inicialmente sem HNSW e depois com índice HNSW cosine. Registra tamanho real por tabela/índice antes e depois. O padrão usa cinco mil vetores por dimensão; `--vector-rows` admite até trinta mil.

Vetores são gerados por fórmula determinística no PostgreSQL. Não são resultados Voyage nem têm diversidade semântica representativa. Os números demonstram layout e overhead de índice nesse ensaio; não medem recall, ranking, custo de provider ou a curva de memória/tempo para um milhão de vetores. O helper exige extensão pgvector já instalada, sem instalar extensão por conta própria.

## Limites da interpretação

- Os estágios de vinte/trinta mil questões fornecem tamanho **medido** do análogo, não resultado de multiplicar cem itens ou tamanho de uma página HTTP.
- O esquema real de `study` permanece separado; seus tópicos/fontes/taxonomia compartilhados não são copiados uma vez por questão.
- Ficam fora do análogo: adoções adicionais em muitos assuntos, revisões históricas, tentativas/scheduler, comentários, likes, telemetry, anexos, arquivos offline, WAL acumulado, backups e infraestrutura.
- Corpos variam conforme os templates. Uma biblioteca com enunciados longos, imagens, muitas fontes ou várias revisões por item pode crescer de forma diferente.
- Para projeção comercial, usar o custo marginal entre estágios maiores e acrescer estruturas/volumes ausentes explicitamente; qualquer extrapolação continua uma estimativa.
- Planos com cinco tópicos repetidos não provam desempenho com cem mil tópicos, milhares de concursos ou filtros de alta seletividade. Esses são ensaios posteriores separados.

O relatório final deve informar contagem, tamanhos medidos de vinte/trinta mil, bytes médios/marginais por questão, peso de FTS/índices, custos ausentes e versão/checksum da fonte usada. Qualidade dos materiais e busca semântica precisam de validação própria.
