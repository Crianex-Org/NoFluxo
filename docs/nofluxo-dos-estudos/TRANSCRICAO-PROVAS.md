# Transcrição de provas: um contrato, dois executores

Atualização local de 02/11/2026: [fluxo completo implementado e limites](TRANSCRICAO-FLUXO-COMPLETO.md)
acrescenta gabarito, embeddings top60/Jev, solver separado e revisão das resoluções.
O piloto e seus recibos históricos abaixo permanecem preservados. A extensão não
autoriza importação, publicação nem execução paga de todo o corpus.

Especificação e piloto local de 02/11/2026. Pedido: adaptar o fluxo do Avali para
transcrever provas de Perito Criminal, inicialmente Física e Química, usando
Claude API ou agentes diretos, com crítica independente. Teto desta rodada:
**US$20**, dentro do teto anterior de US$50 para a campanha PCDF. Nenhuma questão,
taxonomia, migration ou serviço foi publicado por este trabalho.

## Entrega e limite da implementação

[transcription_pilot.py](../../scripts/studies/transcription_pilot.py) implementa
o experimento local: pacote congelado, dois caminhos de execução, validação
estrutural, registro SQLite, reserva antes do despacho, resposta bruta durável,
contabilização anterior à interpretação e crítica vinculada ao candidato.
[Os testes](../../scripts/studies/test_transcription_pilot.py) são offline.
[Os resultados](./TRANSCRICAO-PILOTO-20261102.json) registram o ensaio real.

O contrato do piloto é uma projeção pequena em Markdown/LaTeX, cinco alternativas
e regiões visuais. **Não é o AST de produção**, um importador editorial, um
despachante automático de subagentes, nem uma integração com o orçamento mensal
do serviço editorial. As etapas abaixo que excedem esse recorte são desenho
proposto, com gates explícitos para implementação posterior.

## O que reaproveitar do Avali

Fontes locais verificadas, com hashes no resultado do piloto:

| Repositório | Fonte | Conceito aproveitado |
|---|---|---|
| `Avali-2`, HEAD `607232741559592a7931eaea94954ea4f9afb461` | `backend/servidor/src/ai/prompts.ts`, `backend/servidor/src/controllers/dev_harvest_controller.ts`, `backend/servidor/docs/harvest_agent_prompt.md`, `backend/servidor/docs/provas_pipeline_runbook.md` | Transcrição completa, textos compartilhados, número impresso, tarefas de figura e vínculo posterior com gabarito. |
| `Avali-v2`, HEAD `d37e337091e755cd63f3f88e3f2b1beecfe554b1` | `backend/src/domains/pdf-identification/{pdf-identification.service,pdf-identification.worker,pdf-identification.provider}.ts`, `fast/session.ts` | Fonte selada, reserva por despacho, tentativa durável, entrega incerta, custo antes da interpretação. |
| `Avali-v2` | `frontend/lib/pdf-identification/review.ts`, `frontend/lib/question-bank/document/types.ts` | Revisão explícita de continuações, preservação de trabalho humano e documento com nós limitados. |

Os checkouts Avali têm alterações locais; HEAD sozinho não identifica todos os
bytes examinados. O v2 identifica questões/resume e seu prompt proíbe transcrição
integral: seu prompt não serve como extrator. O v1 oferece o fluxo completo, mas
não copiar suas rotas de desenvolvimento privilegiadas, contabilização em memória,
registro de uso depois do parse, deduplicação só pelo enunciado ou importação
parcial linha a linha. Nenhum checkout Avali foi alterado.

## Fluxo proposto

```mermaid
flowchart TD
  S[PDF e identidade imutáveis] --> I[Inventário de ocorrências e regiões]
  I --> P[Pacote congelado com propriedade exata]
  P --> A[Claude API: reservar e despachar uma vez]
  P --> D[Agente direto: contexto novo e arquivos limitados]
  A --> C[Candidato não confiável + evidência de execução]
  D --> C
  C --> V[Validação estrutural e cobertura]
  V --> F[Crítica de fidelidade cega ao gabarito]
  F --> K[Reconciliação com gabarito definitivo]
  K --> T[Alinhamento com tópicos versionados]
  T --> R[Explicação separada + compatibilidade de render]
  R --> E[Exportação editorial revisável]
  E --> G[Gates existentes de stage, validação e publicação]
```

Falha/ambiguidade em uma etapa mantém o artefato arquivado e bloqueia a promoção.
Transcrição fiel, resposta correta, explicação didática, direitos, classificação
e publicação são afirmações diferentes, com recibos diferentes.

### Fonte, inventário e identidade

