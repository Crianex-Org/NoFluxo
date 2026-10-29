# Auditoria de rastreamento de consumo de IA

Data: 2026-10-28 · Escopo: `backend/`, `mcp_agent/`, `scripts/`, `DBA/`, `frontend/`, `supabase/migrations/`.
Método: leitura estática do código na `main` (working tree). Nenhum código foi alterado e nenhum pacote instalado.
Limite: não foi consultado o banco de produção. O conteúdo atual de `ai_pricing` e o que de fato existe em `ai_usage_log` não foram verificados.

## 1. Mecanismo atual de rastreamento

### Armazenamento
Tabela `public.ai_usage_log`, com colunas acrescentadas em migrations sucessivas:

| Coluna | Origem |
|---|---|
| `endpoint`, `model`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `duration_ms`, `success`, `request_excerpt` (120 caracteres) | baseline |
| `user_id`, `pergunta_id` | `20260929_darcy_cota.sql` |
| `erro_codigo` (marcador `ai_sem_creditos`) | `20260930_ai_saldo.sql` |

O custo não é gravado. `get_ai_cost_metrics(p_days)` faz `LEFT JOIN ai_pricing p ON p.model = l.model` e calcula o custo na leitura (`20260929b_dashboard_rastreabilidade.sql`). Modelo sem linha em `ai_pricing` aparece em `modelos_sem_preco`. O saldo da Maritaca (`20260930_ai_saldo.sql`) soma o custo apenas dos modelos cobrados do crédito da Maritaca.

### Interface padrão (TypeScript)
`backend/src/utils/ai_usage_logger.ts`:

- `logAiUsage({ endpoint, durationMs, success, requestExcerpt, usage?: LlmUsage[], userId?, perguntaId?, modeloPadrao?, erro? })`.
  - É fire-and-forget e nunca lança.
  - Insere uma linha por chamada ao modelo (`usage[]`).
  - Se `usage` vier vazio, grava uma linha com 0 tokens, para a requisição e a falha não sumirem.
- `LlmUsage = { model, prompt_tokens, completion_tokens, total_tokens }`.
- `executarComContextoIA(ctx, fn)` usa `AsyncLocalStorage` para propagar `userId` e `perguntaId` a serviços chamados no meio da pergunta.
- `anexarUsageParcial` / `usageParcialDoErro` carregam o uso já cobrado quando a pergunta falha no meio.
- `usageDoAgente` converte o `RunContext.usage` do `@openai/agents` em `LlmUsage[]`.
- `utils/ragflow_usage.ts` traz o adaptador do RAGFlow.

### Interface padrão (Python, `mcp_agent`)
Não há wrapper compartilhado. O contrato é manual:

- Os endpoints `/recomendar` e `/recomendar-stream` acumulam `usage_calls` com `_coletar_usage(resp, modelo)`. O nome do modelo é um literal (`"sabiazinho-4"`, `"sabia-4"`).
- Esses endpoints devolvem o uso ao backend (JSON `usage`, ou evento SSE `usage`), e quem grava é o `logAiUsage` do `assistente_controller.ts`.
- Embeddings Gemini: `_log_ai_usage_embeddings` grava direto no Supabase com `linha_uso_embeddings` (`sabia_utils.py:117`). O modelo é `gemini-embedding-001` e os tokens são estimados como `len(texto)/4`, porque a API não os devolve.

### O que um recurso precisa fazer hoje para ser auditado
Chamar `logAiUsage` (ou inserir em `ai_usage_log`) manualmente depois de cada chamada, com um `endpoint` em texto livre e um `model` que bata com `ai_pricing.model`. Nada força isso: não há middleware, decorator, interceptor de cliente HTTP nem teste que falhe quando surge uma chamada de LLM sem log.

## 2. Inventário de recursos e ferramentas de IA

