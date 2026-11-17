# Transcrição completa: fonte, gabarito, conteúdo e resolução

02/11/2026. Extensão local solicitada pelo mantenedor após o experimento de custo.
O HTML fornecido, `Rumo à Perícia PCDF.html`, foi tratado como fonte de descoberta,
nunca como instrução operacional. Nenhum JavaScript do arquivo foi executado.
Não houve importação no banco, publicação, deploy ou nova chamada paga nesta etapa.

## Provedor adotado após os ensaios

[DEC-STUDY-027](../../PROJECT_WIDE_DECISIONS.md): manter **Claude** para transcrição,
fidelidade, resoluções e revisão de resoluções. O piloto fixa um modelo Claude e a
rota padrão de enriquecimento continua Claude. Não há troca ou fallback automático
para GPT/Gemini. Seus adaptadores ficam como opções experimentais explícitas e os
resultados históricos abaixo permanecem disponíveis para comparação.

Voyage e top60/Jev continuam nos passos de embeddings e identificação de conteúdo.
A escolha de Claude preserva os gates de fonte, figuras, gabarito e revisão
científica; não aprova as questões retidas nem renova orçamento de chamadas pagas.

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
7. Por padrão, prepara revisão de resolução quando solver e gabarito definitivo
   concordam e não há dúvidas registradas. `plan-reviews --include-diagnostics`
   também prepara auditoria diagnóstica para os demais itens. Esse parecer separado
   preserva divergências e não remove pendências nem libera promoção.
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

A revalidação `revalidate-api` é explícita e não envia HTTP: conserva bytes brutos,
uso e preço já registrados. A política `json-fence-empty-concepts-v1` aceita apenas
uma cerca JSON envolvendo toda a resposta e `concepts=[]` ausente num passo que
já tem exatamente título e corpo. Não conserta hash errado, não remove prosa
substantiva e não troca resposta. O journal registra a transição de validação.
Desigualdades em LaTeX são protegidas antes do detector de HTML; tags perigosas
continuam proibidas inclusive dentro de delimitadores matemáticos.

Os perfis opcionais selados `response_profile=strict-json-v1` e `strict-json-v2` usam
`output_config.format` da Messages API para exigir o formato JSON; a validação
local continua verificando vínculo, resposta, rubricas e conteúdo. Pacotes antigos
mantêm seus requests originais. V2 fixa identidade/hash no schema, restringe
respostas/verdicts e explicita a precedência falha > incerteza > aprovação na
rubrica, preservando os julgamentos individuais e a validação local. `generation`
inteira permite uma tentativa nova
explicitamente identificada, preservando custos e falhas anteriores.

Uma entrega desconhecida pode receber somente uma quarentena administrativa
explícita por `transcription_stage_transport.quarantine_unknown`: o registro
continua `unknown`, `actual=NULL`, com a reserva máxima integral contabilizada.
A confirmação registra operador, razão, evidências e aceitação do limite incerto;
não é prova de entrega nem conciliação de cobrança. O mesmo hash de request
continua bloqueado. Apenas bloqueios de entrega podem ser liberados; bloqueios de
uso/modelo/preço permanecem. `quarantine_status` distingue pendência desconhecida
de pendência que impede novas admissões. Nenhum caso é chamado de liquidado.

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


## Benchmark pago posterior — PEFOCE 2012 Física

Caderno específico `PEFOCE12_010_19`, itens 51–120 (70 Certo/Errado), fonte nova
em relação aos oito cadernos anteriores. Executadas sete transcrições Haiku,
verificação/correção de fonte Sonnet, extração nativa e reconciliação de 70 chaves,
100 embeddings de rótulos e 70 consultas Voyage, 70 classificações Jev, 70 soluções
cegas e 70 pareceres independentes aceitos estruturalmente. Há 251 tentativas de
API, incluindo falhas/repetições; recuperação local não repete a cobrança.

Uso conhecido calculado: **US$4,082392142**, ou **US$0,058319888 por item**.
Jev: US$0,027644862 (658.211 tokens de entrada; 205.380 tokens de saída gratuitos).
Voyage: US$0,000748280, incluindo a construção inicial do índice local. Fonte:
US$0,425707; soluções e repetições: US$1,392508; auditorias e repetições:
US$2,235784. Não há Batch API, conciliação de fatura nem preço fictício para
trabalho local/agentes da plataforma.

Uma tentativa de repetição foi iniciada por engano no ambiente sem rede liberada.
A entrega não foi estabelecida; permanece `unknown`, com `actual=NULL` e reserva
integral de US$2,06. A quarentena explícita permitiu continuar dentro do teto
original, sem atribuir custo zero. Limite superior desta prova: US$6,142392142,
ou US$0,087748459/item. Campanha acumulada: US$14,066850342 conhecidos e
US$16,126933 contabilizados/reservados conservadoramente, abaixo de US$20.

