# Decisões transversais do NoFluxoUNB

Snapshot documental de 2026-10-07 no checkout `feat/new-docs`, fonte inicial
`c57fb02cc1b2ea3dd920a2566d01b66c6ef7f7a7`. Aceitação abaixo refere-se às instruções
do usuário nesta sessão e ao contrato do repositório; não atribui aprovação retrospectiva
a escolhas apenas encontradas no código.

### DEC-GLOBAL-001 — Publicação depende de autorização explícita

Decision status: effective
Implementation status: implemented-unverified
Evidence class: owner-confirmed
Accepted by: instruções do usuário e AGENTS.md
Accepted at: 2026-10-07 (reafirmado nesta sessão)
Supersedes: none

Não fazer `git push` nem merge de PR sem autorização explícita. Branch nova não deve
ter upstream de `origin/main`; usar `--no-track`. Commits locais são permitidos.

Implementation evidence:
- `AGENTS.md` — Regras de trabalho.
- Procedimento humano; não há alegação de bloqueio técnico de push nem verificação de todos os upstreams.

### DEC-GLOBAL-002 — Segredos fora do Git

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: instruções do usuário e AGENTS.md
Accepted at: 2026-10-07 (reafirmado nesta sessão)
Supersedes: none

Segredos só via `.env` fora do Git; não hardcodar chaves. Não inferir conformidade
global a partir de uma regra escrita ou da presença de scanners.

Implementation evidence:
- `.gitignore`, `.gitleaks.toml`, `.github/workflows/security_scan.yml` — controles declarados.
- `docs/kb/subsystems/auth-security-and-privacy.md` — limites observados na fonte.
- Nenhum segredo foi lido para esta consolidação; histórico completo não foi reauditado.

### DEC-GLOBAL-003 — KB canônica com revisão independente

Decision status: superseded
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito do usuário nesta sessão
Accepted at: 2026-10-07
Supersedes: none

Aplicar o método KB do Job Scribe Connect ao NoFluxoUNB, explorar código/docs/planos
com subagentes e executar revisão independente. Dossiers contêm implementação
observada; inventários preservam proveniência; planos originais continuam disponíveis.

Implementation evidence:
- `docs/kb/INDEX.md`, `docs/kb/_PROTOCOL.md`, `scripts/docs-kb/`.
- `docs/kb/_provenance/` — inventários, auditorias e resultados da revisão.
- Revisões independentes e testes locais da KB registrados em `docs/kb/_provenance/reviews/FINAL_REVIEW.md`; publicação é uma etapa separada.

### DEC-GLOBAL-004 — KB atual e retirada de orientação obsoleta

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: solicitação explícita do usuário nesta conversa para segunda revisão e remoção de documentação divergente
Accepted at: 2026-10-07 (limpeza e rechecagem concluídas em 2026-10-08)
Supersedes: DEC-GLOBAL-003

Continuar a KB com dossiers, evidência e revisão independente; substituir o compromisso
anterior de manter todos os planos na árvore ativa. Remover guias/planos obsoletos,
corrigir guias válidos e manter atas/estudos/evidência datada como história.
Retiradas exigem revisão Git imutável, hash, motivo, autorização e destino canônico;
o tooling verifica esses registros sem executar exclusão ou publicação.

Implementation evidence:
- `docs/kb/_provenance/document-retirement.csv`, `CLEANUP_AUDIT.md` e `reviews/SECOND_REVIEW.md`.
- `scripts/docs-kb/kb.mjs` — tombstones validados contra objetos Git locais.
- Fonte/testes, schema, configuração e produção continuam sendo estados distintos.

### INV-GLOBAL-001 — Evidência não atravessa camadas automaticamente

Status: effective
Verification status: source-reviewed
Evidence class: curated

Fonte revisada, teste existente, teste executado, migration/export, configuração de
deploy e observação em produção são estados distintos. Nenhum dossier desta rodada
declara aceitação de produção. `docs/kb/_PROTOCOL.md` define as classes e limites.


### DEC-CAP-001 — Documentar alternativa de Realtime e Edge no backend

Decision status: proposed
Implementation status: not-implemented
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor para incluir a alternativa no relatório de capacidade
Accepted at: 2026-10-08
Supersedes: none

Documentar a opção de clientes WebSocket no backend com conexão do servidor ao
Supabase Realtime e a opção de portar Edge Functions ao backend. A aceitação é da
inclusão da alternativa no estudo; a migração técnica permanece proposta.

Implementation evidence:
- `docs/capacity/relatorio-capacidade-nofluxo-2026-10-07.tex` — proposta e condições.
- Não há migração, implantação ou capacidade do desenho novo validada.

### DEC-CAP-002 — Planejar medição persistente de demanda e capacidade

Decision status: effective
Implementation status: not-implemented
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor nesta conversa para plano aprofundado e revisado com custo de armazenamento
Accepted at: 2026-10-08
Supersedes: none

Planejar a medição de quantos usuários são atendidos, qualidade das jornadas,
recursos/cotas e capacidade validada, preservando histórico e estimando seu custo.
As escolhas técnicas são propostas do plano; não se atribui a essa intenção uma
aprovação de deploy, contratação, tratamento de dados ou carga em produção.

Implementation evidence:
- `docs/capacity/plano-monitoramento-capacidade-2026-10-08.md` — plano e critérios de execução.
- `docs/capacity/monitoring-plan-review-2026-10-08.json` — revisão de desenho e exemplos locais, sem runtime futuro implementado.


### DEC-SKILLS-001 — Restabelecer os seis fluxos Motor 2 compartilhados

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor nesta conversa para adicionar as skills novamente e seguir as recomendações de configuração
Accepted at: 2026-10-08
Supersedes: none

Restabelecer os nomes em pastas com `SKILL.md`, revendo fonte/rotas/comandos e
retirando pressupostos antigos. Compartilhar somente as seis pastas mantidas;
restringir Bash na configuração de projeto e preservar estado/preferências locais.
A recuperação usa caminhos novos, mantendo os originais no manifesto histórico.

Implementation evidence:
- `.claude/skills/`, `.claude/settings.json`, `.gitignore`, `CONTRIBUTING.md`.
- Validação estrutural/source-reviewed; não equivale à execução das suítes de produto.

### DEC-DOC-001 — Alinhar documentação e monitoramento às fontes fornecidas

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor nesta conversa para revisar os três PDFs e alinhar documentação e Plano de Monitoramento
Accepted at: 2026-10-08
Supersedes: none

Alinhar marca, indicadores, confiança curricular, sazonalidade e custo por jornada.
A marca de 28/09 orienta gratuidade/apoio; propostas anteriores conflitantes ficam
explicitadas, sem aprovar cobrança, equity, contratos, captação ou novo tratamento.
Material financeiro fica local, conforme a regra de confidencialidade existente.

Implementation evidence:
- `docs/marca-e-posicionamento.md`, `docs/capacity/alinhamento-marca-operacao-2026-10-08.md`.
- Plano v1.1, modelo de armazenamento e anexo financeiro local.
- Alinhamento documental realizado; indicadores/runtime permanecem não implementados.


### DEC-STUDY-001 — Planejar Nofluxo dos Estudos em Flutter

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: solicitação explícita do mantenedor nesta conversa
Accepted at: 2026-10-12
Supersedes: none

Planejar antes de implementar o app Flutter Nofluxo dos Estudos: disciplinas acadêmicas
e concursos, árvore por objetivo, teoria antes da prática, progresso e estatísticas,
repetição espaçada inspirada no Anki, questões ABCD/ABCDE/CE e comentários. Usar identidade
do site e método Appllama, MathJax para matemática/química, autoria por MCP local
e páginas no admin web para conteúdo, estatísticas, uso/downloads e rankings.
Instrumentar uso/erros/timeouts com buffer local, lotes e armazenamento econômico.
RPG por turnos, Mundos, drops/energia e dungeon endless/ranking ficam na segunda fase,
com gamificação desativável. Compartilhar o projeto Supabase do site no destino futuro;
desenvolver/testar somente no Supabase local, com migrations locais autorizadas.