| Módulo | Arquivo(s):linha | Provedor / modelo / protocolo | Status | Gaps |
|---|---|---|---|---|
| Chat Darcy (orquestrador + atuadores integralização, optativas, grade, módulo livre; revisor) | `controllers/chat_controller.ts:96-130`; `services/chat/orquestrador_agent.ts:139`; `services/chat/sub_run.ts`; `services/chat/model_provider.ts:20`; `services/chat/actuators/*.ts` | Maritaca `MARITACA_MODELS.AGENTE`, via `@openai/agents` + SDK `openai` (Chat Completions) | **Rastreado** (`chat-send`) | O uso vem do `RunContext.usage`. Sub-execuções com revisor somam o uso ao pai via `sub_run.ts`. Qualquer `run()` novo sem esse helper fica fora. |
| Chat do planejador | `controllers/PlanejamentoController.ts:791,880`; `services/planejador_agente.service.ts:97-160` | Maritaca `AGENTE`, `fetch` direto em `MARITACA_URL` | **Rastreado** (`planejamento-chat`) | `usage` ausente na resposta vira linha com 0 tokens (`:143`). |
| Avaliação de dificuldade (lazy load do plano) | `services/dificuldade_agente.service.ts:300-330,422` | Maritaca `CLASSIFICACAO`, `fetch` direto | **Rastreado** (`planejamento-gerar-plano-dificuldade`) | Soma tokens só das respostas OK. Uma resposta com `usage` ausente soma 0 sem aviso. |
| Assistente `/assistente/chat` | `controllers/assistente_controller.ts:199,224` | Maritaca (via `PlanejadorAgenteService`) | **Rastreado** (`assistente-chat`) | Mesmo gap do planejador. |
| Recomendação Sabiá `/analyze-sabia` (+ stream) | `controllers/assistente_controller.ts:338-461`; `services/sabia.service.ts:243,309,393`; `mcp_agent/api_producao.py:539,674` | Maritaca `sabiazinho-4` (roteamento) e `sabia-4` (geração), SDK `openai` no Python | **Rastreado** (`analyze-sabia`, `analyze-sabia-stream`) | O modelo é literal no Python, sem constante compartilhada com `config/maritaca.ts`. Uso devolvido por JSON/SSE: se o evento `usage` não chegar, a linha sai com 0 tokens. Não verifiquei o caminho de exceção do `/recomendar`. |
| Embeddings Gemini da busca de matérias | `mcp_agent/api_producao.py:310,385-400,513-530`; `mcp_agent/sabia_utils.py:117` | Google `gemini-embedding-001` | **Parcialmente rastreado** (`buscar-materias` e o endpoint do `/recomendar`) | Tokens **estimados** (`len/4`), não medidos. A linha só existe se houver termo válido. A gravação direta no Supabase não passa pelo `logAiUsage`. |
| RAGFlow `/analyze` | `controllers/assistente_controller.ts:66-100`; `services/ragflow.service.ts:52,94`; `utils/ragflow_usage.ts` | RAGFlow (HTTP, `axios`). LLM interno desconhecido | **Parcialmente rastreado** (`analyze`) | Modelo fixo `ragflow`, sem preço em `ai_pricing` (o dashboard mostra "sem preço"). Tokens só se a resposta trouxer `usage`. O custo real do LLM por trás é invisível. |
| Validador editorial Anthropic | `services/studies/validator.ts:58-93`; usado em `studies-mcp.ts:34` e `services/studies/editorial.ts:463-487` | Anthropic `claude-sonnet-4-6`, `fetch` direto em `/v1/messages` | **Não rastreado no `ai_usage_log`** | Tem contabilidade própria (`study.validation_jobs`, `study.validation_budget`, em microusd, com reserva e liquidação), invisível no painel. Moeda diferente (USD contra BRL do painel). Preços fixos no código (US$3/15 por milhão). |
| Busca semântica de Estudos (Voyage) | `services/studies/search.ts:5-18,27-51`; `migrations/202610120014_study_search.sql:3` | Voyage `voyage-4` (embeddings, 512 dimensões) | **Não rastreado no `ai_usage_log`** | Ledger próprio em `study.search_jobs`, teto mensal US$0,50. O custo existe, mas não chega ao painel. |
| Servidor MCP editorial | `backend/src/studies-mcp.ts:41-95` (`McpServer`, stdio, `registerTool`/`registerResource`) | MCP (servidor) | **Não aplicável / sem telemetria** | O servidor em si não chama LLM, mas as tools disparam o validador Anthropic e a busca Voyage (linhas acima). Nenhuma invocação de tool é logada. Nenhum cliente MCP encontrado no código. |
| Validação de revisão local (`AgentReviewValidator`, perfil `claude-code-subagent`) | `services/studies/agent-review.ts:28`; `studies-mcp.ts:30-34` | Subagente Claude Code local, sem chamada de API pelo app | **Sem telemetria** | O custo é fora do app (assinatura/uso do operador). Só vale registrar se o objetivo for contabilizar horas e tokens da revisão. |
| Scripts de conteúdo de Estudos (Anthropic) | `scripts/studies/calculo_course_api.py:29,289-305`; `calculo_course_review.py` | Anthropic `/v1/messages` | **Não rastreado no `ai_usage_log`** | Estimativa e custo reais em arquivo local (`actual_cost`). Uso de operador/CI. |
| Embeddings Gemini em lote (Estudos) | `scripts/studies/embed_gemini.py:45,139,268,414-430` | Google Gemini embedContent (HTTP) | **Não rastreado no `ai_usage_log`** | Ledger e pacing próprios (`reported_tokens`, `token_cost_basis`). |
| Job de embeddings das matérias | `mcp_agent/jobs/databaseScript_gemini.py:35,69` | Google `gemini-embedding-001` | **Não rastreado** | Job offline. Sem log, mesmo sendo custo real de Gemini. |
| Frontend | `frontend/src/lib/**` | — | Sem chamadas diretas a provedores | Os arquivos que casaram são UI de dashboard e do chat (via backend). Varredura por texto, não leitura completa de cada arquivo. |
| `DBA/` | — | — | Sem uso de IA encontrado | Nenhum SDK ou endpoint de LLM no Python de `DBA/`. |

