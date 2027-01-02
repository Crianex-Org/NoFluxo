---
id: SUB-ai
title: Darcy AI — serviço Python, busca semântica e integração de agentes
aliases:
  - Darcy Sabiá Claude Gemini
  - orquestrador embeddings pgvector RAG
watches:
  - backend/src/services/studies/**
  - backend/src/studies-mcp.ts
  - scripts/studies/**
  - docs/nofluxo-dos-estudos/**
  - docs/marca-e-posicionamento.md
  - backend/src/services/chat/**
  - backend/src/services/sabia.service.ts
  - supabase/**
related:
  - SUB-backend
  - SUB-data
  - SUB-security
  - SUB-ops
owns:
  - mcp_agent/**
status: source-reviewed
last_verified: 2026-10-08
---

# Darcy AI — serviço Python, busca semântica e integração de agentes

Revisão pontual de Estudos em04/11/2026: `theory_lessons.py` usa Claude API para
autoria e revisão em chamadas separadas, com exemplos recalculados, requisitos
explícitos e cap compartilhado deUS$20. Não chama Voyage/Jev nem usa textos
OpenStax como entrada. Pacotes distinguem notas editoriais, trechos normativos
oficiais e referência bibliográfica; o revisor não pode alegar acesso integral
aos livros. Um pass precisa cobrir todos os requisitos e não ter issue aberta;
respostas vazias/truncadas são cobradas e retidas, sem aprovação implícita.

Esta página descreve o código local de `mcp_agent/` e suas fronteiras com o backend. O nome da pasta é histórico: o serviço atual é HTTP/FastAPI, não um servidor MCP via stdin/stdout. A revisão não consultou provedores, banco remoto ou containers publicados. `source-reviewed` confirma leitura do código; a execução local das funções puras está registrada separadamente abaixo.

## Mapa de implementação

| Fonte | Símbolos / responsabilidade atual |
|---|---|
| [`mcp_agent/api_producao.py`](../../../mcp_agent/api_producao.py) | `app`, `verificar_api_key`, `Consulta`, `BuscaMaterias`; rotas HTTP, clientes globais, seleção de ferramenta, consultas Supabase e streaming SSE |
| [`mcp_agent/sabia_utils.py`](../../../mcp_agent/sabia_utils.py) | `normalizar_termos_busca`, `parse_resposta_sabia`, `codigos_validos_de`, `linha_uso_embeddings`, `claude_client_kwargs`, `linha_uso_claude`, `tools_para_claude`; funções testáveis sem importar os clientes globais |
| [`mcp_agent/tool_call_utils.py`](../../../mcp_agent/tool_call_utils.py) | `extrair_tool_call_texto`, `termo_materia`; recuperação de chamadas que o modelo devolve como texto |
| [`mcp_agent/jobs/databaseScript_gemini.py`](../../../mcp_agent/jobs/databaseScript_gemini.py) | Job manual de reconstrução dos embeddings Gemini da tabela `materias_vetorizadas` |
| [`mcp_agent/jobs/databaseScript.py`](../../../mcp_agent/jobs/databaseScript.py) | Job legado com `SentenceTransformer("all-MiniLM-L6-v2")`; não é a busca usada pela API atual |
| [`backend/src/services/sabia.service.ts`](../../../backend/src/services/sabia.service.ts) | `SabiaService`: cliente HTTP, limites de espera, autenticação entre serviços, normalização, sanitização e tradução de falhas para o backend |
| [`k8s.mcp-agent.Dockerfile`](../../../k8s.mcp-agent.Dockerfile) | Imagem Python 3.11, dependências de produção, usuário sem privilégios, Uvicorn com dois workers e healthcheck |

## Dois caminhos de geração coexistem

O Python expõe uma recomendação completa em `/recomendar` e `/recomendar-stream`: Sabiázinho escolhe uma ferramenta, a ferramenta lê o banco e Sabiá produz a resposta. O backend chama essas rotas por `SabiaService.analyzarInteresse` e pelo método de streaming do mesmo serviço.

No frontend, os métodos que chamam `/assistente/analyze-sabia(-stream)` (`sendMessageToSabia`, `streamMessageFromSabia` em `assistente.service.ts`) e `lib/actions/chatActions.ts` não têm chamadores desde que a página `/assistente` passou para o planejador (`/assistente/chat`); por isso a tool Python `buscar_optativas_curso` não atende mais o chat. A recomendação de optativas pela matriz no planejador está no [dossier backend](backend-api-and-motor2.md).

O backend também pode fazer a geração e a orquestração em TypeScript. Nesse caminho, `SabiaService.buscarMaterias` chama apenas `/buscar-materias`, que gera embeddings e consulta o RPC sem chamar um LLM Python. A busca é consumida pelo Darcy legado em [`services/agente/tools/materia_tools.ts`](../../../backend/src/services/agente/tools/materia_tools.ts) e pelos atuadores do orquestrador em [`services/chat/`](../../../backend/src/services/chat/). Não atribuir ao Python a persistência de conversa, as cotas do usuário ou o planejamento de formatura: essas responsabilidades estão no backend.

O caminho `POST /chat/send`, implementado por [`ChatController`](../../../backend/src/controllers/chat_controller.ts), usa `SupabaseSession` com identidade extraída do usuário autenticado e `createOrquestradorAgent`. O provider [`createMaritacaModel`](../../../backend/src/services/chat/model_provider.ts) (nome mantido por compatibilidade) devolve [`ClaudeAgentsModel`](../../../backend/src/services/chat/claude_agents_model.ts), adaptador do SDK `@openai/agents` para a Messages API, com `CLAUDE_MODELS.AGENTE` de [`config/claude.ts`](../../../backend/src/config/claude.ts) (padrão `claude-haiku-5-5`). O `sabia-4` só aparece em linhas antigas de `ai_usage_log`.

Em [`orquestrador_agent.ts`](../../../backend/src/services/chat/orquestrador_agent.ts), integralização e optativas são ferramentas do orquestrador. Grade/horário livre e módulo livre também existem no código, registrados somente quando há `apenasComOferta && curriculoCompleto && horarioLivre`. A integralização e a grade passam por wrappers de revisão; o orquestrador conserva a resposta final, usando agentes como ferramentas. As restrições acadêmicas e o protocolo textual `MONTAR_GRADE` estão nas instruções do modelo. Esse panorama representa implementação local, não comprovação de ativação nem de qualidade das respostas em produção.

## Chat da Darcy: respostas diretas — 24/11/2026

Revisão de fonte e mudanças locais do plano [`2026-11-23_darcy-respostas-diretas.md`](../../../plans/2026-11-23_darcy-respostas-diretas.md), na branch `correcao_darcyAI`, sem deploy. As medidas vêm de `npm run ia:conversas` (processo, banco do `.env`, chamadas reais à Claude) e de um teste pelo backend HTTP local.

- **Não há temperatura.** No Haiku 5.5, `temperature`/`top_p`/`top_k` fora do padrão dão 400. A alavanca é `output_config.effort`, lida por `esforcoDoChat()` (`CLAUDE_EFFORT_CHAT`, padrão `low`, inválido cai no padrão) em `claude_chat.ts` e `claude_agents_model.ts`. O thinking é adaptativo, ligado por padrão no modelo.
- **Sessão do `/chat/send`.** Desde o merge com a `release/v2.4.0` vale a sessão da release: ordem por `id` (serial) e janela de `TURNOS_NA_JANELA` turnos (`montarJanela`), no lugar do desempate por `created_at` e do `maxTurnos` desta branch. O teste de ordem dentro de um mesmo insert (o `tool_result` antes do `tool_use` dava HTTP 500) continua em `session-persistence.test.ts`.
- **Orquestrador.** Na Darcy única da release a resposta do atuador de integralização volta a passar pelo orquestrador (o `stopAtToolNames` desta branch saiu no merge: a Darcy pode combinar tools no turno). O revisor numérico usa `numerosDoTexto`, que junta o separador de milhar ("2.130"); antes ele reprovava toda resposta. `consultar_opinioes_disciplina`, `consultar_turmas_materia` (até 8 códigos) e `listar_optativas_do_curso` vêm do registry do planejador (`TOOLS_DO_REGISTRY`), medidas por `medirTool`. `consultar_integralizacao` usa `calcularIntegralizacao` (o cálculo da tela do Fluxograma) para trazer horas exigidas, que faltam e `percentualPorHoras`; o percentual do histórico se chama `percentualObrigatoriasConcluidas`, porque é por contagem de obrigatórias. O adaptador (`claude_agents_model.ts`) reenvia os blocos `thinking` só no turno atual: a assinatura deles não sobrevive ao corte de 10 turnos da sessão, e reenviá-los dava 400 da 12ª mensagem em diante. As tools dos atuadores gravam `ai_tool_calls` via `medirTool`, usando a lista `toolCalls` do contexto da pergunta. **Busca ranqueada** (desde 29/11/2026, [plano](../../../plans/2026-11-24_darcy-busca-ranqueada-optativas.md); `buscarRanqueado` em [busca_ranqueada.ts](../../../backend/src/services/agente/busca_ranqueada.ts)): `buscar_optativas` (tipo `ambos`), `buscar_modulo_livre` (tipo `modulo_livre`) e o `buscar_materias_unb` do planejador usam o mesmo helper. O Python, no modo detalhado, devolve os vetores dos termos e as candidatas do catálogo com a semelhança por termo, sem o corte em 25. O backend compara os vetores dos termos com os das optativas da matriz e das substitutas (lidos de `materias_vetorizadas`, cache de 1 hora por código), dá uma nota combinada (maior semelhança + 0,01 por termo adicional acima de 0,70, até 3) e aplica os limiares: optativa `≥ máx(0,79; melhor − 0,04)`, módulo livre `≥ máx(0,75; melhor − 0,10)`. Depois filtra antes do corte (já cursadas, equivalência, plano, turma no Montador, genéricas só no módulo livre), marca `pre_requisito_pendente` e corta por tipo: `ambos` 8 + 5, `optativas` 8, `modulo_livre` 8. O módulo livre pede 60 candidatas por termo. Sem matriz ou com o Python antigo, as três seguem o caminho anterior: o complemento pelo nome, `equivale_a` e `pre_requisito_pendente` (`1cb22f9c`, `91215ee5`) continuam como fallback. Medido com `npm run ia:busca`: 7 de 7 casos, contra 3 de 7 antes. O orquestrador também tem `listar_optativas_do_curso` (o executor do planejador, até 15 itens) para pedido sem tema. Quando o filtro de matriz zera a busca, o aviso de `buscar_optativas` separa obrigatórias da matriz (`obrigatorias_do_tema`) de matérias de outros cursos.

O contrato de resultado das tools, os fatos entre turnos, os pré-requisitos e a resolução por nome do planejador estão no [dossier backend](backend-api-and-motor2.md).

Desde 29/11/2026 (local), as três rotas de chat devolvem `nomes` (código → nome das matérias citadas na resposta, [nomes_materias.ts](../../../backend/src/services/chat/nomes_materias.ts)), e o chip do chat mostra o nome em todas as telas. Detalhes no [dossier backend](backend-api-and-motor2.md).

## Módulo livre já cursado — 04/12/2026

A tool `consultar_modulo_livre_cursado` (registry e `TOOLS_DO_REGISTRY`, `requiresPlano: false`) responde quantas horas de módulo livre o aluno já tem. O cálculo está em [modulo_livre_cursado.ts](../../../backend/src/services/agente/modulo_livre_cursado.ts) e segue a mesma regra do selo do fluxograma (cenários comuns em `backend/tests-ts/fixtures/modulo-livre-paridade.json`, rodados no Jest e no Vitest):

- entram disciplinas APR/CUMP/DISP do `fluxograma_atual` que não estão na matriz (nenhuma natureza), nem no par `codigo_equivalente` com matéria da matriz (nos dois sentidos), nem em equivalência satisfeita pelo que o aluno integralizou. Matérias em curso não somam;
- matriz: `matriz_curricular` do `fluxograma_atual` (a do fluxograma) e, sem ela, `historicos_usuarios`;
- equivalências no mesmo escopo do frontend (`filtrarEquivalenciasDoContexto`: curso + currículo > curso > global por matéria, sem vigência futura) e nos mesmos formatos (recursivo, legado `{materias, operador}`, texto em `expressao_logica`, `expressao_original` como fallback; `expressaoDeEquivalencia` em `utils/expressao_logica.ts`);
- repetível aprovada em períodos diferentes soma cada vez (dedup por código + período);
- devolve `horasCursadas`, `tetoHoras` (`matrizes.ch_maxima_componentes_eletivos`, quando a matriz informa) e `horasQueContam` (cursadas limitadas ao teto), descritas como estimativa. O rótulo vem do SIGAA ("Carga Horária Máxima de Componentes Eletivos", raspado em `DBA/scraping/scraping_ementa.py`); num caso testado, 480h fora da matriz com teto 360h bateu com a diferença de 120h no total integralizado do SIGAA;
- erro de banco e fluxograma ilegível lançam (o registry devolve `erro`); sem histórico/fluxograma devolve `sem_historico`; matriz não cadastrada, `sem_matriz`.

O perfil do orquestrador (`perfil_aluno.ts`) mostra a coluna "Complementares" do SIGAA como "complementar (atividades complementares, NÃO é módulo livre)"; antes dizia "módulo livre/complementar". O orquestrador e as regras do prompt legado (`system_prompt.ts`) mandam tirar essas horas sempre da tool e responder com o total, até 5 disciplinas e quantas restam (`COMO_RESPONDER_MODULO_LIVRE_CURSADO`).

## Contratos HTTP do serviço Python

Todas as rotas POST abaixo usam `Depends(verificar_api_key)`. O backend deve enviar `X-API-Key` igual à variável compartilhada `MCP_AGENT_API_KEY`.

| Rota | Corpo / retorno | Comportamento e limites |
|---|---|---|
| `GET /health` | `{status, service, version, commit}` | Sem autenticação. Retorna `healthy`, `Darcy AI`, versão `2.0` e `GIT_SHA`; não testa Gemini, Claude, Supabase ou validade da chave compartilhada |
| `POST /buscar-materias` | `BuscaMaterias`: `termos_busca: list[str]`, `user_id?`, `pergunta_id?`; retorna `{materias}` | Busca vetorial pura. Sem termo não vazio: HTTP 400. Falha engolida na ferramenta normalmente resulta em lista vazia, não em erro HTTP |
| `POST /recomendar` | `Consulta`: `interesse: str`, `matriz_curricular = ""`, `user_id?`, `pergunta_id?`; retorna `{success, disciplinas, resposta_completa, usage}` | Interesse vazio: HTTP 400. Optativas sem matriz: `success: false` e mensagem `Envie o historico academico`. Exceção no processamento: HTTP 500 com `detail=str(e)` |
| `POST /recomendar-stream` | Mesmo `Consulta`; resposta `text/event-stream` | Eventos JSON no campo `stage`; erro após início do stream é evento `error`, não necessariamente status HTTP de erro |

`verificar_api_key` usa `hmac.compare_digest`. Se a chave do servidor não estiver configurada, a dependência retorna 503; chave ausente/incorreta retorna 401. Os outros clientes são criados no import do módulo: configuração inválida do Supabase/Claude pode impedir a subida antes que qualquer rota responda. O fail-closed da chave não equivale a uma garantia de startup para toda combinação de variáveis ausentes.

O fluxo SSE em `recomendar_materias_stream` emite `thinking`, `searching`, `generating`, zero ou mais `disciplina`, `usage` e `done`/`error`. `disciplina.data` contém `{codigo, nome, nota, justificativa}`; `done.resultado` contém a resposta completa. `_fim` envia `usage` antes de todo término, inclusive resposta direta sem ferramenta, matriz ausente e exceção. A geração solicita `stream_options={"include_usage": True}` e trata o chunk de uso sem `choices`.

## Ferramentas e grounding

`ROUTING_PROMPT` pede exatamente uma ferramenta, mas o SDK recebe `tool_choice="auto"`; código trata resposta sem ferramenta como caminho válido. `resolver_tool_call` usa somente a primeira chamada estruturada, normaliza argumentos JSON e tenta `extrair_tool_call_texto` quando não há `tool_calls`. O fallback aceita `<tool_call>{...}</tool_call>` ou objeto JSON com `name`, inclusive `arguments` serializado como string. Ele não valida por si só uma allowlist de nomes.

| Ferramenta exposta ao roteamento | Consulta e formato da evidência |
|---|---|
| `buscar_materias_unb(termos_busca)` | `ferramenta_buscar_materias_unb`: normalização → embeddings Gemini → RPC `match_materias`; JSON de `{codigo, nome, similaridade}` |
| `buscar_optativas_curso(aviso)` | `ferramenta_buscar_optativas`: usa a `matriz_curricular` da consulta, remove sufixo de período como ` - 2025.1`, busca `matrizes.curriculo_completo` por `ilike`, toma primeiro resultado e lê `materias_por_curso` com `tipo_natureza=1`; retorna código/nome de `materias` |
| `explicar_materia(materia)` | `ferramenta_explicar_materia`: código `AAA9999` por igualdade ou nome por `ilike`, `limit(1)`; `{encontrada, nome_materia, ementa}` ou `{encontrada: false, termo}` |

Na lista de optativas, a ferramenta exclui os nomes exatos `ATIVIDADE DE EXTENSÃO` e `ATIVIDADE COMPLEMENTAR`. O prompt final pede exclusão de outras disciplinas genéricas/monitoria, ordenação por relevância, até 50 optativas ou até 15 recomendações por assunto. Esses limites/exclusões adicionais são instruções ao modelo, não filtros determinísticos implementados pelo parser.

`EXPLICACAO_PROMPT` manda usar somente nome e ementa e reconhecer ementa ausente; o modo explicação não produz cards. A geração de lista recebe os dados recuperados, mas a busca vetorial retira a ementa e o departamento do retorno do RPC antes de passar os resultados ao modelo. Assim, as justificativas de recomendação não são produzidas a partir da ementa completa nessa etapa. A busca é recuperação semântica de disciplinas, não um mecanismo geral de RAG de documentos, memória ou pesquisa web.

`parse_resposta_sabia` aceita códigos no início de linhas (incluindo marcadores e listas numeradas), deduplica por código, interpreta nota decimal com ponto/vírgula e limita a nota a 0–10; nota ausente assume 7. Nos caminhos com ferramenta de lista, `codigos_validos_de` restringe cards aos códigos do resultado recuperado. Essa defesa filtra cards, não reescreve nem valida toda a prosa de `resposta_completa`. Quando o modelo responde diretamente sem ferramenta, não há allowlist de códigos recuperados. Quando os dados da ferramenta não são uma lista JSON, `codigos_validos_de` retorna `None` e não restringe o parser. O backend ainda aplica `sanitizarDisciplinas` para código `AAA9999`, tipos de campos e escala da nota.

## Embeddings, pgvector e custos

`normalizar_termos_busca` aceita apenas lista, retira itens vazios/não strings, corta cada termo em 80 caracteres, deduplica preservando ordem e limita a quatro termos. `SabiaService.buscarMaterias` aplica o mesmo teto antes da chamada HTTP. O prompt pede quatro termos, mas a normalização pode produzir menos.

`ferramenta_buscar_materias_unb` usa `models/gemini-embedding-001`, `task_type="retrieval_query"` e `output_dimensionality=256`, com todos os termos em uma chamada. Para cada vetor, executa `match_materias` com `match_threshold=0.6` e `match_count=20`. Agrega por código normalizado, preservando a maior similaridade por código; ordena pela similaridade arredondada a duas casas e limita o retorno agregado a 25 disciplinas.

O RPC registrado em [`supabase/migrations/latest_init_from_export.sql`](../../../supabase/migrations/latest_init_from_export.sql), `public.match_materias`, consulta `materias_vetorizadas`, usa similaridade de cosseno `1 - (embedding <=> query_embedding)`, filtra estritamente `> match_threshold`, ordena por distância e limita a `match_count`. O export mostra `embedding` como `USER-DEFINED`, sem provar aqui a dimensão da coluna instalada. A dimensão compatível dos vetores, a cobertura do catálogo e a aplicação do RPC no banco remoto permanecem não verificadas.

`jobs/databaseScript_gemini.py` pagina toda a tabela `materias_vetorizadas` em blocos de 1.000, gera individualmente embeddings 256D com `retrieval_document` para `Disciplina: {nome}. Ementa: {ementa}`, acumula as linhas com embedding e faz upsert em lotes de 100. Executar esse job chama um provedor pago e grava no banco; ele não foi executado nesta revisão. Não há agendamento/autoupdate nessa pasta. O job legado gera vetores com outro modelo e deve ser tratado como histórico, não como opção intercambiável sem revalidar schema e corpus.

`_log_ai_usage_embeddings` faz insert best-effort em `ai_usage_log`. `linha_uso_embeddings` estima tokens por `ceil(len(" ".join(termos))/4)`, mínimo 1, pois o retorno de embeddings não fornece contagem de tokens nesse código. Registra modelo, endpoint, duração, sucesso, trecho dos termos de até 120 caracteres e UUIDs válidos de usuário/pergunta. IDs inválidos tornam-se `None`. Nos caminhos executados com contexto de IA, o backend manda esses IDs para agrupar busca e geração na mesma pergunta. A busca autenticada independente em `/planejamento/modulo-livre-sugestoes` não cria esse contexto nem reserva pergunta/verifica teto diário; suas embeddings podem ser registradas sem IDs. A [KB de segurança](auth-security-and-privacy.md) descreve esse limite de cobertura dos controles.

Nos caminhos `/recomendar(-stream)`, `_buscar_materias_logando` usa termos normalizados e registra o indicador de falha da ferramenta. Em `/buscar-materias`, a rota chama a ferramenta sem `estado` e grava `success=True` mesmo se ela tiver engolido uma falha; também passa os termos pré-normalização final ao logger. Uma linha de uso desse endpoint não comprova sucesso da busca nem contagem exata de embeddings. As chamadas à Claude retornam `usage` por modelo, convertido por `linha_uso_claude` na mesma conta do backend (`claude_usage.ts`): prompt = entrada equivalente a preço cheio, completion = saída, total = tokens reais; no stream o uso vem de `get_final_message()`. A persistência desse uso ocorre no backend consumidor, enquanto o Python registra diretamente o uso Gemini.

## Configuração, execução e observabilidade

| Variável | Leitura / finalidade |
|---|---|
| `ANTHROPIC_API_KEY` | Backend Node: planejador (`/assistente/chat`, `/planejamento/chat`), classificação de dificuldade e orquestrador `/chat/send` (adaptador `claude_agents_model.ts` para o SDK de agentes), pela Claude. Preços em USD e saldo: migration `20261113_ia_claude_precos_saldo.sql` (fonte; aplicação em produção exige verificação) |
| `ANTHROPIC_API_KEY` | Serviço Python (SDK `anthropic`, desde 19/11/2026; antes Maritaca, descontinuada, #430) e backend Node. No Python, `CLAUDE_MODEL_CLASSIFICACAO` escolhe o modelo do roteamento e `CLAUDE_MODEL_AGENTE` o da geração (padrão `claude-haiku-5-5` nos dois). O backend só considera a Sabiá disponível com a chave definida |
| `GOOGLE_API_KEY` | Configuração global do SDK Gemini |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Cliente de banco servidor; nunca pertencem ao frontend |
| `MCP_AGENT_API_KEY` | Chave compartilhada backend → FastAPI, carregada no startup |
| `ALLOWED_ORIGINS` | CORS, lista separada por vírgulas; padrão `http://localhost:5173,http://localhost:3000` |
| `GIT_SHA` | Commit retornado no health; presença depende da configuração de deploy |
| `SABIA_API_URL` | Variável do backend, padrão `http://localhost:8000`; não é lida pelo serviço Python |
| `SUPABASE_KEY` | Não é mais lida: os dois jobs de `jobs/` exigem `SUPABASE_SERVICE_ROLE_KEY` (e recusam `sb_publishable_`) desde a RLS em `materias_vetorizadas`, migration `20261014_rls_vetorizadas_preferencias.sql` |

`load_dotenv()` carrega configuração no módulo da API e no job Gemini. O startup imprime somente presença/ausência das variáveis, sem valores de chaves. Contudo, o código também imprime termos, matriz curricular, códigos/nome de disciplina e, no endpoint não streaming, texto completo da resposta. `ai_usage_log` inclui trecho da busca e identificadores; logs e telemetria não devem ser tratados como anônimos só porque as chaves não são impressas.

[`requirements.txt`](../../../mcp_agent/requirements.txt) inclui FastAPI `>=0.115.0`, Uvicorn `>=0.32.0`, Pydantic `>=2.11.7,<3`, `google-generativeai==0.8.3`, OpenAI `>=1.68.0`, Supabase `>=2.24.0,<2.25.0`, dotenv e requests. Não é um lockfile de todo o ambiente. Os jobs usam `tqdm`, e o legado usa `sentence_transformers`; essas dependências não constam no requirements de produção do serviço.

`start_api.sh` e equivalente Windows usam `../venv` e Uvicorn na porta 8000 com reload. `start_api_production.sh` usa quatro workers e `--no-access-log`. O Dockerfile usa dois workers, não quatro; copia os módulos Python do topo, sem incluir os jobs no runtime. O healthcheck do container consulta `/health`; sucesso comprova resposta HTTP da aplicação, não acesso aos provedores.

Em `sabia_utils.py`, o timeout de conexão com a Claude é 10 s, sem retries; roteamento não streaming usa 60 s, geração não streaming usa 240 s e geração streaming usa 90 s de leitura/inatividade. O limite de 240 s não governa `/recomendar-stream`. No backend, `SABIA_TIMEOUT_MS=360_000`, `SABIA_BUSCA_TIMEOUT_MS=15_000` e `SABIA_STREAM_IDLE_TIMEOUT_MS=120_000` delimitam a espera HTTP. A soma de 320 s calculada por `pior_caso_recomendar_s` cobre apenas roteamento/geração e conexões, não estabelece limite global para Gemini/RPC.

## Evidência de testes e limites da revisão

Executados localmente em 2026-10-07, sem chamar provedores nem importar `api_producao`:

```bash
cd mcp_agent
python3 test_sabia_utils.py       # 27/27 passaram
python3 test_tool_call_utils.py   # 7/7 passaram
```

Os testes cobrem parser de cards, notas, códigos permitidos, deduplicação, limites de termos, timeouts, relação com os tetos do backend, contexto do uso de embeddings e fallback de tool calls. Parte das verificações inspeciona AST do arquivo de API: confirma que o código contém chamadas/opções esperadas, sem exercitar a execução HTTP, autenticação, stream real ou resposta dos provedores. Quando `httpx` não está instalado, a suíte de funções puras usa um substituto mínimo para testar os valores de timeout.

O job Pytest de [`pipelineCI.yml`](../../../.github/workflows/pipelineCI.yml) executa em `DBA/tests`, não essas duas suítes de `mcp_agent`. Alterações Python disparam o filtro Python e Black/Flake8, mas isso não significa execução dos testes funcionais do serviço de IA. Nenhum teste HTTP completo do módulo, embedding real, compatibilidade instalada do RPC ou disponibilidade pública foi rodado nesta exploração.

## Documentação atual e limpeza concluída

A limpeza iniciada em 2026-10-07 substituiu os atalhos desatualizados e retirou
guias de execução obsoletos. O [manifesto de retirada](../_provenance/document-retirement.csv)
registra caminho, revisão Git, hash e destino dos documentos removidos, inclusive
`SABIA_INTEGRATION.md`. A [disposição dos planos](../_provenance/plan-disposition.csv)
conserva a relação entre propostas históricas e evidência da implementação.
Esses registros permitem recuperar o texto anterior pelo Git; não demonstram
execução de migrations, publicação ou aceitação das propostas.

| Documento / registro | Papel atual e condição verificada na fonte |
|---|---|
| [`mcp_agent/README.md`](../../../mcp_agent/README.md) | Entrada atual para HTTP/FastAPI, endpoints, autenticação, configuração, timeouts e testes puros. Usa 256D, threshold 0.6, top 20 por vetor e top 25 agregado; removeu afirmações de latência sem medição. Os detalhes técnicos estão nas seções acima |
| [Manifesto de retirada](../_provenance/document-retirement.csv), linha de `SABIA_INTEGRATION.md` | O guia de subprocesso/MCP/384D foi removido. Seu substituto é este dossier; a linha preserva revisão e hash do original, sem manter um link para arquivo inexistente |
| [`docs/chatbot-orquestrador.md`](../../chatbot-orquestrador.md) | Entrada concisa atual para `ChatController`, `SupabaseSession` e `createOrquestradorAgent`. Grade e módulo livre existem e são registrados quando `apenasComOferta && curriculoCompleto && horarioLivre`; essa condição de código não prova ativação em produção |
| [`docs/chat-agente-planejador-spec.md`](../../chat-agente-planejador-spec.md) | Entrada atual para os caminhos coexistentes: `/planejamento/chat` e `/assistente/chat` usam `PlanejadorAgenteService`; `/chat/send` usa o SDK de agentes e sessão persistida. A fonte atual define o contrato, não o título histórico de spec |

## Pendências e pontos de diagnóstico

- Os atalhos e o guia obsoleto acima foram corrigidos/retirados; mudanças futuras devem atualizar este dossier e o README a partir do código, sem reintroduzir arquitetura MCP por subprocesso ou medições de latência não executadas.
- Cobertura local desta revisão confirma 34 testes puros; cobertura CI do serviço FastAPI e integração HTTP/provedores permanecem lacunas.
- A presença de variáveis no `SabiaService.isAvailable()` e um ping `/health` com cache não confirmam credenciais válidas, vetor compatível ou êxito de recomendação. O predicado de disponibilidade do backend não exige `MCP_AGENT_API_KEY`, embora os POSTs Python exijam essa chave.
- Resultado vazio pode representar ausência de disciplinas ou erro upstream/banco engolido; investigar logs/duração e a forma de falha antes de interpretar zero resultados como verdade do catálogo.
- Ambiguidade de nome/matriz usa o primeiro registro encontrado; código não resolve homônimos ou múltiplas matrizes por ranking determinístico.
- Confirmar separadamente no ambiente alvo: imagem/commit, variáveis e rede entre serviços, schema/RPC/dimensão, atualização dos embeddings, custos/restrições do provedor e comportamento por uma requisição do usuário. Esses fatos operacionais estão desconhecidos nesta revisão.


## Marca e custo por jornada — 08/10/2026

O plano v1.1 (documento local, fora do Git) separa
importação local do PDF, geração de plano, conversa, embeddings e ferramentas.
Tarifas/modelos atuais precisam de versão e reconciliação; valores de Sabiá 3 de
agosto não fixam o preço do Sabiá 4. Cache/modos e retries têm tratamento próprio.

Explicação da recomendação e conclusão semântica não equivalem a correção acadêmica.
A marca pede acolhimento, orientação complementar e limites explícitos. Não guardar
prompt/resposta bruta na telemetria nova; nenhum modelo/cota/prompt foi alterado.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Nova biblioteca didática propõe retrieval lexical/vetorial derivado, com Voyage 4 512/1024 como candidatos de ensaio pt-BR/math/law, profiles e gerações isolados. Não altera Darcy, Gemini, materias_vetorizadas ou providers atuais. SQL/FTS transacional é navegável sem API; outbox e benchmark são futuros. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: CGU20–30k questões como envelope provisório tem custo de geração/validação separado de embedding; nenhuma API/modelo chamado para autorar conteúdo neste levantamento. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

Autores/criticos subagentes produziram/revisaram100 questões originais e cinco teorias; fontes e estimativas iniciais registradas. Não houve provider pago nem embedding Voyage. Vetores sintéticos de 512/1024 dimensões medem representação/HNSW, não recall/qualidade. DarcyHTTP atual não ganhou MCP ou integração com study. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

Benchmark editorial lexical e de embeddings locais/hosted executado sobre 110 documentos e 400 consultas, separado do Darcy. Esta etapa atualiza a evidência anterior de benchmark futuro/ausência de provider apenas para esse ensaio: não altera Gemini, `materias_vetorizadas`, prompts ou rotas existentes. Recuperar um item relevante não valida seu gabarito nem sua teoria; modelo/configuração melhores continuam condicionados ao corpus, aos rótulos e aos ensaios posteriores. SUB-ai acompanha `scripts/studies/**`, mantido por SUB-data.

Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

Somente Gemini foi chamado na nova rodada editorial sobre 110 documentos/400 consultas congelados: 001 em 512/768 e 2 em 512/768/1024. Prefixos derivados são normalizados; espaços dos modelos permanecem separados, sem mistura de vetores. Voyage/Nano/Qwen são comparadores cacheados, sem nova inferência nesta etapa. O harness não altera Darcy, embeddings acadêmicos existentes ou prompts/rotas do produto. Recuperação e thresholds não autorizam equivalência, fusão ou publicação de tópicos/material.

Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Voyage foi escolhido somente para o domínio editorial de estudos. Darcy, Gemini acadêmico e materias_vetorizadas não mudam. Reranker/lexical/índice reduzido são ensaios futuros; threshold não decide equivalência.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. IA pode refinar contratos/nós e remapear IDs a partir de inventário exato, com validação Claude independente; Voyage continua índice de descoberta. Provider/modelo/versionamento e evidência não alteram Darcy acadêmico.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. IA usa provas passadas de referência e deriva variações/gaps com fonte/family e validação Claude. Não marcar adaptação como oficial nem inferir20 famílias por20 variações; Darcy atual não mudou.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Repetições da mesma questão entram no domínio por decisão explícita; não impor10famílias/distinct. Scheduler/simulado/nota líquida não alteram80%/10. Providers escolhidos permanecem; review não chamou API.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

Editorial/MCP agora lê memberships através de resolve_adoptions, mantendo árvore/cursor/placements/CAS/validação de candidato inteiro e ownership histórico viaadoption_references. Reuso de versions limita amplificação sem cadeia recursiva de deltas. Appaluno/FSRS/telemetria usam serviço próprio e não alteram Darcy ou chamam providers. [Storage](../../nofluxo-dos-estudos/SHARED-ADOPTIONS-IMPLEMENTACAO.md) e [jornada](../../nofluxo-dos-estudos/JORNADA-LOCAL.md). Claude API permanece pendente; Sol replay local conserva sua classe distinta. Nenhum índice Voyage, rerank/BM25 produtivo, APIpaga ou runtime remoto foi ativado.

## Fechamento da revisão Estudos —13/10/2026

MCP editorial tem chaves/capabilities, validação por hash, budget e outcomeunknown bloqueando redispatch até reconciliação. Sol local_review não é aprovação Claude/semântica produtiva. Voyage foi escolhido, mas índice persistido/rerank amplo continuam futuros; Darcy existente não foi substituído. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

MCP studies_search_library usa Voyage4/512 persistido, escopo por chave/biblioteca e categorias entre releases da taxonomia. AI autoria preserva fontes/famílias/contratos e revisão Sol de packet exato. Caminho legado recusa extensões globais sem revisão detalhada; Claude API segue pendente; não altera Darcy do site. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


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

Consumidor conferido: autoria/revisão Sol separadas de validação Claude e embeddings. Nesta campanha não houve API de provider, validação ou nova indexação Voyage; referências limitam a operação efetivamente compartilhada.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): o consumidor SUB-ai conferiu a fronteira entre a autoria, a rechecagem editorial Sol de 140 questões e 50 teorias, o compilador offline e os providers. O candidato e sua aprovação final estão congelados; as 38 publicações locais, as provas de aprendizagem e dos simulados pela API e os modos adicionais foram verificados em camadas separadas. A rechecagem declara a exposição anterior às respostas e não equivale a recibo semântico Claude. Claude permanece pendente, assim como a validação de vínculos históricos fora da amostra; não há nova revisão de todo o banco.

`index_cgu_incremental.ts` fixa campanha e release, consulta drift de conteúdo antes de cada envio e preserva orçamento, jobs e evidências existentes. A execução Voyage atingiu 4.292 de 4.292 documentos prontos, com 2.788 hashes novos e zero jobs atuais pendentes, em execução ou desconhecidos. O incremento do ledger foi US$ 0,014255, o total mensal US$ 0,039345 e o teto US$ 0,50; são valores de uso/lista, sem conciliação de fatura. Indexação não representa revisão editorial adicional nem execução do assistente Darcy.

As quatro jornadas nativas e suas revisões visuais passaram no escopo observado, assim como a continuação fria Android. A retomada fria iOS também passou por recuperação do checkpoint r3; os builds normais foram restaurados nas duas plataformas e a revisão independente combinada concluiu 109 checks pass e zero bloqueios. A fixture nativa usa respostas arbitrárias dos campos públicos, rejeitando gabaritos; essa execução não usa provider nem acrescenta revisão semântica. O registro mantém essas fronteiras e o snapshot final da KB separado da cobertura de embeddings.


### Consolidação Estudos — 18/10/2026

Consumidor conferido: a consolidação preserva os artefatos editoriais/MCP e contratos de validação; não modifica o runtime Darcy nem executa revisão paga. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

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


## Autoria e revisão universitária com orçamento limitado — 19/10/2026

A expansão de Cálculo 1 usa o perfil `universidade-matematica-v1`, fontes universitárias e resoluções destinadas ao aluno. Subagentes autorizados redigem o material; requisições Anthropic independentes fazem resolução sem gabarito e auditoria posterior com teoria, solução e distratores. Não se trata de campanha CGU ou de alteração do runtime Darcy. Cada resultado deve conservar a identidade do provedor, hashes da entrada e resposta real, sem atribuir aprovação a execução incompleta.

`scripts/studies/calculo_course_api.py` é um runner síncrono de texto com ledger único privado, lock de processo, reserva pessimista, cache por hash canônico e ausência de retry automático em resultado incerto. `--execute` é necessário para enviar; o teto interno de US$45 deixa margem no limite US$50 aceito. `verify_calculo1_course.py` compara recibos com os artefatos reais, exige duas requisições distintas, resposta única correta e nenhuma pendência. Revisão cega e revisão editorial não representam prova simbólica universal; erros encontrados demandam correção e nova evidência dos arquivos alterados. O gate de todo o material passou em 19/10/2026: 28 tópicos, 840 questões novas vinculadas às revisões reais e nenhuma pendência. Os 28 mapeamentos e o ensaio operacional local passaram; a publicação e a aceitação produtivas foram registradas separadamente na seção seguinte.


O adaptador de evidência `normalize_provider_questions` exige encoding explícito e trinta chaves exatas para formatos compactos. `keyed-object-v1` reordena os registros completos de `questions_by_key`, conferindo também a chave interna. `verdict-map-v1` interpreta cada certificação explícita `pass` como aprovação da resolução e das quatro refutações, e cada `fail` como reprovação conservadora de ambas; todo fail exige achado real ligado à sua chave. Achados em itens pass, campos mistos, tipos inválidos, chaves ausentes e JSON duplicado são rejeitados. Os textos dos achados são preservados e a comparação com os registros canônicos não pode apagar reprovações ou criar passes ausentes. Vinte e cinco regressões sintéticas em `test_calculo1_provider_encoding.py` verificam essas condições; formatos antigos em array conservam sua comparação original. Esse encoding é um contrato da requisição/revisão, não licença para resumir aprovação inferida de silêncio.


`provider_body` também vincula a presença e o valor de `suggested_fixes` entre o texto real e o recibo; `reviewed` rejeita correções necessárias não resolvidas, mesmo com os outros flags aprovados. Formatos legados em que o campo não existe em nenhum dos dois lados continuam válidos. `calculo_course_review.py` prepara requisições e adapta respostas já executadas, sem enviar à API nem substituir o recibo canônico. Confere hashes de banco/projeção/requisição/resposta, modelo e término completo; preserva texto/uso e omite blocos privados de raciocínio no artefato compartilhável. Seis testes offline cobrem o helper; seu resultado é candidato a revisão, não aprovação automática.


A extensão `blind-solutions-map-v1` conserva trinta resoluções explícitas do provedor como strings `LETRA | unique/nonunique | derivação`. O adaptador valida a letra e o token de unicidade, preserva literalmente o terceiro segmento (inclusive barras de módulo), exige cobertura completa e não presume uma resposta ou aprovação ausente. `prepare-blind` envia somente chave/título/escopo e a projeção congelada de enunciados/alternativas, sem teoria, gabarito, resolução do autor ou revisão cega anterior; `adapt-blind` vincula hashes/modelo/término e produz apenas candidato para conferência. A rechecagem estrita completa passou novamente após as correções da segunda rodada; os 28 mapeamentos e o ensaio/runtime locais reais passaram, e a publicação e a aceitação produtivas foram registradas separadamente na seção seguinte.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. A autoria/revisão por API permaneceu separada da publicação. As 28 revisões e os mapeamentos congelados foram usados na publicação; `production-publish.json` e `published-proof.json` ligam a release efetiva ao pacote revisado. A aceitação operacional não muda o perfil universitário nem representa uma nova campanha CGU.

### Explicações por alternativa e prévia em gaveta — 19/10/2026

Os dois guias de autoria agora documentam etapas separadas por `---` em linha própria e cartões `:::concept Título`/`:::` para solução e cada refutação, conforme [Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md). Exigem uma transformação significativa por etapa, hipóteses/domínios corretos e erro concreto da alternativa; não permitem inventar raciocínio ausente. Conteúdo legado permanece válido em uma etapa. A mudança é de contrato editorial e leitura: não chama Claude, Darcy ou outro provedor, não altera orçamento e não reescreve bancos publicados. A prévia foi apresentada e aprovada; o deploy está autorizado após os checks, ainda sem novo recibo operacional.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): suporte a `---`/`:::concept` e exibição das cinco explicações passaram por revisão local e implantação da projeção pós-ACK. O material publicado não foi reescrito nem convertido automaticamente em etapas; a adoção do formato permanece instrução para nova autoria/revisão. Nenhuma chamada paga de IA foi executada nesta entrega. O smoke produtivo compara texto armazenado exato; não gera resposta em tempo real nem atribui a Claude/Darcy o feedback servido.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

DEC-STUDY-021 e os guias v3.3 limitam a estrutura de etapas/conceitos à resolução correta. O [Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md) foi escrito e revisado sem chamada paga: 30 leituras cegas, releitura final integral de snapshot único e 120 refutações preservadas. A seleção por tópicos serve à avaliação de métodos, sem provar qualidade estatística do banco todo. Nenhum provedor, embedding ou feedback em tempo real foi acionado; ampliar o curso e publicar são etapas posteriores.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

A expansão autorizada em DEC-STUDY-022 foi escrita e revisada por oito agentes, com revisor diferente do autor para cada banco. Todas as 1.020 soluções foram lidas integralmente e tiveram resultados derivados independentemente contra as opções; não há achados finais abertos. O achado de clareza T30Q22 foi corrigido com primeiro ciclo preservado em `reviews/history/`. Os 30 textos do piloto foram reutilizados byte a byte.

O formato `---`/`:::concept` pertence somente à resolução correta; `distractor_explanations` permanece idêntico. Os guias `autoria-v3.3` já têm esse contrato e não foram reescritos. Não houve chamada de Anthropic, embeddings, indexação de busca ou outro provedor: US$0 nesta rodada. Isso não altera o runtime Darcy nem transforma revisão por agente em revisão humana. O gate local de hashes vincula cada parecer ao banco final e rejeita auto-revisão ou achado pendente.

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

A correção mantém os documentos canônicos de conteúdo e seus hashes, reduzindo o trabalho de consultas em lote e das projeções árvore/progresso. Não há geração, embeddings, chamada de provedor ou reescrita das resoluções. A revisão independente aprovou preservação dos campos, selos e recusas. Os recibos distinguem equivalência local PostgreSQL, aplicação/rollout e HTTP produtivo, sem promover ganho de microbenchmark a resultado de produto.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Transcrição de provas — revisão delimitada de 02/11/2026

Piloto separado da Darcy executou Claude API e recolheu resultados de agente direto no mesmo contrato. Oito chamadas custaram US$0,119656 pelo uso informado, sem conciliação de fatura; custo da plataforma dos agentes diretos é desconhecido. Crítica de fidelidade cega não é solver, classificadora de tópicos nem publicador. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Consumidor conferido para Voyage Large/Lite 1024, cosseno top60 e grades nativos Jev1.14, conforme fonte atual do Avali-v2. Resposta bruta e uso são persistidos antes de interpretação, no journal cumulativo existente. Ensaios novos são offline/diretos; não houve nova chamada paga nem alteração da Darcy. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.

## Tools e atuadores do Darcy por universidade (EPIC #394, PR7) — 29/11/2026

As buscas por código e por texto do currículo das tools (`materia_tools`, `plano_tools`, `matriz_optativas.resolveIdMatriz`) e dos atuadores (`optativas`, `modulo_livre`, `grade`, este também em `materias_vetorizadas`) filtram pela universidade do aluno: a do contexto com plano, senão `universidadeDoContexto` (idUser/email do login), senão UnB; no chat da Assistente, a do usuário do token. `consultar_opinioes_disciplina` lê a view de avaliações por `id_materia`. Fora: a busca semântica do Sabiá (`/buscar-materias`, `mcp_agent`) ainda varre `materias_vetorizadas` inteira, então para o aluno da UFRN ela devolve códigos da UnB até a F6.