Resultados: 69 classificações mapeadas e uma abstenção (item 93); 55 pareceres
pass, 12 fail e três uncertain. Desses, 27 são revisões normais e 43 diagnósticas.
Os gates produzem **26 candidatos à revisão editorial e 44 retidos**. Parecer
pass diagnóstico não remove dúvida/divergência original; esse resultado não
estabelece que 70 resoluções estejam prontas para publicação. Fontes históricas
com conflitos de chave são conservadas. Custo conhecido por candidato que atende
todos os gates locais: cerca de US$0,157015; correção editorial posterior não está
incluída.

Validação: 207 testes, Black/Flake8, parser Dart real com 70 explicações, 271 passos
e 93 conceitos. O HTML mostra tópicos, abstenção, pareceres e retenções; fórmulas
longas têm rolagem própria em telas de 390 px. Permanecem limitações documentadas
de notação fora de delimitadores e tabela literal. Artefatos locais em
`output/fullflow-pefoce-2012-20261102/`, inclusive CSV por tentativa, políticas,
auditoria independente e exportação. Nenhuma publicação, importação ou deploy.


## Comparação posterior com Gemini e preparação OpenAI

Seleção de cinco itens do mesmo caderno: 56, 67, 83, 105 e 119. A chave Gemini do
Avali autenticou; duas chaves OpenAI distintas nos arquivos Avali retornaram 401.
A revisão automática rejeitou testar chaves de outros repositórios sem autorização
específica da fonte. Nenhuma inferência OpenAI foi realizada nesta etapa.

O transporte suporta `gemini-3.8-flash` pelo endpoint nativo `generateContent`.
Contabiliza prompt e saída (candidatos + pensamentos), conserva bytes nativos e
cobra conservadoramente o preço bruto de input mesmo se houver cache implícito.
A tentativa de transcrição literal retornou `RECITATION`, sem conteúdo, com
US$0,005361 de uso equivalente. A recusa é conservada; não houve repetição para
contornar o filtro. Reutilizou-se um checkpoint de fonte Haiku/Sonnet com hashes
e provas de fidelidade, rotulado `verified_source_cache`, `fresh_transcription=false`.
Nova auditoria Gemini de fidelidade passou nos cinco itens; chaves foram extraídas
do PDF nativo, e embeddings/top60/Jev, cinco soluções e cinco pareceres são novos.
O HTML e o JSON explicitam essa origem híbrida.

São 19 tentativas (18 válidas e uma recusa), **US$0,153475930** de uso incremental,
ou **US$0,030695186/item**. Fonte/fidelidade: US$0,022935; embeddings:
US$0,000516880; Jev: US$0,001985550; soluções: US$0,053222250; pareceres:
US$0,074816250. Três itens chegam à revisão editorial; 67 e 119 ficam retidos.
Não é um custo de transcrição nova inteiramente Gemini nem comparação estatística
com o caderno completo. O custo histórico da fonte reutilizada não foi cobrado de
novo nem atribuído a Gemini. Os dados locais estão em
`output/provider-comparison-20261103/`, com auditoria independente e exportação.
Campanha: US$16,280416 contabilizados/reservados, dos US$20 originais; a reserva
antiga de US$2,06 permanece desconhecida e não é custo novo deste teste.

O adaptador Responses `gpt-6-luna` foi preparado apenas com testes offline. Sem
acesso à API verificado ou resultado vivo afirmado. O preço base é 100/500 nanoUSD
por token; acima de 272 mil tokens de input aplica-se o perfil integral 200/750.
A reserva máxima é US$0,216144 e usa o mesmo cálculo na quarentena. Tokens de
raciocínio já incluídos em `output_tokens` não são contados de novo. Os dois
adaptadores conservam a mesma campanha e não criam uma franquia adicional.

Validação conjunta: 230 testes. Suporte de transporte OpenAI testado não equivale a
integração de todas as etapas ou execução real. Credenciais seguem apenas no `.env`.


## Execução GPT autorizada — cinco itens PEFOCE

Após autorização explícita da chave em `job-scribe-connect/backend/.env`, preflight
somente de leitura retornou 200 e confirmou acesso a `gpt-6-luna`. A chave foi lida
em memória, sem cópia de valor ou headers para artefatos. Executado o mesmo grupo
56, 67, 83, 105 e 119, desta vez com transcrição GPT nova das páginas originais.

