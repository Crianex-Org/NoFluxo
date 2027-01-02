---
id: SUB-project
title: Projeto, arquitetura e documentação
aliases:
  - arquitetura documentação planos histórico KB
status: source-reviewed
last_verified: 2026-10-08
owns:
  - scripts/design/**
  - AGENTS.md
  - .claude/settings.json
  - .claude/skills/**
  - CLAUDE.md
  - README.md
  - CONTRIBUTING.md
  - COMMIT_GUIDELINES.md
  - CODE_OF_CONDUCT.md
  - DOCKER_README.md
  - storymap.md
  - package.json
  - pnpm-workspace.yaml
  - scripts/docs-kb/**
  - docs/*.md
  - docs/nofluxo-dos-estudos/**
  - docs/investigacoes/**
  - docs/testes/**
  - documentacao/**
  - mkdocs.yml
  - plans/**
watches:
  - nofluxo_estudos/**
  - frontend/**
  - backend/**
  - mcp_agent/**
  - DBA/**
  - supabase/**
  - .github/**
related:
  - SUB-frontend
  - SUB-backend
  - SUB-ai
  - SUB-data
  - SUB-ops
  - SUB-security
---

# Projeto, arquitetura e documentação

Revisão pontual em 11/12/2026: DEC-SUPPORT-001 registra a solicitação de
confirmação do usuário no chat de suporte. Os botões usam mensagens do chat
existente, e o suporte permanece responsável por encerrar o chamado, conforme
esclarecido pelo usuário. O dossier de frontend descreve o contrato; sem
migration ou publicação.

## Responsabilidade

Integração do mapa de engenharia e governança documental. O produto descrito pela
fonte atende planejamento acadêmico da UnB: catálogo/currículos, histórico, progresso,
equivalências, planejamento e Darcy. `README.md` aponta `no-fluxo.crianex.com`; `AGENTS.md`
foi alinhado a essa referência documental nesta consolidação. Endereços documentados
não constituem verificação de disponibilidade ou versão pública nesta revisão.

## Arquitetura atual revisada

```mermaid
flowchart LR
  U[Estudante no navegador] --> F[frontend: SvelteKit / Svelte]
  F -->|JWT e API HTTP| B[backend: Express / TypeScript]
  F -->|Supabase client / RPC / RLS| S[Supabase: Auth / PostgreSQL]
  B -->|service role / usuário validado| S
  B -->|proxy de IA| A[mcp_agent: FastAPI / Darcy]
  A -->|consultas / pgvector| S
  A --> P[Maritaca / Gemini / serviços externos]
  B -->|geração TypeScript direta| P
  D[DBA: coleta / ingestão Python] --> S
  G[GitHub Actions / deploy_local.py] --> K[K3s: frontend nginx / backend / mcp-agent]
```

O diagrama representa contratos encontrados na fonte, não conectividade testada.
Detalhes de execução estão nos dossiers de área:

- `frontend/svelte.config.js` usa adapter-static com fallback `index.html`; a raiz
  `frontend/src/routes/+layout.ts` habilita SSR e o grupo protegido o desabilita.
  Hosting estático e configuração SSR de build/dev precisam ser distinguidos.
- `backend/src/index.ts` carrega `.env`, inicializa `SupabaseWrapper`, monta controllers
  e middlewares configurados em `backend/src/config/`. `backend/src/utils.ts`,
  `backend/src/utils/ia_acesso.ts` e controllers fazem autorização por rota.
- `mcp_agent/api_producao.py` expõe FastAPI e recomendação/busca semântica;
  `backend/src/services/chat/orquestrador_agent.ts` coordena os agentes do chat SDK.
  Os serviços de chat legados também permanecem no backend. Não reduzir a implementação atual a RAGFlow.
- `DBA/` reúne coleta/ingestão/parsers; SQL e exports têm datas/limites próprios.
- `.github/workflows/deploy.yml` aguarda CI elegível, publica o SHA do run e chama
  `scripts/deploy/verificar_rollout.py`; manual dispatch tem regra distinta.

O workspace `pnpm-workspace.yaml` inclui frontend/backend/DBA; `package.json` raiz
orquestra scripts por filtro. A inclusão de DBA no workspace não transforma seus
scripts Python em serviço web. READMEs descrevem setup, mas comandos de ingestão
e scraping podem acessar ou alterar serviços externos.

## Documentação: papéis e precedência

| Área | Papel | Limite |
|---|---|---|
| `docs/kb/` | Estado revisado, mapa de contratos, evidência, drift | Fonte e ambiente devem ser conferidos quando mudam |
| `docs/*.md` | Entradas Motor 2/chat/domínio/design e investigação | Entradas atuais roteiam contratos revisados; investigações têm data/escopo próprios |
| `docs/PROJECT_DOCUMENTATION.md` | Router de engenharia | Panorama antigo substituído; fonte LaTeX obsoleta retirada com proveniência Git |
| `documentacao/` + `mkdocs.yml` | Site acadêmico, requisitos, atas, testes | Histórico acadêmico não é estado atual de produção |
| READMEs locais | Setup e introdução por área | Revisados na limpeza; estado externo continua não verificado |
| `kubernetes_docs/` | Referências de infra e procedimentos | Algumas são da plataforma genérica, não do caminho NoFluxo atual |
| `plans/` | README atual; 29 originais retirados | Disposição e recuperação revision:path no ledger; sem instruções antigas na árvore ativa |
| `backend/docs/` + `supabase/migrations/` | Exports e SQL | Não provam aplicação nem schema remoto vigente |

O inventário usa arquivos rastreados; restos locais `no_fluxo_*`, caches, PDFs privados
e artefatos ignorados não definem o produto deste checkout. Recursos móveis de outra
branch não devem ser descritos como presentes aqui. A proposta campus 360 de outra
sessão não está rastreada neste snapshot; nenhuma capacidade 360 é promovida por memória.

## Estado dos planos

`docs/kb/_provenance/plan-disposition.csv` é a fonte de disposição por arquivo.
O README atual aponta a KB. Overview/master e os 27 planos de frente foram retirados
por solicitação explícita do usuário; continuam recuperáveis por revisão/caminho Git.
Disposições da revisão original são evidência histórica de implementação, não instruções
atuais nem aceite de cada checkbox. O manifesto verifica bytes/hashes e destino.
Não foram feitos testes de aceitação de todas as metas nem inspeção da branch mobile.

## Decisões e limites

`PROJECT_WIDE_DECISIONS.md` conserva regras humanas de publicação, segredos e KB.
Os dossiers não fabricam aprovação humana de escolhas encontradas no código.
Guias divergentes foram removidos ou reescritos. Condições reais como SSR de build,
projeção MATR, heurísticas, quotas/embeddings, limites de schema e incerteza externa
continuam descritas nos dossiers. `CLEANUP_AUDIT.md` registra a revisão adicional.

## Evidência e manutenção

Revisão inicial é de código/documentos/Git. Resultados dos checks KB e revisões
independentes ficam em `docs/kb/_provenance/reviews/FINAL_REVIEW.md`. Nenhuma chamada
de IA, ingestão, migration, deploy ou observação de produção foi executada para
consolidar os dossiers. Testes de aplicação citados nas áreas são inventariados, salvo
resultado explicitamente registrado como executado.

Ao alterar contratos, revise dono e consumidores, atualize o inventário se necessário,
execute `kb:check`, veja `kb:drift`, e só então atualize o snapshot depois da revisão
documental. A mudança de protocolo não cria autorização de publicação.

## Rechecagem antes da publicação

A branch foi atualizada para a main de origem `a667757b5c6432718840d6ee0b16939b3c04c83f` antes da PR.
O README mantém a apresentação/GIF/assets adicionados nessa main e recebeu links KB.
A imagem/link GitHub de Vinícius em `documentacao/index.md` acompanha a correção upstream.
Essas referências são documentação/configuração, sem verificação de disponibilidade pública.


## Plano de monitoramento e capacidade

Plano de 08/10 (documento local, fora do Git)
é a entrada de implementação para a intenção DEC-CAP-002. Inclui LaTeX standalone,
modelo de custo local, inventário agregado e registro de três revisões sequenciais
pelo mesmo agente; não há alegação de revisão independente ou teste da futura
implementação. A auditoria anterior permanece como evidência datada. Os artefatos
em `docs/capacity/` não são documentação pública MkDocs nem mudam comportamento.


## Skills compartilhadas e alinhamento de marca — 08/10/2026

O mantenedor pediu restabelecer os seis fluxos Motor 2. Entradas atuais estão em
`.claude/skills/motor2-*/SKILL.md`, com nomes preservados e instruções revistas:
sem payloads antigos, referências a fases congeladas, modelo imposto ou promessa
acadêmica. Os arquivos históricos `.claude/skills/motor2-*.md` continuam tombstones;
a retomada explícita usa novos caminhos e não reativa a orientação aposentada.

`.claude/settings.json` continua compartilhado, com comandos delimitados e sem
allow genérico `Bash`. `.gitignore` permite as seis pastas mantidas, conserva
configuração/estado pessoal local e protege `docs/privado/` e `output/private/`.
[Guia de marca](../../marca-e-posicionamento.md) e
conciliação (documento local, fora do Git) orientam
NoFluxo/by Crianex e expectativas de medição, sem transformar PDFs em implementação.


## Planejamento Nofluxo dos Estudos — 12/10/2026

Projeto documental responsável pelo [plano do Nofluxo dos Estudos](../../nofluxo-dos-estudos/PLANO.md). A KB de engenharia continua separada do conteúdo didático; o rascunho propõe IDs, versões, relações e exports determinísticos para navegar a biblioteca por IA. Escopo aceito: DEC-STUDY-001; contratos ainda abertos: OPEN-STUDY-001. Flutter, MathJax, MCP de autoria, admin web e RPG são trabalho futuro, sem comprovação de implementação.


### Rechecagem documental da base herdada em 12/10/2026

Reconciliação do snapshot herdado: revisados os diffs das versões de ações, dependências declaradas/lockfile e política/testes CORS; o domínio divulgado em `documentacao/index.md` foi alterado por 2d1ff5a69. O inventário daquela página tinha hash antigo e foi atualizado após conferir o delta. Não houve mudança nessas fontes nesta tarefa nem verificação de CI/deploy/produção.


### Contratos confirmados do app em 12/10/2026

DEC-STUDY-002 confirma respostas do mantenedor. Plano 0.3 começa com Cálculo 1/CGU, mantém contratos pendentes N01–N11 e liga o guia de conexão Appllama. Endpoint/setup do fornecedor e OpenAI foram lidos; ausência no config local e catálogo de ferramentas não prova indisponibilidade global. Nenhuma configuração de usuário foi alterada.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Dono dos novos documentos de arquitetura e revisão adversarial. Plano 0.4 liga a especificação consolidada de dados/MCP; quatro críticos fizeram três rodadas e fechamento das clarificações. Pareceres são revisão conceitual, sem código/SQL/benchmark e sem aceitação automática de fornecedor pelo mantenedor. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Dono do levantamento CGU/PREVISAO-CGU e CGU-CONTAGEM.json; 26 disciplinas, 473 folhas numeradas, método/proxies e auditoria aritmética independentes documentados. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

Registro canônico da implementação: plano 0.7, arquitetura 0.4, IMPLEMENTACAO-LOCAL.md, LOCAL-VERIFICACAO.json, STORAGE-METODOLOGIA.md e STORAGE-RESULTADOS.json. Migrations/helpers pertencem a SUB-data; source snapshot e inventário documental atualizados após revisão. Produto amplo continua parcial; relatórios separam material original/ensaio sintético e local/produção. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

Registro durável do benchmark editorial lexical e de embeddings locais/hosted executado sobre 110 documentos e 400 consultas. Método, hashes, perfis, métricas e limitações pertencem aos artefatos vinculados; vetores/recibos privados não entram no Git. Consultas foram elaboradas por autores e seus rótulos receberam revisão independente; o corpus cobre cinco tópicos e não constitui gold externo adjudicado por especialistas. Qrels e conclusões continuam condicionados ao universo efetivamente avaliado.

Esta etapa sucede as notas históricas de benchmark futuro/ausência de chamadas pagas apenas para o ensaio; não representa validação semântica, SQL hosted, deploy ou integração aluno/mobile/admin/MCP. Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

Registro durável da rodada Gemini-only: 110 documentos e 400 consultas no mesmo corpus/gold congelado de cinco tópicos; não houve ajuste de rótulos após resultados. Modelos 001/2 foram chamados; Voyage/Nano/Qwen anteriores entram apenas por cache. Fonte/tests e relatório receberam revisão independente; corpus restrito e qrels sem adjudicação humana especializada limitam conclusões.

Metadados/resultados públicos de engenharia são vinculados abaixo; vetores, credenciais e recibos privados ficam fora do Git. Estimativa de custo/reserva não é fatura. As etapas históricas permanecem identificáveis; esta rodada não é deploy, nova migration ou integração do produto/MCP, nem validação semântica de questões. Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Registro canônico atualizado: plano 0.10, arquitetura 0.7, DEC-STUDY-004 e OPEN-STUDY-001 N01–N13. Corrigida prescrição antiga de RRF default em favor da evidência existente. Prioridades de discussão não são decisões aceitas.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Plano0.11/arquitetura0.8 e DEC-STUDY-005 registram respostas aceitas. OPEN-STUDY-001 N01–N15 distingue o fechado de modelo/policy/quantidades/deficit20/especialidades ainda abertos.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Plano0.12/arquitetura0.9/DEC-STUDY-006 fecham cinco respostas; N01 resolvido, N02/N03 adiados, N04/N05 principais critérios quantitativos pendentes. Blueprint não prova implementação.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Plano0.13/arquitetura1.0/DEC-STUDY-007 e REVISAO-PRONTIDAO consolidam quatro auditorias independentes. Nova regra80%/10attempts substitui pendência quantitativa, e implementação local pode começar sem outras respostas de produto.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

DEC-STUDY-009 registra autorização explícita para executar storage→aluno→Flutter e revisão independente com regressões. Os resultados locais por estágio estão em [jornada](../../nofluxo-dos-estudos/JORNADA-LOCAL.md), [storage](../../nofluxo-dos-estudos/SHARED-ADOPTIONS-IMPLEMENTACAO.md) e [aluno](../../nofluxo-dos-estudos/ALUNO-BACKEND-LOCAL.md). Appnovo é `nofluxo_estudos/`, separado da pasta histórica no_fluxo_app. SUB-frontend possui o app;backend possui serviços/tests TS;data possui SQL/scripts/fixtures;ops possuiCI;security acompanha identidade/caches/chaves/telemetria. Simulado, comentários/admin/game/Telegram e índice Voyage continuam no plano. Claude real está pendente por instrução explícita, sem providerpago/hosted/push/merge.

## Fechamento da revisão Estudos —13/10/2026

DEC-STUDY-009 está verified-local para as três etapas autorizadas, com revisão independente concluída. Gate canônico backend127/11sem skips, bootstrap40, workflow11, Flutter47/analyzer0 e protocolo KB26 passaram. Planos anteriores são históricos; o registro de jornada e seus hashes são a referência atual desta fatia. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

Coordena DEC-STUDY-010/011, roteiro de cinco etapas e evidência consolidada. Plan0.20 atualiza implementação local, não promove publicação staged nem deploy. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


## Estudos — ativação local autorizada em14/10/2026

Autorização explícita do mantenedor resolveu o gate anterior.25batches rebased e aprovados por revisão Sol fresh foram publicados somente no Supabase enrolled local:3900questões/196teorias,4096adoções,284nós/196contratos,195folhas com20/1. Taxonomia28 conserva17anteriores; chave temporária exclusiva/shared_write revogada imediatamente, chave regular inalterada. Auditoria READ ONLY preservou fingerprint original e verificou25receipts/jobs local_review/API0. Preset CGU170/5h real passou smoke de Auth/seleção/CAS/clear/score/aprendizagem final. Claude API e vetores incrementais do novo material permanecem pendentes. Registro atual: [ativação e limites](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md); artefatos em `supabase/study-content/cgu-activation-20261014/`. Status bloqueados anteriores são história datada. Sem hosted/push/merge/deploy.


Verificação complementar desta ativação:198regressões backend/20suítes e30capture regressions passaram; iOS/Android executaram o preset normal170/5h com offline/revision/clear/ACK/finish/result, aprovados por crítico de stills/motion sem bloqueios. O captor Android agora confere starttime de PID e trata somente zombie correspondente como encerrado sem sinal. Builds main normais sem defines QA restaurados, bytes privados conhecidos ausentes. Artefatos/limites e runs rejeitados em [registro de ativação](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md).


### Estudos: indexação scoped, label e polish —14/10/2026

[Registro da execução e design](../../nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md): indexSubject autoriza chave/subject/head e preserva cache/budget;2.132novos vetores/cobertura4.292, metadata-only root title sem invalidar conteúdos, pesquisa Appllama real e UI Flutter com tokens web.202regressões backend passaram; gates nativos do polish no registro. Sem Claude real ou estado hosted. Owner/consumidores desta área revisados junto da mudança.


### Guia ilustrado dos fluxos Estudos —14/10/2026

[PDF e fonte LaTeX](../../nofluxo-dos-estudos/guia-fluxos/README.md) documentam acesso, estudo, revisão, offline, simulado, comentários, autoria/admin/MCP, manutenção da árvore e telemetria. Capturas reais locais com dados sintéticos, origem e recortes registrados; telas históricas qualificadas e recursos pendentes separados. Documento de apresentação da implementação, sem mudança de runtime nem promoção a produção. Fonte e consumidores desta área conferidos no guia.


### Estudos: segunda revisão visual e movimento — 14/10/2026

[Relatório e evidências](../../nofluxo-dos-estudos/DESIGN-MOVIMENTO-20261014.md) registram a pesquisa Appllama e o polish Flutter: títulos sem duplicação, composição por tokens web, feedback semântico e transições nativas. 77 testes Flutter, 34 regressões do captor e seis jornadas locais aprovadas; builds normais reinstalados com auditoria de bytes privados. Esta atualização do owner/consumidores trata apresentação e testes; contratos de dados, Auth, telemetria, aprendizado e provedores permanecem os documentados. Não comprova deploy ou performance física.


### Estudos: logo do website e guia LaTeX revisado —14/10/2026

[Guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md): PDF de 28 páginas, capturas da segunda revisão e quadros/vídeos de navegação. Wordmark do frontend aplicado a Login/Conta com fonte local e cores dos tokens;79 testes Flutter e 36 regressões de captura aprovados. Corrida ps/proc ao encerrar o recorder Android corrigida com rechecagem limitada e proteção contra PID reutilizado. Builds normais reinstalados. Mudança de marca/apresentação e documentação, sem alteração dos contratos de aprendizado, Auth, editorial ou telemetria. Owner/consumidores revisados nesta superfície.


Refinamento de marca no [guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md),14/10/2026: NOFLX sem UNB; acesso com “dos Estudos”, sem repetir NoFluxo. Sete testes afetados/analyzer e jornadas motion-r11 nas duas plataformas aprovados; PDF e capturas atualizados. Owner/consumidores conferidos; mudança de apresentação local, sem novos contratos de dados ou estado hosted.


[Crítica visual independente dos Estudos](../../nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md),14/10/2026: três subagentes, pesquisa live Appllama e confronto com fonte/capturas. Hierarquia, estados e identidade ainda precisam refinamento; direção proposta, sem alteração de runtime ou contrato. Owner/consumidores revisados; testes técnicos anteriores não encerram aceitação estética.

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança.

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: agrupamento na branch de design — 17/10/2026

DEC-STUDY-015 registra o pedido de organizar cursos por áreas; detalhes de filtros/cartões são escolhas de implementação. [README do app](../../../nofluxo_estudos/README.md#agrupamento-de-percursos-dec-study-015) documenta fonte do grupo, preferência por conta/aparelho, navegação, fixtures e limites de evidência. Frontend é o dono da implementação Flutter; security acompanha isolamento. Artefatos temporários de referência e capturas não afirmam disponibilidade real dos cursos sintéticos. Snapshot renovado somente para os caminhos revisados, mantendo drift prévio dos outros trabalhos do checkout.


### Estudos: piloto de Cálculo 1 — 17/10/2026

[Relatório do piloto](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md): leitura produtiva
restrita à ementa MAT0025; seis teorias e exatamente 30 questões do primeiro tópico
em `supabase/study-content/calculo1-unidade1-20261017/`. Verificações offline e revisão
independente executadas. Revisão 2 refez os mesmos 30 itens pelas quatro listas,
quatro imagens do teste e duas fotos da P1; guia geral v3.0 encaminha ao perfil
universitário, com prática deliberada, dificuldade matemática e adaptação ABCDE
explicitadas. Revisão 1 permanece histórica e não é retroaprovada. Sem escrita
em banco, indexação, API paga ou publicação. Scripts/pacote pertencem a data; consumidores
conferidos para parser/learner, leitor Flutter, fonte, segurança e operação.
Snapshot renovado só para os caminhos deste piloto; drift de trabalhos simultâneos
não é promovido a revisão ou aceitação.


### Estudos: unidade 1 de Cálculo 1 concluída — 18/10/2026

Atualiza o escopo do piloto acima: seis teorias e 180 questões (30 por tópico),
180 resoluções destinadas ao aluno e 720 refutações. [Relatório atual](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md).
Guias geral v3.1 e universitário exigem explicações completas. Revisão cega inicial
por tópico e releitura integral após correções têm hashes em `reviews/unit1/` do
pacote. Dois lotes offline encadeados respeitam o limite de 100 conteúdos (96+90).
Parser/learner/ACK e ausência de spoilers foram testados; leitor Flutter/MathJax
renderizado a 320/390 px, com contenção de fórmulas largas. Ementa deriva da consulta
readonly anterior. Sem nova consulta produtiva, SQL, importação, indexação, API paga
ou publicação. Data é dono; consumidores de parser, aluno, leitor, fonte, segurança
e operação foram conferidos. Snapshot só deste escopo; drift simultâneo permanece separado.


### Estudos: composição orientada ao estudo —14/10/2026

[Terceira revisão visual](../../nofluxo-dos-estudos/DESIGN-COMPOSICAO-20261014.md): arte original por tokens web, currículo antes de utilidades, teoria→prática→correção, progresso por IDs canônicos/release compatível, estados vazios e loading reconhecíveis. Owner/consumidores revisados; contratos de dados/Auth/ACK/domínio/analytics continuam os existentes. Evidência de simuladores e source/testes separada de publicação/produção; anterior406df2d21 publicada, revisão atual local. Gates e limites específicos no relatório/ledger.

### Estudos: guia visual edição 3 — 14/10/2026

[Guia PDF e LaTeX atuais](../../nofluxo-dos-estudos/guia-fluxos/README.md): somente a composição atual do Flutter, capturas nativas e quadros de navegação; administração/MCP por esquemas identificados. 28 páginas renderizadas e revisadas, fontes incorporadas e referências resolvidas. Owner e consumidores conferidos quanto à apresentação dos fluxos; esta edição não altera código, contratos, banco, permissões ou estado hosted. Evidências e limites em verification.json; checks do app reutilizados do ledger da composição atual.

### Estudos: provas anteriores e candidato editorial staged —14/10/2026

[Registro e pacote para revisão](../../nofluxo-dos-estudos/CGU-PROVAS-ANTERIORES-STAGED.md):35referências oficiais/gabaritos finais,57propostas (14revisões/43novas) em31tópicos, solves Sol e correções de redação/rating/família. Uma triagem heurística percorreu3.900questões; não se confunde com revisão semântica de todo o banco. Stage/preview/MCP local, chave restrita read/stage/official_import; estado publicado e budget preservados, Claude/API pendente. Owner e consumidores conferidos quanto aos contratos de fonte/família/objetivo, publicação, learning evidence e apresentação; nenhuma mudança runtime do app/backend ou hosted.


### Estudos: benchmark histórico e revisão integral staged — 14/10/2026

[Revisão integral e limites](../../nofluxo-dos-estudos/CGU-BENCHMARK-BANCO-STAGED.md): 46 âncoras oficiais verificadas, 3.900 decisões individuais com revisão final Sol, 3.763 propostas em 39 lotes staged/preview locais e 137 itens mantidos. 2.267 itens mudam enunciado ou alternativas; 94 propostas mudam só proveniência e preservam payload/evidência de aprendizagem. Rubrica por dimensão, objetivos e versões exatos; revisões conscientes das versões anteriores e histórico de rejeições explícitos. O painel intencional não demonstra frequência, holdout, calibração empírica ou fidelidade de prova completa. Banco publicado, budgets, receipts e heads preservados por auditoria READ ONLY; Claude/API pendente, sem hosted/push/deploy. O candidato anterior de 57 propostas permanece separado, com 14 sobreposições documentadas.

SUB-project mantém relatório, before/after por lote, mapas portáveis e inventário; source/tests, revisão editorial, staging real e produção ficam separados. Evidências byte a byte não reconstituem cronologia de cegamento.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): o owner SUB-project mantém a distinção entre a campanha histórica e a aceitação focada de 140 questões e 50 teorias, com 14 sobreposições reconciliadas. O índice congelado, os relatórios finais e o checklist preservam hashes e histórico; os bytes do candidato não são alterados pela documentação. Aprovação final, publicação local de 38 lotes, auditoria global das oito tabelas, preservação e invalidação seletiva de aprendizagem, modos pela API, dois simulados via API e cobertura Voyage estão verificados. A amostra não autoriza afirmar rechecagem de todo o banco; vínculos históricos fora dela permanecem provisórios e Claude continua pendente.

Aprendizagem nativa r2 passou no Android e no iOS, com duração de 110,156 s e 108,465 s, respectivamente; o simulado Android passou em 79,009 s. O simulado iOS também passou, em 77,731 s. As revisões independentes das capturas reais aprovaram o escopo observado das quatro jornadas, com limitações preservadas. A continuação fria Android passou com o checkpoint original; a continuação iOS r3 também passou, preservando o checkpoint original após falha de descoberta da VM, sem inventar pass do driver de prepare ou término explícito do processo original. O dossier principal distingue as provas das jornadas, das continuações com limites e da restauração normal. O parecer independente combinado concluiu 109 checks pass e zero bloqueios. As falhas iniciais e a recuperação permanecem históricas; fonte, testes, API, provider e observação nativa mantêm autoridades distintas.

As cópias duráveis de resultados, traces, capturas e pareceres ficam fora do candidato congelado, com inventário de raw SHA-256 e nomes de caso exato; logs de autenticação e env privados não foram copiados. A suíte posterior registra 125 testes Flutter e 29 testes host, com revisão independente combinada concluída: 109 checks pass e zero bloqueios. O resumo de cada dono e consumidor foi reconciliado nesta seção, preservando o conteúdo anterior. O inventário inclui somente documentos elegíveis já rastreados; `docs/kb/**` e arquivos de código não recebem linhas artificiais. As propostas LF do novo dossier e da cópia histórica congelada de `REVIEW-PROTOCOL.md` devem ter tamanho e hash recalculados depois do texto final, e o helper só as aplica quando ambos integrarem o conjunto rastreado. A revisão de fonte e as provas vinculadas estão reconciliadas; `kb:check`, `kb:snapshot` e inspeção do diff constituem o fechamento documental pelo responsável.

O fechamento documental conserva inventário LF com hashes do texto final, `kb:check`, snapshot e inspeção do diff. O guard de fronteiras Svelte foi tentado e ficou indisponível por script ausente; não houve alteração no cliente Svelte. O trabalho sujo herdado foi preservado, sem commit, push ou publicação hosted.


### Consolidação Estudos — 18/10/2026

A branch canônica privada passa a ser nofluxo-dos-estudos. Guias atuais usam design; dossiês e evidências históricas de ambas as fontes são conservados, com inventários conciliados. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

### Estudos: runtime produtivo e Cálculo 1 — 18/10/2026

DEC-STUDY-016 e [registro de execução](../../nofluxo-dos-estudos/CALCULO1-PRODUCAO.md):
24 migrations ensaiadas em PG15.8 e aplicadas por bundle com verify_chain full/ok,
role study_learner sem privilégios editoriais, RLS por usuário autenticado e
exclusão de dados de aluno no ciclo Auth. Runtime separado na porta3326, target
explícito studies-api e hostname autorizado; all mantém os três alvos anteriores.
Publicação universitária distingue revisão independente de campanha CGU e sela
seis tópicos/180 questões/seis teorias; guias exigem resoluções para o aluno.
33 verificações de serviço/banco isolado (60 respostas), seis negativas, sete HTTP
com mocks e 1.122 regressões backend passaram. Owner/consumidores revisados para
fonte, SQL, Auth, leitor/app e operação. Os186 conteúdos estão publicados; HTTPS público serve commit4f4f486d1,
27 checks reais de API/60 respostas e uma jornada iOS passaram. Exclusão dos dois
usuários sintéticos preservou o conteúdo. Build normal sem QA instalado/iniciado;
recibos e limites (comunidade/simulados ausentes, sem publicação em lojas) no registro.
Aceitação limitada ao core de estudo; fonte, ensaio e produção têm provas separadas. Drift simultâneo
fora deste escopo permanece preservado.


### Estudos: contexto e proposta na abertura do guia — 18/10/2026

DEC-STUDY-017: o [guia de fluxos](../../nofluxo-dos-estudos/guia-fluxos/README.md)
passa a explicar a reunião relatada pelo mantenedor com a diretora do Centro de
Tecnologia da UFRN, a continuidade do uso durante o semestre e a união com o app
CGU de Otavio. Duas páginas de abertura apresentam prática, explicações,
repetição espaçada e gamificação, além de gratuidade universitária e proposta
futura de R$ 5 por matéria/R$ 15 por concurso. Valores sem periodicidade definida;
sem cobrança implementada. A diretriz de marca registra essa proposta específica,
sem mudar a gratuidade do planejamento acadêmico. Estado final do guia passa a
reconhecer Cálculo 1/API em produção e preserva a origem local das capturas.
Revisão documental dos owners/consumidores; nenhum runtime, pagamento ou deploy
é alterado. Compilação, PDF renderizado e fontes editáveis no recibo da edição.


Reorganização do [guia de fluxos, edição 5](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026: Parte I reúne jornada, design, navegação e movimento do estudante;
Parte II fica ao final, com três páginas que explicam criação de percursos,
referências e guias de IA antes das operações administrativas A01–A07.
Edital oficial/retificações delimitam concursos, com provas identificadas para
calibrar a forma de cobrar; ementa e materiais fornecidos pelos estudantes
orientam cursos universitários. A explicação foi conferida nos guias geral e de
matemática: perfis distintos, resoluções/distratores, revisão cega e publicação
vinculada à versão. Documentação de processo, sem novo upload no app, geração
autônoma, autorização editorial ou runtime implementado. Owner/consumidores
conferidos; capturas e evidências de aplicação conservam seus escopos anteriores.


Expansão do [guia de fluxos, edição 6](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026 (DEC-STUDY-018): divulgação nas salas de Cálculo 1 apresenta o app e
o planejamento no site; gratuidade para parceiros, UnB como início pretendido,
pilotos em outros campi e negociação institucional após uso demonstrável.
A proposta de histórico acadêmico explica conferência de instituição/vínculo e
reaproveitamento dos dados na mesma conta do site, com revisão pelo estudante.
Importação existente não comprova autenticidade ou matrícula ativa; elegibilidade
integrada e contratos permanecem propostas. Owner/consumidores revisados: nenhuma
mudança de autenticação, upload, pagamento, runtime ou produção nesta edição.


Transferência complementar para `Documents/GitHub/NoFluxo`, 19/10/2026:
[registro](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Integrados
runtime/API produtiva e configuração do app dos commits originais 4f4f486d1/7613a2b46,
registro/evidências de Cálculo 1 e guia edição 6, incluindo DEC-STUDY-016–018.
As melhorias já presentes na branch privada e as histórias anteriores foram
preservadas. Owner/consumidores revistos para merge de fonte e documentação;
nenhuma credencial, banco, migration remota ou novo deploy nesta transferência.

## Segurança de comentários do Estudos — 19/10/2026

**Documentação.** Planos em `plans/` (ver acima; o plano-base recebeu uma nota de implementação informando a numeração 0027/0029 e as seções que o adendo v2 substitui, sem reescrever as tabelas de revisão). Textos operacionais: `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` (runbook, inclui contas demo), `store/LISTING.md` e páginas `estudos/regras`, `estudos/privacidade`, `estudos/suporte`; `nofluxo_estudos/README.md`. Prazo prometido de resposta: 24 horas; contato `contato@crianex.com` (conforme plano). O escopo cobre a Diretriz 1.2 da Apple e a política de UGC do Google Play.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Expansão de Cálculo 1 e preparação opcional — 19/10/2026

DEC-STUDY-019 aceita concluir o curso e publicar depois da revisão, usando as referências universitárias fornecidas e até US$50 na Anthropic. O desenho cobre 34 tópicos: os seis de Funções já publicados e 28 novos, com 30 questões e uma teoria por tópico (1.020 questões e 34 teorias ao final). Os quatro tópicos de pré-cálculo antecedem Funções e oferecem revisão, diagnóstico por tópico ou salto reversível. A preparação não é requisito bloqueante.

As referências e seus limites de leitura estão em `docs/nofluxo-dos-estudos/CALCULO1-REFERENCIAS-20261019.md`; o procedimento de publicação em `CALCULO1-CURSO-PUBLICACAO.md`, e a jornada sintética nativa em `PRECALCULO-JORNADA-20261019.md`, na mesma pasta. O perfil permanece `universidade-matematica-v1`: questões objetivas no aplicativo acompanhadas de resolução escrita; a plataforma não corrige a derivação discursiva do aluno. O pacote foi montado e o gate estrito de revisão independente passou para os 28 tópicos/840 questões novas em 19/10/2026; os 180 itens objetivos herdados permanecem inalterados. A revisão dos 28 mapeamentos e o ensaio local do pacote real foram concluídos; a publicação e a aceitação produtivas foram registradas separadamente na seção seguinte. Contagens pretendidas, testes de ferramentas e capturas sintéticas não comprovam aprovação de todo o material nem disponibilidade em produção. O pacote final, seus comprovantes e o recibo operacional devem registrar essa transição separadamente.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. A matéria publicada contém 34 tópicos, 1.020 questões e 34 teorias, com os 186 itens originais inalterados. A evidência distingue gate editorial, aplicação SQL, deploy, publicação, HTTP autenticado, jornadas nativas e limpeza. As resoluções ficam disponíveis após responder; refutações de distratores permanecem editoriais. O procedimento e os limites estão em `docs/nofluxo-dos-estudos/CALCULO1-CURSO-PUBLICACAO.md`.

## Exclusão de conta autoatendimento — 19/10/2026

**Documentação.** Planos em `plans/` (o plano-base recebeu uma nota de implementação datada, sem reescrever as tabelas de revisão; o adendo v2.1 vence). Textos operacionais: `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11 (ordem de produção, preflight, conta-sentinela e `transferir_autoria_editorial`, aviso de exclusão pelo Dashboard, script de `pg_cron` não aplicado, runbook único das contas demo) e a atualização do §8 (BLOCKER-PROD-STUDY-01 resolvido na fonte pela 0026/0027/0029, não em produção). Páginas `estudos/privacidade` e `estudos/suporte` e `store/LISTING.md` apontam para `/excluir-conta`; o texto final dessas páginas pertence ao plano de comentários (§8.5).

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos pendentes (só o mantenedor obtém): `JWT_EXPIRY` do projeto, retenção de backup/PITR, SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), termos dos provedores de IA e payload do `mcp_agent`, e-mail da conta-sentinela editorial, preflight de colunas suspeitas (plano §5.3). **Item aberto (bundle).** `supabase/prod-apply/` contém um bundle avulso, `study_chain_4fda74fbaabd.psql` (0001-0021, 0024-0026, 0028; **sem 0027 e sem 0029**), que **não deve ser aplicado**. Falta regenerar o bundle correto (`study_chain_f41da1264b9d.psql`, com 0027-0029) com `scripts/studies/build_prod_apply.py`, o que aguarda OK explícito do mantenedor; sem `--prune-stale` sem esse OK. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. 

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

DEC-STUDY-020 registra o pedido de expor a explicação de cada alternativa depois da resposta, em gaveta inferior separada da questão, com etapas, conceitos-chave e escrita animada. [Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md) registra implementação local, contrato de autoria e os limites de evidência. Ambos os guias instruem solução completa mais todas as refutações, com notação compatível com legado. A condição de mostrar primeiro foi atendida; o mantenedor aprovou o design e autorizou deploy após os checks. Nenhuma implantação produtiva nova é afirmada nesta atualização sem recibo operacional. Os owners de frontend/backend e os consumidores de dados, IA, segurança e operações foram revisados para esta superfície.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): após aprovação do design e checks, a projeção API de DEC-STUDY-020 foi implantada e verificada. Fonte da mudança `7acfca6`, sobre imagem produtiva anterior preservada; os recibos de overlay explicam por que o health não comprova um checkout integral de todo o backend. Documento incorpora seis capturas da prévia, revisão independente e evidência produtiva separada. Curso/release permanecem os anteriores. Os builds debug Flutter passaram, com distribuição em lojas e jornada nativa produtiva fora desta evidência. Nenhuma chamada paga, migration ou nova publicação de banco nesta fatia.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

DEC-STUDY-021 registra o recorte aceito do [Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): 30 questões para avaliar primeiro, somente soluções corretas por etapas/conceitos e nenhuma reestruturação das alternativas erradas. A revisão final releu as 30 a partir de um snapshot único; o primeiro ciclo com leitura/hash separados foi preservado e qualificado como histórico. Guias v3.3 e README distinguem seleção autoral, evidência de renderização e publicação posterior; curso inteiro, PDF e produção permanecem fora desta fatia.

Fechamento local: `evidence/verification.json` e `evidence/preservation-verification.json` no pacote registram 45 testes Dart, nove testes Python de preservação/vínculo, incluindo casos negativos, analyzer limpo, Black 25.11.0/Flake8 7.3.0 aprovados e preservação de todas as 120 refutações. Candidato `f0579d33…` e parecer final `aa0145d6…` permanecem vinculados; não houve leitura/escrita produtiva, chamada paga ou atualização do PDF.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

DEC-STUDY-022 registra a autorização posterior ao piloto: ampliar somente as resoluções corretas, revisar por subagentes, publicar após checks e fazer push para a branch no novo NoFluxo. O [pacote completo](../../../supabase/study-content/calculo1-step-solutions-20261019/README.md) e o registro abaixo distinguem conteúdo/revisão, renderização, ensaio SQL/API, implantação e produção. Os guias `autoria-v3.3` já expressam o escopo correto; o PDF de fluxos não foi alterado nesta ampliação.

Fonte/conteúdo local: 1.020 questões/34 tópicos/2.063 etapas/1.020 conceitos, 4.080 refutações e 30 textos do piloto preservados; revisão cruzada integral sem achados finais abertos. Passaram 1.035 testes Dart/analyzer, 14 Python, sete Node, 28 checks SQL, 48 builder e 50 API/TypeScript, com 65 integrações antigas ignoradas explicitadas. Renderização estática integral e ensaios reais isolados passaram; não é jornada nativa nem produção. US$0 de API nesta rodada. Snapshot/inventário são renovados apenas para os caminhos revisados desta mudança, conservando drift e defeitos de metadados herdados; não equivalem a deploy.

[Registro, recibos e limites](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


#### Execução produtiva das resoluções corretas — 19/10/2026

A atualização posterior à fonte local foi implantada pela imagem imutável
`sha256:d9e8b3894a97c8a5278f570812b3a608f29c868627435405209514a8ddfde46d`,
fonte `855a221cc19deaf76ecb5b73af2eb253da7c4549`, preservando configuração fora da
imagem e comentários/moderação. Migration 0030, prepare/dry-run com rollback,
revisão operacional, publicação da release `1bcb8345-4c45-5b65-8845-67f2f37d3e87`,
repetição idempotente e releitura têm recibos separados. O dry-run teve lock de 42,253 s
e a publicação 42,489 s; não há garantia de interrupção zero ou de duração máxima.
Os dez fingerprints produtivos eram de tabelas vazias; a preservação com histórico
não vazio foi exercitada separadamente no scratch.

O smoke autenticado passou 34 tópicos/1.020 questões públicas sem spoilers e 68 respostas
(34 corretas/34 erradas), cada uma com a resolução e quatro refutações exatas, além
de replay, recuperação, histórico e isolamento. A consulta usou `limit=100` para 68 registros, sem
travessia de múltiplas páginas nesta execução. Duas contas sintéticas
foram excluídas e a limpeza foi verificada. A amostra de feedback é de dois itens
por tópico; revisão matemática/mapeamento dos 1.020 e renderização estática integral
continuam evidências próprias. Nenhuma publicação em loja ou nova jornada nativa
autenticada produtiva foi realizada. DEC-STUDY-022 está `verified-production` para
API e conteúdo; os estados pendentes na seção anterior descrevem o checkpoint
de fonte anterior à execução.

[Recibos e limites finais](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


### Cálculo 1: carregamento e hashes canônicos em lote — 20/10/2026

Registro focado da correção de lentidão, sem novo DEC para uma alteração técnica. Revisão independente, suíte backend, equivalência PostgreSQL e builder foram aprovados antes da implantação. Migration 0031 e API f01 foram verificadas em produção; comparação pareada HTTP observou mediana 6.947,738→2.085,242 ms, 69,99% menor em três amostras. Downloads integrais/duas respostas/histórico multipágina/isolamento e limpeza passaram. Dossiers/inventário/snapshot renovam somente os caminhos revisados a partir do baseline c81; defeitos herdados continuam explícitos.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Revisão delimitada de carregamento dos Estudos — 02/11/2026

A [revisão de carregamento e retomada](../_provenance/LOADING_RECOVERY_20261102.md) cobre o cliente Flutter e seus consumidores SUB-security/SUB-backend/SUB-data/SUB-ops. É correção técnica, sem nova decisão de produto. Os bloqueios históricos do checker e do snapshot são registrados separadamente; não há promoção de teste local a deploy/publicação.


## Superfícies das respostas e rolagem da explicação — 02/11/2026

A correção de superfícies/rolagem dos Estudos é uma alteração técnica na branch local `codex/estudos-answer-reader`, construída sobre `9ead96282`. Preserva a entrega anterior de sessão/carregamento e não registra nova decisão de produto.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).


Preparação da entrega Estudos 1.0.3/build24 (02/11/2026): integra as correções de
carregamento/sessão e leitor/explicações com a base de primeiro acesso. Push e
submissão às lojas autorizados pelo mantenedor. Evidência de fonte/testes,
artefatos assinados e estados de loja são distintos; ver
[recibo delimitado](../_provenance/STORE_RELEASE_1_0_3_20261102.md).

Pós-voo 1.0.3/build24: Apple `WAITING_FOR_REVIEW` com liberação automática após
aprovação e Google production24/commit aceito, hash do bundle conferido.
Disponibilidade pública depende das lojas; [recibo](../../nofluxo-dos-estudos/store/release-receipt-20261102-1.0.3.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

Novo desenho de transcrição adapta conceitos do Avali v1/v2 e os submete a críticos independentes. Fonte implementada é um piloto local; não registrar como ingestão produtiva ou nova decisão de publicação. Evidências incluem falhas reais de página física, binding do revisor e recorte de legenda, com limites de generalização explícitos. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Dono documental conferido para o desenho e o runbook do fluxo completo. A fonte HTML foi lida como dados, sem executar JavaScript ou adotar suas tarefas como ordens. Inventário, testes, execução de um exemplo e limites de chamadas/publicação estão separados; não há nova decisão de publicação. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.

Revisão delimitada de DEC-STUDY-027: a decisão explícita do mantenedor mantém Claude
no fluxo de transcrição/resolução após os benchmarks. O índice, contrato e documento
de fluxo completo apontam para a mesma escolha, preservando evidências históricas,
experimentos opcionais, Voyage/Jev e limites de publicação/orçamento. O push
solicitado é da branch de trabalho; não representa merge ou implantação.

O [fluxo completo de transcrição](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md)
registra a continuação Claude sob o saldo original de US$20 e a persistência de
proveniência em fontes/rascunhos existentes. Preparador offline, rehearsal,
aplicação de banco, conteúdo publicado e deploy permanecem evidências separadas.
A rotina técnica não cria decisão nova de produto nem concede nova franquia de API.


## Concursos e estatísticas — revisão pontual 04/11/2026

DEC-STUDY-030 registra nomes curtos No app/Nas provas, estatísticas de uso agregado e ocorrência por concurso/prova, ordenação e atalhos unidade/questão. Nome Perito corrigido no banco com revisões/head preservados; a entrega funcional é local, com rollout bloqueado pela revisão automática de aprovação. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): O complemento de gráficos para DEC-STUDY-030 documenta anel, ranking, comparação por prova, mapa de calor e dispersão, com amostras mínimas e denominadores explícitos. Não introduz previsão de cobrança nem medição individual. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).


## Project Agave — alteração pontual de identidade (04/11/2026)

DEC-STUDY-031 renomeia somente o app de estudos e suas referências visíveis,
preservando design tokens, fontes, ícone, navegação e identidade de instalação.
Nome em Android/iOS, wordmark, consentimento, suporte/regras/privacidade e
materiais das lojas foram alinhados na fonte. IDs OAuth, banco local, chaves de
autenticação e a conta compartilhada não mudam. A seleção de IPA valida um único
artefato independentemente do nome do arquivo, mantendo os guards existentes.
[Escopo, testes e limites](../../nofluxo-dos-estudos/PROJECT-AGAVE.md). Versão
1.0.6/build27 preparada localmente; nenhuma nova submissão/implantação nesta fatia.
Esta revisão não renova o restante do dossier.