## 3. Impacto no dashboard de custos

O fluxo de usuário final (Darcy, planejador, assistente, Sabiá) está coberto e é o de maior volume. As lacunas relevantes são:

1. **Anthropic (validador editorial)**: é o provedor mais caro por chamada (`max_tokens` 8000, reserva por lote). Custo em USD num ledger separado, ausente do painel e do saldo.
2. **Voyage (busca de Estudos)**: baixo valor absoluto (teto US$0,50/mês), mas é um terceiro provedor sem visibilidade central.
3. **Gemini embeddings**: contado de forma aproximada e só no caminho de runtime. Jobs de lote (`databaseScript_gemini.py`, `embed_gemini.py`) ficam de fora.
4. **RAGFlow**: aparece como chamada, mas com custo R$ 0 ou "sem preço" (a rota `analyze` real). O gasto do LLM interno é desconhecido.
5. **Fragilidade geral**: o painel depende de (a) o `model` bater exatamente com `ai_pricing.model`, e (b) a gravação ser manual. Os dois falham em silêncio. Não verifiquei quais modelos estão em `ai_pricing` hoje: nenhuma migration do repositório semeia a tabela.

O custo de **ferramentas MCP** (invocações) é inexistente no painel: nenhuma tool do servidor `studies-mcp` registra contagem, duração ou sucesso.

## 4. Recomendações e plano de ação

### Checklist sequencial (prioridade decrescente)
1. **Verificar `ai_pricing`** em produção: deve existir linha para `sabiazinho-4`, `sabia-4`, `MARITACA_MODELS.AGENTE`, `MARITACA_MODELS.CLASSIFICACAO`, `gemini-embedding-001`. Decidir entre preço para `ragflow` e remover o modelo fixo.
2. **`services/studies/validator.ts` (`ClaudeValidator.validate`)**: após ler `body.usage`, chamar `logAiUsage({ endpoint: 'studies-validator', usage: [{ model: 'claude-sonnet-4-6', … }] })`. É preciso resolver a moeda: `ai_pricing` tem `currency` por linha, mas a função usa `max(currency)`. Definir como converter USD para BRL ou separar por moeda.
3. **`services/studies/search.ts` (`VoyageEmbedding.embed` / `embedBatch`)**: registrar `usage.total_tokens` com `model: 'voyage-4'`. Mesmo cuidado de moeda.
4. **`mcp_agent/jobs/databaseScript_gemini.py` e `scripts/studies/embed_gemini.py`**: gravar uma linha de lote por execução, com `endpoint` identificando o job. Usar `usageMetadata.promptTokenCount` quando existir, em vez de `len/4`.
5. **`scripts/studies/calculo_course_api.py`**: decidir se o gasto de operador entra no painel. Se sim, registrar `usage` real em `ai_usage_log`.
6. **`studies-mcp.ts`**: se for desejável contar uso de MCP, instrumentar o helper `tool(...)` (`:48`) com nome da tool, duração e sucesso. É um único ponto de passagem.
7. **RAGFlow**: obter o modelo e os tokens reais do serviço, ou registrar em outra tabela e documentar a lacuna.
8. **Consolidar nomes de modelo**: o Python usa literais (`"sabiazinho-4"`, `"sabia-4"`). Mover para uma constante compartilhada ou validar contra `ai_pricing` na inicialização.

