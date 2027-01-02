---
id: SUB-backend
title: Backend API, Motor 2 e portas de entrada do Darcy
aliases:
  - motor2
  - API endpoints
  - formatura
  - modulo livre
watches:
  - nofluxo_estudos/**
  - docs/nofluxo-dos-estudos/**
  - docs/marca-e-posicionamento.md
  - .claude/skills/motor2-backend-test/**
  - .claude/skills/motor2-integration-test/**
  - .claude/skills/motor2-code-review/**
  - mcp_agent/**
  - supabase/**
related:
  - SUB-frontend
  - SUB-ai
  - SUB-data
  - SUB-security
  - SUB-ops
owns:
  - backend/**
status: source-reviewed
last_verified: 2026-10-08
---

# Backend API, Motor 2 e portas de entrada do Darcy

Scoped Studies theory review (2026-11-04): the existing learner topic-download
contract exposes adopted theory `summary`/`body_markdown` through `teaches`
alignments alongside questions assessed by the same immutable topic. The theory
publication flow adds content and a new curriculum release without changing
this API contract or question payloads. Private Claude review/provenance records
remain outside the learner response. Source and deployment verification remain
separate from content publication receipts.

Esta página descreve o código do checkout revisado em 07/10/2026. `source-reviewed` significa leitura de implementação e inventário dos testes; não significa execução dos testes, confirmação das migrations no banco, observação do serviço publicado ou aceitação do comportamento da IA. Nenhum endpoint externo, banco de produção ou provedor pago foi chamado nesta revisão. O estado de deployment e a configuração efetiva de ambiente são **UNKNOWN**.

## Papel e inicialização

O backend vivo é `backend/`, uma API Express 4 em TypeScript. [package.json](../../../backend/package.json) declara build com `tsc`, execução de `dist/index.js`, desenvolvimento com Nodemon, Jest/ts-jest e exportação de schema com `tsx`. O [README](../../../backend/README.md) orienta Node 20; a declaração de uma dependência ou script não comprova a versão/runtime do serviço publicado.

[src/index.ts](../../../backend/src/index.ts) carrega `backend/.env` antes dos serviços, inicializa `SupabaseWrapper`, cria sete controllers e registra seus `Pair<RequestType, callback>` como `/{controller.name}/{route_name}`. Não há prefixo `/api` nesse router. Proxy/Ingress pode aplicar outro caminho externamente. A porta vem de `PORT`, com fallback `3000`.

[SupabaseWrapper.init](../../../backend/src/supabase_wrapper.ts) exige `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`. Esse cliente privilegiado pode contornar RLS: a autorização explícita no handler é parte essencial da proteção das operações pessoais. O código não usa `SUPABASE_KEY` para inicializar o cliente, embora o bootstrap ainda registre a presença desse nome antigo.

## Inventário de rotas registradas

Todos os caminhos abaixo são locais ao Express. A coluna de acesso descreve verificações existentes no handler, além dos limitadores globais; não constitui prova da política de Ingress ou RLS aplicada no ambiente.

| Método e caminho | Comportamento atual | Acesso no handler / fonte |
|---|---|---|
| `GET /` | Status, timestamp e versão literal `1.0.0` | Público; `src/index.ts` |
| `GET /health` | Liveness e `GIT_SHA` ou `null` | Público; não consulta o banco |
| `GET /ready` | Readiness com consulta curta ao Supabase | Público; `createReadyHandler` |
| `GET /cursos/all-cursos` | Catálogo de cursos enriquecido com créditos obrigatórios de `creditos_por_curso` | Público; [CursosController](../../../backend/src/controllers/cursos_controller.ts) |
| `GET /materias/materias-name-by-code` | Consulta matérias por `codes` do **body**, mesmo sendo GET | Público; [MateriasController](../../../backend/src/controllers/materias_controller.ts) |
| `POST /materias/materias-from-codigos` | Consulta por códigos e projeta `nivel` relativo a `id_curso` | Público; `MateriasController` |
| `POST /users/register-user-with-google` | Cria perfil ligado ao token | Supabase Auth; [criarUsuario](../../../backend/src/controllers/users_controller.ts) |
| `POST /users/registrar-user-with-email` | Mesmo fluxo de criação; conserva o nome `registrar` | Supabase Auth; `criarUsuario` |
| `GET /users/get-user-by-email` | Retorna perfil com `dados_users`, apenas para email igual ao token | Supabase Auth + comparação de email |
| `GET /fluxograma/fluxograma` | Busca pública de curso por nome e monta currículo, pré-requisitos e equivalências | Público; [FluxogramaController](../../../backend/src/controllers/fluxograma_controller.ts) |
| `POST /fluxograma/casar_disciplinas` | Recebe JSON já extraído, casa disciplinas/histórico e equivalências | Sem login no handler; `FluxogramaController` |
| `POST /fluxograma/integralizacao` | Compara CH fornecida com exigências da matriz | Público; `calcularIntegralizacao` |
| `POST /fluxograma/upload-dados-fluxograma` | Insere `fluxograma_atual`, `id_user` e `semestre_atual` em `dados_users` | Token + `User-ID`; `Utils.checkAuthorization` |
| `DELETE /fluxograma/delete-fluxograma` | Remove a linha de `dados_users` do aluno | Token + `User-ID`; não apenas o campo de fluxograma |
| `POST /planejamento/gerar-plano` | Monta dados, executa Motor 2 v2 e resolve nomes de MATR; devolve também `periodoLetivo` (`RespostaGerarPlano`) | Token + `User-ID`; [PlanejamentoController](../../../backend/src/controllers/PlanejamentoController.ts) |
| `GET /planejamento/periodo-letivo` | `{ periodo, proximo, emAulas, fonte, dataInicio, dataFim, periodoOferta, ofertaEstimada, fase, origemFase, janelas, janelasProximo }` do calendário acadêmico (`PeriodoLetivoResumo`; fase/janelas de `calendario_academico_eventos`) | Pública (sem token; só período/datas do calendário, usada por visitantes em /disciplinas e /fluxogramas); sem IA |
| `POST /planejamento/chat` | Chat com tools e contexto de plano | Login IA + token/`User-ID`; cota exceto comando direto |
| `POST /planejamento/modulo-livre-sugestoes` | Lista estruturada por tema, fora da matriz, com oferta ativa e filtragem de histórico | Token + `User-ID`; sem reserva de cota IA |
| `GET /planejamento/preferencias-grade-listar` | Lista código, turnos e docente em `preferencias_grade` para o aluno | Token + `User-ID`; sem IA |
| `POST /planejamento/preferencias-grade-salvar` | Upsert de preferência por aluno/código | Token + `User-ID`; sem IA |
| `POST /planejamento/preferencias-grade-remover` | Remove preferência pelo aluno/código | Token + `User-ID`; sem IA |
| `POST /assistente/analyze` | Ranking via RAGFlow | Login IA + reserva de cota; [AssistenteController](../../../backend/src/controllers/assistente_controller.ts) |
| `POST /assistente/chat` | Chat com Tool Registry compartilhado e contexto sob demanda | Login IA + cota exceto comando direto |
| `GET /assistente/cota` | Estado da cota sem consumir pergunta | Login IA |
| `GET /assistente/health` | `healthy`, `degraded` ou `down`, com ping real do Sabiá | Público; não expõe quais provedores estão configurados |
| `POST /assistente/analyze-sabia` | Ranking/disciplinas via serviço Python | Login IA + reserva de cota |
| `POST /assistente/analyze-sabia-stream` | Mesmo domínio por SSE | Login IA + cota antes de enviar headers SSE |
| `GET /assistente/turmas-by-codigo` | Até 50 turmas do código, ordenadas por período decrescente; sem filtro por período ativo | Público; `AssistenteController` |
| `GET /assistente/prerequisitos-by-codigo` | Pré-requisitos da matéria | Público; `AssistenteController` |
| `POST /chat/send` | Orquestrador SDK com histórico persistido no Supabase | Login IA + cota; [ChatController](../../../backend/src/controllers/chat_controller.ts) |

Não há controller registrado para tickets, exportação de schema via HTTP, upload multipart de PDF ou dashboard administrativo. A exportação de schema é um script. O upload de fluxograma recebe JSON e faz `insert`, não parseia PDF nem faz `upsert`. Tickets/recursos de admin que usem Supabase diretamente devem ser documentados nas áreas que os implementam.

## Autorização e limites

[Utils.getAuthenticatedUser](../../../backend/src/utils.ts) valida o token com `supabase.auth.getUser`. `Utils.checkAuthorization` adicionalmente exige `User-ID`, busca `users.id_user` e compara o email do perfil com o do token. O bypass `X-Dev-Impersonate` depende de `NODE_ENV !== production` **e** `ALLOW_DEV_IMPERSONATE=true`, e valida o par email/ID. Não é habilitado apenas pela ausência de `NODE_ENV`.

`criarUsuario` deriva email e `auth_id` do token; procura por `auth_id` e, para legado, email, devolvendo conflito para duplicata e SQLSTATE `23505`. `get-user-by-email` recusa email diferente com 403. As rotas de IA usam [exigirLoginIA](../../../backend/src/utils/ia_acesso.ts), cuja falha é 401 `LOGIN_NECESSARIO`.

O bootstrap aplica Helmet, [buildCorsOptions](../../../backend/src/config/cors.ts), [applyRateLimits](../../../backend/src/config/rate_limit.ts) e [applyBodyParsers](../../../backend/src/config/body_limit.ts) antes das rotas. CORS inclui o domínio do app `https://no-fluxo.crianex.com`, domínios de vitrine/legado, localhost/127.0.0.1 e acréscimos de `ALLOWED_ORIGINS`; a variável acrescenta origens. Requests sem `Origin` são permitidos, e CORS não substitui autorização.

`TRUST_PROXY` resolve para um número de proxies, padrão 1. O limite global padrão é 120 requisições por IP/minuto; `/` e `/health` são as únicas exceções, portanto `/ready` também passa pelo limiter global. Seis rotas pagas de pergunta têm limite adicional padrão 20/IP/minuto: os três analyze, os dois chats legados e `/chat/send`. Ambos os limites são configuráveis por env.

O corpo global aceita até 1 MB. Overrides: 5 MB para casar disciplinas e upload de fluxograma; 2 MB para gerar plano e chat do planejamento. Corpo grande devolve 413; JSON inválido, 400. Os analyze limitam `materia` a 300 caracteres (`MAX_MATERIA_CHARS`).

## Sugestões de módulo livre e preferências de grade

As quatro rotas adicionais de `PlanejamentoController` usam `Utils.checkAuthorization` e exigem `User-ID`, vinculando operações ao aluno autenticado. `modulo-livre-sugestoes` exige `tema` string com pelo menos dois caracteres após trim; não tem teto específico de tamanho além do body parser global. `identificarAluno` resolve email de `users` e matriz curricular da entrada mais recente em `historicos_usuarios`, sem aceitar essa matriz do body. Sem matriz, responde 404.

O handler chama `sugerirModuloLivre([tema], true, email, curriculoCompleto)` em [modulo_livre_actuator.ts](../../../backend/src/services/chat/actuators/modulo_livre_actuator.ts). O atuador busca semanticamente, exclui códigos da matriz (obrigatórios e optativos), filtra oferta ativa e histórico quando há email, e devolve matérias/aviso. Falha sinalizada por `r.erro` vira HTTP 200 com lista vazia e `aviso`; exceção vira 500. `SabiaService.buscarMaterias` chama `/buscar-materias` no Python, podendo produzir embeddings Gemini: deduplica termos, trunca cada termo a 80 caracteres, limita o conjunto a quatro e aplica timeout de 15s. Aqui o controller envia apenas um termo, portanto há no máximo um termo semanticamente pesquisado por chamada. Limites de termo/timeout não eliminam gasto com embeddings.

`modulo-livre-sugestoes` não chama `reservarPerguntaIA`, não verifica `tetoGlobalAtingido` e não está em `ROTAS_IA_PAGA`; passa pelo limiter global por IP, sem o limiter adicional de perguntas pagas. Também não abre `executarComContextoIA` no handler, portanto a busca direta não propaga explicitamente `user_id`/`pergunta_id` como os chats fazem. Não presumir cota diária, teto global nem rastreabilidade por aluno para essa chamada de embeddings.

`preferencias-grade-listar` consulta `preferencias_grade` com `id_user`. Salvar exige `codigo` string não vazio, normaliza-o para uppercase, normaliza turnos apenas M/T/N sem duplicatas (`normalizarTurnos`), trata docente vazio como `null` e faz upsert com conflito `id_user,codigo_materia` e `updated_at`. Remover exige o mesmo código e faz delete pelos dois campos. Salvar/remover devolvem `{ ok: true }`; nenhum desses três handlers chama IA ou consome cota. A preferência salva é dado de entrada para consumidores da grade, não comprovação de que o motor conseguiu satisfazê-la.

## Motor 2: montagem, algoritmo e resultado

O endpoint `gerar-plano` chama `parseBody`, `montarDadosPlano`, [gerarPlanoCompletov2](../../../backend/src/services/plano_formatura.service.ts) e `resolverNomesSemestreAtual`. O contrato tipado fica em [types/planejamento.ts](../../../backend/src/types/planejamento.ts), incluindo preferências, restrições, CH por natureza, disciplinas concretas e slots genéricos.

`parseBody` aceita algumas aliases snake_case para currículo, códigos concluídos, período e preferências. Valida currículo, array de strings, período >= 1 e preferências com `limiteCreditos`, `objetivo` (`velocidade`/`equilibrado`) e `trabalha`. Códigos de restrições são normalizados. **No caminho v2 atual**, a função exige `completedCodes` e aceita `materiasFaltantes`, mas `montarDadosPlano` não usa esses campos para substituir o banco/histórico. O comentário de entrada que anuncia pular o lookup com `materiasFaltantes` descreve um contrato antigo, não o endpoint atual.

`montarDadosPlano` lê `dados_users` por ID autenticado, resolve `matrizes` por `curriculo_completo` exato ou primeiro resultado ordenado por prefixo, lê matérias da matriz, pré-requisitos, co-requisitos e equivalências. Equivalências são filtradas por curso (geral ou mesmo curso), sem seleção de currículo/vigência nessa consulta. Preferências/restrições salvas complementam o body. A obrigatoriedade nesse mapeamento vem de `tipo_natureza === 0`; CH ausente usa 60h.

Oferta é consultada em `turmas` para um único período: o de referência devolvido por `obterPeriodoLetivo` ([periodo_letivo.service.ts](../../../backend/src/services/periodo_letivo.service.ts), ver seção de 20/12/2026). Em férias (`emAulas=false`), se nenhuma turma da matriz foi publicada para o período de referência, usa a oferta do período anterior como estimativa. `construirSubstitutosPorCodigo` e `expandirOfertaComEquivalencias` consideram oferta de códigos substitutos. Optativas pedidas via chat que estejam fora da matriz são injetadas com `injetarOptativasAdicionadas`.

Matérias sem dificuldade passam por [DificuldadeAgenteService.avaliarESalvarDificuldades](../../../backend/src/services/dificuldade_agente.service.ts): o serviço combina avaliações/histórico, pode consultar LLM e grava estimativa, motivo, data e fonte em `materias`. A classificação usa a Claude (`CLAUDE_MODELS.CLASSIFICACAO`, padrão `claude-haiku-5-5`, em [config/claude.ts](../../../backend/src/config/claude.ts)); sem `ANTHROPIC_API_KEY`, pula a avaliação. Erro nessa etapa é capturado e o plano continua. Assim, **gerar plano pode provocar gasto de IA e escrita em catálogo**, além das leituras. Essa classificação não consome pergunta diária e a rota não está em `ROTAS_IA_PAGA`; não há chamada a `reservarPerguntaIA` no handler `gerar-plano`.

O serviço do Motor 2 calcula o plano sem IO de rede/banco, embora escreva diagnósticos no console e use a data do sistema. `parseFluxograma` interpreta `dados_fluxograma`: APR/CUMP contam como concluídas e MATR compõe o semestre em curso. V2 trata MATR como cumprimento esperado para planejar semestres futuros e abate sua CH obrigatória/optativa. Isso é projeção de aprovação, não confirmação de integralização futura.

`expandirCumpridasComEquivalencias` faz uma expansão de passe único: código cumprido por equivalência não realimenta outra equivalência. As expressões E/OU são tratadas por [utils/expressao_logica.ts](../../../backend/src/utils/expressao_logica.ts). `buildReverseDependencyGraph`, `computeTransitiveDependents` e `calcularScore` calculam dependências e prioridade: +3 obrigatória, +2 por dependente direto, +1 transitivo, +2 atrasada; optativas podem ganhar +5 com oferta ou perder até 10 sem oferta. Esse score é heurística, não garantia de oferta/finalização.

`distribuirPorSemestres` aloca por prioridade, dependências, horas, dificuldade e restrições; tenta agrupar co-requisitos presentes no pool. Quando o grupo não cabe, o fallback explícito `SOLO` pode alocar a candidata sozinha: não há garantia universal de co-requisitos satisfeitos em toda saída. O greedy limita a 40 iterações; usa até 480h por semestre e orçamento heurístico de dificuldade 35, que priorização/primeira escolha podem ultrapassar. Há fallback para escolher a menor candidata mesmo quando nenhuma coube. `objetivo` e `trabalha` constam do contrato, mas não participam da seleção no caminho v2 revisado. `distribuirObrigatorias` separa estágio/TCC por nome e aplica posicionamento próprio. `distribuirSlots` reserva CH optativa/complementar sem inventar disciplinas concretas; a CH real é preservada em `_horasInternas` para evitar arredondamento horas→créditos→horas.

Cada coluna regular do plano traz `numeroSemestre` (21/12/2026, `numerarSemestresDoPlano`): `semestreAtual` mais a distância em semestres regulares entre o período mais recente do histórico (`periodoDoSemestreAtual`, a quem o "Período Letivo Atual" do SIGAA se refere) e o período da coluna; sem um dos dois, cai em `semestreAtual + indice + offsetSemestre`. Em férias depois da consolidação (8º em 2026.2, plano começando em 2027.1) a 1ª coluna é o 9º. Telas (`numeroDoSemestre` em `plano-impressao.ts`) e o resumo do agente leem esse campo; a conta por posição só cobre plano antigo. Limitação: PDF gerado em aulas sem nenhuma MATR ancora um semestre atrás (não há data do upload).

O início do plano é relativo ao período de referência (`calcularOffsetSemestre`): sem MATR começa nele; com MATR no período regular P, pula `max(0, ordem(P) − ordem(base) + 1)` semestres (MATR de período já encerrado não desloca; MATR no próximo semestre não duplica a coluna); MATR de verão não ocupa semestre regular; MATR sem período conta como do período corrente (offset 1). `adicionarEm` move optativa adicionada apenas para índice posterior ao escolhido inicialmente. Esse pós-processamento não reexecuta a validação de capacidade no destino: não documentar uma garantia universal de respeito a todos os limites/pré-requisitos após toda alteração.

`PlanoFormaturav2` retorna semestre em curso opcional, semestres futuros, `formaturaEstimada`, disciplinas/slots, CH restante após alocação e fotografia da integralização. Atenção: `distribuirObrigatorias` constrói `naoAlocadas` a partir do conjunto de estágio/TCC; não compara todo o pool regular contra a saída do greedy. Portanto `materiasNaoAlocadas` vazio, isoladamente, não comprova que todas as obrigatórias foram alocadas. Estas limitações são observações de código a reproduzir em testes, não bugs corrigidos por esta documentação.

## Três caminhos de chat/IA coexistem

1. `assistente/analyze` usa [RagflowService](../../../backend/src/services/ragflow.service.ts), cria sessão, pede análise e formata ranking. `assistente/analyze-sabia`/stream usam [SabiaService](../../../backend/src/services/sabia.service.ts) como ponte HTTP ao Python, por `SABIA_API_URL` (fallback localhost:8000). Configuração local, `isAvailable`, não prova saúde do upstream; o ping tem prazo de 2s e cache 30s. A ponte define timeout normal 360s, busca 15s e ociosidade de stream 120s. O SSE aborta upstream ao desconectar, e o tratamento de cota distingue saída antes/depois do primeiro evento.
2. `assistente/chat` e `planejamento/chat` usam [PlanejadorAgenteService](../../../backend/src/services/planejador_agente.service.ts), com até 5 iterações de tool calling e 20 mensagens de histórico enviadas pelo cliente. Desde 13/11/2026 o modelo é a Claude (`CLAUDE_MODELS.AGENTE`, padrão `claude-haiku-5-5`, trocável por `CLAUDE_MODEL_AGENTE`; qualidade e custo conferidos por `npm run ia:e2e` no backend), chamada pelo SDK oficial em [claude_chat.ts](../../../backend/src/services/llm/claude_chat.ts); cada chamada grava tokens de entrada e saída em `ai_usage_log` com o nome do modelo, que precisa ter linha em `ai_pricing`. As chamadas usam cache de prompt (fim das tools, fim das instruções e fim da conversa); por isso `prompt_tokens` guarda a entrada equivalente a preço cheio (gravação a 1,25×, leitura a 0,1×, em [claude_usage.ts](../../../backend/src/services/llm/claude_usage.ts)) e `total_tokens` os tokens reais, de modo que o custo do dashboard fecha com a cobrança sem mudança de schema. [createDefaultRegistry](../../../backend/src/services/agente/tools/index.ts) registra atualmente 14 tools de informações/turmas/busca/listagem de optativas/local/opiniões, histórico/status, consulta/simulação/ajuste de carga/movimentação e adição de optativa. `ToolRegistry.toolsFor` e `execute` restringem tools dependentes de plano pelo contexto.

   Optativas pela matriz do aluno (desde 17/11/2026; plano em `plans/2026-11-17_darcy-optativas-da-matriz.md`): [matriz_optativas.ts](../../../backend/src/services/agente/matriz_optativas.ts) dá às tools a matriz do aluno, vinda de `ctx.materias` (com `tipo_natureza`, fluxograma, `codigosComOferta` e equivalências) quando há plano, ou, sem plano, do `historicos_usuarios` mais recente achado pelo e-mail do login (`ctx.emailAluno`, preenchido por `/assistente/chat`; nunca do body). `buscar_materias_unb` separa o resultado da busca semântica em `optativas_do_curso` (com `tem_turma_no_periodo`, `carga_horaria` e `equivale_a` quando o código substitui uma optativa da matriz; completa com optativas da matriz cujo nome contém o termo), `outras_disciplinas_modulo_livre` e `nao_recomendaveis` (concluída, em curso, obrigatória, já adicionada ao plano); sem matriz devolve `matriz_considerada: false` com aviso. `listar_optativas_do_curso` (genérica) lista as optativas pendentes da matriz, com oferta primeiro, filtro por texto e limite (30, teto 60), ou `sem_matriz`. A regra 17 do prompt com plano e a regra 11 do prompt sem plano mandam usar essas listas e nunca dizer que o sistema não sabe as optativas. `resolveIdMatriz`, `optativasDaMatriz` e `cumpridasDoAluno` são compartilhadas com o `optativas_actuator` do orquestrador. Testes: `optativas-matriz.test.ts`; `ia:e2e` com `IA_E2E_ALUNO_EMAIL` roda os casos `optativas-tema-matriz` e `optativas-sem-tema`. `/turmas COD` consulta o banco sem LLM e sem consumo de cota/log IA, embora o handler confira disponibilidade do serviço antes de executar.
3. `chat/send` usa `@openai/agents`, [createOrquestradorAgent](../../../backend/src/services/chat/orquestrador_agent.ts) e [SupabaseSession](../../../backend/src/services/chat/supabase_session.ts). O ID da sessão vem de `auth.users.id`, nunca do body. Uma sessão contínua por aluno persiste em `chat_sessions`/`chat_items`; o cliente manda só a nova mensagem. `getItems` ordena por `created_at` e `id` (itens do mesmo turno têm o mesmo `created_at`). Sem limite, devolve só os últimos `maxTurnos` turnos (10 no `ChatController`), cortando no começo de um turno. `createDarcyAgent` permanece como referência da fase 1 e não é a entrada de `chat/send`.

O orquestrador usa agentes como tools: integralização e optativas sempre; grade por horário livre e módulo livre apenas quando contexto montador + currículo + máscara/período estão disponíveis. [integralizacao_actuator](../../../backend/src/services/chat/actuators/integralizacao_actuator.ts) tem revisor numérico; [grade_actuator](../../../backend/src/services/chat/actuators/grade_actuator.ts) verifica códigos da tag contra candidatos filtrados. Os wrappers reexecutam uma vez em caso de reprovação e depois devolvem resposta de escalonamento. [runSubAgente](../../../backend/src/services/chat/sub_run.ts) soma uso dos sub-runs ao pai mesmo quando o guardrail lança. O revisor da grade atua na saída daquele atuador; o orquestrador não possui esse mesmo outputGuardrail global. As instruções de escopo e revisão não provam eficácia do modelo em todas as perguntas.

Antes do agente, os três chats (`chat/send`, `/assistente/chat`, `/planejamento/chat`) passam pelo filtro de escopo (explicação completa em [darcy-filtro-de-escopo.md](../../darcy-filtro-de-escopo.md); fonte em [escopo_gate.ts](../../../backend/src/services/chat/escopo_gate.ts): depois da reserva de cota, `avaliarEscopo` manda só a mensagem nova (até 1.000 caracteres) e a última resposta do assistente (até 400) à Claude por `chamarClaudeTexto` ([claude_chat.ts](../../../backend/src/services/llm/claude_chat.ts)), modelo `CLAUDE_MODELS.FILTRO_ESCOPO` (`claude-haiku-5-5` por padrão; `CLAUDE_MODEL_FILTRO_ESCOPO` troca), com esforço baixo, `max_tokens` 16 e timeout de 8 s sem retentativa, e lê `0` (dentro) ou `1` (fora). Sem `ANTHROPIC_API_KEY` o filtro fica desligado. Até 19/11/2026 o filtro usava a Maritaca (`s5-free`), descontinuada (#430). A consolidação de memória do chat (`memoria_aluno.ts`, endpoint `chat-memoria`) também usa a Claude (`CLAUDE_MODELS.CLASSIFICACAO`) desde então. Textos de botão e continuações curtas (`classificarLocal`, o mesmo do job de temas) e comandos diretos sem LLM não chamam o filtro. Fora do escopo: HTTP 200 com `RESPOSTA_FORA_DE_ESCOPO` e `foraDeEscopo: true`, a pergunta conta na cota, e o uso do filtro é logado no endpoint da rota (o job de temas continua vendo a pergunta). Dentro: o uso do filtro soma na mesma linha de log do agente. Erro do provedor (inclusive limite, sem créditos e timeout) ou resposta ilegível deixam a pergunta seguir (fail-open); `DARCY_FILTRO_ESCOPO=false` desliga sem deploy. O guardrail de escopo nas instruções do orquestrador continua como segunda barreira e usa o mesmo texto de recusa. Testes: `escopo-gate.test.ts` e o bloco "filtro de escopo" de `darcy-login-cota.test.ts`; nenhuma medição de precisão do filtro com perguntas reais foi feita.

Modelos Node ficam em [config/claude.ts](../../../backend/src/config/claude.ts): `claude-haiku-5-5` por padrão para agente, classificação e filtro de escopo (`CLAUDE_MODEL_AGENTE`, `CLAUDE_MODEL_CLASSIFICACAO`, `CLAUDE_MODEL_FILTRO_ESCOPO`). `config/maritaca.ts` saiu em 19/11/2026 (#430); `maritaca_errors.ts` fica pelo nome histórico do detector de falta de crédito. A KB registra os valores do código, não verifica o catálogo atual do provedor.

### Darcy no planejador: contrato, fatos e formato — 24/11/2026

Mudanças locais do plano [`2026-11-23_darcy-respostas-diretas.md`](../../../plans/2026-11-23_darcy-respostas-diretas.md) (branch `correcao_darcyAI`, sem deploy).

- **Contrato do resultado das tools** (comentário de [tool_registry.ts](../../../backend/src/services/agente/tool_registry.ts), regra 7 do prompt):
  - `erro` = falha do sistema;
  - `erro_de_uso` = argumento inválido do modelo;
  - `situacao` + `mensagem` = resultado de negócio (`materia_inexistente`, `sem_turmas`, `fora_do_plano`, `fora_do_curriculo`, `ja_concluida`, `em_curso`, `obrigatoria`, `ja_adicionada`, `nao_adicionada`, `requer_plano`, `sem_cadastro`).

  `classificarResultadoTool` conta `erro`/`erro_de_uso` como erro e `situacao` como vazio. **A série `erro` de `ai_tool_calls` muda de significado a partir do deploy**: antes, "matéria sem turma" era erro (~63% de `consultar_turmas_materia`). As buscas em `materias` usam `maybeSingle` e separam falha de linha ausente.
- **`mover_materia`** recusa matéria concluída ou em curso (`parseFluxograma`). Antes aceitava qualquer código da matriz e o modelo confirmava o adiamento.
- **Fatos entre turnos** ([fatos.ts](../../../backend/src/services/agente/fatos.ts)):
  - o loop devolve `fatos`, um resumo compacto por tool (itens de matéria só com código, nome, `tem_turma_no_periodo`, situação; 900 caracteres por tool, 2.500 no total, corte marcado);
  - os dois controllers devolvem e validam `fatos` (só em mensagem do assistente, via `mensagemDoCliente`);
  - as stores do frontend guardam e reenviam;
  - no turno seguinte, os fatos voltam colados ao texto da resposta anterior (regra 10 do prompt).

  Corrige a "autocorreção" falsa ("não tinha consultado o sistema"). Os fatos vêm do cliente: são dado, nunca system.
- **Nome no chip do código (29/11/2026, local):** o prompt continua mandando citar só o código (regra 4), e o chip do chat mostra o nome. Antes só o chat do Plano de Formatura tinha um mapa código → nome (matriz e plano); em `/assistente`, no Montador e para módulo livre o chip mostrava só o código.
  - [nomes_materias.ts](../../../backend/src/services/chat/nomes_materias.ts): `nomesDasMaterias(reply)` acha os códigos no padrão do chip (até 40) e busca os nomes em `materias` numa consulta só; erro de banco devolve `{}`;
  - `/assistente/chat`, `/planejamento/chat` e `/chat/send` devolvem `nomes` junto com `reply` (a recusa do filtro de escopo não consulta);
  - no frontend ([nomes-materias.ts](../../../frontend/src/lib/utils/nomes-materias.ts)), as stores guardam `nomes` na mensagem da Darcy, o `ChatPanel` junta ao mapa da tela (o da tela vence) e os serviços tiram `nomes` do histórico reenviado;
  - o chip mostra o nome com o código ao lado. Os atuadores de optativas e módulo livre do Montador pedem "código e nome" no texto (e o histórico precisa dos nomes), então `semNomeRepetido` tira, só na exibição, o nome do catálogo que o modelo repetiu ao lado do código (`CÓDIGO - Nome`, `**CÓDIGO - Nome**`, `**CÓDIGO**: Nome`, `**CÓDIGO** (Nome)`, `(Nome, com turma)` vira `(com turma)`, `Nome (CÓDIGO)`; nome encurtado pelo modelo conta se 3/4 das palavras estão no nome do catálogo), sem mexer em `[BOTAO|...]`, `[TURMA|...]` e `[MONTAR_GRADE|...]`; texto que não bate com o nome fica;
  - testes: `tests-ts/nomes-materias.test.ts`, bloco "nomes das matérias citadas na resposta" de `darcy-login-cota.test.ts` (`/assistente/chat` e `/chat/send`; `/planejamento/chat` sem teste de rota, porque o caminho de sucesso exige montar o contexto do banco) e `frontend/src/lib/utils/nomes-materias.test.ts`.
- **Pré-requisitos e nome:**
  - `consultar_informacoes_materia` traz `pre_requisitos` (expressão legível, nomes, status do aluno e `aluno_cumpre`), via [prerequisitos.ts](../../../backend/src/services/agente/prerequisitos.ts);
  - as tools de informação, turmas, status e opiniões aceitam `nome`, resolvido por nome exato em [resolver_materia.ts](../../../backend/src/services/agente/resolver_materia.ts) (sem acento/caixa, romano = arábico, ILIKE de palavra inteira, homônimo resolvido pela matriz ou devolvido como `ambiguo`);
  - `consultar_turmas_materia` aceita `codigos` (até 8) e `periodo` (AAAA.N). Sem `periodo`, traz as turmas do período vigente e do seguinte, que o scraping também coleta; antes filtrava só o vigente, e no Plano de Formatura o Darcy dizia não ter a oferta do próximo semestre com ela no banco. `oferta_publicada` (por período) separa "o SIGAA ainda não publicou" de "publicou, mas a matéria não tem turma"; turmas de períodos anteriores só aparecem como referência, com `aviso`. A regra 3 do prompt manda passar `periodo` para um semestre específico. `tem_turma_no_periodo` das buscas de optativas continua olhando só o vigente;
  - `adicionar_optativa` sem encaixe diz qual pré-requisito não foi cursado nem está no plano (`prerequisitos_fora_do_plano`);
  - `buscar_materias_unb` e `listar_optativas_do_curso` marcam `pre_requisito_pendente` na optativa que o aluno ainda não pode cursar (`preRequisitosPendentes`; em curso conta como cumprida). A regra 9 do prompt proíbe indicá-la como a melhor opção ou oferecer botão para ela;
  - sem plano, a matriz montada no servidor (`matrizDoAlunoNoServidor`) carrega `equivaleA` por `substitutosDasOptativas`, com o mesmo escopo de curso do plano. Antes vinha vazio, e a optativa substituta era tratada como de outro curso;
  - com `apenasComOferta`, as optativas achadas pelo nome em `buscar_materias_unb` também passam pelo filtro de oferta;
  - desde 29/11/2026, `buscar_materias_unb` usa primeiro a busca ranqueada (`buscarRanqueado`, [busca_ranqueada.ts](../../../backend/src/services/agente/busca_ranqueada.ts)), com o parâmetro `tipo` (`ambos`, o padrão, `optativas` ou `modulo_livre`). As optativas vêm do cosseno dos vetores dos termos com os das optativas da matriz, e o módulo livre do catálogo, sem as genéricas (`ehDisciplinaGenerica`). O formato da resposta é o de antes (`optativas_do_curso`, `outras_disciplinas_modulo_livre`, `nao_recomendaveis`). Sem matriz ou com o Python antigo, cai no caminho anterior. A regra de formato e a regra 20 do prompt permitem, em recomendação por tema, uma linha com até 3 módulos livres identificados. `matrizPorCurriculo` (matriz pelo currículo, sem histórico) e `jaCumpridasPorEquivalencia` (movida do `optativas_actuator`) ficam em `matriz_optativas.ts`; `parseEmbeddingVector` e `cosineSimilarity` saíram do `grade_actuator` para `utils/vetores.ts`.
- **Prompt** ([system_prompt.ts](../../../backend/src/services/agente/system_prompt.ts)): seção "Formato da resposta" (1 a 3 frases, só o perguntado, sem extras, no máximo uma pergunta ou 2 botões, cita o código da matéria uma vez); regras renumeradas (1-23); explicações de percentual, horas reservadas e amostra só quando o assunto aparece; contexto do aluno no fim.
- **Medição:**
  - `npm run ia:conversas` ([darcy_conversas.ts](../../../backend/scripts/darcy_conversas.ts); `--http` passa pelo backend local e gasta cota) foi de 13 para 23 de 23 turnos OK, de 8.322 para 4.271 caracteres e de 13.191 para 6.885 tokens de saída;
  - `ia:e2e` com 13 de 13 casos.

  São medições locais com um aluno de teste, não qualidade comprovada em produção.

## Período letivo pelo calendário do banco — 20/12/2026

Mudança local (sem deploy, sem SQL executado). [periodo_letivo.service.ts](../../../backend/src/services/periodo_letivo.service.ts) é a fonte única do backend para "período atual" e substitui `resolverPeriodoAtivo`, `calcularSemestreAtualStr` e todas as chamadas à RPC `periodo_letivo_atual` (controller do planejamento, montador, perfil do chat, `materia_tools`, `busca_ranqueada`, atuadores de optativas e módulo livre). `proximoPeriodo`, `periodoAnterior` e `ordemPeriodo` (índice linear de semestres regulares) também ficam só nele; as cópias de `materia_tools`, do controller e de `grade_estado` saíram.

- `obterPeriodoLetivo(supabase, hoje?)` lê `calendario_academico` (`periodo`, `data_inicio`, `data_fim`) e usa a data de Brasília. Só períodos `.1`/`.2` contam para `periodo`; o verão (`.3`/`.4`) é lido à parte por `obterVeraoDoCalendario` (seção de 21/12/2026).
- Hoje dentro de `[data_inicio, data_fim]`: esse período, `emAulas=true`. Entre períodos (férias): o próximo pelo menor `data_inicio` futuro, `emAulas=false` (em 20/12/2026, com 2026.2 encerrado, a base é 2027.1). Depois do último período cadastrado: `max(sucessor, periodoPorMes)` — `fonte='fallback-sucessor'`, ou `'fallback-mes'` (`emAulas=true`) quando a fórmula vence porque o calendário está velho (tabela só até 2026.2 em mar/2028 → 2028.1). Buraco (o próximo cadastrado não é o sucessor do último encerrado, ex. falta 2026.2 em 10/09/2026): `max(sucessor do encerrado, periodoPorMes)`, `fallback-sucessor`. Linha regular com `data_fim` nula não some: fim estimado na véspera do próximo cadastrado, no máximo 125 dias contando o de início (nunca além da véspera do próximo), com `console.warn` — com 2026.2 sem `data_fim`, 20/12/2026 já é férias e a base é 2027.1. Tabela vazia ou erro: fórmula por mês, `fonte='fallback-mes'`, com `console.warn`. Nunca lança.
- Limitação conhecida (`emAulas` nos fallbacks, sem mudança de lógica): sem datas do período, `emAulas` é palpite e pode errar com o calendário atrasado. `fallback-mes` diz sempre `emAulas=true`, inclusive em férias (então `resolverPeriodoDeOferta` não marca a oferta como estimada); `fallback-sucessor` diz `emAulas=false` (salvo buraco no meio do semestre que bate com a fórmula), inclusive com aulas rolando (custa uma consulta a `turmas` e pode marcar a oferta como estimada se o SIGAA ainda não a publicou). A correção é manter `calendario_academico` em dia (`scrape_calendario.yml`); os `console.warn` sinalizam o fallback.
- Trava de sanidade: resultado sempre em `[periodoPorMes(hoje), proximoPeriodo(periodoPorMes(hoje))]`, com uma exceção: período que o calendário diz estar EM AULAS pode ser o anterior à fórmula (2026.1 vai até 18/07, e julho pela fórmula já é `.2`).
- Memo de 10 min por dia de referência para o calendário; `fallback-mes` por 1 min (um só `console.warn` por janela). `limparCachePeriodoLetivo()` zera os dois memos, o da oferta e o dos eventos (janelas). O `select` não lê mais a coluna `ano`.
- Oferta: `resolverPeriodoDeOferta(supabase, pl)` é a decisão única de qual período vale como oferta (`turmas.ano_periodo`). Em aulas devolve `pl.periodo` sem consulta; em férias, `pl.periodo` se houver alguma turma dele, senão `periodoAnterior(pl.periodo)` com `ofertaEstimada=true`. Erro na consulta → `pl.periodo`, sem estimativa e sem memo. Memo de 2 min por dia+período. Usado por `montarDadosPlano` (substitui o fallback ad hoc), `GET /planejamento/periodo-letivo`, `codigosComTurmaNoPeriodo` (`busca_ranqueada`), `filtrarPorOfertaAtiva` (`materia_tools`, optativas, módulo livre), `buscarMateriasPorLocal`, `montarGrade` e, via `perfil.periodoOferta`, as tools de grade do orquestrador (`grade_actuator`/`grade_acoes`). No `montarGrade`, "próximo semestre" (`incluirCursando=false`) só avança o período em aulas — em férias a referência já é o próximo. `consultar_turmas_materia` (sem `periodo`) continua com sua própria lógica referência+seguinte e `ofertaPublicada`.
- Contrato: `PeriodoLetivoResumo = { periodo, proximo, emAulas, fonte, dataInicio, dataFim, periodoOferta, ofertaEstimada, fase, origemFase, janelas, janelasProximo }` (exportado em `types/planejamento.ts`, junto com `FasePeriodoLetivo`, `OrigemFase`, `JanelaCalendario`, `JanelasMatricula`, `JanelasDoCalendario`), devolvido por `GET /planejamento/periodo-letivo` e como `periodoLetivo` em `RespostaGerarPlano` (corpo 200 de `gerar-plano`). Campos novos são aditivos: `dataInicio`/`dataFim` (`'AAAA-MM-DD'` do `calendario_academico` para o `periodo` de referência; `null` nos fallbacks sem calendário); `fase: 'em_aulas' | 'ferias' | 'matricula' | 'rematricula' | 'matricula_extraordinaria'`; `origemFase: 'periodo' | 'proximo' | null` (de qual período é a janela que definiu a fase; `null` em em_aulas/ferias); `janelas` (do `periodo`) e `janelasProximo` (do `proximo`), ambas `{ matricula, rematricula, matriculaExtraordinaria }`, cada uma `{ inicio: string | null, fim: string | null } | null` em ISO-8601 com offset `-03:00`.
- Fase/janelas (mudança local, migration NÃO aplicada): `obterJanelasMatricula(supabase, periodo, proximo = proximoPeriodo(periodo))` faz uma consulta só a `calendario_academico_eventos` (`periodo, tipo, executor, ordem, data_inicio, data_fim, fonte`, `.in('periodo', [periodo, proximo])`) e devolve `{ janelas, janelasProximo }` — a matrícula de P+1 abre durante as aulas de P (ex.: matrícula de 2026.2 em 29/06 com 2026.1 em aulas até 18/07). Tipos `matricula`/`rematricula`/`matricula_extraordinaria`, executor `Estudante` (na extraordinária `Estudante/Coordenação`, como o scraper grava, ou `Estudante` na falta; comparação sem caixa/acento/espaço), menor `ordem` em empate e, persistindo o empate (ex.: `Estudante/ Coordenação` digitado à mão), `fonte='manual'` antes de `scraper`; evento sem data válida não vira janela. Memo 2 min por par período+próximo (erro: 1 min, com `console.warn`), zerado por `limparCachePeriodoLetivo`. Nunca lança: tabela inexistente/erro → as duas `null`. `derivarFaseComOrigem(agora, emAulas, janelas, janelasProximo?)` / `derivarFase(...)` (puras): limites inclusivos, só vale o limite não nulo (janela sem nenhum não vale), precedência matrícula > rematrícula > extraordinária do `periodo` (origem `'periodo'`), depois as mesmas do `proximo` (origem `'proximo'`), por fim `emAulas ? 'em_aulas' : 'ferias'` (origem `null`). Toda janela aberta vence em_aulas (a extraordinária pode sobrepor o início das aulas). O controller busca janelas e oferta em paralelo (`Promise.all`). Datas de dia inteiro precisam ser gravadas com fim `23:59:59-03`; fim à meia-noite encerra a janela no início do último dia.
- Tabela `public.calendario_academico_eventos` ([migration](../../../supabase/migrations/20261220130000_calendario_academico_eventos.sql), idempotente, aplicação manual): `id` identity, `periodo` (CHECK `^\d{4}\.[124]$`), `tipo`, `executor` (default `''`), `ordem` smallint, `data_inicio`/`data_fim` timestamptz (CHECK fim ≥ início), `descricao`, `texto_bruto`, `fonte` (`scraper`|`manual`), `pdf_url`, `pdf_versao`, `atualizado_em`; UNIQUE `calendario_academico_eventos_chave (periodo, tipo, executor, ordem)`; índice em `periodo`. RLS ligada, SELECT para `anon`/`authenticated`, sem policy de escrita (grants de escrita revogados deles; `service_role` com SELECT/INSERT/UPDATE/DELETE). Trigger `BEFORE INSERT OR UPDATE`: é service_role quando a claim (`request.jwt.claim.role` ou `request.jwt.claims->>'role'`) diz isso **ou** `current_user = 'service_role'`; fora dele, INSERT ou UPDATE que mude `tipo/executor/ordem/data_inicio/data_fim/descricao` marca `fonte='manual'` (SQL Editor, sem claim, vira manual); **qualquer** UPDATE pelo `service_role` numa linha `manual` é ignorado (`RETURN OLD`; nem upsert com dados idênticos e `fonte='scraper'` tira o flag); `atualizado_em` renovado nos demais casos. Devolver ao scraper: `UPDATE ... SET fonte='scraper'` sem mexer nos dados, pelo SQL Editor (exceção: só roles fora do service_role mudam a fonte de linha manual). `ordem` = MMDD em tipos de dia único (feriado, ponto facultativo, marcos), 0/0,1,… pelo início nos demais. COMMENTs documentam o vocabulário de `tipo` e a regra. O loader do DBA precisa usar a chave `service_role` (com `anon` não escreve).
- MATR obsoletas: `matriculasEmCurso` continua conservadora. A MATR do período mais recente segue como cumprimento esperado mesmo que esse período já tenha terminado (PDF ainda sem consolidação), porque descartá-la replanejaria matérias que o aluno provavelmente concluiu; o offset é que deixa de deslocar o plano nesse caso.
- MATR sem `ano_periodo` (legado): `gerarPlanoCompletov2` recebe `emAulas` (12º parâmetro, default `true`; o controller passa `periodoLetivo.emAulas`, o contexto do agente `ctx.emAulas`). Em aulas o offset continua 1; em férias é 0 (a base já é o próximo período, a MATR só pode ser do que acabou).
- MATR no próprio verão ofertado (`ano_periodo === ofertaVerao.periodo`, ex. 2026.4 em jan/2027): descontadas de `VERAO_MAX_MATERIAS`/`VERAO_MAX_HORAS`; com o limite já cheio não há bloco de verão no plano, e com folga o bloco só completa até o limite.
- Testes: `periodo-letivo.test.ts` (calendário velho/buraco/`data_fim` nula, memo do fallback, `resolverPeriodoDeOferta`), `periodo-letivo-fase.test.ts` (`derivarFase` com limites/nulos/sobreposição, janelas do próximo período, `obterJanelasMatricula`, cenários 2027.1 e 2026-06-30 em aulas de 2026.1 com matrícula de 2026.2), `db/calendario-academico-eventos.pglite.test.ts` (tabela, CHECKs, unique, trigger manual/scraper incl. upsert idêntico do loader e `SET ROLE service_role` sem claim, RLS, COMMENTs, idempotência), `periodo-ativo.test.ts`, `planejamento-periodo-letivo.test.ts` (rotas e contrato com `periodoOferta`/`ofertaEstimada`/`fase`/`janelas`, MATR legado em férias), `busca-ranqueada.test.ts` (oferta em férias), blocos de offset e "verão já matriculado" em `motor2-v2.test.ts`, verão com base 2027.1 em `plano_verao.test.ts`. Testes de tools/atuadores mockam `obterPeriodoLetivo` com `emAulas=true`, então `resolverPeriodoDeOferta` não consulta `turmas` neles.

## Verão pelo calendário e período vigente — 21/12/2026

Mudança local (sem deploy, sem SQL executado). `obterVeraoDoCalendario(supabase, hoje?)` ([periodo_letivo.service.ts](../../../backend/src/services/periodo_letivo.service.ts)) lê as linhas `.3`/`.4` de `calendario_academico` e os eventos delas em `calendario_academico_eventos`, e devolve o verão ainda não encerrado (`data_fim ≥ hoje`; sem datas das aulas, vale enquanto algum evento dele não acabou), com as janelas de matrícula do estudante pela mesma regra de `obterJanelasMatricula`. null sem verão cadastrado ou em erro; nunca lança; memo de 10 min por dia (erro: 1 min), zerado por `limparCachePeriodoLetivo`.

- `resumirPeriodoLetivo(p, oferta, calendario, agora, verao)` acrescenta ao contrato `periodoVigente` e `verao: { periodo, dataInicio, dataFim, janelas, vigente } | null`. `veraoVigente`: da abertura (janela de matrícula mais cedo do verão, ou início das aulas) até 23:59:59 do fim das aulas, e só com o regular fora de aulas. Enquanto vigente, `periodoVigente` é o verão; `periodo` continua o regular (base do plano, da oferta e do montador). Sem janela do regular aberta, a fase vem do verão (`origemFase: 'verao'`): janela aberta → a fase dela; vigente sem janela → `em_aulas` dentro das aulas, senão `ferias`.
- Plano: o controller usa `verao.periodo` no lugar de `periodoVerao()` (fórmula por mês, que fica como fallback) e passa `ofertaVerao.doCalendario`. Com o verão no calendário a coluna aparece mesmo sem matéria do aluno ofertada (`materias: []`, `creditos: 0`); a tela avisa (`avisoVeraoVazio`). Coluna vazia não conta como semestre restante nem vira `formaturaEstimada`.
- Frontend: `PeriodoLetivo` ganhou `periodoVigente`/`verao` (opcionais, `normalizarVerao`); `rotuloFase`/`resumoJanelas` falam do verão (janelas dele primeiro, com o período no rótulo). O card de período do admin continua com a RPC `periodo_letivo_vigente` e mostra abaixo o vigente do backend (`PeriodoVigenteCalendario`), sinalizando divergência.
- Fora do escopo: as RPCs `periodo_letivo_vigente`/`periodo_letivo_atual`/`scraping_turmas_decisao` (SQL fora do repo) seguem ignorando o verão, como pede a migration `aceita_verao`; não verificado se o banco já tem a linha 2026.4 e os eventos dela.
- Testes: `periodo-letivo-verao.test.ts`, casos de verão em `planejamento-periodo-letivo.test.ts` e `plano_verao.test.ts`; frontend em `periodo-letivo.fase.test.ts`, `turmas.service.proximo.test.ts`, `periodo-vigente-calendario.test.ts`.

## Cota, custo, erros e logs

[reservarPerguntaIA](../../../backend/src/utils/ia_acesso.ts) consulta teto global, reserva cota via RPC e acompanha desconexão. [darcy_cota.service.ts](../../../backend/src/services/darcy_cota.service.ts) usa `darcy_reservar_pergunta`, `darcy_estornar_pergunta`, `darcy_estado_cota` e `darcy_custo_ia_hoje`; defaults locais: 30 perguntas/dia e R$15/dia, configuráveis. Dia/renovação vêm das RPCs e seguem o contrato de Brasília descrito no serviço. Custo tem cache de 60s. Falha ao ler custo não bloqueia; falha ao reservar cota bloqueia com 503 `COTA_INDISPONIVEL`. Logo o teto de custo não é um bloqueio atômico garantido para toda chamada paga.

Reservas negadas devolvem 429 `COTA_DIARIA`; teto atingido, 503 `TETO_GLOBAL`. Falhas de IA tentam estornar a pergunta; sucesso após saída do cliente continua consumindo. O estorno no banco é best effort e não lança; o estado de cota devolvido pode ter sido ajustado em memória mesmo se a RPC de estorno falhar. [maritaca_errors.ts](../../../backend/src/config/maritaca_errors.ts) reconhece falta de saldo e padroniza resposta/evento.

[logAiUsage](../../../backend/src/utils/ai_usage_logger.ts) grava uma linha por chamada/modelo em `ai_usage_log`, com tokens, endpoint, duração, sucesso, user/pergunta e trecho da solicitação limitado a 120 caracteres. `AsyncLocalStorage` propaga identidade e pergunta. A escrita é assíncrona, best effort, com fallback sem `erro_codigo` para schema antigo; não é prova independente de cobrança. RAGFlow usa modelo `ragflow` quando não informa modelo e pode informar zero tokens. Custo monetário depende dos dados/preços no banco, não de tarifa hardcoded nesse logger.

[perguntas_temas.service.ts](../../../backend/src/services/perguntas_temas.service.ts) classifica por tema os trechos de `ai_usage_log` das rotas de pergunta, num job de 6 h iniciado em `index.ts` (inativo sem `ANTHROPIC_API_KEY` ou sem a migration `20261116_ia_perguntas_temas.sql`). Grava só tema/flags em `ai_pergunta_temas`; botões do site e continuações curtas são resolvidos por regex, o resto vai em lotes de 40 para o modelo de classificação, com a saída validada contra a lista de temas. Trecho marcado como sensível é substituído por `[removido: dado sensível]` no log pela RPC `registrar_ai_pergunta_temas`. A classificação é do modelo e não tem revisão humana; fonte/teste não provam que a migration está aplicada em produção.

[logger.ts](../../../backend/src/logger.ts) usa JSON/stdout e nível warn fora de development; arquivos locais rotacionados e nível debug em development. Há também `console.log` direto no Motor 2/controller, fora desse filtro. Alguns controllers devolvem mensagens do erro do banco; o módulo [erro_publico.ts](../../../backend/src/utils/erro_publico.ts) e request IDs são usados nas falhas do assistente. Não generalizar sua sanitização para toda a API.

## Saúde, scripts e evidência de testes

[checkReadiness/supabaseProbe](../../../backend/src/utils/readiness.ts) consulta HEAD em `cursos`, com prazo 2s e abort. [createShutdown](../../../backend/src/utils/shutdown.ts) marca readiness como desligando, para de aceitar conexões, fecha keep-alive ocioso e aguarda até 25s antes de saída forçada. Isso é implementação local; exige configuração de probe/tempo de terminação do cluster para servir como contrato operacional.

[scripts/dev-full.sh](../../../backend/scripts/dev-full.sh) inicia backend + `uvicorn api_producao:app` na porta Python literal 8000 e compartilha env de `backend/.env`. O texto de log da porta Node é 3325, mas quem determina a porta é `PORT`. O antigo `AI_AGENT_PORT` foi removido do template e da orientação atual; esse script fixa a porta Python 8000.

[scripts/export_schema.ts](../../../backend/scripts/export_schema.ts) tenta RPC `export_schema`, cai para descoberta/consultas diretas e grava os dumps em `backend/docs/`. A geração de `supabase/migrations/latest_init_from_export.sql` está atualmente sob `if (true)`, portanto é feita mesmo sem `--write-supabase-migration`. O comentário que anuncia export no startup está desatualizado: não há chamada/import do exportador no `src/index.ts` revisado. Dumps são snapshots; não confirmam que o banco de produção coincide com eles. Scripts de importar avaliações/resetar dificuldade podem escrever no banco e não foram executados.

Os testes presentes em [tests-ts/](../../../backend/tests-ts/) cobrem controllers, expressões, slots/horários, Motor 2/restrições/co-requisitos/equivalências/oferta, cota, erros de saldo, custos, CORS/body/rate limits, readiness/shutdown/loggers e as fases 1–3 do orquestrador. Exemplos para investigação: `motor2-v2.test.ts`, `planejamento-corequisitos.test.ts`, `planejamento-restricoes.test.ts`, `equivalencias-cumpridas.test.ts`, `oferta-por-equivalencia.test.ts`, `double-rounding-fix.test.ts`, `distribuir-slots-fix.test.ts`, `session-persistence.test.ts`, `orquestrador-fase2.test.ts`, `revisor-fase3.test.ts`, `grade-actuator.test.ts`, `darcy-login-cota.test.ts` e `ai-sem-creditos-evento.test.ts`. A pasta `tests-ts/db/` contém testes PGlite de catálogo, RPC casar disciplinas, rastreabilidade, saldo e cota.

Comandos definidos: `npm test`, `npm run test:coverage`, `npm run type-check`, `npm run lint`, e scripts focados de orquestrador. **Não rerodados nesta revisão.** Testes existentes e relatórios de escopo ao lado do agente são evidência de intenção/cobertura disponível, não resultados atuais nem aceitação do serviço publicado.

## Specs e divergências documentais

[docs/motor2.md](../../motor2.md), [docs/chat-agente-planejador-spec.md](../../chat-agente-planejador-spec.md), [docs/chatbot-orquestrador.md](../../chatbot-orquestrador.md) e [docs/unb-domain.md](../../unb-domain.md) agora roteiam contratos atuais e descrevem limites do modelo de domínio. A API atual deve ser conferida nos controllers e serviços acima. Pontos que exigem conservar essa distinção:

- O fluxo frontend de PDF/RPC descrito no README não removeu o endpoint Node `casar_disciplinas`: ele continua registrado e recebe JSON extraído, sem parse de PDF.
- O service referencia `docs/chat-agente-planejador-design.md`, mas esse arquivo não existe no checkout revisado. Comentários antigos anunciam `materiasFaltantes` como bypass e quatro/sete tools; o caminho v2 usa dados persistidos e o registry atual registra 13 tools.
- Existem dois protocolos de histórico: mensagens do cliente truncadas pelo serviço legado e sessão persistida inteira no SDK. Não tratá-los como uma única implementação já migrada.
- Cota de pergunta e limiter de rotas pagas não abrangem a classificação lazy de dificuldade em gerar plano; auditoria de gasto precisa incluir esse serviço.
- A busca direta `modulo-livre-sugestoes` também pode gastar embeddings fora da reserva de pergunta, teto global e limiter adicional IA; as preferências de grade têm três rotas próprias de persistência sem IA.
- Exportador não roda no startup e baseline não é opcional no código atual, apesar dos comentários.
- Ausência de `materiasNaoAlocadas` não é prova completa de cobertura do pool regular; mudanças de semestre no pós-processamento e posicionamento TCC exigem validação própria.

Essas divergências foram documentadas, não corrigidas no runtime. Qualquer conclusão de implantação, volume real, custo efetivo, qualidade de resposta ou cobertura integral de planejamento permanece dependente de verificação adicional.


## Fluxos restaurados e contratos de observação — 08/10/2026

Skills de teste/revisão do Motor 2 usam o handler autenticado `gerar-plano` e o
consumidor Svelte, incluindo payload snake_case e `User-ID`. Comentários do
controller e guias históricos não substituem `parseBody`/implementação. Tipos,
Jest e integração HTTP são provas diferentes; não foram executados pela restauração.

No monitoramento proposto, cadastro/coorte/ativação e instituição vêm de fonte
validada; telemetry de cliente não prova persistência ou vínculo. Receita/cobrança
por uso exige contrato/ledger próprio. Nada disso muda o handler, cotas ou banco
atual. Conciliação operacional (documento local, fora do Git).


## Planejamento Nofluxo dos Estudos — 12/10/2026

O [plano do Nofluxo dos Estudos](../../nofluxo-dos-estudos/PLANO.md) propõe serviços de estudos, autoria compartilhada por admin web/MCP, sync idempotente e ingestão agregada de métricas. Não confundir o serviço Darcy/FastAPI com o novo servidor MCP de autoria. Todos os endpoints são propostas, sem controller, deploy ou teste do futuro app; escopo aceito em DEC-STUDY-001.


### Rechecagem documental da base herdada em 12/10/2026

Reconciliação de fonte herdada: `backend/src/config/cors.ts` removeu `no-fluxo.com` e `www.no-fluxo.com` das origens padrão, mantendo o domínio Crianex e a extensão por ALLOWED_ORIGINS; o teste correspondente ganhou casos negativos. `package.json`/lockfile elevam body-parser a 2.3.0, dotenv a 18.0.5 e Jest a 30.5.2; o lock v3 corresponde às declarações de dependência. Revisão do delta de fonte, sem instalação nem teste de compatibilidade dessas atualizações.


### Contratos confirmados do app em 12/10/2026

DEC-STUDY-002 permite publicação MCP de questões com chave editorial específica, separada da contribuição ao código, e validação automatizada por API com provedor substituível. O plano descreve hash/revisão aprovada, gate fechado em erro e distinção entre motivo de erro, dificuldade editorial e memória pessoal. Não há endpoints ou chamadas pagas novos.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Proposta detalhada de serviço editorial único admin/MCP: lotes tipados, capabilities por emissor, recibos vinculados a dependências, CAS/idempotência e commit/outbox. Timeout de API entra em delivery_unknown, com budget/fencing; FTS limitado é síncrono, embeddings assíncronos. Não existe novo endpoint/job nesta tarefa. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Coverage mínimo20 por contrato/subject precisa mostrar deficit e inventário elegível; a autoria gera lotes para lacunas, não confunde 20 no banco com learned/diagnostic. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

Banco editorial local existe, mas nenhuma rota Express/MCP foi criada. Futuro serviço precisa wrap SQL com capacidades editoriais, validação API fora da transação, delivery sem solução pré-resposta, autorização e sanitização. Não tratar publicação SQL de fixtures como API de produção. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

O benchmark editorial lexical e de embeddings locais/hosted foi executado por scripts sobre 110 documentos e 400 consultas. Não houve mudança de comportamento do Express/Motor 2, nova rota, cliente ou integração MCP/admin/aluno, nem SQL no Supabase hosted. A evidência de retrieval não implementa o serviço editorial ou o gate semântico de publicação; as etapas anteriores sem chamadas pagas permanecem históricas e este ensaio é uma etapa distinta.

Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

O novo harness editorial Gemini reutiliza 110 documentos/400 consultas congelados, sem mudar comportamento do Express/Motor 2, adicionar rotas/clientes ou implementar MCP/admin/mobile. Comparadores antigos são caches; outros providers não foram chamados nesta rodada. Testes de transporte, recibos e ranking pertencem ao ensaio, não à futura validação semântica/publicação de questões. Não houve novas migrations ou SQL hosted.

Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Backend/MCP futuro resolve escopo/IDs/aliases, inventários SQL e shortlist semântica; validação/publicação por hash e chave editorial permanecem contratos distintos. Nenhuma rota ou runtime mudou.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Convenience MCP preview/stage de refinamento usa batches/validação/publish existentes no desenho, com escopo por consumidor. Claude e ledger mensal são serviços futuros; nenhuma rota/worker implementada.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Alertas Telegram futuros por outbox/dedup, sem dependência de entrega para publish/estudo. Serviços de simulado/mastery ainda planejados; nenhum envio/API/rota criado.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Primeiro serviço editorial/MCP local: capacidades por emissor, inventário library/adopted, lote/refinamento/receipt e publish/recover. Nenhuma pergunta de domínio bloqueia essa fundação; nenhuma rota foi implementada nesta revisão.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real está explicitamente adiada pelo usuário; credencial/qualidade ainda não verificadas. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

`src/studies-http.ts` é entry separado, somente127.0.0.1:58430; nunca inicializa hosted SupabaseWrapper. Router do aluno verifica JWT em Authlocal58421 e serviço exige enrollment58422. Catálogo/tree/download/session DTOs ocultam gabarito/explicação antes de responder. Sessões/tentativas/feedback/leitura têm ownership e imutabilidade; eventUUID/hash/replay e locks por usuário/clock impõem ordenação de aceite. Prática10 independente do acerto, diagnóstico10com8, domínio8/últimas10válidas incluindo repetição; all-assesses alimentam acurácia, conclusão pertence ao tópico escolhido. FSRS5.4.2/parâmetros completos/fuzz false; correções/remap invalidam evidência comparada à adoção atual, sem apagar história. Authoutage503 separado de401. [Contrato](../../nofluxo-dos-estudos/ALUNO-BACKEND-LOCAL.md).

StudyTelemetry/router autenticado guarda somente enums/números por usuário/dia/seção/código, watermarks monotônicos e dedup, erros30dias/uso180dias, loss counters e cap8devices. Sem texto livre/questões/stacks; retention startup+diária no entry local.95tests em7suítes passaram inicialmente, incluindo19aluno+12telemetria+14storage e50editorial;type-check passou. InfraCI adiciona descoberta de novas suítes em test:studies. [Registro geral](../../nofluxo-dos-estudos/JORNADA-LOCAL.md). UI/admin/comments/simulado/Voyage/Claude real e hosted são gates separados.

## Fechamento da revisão Estudos —13/10/2026

Learner HTTP, editorial MCP e telemetria passaram pelo gate canônico127/127 em11suítes,0skips. Revisão corrigiu outcomeunknown, paginação taxonômica, histórico SQL, ordem de reviews, ACK compacto, índice por sessão e Auth429. Progresso ainda percorre histórico fino; quota50sessões sem abandono/expiração é evolução. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

Runtime exclusivo local studies-http e rotas admin/comunidade/telemetria não inicializam wrappers hosted. StudyCommunity usa READ COMMITTED e lock por usuário antes de ler predecessor; exame170CE/5h usa último evento imutável por item, clear branco, deadline relógio servidor. Erros editoriais expostos por allowlist; payloadSQL/provider não vaza. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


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

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança. Regras e fuso em `docs/nofluxo-dos-estudos/ALUNO-BACKEND-LOCAL.md` e `xp-v1.json`; agregação por CTEs com `UNION ALL`, filtro de disciplinas igual a `subjects()`.

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: serviços para produção, etapa 1 — 16/10/2026

DEC-STUDY-014, [Runbook CGU em produção](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). `backend/src/services/studies/search.ts` resolve o tipo da coluna `embedding` por `vector-schema.ts` (`resolveVectorType`/`cachedVectorType`, aceita só `public|extensions`, cache por `Pool`) em vez do literal `extensions.vector`. `learner.ts` passa a listar/servir revisões com modo `semantic` ou `agent_semantic` (e `local_review` só no dataset de desenvolvimento local). `community.ts` exporta `CGU_SUBJECT_ID`, `OFFICIAL_COVERAGE_SQL`, `evaluateOfficialCoverage` e `visibleModes`; o vínculo do simulado integral usa `s.id === CGU_SUBJECT_ID`, independente do modo dev. Novos módulos: `review-hash.ts` (gêmeo TS de `content_review_hash`/`hash_json`), `review-verdict.ts` (esquemas zod, regra `key-review-v3`, UUIDv5, gates do run), `search-document.ts`. Fonte lida; testes novos presentes (`studies-vector-schema`, `studies-review-verdict`, `studies-review-hash-parity`, `studies-coverage-parity`, `studies-bundle-export`), sem execução registrada por esta nota. A API de estudos continua apenas local; produção depende de BLOCKER-PROD-STUDY-01/02. Owner/consumidores revisados nesta mudança.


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

Consumidor conferido: contratos existentes de stage/replace/preview/recover, capabilities locais e CAS/head. Driver compara os bodies recuperados e previewados com manifests exatos. Nenhuma rota ou regra runtime alterada.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): a publicação local dos 38 lotes e as provas de API estão verificadas. O owner SUB-backend conferiu `acceptance-contracts.ts`, `index-campaign-contracts.ts` e as regressões de ativação, recuperação de recibos, aprendizagem e indexação. Substituição exige target, carry e adoptions exatos; rebase altera apenas o expected head. `isReusableAcceptanceReceipt` valida recibo, lote, versão, hash, política, provider, modelo, modo, decisão e expiração, inclusive o `Date` retornado pelo PostgreSQL. Resultado desconhecido não autoriza retry cego. O fingerprint usa hashes de linhas completas, com auditoria global antes/depois da cadeia e do subject antes/depois de cada lote; a falha inicial de leitura e a recuperação estão preservadas.

`verify_cgu_acceptance.ts` comparou a projeção independente do ledger com a API: os 60 eventos e duas leituras foram preservados, enquanto evidência revisada perdeu validade e a evidência preservada manteve domínio e leitura. A conclusão da prática permaneceu falsa quando havia outros slots alterados. `verify_cgu_learning_modes.ts` comprovou três sessões e 30 eventos: diagnóstico com oito acertos, prática geral e revisão com dez; três cards estavam vencidos por tempo e sete exigiam reset de evidência obsoleta. FSRS e replay idempotente foram conferidos. A revisão independente dos hashes de fonte e seus 18 testes offline são evidência separada da execução HTTP.

`verify_full_cgu.ts` exercitou duas sessões QA de simulado, com 170 itens, pesos, prazo configurado, CAS, limpeza de resposta e crédito somente após finalização; não respondeu os 170 itens nem aguardou cinco horas. A API foi restaurada e o índice Voyage está completo. A correção de sessão em cache passou em 114 testes Flutter, incluindo 12 focados, com analyzer sem issues. As quatro jornadas Android/iOS e suas revisões visuais passaram no escopo observado. A continuação fria Android confirmou o mesmo evento, um envio, ACK único e histórico único na resposta da API; a continuação iOS passou conservando o checkpoint r3; a restauração normal foi concluída nas duas plataformas, com revisão independente combinada concluída: 109 checks pass e zero bloqueios. Os helpers duráveis de execução explícita preservam a separação entre checkpoint, fonte do harness e evidência de runtime. Esses helpers não introduzem rota nova de produto; Claude permanece pendente; o fechamento documental separa inventário, check e snapshot das provas de runtime.


### Consolidação Estudos — 18/10/2026

Contratos de aceitação/recibos e campanhas locais da árvore Estudos coexistem com os serviços atuais do design; o indexador preserva ambos os conjuntos de guards. Não houve execução de provider nem mudança de API/backend em produção. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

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

**Fonte (derived-code).** `backend/src/services/studies/community.ts` e `community-router.ts` ganham denúncia com ocultação automática, bloqueio de usuários, exclusão do próprio comentário, aceite de regras, suspensão e fila de moderação, chamando as funções `study.comment_*` da migration `202610120027_study_comment_safety.sql` (contrato em `plans/2026-10-19_contrato-funcoes-0027.md`). O filtro de texto é `comment-filter.ts` com `comment-filter.pt-BR.json` e `comment-filter.vectors.json` (vetores compartilhados com o Dart). Alertas e housekeeping: `moderation-alert.ts` (Telegram best-effort após COMMIT; contagens, id e link da fila) e `startModerationHousekeeping`, iniciado por `backend/src/studies-production-http.ts` e parado no SIGTERM. A API de produção monta a comunidade atrás de `STUDY_COMMENTS_ENABLED=true`: o boot sonda os objetos da 0027 e, se faltarem ou faltar `TELEGRAM_*`, **degrada** (comentários desligados, estudo e telemetria seguem). `GET /studies/community/status` (autenticado, sempre montado) devolve `{comments, rules_version}`; com a flag desligada as rotas de comentário respondem 404 `COMMENTS_DISABLED`. Autenticação é aplicada uma vez em `/studies`. Erros 40P01/55P03 mapeiam para `COMMENT_BUSY`. Testes presentes: `backend/tests-ts/studies-comment-filter.test.ts`, `studies-production-comments.test.ts`, `studies-community.test.ts`, `ci-workflows.test.ts`. `/health` expõe só `moderation_alerts` e `comments` booleanos.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Metadados públicos de preparação opcional — 19/10/2026

`backend/src/services/studies/optional-preparation.ts::optionalPreparation` projeta somente `unit_node_id` e `topic_revision_ids` quando a unidade não é assessável, existe no release e sua subárvore corresponde exatamente à lista declarada, sem duplicatas ou tipos inválidos. `LearnerService.tree` acrescenta `optional_preparation` à resposta existente; não expõe o restante de `subjects.context` e não amplia permissões. A navegação opcional reutiliza diagnóstico, ACK com explicação e progresso existentes. `studies-optional-preparation.test.ts` cobre metadados malformados e obsoletos. O novo teste `studies-calculo1-course.test.ts` valida o pacote montado, parser limitado, herança, feedback e árvore; a execução isolada sobre o pacote final passou, junto aos testes de markup, preparação, editorial, enriquecimento e validador: seis suítes, 95 testes aprovados e 23 integrações opcionais de banco não executadas; TypeScript também passou. Revisão local de fonte e testes não confirmam a versão da API servida em produção.


O gate de manifests em `contracts.ts::hasUnsafeMarkup` examina strings e chaves recursivamente, separadas por campo. Assim não concatena desigualdades de campos distintos como se fossem uma tag HTML; limites matemáticos como `x<5` e `0<f(2)` mantêm seus bytes. Tags HTML/customizadas, comentários, CDATA e esquemas executáveis continuam rejeitados, inclusive dentro de delimitadores TeX; não existe isenção de segurança por ser matemática. `studies-math-markup.test.ts` cobre essa distinção. A correção foi revisada separadamente e não altera autenticação ou o formato da questão.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. `live-api-test.json` registra 34 tópicos, 1.020 questões públicas, 34 teorias, 340 respostas e explicações/históricos exatos, reenvio idempotente e isolamento entre contas. Os quatro diagnósticos de pré-cálculo completaram 8/10 por tópico.

## Exclusão de conta autoatendimento — 19/10/2026

**Fonte (derived-code).** `backend/src/controllers/conta_controller.ts` expõe `GET /conta/exclusao-resumo` e `POST /conta/excluir` (autenticadas por `Utils.getAuthenticatedUser`, nunca pelo header `User-ID`) e `POST /conta/exclusao-status` (sem auth, 404 uniforme); a lógica pura fica em `backend/src/services/conta_exclusao.service.ts` (Supabase injetado; flags `ACCOUNT_DELETION_ENABLED`, `EXCLUSAO_MAX_LOTES`, `EXCLUSAO_JWT_EXPIRY_S`), a reconciliação a cada 5 min com lease em `conta_exclusao_job.ts` (roda mesmo com a flag desligada, para terminar pedidos iniciados) e a passada manual em `backend/scripts/reconciliar_exclusoes.ts`. O fluxo chama as RPCs `public.exclusao_conta_*`, `excluir_dados_estudo_lote` e `excluir_dados_da_conta`; sem a migração `public` (PGRST202) ou sem a 0029 as rotas respondem 503 `EXCLUSAO_INDISPONIVEL`/`ESTUDOS_SEM_SUPORTE_A_EXCLUSAO` antes de qualquer efeito. Erro transitório 40P01 no `deleteUser` é repetido até 3 vezes. Limites de taxa em `backend/src/config/rate_limit.ts`. Testes presentes: `backend/tests-ts/conta-exclusao.test.ts`, `conta-controller.test.ts`, `rate-limit-conta.test.ts`.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos pendentes (só o mantenedor obtém): `JWT_EXPIRY` do projeto, retenção de backup/PITR, SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), termos dos provedores de IA e payload do `mcp_agent`, e-mail da conta-sentinela editorial, preflight de colunas suspeitas (plano §5.3). **Item aberto (bundle).** `supabase/prod-apply/` contém um bundle avulso, `study_chain_4fda74fbaabd.psql` (0001-0021, 0024-0026, 0028; **sem 0027 e sem 0029**), que **não deve ser aplicado**. Falta regenerar o bundle correto (`study_chain_f41da1264b9d.psql`, com 0027-0029) com `scripts/studies/build_prod_apply.py`, o que aguarda OK explícito do mantenedor; sem `--prune-stale` sem esse OK. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. **Ordem de produção planejada (adendo v2, linha 4):** API de estudos com a allowlist da 0027 -> migração `public` `20261018_exclusao_conta.sql` no SQL Editor -> backend principal com `ACCOUNT_DELETION_ENABLED=false` -> bundle `study` 0027-0029 -> smoke -> flags. Runbook completo (preflight, sentinela, `pg_cron`, contas demo): `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

[Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): `LearnerService.publicAck` projeta `distractor_explanations` somente após tentativa aceita, filtrando chaves pelas alternativas válidas e excluindo a correta/metadados. ACK, replay, sessão recuperada e histórico hidratam o payload da revisão imutável do slot; `history` acrescenta a questão pública daquela revisão e a resposta aceita. `publicQuestion` continua retirando soluções/gabarito antes da tentativa. A mudança é de projeção, sem migration nem nova geração; regressões específicas em `studies-option-explanations.test.ts`. Estado desta fatia: fonte local revisada; a prévia foi aprovada pelo mantenedor e o deploy está autorizado após os checks, ainda sem novo recibo operacional.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): imagem `sha256:6f3482961566623141db3ac65de29d447921a9d1b56d5e865018cb65022e843f` implantada sobre a base imutável `sha256:6d1c053bebd94a0e24475061ce393db11cdc0aae64532e999e5de5591b0c8066`, trocando somente `learner.js` da fonte `7acfca6`. Camadas/configuração anteriores preservadas, exceto `GIT_COMMIT`; health identifica a mudança do serviço do aluno, não todo o backend como checkout puro. O smoke HTTP aceitou duas respostas com quatro refutações exatas cada, replay, sessão/histórico e isolamento 404. Moderação produtiva foi preservada. Nenhuma migration ou republicação de conteúdo.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

[Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): nenhuma rota, contrato de ACK ou serviço do aluno muda. O pacote compara as 30 soluções propostas com payloads fonte preservados, incluindo as 120 refutações. Qualquer adoção posterior deve passar pelo fluxo editorial de novas revisões; sessão e histórico continuam vinculados à revisão imutável respondida. Revisão local e testes do candidato não são recibos de publicação produtiva.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

`learner.ts::correctSolutionEquivalenceAvailable` aceita a ausência do helper somente para a release original conhecida de Cálculo ou matérias não afetadas; com a nova release e sem helper, falha fechado. O helper presente sem EXECUTE também é recusado. O hash de evidência mantém placements/alinhamentos e usa `learning_payload_hash` apenas para a equivalência selada. Sessão/histórico/replay continuam respondendo pela revisão imutável do slot, enquanto sessões novas recebem as revisões atuais.

`community.ts::commentsGate` permite que a revisão substituta selada conserve a elegibilidade de resposta anterior do mesmo usuário/item/matéria. Teorias continuam exigindo revisão exata; exames continuam exigindo resposta final não nula e término/deadline. `production.ts` acrescenta a função à allowlist esperada. Passaram 50 testes e TypeScript; 65 integrações antigas dependentes de ambiente não foram executadas. O ensaio com serviço compilado e PostgreSQL 15 preservou progresso, ledger/cartões, sessão antiga aberta/respondida, feedback histórico, replay, comentários e continuidade FSRS. A ponte deve ser implantada antes de aplicar 0030; implantação e smoke produtivo permanecem pendentes.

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

`LearnerService.roster` separa `full`, `evidence` e `outline`: árvore sem payload/hash de evidência; progresso com o mesmo hash, sem payload. Outros consumidores conservam o modo completo. Os contratos públicos/visibilidade/locks permanecem iguais. Passaram 846 testes backend/177 ignorados, nove focados, TypeScript e ESLint sem erros (35 avisos nos arquivos tocados). As quatro respostas `tree`/`progress`/`reviews`/`history` foram integralmente iguais com serviço antigo/novo sobre histórico não vazio em PostgreSQL 15. Fonte f01 implantada; par HTTP concorrente mediano 6.947,738→2.085,242 ms em três amostras. O smoke verificou 1.020 questões/34 tópicos, duas respostas exatas, replay/recuperação/isolamento e histórico limit=1 em três páginas (dois itens e vazio terminal); duas contas sintéticas limpas.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Revisão de primeiro acesso e prévia CGU — 2026-11-01

A API de Estudos detecta a projeção opcional `maintainer_preview_access` no boot. Learner (catálogo, roster e atividade) e comentários aceitam `maintainer_preview` somente quando vinculado ao release habilitado da projeção. `local_review` continua inelegível em produção. A árvore informa aviso e validação pendente; usuário/JWT e RLS continuam obrigatórios. Baseline dos quatro módulos alterados foi confrontado byte a byte com a imagem produtiva, antes do overlay. Suíte backend completa: 1.798 aprovados/193 skips; ensaio real HTTP+RLS em PG15 passou 19 checks, incluindo prática, resposta e isolamento.

Detalhes e limites: [primeiro acesso](../../nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) e [prévia CGU](../../nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md). Esta nota revisa apenas os caminhos desta entrega; não renova evidência de áreas alheias.


## Consumidor Flutter: retomada e leituras repetidas — 02/11/2026

Revisado o consumidor `StudyApi.request`: o único reenvio automático novo é após 401, mantendo corpo e event ID. Em `studies-production-http.ts`, autenticação precede os routers `/studies`; uma recusa de autenticação não executa a operação de estudo. Não há mudança de endpoint, autorização, rate limit, payload ou serviço nesta fatia. Leituras acadêmicas repetidas podem ser atendidas pelo cache Flutter de 30 segundos; POSTs e ACKs invalidam essa reutilização. [Revisão delimitada](../_provenance/LOADING_RECOVERY_20261102.md).


## Superfícies das respostas e rolagem da explicação — 02/11/2026

As correções de fundo de alternativas e rolagem da explicação são locais ao Flutter/HTML incorporado. O contrato de feedback continua posterior ao ACK; payloads de sessão, tentativa e resolução não mudam. A fixture nativa é sintética e verifica que abrir/rolar/fechar a explicação não envia uma segunda resposta.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).

Pós-voo da prévia CGU, 02/11/2026: publicação e rollout verificados após CI, com o mesmo selo do snapshot. Catálogo autenticado retorna CGU (validação pendente) e Cálculo 1; o curso anterior, sua taxonomia e os dados de estudo foram preservados. Namespace separado para as taxonomias locais evita sobrescrever dependências publicadas. Somente o Studies API recebeu nova imagem; UI de primeiro acesso ainda é fonte local e não houve submissão de loja ou merge. [Recibo delimitado](../../nofluxo-dos-estudos/evidence/cgu-production-20261102.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

A especificação de transcrição usa os contratos editoriais atuais como destino futuro. Nenhuma rota, capability ou validador produtivo foi alterado; `local_review` não se torna aprovação semântica. Orçamento agregado de pré-editorial + editorial e exportador oficial permanecem gates pendentes. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Consumidor conferido quanto a alignments por revisão/objetivo e explicações derivadas. O exportador não produz um manifest produtivo nem chama o serviço editorial/MCP. Gabarito reconciliado, classificação, solução e revisão são gates locais separados; nenhuma rota, capability ou comportamento de runtime foi alterado. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.


## Questões de perícia — revisão delimitada de 03/11/2026

O runtime Studies existente consome as 182 revisões pelo modo semantic, com recibo de replay explícito e projeção pública sem gabarito. Não há nova rota, Edge Function, Realtime de cliente ou deploy de API nesta entrega.

[Contrato, fontes e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). Esta nota não renova a revisão integral do dossier.


## Concursos e estatísticas — revisão pontual 04/11/2026

LearnerService.topicStatistics resolve unidade ou item adotado para tópicos da release; usa projeção anônima restrita e não retorna payloads privados. past-exam-occurrence calcula uniões por questão/prova e separa bases do mesmo concurso e relacionadas. O capability de prévia já estava na fonte, mas falta na imagem produtiva observada. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): Os gráficos Flutter consomem exclusivamente topicStatistics já implementado. Trocar gráfico, tocar em barra/célula e selecionar um ponto não faz novas chamadas de backend. Nenhuma série temporal ou campo inexistente é inferido. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).

## Estudos — projeções menores no fluxo de questões (06/11/2026)

`LearnerService.roster` limita no SQL os itens, o tipo e as associações do tópico
quando o consumidor já conhece esse recorte. Correção de resposta, leitura de
teoria, validação de sessões e histórico pedem somente as evidências dos itens
envolvidos. A seleção de prática carrega evidências antes de buscar os textos
dos slots, e o download recebe conteúdo do tópico solicitado. A resolução
canônica de adoções, os filtros de publicação, o hash de evidência e o ACK da
revisão original continuam compartilhados. A mudança é de consulta e projeção,
sem migration.

### Leituras compactas e curtidas

O endpoint de download mantém a resposta completa por padrão. Os modos
`view=summary` e `view=lesson` selecionam o resumo do tópico ou a aula
autorizada. Histórico oferece `view=list` paginado, `view=accuracy` com
data e acerto da amostra recente e filtro `slot` para o detalhe aceito
pelo próprio usuário. `GET /studies/review-counts` retorna contagens dos
percursos visíveis, incluindo cartões com evidência desatualizada. Curtidas
mantêm os filtros da comunidade e acrescentam estado e contagem ao ACK.
Não há migration de servidor para essas projeções.

### Somente faculdade (DEC-STUDY-032) — 19/11/2026

`StudyRuntimeTarget.universityOnly` (definido em `PRODUCTION_STUDY_TARGET`) acrescenta
`s.kind='university'` via `subjectKindGate` em `catalogVisibilitySql` (catálogo,
`/review-counts`, atividade) e nos dois `context()` (`LearnerService`, `StudyCommunity`).
Uma matéria `concurso` com head publicado responde `NOT_FOUND` em árvore, download,
estatísticas, progresso, revisões, histórico, sessão e comentários; o runtime local
não define a flag. Teste: `backend/tests-ts/studies-university-only.test.ts`.
Simulados continuam desmontados em produção; o código de exames e o caminho local
`cgu-infra-dev`/`local_review` permanecem para a ferramenta editorial.


## Rotas `/sigaa/*` do "Conectar SIGAA" (EPIC #394, F5) — 28/11/2026

`SigaaController` (`backend/src/controllers/sigaa_controller.ts`, registrado em `index.ts`): `GET /sigaa/status` (`disponivel`, `conectado`, `login`, `conectado_em`), `POST /sigaa/iniciar` (`url`, `state`), `POST /sigaa/concluir` (`{ code, state }`) e `POST /sigaa/desconectar`, todas autenticadas e com `Cache-Control: no-store`. A lógica fica em `services/sigaa_conexao.service.ts` (repositório, cliente do SIGAA e relógio injetados; respostas `{ http, body }` com `codigo` estável: `SIGAA_SO_UFRN`, `SIGAA_INDISPONIVEL`, `PEDIDO_INVALIDO`, `STATE_INVALIDO`, `STATE_EXPIRADO`, `SIGAA_RECUSOU`, `SIGAA_RESPOSTA_INESPERADA`, `SIGAA_JA_CONECTADO`). O cliente é `UFRNSigaaService` (`getAuthorizationUrl`, `exchangeCodeForTokens`, `getUsuarioInfo`). Segurança do state e do token: [SUB-security](auth-security-and-privacy.md). Testes: `tests-ts/sigaa-conexao.test.ts` (cifra, serviço, controller e registro no `index.ts`). A importação do histórico pelo token ainda não existe.

## `/ufrn/*` removidas; limite no login por senha do SIGAA — 28/11/2026

`UFRNAuthController` saiu do `index.ts` e do repositório: as rotas `/sigaa/*` cobrem a conexão com login no NoFluxo e sem devolver tokens. `POST /sigaa/conectar-scrape` ganhou limite por IP (`config/rate_limit.ts`) e por usuário (controller). Detalhes em [SUB-security](auth-security-and-privacy.md).

## `POST /sigaa/importar-historico` — 28/11/2026

`SigaaConexaoService.importarHistorico` renova o access token, lê o `id-curriculo` do discente, resolve a matriz da UFRN no banco e converte `/matricula/v1/matriculas-componentes` (token do aluno) no JSON do parser de PDF, com `id_curso_selecionado` e `matriz_selecionada` (`backend/src/services/sigaa_historico.service.ts`). Códigos novos: `VINCULO_NECESSARIO`, `CATALOGO_AUSENTE`, `SITUACAO_DESCONHECIDA`, `HISTORICO_VAZIO`; 10 importações por usuário a cada 15 minutos. Exige `UFRN_API_KEY`. A seleção de vínculo passou a gravar `id-curriculo` em `id_matriz_externo`. Evidência: `backend/tests-ts/sigaa-historico.test.ts` e `backend/tests-ts/sigaa-conexao.test.ts`. O mantenedor importou o próprio histórico com a conta dele da UFRN (informado em 02/01/2027).

## Universidade do usuário como tenant (EPIC #394, PR4/PR7) — 29/11/2026

`backend/src/services/universidade.service.ts`: `universidadeDaRequisicao(req)` (token → `users.auth_id`; sem `Authorization`, UnB sem chamar o Auth), `universidadeDoUsuario({authId, idUser, email})` e `universidadeDoContexto(ctx)` para as tools; cache de 5 minutos (o aluno não altera a coluna). Nenhum cabeçalho define a universidade. `montarDadosPlano` resolve pelo `idUser` e devolve `universidade` em `DadosPlano` e no `AgenteContexto`; com ela filtram `resolveMatriz`, substitutos, `injetarOptativasAdicionadas`, `resolverNomesSemestreAtual` e `DificuldadeAgenteService.avaliarESalvarDificuldades`, cuja escrita em `materias` antes pegava o código nas duas universidades. Rotas públicas legadas (`/cursos/all-cursos`, `/materias/*`, `GET /fluxograma/fluxograma`, `POST /fluxograma/casar_disciplinas`, `POST /fluxograma/integralizacao`) usam a universidade do token, se houver. Teste: `backend/tests-ts/universidade-tenant.test.ts`. Ensaio local: integralização com currículo da UFRN responde 200 só com token da UFRN.

Na integração com a `main` (02/01/2027, local), o mesmo filtro entrou nos módulos da Darcy única que buscam por código ou nome, todos com `universidade` obrigatória na assinatura: `buscarMatrizPorCurriculo`, `resolveIdMatriz`, `vetoresDasOptativas` (o cache de vetores passou a ter a universidade na chave), `codigosComTurmaNoPeriodo`, `nomesDasMaterias` (chips e pré-requisitos), `preRequisitosPendentes`, `candidatosJaCumpridos`, `resolverMateria`, `consultarModuloLivreNoBanco`, `montador_grade.service` e as ações do Montador. `MatrizDoAluno` leva a universidade, e `montarPerfilAluno` a repassa ao contexto do chat. Ainda sem filtro: candidatas semânticas do Sabiá, leituras de `calendario_academico` e `calendario_academico_eventos` e os nomes de pré-requisito de `fluxograma_controller`. Mesmo teste: `backend/tests-ts/universidade-tenant.test.ts`.

### Módulo livre já cursado e helpers compartilhados — 04/12/2026 (local)

A tool `consultar_modulo_livre_cursado` está descrita no [dossier da Darcy](darcy-ai-orchestration.md). Mudanças de apoio no backend:

- `lerFluxogramaAtual` (`plano_formatura.service.ts`) lê o `fluxograma_atual` (matriz gravada e disciplinas, sem pendentes); `parseFluxograma` passou a usá-lo. `creditosParaHoras` é exportada;
- `buscarMatrizPorCurriculo` (`agente/matriz_optativas.ts`) devolve a linha de `matrizes` e lança em erro de banco; `resolveIdMatriz` continua sem lançar;
- `buscarIdUserPorEmail` (`chat/aluno_identidade.ts`) lança em erro de banco; `resolveIdUserPorEmail` continua devolvendo `null`. `curriculoDoUltimoHistorico` é usado por `matrizDoAlunoNoServidor` e por `identificarAluno` (PlanejamentoController), que degrada erro para "sem matriz" como antes;
- `parseExpressaoTextual` e `expressaoDeEquivalencia` (`utils/expressao_logica.ts`) avaliam as equivalências nos formatos do frontend.