O algoritmo de revisão, domínio, publicação editorial, offline de estudo, escopos do
admin, retenções e economia do jogo ainda exigem discussão. Não há autorização de
SQL remoto, push, merge ou deploy.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` — plano versionado, escopo aceito, propostas e questões abertas.
- Fundação SQL implementada/aplicada localmente; app, admin e MCP de autoria ainda pendentes.


Implementation evidence updated 2026-10-12:
- `docs/nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md` e `LOCAL-VERIFICACAO.json`: duas migrations locais, 100 questões revisadas, 71 checks SQL, concorrência e reruns idempotentes.
- `STORAGE-RESULTADOS.json`: medição local de conteúdo sintético em schema separado; não prova produção nem desempenho semântico.
- `RETRIEVAL-TESTES.md` / `RETRIEVAL-RESULTADOS.json`: benchmark editorial hosted/local autorizado posteriormente, 110 documentos/400 consultas; candidato técnico provisório, sem API de validação semântica, integração MCP ou banco hosted.

### DEC-STUDY-002 — Confirmar contratos iniciais de estudo, autoria e operação

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: respostas explícitas do mantenedor aos 14 pontos nesta conversa
Accepted at: 2026-10-12
Supersedes: none

Complementa DEC-STUDY-001: iniciar Cálculo 1 e CGU pelo edital fornecido; reutilizar
tópicos somente quando equivalentes de fato, com inspeção de árvores pelo MCP.
Aprendido depende de questões concluídas, com diagnóstico para conhecimento prévio
e quantidade a definir; assuntos aprendidos continuam em prática geral. Revisão
combina repetição de itens e variações. Erros recebem classificação pelo aluno;
dificuldade inicial vem da autoria e é reavaliada por feedback/estatísticas.

Aceitar questões geradas por IA/oficiais e autoria no admin. IA pode publicar
questões diretamente usando chave editorial específica e validação automática
por modelo/API, com provedores substituíveis; acesso ao código não autoriza upload.
Conteúdo baixável; conta NoFluxo única, sem convidados. Comentários de texto com
respostas/likes/reporting, ocultos até responder e protegidos de spoilers.
Android/iOS com simuladores locais. Analytics obrigatório, agregado e por usuário
para uso/erro; admin humano superadmin apenas; integrações de lojas automatizadas.
Atividade semanal inclui teoria, questões novas e revisões; gamificação desativada
continua acumulando energia/recompensas quando fase 2 estiver implementada.

Detalhes quantitativos, especialidades CGU da primeira entrega, preparação discursiva,
modelo/orçamento de validação, retenção e economia permanecem no plano.
Não autoriza alteração de produção, compartilhamento de chaves, compra de assinatura,
execução de validação paga nesta etapa documental, push, merge ou deploy.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` — versão 0.3, contratos aceitos e N01–N11 pendentes.
- Registro de intenção; fundação editorial local implementada, contratos completos ainda pendentes.


Implementation evidence updated 2026-10-12:
- `docs/nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md` e `LOCAL-VERIFICACAO.json`: duas migrations locais, 100 questões revisadas, 71 checks SQL, concorrência e reruns idempotentes.
- `STORAGE-RESULTADOS.json`: medição local de conteúdo sintético em schema separado; não prova produção nem desempenho semântico.
- `RETRIEVAL-TESTES.md` / `RETRIEVAL-RESULTADOS.json`: benchmark editorial hosted/local autorizado posteriormente, 110 documentos/400 consultas; candidato técnico provisório, sem API de validação semântica, integração MCP ou banco hosted.

### DEC-STUDY-003 — Banco com pelo menos vinte questões por tópico específico

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: instrução explícita do mantenedor nesta conversa
Accepted at: 2026-10-12
Supersedes: none

O Nofluxo dos Estudos precisa de pelo menos 20 questões por tópico específico.
É piso de conteúdo do banco, separado de quantidade de respostas exigidas do aluno,
critério de aprendido e tamanho do diagnóstico, que continuam pendentes.
A contagem de cobertura deve usar itens distintos válidos/elegíveis ao contrato e
ao assunto; política de variedade de famílias e crédito multitemático será definida
sem transformar títulos de agrupamento em tópicos obrigados a um banco próprio.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` — requisito e critérios quantitativos de aprendizagem separados.
- `docs/nofluxo-dos-estudos/PREVISAO-CGU.md` e `CGU-CONTAGEM.json` — levantamento do edital e cenários; curadoria não concluída.
- Amostra local: cinco tópicos com 20 questões cada, cinco teorias e coverage/deficit; não comprova banco completo do app. Nenhum provider pago chamado.

Implementation evidence updated 2026-10-12:
- `docs/nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md` e `LOCAL-VERIFICACAO.json`: duas migrations locais, 100 questões revisadas, 71 checks SQL, concorrência e reruns idempotentes.
- `STORAGE-RESULTADOS.json`: medição local de conteúdo sintético em schema separado; não prova produção nem desempenho semântico.
- `RETRIEVAL-TESTES.md` / `RETRIEVAL-RESULTADOS.json`: benchmark editorial hosted/local autorizado posteriormente, 110 documentos/400 consultas; candidato técnico provisório, sem API de validação semântica, integração MCP ou banco hosted.


### DEC-STUDY-004 — Escolher Voyage e incorporar busca estruturada ao plano de estudos

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: instrução explícita do mantenedor nesta conversa: usar Voyage e incorporar o restante da abordagem de busca ao plano
Accepted at: 2026-10-13
Supersedes: none

Voyage é o provider escolhido para embeddings editoriais do Nofluxo dos Estudos.
O perfil técnico inicial do plano é `voyage-4`, 512 dimensões float/cosine,
mantendo providers/perfis substituíveis e índices reconstruíveis. A escolha não
altera o serviço Darcy ou seus embeddings acadêmicos existentes.

Incorporar busca estruturada: IDs/nomes/aliases e árvores/relacionamentos SQL
resolvem navegação, contagens e inventários exatos; lexical e semântica auxiliam
descoberta com contexto/escopo. Reranker, lexical/BM25 aprimorado e índice reduzido
por tópico/teoria ficam como ensaios comparativos, não otimizações comprovadas ou
novos providers contratados. Não adotar OR-RRF equal-weight como default depois
da perda de ranking medida. Similaridade não autoriza equivalência nem publicação.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` 0.10 e `ARQUITETURA-CONTEUDO-MCP.md` 0.7: intenção aceita e gates de avaliação.
- Benchmarks anteriores preservam resultados históricos de Voyage/Gemini; escolha não significa superioridade universal, capacidade em escala ou índice persistido.
- Esta atualização é documental: sem chamadas pagas, mudança de runtime, migrations, MCP implementado, push, merge ou deploy.



Atualização14/10: perfilVoyage4/512 e busca editorial/MCP implementados/testados somente localmente; cobertura atual4.292/4.292, indexação incremental scoped/cap preservado. Ver `docs/nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md`. Qualidade/ANN em escala e deploy são evidências separadas.

### DEC-STUDY-005 — Refinar tópicos dinamicamente, começar por CGU e definir validação/aprendizagem

Decision status: effective
Implementation status: not-implemented
Evidence class: owner-confirmed
Accepted by: respostas explícitas do mantenedor aos cinco pontos nesta conversa
Accepted at: 2026-10-13
Supersedes: none

Complementa decisões anteriores e atualiza a ordem de conteúdo de DEC-STUDY-002:
CGU primeiro; Cálculo 1 em etapa posterior, sem cancelá-lo. Especialidades CGU a
popular primeiro continuam abertas; estrutura das quatro não é removida.

Granularidade de tópicos evolui pelas questões recebidas. IA/MCP deve conseguir
listar material exato, criar subtópicos com parenting e reatribuir questões com
facilidade. Operações respeitam contratos, versões, consumidores, credenciais e
validação existentes; não exigem aprovação humana universal nova por hipótese.

Aceitar conclusão do percurso, domínio atual e necessidade de revisão separados.
Prerequisites orientam a progressão, sem bloqueio duro. Quantidade/variedade/acerto,
diagnóstico, retentativas e scheduler não foram fixados nessa resposta.

Validador inicial Claude por API substituível, com no máximo US$50 por mês para
validação. Checks determinísticos, solução independente, contrato/fontes e
publicação de hash aprovado foram aceitos. Versão/modelo exato, credencial,
política e ledger de budget ainda não estão implementados. Esta mudança de plano
não inicia chamadas pagas nem altera limites de ensaios anteriores.