### Padrão arquitetural sugerido
- **Um único wrapper por linguagem, e proibir o acesso direto**:
  - TS: `callLlm({ provider, model, endpoint, … })` ou um `fetch` instrumentado, que lê `usage` da resposta e chama `logAiUsage`. Nada fora dele pode importar `openai`, `fetch` para hosts de IA ou `@anthropic-ai`.
  - Python: decorator/context manager que envolve `client.chat.completions.create` e `genai.embed_content`, com a mesma tabela.
- **Para o SDK `openai` e o `@openai/agents`**: injetar um `fetch` customizado no cliente (`new OpenAI({ fetch })`), assim todo run é medido sem depender do chamador.
- **Teste de contrato no CI**: um teste que faz grep por `chat.maritaca.ai`, `api.anthropic.com`, `api.voyageai.com`, `generativelanguage.googleapis.com`, `embed_content` e `registerTool`, e falha se o arquivo não estiver na lista de módulos instrumentados. Isso fecha o problema de "novo recurso esquecido".
- **Validar o modelo na gravação**: ao inserir em `ai_usage_log`, checar se o `model` existe em `ai_pricing` e avisar nos logs quando não existir.
- **Enum de `endpoint`**: lista central de nomes em vez de texto livre, para o painel agrupar com consistência.

## 5. Segunda verificação: caminhos Maritaca de maior volume (2026-10-28)

Releitura de todo caminho que chega à Maritaca: Darcy, planejador, assistente e montador de grade, com atuadores, revisores e caminhos de erro. Há três pontos de entrada diretos (`config/maritaca.ts`): o SDK `openai` via `chat/model_provider.ts`, o `fetch` em `planejador_agente.service.ts:104` e o `fetch` em `dificuldade_agente.service.ts:300`. Mais o cliente `openai` do `mcp_agent` (Sabiá). Não encontrei nenhum outro.

### Confirmado como rastreado (por leitura de código)
| Caminho | Como o uso chega ao `ai_usage_log` |
|---|---|
| Darcy `chat-send`: orquestrador, `buscar_optativas` e `buscar_modulo_livre` (`asTool`) | `RunContext` criado no controller e passado ao `run()`. Log no sucesso e no `catch` (`chat_controller.ts:96-130`). |
| Atuadores com revisor (`consultar_integralizacao`, `recomendar_por_horario_livre` = montador de grade) | `runSubAgente` soma o uso da sub-execução ao pai num `finally`, inclusive a reexecução após reprovação do revisor (`sub_run.ts`). |
| Revisores (`revisor_numerico_integralizacao`, `revisor_horario_grade`) | Não chamam LLM. São heurísticas em código, então não há custo escondido. |
| Chat do planejador e `/assistente/chat` | `usageCalls` acumulado por chamada. O serviço é instanciado por requisição (`PlanejamentoController.ts:817`, `assistente_controller.ts:152`), sem corrida entre usuários. Falhas levam o uso parcial (`anexarUsageParcial`). Comando direto `/turmas` não loga, de propósito, porque não chama LLM. |
| Dificuldade de matérias (`gerar-plano`) | Atribuído ao usuário via `executarComContextoIA` (`PlanejamentoController.ts:736`). Loga só se houve chamada de LLM. |
| Sabiá (`analyze-sabia`, `analyze-sabia-stream`) | Python devolve o uso por JSON/SSE. O stream usa `include_usage`. |