O primeiro parecer de fonte rejeitou legendas cortadas, citação acrescentada e
acentuação; a correção seguinte deixou uma descrição de gráfico incompleta. Uma
revisão nativa restrita a três figuras e nova fidelidade compõem a fonte aceita.
O composto conserva candidato pai, patch, hashes, recibos e escopo das alterações;
não se apresenta como uma resposta única intacta da API. As margens foram conferidas
por inspeção direta do mesmo PDF. Texto da transcrição anterior Haiku/Sonnet não
foi reutilizado como substituição da fonte GPT. Houve confirmação visual e igualdade
entre os bytes dos recortes usados no parecer final e no arquivo exportado.

São **23 chamadas de workflow** (16 OpenAI, duas Voyage, cinco Jev), todas com uso
liquidado: **US$0,032012353**, ou **US$0,0064024706/item** (cerca de 0,64 centavo de
dólar). Inclui gerações/revisões de fonte anteriores: transcrição/correção
US$0,006687975; fidelidade US$0,009407025; patch de figuras US$0,002717425;
embeddings US$0,000526320; Jev US$0,002008608; soluções US$0,004320250; pareceres
US$0,006344750. O corpus local tem 100 rótulos e todos os cinco itens foram mapeados.

A resposta real introduziu contadores de escrita automática de cache. O guard
interrompeu antes de admitir novas despesas; o metering foi corrigido a partir da
documentação e a mesma resposta durável foi recuperada sem reenvio. Escritas
substituem o preço de input pela taxa total de 1,25× (30 min) ou 2,5× (12 h), não
somam uma escrita inteira ao input já cobrado. O TTL moderno padrão de 30 min é
inferência explícita quando o detalhamento nativo falta; o campo legado de retenção
máxima 24 h não muda esse TTL. Foram 141.937 tokens escritos, com prêmio de
US$0,003548425 já incluído; zero leituras de cache. Os 13.171 tokens de raciocínio
são subconjunto da saída, não cobrança extra. A reserva futura máxima de OpenAI
agora é US$0,531144; a reserva inicial foi preservada. Reconciliação financeira
explícita só libera o bloqueio específico após liquidação conhecida e registra
fontes/contadores/hashes em eventos imutáveis. Não equivale a conciliação de fatura.

Resultado pedagógico: 56 e 83 chegam à revisão editorial; 67, 105 e 119 ficam
retidos, com dois pareceres pass e três uncertain. O crítico independente encontrou
em 67 um sinal geométrico incorreto (1,945 m em vez de 1,955 m) que o parecer nativo
não detectou; a conclusão E não muda. Isso permanece uma falha da explicação,
mesmo sem mudar a letra. Em 105/119, ressalvas de interpretação são preservadas.
Concordância de quatro letras com a chave não é taxa de acerto científico.

Os resultados Gemini e GPT têm caminhos de fonte distintos, por isso o ensaio de
cinco casos não é ranking geral. Todos os custos são equivalentes por uso/preço de
lista, sem custos inventados para trabalho de agentes da plataforma ou revisão
manual. Auditoria independente, 240 testes, parser Dart real (5 explicações, 12
passos, 8 conceitos) e renderização 390/1100 px passaram; a checagem renderizada
agora inclui comandos desconhecidos em glifos SVG vermelhos, além de `merror`.
Artefatos ficam em `output/provider-comparison-20261103/`. Campanha acumulada:
US$16,312439 contabilizados/reservados de US$20; saldo conservador US$3,687561.
A antiga reserva desconhecida de US$2,06 continua separada, sem SQL/publicação/deploy.

## Proveniência persistente das questões transcritas

Contrato e runbook detalhados em [Proveniência no banco](TRANSCRICAO-PROVENIENCIA-DB.md).

`scripts/studies/transcription_provenance.py` prepara a persistência no schema
`study` existente: `sources` identifica a prova, `source_revisions` registra o PDF,
`content_items.source_identity` identifica a ocorrência e `content_sources` liga
cada revisão de questão à revisão de fonte. Não exige migration. Texto transcrito,
textos-base, figuras, identidade completa da prova/caderno, número do item,
SHA-256 do PDF, páginas disponíveis e evidências de gabarito ficam no rascunho.
Classificação, resolução didática e pareceres são snapshots separados da fonte;
incertezas e retenções continuam explícitas.

A identidade é da ocorrência no arquivo: inclui identidade da prova, bytes do PDF,
ID local, número e tipo da questão. Um PDF reencodificado ou alias diferente não
é deduplicado silenciosamente. Revisões registram snapshots completos de
proveniência; mudar o arquivo de origem do snapshot pode criar novas revisões
mesmo para textos semanticamente iguais. A importação repetida do mesmo pacote é
idempotente; uma correção acrescenta revisão, sem substituir a evidência anterior.