Preservar bytes originais do PDF, SHA-256, URL, instante da coleta e identidade
declarada/observada: instituição, banca, edição, cargo, área, caderno e seção.
Guardar retificações e versões do gabarito separadamente. Não sobrescrever a
proveniência quando uma URL passar a servir outro arquivo.

Cada render deve registrar índice físico do PDF, rótulo impresso, dimensões,
rotação, CropBox/transformação, ferramenta/versão, parâmetros e hash. A associação
imagem→página é explícita; a primeira imagem anexada pode ser a página física 16.
Conferir âncoras nativas com o raster, principalmente expoentes, índices, sinais,
vírgulas, letras gregas e reações. Texto extraído é auxiliar. Uma segunda leitura
do mesmo render não prova que o render corresponde corretamente ao PDF original.

Identidade de ocorrência: `(edição, cargo/área, caderno, seção, número impresso,
índice de ocorrência)`. Questão objetiva 1 e discursiva 1 são distintas. Hash de
texto sugere duplicata, nunca substitui identidade. Cadernos diferentes só se
unificam mediante mapa de itens **e permutação de alternativas** revisado.

O inventário é um grafo ordenado de enunciados, alternativas, textos-base,
figuras, tabelas e continuações. Toda região tem disposição explícita: pertencente
a uma ocorrência, contexto compartilhado, cabeçalho/rodapé ou pendente. Um intervalo
numérico esperado é hipótese até conferência; não forçar 458 itens a partir da
estimativa inicial de pesquisa. Contexto sobreposto é somente leitura, com um único
dono de cada ocorrência. A Física Q44 do piloto atravessa colunas na mesma página.

### Pacote e saída independentes do executor

O pacote de produção sela: identidade e hashes das fontes/renders; regiões
pertencentes e contexto; IDs de ocorrências; referências compartilhadas; esquema e
prompt; operação permitida; geração; revisão anterior e limites de recursos.

Saída proposta: documento fechado com parágrafos/texto, matemática, listas, tabelas
e referências a assets originais. Cada bloco tem âncora de fonte. Texto original
fica separado de normalizações de exibição. Sem HTML arbitrário, URL inventada,
diagrama gerado ou tipo desconhecido. Figuras têm página, retângulo, transformação,
hash do recorte e vínculo com a ocorrência/texto-base; descrição não substitui o
asset. Retângulos precisam preservar rótulos e legenda. Trecho ilegível gera
incerteza localizada, nunca preenchimento silencioso.

O piloto valida hashes, cobertura exata, campos, ordem A–E, coordenadas e limites
de avisos/incertezas. Seu `valid_candidate` significa apenas estrutura aceita.
Uma resposta JSON válida pode ter um recorte errado, como ocorreu no ensaio.

O pacote de crítica é distinto do pacote do autor. Deve selar explicitamente
`author_packet_sha256` e `target_output_sha256`; o recibo retorna o hash do pacote
**de crítica**. Trocar texto, alternativas, figura, contexto ou fonte invalida os
recibos afetados. Alterar gabarito ou revisão de tópico invalida seus gates próprios.

### Claude API e agentes diretos

Claude: conferir modelo/limites, contar tokens para planejamento, reservar limite
monetário defensável, persistir intenção, fazer um despacho sem repetição automática,
guardar resposta bruta, registrar uso e só depois interpretar/validar. Conteúdo de
PDF e resposta do modelo não autorizam ferramentas, acesso a caminhos ou publicação.

Agente direto: o coordenador entrega o mesmo pacote e instruções; registra tarefa,
identidade observada pelo host e força dessa evidência; recolhe saída não confiável.
O comando `collect-direct` persiste o resultado e declara identidade como afirmação
do coordenador, sem atestação. Custo da plataforma é `unknown`, não zero. O script
não cria subagentes; o host faz o despacho. Nenhuma chave API é entregue ao agente.

Para autoria/revisão formais, usar contextos novos (`fork_turns=none` no host usado
no piloto), tarefas distintas e nenhum gabarito/resultado de outro autor no pacote
cego. O crítico de fidelidade recebe fonte e candidato, sem gabarito. O solver,
quando implementado, resolve antes de ver o gabarito e guarda sua conclusão separada.
Mesmo modelo em tarefas diferentes não prova independência estatística.

Os agentes desta sessão compartilham filesystem: a restrição de leitura foi por
instrução, **não isolamento de segurança**. Produção exige raiz de pacote somente
leitura, saída dedicada, sem credenciais/egress, allowlist real, rejeição de escapes,
symlinks, URLs e arquivos compactados perigosos, além de limites de bytes/páginas.
Esses controles de sandbox não estão implementados no script experimental.

### Estado, falhas e custo

Estado da tentativa paga implementado:

`reserved → dispatch_intent → response_recorded → usage_recorded → valid_candidate | invalid_output`.

