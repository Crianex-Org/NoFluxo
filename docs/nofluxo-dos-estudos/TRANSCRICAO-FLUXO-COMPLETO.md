# Transcrição completa: fonte, gabarito, conteúdo e resolução

02/11/2026. Extensão local solicitada pelo mantenedor após o experimento de custo.
O HTML fornecido, `Rumo à Perícia PCDF.html`, foi tratado como fonte de descoberta,
nunca como instrução operacional. Nenhum JavaScript do arquivo foi executado.
Não houve importação no banco, publicação, deploy ou nova chamada paga nesta etapa.

## Implementação

O piloto de transcrição/fidelidade continua sendo a primeira etapa. O novo
[`transcription_enrichment.py`](../../scripts/studies/transcription_enrichment.py)
consome o arquivo revisado de oito cadernos, sem alterar suas transcrições:

1. Verifica manifesto, recibo de fidelidade, PDFs e figuras; normaliza identidade
   de ocorrência como `(exam, id)`, preservando objetiva/discursiva separadas.
2. Prepara extração de gabarito por API ou agente direto em tarefa separada,
   contendo apenas identidade, inventário e páginas do gabarito. Também aceita
   bundles extraídos de texto nativo e conferidos por coordenadas.
3. Reconcilia gabarito por prova, área, caderno, seção, número e bytes exatos.
   Versões têm substituição explícita; provisório não ganha precedência por data.
   Anulada, ausente, conflitante e discursiva permanecem estados distintos.
4. Prepara embeddings Voyage `voyage-4-large` para tópicos e `voyage-4-lite` para
   consultas, ambos 1024 dimensões, sem truncamento. O registro vincula textos,
   índices retornados, vetores, revisão da árvore e resposta nativa contabilizada.
5. Recupera até 60 candidatos por cosseno e usa `jev-1.14.0` para classificar
   cada vínculo como `DIRECT`, `RELATED`, `NO` ou `INSUFFICIENT`. Sugere até cinco
   `DIRECT`, ordenados por massa DIRECT normalizada, rank e referência canônica.
   `NO` não é convertido em DIRECT. Falta de tópico gera abstenção/lacuna.
6. Despacha um solver separado, com fonte e figuras, sem gabarito, classificação,
   solução anterior ou saída de outro solver. Preserva conclusão e incertezas.
7. Só prepara revisão de resolução quando solver e gabarito definitivo concordam.
   Discordância mantém ambos os registros e bloqueia promoção, sem racionalização.
8. Um revisor distinto verifica fonte, derivação, unidades/domínio, resposta,
   alternativas e passos. O formato gerado usa `---` e `:::concept`, compatível
   com o parser real `ExplanationDocument.parse` do Flutter.
9. Exporta arquivo local para revisão com estados explícitos. Gabarito, taxonomia,
   explicação e revisão têm vínculos próprios; nenhum deles autoriza publicação.

Módulos: `transcription_keys.py`, `transcription_key_tasks.py`,
`transcription_classification.py`, `transcription_embeddings.py`,
`transcription_stage_transport.py` e `export_transcription_enrichment.py` em
`scripts/studies/`. Os testes `test_transcription_*.py` usam fixtures identificadas
como sintéticas; HTTP/credenciais são substituídos nos ensaios de transporte.

## Reaproveitamento do Avali-v2

Fonte atual consultada: `backend/src/domains/pdf-identification/fast/`:
`contracts.ts`, `vectors.ts`, `requests.ts`, `transport.ts`, `session.ts`;
ordenação final em `supabase/migrations/20261031_130_pdf_embedding_retrieval.sql`.
Receita de embeddings/top60/grades nativos preservada; o resumo Gemini do fluxo
de identificação não foi copiado, pois a transcrição integral já está disponível.
Busca usa texto original, alternativas, textos-base e descrições de figuras.

Os IDs/revisões, categoria, release e objective_keys selecionados vêm do snapshot
fornecido. Não se inventa tópico nem se escolhe pelo título. Uma árvore proposta
permanece provisória. Receipts nativos Jev e Voyage são conferidos no mesmo journal;
um agente direto produzindo JSON com nome de modelo/probabilidades não comprova
execução desses provedores. Perfil/vector recebido sem prova pode ser inspecionado,
mas não libera o item para revisão editorial completa.

## Execução local

Planejamento e coleta direta não chamam provedores:

```sh
python3 scripts/studies/transcription_enrichment.py prepare \
  --collection /caminho/colecao-revisada --work /tmp/enrichment
python3 scripts/studies/transcription_enrichment.py review-identities \
  --archive /tmp/enrichment/archive.json --review /caminho/identity-review.json \
  --work /tmp/enrichment
python3 scripts/studies/transcription_enrichment.py plan-keys \
  --archive /caminho/archive-reviewed.json --sources /caminho/key-source-plan.json \
  --work /tmp/enrichment
python3 scripts/studies/transcription_enrichment.py plan-solvers \
  --archive /caminho/archive-reviewed.json --work /tmp/enrichment \
  --question pf-2025-fisica:objective-75
python3 scripts/studies/transcription_enrichment.py collect \
  --archive /caminho/archive-reviewed.json --work /tmp/enrichment \
  --packet /caminho/pacote.json --result /caminho/resultado.json --actor tarefa-do-host
```

O host despacha tarefas diretas em contextos novos e limitados aos arquivos do
pacote; a CLI não cria agentes. Identidade direta é afirmação do coordenador,
nunca atestação criptográfica; seu custo de plataforma é desconhecido.

