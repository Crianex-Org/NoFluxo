# Auditoria do cálculo de custo do dashboard de IA (Maritaca)

Data: 2026-10-28 · Método: leitura das migrations (`20260929_darcy_cota.sql`, `20260929b_dashboard_rastreabilidade.sql`, `20260930_ai_saldo.sql`), do frontend do dashboard e comparação com a tabela de preços oficial da Maritaca.
Limite: **não tenho acesso ao banco.** Os valores reais de `ai_pricing` não foram verificados. A seção 4 traz as consultas para isso.

## 1. Como o custo é calculado hoje

Em `get_ai_cost_metrics`, `darcy_custo_ia_hoje` e `ai_saldo_status_em` a fórmula é a mesma:

```
custo = (prompt_tokens / 1000) * ai_pricing.input_per_1k
      + (completion_tokens / 1000) * ai_pricing.output_per_1k
```

com `LEFT JOIN ai_pricing p ON p.model = l.model`. Modelo sem linha ou com preço 0 entra como R$ 0 e aparece no alerta "sem preço". A fórmula em si está correta e é consistente nas três funções. O saldo estimado é `saldo informado + recargas − custo calculado desde o registro` (`20260930_ai_saldo.sql`).

## 2. Tabela oficial da Maritaca (consultada hoje)