Aceitar retenção de até30 dias de registros compactos de erro por usuário e até180
dias de agregados diários, e histórico funcional de estudo separado. Dados raw,
limites em bytes e exclusão de conta ainda precisam de contrato.
Aceitar preservar eventos/tentativas na reconciliação offline determinística.
Correções invalidam a evidência de aprendizagem afetada, preservando tentativa
original e permitindo adjudicação/recálculo; não apagam a trilha histórica.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` 0.11 e `ARQUITETURA-CONTEUDO-MCP.md` 0.8: intenção aceita, split/remap e gates de validação/budget planejados.
- Fundação SQL anterior existe só localmente; novo fluxo MCP, Claude, dados individuais e invalidação de aprendizado ainda não implementados.
- Sem nova migration, chamadas pagas, push, merge ou deploy nesta rodada documental.


### DEC-STUDY-006 — Priorizar Infraestrutura de TI, manter tópicos incompletos usáveis e incluir simulados

Decision status: effective
Implementation status: not-implemented
Evidence class: owner-confirmed
Accepted by: respostas explícitas do mantenedor aos cinco pontos nesta conversa
Accepted at: 2026-10-13
Supersedes: none

Primeira trilha CGU é Infraestrutura de TI, com conteúdo comum aplicável; Cálculo
continua posterior. Estrutura das outras especialidades permanece para expansão.

Após split, filhos com menos de20 questões são marcados como precisando de mais
questões. Avisar usuário/destinatário via Telegram; setup do bot será feito depois.
Déficit não pode impactar usuários estudando no serviço: não bloqueia atividade,
remove acesso ou exige esperar20 para ativar organização validada. Piso20 continua
meta editorial de cobertura. Destinatário/chat e política de alerta ainda serão
configurados; não autoriza enviar mensagens nesta etapa.

Concluir prática avança percurso mesmo com erros. Estado dominado depende de
acurácia; percentual, amostra mínima, janela, famílias/repetições e diagnóstico
continuam abertos. Correção preserva tentativas e invalida evidência afetada,
conforme DEC-STUDY-005.

Incluir estudo e simulados objetivos CGU inicialmente, com tempo/pontuação/feedback
próprios; feedback/comentários do simulado após finalizar. Discursiva vem depois.
Edital ancora cobertura, provas passadas oficiais são referência, IA produz
variações/lacunas; fontes de teoria identificadas e applicability/versionamento
continuam necessários. Adaptação é identificada como tal, não questão oficial.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` 0.12 e `ARQUITETURA-CONTEUDO-MCP.md` 0.9: contratos registrados; filas/alerts/mastery/simulado ainda planejados.
- Nesta rodada: documentação apenas; sem bot/envio Telegram, automação, API paga, migration, runtime, push, merge ou deploy.


### DEC-STUDY-007 — Domínio por80% nas últimas10 tentativas, incluindo repetição

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: instrução do mantenedor e resposta explícita à pergunta sobre repetição nesta conversa
Accepted at: 2026-10-13
Supersedes: none

Dominado exige acurácia ≥80% nas últimas10 tentativas respondidas do conteúdo.
O mantenedor confirmou incluir tentativas repetidas da mesma questão. Não trocar
por10 questões distintas,10 famílias, somente primeiras tentativas ou outro
percentual/janela. Retry/reenvio do mesmo evento não é nova tentativa.

