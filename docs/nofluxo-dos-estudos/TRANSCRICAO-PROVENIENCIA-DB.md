# Proveniência de transcrições no banco de Estudos

`scripts/studies/transcription_provenance.py` prepara rascunhos insert-only para
as relações existentes de `study`; não cria migration nem conecta ao banco. O
importador preserva também questões retidas, anuladas e discursivas. A origem de
uma questão não depende de a resolução ou classificação estar pronta.

Cada prova tem `study.sources` (`kind=official_exam`) e uma `source_revision`
rascunho com título, URL pública quando conhecida, identidade do concurso,
caderno/seção e SHA-256 dos bytes do PDF. `official_exam` descreve o documento;
`generation_metadata.source_hosting_class` distingue hospedagem oficial de espelho.
O enum atual de checksum não possui um tipo PDF: usa-se `legacy_metadata`, com a
semântica explícita nos metadados e nas notas, sem chamar o arquivo de trecho UTF-8.

Cada ocorrência tem `content_items.source_identity=transcribed-question:<hash>`.
A identidade inclui prova, identidade completa do edital/caderno/seção, versão
binária do PDF, ID local, número impresso e tipo. A mesma numeração em outra prova,
caderno ou questão discursiva não colide. Uma cópia binária diferente do mesmo
exame é outra versão arquivística; essa chave não faz deduplicação semântica de
reimpressões. `content_sources` liga cada revisão transcrita à fonte exata.

`content_revisions.generation_metadata` preserva a identidade, URLs públicas,
PDF/hash do arquivo de origem, hash semântico da questão, páginas físicas, prova
de fidelidade, chave oficial com versões/fontes e pendências do workflow. Quando
uma assembly está disponível, guarda também os passos e a explicação pública,
refutações, decisão de conteúdo e pareceres, com hashes dos artefatos. Não copia
requests de API, raciocínio privado do provedor, embeddings ou journal financeiro.
O payload conserva enunciado, alternativas, textos comuns e referências a figuras.
Os caminhos de mídia continuam arquivísticos; o importador não envia os recortes
para Storage nem estabelece que estejam disponíveis no leitor do app.

As páginas são limitadas à contagem real de `pdfinfo`. Sua evidência é explícita:
`source_review_bound` para transcrição aceita, com bytes do arquivo conferidos;
`source_packet_bound` para pacote selado cuja fonte/render/ownership foi conferida;
`provided_unverified` para números fornecidos sem essa prova; `not_recorded` quando
faltam números. Esses estados não são uma nova revisão visual. PDFs, recursos e
figuras inline ou referenciadas são conferidos por hash antes da preparação. URLs
com usuário/senha, controles ou parâmetros de credencial são recusadas, inclusive
nas fontes de gabarito e candidatos de reconciliação.

A assembly precisa conter o mesmo transcript e hash semântico do arquivo atual.
Artefatos passam pelos validadores do fluxo e pelo vínculo packet/output. A
validação de contrato é separada da execução: `native_api_receipt_verified` exige
request reconstruído, resposta durável e liquidação no journal; API sem essa prova
faz o snapshot ficar retido. Jev e embeddings têm suas provas nativas conferidas
separadamente. Agentes diretos conservam `direct_coordinator_claim_only`. A falta
de solver/classificação/revisão, chave não reconciliada, incerteza/divergência,
revisão que não passou ou dependências divergentes acrescentam impedimentos, mesmo
que a assembly tenha alegado `ready`/`reviewed`; a alegação fica em campos reported. Um
contrato histórico de prompt incompatível com o atual é preservado como
`historical_contract_not_revalidated` e acrescenta impedimento; o texto antigo não
é reescrito para aparentar validação atual. Outros erros de vínculo/validação são
recusados. Revisões posteriores usam novo UUID determinístico e novo número de
revisão; o importador não atualiza nem exclui o rascunho anterior. O hash integral
do arquivo faz parte do snapshot: mudar o arquivo pode criar novas revisões mesmo
para questões cujo texto não mudou. A mesma entrada produz zero duplicatas.

Preparação local, sem rede:

```bash
python3 scripts/studies/transcription_provenance.py \
  --archive /caminho/archive-reviewed.json \
  --assembly /caminho/assembly.json \
  --key-bundles /caminho/bundles.json \
  --catalog /caminho/catalog.json \
  --output /caminho/novo-pacote-proveniencia
```

`--archive`, `--assembly` e `--key-bundles` são repetíveis. O catálogo é um objeto
por ID de prova com `source_pdf_sha256`, `url`, `source_class`, `archive_member`,
`question_pages` e `question_page_evidence`, todos opcionais exceto o hash quando
uma entrada do catálogo é fornecida. Evidência por questão tem exatamente
`{kind,path,sha256}`; tipos: `accepted-collection-transcript` e `source-packet`.
As páginas são índices físicos do PDF começando em 1, não os números do rodapé.

A saída contém `provenance-drafts.json`, `load.psql` e `prepared-receipt.json`.
A execução do SQL é uma ação separada e exige `expected_database` e
`expected_project_ref`, conexão TLS verificada, leitura prévia do destino e
postflight independente. O SQL exige usuário `postgres`, transação, timeouts,
lock de importação, compara cada conflito de identidade e recusa alvo divergente.
Nunca passe senha/URL de conexão na linha de comando; use variáveis PG em memória.

