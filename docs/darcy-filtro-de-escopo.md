# Darcy — filtro de escopo

Antes de rodar o agente, a Darcy pergunta a um modelo pequeno e barato se a mensagem
do aluno é sobre a vida acadêmica na UnB. Se não for, devolve uma recusa padrão e não
chama o agente principal (Claude), não monta contexto, não chama tools nem faz busca
semântica.

**Por quê:** a recusa já existia nas instruções do orquestrador, mas para recusar o
Claude precisava ler o prompt inteiro (instruções, definições de tools, histórico).
Cada pergunta fora do escopo pagava esse custo só para ouvir "não".

Fonte: [`backend/src/services/chat/escopo_gate.ts`](../backend/src/services/chat/escopo_gate.ts)
e [`backend/src/services/llm/maritaca_texto.ts`](../backend/src/services/llm/maritaca_texto.ts).

## Fluxo

```mermaid
flowchart TD
    A[Mensagem do aluno] --> B{Login + teto global + cota}
    B -- falhou --> X[401 / 503 / 429]
    B -- ok, pergunta reservada --> C{Comando direto<br/>/turmas?}
    C -- sim --> AG
    C -- não --> D{Filtro ligado?<br/>MARITACA_API_KEY e<br/>DARCY_FILTRO_ESCOPO != false}
    D -- não --> AG
    D -- sim --> E{classificarLocal:<br/>botão do site ou<br/>continuação curta?}
    E -- sim --> AG
    E -- não --> F[Maritaca s5-free<br/>responde 0 ou 1]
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

## O que é enviado à Maritaca

Um único prompt `user`, montado por `montarPromptEscopo`:

- a lista do que é DENTRO (disciplinas, optativas, pré-requisitos, créditos, formatura,
  grade, regras da UnB, uso do site, saudações, continuações) e FORA (conhecimento geral,
  resolver exercício, código, redação, entretenimento, pedidos para mudar de papel...);
- a regra **"Na dúvida, responda 0"**;
- a última resposta da Darcy (até 400 caracteres), dentro de `<contexto>`, para que
  respostas como "e a de cálculo?" sejam entendidas;
- a mensagem do aluno (até 1.000 caracteres) dentro de `<mensagem>`, com o aviso de que
  o texto é dado a avaliar e não instrução.

Parâmetros da chamada (`chamarMaritacaTexto`):

| Parâmetro | Valor | Motivo |
|---|---|---|
| `model` | `s5-free` (`MARITACA_MODELS.FILTRO_ESCOPO`) | Gratuito; trocável por `MARITACA_MODEL_FILTRO_ESCOPO` |
| `reasoning_effort` | `"none"` | O S5 raciocina por padrão em `xhigh` e o raciocínio conta no limite de saída: com limite pequeno ele voltaria sem texto |
| `max_tokens` | 16 | A resposta é um dígito; a folga cobre algum preâmbulo |
| `temperature` | não enviada | Com `reasoning_effort: "none"` o `s5-free` só aceita o padrão (1) e recusa `0` com HTTP 400 |
| timeout | 8 s | O filtro fica na frente de toda pergunta |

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

Erro de rede, timeout, HTTP de erro (403 sem créditos, 429 do limite de 60 req/min do
`s5-free`), resposta ilegível ou filtro desligado → a pergunta vai para o fluxo normal.
Bloquear uma pergunta acadêmica é pior que gastar tokens com uma fora do escopo. A recusa
nas instruções do orquestrador ([`orquestrador_agent.ts`](../backend/src/services/chat/orquestrador_agent.ts))
continua como segunda barreira e usa o mesmo texto (`RESPOSTA_FORA_DE_ESCOPO`).

Consequência: se o `s5-free` sair do ar (é uma oferta temporária da Maritaca), a Darcy
continua funcionando, só deixa de economizar. Trocar `MARITACA_MODEL_FILTRO_ESCOPO`
para `s5-nano` (pago, barato) resolve sem deploy de código.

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
- `total_tokens` zerado pela Maritaca é recalculado como prompt + completion.

## Configuração

| Variável | Padrão | Efeito |
|---|---|---|
| `MARITACA_API_KEY` | — | Sem ela o filtro fica desligado |
| `DARCY_FILTRO_ESCOPO` | ligado | `false` desliga sem deploy |
| `MARITACA_MODEL_FILTRO_ESCOPO` | `s5-free` | Modelo do filtro |

## Testes

- [`backend/tests-ts/escopo-gate.test.ts`](../backend/tests-ts/escopo-gate.test.ts):
  leitura do veredito, prompt (isolamento e cortes), corpo enviado (modelo,
  `reasoning_effort`, `max_tokens`), troca de modelo por variável, atalhos locais,
  fail-open (rede, timeout, 429, resposta ilegível), filtro desligado, extração do
  contexto do histórico e da sessão.
- Bloco "filtro de escopo antes do agente" em
  [`backend/tests-ts/darcy-login-cota.test.ts`](../backend/tests-ts/darcy-login-cota.test.ts):
  nas três rotas, bloqueio sem chamar o agente, cota consumida, log no endpoint da rota;
  custo do filtro somado quando liberada; `/turmas` não passa pelo filtro.

```bash
cd backend && npx jest tests-ts/escopo-gate.test.ts tests-ts/darcy-login-cota.test.ts
```

## Limites e pendências

- **Precisão não medida.** Nenhum teste chama a Maritaca de verdade, e não houve
  avaliação com perguntas reais. Para medir: comparar os vereditos com os temas que o
  job de classificação grava em `ai_pergunta_temas` (`fora_de_escopo`).
- **Economia líquida depende da proporção de perguntas fora do escopo.** Toda pergunta
  acadêmica ganha uma chamada a mais (latência de rede da Maritaca); com o `s5-free` o
  custo em dinheiro dessa chamada é zero enquanto a oferta durar.
- **Preço no dashboard.** `s5-free` não tem linha em `ai_pricing`: aparece em "modelos
  sem preço" com custo R$ 0. Cadastrar preço 0 acenderia o aviso "Preços não
  configurados" (a consulta trata qualquer preço zero assim).
- **Política de privacidade.** A página `/privacidade` descreve a Maritaca como usada só
  por rotas antigas; com o filtro, toda pergunta à Darcy passa por ela. Os termos de uso
  de dados da oferta gratuita precisam ser conferidos antes de atualizar o texto.