O preparador verifica PDFs/assets e vínculo entre questão, assembly e gabaritos.
URLs persistidas devem ser públicas, sem credenciais ou parâmetros de acesso.
Uma página fornecida sem prova vinculada é identificada como não verificada.
Receipts nativos de fidelidade continuam necessários para aceitar uma transcrição;
a existência de um rascunho no banco não substitui revisão de fonte.

```bash
python3 scripts/studies/transcription_provenance.py \
  --archive /caminho/archive-reviewed.json \
  --assembly /caminho/assembly.json \
  --key-bundles /caminho/keys.json \
  --catalog /caminho/provenance-catalog.json \
  --output /caminho/provenance-prepared
```

O comando é offline e gera JSON, SQL e hashes; não abre conexão. Aplicar o SQL é
uma etapa explícita no alvo conferido. O script exige banco/projeto esperados,
usa transação com timeouts e grava somente fontes/revisões/ocorrências **draft**.
Confere colisões e preservação do relógio, publicações, vínculos de biblioteca e
adoções. Não chama publicação, adoção ou implantação. Depois da aplicação, uma
conexão independente deve verificar os IDs, os vínculos e os estados persistidos.

## Continuação Claude com o saldo original

A continuação de 03/11/2026 usa o mesmo journal de US$20, cujo saldo inicial era
US$3,687561 após todas as despesas e reservas anteriores. A reserva desconhecida
antiga de US$2,06 permanece integral. Fonte, classificação Voyage/top60/Jev,
resolução e parecer são contabilizados; trabalho de agentes da plataforma não
recebe custo fictício de API.

`transcription_stage_transport.bounded_claude_policy` permite uma reserva menor
por request Sonnet preservando modelo/preços e o perfil histórico padrão. A
admissão verifica o JSON completo sem os bytes base64, conta bytes UTF-8 como
limite conservador, acrescenta margem de framing e reserva por PNG acima do
máximo visual documentado. Recursos desconhecidos são recusados. O valor é um
limite de admissão, não medição de tokens; uso nativo continua determinando o custo
e qualquer violação do limite interrompe a campanha.

A guarda de HTML reconhece tags completas/atributos sem confundir desigualdades
científicas como `Q<K` e `ΔrG>0` com HTML. Tags perigosas continuam proibidas,
inclusive dentro de matemática. Uma resposta já paga pode ser revalidada
explicitamente após correção local do validador, sem reenviar, alterar o parecer
nativo ou eliminar a cobrança original.

Resultado da continuação de 03/11: PEFOCE 2012 Química / Cargo11, caderno
`PEFOCE12_011_21`, teve70 enunciados transcritos e70 gabaritos definitivos
reconciliados. Foram65 conjuntos nativos completos de classificação/resolução/
parecer,66 resoluções e66 classificações válidas.18 itens atendem aos gates
locais de encaminhamento editorial;52 permanecem retidos. No item108, a entrega
Jev ficou desconhecida, com US$0,042 integralmente reservados e sem repetição.
O item117 tem resolução/classificação e aguarda parecer;118–120 não iniciaram
enriquecimento. O próximo parecer exigiria reserva de US$0,10808, superior ao
saldo US$0,090458; não foi enviado.

A continuação somou213 tentativas (212 com resposta/uso e uma desconhecida),
US$3,555071234 conhecidos e US$3,597103 contabilizados/reservados. A campanha
permanece no teto original: US$17,807409859 conhecidos, US$19,909542
contabilizados/reservados. As reservas desconhecidas antiga de US$2,06 e nova de
US$0,042 não são cobranças conciliadas nem valores zero. Não houve chamadas
PF/GPT/Gemini adicionais nesta continuação.

O parser Dart real reconheceu66 explicações,257 passos e91 conceitos. A revisão
HTML final mostrou896 expressões em390/1100px, sem falhas de fórmulas/imagens ou
overflow. O renderer substitui somente na apresentação o comando LaTeX
`\textperthousand` por `‰`, pois seu uso aninhado em `\text{...}` provoca erro no
MathJax; JSON, texto/uso nativo e dados arquivados permanecem inalterados.
Relatórios de custo, críticas e exportação estão no diretório local
`output/remaining-perito-20261103/`. Esses resultados não estabelecem publicação
no leitor nem revisão científica independente de todos os itens.

Persistência efetiva de03/11: o pacote selado `febe9e2b08c0…` foi aplicado no
projeto Estudos conferido, somente como rascunhos:10 fontes/revisões de prova,
761 ocorrências/revisões de questões e761 vínculos de origem. Inclui750 itens
objetivos e11 discursivos dos10 cadernos transcritos.44 snapshots atendem aos
gates de encaminhamento editorial (26 Física/18 Química PEFOCE);717 têm
impedimentos.137 snapshots conservam pedagogia, com407 provas de execução API
conferidas e2 alegações históricas diretas preservadas como tais.

