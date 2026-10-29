# Plano de ação: rastreamento de uso da Maritaca AI

Base: `AUDITORIA_RASTREAMENTO_IA.md` (seções 2 e 5). Escopo: **apenas Maritaca** (`sabia-4`, `sabiazinho-4`), que é o que o dashboard e o saldo (`ai_saldo_config.modelos_maritaca`) rastreiam. Anthropic, Voyage, Gemini em lote e RAGFlow ficam fora.

Nenhum item abaixo foi implementado. Cada tarefa tem arquivo, mudança, teste e critério de aceite.

## Premissas verificadas
- Toda chamada à Maritaca já gera pelo menos uma linha em `ai_usage_log`. O problema é a **precisão dos tokens**, não a ausência de registro.
- O dashboard conta perguntas por `count(DISTINCT pergunta_id)` (`20260929b_dashboard_rastreabilidade.sql:145`), então linhas extras com o mesmo `pergunta_id` não inflam a contagem de perguntas, mas inflam `requisicoes`, `falhas` e o indicador de linhas com `total_tokens = 0` (`:154`).
- Python (`mcp_agent`) e backend são **deployados separadamente**. Toda mudança de contrato precisa funcionar nas duas ordens de deploy.

## Ordem de execução

| # | Prioridade | Tarefa | Risco | Esforço |
|---|---|---|---|---|
| 1 | P0 | `/recomendar` devolve o uso mesmo em erro | baixo | pequeno |
| 2 | P0 | Stream do Sabiá abortado registra o uso coletado | médio | médio |
| 3 | P1 | Distinguir "sem medição" de "custo zero" | médio (toca o dashboard) | médio |
| 4 | P2 | Atribuir `modulo-livre-sugestoes` ao usuário | baixo | pequeno |
| 5 | P2 | Fonte única dos nomes de modelo | baixo | pequeno |
| 6 | P3 | Teste de contrato contra novas chamadas à Maritaca | baixo | pequeno |

Os itens 1, 4, 5 e 6 são independentes e podem ir em PRs separados. O 3 depende de decisão de produto (ver a pergunta aberta).

---

## Tarefa 1 (P0): `/recomendar` não pode descartar o uso em erro

**Problema.** `mcp_agent/api_producao.py:665-666`: `except Exception: raise HTTPException(500)` descarta `usage_calls`. Se o roteamento (`sabiazinho-4`) foi cobrado e a geração (`sabia-4`, a parte cara) falhou, o backend recebe HTTP 500 sem corpo útil e grava uma linha com 0 tokens.

**Mudança (Python).**
- Trocar o `raise HTTPException` por retorno JSON com status 200: `{"success": false, "error": str(e), "disciplinas": [], "resposta_completa": "", "usage": usage_calls}`. Esse é o mesmo formato que o ramo "Envie o historico academico" (`:603-609`) já devolve.
- Manter `HTTPException` apenas para falhas anteriores a qualquer chamada à Maritaca (validação de entrada), onde não há uso a perder.

**Mudança (backend).** Nenhuma necessária: `assistente_controller.ts:421-435` já faz `logarFalha(result.usage, result.error)` quando `result.success` é falso, e `sabia.service.ts:265` já separa os dois casos. Confirmar que a mensagem de erro cru continua sem vazar ao cliente (`isMensagemSabiaPublica`, `registrarFalha` já tratam).

**Compatibilidade de deploy.** Backend novo + Python antigo: sem mudança de comportamento. Python novo + backend antigo: o backend antigo já lê `result.success === false`. Qualquer ordem funciona.

**Teste.**
- `mcp_agent`: teste com o cliente Maritaca mockado para a 2ª chamada lançar exceção; esperar corpo com `success: false` e `usage` contendo a linha do `sabiazinho-4`.
- Backend: caso em `tests-ts/assistente-erros.test.ts` com resposta `{success:false, usage:[...]}`; esperar `logAiUsage` com esses tokens, `success:false` e a pergunta estornada.

**Aceite.** Uma falha na geração produz uma linha com `prompt_tokens > 0` do roteamento, em vez de 0.

---

## Tarefa 2 (P0): stream abortado pelo aluno

**Problema.** O evento `usage` só sai em `_fim()` (`api_producao.py:705-708`). Quando o cliente fecha a conexão, o Starlette encerra o generator no ponto do `yield` com `GeneratorExit`, que `except Exception` não captura. O uso coletado é perdido e o backend grava 0 tokens (`assistente_controller.ts:330-342`), mesmo com o roteamento e parte da geração já cobrados.

