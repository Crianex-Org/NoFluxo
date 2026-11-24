# Fundação local do banco de estudos — implementação e resultados

Data: 2026-10-12. Branch: `feat/nofluxo-dos-estudos`. Estado: implementado e verificado **somente no Supabase local isolado**. Este registro atualiza o estado de implementação do plano; não afirma entrega do app/admin/MCP completo.

## O que existe

- `supabase/migrations/202610120001_study_content_foundation.sql`: schema privado `study`, identidades/revisões de tópicos e objetivos, fontes, assuntos/currículos versionados, árvores sem profundidade fixa, pré-requisitos, taxonomia global, classificações temporais, questões/teorias e famílias, alinhamentos tipados, adoções com revisão fixada, relógio transacional, FTS e outbox.
- `supabase/migrations/202610120002_study_adoption_scope.sql`: conteúdo adotado na raiz precisa avaliar/ensinar um tópico exato daquele currículo. Agrupamento não permite importar material sem relação com o assunto.
- Publicação por funções, com comparação do head esperado, recibo de dependências e idempotência. Publicado não pode ser reescrito. `service_role` é infraestrutura confiável; `anon` e `authenticated` não têm acesso ao schema nem às respostas.
- Questões ABCD/ABCDE/CE validadas estruturalmente; família e objetivos explícitos, fonte publicada e classificação são necessários. Inventários contam itens distintos, com snapshot e distinção entre `assesses`, `requires` e `teaches`.
- O piso de 20 aparece em `study.current_topic_coverage`, com déficit e famílias distintos. Não bloqueia tópicos incompletos em composição; não define quantidade de respostas do aluno.

Os dois SQLs dependem apenas das roles padrão do Supabase e de `auth.users`, sem reaplicar o baseline acadêmico antigo. Futuro deploy deve usar o mesmo projeto da website conforme o plano; a prova desta etapa usa outra instância local, sem dados pessoais ou conexão ao hosted.

## Material original revisado

| Tópico | Assunto adotante | Questões | Teorias |
|---|---|---:|---:|
| Limites laterais de funções reais | Cálculo 1 | 20 | 1 |
| Regra do produto | Cálculo 1 | 20 | 1 |
| Medidas de posição e dispersão | CGU — Ciência de Dados (amostra) | 20 | 1 |
| Modelos de serviço de nuvem | CGU — Infraestrutura de TI (amostra) | 20 | 1 |
| Teorema de Euler modular | Matemática Discreta (demonstração) | 20 | 1 |

Total: 100 questões (32 ABCD, 21 ABCDE, 47 CE), cinco teorias, cinco contratos de tópico, quatro assuntos, 17 nós de taxonomia, 95 famílias e 105 adoções. Euler fica sob Matemática → Matemática Discreta → Teoria dos números → Aritmética modular → Teorema de Euler. São amostras; não são os currículos completos de CGU/Cálculo 1 e Euler não representa cobertura do edital.

Os cinco JSONs ficam em `supabase/fixtures/studies/`. Subagentes autores escreveram material em português, MathJax, explicações, razões de distratores, objetivos, referências e dificuldade inicial. Dois críticos independentes revisaram todas as cem questões e cinco teorias. Corrigimos a redação da mediana, razões genéricas em CE e a explicação da normalização da média ponderada. Não encontramos gabarito incorreto nessa revisão; dificuldade continua estimativa editorial, sem respostas de alunos. Renderização MathJax/mhchem ainda pendente.

O loader usa UUIDv5 e transação única; rerun exige hash idêntico e compara payload/metadados/manifesto publicado. Alteração do fixture exige nova revisão/banco, não sobrescrita. Origem SQL `ai_generated` com metadado `ai_original`; fontes citadas não significam questão oficial copiada. Checksums cobrem metadados de referência, não bytes de documento não ingerido. Prerequisitos ainda sem material correspondente são rótulos explícitos não resolvidos; não inventamos tópicos nem cobertura.

## Execução reproduzível

Requer Python 3.11+, Docker Desktop e Supabase CLI (verificado com 2.116.0). Executar na raiz do worktree. A CLI escreve cache próprio; nesta sessão o executor precisou da permissão de sandbox para a CLI/Docker e o worktree gerenciado.

```bash
python3 scripts/studies/local_database.py
python3 scripts/studies/load_fixtures.py
docker exec -i supabase_db_nofluxo-studies-local-20261012 \
  psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 \
  < scripts/studies/test_foundation.sql
python3 scripts/studies/test_clock_concurrency.py
python3 scripts/studies/measure_storage.py --inventory \
  > /private/tmp/nofluxo-study-inventory.json
```