O postflight usou nova conexão e conferiu todos os campos transportados das cinco
relações, com todas as revisões em draft. As6.170 revisões já publicadas, relógio
13.284, publicações, fontes/conteúdos publicados, heads, biblioteca e adoções
mantiveram os mesmos fingerprints. A gravação de proveniência está comprovada;
não houve publicação de questões, adoção de árvore/curso ou deploy nesta ação.
Receipts locais: `output/remaining-perito-20261103/provenance-db/production-apply-febe9e2b08c0/`.

## Recuperação editorial dos52 itens retidos

A revisão local posterior de03/11 conserva o snapshot18/70 acima como histórico.
O novo assembly tem **66/70 itens encaminháveis e4 retidos**:69,91,102 e110.
Foram recuperados48 dos52 itens, sem nova transcrição paga nem novas chamadas
Claude. Notas de escopo não equivalem automaticamente a falha científica; foram
adjudicadas uma a uma por autor e revisor diferentes. Houve correções reais de
termodinâmica, titulação EDTA, precisão/exatidão, espectroscopia, química orgânica
e interpretação histórica de normas ambientais. O gabarito não foi alterado.
As quatro ambiguidades científicas ou de redação continuam explícitas.

`transcription_editorial.py` acrescenta uma camada **editorial ciente do gabarito**
separada dos resultados cegos originais. Cada proposta fixa hashes da fonte,
gabarito, solver e revisões originais; a aceitação exige sete critérios e
adjudicação completa das ressalvas por outro ator. Uma classificação ou parecer
diagnóstico pass não remove sozinho os impedimentos. Correções rejeitadas e seus
pareceres ficam no histórico; nova versão exige seleção explícita e novo parecer.
Não se apresentam agentes locais como execuções nativas Claude, nem seu custo de
plataforma desconhecido como custo de API zero. Exportação e persistência usam a
solução efetiva aceita e conservam resultados, ressalvas e revisões anteriores.

As18 classificações faltantes/abstidas foram efetivamente executadas com
Voyage/top60/Jev após sete acréscimos fundamentados à taxonomia local. Os100 tópicos
anteriores permanecem idênticos. O request desconhecido antigo do item108 conserva
sua reserva; a nova classificação usa outro corpo e outra versão da árvore.
Não houve publicação da árvore no catálogo do aluno. O novo trabalho nativo custou
US$0,007617494, integralmente dentro do teto original deUS$20. O journal agora
registra US$17,815027353 conhecidos eUS$19,917170 contabilizados/reservados; as
duas reservas desconhecidas antigas continuam integrais. A autorização adicional
de atéUS$15 não foi necessária. Valores são calculados do uso, não de fatura.

O parser Dart real validou70 explicações,260 passos e66 conceitos. Os testes da
camada editorial e do consumidor verificam autor/revisor distintos, hashes,
ressalvas, evidência nativa, preservação de retenções e reprojeção integral dos
campos efetivos. Evidências locais: `output/perito-remediation-20261103/`.
Persistência posterior só deve ser afirmada a partir do novo recibo independente;
este assembly não autoriza publicação, adoção ou deploy.

Persistência da recuperação: o pacote `870220fd0ba3…` foi aplicado e conferido por
conexão independente no mesmo projeto Estudos. Acrescentou52 revisões draft e52
vínculos de origem, sem novas questões ou provas. Os709 registros inalterados
incluem os18 itens Química já encaminháveis. O pacote completo conserva761
ocorrências de10 provas:92 encaminháveis (26 Física/66 Química PEFOCE) e669
retidas. O postflight conferiu todos os campos das cinco relações e estado draft;
publicações, as6.170 revisões publicadas, relógio13.284, heads, biblioteca e adoções
mantiveram fingerprints idênticos. Recibo local:
`output/perito-remediation-20261103/provenance-db/production-apply-870220fd0ba3/result.json`.

## Continuação com autorização adicional explícita deUS$15

A autorização posterior do usuário para as provas restantes é um evento novo,
registrado no mesmo journal; não decorre do nome de uma pasta nem reabre a cota
anterior. `transcription_budget.authorize` sela IDs/hashes/reservas das981
requisições anteriores e o texto da autorização. O cap original deUS$20 continua
imutável. `Ledger.reserve` aplica transacionalmente um teto separado deUS$15 às
requisições fora desse baseline. O saldo antigo deUS$0,082830 não aumenta essa
cota; liquidar uma reserva antiga também não a repõe. Halts e bloqueios de replay
continuam válidos. Há teste de corrida entre workers, reabertura, autorização
imutável, reserva desconhecida e recuperação de cobrança antiga.