**Mudança (Python).**
- Em `generate()`, acrescentar `finally` que detecta término anormal (flag `finalizado = False` posta em `True` dentro de `_fim`). Se não finalizou e `usage_calls` não está vazio, gravar diretamente em `ai_usage_log` via `supabase`, reaproveitando o padrão de `_log_ai_usage_embeddings` (best-effort, nunca lança).
- A linha usa `endpoint = "analyze-sabia-stream"`, `success = False`, `user_id`/`pergunta_id` de `consulta`, e o `usage_calls` coletado.
- Limitação conhecida: se o aluno sai durante a geração, o chunk final de `usage` (`include_usage`) não chega, e a geração parcial fica sem contagem. O roteamento, que é completo, passa a ser registrado. Para a geração parcial, estimar `completion_tokens` por `len(resposta_texto)/4`, marcando como estimado (ver Tarefa 3).

**Mudança (backend).** Evitar linha duplicada: hoje o ramo `aborted` (`:330-342`) grava uma linha 0 tokens. Opções:
- **A (recomendada):** manter a linha do backend como registro da requisição (falha, sem tokens) e deixar a linha do Python carregar os tokens. As duas têm o mesmo `pergunta_id`, então a contagem de perguntas não muda. Efeito colateral aceitável: `requisicoes` conta duas linhas, e uma delas aparece no indicador de 0 tokens.
- B: o backend deixa de gravar no ramo `aborted` e confia no Python. Mais limpo, mas se a gravação do Python falhar (rede, chave), a requisição some do dashboard.

**Teste.** Teste Python que consome o generator, chama `.close()` depois do 1º `yield` e verifica a linha inserida (supabase mockado). Teste no backend para o ramo `aborted` mantendo o comportamento atual.

**Aceite.** Abrir `analyze-sabia-stream` e fechar a conexão após o evento `thinking` deixa pelo menos uma linha com os tokens do `sabiazinho-4`.

**Risco.** O `finally` roda também no encerramento normal; a flag `finalizado` evita gravação dupla. Cobrir com teste do caminho feliz (nenhuma gravação extra).

---

## Tarefa 3 (P1): "sem medição" distinto de "custo zero"

**Problema.** Quando a Maritaca não devolve `usage`, três pontos gravam 0 tokens sem sinalizar: `planejador_agente.service.ts:143` (só `logger.warn`), o fallback do stream (`assistente_controller.ts:357-366`) e `dificuldade_agente.service.ts:327-331` (nem aviso). No dashboard isso parece custo zero.

**Pergunta aberta (decisão do mantenedor).** Como marcar a linha?
- **Opção 1 (recomendada):** reutilizar `ai_usage_log.erro_codigo` com o valor `usage_ausente`. A coluna já existe (`20260930_ai_saldo.sql:74`), o `logAiUsage` já a grava só quando há marcador, e não exige migration. Cuidado: `erroCodigoDoErro` hoje só marca falha (`params.success ? null : …`), então é preciso aceitar marcador também em linhas de sucesso, sem acionar o alerta de saldo, que lê só `ai_sem_creditos`.
- Opção 2: coluna nova `usage_medido boolean`. Mais explícita, exige migration e atualização de `get_ai_cost_metrics`.

**Mudança (com a Opção 1).**
- `LlmUsage` ganha campo opcional `medido?: boolean` (default `true`).
- Os três pontos acima passam `medido: false` ao registrar sem `usage`.
- `logAiUsage` grava `erro_codigo = 'usage_ausente'` quando alguma chamada tem `medido === false` e não há outro marcador.
- Dashboard: o indicador de linhas com `total_tokens = 0` (`:154`) passa a separar "sem medição" (`erro_codigo = 'usage_ausente'`) de zeros legítimos. Isso é uma alteração em `get_ai_cost_metrics`, que precisa de migration e de teste PGlite em `tests-ts/db/dashboard-rastreabilidade.pglite.test.ts`.

**Teste.** Unitário do `logAiUsage` (linha marcada); caso do planejador com resposta sem `usage`; PGlite para o indicador.

**Aceite.** Uma resposta da Maritaca sem `usage` produz linha marcada, e o dashboard a mostra separada.

