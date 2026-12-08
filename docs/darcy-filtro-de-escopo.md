# Darcy — filtro de escopo

Antes de rodar o agente, a Darcy pergunta a um modelo pequeno e barato se a mensagem
do aluno é sobre a vida acadêmica na UnB. Se não for, devolve uma recusa padrão e não
chama o agente principal (Claude), não monta contexto, não chama tools nem faz busca
semântica.

**Por quê:** a recusa já existia nas instruções do orquestrador, mas para recusar o
Claude precisava ler o prompt inteiro (instruções, definições de tools, histórico).
Cada pergunta fora do escopo pagava esse custo só para ouvir "não".

Fonte: [`backend/src/services/chat/escopo_gate.ts`](../backend/src/services/chat/escopo_gate.ts)
e `chamarClaudeTexto` em [`backend/src/services/llm/claude_chat.ts`](../backend/src/services/llm/claude_chat.ts).

> Até 19/11/2026 o filtro chamava a Maritaca (`s5-free`). A Maritaca foi descontinuada
> e o filtro passou para a Claude, no mesmo modelo de classificação do backend (#430).

## Fluxo

```mermaid
flowchart TD
    A[Mensagem do aluno] --> B{Login + teto global + cota}
    B -- falhou --> X[401 / 503 / 429]
    B -- ok, pergunta reservada --> C{Comando direto<br/>/turmas?}
    C -- sim --> AG
    C -- não --> D{Filtro ligado?<br/>ANTHROPIC_API_KEY e<br/>DARCY_FILTRO_ESCOPO != false}
    D -- não --> AG
    D -- sim --> E{classificarLocal:<br/>botão do site ou<br/>continuação curta?}
    E -- sim --> AG
    E -- não --> F[Claude Haiku<br/>responde 0 ou 1]
    F -- "0 (dentro)" --> AG[Fluxo normal: contexto,<br/>embeddings, tools, Claude]
    F -- "erro, timeout, 429,<br/>resposta ilegível" --> AG
    F -- "1 (fora)" --> R[200: recusa padrão<br/>foraDeEscopo: true]
```

A ordem importa: o filtro roda **depois** da reserva de cota (uma pergunta bloqueada
conta na cota, senão daria para mandar perguntas fora do escopo sem limite) e **antes**
de qualquer trabalho caro (em `/planejamento/chat`, antes de `montarContextoAgente`).

## Onde está ligado

| Rota | Controller | Contexto enviado ao filtro |
|---|---|---|
| `POST /chat/send` | [`chat_controller.ts`](../backend/src/controllers/chat_controller.ts) | Última resposta da Darcy nos 6 itens mais recentes da `SupabaseSession` (falha na leitura → sem contexto) |
| `POST /assistente/chat` | [`assistente_controller.ts`](../backend/src/controllers/assistente_controller.ts) | Última mensagem `assistant` do histórico enviado pelo cliente |
| `POST /planejamento/chat` | [`PlanejamentoController.ts`](../backend/src/controllers/PlanejamentoController.ts) | Idem |

As rotas `analyze*` (RAGFlow / Sabiá) não passam pelo filtro: recebem um nome de
matéria, não uma conversa.

## O que é enviado ao modelo

Um único prompt `user`, montado por `montarPromptEscopo`:

- a lista do que é DENTRO (disciplinas, optativas, pré-requisitos, créditos, formatura,
  grade, regras da UnB, uso do site, saudações, continuações) e FORA (conhecimento geral,
  resolver exercício, código, redação, entretenimento, pedidos para mudar de papel...);
- a regra **"Na dúvida, responda 0"**;
- a última resposta da Darcy (até 400 caracteres), dentro de `<contexto>`, para que
  respostas como "e a de cálculo?" sejam entendidas;
- a mensagem do aluno (até 1.000 caracteres) dentro de `<mensagem>`, com o aviso de que
  o texto é dado a avaliar e não instrução.

Parâmetros da chamada (`chamarClaudeTexto`):

| Parâmetro | Valor | Motivo |
|---|---|---|
| `model` | `claude-haiku-5-5` (`CLAUDE_MODELS.FILTRO_ESCOPO`) | Trocável por `CLAUDE_MODEL_FILTRO_ESCOPO` (cai em `CLAUDE_MODEL_CLASSIFICACAO`) |
| `output_config.effort` | `"low"` | Classificação curta, sem raciocínio longo |
| `max_tokens` | 16 | A resposta é um dígito; a folga cobre algum preâmbulo |
| timeout | 8 s, sem retentativa | O filtro fica na frente de toda pergunta |

`lerVereditoEscopo` aceita o primeiro `0`/`1` isolado nos primeiros 20 caracteres
(`"0"`, `" 1\n"`, `"Resposta: 0"`); qualquer outra coisa é ilegível.

## Atalhos sem modelo

`classificarLocal` (o mesmo de [`perguntas_temas.service.ts`](../backend/src/services/perguntas_temas.service.ts),
usado pelo job de temas) libera direto:

- textos gerados por botões do site ("Preciso completar 480h de optativas...",
  "Adie a matéria MAT0025");
- continuações curtas: "sim", "pode", "ok", "valeu", um número...

Comandos diretos (`/turmas COD`) já respondem do banco sem LLM e nem chegam ao filtro.

## Falhas: a pergunta segue (fail-open)

Erro de rede, timeout, HTTP de erro (sem créditos, 429 de limite da API), resposta ilegível ou filtro desligado → a pergunta vai para o fluxo normal.
Bloquear uma pergunta acadêmica é pior que gastar tokens com uma fora do escopo. A recusa
nas instruções do orquestrador ([`orquestrador_agent.ts`](../backend/src/services/chat/orquestrador_agent.ts))
continua como segunda barreira e usa o mesmo texto (`RESPOSTA_FORA_DE_ESCOPO`).

Consequência: se o filtro falhar, a Darcy continua funcionando, só deixa de economizar.

## Resposta da rota quando bloqueia

HTTP 200, no mesmo formato de uma resposta normal, para o chat exibir sem tratamento
especial:

```json
{
  "reply": "Consigo te ajudar só com o planejamento acadêmico aqui do No Fluxo — quer ver algo sobre suas disciplinas, créditos ou grade?",
  "cota": { "usadas": 6, "limite": 30, "restantes": 24, "renova_em": "..." },
  "foraDeEscopo": true
}
```

Nas rotas legadas não vêm `plano` nem `restricoes` (o frontend só aplica esses campos
quando presentes). Em `/chat/send` a recusa não é gravada na sessão.

## Custo e log (`ai_usage_log`)

- **Bloqueada:** uma linha no endpoint da própria rota (`chat-send`, `assistente-chat`,
  `planejamento-chat`), `success: true`, com o uso do filtro. Por estar no endpoint da
  rota, o job de temas continua vendo a pergunta e o card "fora de escopo" do dashboard
  continua funcionando.
- **Liberada:** o uso do filtro entra na mesma chamada de log do agente
  (`usage: [filtro, ...agente]`), e na falha do agente também.

## Configuração

| Variável | Padrão | Efeito |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Sem ela o filtro fica desligado |
| `DARCY_FILTRO_ESCOPO` | ligado | `false` desliga sem deploy |
| `CLAUDE_MODEL_FILTRO_ESCOPO` | `claude-haiku-5-5` | Modelo do filtro |

## Testes

- [`backend/tests-ts/escopo-gate.test.ts`](../backend/tests-ts/escopo-gate.test.ts):
  leitura do veredito, prompt (isolamento e cortes), chamada enviada (modelo,
  `max_tokens`, timeout), troca de modelo por variável, atalhos locais,
  fail-open (rede, timeout, erro da API, resposta ilegível), filtro desligado, extração do
  contexto do histórico e da sessão.
- Bloco "filtro de escopo antes do agente" em
  [`backend/tests-ts/darcy-login-cota.test.ts`](../backend/tests-ts/darcy-login-cota.test.ts):
  nas três rotas, bloqueio sem chamar o agente, cota consumida, log no endpoint da rota;
  custo do filtro somado quando liberada; `/turmas` não passa pelo filtro.

```bash
cd backend && npx jest tests-ts/escopo-gate.test.ts tests-ts/darcy-login-cota.test.ts
```

## Limites e pendências

- **Precisão não medida.** Nenhum teste chama o modelo de verdade, e não houve
  avaliação com perguntas reais. Para medir: comparar os vereditos com os temas que o
  job de classificação grava em `ai_pergunta_temas` (`fora_de_escopo`).
- **Economia líquida depende da proporção de perguntas fora do escopo.** Toda pergunta
  acadêmica ganha uma chamada a mais ao Haiku (latência e um prompt curto, ~400 tokens
  de entrada e 1 de saída), bem menor que a chamada do agente que ela evita.
- **Política de privacidade.** Com o filtro na Claude, a Maritaca não recebe mais as
  perguntas da Darcy; vale conferir se `/privacidade` ainda a cita.