O bootstrap cria o projeto `nofluxo-studies-local-20261012` em `/private/tmp/nofluxo-studies-local-20261012`, banco na porta 58422, API 58421. Guarda nome/image/labels/porta do container e socket Docker local, recusa projeto linked e chain extra. Só copia migrations `20261012*_study*.sql` para o runtime; nunca reaplica os SQLs manuais legados. `--start-only` não prepara/aplica migrations. Não implementa `db push`, reset, stop nem conexão remota. Logs da CLI ficam privados, fora do Git, sem credenciais no console.

Na primeira execução desta sessão a migration 001 foi aplicada diretamente com psql após conferência do alvo. Seu hash exato foi conferido e registrado na history local via CLI; a 002 foi aplicada pela chain isolada da CLI. Rerun do bootstrap e loader passou sem alterar conteúdo. Uma instância com schema já existente sem history correspondente é recusada; não reparar history de outro alvo para contornar a guarda.

Para vetores, instalar a extensão apenas nesse banco local verificado:

```bash
docker exec supabase_db_nofluxo-studies-local-20261012 \
  psql -X -U postgres -d postgres -v ON_ERROR_STOP=1 \
  -c 'CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions;'
python3 scripts/studies/measure_storage.py --benchmark --vectors --vector-rows 5000 \
  > /private/tmp/nofluxo-study-storage-report.json
```

O benchmark já foi executado nesta instância e recusa recriar `study_benchmark`. Inventário é read-only e pode ser repetido. Os sintéticos permanecem naquele schema separado e não entram no catálogo `study`.

## Verificação executada

- Ambas as migrations aplicadas em PostgreSQL 17.6/Supabase; pgvector 0.8.2 instalado apenas para o ensaio local.
- **71 checks SQL passaram**, com ROLLBACK das mutações: permissões reais anon/auth/service, validação tipada/objetivos/famílias, imutabilidade, ciclos inclusive multirow/forward refs, recibo stale, CAS/idempotência, snapshots antigos, árvore profunda, deduplicação de múltiplas classificações e adoção relevante na raiz.
- Concorrência real em duas sessões: incremento não committed invisível, segundo escritor bloqueado no clock, rollback do primeiro, segundo reutiliza sequência e faz rollback. Clock final 238, zero publicações de teste remanescentes.
- Inventário: Matemática inclui 80 questões distintas; ramo profundo Euler inclui 20. Requires-only não inflaciona cobertura; novo head global não modifica adoção fixada no assunto.
- Loader idempotente, bootstrap com history, sintaxe Python e checks Black 25.11.0/Flake8 7.3.0 do repositório passaram. O comando frontend `check:boundaries` solicitado pelo guia está ausente neste checkout; nenhum código frontend foi alterado. Fonte e hashes: [LOCAL-VERIFICACAO.json](LOCAL-VERIFICACAO.json).

## Armazenamento físico medido

O ensaio replica payloads realmente publicados nas onze tabelas de custo proporcional, incluindo índices/FTS, fontes/alinhamentos, família, recibo, ledger de publicação/adoção, outbox, uma adoção por questão e quatro propósitos. VACUUM/ANALYZE antes de cada medida; auxiliares do benchmark ficam fora da soma abaixo.

| Questões sintéticas | Domínio de questões + índices | Média por questão | Marginal desde estágio anterior |
|---:|---:|---:|---:|
| 1,000 | 7.95 MiB | 8.14 KiB | — |
| 10,000 | 70.33 MiB | 7.20 KiB | 7.10 KiB |
| 20,000 | 135.25 MiB | 6.92 KiB | 6.65 KiB |
| 30,000 | 200.77 MiB | 6.85 KiB | 6.71 KiB |

No estágio 30k, a média é **7.017 bytes / 6,85 KiB por questão**; o incremento de 20k para 30k foi **6.870 bytes / 6,71 KiB**. O total é aproximadamente **201 MiB**. Esses números incluem relações/índices/metadados, não somente o enunciado. Revisões de conteúdo representam 76.824.576 bytes do total; são 65.085.440 bytes de tabela e 11.739.136 de índices. Payload JSONB médio medido: ~775 bytes por linha nessa representação física; texto de busca e tsvector são adicionais.