A regra complementa DEC-STUDY-005/006 e fecha percentual, janela e unidade de
contagem. Conclusão do percurso e revisão continuam separadas; diagnósticos e
quantidade da prática não são fixados implicitamente por essa regra. Correções
preservam tentativas e invalidam a evidência afetada, conforme decisões anteriores.
As consequências técnicas (janela válida completa, insuficiência antes de10,
projeção atual recalculável) e ordenação/atribuição serão documentadas/testadas.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md`0.13 e `ARQUITETURA-CONTEUDO-MCP.md`1.0: regra aceita, sem motor de domínio implementado.
- `REVISAO-PRONTIDAO.md`: quatro auditorias independentes e parecer de iniciar fatia editorial/MCP local; gates por estágio e perguntas restantes.
- Sem novo código, SQL, chamada paga, Telegram, push, merge ou deploy nesta revisão.


Evidência atual de implementação (13/10/2026): backend de aluno aplica 8 acertos nas últimas 10 tentativas válidas por conteúdo, incluindo repetições em novas sessões e excluindo replay do mesmo evento. Correções invalidam somente evidência afetada e preservam tentativas. Regressões executadas no gate local de 127 testes estão registradas em `docs/nofluxo-dos-estudos/JORNADA-LOCAL.md` e `REVIEW-LEARNER.json`; não há prova hosted.

### DEC-STUDY-008 — Fixar prática/diagnóstico, deadline de simulado e reset separado

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: respostas explícitas do mantenedor aos três pontos e instrução de iniciar implementação nesta conversa
Accepted at: 2026-10-13
Supersedes: none

- Prática inicial: 10 respostas completam a atividade independentemente do acerto.
- Diagnóstico: 10 questões com pelo menos 8 corretas reconhecem conhecimento prévio; pode concluir o percurso inicial daquele conteúdo via diagnóstico, mantendo teoria/prática acessíveis. Domínio usa DEC-STUDY-007, sem outra janela implícita.
- Simulado usa deadline contínuo; retomada preserva deadline, sem congelar o tempo. Configuração objetiva do edital continua pesquisa/engenharia.
- Reset de dados de Estudos é separado de exclusão da conta compartilhada NoFluxo. Destino de comentários/atribuição e retenção funcional continuam policy a fechar; o aceite não inventa regras de purge.
- Iniciar a fatia editorial/MCP local recomendada, para autoria de conteúdos/questões por modelos. Isso autoriza implementação e migrations locais, não publicação/deploy remoto.

Implementation evidence:
- `docs/nofluxo-dos-estudos/PLANO.md` 0.14 registra essas regras; fluxo de aluno ainda não implementado.
- `MCP-EDITORIAL-LOCAL.md` descreve serviço editorial/stdio e migrations 003/004 locais. Regras de aluno e implantação hosted são evidências separadas.


Evidência atual de implementação (13/10/2026): prática e diagnóstico implementados/testados no backend e na jornada Flutter local. Deadline de simulado e reset separado continuam aceitos e pendentes de implementação; a entrega da fatia de estudo não os declara concluídos. Ver `docs/nofluxo-dos-estudos/JORNADA-LOCAL.md`.

### DEC-STUDY-009 — Executar releases compartilhadas, aluno e jornada Flutter antes de ampliar escopo

Decision status: effective
Evidence class: owner-confirmed
Implementation status: verified-local
Accepted by: instrução explícita do mantenedor para executar as três etapas em ordem e depois revisar com subagentes, acrescentando testes para lacunas
Accepted at: 2026-10-13
Supersedes: none

- Primeiro reduzir amplificação de histórico de adoptions/releases e medir cenário sintético local de muitos subjects.
- Depois implementar a fatia de aluno: autenticação compartilhada sem guest, tentativas imutáveis/idempotência, regras aceitas de progresso e correção, revisão espaçada.
- Em seguida completar a primeira jornada Flutter Android/iOS com teoria/MathJax, prática, diagnóstico, revisão, persistência offline e telemetria compacta obrigatória.
- Revisar independentemente as superfícies implementadas, corrigindo falhas e acrescentando regressões para lacunas da infraestrutura de testes.
- As três etapas usam somente a stack Supabase local e simuladores desta máquina. Validação Claude real permanece pendente por instrução explícita; nenhum aceite de publicação hosted, push ou merge está implícito.

Implementation evidence:
- `docs/nofluxo-dos-estudos/JORNADA-LOCAL.md` é o registro da fatia e de seus gates.
- `SHARED-ADOPTIONS-IMPLEMENTACAO.md` e `ALUNO-BACKEND-LOCAL.md` descrevem as duas primeiras etapas, separando implementação, testes e limitações de escala.

- Evidência final: 127 testes backend/11 suítes sem skips, 47 Flutter/analyzer0, 40 bootstrap/capture em Python3.11/3.14, 11 guards CI, chain001–012 com rehearsal/rollback, iOS67s e Android89s completos revisados. Android main normal preservou auth/cache/evento após force-stop com API real parada, depois ACK/histórico/server exatamente uma vez. Builds normais sem defines QA e quatro senhas sintéticas rotacionadas; fonte/SQL/configuração/produção permanecem camadas separadas.


### DEC-STUDY-010 — Completar cinco etapas de design, operação editorial e piloto

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: instrução explícita “Lets do all 5” nesta conversa
Accepted at: 2026-10-13
Supersedes: none

Executar em ordem tokens web→Flutter/polish, admin superadmin, índice Voyage/MCP incremental, prontidão CGU/reposição de60questões e teoria, comentários/simulado/escala/lifecycle. Manter testes/banco/Auth locais, revisão Sol enquanto Claude real está pendente, sem push/merge/deploy/hosted. O mantenedor escolheu o primeiro simulado objetivo CGU integral, expandindo básicos/complementares, e depois autorizou alterar e limpar respostas até encerramento/deadline; ver DEC-STUDY-011.

Implementation evidence:
- docs/nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md registra etapas e gates.
- Etapa1 gera20papéis light/dark do CSS web, com3regressões Python e49Flutter/analyzer0; probe compacto iOS aprovado, Android em execução.


### DEC-STUDY-011 — Simulado CGU integral primeiro e escolhas revisáveis até encerrar

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: respostas explícitas do mantenedor nesta conversa sobre formato integral e alteração/clear até finish/deadline
Accepted at: 2026-10-14
Supersedes: none

O primeiro simulado será o objetivo integral do edital CGU2026 para Infraestrutura de TI, incluindo expansão de básicos/complementares. O aluno pode alterar ou limpar uma resposta confirmada até encerrar ou expirar o prazo contínuo. Preservar histórico de alterações sem contar versões intermediárias como múltiplas respostas aprendidas.

Implementation evidence:
- `docs/nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md` descreve blueprint170itens/5h, migrações locais001–018, filaSQLite2, CAS e testes195backend.
- `supabase/study-content/cgu-full-objective-20261013/VALIDATION-PENDING-PUBLICATION.json` registra24patches/94folhas com revisão Sol e head inalterado; ativação local exige autorização explícita, rebase/revisão e shared_write separado para taxonomia. Claude real segue pendente.

- Atualização14/10: autorização explícita para publicação somente local executada em25batches rebased/fresh reviewed Sol; banco3900questões/196teorias e preset170/5h real verificados em API/iOS/Android. [Execução](docs/nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md). ClaudeAPI e produção não verificados.


### DEC-STUDY-012 — Indexar novo material e refinar design com Appllama

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: instrução explícita nesta conversa para indexação incremental Voyage, ajuste da raiz e design com Appllama preservando o design system
Accepted at: 2026-10-14
Supersedes: none

Executar nessa ordem somente local: indexar material novo com Voyage dentro do cap existente; corrigir título da raiz; pesquisar referências no MCP Appllama e melhorar conforto visual/hierarquia do app Flutter usando o design system web. Preservar aprendizado, revisão/clear/deadline, dados reais de progresso e fase2 do RPG. Não autoriza hosted, push, merge ou deploy.

Implementation evidence:
- `docs/nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md`: index/label/pesquisa/polish concluídos localmente;202backend,71Flutter,33capture e jornadas completas de aprendizagem/simulado nos dois simuladores.


### DEC-STUDY-013 — Recompensas de fase 1, caminho de estudo e design roxo

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor em 15/10 (design mais rico, recompensas, animações, roxo evidente, comportamento estilo Duolingo) e respostas explícitas: XP/ofensiva vindos do backend, caminho em nós sem bloqueios, XP só para acertos, nome "Ofensiva", segunda API local em vez de parar a do outro checkout, `.gitignore` para `/.env.study-*`
Accepted at: 2026-10-15
Supersedes: none

Substitui orientações de documentos de design (não decisões): em `docs/nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md`, "não copiar hard locks, streak ou mapa de game na fase 1" (caminho e ofensiva passam a existir; hard locks continuam proibidos); em `DESIGN-MOVIMENTO-20261014.md`, "não se cria confete, XP, energia, ranking ou recompensa fictícia" (XP e celebração passam a existir; energia/ranking continuam fora).

Complementa DEC-STUDY-001/002. Camada de recompensa de fase 1 no app Flutter: XP, nível, ofensiva (dias seguidos), meta diária e celebrações, com chave "Recompensas" em Conta para desativá-la. O servidor sempre calcula (`GET /studies/activity`, regras `xp-v1`); a chave só esconde a camada. RPG, mundos, drops, energia, ligas, ranking, baús e missões resgatáveis continuam na fase 2.

Regras `xp-v1`: 10 XP por acerto aceito, 0 por erro; +20 ao concluir uma sessão com pelo menos 5 acertos; +10 se todas corretas com pelo menos 5 questões; 15 na primeira leitura aceita de cada teoria. Simulado ativa o dia sem XP. Dia de estudo em `America/Sao_Paulo`; tentativas aceitam carimbo do cliente com tolerância de 36 h ancorada no `created_at` da sessão; leituras e simulado usam `accepted_at`. Toda recompensa deriva de eventos aceitos pelo servidor; nenhuma cor/texto de correção antes do ACK; simulado nunca mostra veredito antes do encerramento; domínio 80%/10, conclusão, diagnóstico e FSRS intocados.

O nó "atual" do caminho é sugestão pela ordem do programa e pré-requisitos (DEC-STUDY-005), nunca bloqueio. Risco conhecido: concluir 10 questões continua marcando prática concluída mesmo com poucos acertos (DEC-STUDY-008); XP só para acertos evita premiar esse atalho. Não autoriza hosted, push, merge ou deploy.

Implementation evidence:
- `docs/nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md`: pesquisa Appllama, plano revisado, testes Flutter/backend e verificação no simulador com API local 58433.
- Atualização 15/10 (pedido do mantenedor de se distanciar do Duolingo, inspirado no site NoFluxo): caminho em "fluxo" com cartões de matéria e conectores ortogonais, botões em pílula com brilho `.nf-cta-glow` (só tema claro), cartões de resposta com faixa de status e marcas próprias desenhadas (ofensiva animada no máximo 1×/dia, token de XP, pílula de nível). Substitui o lábio 3D e os ícones chama/raio/escudo da primeira entrega; mecânicas de recompensa inalteradas. Plano `plans/_implemented/2026-10-15_estudos-identidade-nofluxo.md`; Flutter 133/133.


### DEC-STUDY-014 — Conteúdo CGU em produção por bundle e validação por subagentes Claude Code

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: aprovação do plano `plans/2026-10-15_estudos-conteudo-para-producao.md` (v6) e confirmação explícita do mantenedor nesta conversa
Accepted at: 2026-10-15
Supersedes: none
Amends: DEC-STUDY-002, DEC-STUDY-005 e DEC-STUDY-011 (escopo: bundle CGU v1)

Escopo do status: a decisão vale para a etapa 1 (banco, importador, ferramentas), implementada localmente e lida no checkout em 16/10/2026 sem execução de ensaio PG 15.8 registrada; piloto e campanha de validação aguardam novo "go" do mantenedor e nada foi aplicado em produção. Evidência de aceitação: plano v6 aprovado e confirmação do mantenedor de 15/10/2026 (§19).

Transferir a produção somente o head do subject real CGU — Infraestrutura de TI (UUID `0794dbc3-08d1-54f7-9c0c-3bd18a56a519`, slug de produção `cgu-2026-infra-ti`, "CGU · Infraestrutura de TI") por bundle exportado do banco local e importado por função SQL revisada, executada pelo mantenedor em sessão direta: insert-only, funções de publicação oficiais, sem `study.environment`, idempotente, com dry-run. Nada ligado a usuários, editorial, budget, jobs, outbox, telemetria, fixtures ou starter samples.

Validação semântica deste bundle por subagentes Opus do Claude Code sem ferramentas (projeção 110–138 agentes, teto 150 salvo aprovação registrada): resolução cega congelada, revisão com gabarito separada, desempate cego e decisão por script; registrada como `agent_semantic`, validator `claude-code-subagent`; não é validação pela Claude API nem usa o ledger US$50/mês. Reprovados viram revisões novas do mesmo item (até 2 rodadas por item); o que ainda falhar é substituído por item novo no mesmo nó (até 2 tentativas, validação completa); falhando, o import é bloqueado e o nó reportado — nada passa em silêncio. O import exige os 195 nós do blueprint em `officialCoverage`.

Revisão humana (confirmação de 15/10, regra `key-review-v3`, que substitui a v2 do rascunho): obrigatória, antes da exportação, somente para (a) itens cuja resposta correta mudou de fato entre a revisão original e a final — letra, veredito C/E ou formato, avaliada como união dos diffs adjacentes da linhagem — e (b) todos os substitutos (questão ou teoria). Reescritas de enunciado C/E, textos de opções e correções de teoria que não mudam a resposta vão para a amostra estratificada de 30 (escalável a 100), sem revisão obrigatória. O mantenedor aceita o risco residual (p. ex. enunciado C/E reescrito mantendo o veredito, inversão de polaridade em ABCD sem troca de letra). `human_queue_stop` mantém o padrão 200.

Divergência local × produção aceita: revisões corrigidas e itens substitutos existem só no bundle e em produção; os itens originais substituídos continuam apenas no banco local e não são adotados em produção. `generation_metadata` das revisões não corrigidas segue **verbatim** (sem veto do mantenedor); revisões corrigidas levam metadata filtrada com `fix_lineage`; substitutos, `replaces_item_id`; o aviso de proveniência vai somente em `subjects.context.provenance_notice`.

Execução por etapas (confirmação de 15/10): a etapa 1 (correção da 0014, 0019–0021, bundle de aplicação, `local_database.py`, exportador/importador, CI, ensaio PG 15.8) foi autorizada; parar e relatar antes do piloto; piloto e campanha completa exigem novo "go". A indexação Voyage das revisões corrigidas/substitutas na exportação foi autorizada com teto de US$0,10 (`VOYAGE_API_KEY` do `.env`).

Consequência (DEC-STUDY-011): o simulado integral depende do subject id, não do modo dev; aparece em produção quando a API de estudos existir lá. A cadeia `study` só é aplicada pelo bundle psql gerado, com ledger e `verify_chain`; `vector` fica em `public` (a 0014 não realoca a extensão). BLOCKER-PROD-STUDY-01 (FKs `NO ACTION` para `auth.users`) e BLOCKER-PROD-STUDY-02 (grants de `service_role`, ausência de guarda de banco para `semantic`, `study.environment` como GUC) precedem escrita de aluno e API em produção. Não autoriza push, merge, deploy nem aplicação automática em banco remoto.

Implementation evidence:
- `supabase/migrations/202610120014_study_search.sql` (vetor dinâmico), `…0019_study_hardening.sql`, `…0020_study_agent_validation.sql`, `…0021_study_content_import.sql`.
- `supabase/prod-apply/study_chain_8ce1edc072ac.psql`, gerado por `scripts/studies/build_prod_apply.py` (`--check` sem drift em 16/10/2026); `scripts/studies/{local_database.py,export_content_bundle.ts,rehearse_pg15.sh,rehearse_prod_import.sh,test_content_import.sql,ci/*}`; `.github/workflows/pipelineCI.yml`.
- `backend/src/services/studies/{vector-schema,review-hash,review-verdict,search-document}.ts` e alterações em `community.ts`, `learner.ts`, `search.ts`.
- Runbook: [PRODUCAO-CONTEUDO.md](docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). Plano: `plans/2026-10-15_estudos-conteudo-para-producao.md`.
- Não verificado: ensaio PG 15.8, adopt no banco local, piloto/campanha de validação, bundle validado, aplicação em produção.


### DEC-STUDY-015 — Agrupar percursos por área de estudo

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor em 17/10/2026 para desenhar agrupamento de cursos como Universidade, Concursos e outras áreas na branch nofluxo-dos-estudos-teste-design
Accepted at: 2026-10-17
Supersedes: none

Apresentar os percursos dos Estudos agrupados por área. A intenção aceita é o agrupamento; filtros, cartões compactos e persistência local são escolhas desta implementação de design. A interface usa o `kind` já publicado: `university`/`university_course` em Universidade, `concurso`/`exam` em Concursos e tipos desconhecidos/ausentes em Outros percursos, sem inferir classificação pelo título. Não cria taxonomia nova no servidor nem altera a restrição SQL existente aos tipos canônicos.

Implementation evidence:
- `nofluxo_estudos/lib/data/course_groups.dart`, `lib/ui/course_catalog.dart`, `lib/ui/common.dart` e `SubjectsScreen`: filtros com contagens, seções por área, cartões responsivos e estado vazio com retorno a Todos; navegação para o percurso preservada.
- `StudyPrefs.courseGroup`: preferência por conta no aparelho; o cartão Continuar respeita a seleção. XP, ofensiva e meta continuam globais da conta.
- Verificação e limites no [README do app](nofluxo_estudos/README.md#agrupamento-de-percursos-dec-study-015). Sem mudança de backend, SQL, provider ou produção; sem push/merge/deploy.

### DEC-STUDY-016 — Disponibilizar a primeira unidade universitária de Cálculo 1

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor para concluir/revisar a primeira unidade com explicações, fazer commit e disponibilizar no app em produção; hostname e deploy_local confirmados nesta conversa
Accepted at: 2026-10-18
Supersedes: none

Publicar Cálculo 1, unidade 1 (Funções), em Universidade, com seis teorias e 30 questões por tópico, total de 180. Explicações destinadas ao aluno são obrigatórias nos dois guias. A API de estudos tem hostname `no-fluxo-api-estudos.crianex.com`; aplicação do schema e deploy local do novo serviço são autorizados pelo mantenedor. Não autoriza push Git, merge, API paga nem campanha CGU.

Implementation evidence:
- Autoria, fontes e revisões: [CALCULO1-PILOTO.md](docs/nofluxo-dos-estudos/CALCULO1-PILOTO.md).
- Runtime, publicação universitária com proveniência independente explícita, isolamento e execução: [CALCULO1-PRODUCAO.md](docs/nofluxo-dos-estudos/CALCULO1-PRODUCAO.md).
- O modo `university_review` e o serviço restrito são escolhas técnicas desta implementação; não alteram o perfil/campanha CGU de DEC-STUDY-014. Evidências de aplicação, deploy e jornada permanecem separadas.


### DEC-STUDY-017 — Apresentar a origem e a proposta inicial de acesso dos Estudos

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: pedido do mantenedor em 18/10/2026 para acrescentar ao início do guia a reunião na UFRN, a estratégia de continuidade semestral e a proposta inicial de gratuidade/preços, com revisão do documento
Accepted at: 2026-10-18
Supersedes: none

Escopo da aceitação: registrar e apresentar a proposta de produto. A cobrança é uma hipótese futura, sem implementação autorizada por esta decisão documental.

O relato do mantenedor situa a origem da reflexão em reunião da equipe com a diretora do Centro de Tecnologia da UFRN: como manter a utilidade do NoFluxo para o estudante durante o semestre, além do planejamento na mudança de período. A proposta reúne essa necessidade com o aplicativo de estudos para a CGU que Otavio já desenvolvia, atendendo às matérias da graduação e à preparação para concursos, inclusive depois da faculdade, com prática, explicações, repetição espaçada e gamificação.

A proposta inicial oferece gratuitamente o estudo das matérias aos estudantes da universidade; futuramente considera acesso pago para estudantes de fora desse público e percursos de concursos. Referências iniciais: R$ 5 por matéria e R$ 15 por concurso, sem duração ou periodicidade definidas. Objetivos: ampliar a presença da marca e gerar receita para sustentar o projeto. Não constitui preço vigente, promessa de resultado, parceria institucional ou instrução para implementar paywall. Qualifica a diretriz anterior de marca no escopo específico da proposta dos Estudos.

Implementation evidence:
- [Guia de fluxos, edição 4](docs/nofluxo-dos-estudos/guia-fluxos/README.md): abertura antes do mapa de jornadas, PDF/LaTeX e conferência de renderização.
- [Marca e posicionamento](docs/marca-e-posicionamento.md): proposta específica dos Estudos separada da gratuidade do planejamento acadêmico.


### DEC-STUDY-018 — Expansão universitária, parcerias e continuidade pelo histórico acadêmico

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor em 18/10/2026 para incluir no guia divulgação em salas de Cálculo 1, gratuidade por parceria/piloto, negociação institucional e envio de histórico universitário com reaproveitamento no site
Accepted at: 2026-10-18
Supersedes: none
Amends: DEC-STUDY-017 (proposta de acesso e expansão dos Estudos)

Escopo da aceitação: documentar a estratégia proposta; não implementar cobrança, elegibilidade, novo upload ou contato com instituições. Oferecer matérias gratuitas para estudantes de universidades parceiras, começando pela UnB como parceria pretendida, e acesso pago fora de parceria ou piloto. Os valores iniciais de DEC-STUDY-017 permanecem referências futuras, sem duração ou periodicidade definidas.

Apresentar o aplicativo nas salas de Cálculo 1, com a coordenação dos responsáveis, como apoio ao estudo universitário; aproveitar a apresentação para explicar o NoFluxo, o site e seu planejamento acadêmico. Em outras universidades, oferecer pilotos gratuitos, reunir uma base de estudantes com uso demonstrável e negociar financiamento institucional para manter a gratuidade aos alunos. Condições do piloto e continuidade devem ser claras desde o início. Nenhum acordo, visita, adoção ou receita é declarado como realizado.

Propor o envio do histórico emitido pela universidade para conferir instituição/vínculo conforme a oferta. Explicar antes do envio a segunda finalidade: aproveitar os dados acadêmicos na mesma conta NoFluxo para histórico, fluxograma e planejamento do site, com revisão da extração pelo estudante. Um histórico antigo não comprova matrícula ativa; critérios de validade/atualização ainda serão definidos. Negociações institucionais usam indicadores agregados, sem entregar históricos individuais. O importador acadêmico existente no site não equivale à implantação dessa elegibilidade integrada.

Implementation evidence:
- [Guia de fluxos, edição 6](docs/nofluxo-dos-estudos/guia-fluxos/README.md): proposta de acesso e novas páginas de expansão/histórico, com PDF e fontes revisados.
- [Marca e posicionamento](docs/marca-e-posicionamento.md): proposta específica dos Estudos, distinta da gratuidade do planejamento acadêmico.
- `docs/kb/subsystems/frontend-and-academic-planning.md`: contrato existente da importação acadêmica, sem autenticação automática do documento nem prova de matrícula ativa.


### DEC-STUDY-019 — Completar Cálculo 1 com pré-cálculo opcional e publicar após revisão

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor para implementar o restante de Cálculo 1 com referências fornecidas, usar Anthropic até US$50 e subagentes; resposta “Yes, publish after review” à pergunta sobre produção
Accepted at: 2026-10-19
Supersedes: none
Amends: DEC-STUDY-016 (expansão além da primeira unidade)

Concluir teoria e questões do restante de Cálculo 1, usando a ementa já consultada e materiais universitários fornecidos pelo mantenedor. Acrescentar preparação de pré-cálculo antes de Funções, que o estudante possa dispensar ou superar por diagnóstico. Explicações das respostas destinadas ao aluno continuam obrigatórias e o perfil `universidade-matematica-v1` continua separado das regras de concurso. Preservar a unidade já publicada e seu progresso.

O mantenedor autorizou Anthropic com limite total de US$50 para esta tarefa, uso econômico e colaboração por subagentes. O teto técnico interno de US$45, a redação por subagentes e a revisão independente por API são escolhas de implementação para cumprir esse limite; não constituem autorização recorrente. A publicação em produção está autorizada depois de passar pela revisão. Não autoriza push Git, merge, publicação em lojas, mensagens a terceiros nem campanha de concursos.

Implementation evidence:
- Escopo, gates e preservação: [CALCULO1-CURSO-PUBLICACAO.md](docs/nofluxo-dos-estudos/CALCULO1-CURSO-PUBLICACAO.md).
- Fontes e limites: [CALCULO1-REFERENCIAS-20261019.md](docs/nofluxo-dos-estudos/CALCULO1-REFERENCIAS-20261019.md).
- Jornada opcional e testes sintéticos: [PRECALCULO-JORNADA-20261019.md](docs/nofluxo-dos-estudos/PRECALCULO-JORNADA-20261019.md).
- Ferramentas de montagem, verificação, publicação e runner com orçamento em `scripts/studies/`; migration aditiva `202610120028_study_university_course.sql`.
- Estado desta atualização: fluxo local implementado, pacote completo montado e gate independente de 28 tópicos/840 questões novas aprovado em 19/10/2026, com 180 questões herdadas inalteradas. Os 28 mapeamentos e o ensaio local completo passaram, incluindo 340 respostas com explicações, quatro diagnósticos e preservação/limpeza verificadas. A publicação produtiva permanece pendente; seus recibos devem ser registrados após execução.

### DEC-STUDY-020 — Explicações por alternativa em gaveta com etapas e conceitos-chave

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor para exibir explicações de cada alternativa após responder, em visualizador separado; refinamentos posteriores pedem gaveta inferior, indicador de paginação no topo, setas embaixo, escrita animada, etapas com --- e blocos de conceito, e mostrar primeiro; depois da prévia, aprovou o design e autorizou deploy após passar pelas verificações
Accepted at: 2026-10-19
Supersedes: none
Amends: DEC-STUDY-019 (apresentação das explicações já obrigatórias)

Disponibilizar a resolução e a explicação individual de cada alternativa somente depois da resposta aceita, em uma gaveta inferior separada da questão, com indicador de etapa no topo, navegação por setas embaixo e apresentação progressiva da escrita. A IA poderá separar passos por `---` sozinho em uma linha e destacar conceitos por uma notação própria, documentada nos dois guias de autoria. Textos existentes continuam legíveis sem reescrita automática.

O mantenedor pediu revisão e deploy produtivo, acrescentou a condição de mostrar a prévia primeiro e, depois da apresentação, aprovou o design e autorizou o deploy após passar pelas verificações. A implantação deve registrar os checks e o recibo operacional; a aprovação do desenho não comprova por si só o estado servido. A notação concreta `:::concept Título opcional`/`:::` e os controles para mostrar o texto imediatamente/movimento reduzido são escolhas de implementação para atender ao pedido. Não há autorização nova de gasto, geração em massa, migration ou publicação em lojas.

Implementation evidence:
- [Contrato, jornada e limites da prévia](docs/nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md).
- [Guia geral de autoria](docs/nofluxo-dos-estudos/GUIA-AUTORIA-QUESTOES.md) e [matemática universitária](docs/nofluxo-dos-estudos/GUIA-AUTORIA-MATEMATICA.md).
- Parser puro em `nofluxo_estudos/lib/data/explanation.dart` e visualizador em `nofluxo_estudos/lib/ui/explanation_viewer.dart`; projeção pós-ACK em `backend/src/services/studies/learner.ts`.
- Fonte local revisada; parser14/14 e analyzer focado limpo. As jornadas sintéticas iOS/Android passaram com fórmulas, cinco alternativas, histórico, offline e acessibilidade; seus recibos estão no registro da prévia. No fechamento da prévia, o design estava aprovado e o deploy aguardava checks e recibo operacional; a execução posterior está registrada na evidência produtiva abaixo.

Evidência produtiva de 19/10/2026: após aprovação da prévia, a projeção pós-ACK foi implantada e passou smoke HTTP autenticado, com 1.020 questões sem spoilers, duas respostas e quatro refutações exatas por questão, replay/sessão/histórico, isolamento entre contas e limpeza de dois usuários sintéticos. `verified-production` nesta decisão identifica a projeção API; o visualizador Flutter tem testes/jornadas sintéticos e builds debug normais aprovados, sem publicação em loja ou nova jornada nativa autenticada produtiva. A imagem preserva a base produtiva anterior e troca apenas `learner.js` da fonte `7acfca6`; o commit do health identifica essa funcionalidade, não todos os módulos do backend. Recibos e limites estão no [registro de implantação](docs/nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva).

### DEC-STUDY-021 — Pilotar 30 resoluções corretas por etapas antes de ampliar o curso

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor para começar com um piloto de 30 questões e avaliar antes de ampliar o curso; esclarecimento de que etapas e conceitos se aplicam somente à solução da resposta correta, preservando as explicações das alternativas erradas
Accepted at: 2026-10-19
Supersedes: none
Amends: DEC-STUDY-020 (recorte do formato de autoria, sem retirar explicações de alternativas do visualizador)

Preparar um piloto local de 30 soluções corretas de Cálculo 1 com etapas significativas e conceitos-chave, revisar e apresentar antes de ampliar o formato ao curso inteiro. Os textos das quatro alternativas erradas de cada questão continuam preservados e disponíveis no visualizador existente; não recebem reestruturação por etapas neste trabalho. Enunciados, opções, gabaritos, dificuldades e demais campos originais também permanecem intactos. A seleção entre tópicos é uma escolha de implementação para exercitar métodos variados, sem alegação de amostra estatística ou das primeiras questões em ordem linear.

O piloto não altera a release publicada nem as tentativas históricas. Qualquer publicação posterior deve usar o fluxo editorial de novas revisões, preservando a revisão imutável da tentativa e passando por revisão/aceite próprios. Não há nova autorização de chamada paga, publicação produtiva, migration, push ou atualização do guia PDF nesta fatia.

Implementation evidence:
- [Escopo e navegação do piloto](supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md) e [30 soluções propostas](supabase/study-content/calculo1-step-solutions-pilot-20261019/PILOTO.md).
- [Revisão final do candidato congelado](supabase/study-content/calculo1-step-solutions-pilot-20261019/reviews/quality-review.json), precedida por solução cega independente e qualificação do primeiro ciclo histórico.
- [Renderização local integral](supabase/study-content/calculo1-step-solutions-pilot-20261019/evidence/render-verification.json): 30 soluções, 82 etapas, 30 conceitos, 224 blocos e 766 expressões SVG, sem erros nos dois perfis verificados.
- Guias geral e de matemática v3.3 registram o recorte correto: apenas a resolução da alternativa correta recebe a nova estrutura. O recibo consolidado do piloto registra 45 testes Dart e nove testes Python de preservação/vínculo (incluindo casos negativos), todos aprovados, com analyzer limpo e Black/Flake8 aprovados; a verificação de preservação mantém as 120 refutações intactas. Não houve leitura/escrita produtiva nem chamada paga, e não há publicação deste candidato.

### DEC-STUDY-022 — Ampliar as resoluções corretas por etapas e publicar após revisão

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor para aplicar ao restante de Cálculo 1 o formato aprovado no piloto, somente nas respostas corretas, realizar revisão aprofundada por subagentes, publicar em produção e enviar as mudanças para a branch nofluxo-dos-estudos do novo repositório NoFluxo
Accepted at: 2026-10-19
Supersedes: none
Amends: DEC-STUDY-021 (ampliação autorizada depois do piloto); DEC-STUDY-020 (formato somente na resolução correta, preservando as refutações)

Ampliar ao curso completo de Cálculo 1 as resoluções corretas com etapas significativas e conceitos-chave. Conservar as explicações das alternativas erradas, enunciados, opções, gabaritos, dificuldades e demais campos. Reutilizar os 30 textos aprovados no piloto; a decisão não pede nova redação deles. A autorização inclui revisão independente por subagentes, publicação depois dos checks e push das mudanças para `nofluxo-dos-estudos` no novo repositório NoFluxo. Não amplia o teto anterior de gasto nem autoriza geração paga recorrente, publicação em lojas ou envio de mensagens a terceiros.

Novas resoluções devem ser novas revisões imutáveis, conservando os manifestos e as tentativas históricas. Preservar as evidências de aprendizado em uma mudança exclusivamente da resolução é requisito desta atualização: a equivalência deve ser específica, selada e vinculada ao conteúdo original completo, sem retirar genericamente explicações do hash nem reescrever o histórico. A migration aditiva `202610120030` e a ponte de API são escolhas técnicas para atender esse contrato; sua fonte não é prova de implantação.

Implementation evidence:
- [Pacote completo e contratos de preservação](supabase/study-content/calculo1-step-solutions-20261019/README.md): 1.020 questões, 34 tópicos, 2.063 etapas, 1.020 conceitos e 4.080 refutações preservadas; os 30 textos do piloto são idênticos.
- [Registro de publicação e limites de evidência](docs/nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md): revisão cruzada integral por oito agentes, sem achados finais abertos; clareza de T30Q22 corrigida com histórico preservado; verificador completo, 14 testes Python e sete testes Node aprovados localmente. Zero chamadas pagas de IA nesta rodada.
- Estado final desta atualização: conteúdo/revisões, renderização estática integral e ensaios locais aprovados; a ponte API, a migration 0030 e a nova release foram implantadas/publicadas, com smoke autenticado e limpeza aprovados nos recibos abaixo. Os checks locais e os limites de amostra/nativo permanecem explicitados.


Evidência produtiva posterior em 19/10/2026: a ponte da fonte `855a221cc19deaf76ecb5b73af2eb253da7c4549` foi implantada na imagem imutável `sha256:d9e8b3894a97c8a5278f570812b3a608f29c868627435405209514a8ddfde46d`, com bytes compilados conferidos nas duas plataformas e configuração fora da imagem preservada. A migration 0030 foi aplicada; prepare/dry-run com rollback e revisão operacional precederam a publicação da release `1bcb8345-4c45-5b65-8845-67f2f37d3e87`, seguida por repetição `already_published` e releitura. O smoke autenticado conferiu os 34 tópicos/1.020 questões públicas sem spoilers e 68 respostas (uma correta e uma errada por tópico), com explicações exatas, replay, seleção/ACK recuperados, histórico e isolamento entre contas. As duas contas sintéticas foram excluídas e a limpeza foi verificada. `verified-production` identifica a API e o conteúdo; renderização estática integral, ensaio com histórico em scratch e prova produtiva autenticada são camadas distintas. Não há nova jornada nativa produtiva ou publicação em loja. Recibos no [registro de execução](docs/nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md) e em `supabase/study-content/calculo1-step-solutions-20261019/production/live-acceptance/`.


### DEC-STUDY-025 — Primeiro acesso por objetivo e percursos disponíveis

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor para desenhar com Appllama o primeiro login, escolher Concursos ou Faculdade e selecionar os concursos/matérias disponíveis
Accepted at: 2026-11-01
Supersedes: none
Amends: DEC-STUDY-015 (personalização inicial do agrupamento de percursos)

Oferecer uma configuração inicial por conta depois do login/cadastro, preservando email/senha, Google e Apple. Perguntar Concursos ou Faculdade; em seguida, selecionar os percursos disponíveis no catálogo publicado. A intenção inclui abrir CGU para todas as contas. A persistência de preferências na conta, a edição posterior em Conta, a seleção múltipla, o retorno e a opção de escolher depois são escolhas de implementação. Personalização não cria direito de acesso nem comprova proficiência. Fonte, pesquisa, testes e limites em [PRIMEIRO-ACESSO.md](docs/nofluxo-dos-estudos/PRIMEIRO-ACESSO.md). Distribuir o novo binário pelas lojas é uma etapa distinta.

### DEC-STUDY-026 — Publicar o CGU local como prévia com validação pendente

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: confirmação do mantenedor “Its the local one, deploy it to prod”, seguida de “No need for the validation for now, publish it as is” após apresentação da pendência de validação
Accepted at: 2026-11-01
Supersedes: none
Amends: DEC-STUDY-014 (exceção explícita apenas para esta prévia CGU)

Publicar o snapshot local CGU Infraestrutura de TI como prévia aberta a todas as contas autenticadas, sem executar a campanha paga de revisão. A exceção cobre somente o sujeito `0794dbc3-08d1-54f7-9c0c-3bd18a56a519`, release `98c43134-66fc-5b0c-bcaf-d913dfea0201` e snapshot SHA-256 `55355b05600835b0615d78b04788802780611325899fe30f5362adf92aa5ea86`: 3.900 questões e 196 teorias. Não representa aprovação de gabaritos, validação semântica ou revisão humana. Preservar os textos e respostas do snapshot, manter `validation_status=pending` e mostrar a condição de prévia. Checagens estruturais, autenticação, isolamento e proteção de Cálculo 1 continuam necessárias. Não autoriza cobrança, revisão paga, liberação global de conteúdo de desenvolvimento, retenção global, merge ou publicação de binários nas lojas. Rehearsal, execução e recibos em [CGU-PREVIA-PRODUCAO.md](docs/nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md).

### DEC-STUDY-027 — Manter Claude no fluxo de transcrição e resolução

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor “let’s keep Claude for now and commit and push” após os ensaios Claude, Gemini e GPT
Accepted at: 2026-11-03
Supersedes: none
Amends: none

Manter Claude como provedor adotado para transcrição, fidelidade, geração de
resoluções e revisão de resoluções. O piloto continua com modelo Claude fixado;
o construtor de pedidos de enriquecimento preserva a rota Claude quando não há
seleção explícita de outro provedor. Voyage e top60/Jev permanecem responsáveis
pelos embeddings e pela identificação de conteúdo.

Os adaptadores GPT/Gemini e seus ensaios ficam preservados como opções experimentais
explícitas, sem troca automática nem fallback para esses provedores. Resultados de
custo não substituem fidelidade de fonte, revisão científica, reconciliação de
gabarito ou os gates editoriais. A decisão não renova orçamento, autoriza outra
chamada paga, modifica conteúdo publicado ou implica deploy/merge. O pedido de push
cobre a branch de trabalho de transcrição. Contratos e evidências em
[TRANSCRICAO-FLUXO-COMPLETO.md](docs/nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md).

### DEC-STUDY-028 — Disponibilizar as 182 questões de perícia revisadas

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: pedido explícito “push these changes and make the 182 ready questions available in the app”
Accepted at: 2026-11-03
Supersedes: none
Amends: none

Publicar as 182 questões prontas de PCPE 2016 Física (63), PCPE 2016 Química
(54) e PF 2025 Física (65), preservando origem, gabarito definitivo, figuras,
mapeamentos revisados e resoluções por etapas. Os 19 itens com pendências
científicas e nove anulados permanecem retidos. Criar um percurso de provas
anteriores, sem apresentar a seleção como prova completa ou material oficial da
PCDF. A publicação reproduz as revisões existentes com hashes vinculados; não
representa chamada nova à Claude, campanha CGU nem revisão universitária.
A correção do leitor para figuras exige atualização do app; submissão, aprovação
e disponibilidade nas lojas são estados separados. Não há novo orçamento de API,
merge ou alteração dos percursos existentes nesta autorização. Implementação e
recibos em [fluxo de transcrição](docs/nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md).

### DEC-STUDY-029 — Aulas originais em português para os 60 tópicos de perícia

Decision status: effective
Implementation status: verified-production
Evidence class: owner-confirmed
Accepted by: pedido explícito de 60 aulas em português, lacunas de fontes, vínculo no app e Claude até US$20
Accepted at: 2026-11-03
Supersedes: none
Amends: none

Criar uma aula original em português para cada um dos 60 tópicos do percurso de
provas anteriores de Física/Química, completar as lacunas de referências e
disponibilizar teoria junto às questões alinhadas. Claude é o provedor autorizado
para autoria, revisão e correções, com máximo de US$20 adicional nesta campanha.
Isso não autoriza gasto adicional com outros provedores nem exige esgotar o teto.

Reutilizar a mesma teoria nas colocações do tópico em provas diferentes. Preservar
os 182 itens/revisões de questão e sua proveniência; fontes, exemplos didáticos e
recortes normativos da teoria devem ficar identificados. A data/regra de prova
antiga não se confunde com edição normativa posterior. Não copiar ou ingerir
automaticamente textos de livros com restrições; produzir explicações e exemplos
originais sobre os conceitos. A publicação usa o leitor existente, sem implicar
nova versão de loja, merge ou autorização genérica para push. Implementação:
`scripts/studies/theory_lessons.py`, `prepare_theory_publication.py` e migration0034;
autoria, validação local, banco publicado e leitura no app exigem provas distintas.

Publicação verificada em 04/11/2026UTC: 60 aulas/130 exemplos, 85 colocações de
teoria, 182 questões preservadas, release `13966598-7536-5b93-adf4-8cb2a70450db`.
Uso Claude total US$13,90848 (189 respostas nativas, incluindo correções e
respostas inválidas; nenhum saldo de entrega desconhecida). Recibo sanitizado em
`supabase/study-content/perito-theory-20261104/release-receipt.json`.

### DEC-STUDY-030 — Ocorrência histórica e estatísticas dos tópicos por concurso

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito de nome sem Provas anteriores, diagnóstico da ausência CGU, frequência por concurso, ordenação de unidades e gaveta por unidade/questão; abas No app e Nas provas
Accepted at: 2026-11-04
Supersedes: none
Amends: none

Separar desempenho agregado no aplicativo de ocorrência em provas oficiais.
Guardar provas, questões originais, mapeamentos versionados e cobertura por
concurso/release; exibir total e recorte por prova sem contar colocações ou
respostas como ocorrência. Identificar referências de concursos relacionados e
bases parciais. Permitir ordenar unidades/tópicos sem mudar o currículo; abrir
estatísticas por toque longo na unidade e botão na questão. As abas se chamam
**No app** e **Nas provas**. A correção isolada do nome está verificada no banco;
rollout API/schema e binários móveis desta funcionalidade permanecem pendentes.
[Contrato e evidências](docs/nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).

Complemento aceito em 04/11/2026 para DEC-STUDY-030: acrescentar gráficos úteis
para comparação de tópicos e provas, preservando os nomes curtos das abas,
a origem dos dados e os limites da amostra. Implementação local; publicação
continua separada.


### DEC-STUDY-031 — Project Agave com o design system atual

Decision status: effective
Implementation status: verified-local
Evidence class: owner-confirmed
Accepted by: pedido explícito de nome Project Agave e preservação do design system
Accepted at: 2026-11-04
Supersedes: none
Amends: none

- **Estado:** aceito pelo mantenedor em 04/11/2026; implementação local.
- **Decisão:** o app de estudos passa a se chamar **Project Agave**, com atualização
  das referências visíveis e dos materiais de distribuição. Preservar o design
  system atual: cores, tipografia, componentes, formas, ícone e movimento.
- **Compatibilidade:** manter IDs de instalação, autenticação e persistência para
  preservar contas e progresso. O produto acadêmico web NoFluxo conserva sua
  identidade; páginas compartilhadas identificam os dois serviços corretamente.
- **Evidência e distribuição:** ver [escopo e verificação](docs/nofluxo-dos-estudos/PROJECT-AGAVE.md).
  Fonte e testes locais não equivalem a alteração de nome nas lojas ou em OAuth.


### DEC-STUDY-032 — Project Agave somente com matérias da faculdade

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: pedido explícito do mantenedor em chat ("remove the part about concursos and focus only on matérias da faculdade"; "lets not move it into avali")
Accepted at: 2026-11-19
Supersedes: none
Amends: DEC-STUDY-031

- **Decisão:** o Project Agave oferece apenas matérias com `study.subjects.kind =
  'university'`. Concursos (CGU · Infraestrutura de TI — Prévia, Perito Criminal ·
  Física e Química), simulados e ocorrência em provas saem do produto. O app não
  migra para o Avali v2; continua no NoFluxo, com login NoFluxo.
- **Arquivamento:** o conteúdo de concursos fica no backup de 13/11/2026; tabelas,
  migrations e ferramentas editoriais locais de concurso permanecem.
- **API:** o alvo de produção define `universityOnly`; catálogo, rotas por matéria e
  comentários recusam matéria `concurso` mesmo pelo UUID (`NOT_FOUND`). O runtime local
  e a ferramenta editorial seguem aceitando os datasets de concurso.
- **Conteúdo:** Cálculo 1 foi restaurado na produção em 19/11/2026 a partir do backup.
- **Plano e evidência:** `plans/2026-11-19_project-agave-somente-faculdade.md`.
  App 1.0.8 sem telas de concurso e textos públicos ficam nas etapas C e D.


### DEC-UFRN-001 — Multi-tenant por enum de código

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: mantenedor em 25/11/2026 (EPIC #394, plano de ação 28/11/2026)
Accepted at: 2026-11-25
Supersedes: none
Amends: none

- **Decisão:** a universidade no banco é representada pelo enum `public.universidade` (`unb`, `ufrn`),
  com default `'unb'`. A universidade não é uma entidade em tabela: horários, regex de código de matéria,
  marca e recursos institucionais ficam na configuração do código.
- **Isolamento de dados:** tabelas principais (`users`, `cursos`, `matrizes`, `materias`,
  `materias_vetorizadas`, `calendario_academico`) recebem a coluna `universidade`. Unicidades
  compostas (`universidade`, `codigo_materia`), (`universidade`, `curriculo_completo`), etc.,
  garantem coexistência sem colisão.
- **Catálogo e chaves:** `cursos.id_curso` utiliza `IDENTITY` a partir de 1.000.000.000 para novas
  universidades, mantendo a faixa legada da UnB. Matrizes e cursos são restritos à mesma universidade
  via foreign key composta.
- **Implementação:** `supabase/migrations/20261125_universidade_multi_tenant.sql` e suíte PGlite
  `backend/tests-ts/db/universidade-multi-tenant.pglite.test.ts`.
- **Universidade do aluno (mantenedor, 28/11/2026):** escolhida no primeiro acesso e gravada no insert de
  `users` (`frontend/src/routes/primeiro-acesso`, opções em `PUBLIC_UNIVERSIDADES`). Provisório: o caminho previsto
  é um aluno com vários vínculos, ainda não modelado.
- **Tenant das consultas (29/11/2026, PR4/PR7 do EPIC):** a universidade de uma operação é a do usuário autenticado
  (`users.universidade`), resolvida no backend pelo token (`backend/src/services/universidade.service.ts`) e no
  frontend pelo usuário da sessão; nenhum cabeçalho ou campo do corpo a define. Sem usuário, UnB. Como os ids
  internos são globais, só as consultas de entrada filtram (cursos, matrizes pelo texto do currículo, matérias por
  código ou nome), e o `casar_disciplinas` usa a universidade de `auth.uid()`
  (`supabase/migrations/20261129_casar_disciplinas_universidade.sql`).


### DEC-UFRN-002 — Conexão SIGAA e guarda cifrada de refresh token

Decision status: effective
Implementation status: partial
Evidence class: owner-confirmed
Accepted by: mantenedor em 25/11/2026 (EPIC #394, F5)
Accepted at: 2026-11-25
Supersedes: none
Amends: none

- **Decisão:** o login do NoFluxo continua sendo gerido via Supabase Auth. A integração institucional
  entra como um fluxo de autoatendimento ("Conectar SIGAA").
- **Armazenamento de credenciais:** para permitir ressincronização periódica do histórico e turmas
  sem exigir novo consentimento a cada sessão, o `refresh_token` do SIGAA é armazenado no banco
  na tabela `public.sigaa_tokens`, obrigatoriamente cifrado pelo backend utilizando AES-256-GCM com
  chave em variável de ambiente (nunca no banco). RLS habilitada sem permissão para roles públicas.
- **Implementação:** `supabase/migrations/20261125b_contas_sigaa.sql`; rotas autenticadas `/sigaa/status`,
  `/sigaa/iniciar`, `/sigaa/concluir`, `/sigaa/conectar-scrape`, `/sigaa/vinculos`, `/sigaa/selecionar-vinculo` e
  `/sigaa/desconectar` (`backend/src/controllers/sigaa_controller.ts`,
  `backend/src/services/sigaa_conexao.service.ts`, cifra em `backend/src/utils/sigaa_cripto.ts`, chave em
  `SIGAA_TOKEN_KEYS`), sobre o cliente `backend/src/services/ufrn_sigaa.service.ts`; card "Conectar SIGAA" em
  `/upload-historico` (`frontend/src/lib/components/upload/ConectarSigaa.svelte`). Nenhuma dessas rotas devolve
  token ao navegador. As rotas antigas `/ufrn/*` (`ufrn_auth_controller.ts`), que não exigiam login no NoFluxo e
  devolviam tokens ao cliente, foram removidas em 28/11/2026. A importação do histórico
  (`POST /sigaa/importar-historico`) troca o refresh token por um access token, lê as matrículas com ele e o
  descarta; o backend só grava a data da importação e o currículo, e o fluxograma segue o fluxo do upload.
- **Temporário (mantenedor, 28/11/2026):** enquanto o OAuth normal não está disponível, a conexão também aceita
  usuário e senha do SIGAA (`/sigaa/conectar-scrape`), com permissão da UFRN segundo o mantenedor. A senha só
  passa pelo backend para obter o código; não é gravada. Nesse período a conexão fica em teste fechado: só as
  contas com email confirmado em `SIGAA_EMAILS_PERMITIDOS` (fora do Git) veem o botão e conectam; as demais
  recebem 403 `SIGAA_TESTE_FECHADO`, e desconectar vale para todos. O login por senha tem limite de tentativas
  por IP (10) e por usuário (5) a cada 15 minutos. Volta ao OAuth e à lista aberta (`*`) depois.

### DEC-SUPPORT-001 — Confirmação do usuário sobre resolução no suporte

Decision status: effective
Implementation status: implemented-local
Evidence class: owner-confirmed
Accepted by: pedido no chat para adicionar confirmação do usuário no suporte; usuário esclareceu que o suporte deve continuar responsável por encerrar o chamado, sem migration
Accepted at: 2026-12-11
Supersedes: none
Amends: none

Oferecer no chat de suporte uma opção para o usuário informar se a resposta
resolveu sua dúvida ou problema. Enviar a escolha como mensagem pelo fluxo
existente e manter o encerramento com a equipe de suporte, conforme esclarecido
pelo usuário. A implementação local está descrita no dossier de frontend;
não exige migration nem alteração da API. Publicação não executada.