**Risco.** Mexer na função SQL do dashboard exige aplicar a migration manualmente no SQL Editor (convenção do repositório) **antes** do deploy do backend, como na `20260930`.

---

## Tarefa 4 (P2): `modulo-livre-sugestoes` sem usuário

**Problema.** `PlanejamentoController.ts:961` chama `sugerirModuloLivre` fora de `executarComContextoIA`; as embeddings Gemini saem com `user_id` e `pergunta_id` nulos. Não é Maritaca, mas é o fluxo do montador de grade, e a linha fica órfã.

**Mudança.** Antes do `try`, obter o usuário com `autenticarUsuarioIA(req)` (o `gerar-plano` já faz isso, `:735`) e envolver a chamada em `executarComContextoIA({ userId: usuarioIA?.id }, …)`. Sem `perguntaId`, porque não gasta cota.

**Teste.** Caso que verifica o corpo enviado ao `/buscar-materias` contendo `user_id`.

**Aceite.** As linhas de `buscar-materias` desse endpoint passam a ter `user_id`.

---

## Tarefa 5 (P2): fonte única dos nomes de modelo

**Problema.** Python usa `"sabiazinho-4"` e `"sabia-4"` como literais (`api_producao.py:583,645,726,800`), enquanto o TS usa `MARITACA_MODELS`. A própria `config/maritaca.ts` registra que a Maritaca já descontinuou um modelo.

**Mudança.**
- Python: constantes `MODELO_ROTEAMENTO` e `MODELO_GERACAO` lidas de variáveis de ambiente com default atual, usadas em todas as chamadas e nos `_coletar_usage`.
- Teste de contrato no backend ou no Python que compara os defaults com `MARITACA_MODELS` e com o `DEFAULT` de `ai_saldo_config.modelos_maritaca`.

**Aceite.** Trocar a versão do modelo exige mudar um valor por lado, e o teste falha se eles divergirem.

---

## Tarefa 6 (P3): teste de contrato contra novas chamadas à Maritaca

**Objetivo.** Impedir que uma nova chamada à Maritaca surja sem log.

**Mudança.** Teste Jest (`backend/tests-ts/`) que varre `backend/src` e falha se encontrar `MARITACA_URL`, `chat.maritaca.ai` ou `createMaritacaModel` fora desta lista: `planejador_agente.service.ts`, `dificuldade_agente.service.ts`, `chat/model_provider.ts`, `chat/actuators/*`, `chat/orquestrador_agent.ts`, `chat/darcy_agent.ts`. Quem adiciona um novo ponto é forçado a editar a lista, e a revisão pergunta onde está o `logAiUsage`.
Equivalente em `mcp_agent` para `client_maritaca.` / `chat.completions.create`.

**Aceite.** Adicionar uma chamada nova à Maritaca em arquivo não listado faz o CI falhar.

---

## Validação pós-deploy (SQL somente leitura)

Rodar no SQL Editor depois de uma semana de tráfego:

```sql
-- Proporção de linhas Maritaca sem tokens, por endpoint
SELECT endpoint, count(*) AS linhas,
       count(*) FILTER (WHERE total_tokens = 0) AS zeradas,
       round(100.0 * count(*) FILTER (WHERE total_tokens = 0) / count(*), 1) AS pct
FROM public.ai_usage_log
WHERE model IN ('sabia-4', 'sabiazinho-4')
  AND created_at > now() - interval '7 days'
GROUP BY endpoint ORDER BY pct DESC;
```

Metas: `analyze-sabia` e `analyze-sabia-stream` com `pct` visivelmente menor que antes das tarefas 1 e 2; zeradas restantes explicáveis por `erro_codigo = 'usage_ausente'` (tarefa 3). Registrar o valor de antes da mudança como linha de base.

## Fora do escopo
Anthropic (validador editorial), Voyage, Gemini em lote, RAGFlow, servidor MCP, unificação em wrapper de cliente HTTP. Continuam descritos na auditoria como lacunas de provedores que o dashboard não rastreia.

## Pontos que dependem do mantenedor
1. Opção 1 ou 2 da Tarefa 3 (marcador via `erro_codigo` ou coluna nova).
2. Opção A ou B da Tarefa 2 para a linha do backend no ramo `aborted`.
3. Autorização para aplicar a migration da Tarefa 3, se a Opção 1 incluir o ajuste do dashboard. Nada é publicado nem aplicado sem essa autorização.