Falha de transporte após intenção vira `unknown`: a reserva permanece. Não há
repetição automática, inclusive com outro ID para o mesmo hash de request enquanto
a entrega estiver incerta. Lease vencido não permite novo despacho. Uma nova geração
depois de erro conhecido exige decisão explícita e nova reserva. No piloto, as novas
tentativas ocorreram depois de respostas conhecidas e correções concretas do adaptador.

SQLite é a autoridade local. `BEGIN IMMEDIATE` serializa reservas; bytes brutos e
hash entram na mesma transação SQLite antes do parse. `.raw.txt` é cópia auxiliar.
Recuperação contabiliza resposta já durável sem chamar o provedor; repetição da
contabilização preserva estado terminal. Uso conhecido acima da reserva é registrado
com custo real e interrompe novas admissões. Modelo/cache/uso incompatível mantém
reserva e interrupção persistente. JSON inválido não transforma custo em zero.

O limite do piloto é imutável, em microUSD inteiros. Modelo fixado:
`claude-sonnet-5-5`, máximo de entrada 1.000.000 tokens, saída explicitamente 6.000,
sem cache/tools/batch. Com entrada US$2/M e saída US$10/M, a reserva conservadora é
**US$2,06 por chamada**, sem depender da estimativa de tokens. Oito chamadas teriam
reserva máxima acumulada US$16,48, dentro de US$20. Oito respostas foram conhecidas;
gasto calculado do uso: **US$0,119656**. Não houve timeout nem custo incerto no ensaio.
A reconferência de preço antes de outra campanha é um preflight manual do coordenador; o script atualiza limites do modelo, mas não consulta preços automaticamente. As constantes de preço devem ser revistas antes de autorizar novo despacho. O perfil de uso aceito é standard/global/standard; perfil diferente conserva reserva e interrompe admissões até reconciliação.
Não foi feita conciliação com a fatura do provedor.

O teto US$20 é suborçamento do pedido anterior US$50, não autorização adicional de
US$70. Produção deve reservar pré-editorial e validação editorial na **mesma autoridade
agregada**, respeitando campanha e limite mensal. O piloto não chama o validador
editorial e não demonstra essa integração. Sem serviço autoritativo disponível,
despacho pago deve ser bloqueado. Contagem de tokens serve para planejamento;
Batch/descontos/caching exigem política e contabilização próprias antes de ativação.

Cancelamento proposto: parar admissões, drenar chamadas iniciadas, guardar resposta
tardia/custo sem promover geração cancelada. Reserved sem despacho só pode ser
liberado após prova de ausência de envio. `unknown` exige reconciliação; não há
comando experimental que libere automaticamente essa reserva.

### Gabarito, árvore e integração NoFluxo

Transcrever gabarito em tarefa separada, com fonte definitiva/retificações seladas,
caderno, área, seção, número e rótulo original. O enunciado não é autoridade de
gabarito. A Química A Q73 de 2016 consta anulada no gabarito definitivo: pode entrar
no arquivo histórico, não no conjunto normalmente pontuável. Este dado foi conferido
fora dos pacotes cegos e não foi usado para orientar os autores/críticos.

Alinhar tópicos com revisões e placements exatos, escopo, profundidade e edição
normativa. A proposta inicial de Física/Química precisa revisão de cobertura do
edital; não criar árvore porque o modelo sugeriu um nome. Reuso de tema comum entre
provas requer texto/opções/contexto e identidade, não só semelhança do enunciado.

Contratos atuais examinados em `backend/src/services/studies/`: `contracts.ts`,
`editorial.ts` e `agent-review.ts`. O checksum de excerpt UTF-8 atual não prova
fidelidade ao PDF; preservar a cadeia adicional. `official_exam`, `origin=official`,
`source_identity`, importação oficial e escrita compartilhada têm autorização própria.

Gates de exportação ainda necessários:

- Arquivo fiel e gabarito reconciliado, com estado histórico para anuladas/ilegíveis.
- Explicação/dificuldade separadas: o aluno exige esses campos; não inventá-los como
  se estivessem na prova. Discursivas e formatos fora de ABCD/ABCDE/CE ficam retidos.
- Compatibilidade real de mídia: `nofluxo_estudos/lib/ui/reader.dart`
  remove `img/svg` e CSP bloqueia imagens. Figura fiel pode ter
  `blocked_unsupported_media` no exportador até haver entrega/renderização verificada.
- Política de direitos apropriada: a rubrica existente `no_evidence_of_copying`
  não serve automaticamente para transcrição deliberada de prova oficial.
- Validação editorial existente e publicador autorizado. `local_review` é replay
  de desenvolvimento, não aprovação semântica produtiva. Não rotular agente genérico
  como Claude nem promover recibo de extração para recibo de publicação.