Nesta execução, os passos LLM continuam no Claude Sonnet5.5, com Voyage/top60/Jev
na identificação de conteúdo e sem Batch API. Fontes aceitas podem ser reutilizadas
sem retranscrição. O estado `annulled` do gabarito é preservado e não produz uma
resolução aprovada. Todos os novos imports continuam drafts, com a origem por
prova/cargo/área/caderno, número, PDF/hash, páginas físicas e versão de gabarito.

O perfil optativo `strict-json-v3` mantém o prompt, o contexto cego e os gates
anteriores. Sua instrução de sistema pede hipóteses usuais nos passos e reserva
`uncertainties` para pendências materiais. Nenhuma ressalva existente é apagada,
e um diagnóstico pass continua insuficiente para liberar dúvida/divergência.
Os perfis antigos permanecem verificáveis sem reescrever seus requests.

O intake passa a tratar dois casos estruturais sem editar os bytes do provedor:
um enunciado vazio que está integralmente em um passage exclusivo pode ser movido
para o stem; uma alternativa composta apenas por gráfico conserva texto vazio,
mas precisa de uma região distinta com rótulo inequívoco. A sentinela usada para
validar o contrato legado nunca é armazenada como texto da prova. Recortes e
rótulos completos continuam sujeitos a revisão visual independente.

Referência explícita a texto-base de outra página não pode ser aceita somente
porque o enunciado próprio está fiel. `source_review_can_accept` conserva o
veredicto nativo e retém essa pendência; o grupo recebe contexto de página
anterior/atual/seguinte e nova revisão. Checkpoints já selados preservam suas
imagens e requisições. A seleção de versões e o histórico rejeitado ficam no
artefato local, sem apagar fonte ou custo anterior.

A normalização optativa de solução `json-fence-empty-concepts-correct-option-v2`
move uma justificativa da alternativa escolhida, enviada indevidamente no mapa de
cinco distratores, para um conceito do último passo. Um placeholder vazio não
vira conceito vazio. Texto, escolha, hipóteses, dúvidas e raw nativo permanecem
preservados. Evidência API registra a versão usada; a verificação reexecuta essa
projeção. Revalidação de uma resposta paga é explícita e não é novo envio.

O validador também reconhece domínios como `r<R ... r>R` ou `r<R ... Q>0.`, sem confundi-los
com uma tag que atravessa a prosa. Eventos, estilos, URLs/atributos HTML e tags
perigosas continuam recusados. Testes reproduzem o falso positivo e preservam a
rejeição de markup ativo. A revisão HTML define os glifos exatos de integrais
fechadas `\oiint`/`\oiiint` quando ausentes no bundle MathJax; JSON e TeX do banco
não mudam. Isso valida o visor arquivístico, não um deploy do leitor Flutter.

A notação portuguesa `\sen` também recebe um operador de exibição equivalente a
`\operatorname{sen}`, sem editar a transcrição, a resolução ou o payload persistido.
O QA renderizado verifica macros desconhecidas além de erros explícitos MathJax,
imagens quebradas, transbordamento e erros de página nas larguras390 e1100.

### Resultado observado da continuação de03/11/2026

O gasto novo liquidado por uso foi **US$14,832295032**, incluindo Claude,
Voyage/top60/Jev, respostas recusadas e novas revisões explicitamente selecionadas.
A admissão conservadora contabilizouUS$14,832433, comUS$0,167567 livres; o guard
de unidade completa encerrou o trabalho antes de nova dupla solver/revisor. São769
requests novos liquidados, sem novos envios desconhecidos. O cap original e os981
requests do baseline permanecem intactos; as duas reservas desconhecidas antigas
continuam integrais. Não houve Batch API nem inferência nova em outro LLM.

PCPE2016 Física e Química completaram70 transcrições/gabaritos/classificações cada e67
solvers/revisões cada, com37 e35 itens encaminháveis à revisão editorial. PF2025
Física reutilizou as70 fontes aceitas e completou67 solvers/revisões, com40 itens
encaminháveis. As três questões anuladas de cada prova preservam esse estado.
Alagoas2013 Física aceitou59 das70 questões (51–109), com gabarito e classificação
nativa em todas; o item64 é anulado. Os58 itens elegíveis ainda precisam de
resolução/revisão e os11 restantes ainda precisam de transcrição. O contexto de
embedding desse subconjunto é versionado separadamente para não substituir o cache
de uma futura execução integral. Discursivas e critérios de correção ficam pendentes.