Os testes `revisor-fase3.test.ts` e `orquestrador-fase2.test.ts` afirmam que o uso das sub-execuções e do `asTool` soma no run do pai. Não os executei: `node_modules` não está instalado neste ambiente. Também não pude ler o código do `@openai/agents` para confirmar o comportamento do `asTool`, apenas os testes.

### Lacunas reais encontradas (todas subcontam tokens, nenhuma omite a chamada)
1. **Sabiá `/recomendar` (não-stream) perde o uso em qualquer exceção.** `mcp_agent/api_producao.py:665-666` faz `raise HTTPException(500)` e descarta `usage_calls`. Se a geração `sabia-4` (a parte cara) falha depois do roteamento `sabiazinho-4` já cobrado, o backend recebe um erro HTTP sem uso e grava uma linha com 0 tokens. O stream trata isso com `_fim()`; o não-stream não.
2. **Sabiá stream abortado pelo aluno.** O evento `usage` só sai em `_fim()`. Se o cliente fecha a conexão, o generator é encerrado sem passar por ele (`GeneratorExit` não é capturado por `except Exception`). A linha sai com `usage` vazio, ou seja, 0 tokens, apesar da Maritaca já ter cobrado o roteamento e parte da geração (`assistente_controller.ts:330-342`).
3. **Fallback silencioso de 0 tokens em todos os caminhos.** `planejador_agente.service.ts:143` (só um `logger.warn`) e o fallback do stream (`assistente_controller.ts:357-366`) gravam linha com 0 tokens quando a Maritaca não devolve `usage`. A chamada aparece como contada com custo R$ 0, e o painel não distingue "gratuito" de "sem medição". Em `dificuldade_agente.service.ts:327-331` nem o aviso existe.
4. **Modelo em literal no Python.** `"sabiazinho-4"` e `"sabia-4"` estão hardcoded em `api_producao.py`, enquanto o TS usa `MARITACA_MODELS`. Hoje coincidem. Se a Maritaca trocar a versão e só um lado for atualizado, o custo vai para um `model` sem preço em `ai_pricing`.
5. **`POST /planejamento/modulo-livre-sugestoes`** (montador de grade, painel "Situação"). A busca semântica roda **sem** `executarComContextoIA` (`PlanejamentoController.ts:961`). As embeddings Gemini são logadas pelo Python, mas com `user_id` e `pergunta_id` nulos, então a linha fica órfã no dashboard. Não gasta Maritaca e não passa pela cota; é só atribuição.
6. **Retries da Maritaca no `fetch` de dificuldade.** Respostas 429 repetidas não somam tokens (a Maritaca não cobra 429), então sem impacto. Registro apenas porque a lógica depende de a resposta de erro não ser cobrada.

### Conclusão desta verificação
Toda chamada que chega à Maritaca nos quatro recursos passa por algum registro, com sucesso e com falha. Os desvios são de **precisão**: tokens zerados em falhas do `/recomendar` e em streams abortados, e uma busca do montador sem usuário. Nenhuma chamada fica fora do log.

### Correções sugeridas (sem implementar)
1. `/recomendar`: capturar a exceção e responder 200 com `{success: false, error, usage: usage_calls}`, ou anexar `usage_calls` ao `detail` do `HTTPException`. O backend já aceita `result.usage` com `success: false` (`assistente_controller.ts:421`).
2. Stream abortado: tratar `GeneratorExit` no `generate()` (`finally`) e registrar o `usage_calls` coletado até ali, por exemplo gravando no Supabase direto, já que o cliente não receberá o evento.
3. Marcar linhas sem medição (por exemplo `erro_codigo = 'usage_ausente'`, ou coluna `estimado`) em vez de gravar 0 tokens indistinguível de custo zero.
4. Envolver `modulo-livre-sugestoes` em `executarComContextoIA({ userId })` como o `gerar-plano` já faz.
5. Exportar os nomes de modelo do Python a partir de uma única fonte, ou validar contra `ai_pricing` na inicialização.

## Pontos não verificados
- Estado real de `ai_pricing` e volume por `endpoint` em produção.
- Caminhos de exceção de `/recomendar` e `/recomendar-stream` quanto ao `usage` parcial.
- Leitura completa de cada arquivo do frontend (a busca foi por padrões de texto).
- Branch `feat/app-mobile-flutter` (fora da main).