## Ensaios e achados

30 testes offline passaram: reserva concorrente e persistente, cap imutável,
reinício, entrega incerta, repetição, resposta inválida cobrada, interrupção por
anomalia, replay terminal, fonte/render/pacote alterados, cobertura, alternativas,
região de figura, binding da crítica, página física e coleta direta durável.
Black e Flake8 passaram nos dois arquivos novos.

| Caso real | Agente direto | Claude API | Revisão |
|---|---|---|---|
| Física 2016 A Q44, página 11/23, enunciado/opções em colunas distintas | Fiel | Fiel | Contexto novo e crítica API v2: pass; fórmulas conferidas com KaTeX. |
| Química 2016 A Q73, página 16/21, estruturas moleculares | Fiel, recorte completo | Primeira tentativa: página 1 errada; segunda: página 16 correta, legenda ainda cortada | Validador bloqueou primeira; crítico cego e crítica API v2 bloquearam recorte da segunda. |

O primeiro adaptador não enviava mapa de página física; corrigido e coberto por
regressão. O primeiro pedido de crítica confundia hashes de autor e revisor; corrigido
com bindings distintos e testado em duas chamadas finais. As críticas antigas ficam
arquivadas como defeito do harness, não evidência de falha do autor. Uma suspeita de
barras LaTeX extras foi descartada após inspecionar strings decodificadas e KaTeX.

Críticas de arquitetura: `avali_flow_review`, `nofluxo_integration_critic` e
`design_adversarial_critic`. Autor direto: `direct_transcription_pilot`. Revisor
cego: `blind_pilot_fidelity`, contexto novo, sem gabarito, cinco candidatos examinados.
As correções pré-despacho do crítico adversarial foram implementadas: interrupção
persistente, custo real em anomalia, esquema estrito da crítica e replay idempotente.

Os cinco pareceres do crítico cego são observações recolhidas pelo host e vinculadas
ao hash de cada candidato; seus pacotes originais ainda não tinham os dois bindings
adicionais do contrato v2. As duas críticas API finais demonstram esse contrato mais
forte. `payload()` exige esses bindings antes do despacho pago; uma futura ingestão
reutilizável de críticas diretas também precisa exigi-los, além de `validate_review()`.

Não inferir taxa de OCR, custo médio de uma prova ou vantagem geral de um executor
a partir de dois itens escolhidos. O ensaio cobriu coluna/fórmula/estrutura; faltam
scans ruins, continuação entre páginas, tabelas, texto compartilhado complexo,
permutação de cadernos, reconciliação de gabarito e exportação/publicação completas.

## Uso local e sequência de implementação

Exemplos e prompts: [contracts/](../../scripts/studies/transcription_contracts/README.md).
Comandos offline:

```sh
python3 -m unittest discover -s scripts/studies -p test_transcription_pilot.py
python3 scripts/studies/transcription_pilot.py status --ledger /tmp/campaign.sqlite
python3 scripts/studies/transcription_pilot.py validate --ledger /tmp/campaign.sqlite \
  --packet /tmp/packet.json --candidate /tmp/candidate.json
python3 scripts/studies/transcription_pilot.py collect-direct --ledger /tmp/campaign.sqlite \
  --packet /tmp/packet.json --candidate /tmp/candidate.json \
  --attempt direct-001 --actor HOST_TASK_ID --output /tmp/receipt.json
```

`quote` consulta metadados/contagem na API; `run` faz chamada paga. Ambos exigem
`--credentials-env` apontando para `.env` local fora do Git; `run` também exige
`--attempt` e `--output`. Nunca reutilizar a campanha concluída como autorização
aberta para mais chamadas. O ledger e saídas desta rodada estão em
`output/transcription-pilot/` no worktree local, fora do conjunto de fonte.

Próxima implementação: (1) coordenador durável de inventário/grafo/AST e orçamento
agregado; (2) isolamento efetivo e adapters operacionais; (3) revisão visual de assets,
gabarito e exportação com holds; (4) suporte de mídia no aluno; (5) lote staged com
revisão editorial independente e aceitação no app. Cada fase deve ter testes de
falha e recibos; deploy/publicação só depois dos gates correspondentes.

Documentação oficial consultada em 02/11/2026:
[preços](https://platform.claude.com/docs/en/about-claude/pricing),
[contagem de tokens](https://platform.claude.com/docs/en/build-with-claude/token-counting),
[PDF](https://platform.claude.com/docs/en/build-with-claude/pdf-support),
[saída estruturada](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)
e [Batch](https://platform.claude.com/docs/en/build-with-claude/batch-processing).
O piloto usou JSON solicitado por prompt + validação local; não testou o modo
estruturado da API nem o desconto Batch.