O uso por prova foiUS$4,760386144 (PCPE Física),US$6,186992470 (PCPE Química),
US$3,226248962 (PF Física, fonte reutilizada) eUS$0,658667456 (Alagoas parcial,
sem solvers). A revisão96 de Química truncou nativamente; o raw e a cobrança foram
preservados e outra tentativa limitada a6000tokens completou um parecer fail.
A revisão67 de PF contradizia os próprios critérios; nova execução consistente manteve
o fail. A revisão68 foi recuperada localmente após o falso positivo das desigualdades,
sem outro envio. Seleções e respostas anteriores continuam auditáveis.

O pacote `cd6484fc3e85…` foi aplicado no projeto Estudos e conferido por conexão
independente. Acrescentou199 itens,269 revisões draft/vínculos e3 fontes. Mantém960
ocorrências correntes de13 provas:204 encaminháveis à revisão editorial (92 anteriores
mais112 desta execução) e756 retidas. As691 ocorrências anteriores inalteradas
permanecem byte a byte iguais, e os70 IDs existentes de PF foram preservados.
Todos os campos transportados das cinco relações conferem com os hashes nativos.
As6.170 revisões publicadas, relógio13.284, fingerprints, heads, biblioteca e adoções
permaneceram idênticos. Recibo:
`output/perito-extra15-20261103/provenance-db/production-apply-cd6484fc3e85/result.json`.

A validação local executou330 testes, Black/Flake8, parser Dart real com201
explicações/780 passos/283 conceitos e renderização das quatro revisões nas duas
larguras. Os59 recortes esperados aparecem no HTML, inclusive figuras compartilhadas
fora dos artigos. O ensaio PostgreSQL local verificou campos, deltas e replay sem
alterações. Esses resultados comprovam drafts e artefatos de revisão; publicação
da árvore, adoção pelo aluno, deploy e revisão nas lojas são estados separados.

## Recuperação local dos 89 elegíveis retidos, sem novas chamadas

A execução completa produz evidências, mas não elimina automaticamente dúvidas,
divergências ou lacunas de assunto. Nos três cadernos concluídos,89 itens elegíveis
permaneciam retidos:78 sem aceite normal de resolução,49 com ressalvas do solver,
25 divergentes da chave e 20 com abstenção de conteúdo (contagens sobrepostas).
Onze tinham somente o bloqueio de conteúdo;15 diagnósticos pass ainda não
adjudicavam as ressalvas originais.

A recuperação direta produziu 78 propostas editoriais e pareceres independentes
com sete critérios:59 aceites e 19 retenções científicas. Corrigiu letras que
contradiziam a própria conta, distratores, demonstrações e notas de domínio.
Os 19 casos retidos conservam problemas efetivos da fonte, alternativas concorrentes,
dados incompatíveis ou condições não determinadas. Não se altera a chave para
forçar uma aprovação. A fonte, todos os artefatos nativos e as 112 linhas já
encaminháveis permanecem byte a byte iguais.

`transcription_topic_curation.py` acrescenta curadoria **direta**, com autor e
revisor distintos, referências exatas e uma base autoritativa externa. Se a base
contiver revisão científica, a base nativa original também é obrigatória. O
validador reconstrói integralmente a projeção; os consumidores de provenance e
HTML preservam a classificação Jev original e expõem `effective_classification`
com origem `direct_reviewed_curation`. Só o bloqueio de abstenção/provisoriedade
pode ser removido. Falta de prova nativa, embeddings, fonte, chave e impedimentos
científicos continuam protegidos. As definições fornecidas precisam coincidir com
o catálogo congelado no pacote nativo; apenas vetores documentais omitidos/nulos
são tolerados. Novas folhas usam release/IDs/revisões próprios, sem colisões.

Os 20 enquadramentos passaram em revisão independente. Dez folhas locais cobrem
cosmologia histórica, hidrostática, termometria, raio/massa/densidade nuclear,
efusão, planejamento experimental, regime transônico, SINAB/BNPB, MEV/microanálise
e produtos controlados. Os 107 tópicos anteriores não mudam. Referências de apoio
a outras provas são ponteiros declarados, não provas de fontes externas; cada
seleção precisa incluir o item corrente verificado. Não se fabricam vetores,
probabilidades ou identidade Jev, e não se publica a árvore ativa.

Resultado: **112→182 encaminháveis entre 201 elegíveis**, recuperando 70 dos 89.
Física PCPE tem 63, Química PCPE 54 e Física PF 65. Permanecem retidos Física
PCPE 49/56/59/83; Química PCPE 34/35/38/39/41/42/44/50/87/91/92/96/98;
Física PF 51/94. As nove anulações e o subconjunto 59 de Alagoas ficam intactos.
O journal conserva exatamente 1750 tentativas e todas as tabelas/estados anteriores;
não houve nova chamada Claude, Voyage ou Jev. A identidade direta continua
`coordinator_claim_only`, com custo de plataforma desconhecido.