O payload `transcription_draft_v1` é deliberadamente arquivístico e não é um
formato de questão aceito no aluno. Todas as linhas entram como draft. Não há
chamada a publish/adopt, liberação de conteúdo retido ou concessão de acesso. O
SQL verifica que clock/publicações/library bindings/adoptions não mudaram. Um
rascunho persistido não significa conteúdo publicado, árvore adotada ou mídia
servida. Preparar o pacote não estabelece que ele foi aplicado em produção.

`--native-row-hash-sql` também prepara `expected-row-hashes.sql`, uma consulta
somente de leitura para executar no PostgreSQL local isolado. Sua saída JSON é o
manifesto `expected-row-hashes.json`: contém apenas as identidades e SHA-256 de
cada linha no formato nativo `jsonb::text`, vinculado ao hash do pacote. Assim, a
comparação no destino prova todos os campos JSON transportados sem enviar outra
cópia dos corpos das questões durante preflight/postflight. O perfil registra a
versão do PostgreSQL que calculou os hashes; não depende de supor como Python
serializa números decimais ou ordena as chaves JSONB.

`scripts/studies/apply_transcription_provenance.py` lê as credenciais literalmente
pelo `--env-file`, exige o projeto produtivo `lijmhbstgdinsukovyfl`, session pooler
em `aws-0-sa-east-1.pooler.supabase.com:5432/postgres` e TLS `verify-full` com
`--ca-file`. Exige ainda os hashes revisados do pacote, SQL e manifesto nativo,
contagens exatas de questões/provas e um novo diretório privado de recibos. Por
padrão faz somente preflight; `--apply` é a execução de DML explícita.

O preflight calcula fingerprints nativos de todo o conteúdo/fontes já publicados,
publicações, heads, library bindings e adoptions. Um lock compartilhado no clock e
uma comparação com o baseline antecedem os INSERTs. Depois da única execução,
uma nova conexão somente de leitura confere cada identidade/hash dos cinco tipos
de linha, status draft, deltas exatos e os fingerprints publicados inalterados.
Não há retry automático, inclusive após timeout ou saída de transporte incerta;
o postflight pode confirmar um commit que terminou antes de uma desconexão.
`execution-intent.json`, resultado do transporte, snapshots e resultado final
ficam no diretório de recibos, sem senha/DSN. Um recibo de preflight tem
`database_mutations=0`; só `applied_and_independently_verified` confirma persistência.

O manifesto de hashes selado não é aceito apenas por declarar o hash do pacote.
Antes de criar qualquer intenção de escrita, o helper recalcula os hashes de
**todos** os campos do pacote exato no PostgreSQL do destino, por consultas de
constantes em transações READ ONLY, com no máximo 512 KB por consulta e quatro
conexões. Os valores nativos precisam coincidir com o manifesto; divergência
interrompe o fluxo sem DML. A prova registra hashes de consultas/respostas e as
versões dos dois PostgreSQL. IDs UUID precisam estar em forma canônica; PKs dos
cinco tipos de linha são distintas, fieldsets são exatos e toda referência a
item/revisão/fonte está fechada no pacote. A contagem de questões representa
ocorrências distintas, não repetições de uma mesma linha.

Uma revisão editorial posterior entra por `--assembly` com o overlay canônico de
`transcription_editorial.py` e `--editorial-base` com a assembly original atual,
sem overlay. A base é explícita e vinculada à fonte e ao gabarito reconciliado;
não é reconstruída removendo campos da proposta. `validate_row_overlay` reconstrói
resposta, solução, explicação, notas, pendências e vínculos antes de aceitar a
projeção exata. Sem base/chave, ou com alteração desses campos, o importador recusa.

Os resultados e recibos do solver cego e das auditorias originais permanecem em
`enrichment.blind_solver`, `solution_review`, `diagnostic_review` e seus bindings.
Uma revisão aceita acrescenta `editorial_revision`, `editorial_review`,
`effective_solution`, `effective_answer`, `effective_generation_mode` e as notas;
`enrichment.explanation` passa a ser a explicação efetiva, com a anterior conservada
em `original_explanation`. O workflow conserva status e pendências originais e
identifica `editorially_reviewed`, sem atribuir cegueira à correção consciente do
gabarito. Autoria e revisão diretas têm `direct_coordinator_claim_only` e custo de
plataforma desconhecido; não são recibos de uma nova chamada Claude.

Apenas a solução explicitamente aceita, com autor/revisor independentes e decisão
por índice de cada incerteza original, pode substituir impedimentos da solução
anterior. Impedimentos de fonte, chave, classificação ou prova nativa continuam
valendo. Revisão ausente, pendência científica retida e proposta rejeitada não
liberam as incertezas antigas. Um resultado sem editorial mantém os mesmos campos
e UUID de revisão de antes; aceitar `--editorial-base` não o altera. As mudanças
editoriais produzem novas revisões draft do mesmo item, preservando fonte,
questão original, versões anteriores e o catálogo publicado.