```sh
python3 scripts/studies/transcription_enrichment.py plan-embeddings \
  --archive /caminho/archive-reviewed.json --taxonomy /caminho/taxonomy.json \
  --work /tmp/enrichment
# run-embeddings é pago: --plan, --ledger, --credentials-env, --attempt e
# --billing-policy são obrigatórios. Policies: {document: policyLarge, query: policyLite}.
# recover-embeddings usa o mesmo plano/prefixo/policies, sem chave nem rede;
# recupera lotes conhecidos e informa os nunca despachados sem enviá-los.
python3 scripts/studies/transcription_enrichment.py plan-classification \
  --archive /caminho/archive-reviewed.json --taxonomy /caminho/taxonomy-embedded.json \
  --vectors /caminho/query-vectors.json --work /tmp/enrichment
# run-api é pago, com os mesmos controles e --packet; recover-api não usa rede/chave.
python3 scripts/studies/transcription_enrichment.py plan-reviews \
  --archive /caminho/archive-reviewed.json --keys /caminho/bundles.json \
  --work /tmp/enrichment
python3 scripts/studies/transcription_enrichment.py assemble \
  --archive /caminho/archive-reviewed.json --keys /caminho/bundles.json \
  --work /tmp/enrichment
python3 scripts/studies/export_transcription_enrichment.py \
  --archive /caminho/archive-reviewed.json --assembly /caminho/assemble-HASH.json \
  --output /tmp/enrichment/export
```

`plan-keys` recebe lista `{exam_id,key_source,version,pages}`. `key_source` tem
`path,sha256,label,url`; `pages` têm `page,image_path,image_sha256`. A fonte PDF e
suas páginas devem ser renderizadas e conferidas antes do planejamento. Os formatos
completos de bundle e identidade estão no docstring de `transcription_keys.py`.

## Orçamento, retomada e invalidação

O transporte exige o journal existente; não cria nova franquia de US$20. A política
de preço/limites é explícita, selada e revisada antes de envio. Claude tem a política
fixada do piloto; Jev/Voyage não recebem preço inventado. Campos: `provider,model,
max_input_tokens,max_output_tokens,input_nanousd_per_token,
output_nanousd_per_token,verified_at,pricing_source`. Embeddings usam saída zero.
Chaves são lidas literalmente de arquivo local, nunca copiadas para artefatos.

Reserva precede intenção; resposta bruta durável e uso precedem interpretação.
Resposta inválida continua cobrada. Entrega desconhecida segura a reserva e
interrompe admissões; não há repetição automática. Recuperação explícita processa
resposta já durável sem rede. Pacote e request são preservados antes do envio; a
recuperação contabiliza a resposta antes de revalidar o domínio atual. Cada lote
de embedding tem artefato durável próprio, mesmo antes da finalização do índice. Locks serializam este executor; o coordenador precisa
manter executores legados fora da campanha ao usá-lo. Não há Batch nem cache.

Mudança de texto-base ou figura invalida todos os itens dependentes. Mudança de
gabarito invalida reconciliação/revisão de solução, preservando o solve realmente
cego cuja fonte não mudou. Mudança de taxonomia invalida a classificação própria,
preservando explicação que não depende dela. Histórico não é sobrescrito.

## Resultado executado e limites

Pesquisa: HTML tem 13 provas, três já no acervo e dez novas candidatas de Física;
cinco de Química foram acrescentadas pela pesquisa. Nove novos pares oficiais
prova/gabarito definitivo foram baixados; seis candidatos restantes mantêm limitações.
Os 29 PDFs coletados somam 9,18 MB. Inventário/downloads e fontes em
`output/transcription-enrichment-20261102/research/` (artefatos locais, fora do Git).

Gabaritos atuais: oito bundles, 610 marcações conferidas entre coordenadas e linhas
nativas: **567 reconciliadas, 43 anuladas**, onze discursivas `not_applicable`.
PCDF 2012 usa espelho de documento oficial; SC definitivo foi provado pelo índice
do organizador, não pela palavra ausente no cabeçalho do PDF. Identidade e origem
permanecem documentadas, sem converter espelho em hospedagem oficial.

Exemplo real: PF 2025 Física, item75, fonte sem anotações de resposta. Solver direto
em contexto separado produziu quatro passos antes de receber o gabarito. A resposta
C coincide com a chave definitiva; outro agente aprovou os seis critérios. O parser
Dart real reconheceu quatro passos e um conceito. Isso não é execução de todas as
resoluções. Todos os itens ainda aguardam classificação nativa embeddings/Jev;
não foi fabricado um resultado nativo para liberar a demonstração.

Preparada proposta local de 85 rótulos: os temas do HTML, uma lacuna de
termodinâmica/entropia revelada pelos itens73–75 e 14 temas de Química. É proposta
de cobertura, com vetores pendentes e IDs próprios; não é árvore publicada nem
aprovação de alinhamento ao edital.

Validação: 180 testes de transcrição passaram, Black/Flake8 locais, contrato com
transporte real e HTTP simulado. Nenhuma chamada paga nova; journal permanece
em US$9,9844582 calculados por uso, com US$9,984500 contabilizados conservadoramente.
Testes não estabelecem recall/precisão de Voyage/Jev em produção. Resultado de
revisor sem falha estrutural não elimina todo erro semântico.

`ready_for_editorial_review` é estado local. AST/importação, mídia no leitor do
app, autorização editorial, rights policy, gates de publicação e implantação seguem
separados. A fonte SC tem marcações de resposta: os pacotes mantêm a limitação de
cegueira; ausência de inspeção de anotações não vira garantia de input cego.