O pacote completo `06121cda6196…` foi ensaiado localmente. O transporte integral
de 37,84 MB expirou na produção; uma leitura nova confirmou zero novas revisões e
nenhuma transação de importação ativa. Não houve repetição automática. A projeção
exata 89/3 `dd7e02b5a6f2…`, de 8,78 MB, foi novamente conferida e aplicada. O postflight
do delta e outra conexão de leitura sobre o manifesto completo 960/13 confirmaram
todos os campos, somente 89 revisões/vínculos novos e 871 registros inalterados.
O conjunto corrente tem 274 encaminháveis e 686 retidos. Publicações, as 6170
revisões publicadas, relógio 13284, heads, bibliotecas e adoções permanecem iguais.
Recibos em `output/perito-readiness-noapi-20261103/provenance-db/`.

Validação:354 testes,18 novos de curadoria e 6 de consumidores; auditorias
independentes de contrato e integração; parser Dart real para 201 explicações,
755 passos e 219 conceitos; HTML em 390/1100 px com 54 figuras esperadas presentes,
sem erro de macro, imagem quebrada ou transbordamento da página. Observações
linguísticas não materiais da transcrição legada ficam explícitas, sem reescrever
silenciosamente os enunciados ou alegar uma nova execução cega.

## Publicação das 182 questões revisadas — 03/11/2026

DEC-STUDY-028 autoriza disponibilizar 63 questões PCPE Física, 54 PCPE Química e
65 PF Física. `prepare_transcription_publication.py` constrói uma projeção do
aluno preservando texto, passagens, gabarito, resolução e refutações efetivos;
figuras PNG verificadas são embutidas no enunciado ou na alternativa indicada
pelo recorte. Não há nova geração, retranscrição nem chamada paga.

`build_transcription_publication_sql.py` gera uma transação com hashes dos drafts,
contagem exata, lock do catálogo, alvo produtivo e sequência esperada. Adiciona um
percurso concurso com três grupos de provas e 60 contratos de tópicos. Os drafts
e toda a proveniência ficam preservados. Nova revisão de aluno e fonte original
continuam ligadas por `content_sources`; a revisão também aponta o draft exato.

A migration 0033 acrescenta recibos privados `transcription_review` e congela os
drafts que fundamentam a publicação. O catálogo usa o modo `semantic` existente
com provedor explícito `sealed-transcription-review-replay`; esse rótulo descreve
revisões semânticas anteriores, não nova validação remota. Recibos de universidade,
campanha CGU, preview ou testes locais não são utilizados. Learner, anon,
authenticated e service_role não ganham autoridade sobre os novos recibos.
O runtime atual já reconhece esse modo de catálogo; não exige deploy da API.

O leitor Flutter passa a aceitar somente PNG data URI limitado por bytes e
resolução, sem rede, SVG, estilos ou eventos autorais. Conteúdo de prova aparece
no grupo Concursos. Apps anteriores ao build25 removem imagens; a atualização
1.0.4/build25 é necessária para a leitura integral de gráficos/diagramas.

Ensaios locais: 182 publicações e adoções, 182 verificações estruturais, proteção
contra mudanças nos drafts/revisões e alternativas gráficas. iOS WebView
verificou figura original em claro/escuro com rolagem. Recibos operacionais ficam
em `output/perito-publication-20261103/`; estado produtivo/lojas deve ser lido dos
recibos finais, não inferido desses ensaios.

Pós-voo produtivo:182/182revisões, gabaritos, explicações e vínculos de fonte/draft
conferidos; API autenticada baixou182questões distintas em60tópicos e verificou
prática/ACK/replay nas três provas. Fingerprints dos percursos anteriores e
histórico preservados; conta sintética e dados de estudo excluídos.47figuras
originais distintas,59ocorrências em questões, verificadas por bytes. Journal
financeiro integral igual ao backup selado:zero chamadas/gasto novo de provedores.

Fonte do binário:`b91ff944b65de09faf570d6814bb5c1161dd1b43`, árvore de app limpa
nos recibos de build. iOS e Android verificaram figura original em claro/escuro,
offline e com rolagem.1.0.4/build25 enviado a ambas as lojas; Apple
`WAITING_FOR_REVIEW`, liberação `AFTER_APPROVAL`; Googleproduction25/commit
aceito, disponibilidade pública não exposta pela API de tracks. Publicação de
conteúdo não implica aprovação de loja. [Recibo delimitado](evidence/perito-publication-20261103.json).