Fonte: [docs.maritaca.ai/pt/precos](https://docs.maritaca.ai/pt/precos) e [modelos](https://docs.maritaca.ai/pt/modelos). Valores em R$ por milhão de tokens:

| | Sabiá 4 | Sabiazinho 4 |
|---|---|---|
| Entrada | 5,00 | 1,00 |
| Saída | 20,00 | 4,00 |
| Entrada em cache | 1,25 | 0,25 |
| Noturno (22h–06h BRT), entrada / saída | 3,50 / 14,00 | 0,70 / 2,80 |
| Flex ou Batch, entrada / saída | 2,50 / 10,00 | 0,50 / 2,00 |

Equivalência para `ai_pricing` (por 1k tokens): `sabia-4` = **0,005 / 0,02**; `sabiazinho-4` = **0,001 / 0,004**. Modelos BR-SP custam 30% a mais, mas o código não usa nenhum. Ferramentas embutidas (web search etc.) cobram à parte, mas **nenhum código do repositório as ativa** (o planejador desliga `web_search` de propósito, `planejador_agente.service.ts:110`), então não há custo escondido por aí.

## 3. Achados

### 3.1 O preço não tem fonte no repositório (risco principal)
Nenhuma migration popula `ai_pricing`, e não existe tela para editá-la (a policy é `ai_pricing_write_superadmin`, ou seja, só SQL). O valor depende de alguém ter inserido à mão e de manter atualizado. O dossier do repositório já alerta que os valores do Sabiá 3 "não fixam o preço do Sabiá 4" (`docs/kb/subsystems/darcy-ai-orchestration.md`). Se a linha de `sabia-4` foi copiada do Sabiá 3, o custo está errado, e **nada no dashboard avisa**: o alerta "sem preço" só dispara com linha ausente ou preço 0. O saldo tem alerta de "desatualizado" para o registro do saldo, mas o preço não tem equivalente.

### 3.2 Custo superestimado por desconto de cache (automático)
O cache de prompt da Maritaca é **automático** e cobra 25% do preço de entrada nos tokens cacheados ([cache de prompt](https://docs.maritaca.ai/pt/cache-de-prompt)). O uso vem em `usage.prompt_tokens_details.cached_tokens`. O código ignora esse campo: `LlmUsage` só tem `prompt_tokens`, `completion_tokens`, `total_tokens`. O Darcy reenvia o histórico e instruções longas em toda pergunta, então a taxa de cache tende a ser alta no `chat-send`. Resultado: o dashboard cobra preço cheio de entrada, e o custo real é **menor** que o exibido. A documentação não diz se `prompt_tokens` já inclui os cacheados; isso precisa ser confirmado com uma resposta real antes de corrigir.

### 3.3 Custo superestimado no horário noturno
Entre 22h e 06h (BRT) a Maritaca cobra 30% menos em entrada e saída. A fórmula usa preço único. Efeito pequeno se o uso noturno for baixo, mas é sistemático.

### 3.4 Saldo estimado diverge do saldo real por consequência
O saldo desconta o custo calculado (`ai_saldo_status_em`), então herda 3.1 a 3.3. Como superestima, o saldo estimado tende a ser **menor** que o real, o que antecipa alertas ("urgente"/"atenção") e a previsão de dias restantes. É o lado seguro, mas pode gerar recarga desnecessária. O registro manual de saldo corrige a deriva periodicamente, desde que alguém o faça.

### 3.5 Contagem de perguntas com linhas antigas sem `pergunta_id`
Em `get_ai_cost_metrics` (`20260929b`, linhas 99-104), linhas sem `pergunta_id` nos endpoints de pergunta viram uma pergunta por linha (`endpoint || created_at`). Para dados anteriores à migration `20260929` isso é aproximação. Para linhas novas é irrelevante, desde que todo caminho preencha `pergunta_id`. Isso depende da Tarefa 4 do plano de ação (montador de grade).

### 3.6 Moeda: `max(currency)` sobre toda a tabela
A moeda do painel é `max(currency)` de **todas** as linhas de `ai_pricing`. Se um dia entrar um preço em USD (Anthropic, Voyage), o painel soma valores em moedas diferentes e exibe tudo com um símbolo só, sem erro. Hoje só a Maritaca está no escopo, então é risco futuro.

### 3.7 Detalhes menores
- A janela do custo total é `now() - p_days` (rolante), enquanto `por_dia` agrupa por dia de Brasília. O primeiro dia da série sai parcial. Não afeta o total.
- O banner "Preços não configurados" (`precos_nao_configurados`) dispara se **qualquer** linha de `ai_pricing` tiver preço 0, mesmo de um modelo que não é usado.
- Linhas de 0 tokens por falha de medição (plano de ação, Tarefa 3) entram como custo R$ 0 sem distinção.

### 3.8 O que está correto
- Fórmula e unidade (por 1k) coerentes nas três funções.
- Separação de modelos, atribuição por pergunta e custo de chamadas falhas (continuam no custo, saem da contagem de perguntas) estão bem tratados.
- Dia de Brasília nos cortes diários.
- Os nomes `sabia-4` e `sabiazinho-4` coincidem com os aliases oficiais ativos.

## 4. Verificações a rodar no SQL Editor (somente leitura)

```sql
-- 1) Preços cadastrados hoje e quando foram atualizados
SELECT model, input_per_1k, output_per_1k, currency, updated_at
FROM public.ai_pricing ORDER BY model;
-- Esperado: sabia-4 = 0.005 / 0.02 ; sabiazinho-4 = 0.001 / 0.004 ; currency BRL

-- 2) Modelos com uso nos últimos 30 dias e se têm preço
SELECT l.model, count(*) AS linhas, sum(l.prompt_tokens) AS entrada, sum(l.completion_tokens) AS saida,
       (p.model IS NOT NULL) AS tem_preco
FROM public.ai_usage_log l LEFT JOIN public.ai_pricing p ON p.model = l.model
WHERE l.created_at > now() - interval '30 days'
GROUP BY l.model, p.model ORDER BY linhas DESC;

-- 3) Quanto do uso cai no horário noturno (BRT)
SELECT round(100.0 * sum(prompt_tokens + completion_tokens) FILTER (
         WHERE extract(hour FROM created_at AT TIME ZONE 'America/Sao_Paulo') >= 22
            OR extract(hour FROM created_at AT TIME ZONE 'America/Sao_Paulo') < 6)
       / NULLIF(sum(prompt_tokens + completion_tokens), 0), 1) AS pct_noturno
FROM public.ai_usage_log
WHERE model IN ('sabia-4','sabiazinho-4') AND created_at > now() - interval '30 days';
```

Reconciliação final: comparar o custo do painel (30 dias) com a fatura/extrato da Maritaca do mesmo período. A diferença esperada, se os preços estiverem certos, é o desconto de cache e do horário noturno (painel acima da fatura). Se o painel estiver **abaixo** da fatura, o preço cadastrado está defasado ou há uso sem registro.

## 5. Correções recomendadas (não implementadas)

| # | Prioridade | Mudança | Requer migration |
|---|---|---|---|
| A | P0 | Rodar as consultas da seção 4 e **corrigir `ai_pricing`** para os valores da seção 2. Registrar a fonte e a data no `updated_at`/migration. | não (UPDATE manual) |
| B | P0 | Migration versionada que faz `INSERT ... ON CONFLICT DO UPDATE` dos preços de `sabia-4` e `sabiazinho-4`, para o preço ter fonte no Git e ser reaplicável. | sim |
| C | P1 | Alerta de preço defasado: mostrar no dashboard a data `updated_at` da linha de cada modelo Maritaca e avisar quando passar de N dias (reaproveitar `desatualizado_dias` de `ai_saldo_config`). | sim (função) |
| D | P1 | Capturar `prompt_tokens_details.cached_tokens` (backend `usageDoAgente` e `planejador_agente.service.ts`; Python `_coletar_usage`), gravar em coluna `cached_tokens` e cobrar o excedente a 25% do preço de entrada. Primeiro confirmar com uma resposta real se `prompt_tokens` inclui os cacheados. | sim (coluna + 3 funções) |
| E | P2 | Aplicar o preço noturno quando `created_at` (BRT) estiver entre 22h e 06h, via colunas `input_per_1k_noite`/`output_per_1k_noite` em `ai_pricing`. | sim |
| F | P2 | Trocar `max(currency)` por moeda única validada (rejeitar mistura) ou converter por linha. | sim (função) |

D e E mudam as três funções de custo ao mesmo tempo; devem ir numa migration só, com teste PGlite em `tests-ts/db/dashboard-rastreabilidade.pglite.test.ts` e `ai-saldo.pglite.test.ts` comparando contra valores calculados à mão. Convenção do repositório: migration aplicada manualmente no SQL Editor antes do deploy. Nada é aplicado sem autorização.

## 6. Resposta direta

- **A fórmula está certa**, e as três funções são coerentes entre si.
- **Os preços podem estar defasados**, e o repositório não prova o contrário: não há fonte versionada nem alerta de defasagem. Só a consulta 1 confirma.
- **Mesmo com preços certos, o painel superestima** o custo real: ignora o desconto automático de cache (25% do preço de entrada) e o desconto noturno (30%). É o lado conservador, mas distorce saldo e previsão.