Vetores em tabelas separadas, cinco mil linhas por perfil:

| Dimensões float32 | Linhas | Vetor/tabela + PK, antes do HNSW, por linha | Tabela + PK + HNSW, por linha |
|---:|---:|---:|---:|
| 512 | 5,000 | 2.81 KiB | 5.48 KiB |
| 1024 | 5,000 | 5.50 KiB | 13.50 KiB |

Um vetor por questão acrescentaria, por extrapolação, ~5,48 KiB (512) ou ~13,50 KiB (1024) nessa configuração. Para 30k questões, banco + vetores seria aproximadamente 361 MiB ou 596 MiB; esses totais combinados são projeções dos perfis de 5k, não medidas de um HNSW com 30k vetores. Não escolhemos modelo/dimensão ainda. Vetores determinísticos sintéticos não são Voyage e não demonstram recall/latência/qualidade semântica.

CGU: os volumes de 20–30k discutidos no plano têm agora análogo local medido de ~135–201 MiB para questões sem vetores. Árvores completas, mais adoções/revisões por item, teorias, progresso/tentativas, comentários, analytics, anexos, WAL/backups e infraestrutura entram separadamente. Cinquenta/cem/milhões de tópicos e concorrência sob carga não foram ensaiados. Repetir templates também reduz diversidade lexical; índices de um catálogo real podem crescer de outro modo.

Supabase cobra disco **provisionado**, não cada byte de questão: documentação consultada em 12/10/2026 informa 8 GB incluídos por banco primário em Pro/Team gp3 e excedente US$0,125/GB-mês equivalente (cobrança horária). A utilização atual e o plano do projeto da website não foram consultados; não há estimativa de fatura completa nesta etapa. [Fonte oficial de preços de disco](https://supabase.com/docs/guides/platform/manage-your-usage/disk-size).

Dados completos: [STORAGE-RESULTADOS.json](STORAGE-RESULTADOS.json). Regras/limites de soma e simulação: [STORAGE-METODOLOGIA.md](STORAGE-METODOLOGIA.md).

## Limite da entrega e próxima implementação

Esta fundação é concreta para construir o serviço editorial. Na fundação inicial, MCP/capability keys e validator API ainda não existiam; agora foram implementados localmente no [guia editorial](MCP-EDITORIAL-LOCAL.md), com recusa de HTML cru e provenance explícita. API de entrega sem spoiler, índice persistido, scheduler/tentativas, comentários, admin e app continuam pendentes. Os recibos da fundação inicial são somente `local_structural`, com `semantic_status=not_run`; `study.environment=local` é convenção da infraestrutura SQL confiável, não fronteira de segurança suficiente para permitir recibos de produção.

O próximo passo identificado no ensaio inicial foi o serviço editorial compartilhado pelo MCP e admin (a parte MCP local agora implementada): stage/inspect/batch, chave editorial com escopos, API validator fora da transação, receipts de dependências e publicação sob CAS. A medição dá uma baseline; otimizações e escolha de embeddings precisam de benchmark de qualidade/carga próprio. Nada foi aplicado ao Supabase hosted, publicado, pushed ou deployed.

## Busca editorial: atualização posterior ao ensaio físico

Embeddings reais agora foram testados, em cache privado fora do banco: [RETRIEVAL-TESTES.md](RETRIEVAL-TESTES.md) / [RETRIEVAL-RESULTADOS.json](RETRIEVAL-RESULTADOS.json). Esse teste de110 documentos/400 queries e17 verificações de métricas/transporte não transforma vetores sintéticos do STORAGE em vetores reais, não instala índice no study, não executa validação semântica de publicação e não altera a evidência SQL anterior.


## Evolução editorial local — 13/10/2026

Este documento registra a fundação/benchmark inicial. Migrations 003/004 e serviço/MCP stdio agora estão implementados/aplicados no mesmo projeto local isolado, com chaves/capabilities, source excerpts, batches/receipts, inventário adopted, publicação/recover e budget. Consultar [guia editorial](MCP-EDITORIAL-LOCAL.md) para configuração, testes atuais e limites. Os 71 checks e os 100 itens originais acima são evidência histórica da fundação, não teste de Claude real nem total atual incluindo fixtures adicionais de testes.

Validação Claude real está explicitamente adiada por instrução do usuário em 2026-10-13; disponibilizar uma credencial não substitui essa decisão. O workflow editorial também produz receipts `local_test`, claramente marcados e sem aprovação semântica.
