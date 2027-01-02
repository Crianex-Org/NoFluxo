# Plano — Darcy mais direta, sem respostas erradas nem "correções" falsas

Data: 23/11/2026, revisado em 24/11/2026 · Estado: fases 0 a 7 implementadas em 24/11/2026 na branch `correcao_darcyAI` (commits locais, sem push nem deploy; ver seção 7) · Área: backend, frontend (stores do chat), agente planejador e orquestrador

## 1. Problema

A Darcy (Claude Haiku 5.5 desde 13/11/2026) responde com textos longos, cheios de
justificativas e sugestões não pedidas. Também erra respostas e, na mensagem seguinte,
avisa que a resposta anterior estava errada.

## 2. Diagnóstico

### 2.1 Não há "temperatura" para ajustar

- Modelo: `CLAUDE_MODELS.AGENTE = "claude-haiku-5-5"` (`backend/src/config/claude.ts`).
- No Haiku 5.5, `temperature`/`top_p`/`top_k` com valor diferente do padrão devolvem
  400. A partir da API `2026-10-21`, isso vale para todos os modelos.
- Configuração atual dos dois chats (`services/llm/claude_chat.ts` e
  `services/chat/claude_agents_model.ts`): `output_config.effort: "medium"`,
  `thinking` omitido (ou seja, adaptativo e ligado) e `max_tokens: 16000`.
- As alavancas reais são o **prompt**, que define tamanho e estilo, e o **effort**,
  que define quanto o modelo raciocina, quantas tools chama e quanto preâmbulo escreve.

### 2.2 O banco está acessível

- O teste de leitura com a service role passou em todas as tabelas que as tools usam.
- `periodo_letivo_atual` = `2026.2`, com 6.519 turmas no período.
- Não há código de matéria duplicado.
- O `mcp_agent` local (porta 8000) responde `/health`, e a busca semântica devolveu
  resultados nos testes.

### 2.3 Testes locais (23/11/2026)

Os testes rodaram com o código local, o banco real e chamadas reais à Claude.

- **Como.** O harness chama `PlanejadorAgenteService` e `createOrquestradorAgent`
  direto, sem os controllers. Por isso nada vai para `ai_usage_log`, `ai_tool_calls`
  ou cota. A ideia foi não sujar a telemetria de produção, já que o `.env` local
  aponta para o Supabase de produção.
- **Contexto.** O contexto com plano foi montado por `montarContextoAgente`, igual ao
  `/planejamento/chat`, com a conta do mantenedor: id_user 20, matriz 1856/3,
  7º semestre.
- **Casos.** 17 casos e 20 turnos. Teve turmas com, sem e inexistentes,
  pré-requisito, créditos, optativas, status, adiar, opinião, três conversas de
  2 turnos e três casos do orquestrador.
- **Execução.** Cada caso rodou com `effort` `medium` (atual) e `low`. O custo total
  foi de centavos.
- **Artefatos.** O harness e os resultados estão no scratchpad da sessão. Promover o
  harness a script do repositório faz parte da fase 0.

| Métrica (soma dos 20 turnos) | `medium` (atual) | `low` | Diferença |
|---|---|---|---|
| Caracteres das respostas (sem blocos `[TURMA]`) | 8.287 | 6.891 | −17% |
| Tokens de saída (inclui raciocínio) | 13.428 | 10.375 | −23% |
| Chamadas ao modelo | 54 | 49 | −9% |
| Chamadas de tool | 32 | 25 | −22% |
| Tempo total | 94 s | 77 s | −18% |
| Autocorreção falsa / "procure a secretaria" | 1 / 1 | 0 / 0 | — |

#### O que os testes confirmaram

1. **A "correção" vem do histórico sem os dados das tools.** É exatamente o sintoma
   relatado, no caso `multi-adicionar`:
   - turno 1: a Darcy chama `buscar_materias_unb` e recomenda 3 optativas;
   - turno 2, "adiciona a primeira": ela responde *"preciso corrigir minha resposta
     anterior: não tinha consultado o sistema antes de listar as optativas"*.

   **Isso é falso: ela consultou.** O planejador só reenvia `role`/`content`
   (`planejador_agente.service.ts:176-180`). No turno 2 o modelo não vê nenhuma
   chamada de tool no histórico, conclui que inventou e "confessa". Em `low` isso
   não aconteceu nesta rodada, mas a causa continua lá.
2. **Verbosidade vinda do prompt**, com exemplos reais:
   - "Me recomenda optativas sobre IA" gerou 1.327 caracteres. Vieram 6 optativas,
     um parágrafo de módulo livre que não foi pedido e 3 botões, um deles com
     "semestre 8 (2027.1)". São as regras 17 e 18.
   - "Quantos créditos faltam?" respondeu 72 créditos e emendou, sem ser perguntado,
     a explicação de 90 h não cobertas e 330 h reservadas (regra 17b).
   - "E qual delas tem mais vagas sobrando?" respondeu a turma certa e depois listou
     as 10 turmas.
   - Pré-requisitos de Cálculo 2: 692 caracteres, 2 botões e *"vale checar o
     catálogo ou a secretaria"*.

#### O que os testes corrigiram no diagnóstico anterior

3. **O `{erro}` de turmas não leva o Haiku a dizer "erro no sistema".** Em
   `turmas-sem-oferta` (DEG0200) e `turmas-inexistente` (ZZZ9999), ele respondeu
   corretamente "não há turma" e "código não existe", nas duas configurações de
   effort.
   - Os 63% de `erro` em `consultar_turmas_materia` em produção são, em boa parte,
     **ruído de telemetria e sondagem**, não respostas erradas. Só 19 das 655
     perguntas desde 13/11 falam de turma ou horário. As 281 chamadas vêm sobretudo
     de perguntas de optativas que consultam turma de cada candidata.
   - A troca do contrato `erro`/`situacao` continua valendo pela telemetria e pela
     clareza, mas cai de prioridade.

#### Bugs novos encontrados

4. **`mover_materia` aceita matéria já concluída ou em curso e confirma o
   adiamento.**
   - O que aconteceu: "Adia CIC0004 pro próximo semestre" foi respondido com
     *"A matéria CIC0004 foi adiada"*. CIC0004 está concluída para esse aluno.
   - A causa está em `plano_tools.ts:128`: a checagem usa
     `ctx.materias.some(codigo)`, e `ctx.materias` é **a matriz inteira** (170
     matérias), não as faltantes. A mensagem de erro, porém, diz "não está entre as
     faltantes".
   - O impacto é alto: 119 das 655 perguntas desde 13/11 falam em adiar ou
     priorizar.
5. **Nenhuma tool devolve pré-requisitos.** `consultar_informacoes_materia` lê só
   `nome_materia, ementa, departamento, carga_horaria`. A tabela `pre_requisitos`
   (com `expressao_original`) existe, mas só é usada em `adicionar_optativa`. Com
   isso, a Darcy diz que "não consegue confirmar" e manda o aluno à secretaria.
   A frequência é baixa (1 em 655), mas a resposta é errada e anda contra a regra 8.
6. **Nome de matéria vira busca semântica.** "Já fiz Cálculo 1?" e "pré-requisitos
   de Cálculo 2" chamam `buscar_materias_unb` primeiro, por causa da regra 9.
   - Para "Cálculo 2", a busca trouxe CÁLCULO 3 em 1º lugar.
   - O caso de pré-requisito gastou 5 chamadas ao modelo e 5 tools.
   - Uma busca exata ou `ILIKE` por `nome_materia` resolveria em 1 chamada.
7. **`adicionar_optativa` não diz qual pré-requisito impediu o encaixe.**
   - A tool devolve *"registrada, mas o alocador não conseguiu encaixá-la (provável
     pré-requisito pendente)"*.
   - O modelo repassa um "provável" sem nome.
   - Falta investigar se, para CIC0287 nesse aluno, o pré-requisito está de fato
     pendente ou se o alocador falha por outro motivo.
8. **Orquestrador (`/chat/send`):**
   - "Quanto falta da minha integralização?" gastou 6 chamadas ao modelo, porque o
     orquestrador chama o atuador e o atuador chama a tool mais de uma vez.
   - "Optativas de banco de dados" teve como resposta *"as optativas encontradas não
     fazem parte da sua matriz"*. Na verdade, CIC0097 (Bancos de Dados) é
     **obrigatória** da matriz. O `aviso` de `buscar_optativas` não separa "é
     obrigatória sua" de "é de outro curso".
   - "Qual delas é a mais fácil?" teve como resposta *"não tenho dados sobre
     dificuldade"*. O orquestrador não tem a tool de opiniões que o planejador tem.
   - Toda resposta termina com 2 sugestões não pedidas.

### 2.4 Testes pelo servidor HTTP local (24/11/2026)

- **Como.** 21 perguntas (13 casos, 4 conversas de 2 turnos) pelas rotas reais
  `/planejamento/chat`, `/assistente/chat` e `/chat/send`, no backend local
  (porta 3325).
- **Autenticação.** Token de login do mantenedor (id_user 20), com headers
  `Authorization` e `User-ID` iguais aos do frontend.
- **Corpo.** `planoInput` no formato de `assistente.service.ts` e
  `plano-formatura.service.ts`, com `restricoes` devolvidas reenviadas no turno
  seguinte.
- **Efeitos colaterais, por desenho.** Passou pelos controllers, então gastou 21 de
  30 perguntas da cota diária e gravou em `ai_usage_log`, `ai_tool_calls`,
  `chat_sessions` e `chat_items` (Supabase de produção).

| Rota | Turnos | HTTP 200 | Tempo por pergunta | Observação |
|---|---|---|---|---|
| `/planejamento/chat` | 16 | 16 | 3,6 a 12,5 s (mediana ~6,7 s) | Escopo recusado corretamente; turma sem oferta respondida corretamente |
| `/assistente/chat` | 3 | 3 | 6,6 a 6,8 s | — |
| `/chat/send` | 2 | **1** | 8,6 s / falha em 1,1 s | **2ª mensagem: HTTP 500** |

#### Bugs novos (só aparecem pelo HTTP)

9. **`/chat/send` quebra na 2ª mensagem sempre que a 1ª usou tool. É crítico.**
   - O erro: `400 invalid_request_error: messages.0.content.0: unexpected tool_use_id
     found in tool_result blocks`, devolvido como HTTP 500 ao aluno.
   - A causa: `SupabaseSession.addItems` grava todos os itens de um turno num
     `insert` só, e todos recebem o **mesmo `created_at`**. `getItems` e `popItem`
     ordenam só por `created_at` (`supabase_session.ts:48` e `:90`), então a ordem
     entre itens do mesmo turno fica indefinida.
   - O que aconteceu na sessão de teste: o banco devolveu
     `function_call_result (688) → message assistant (689) → message user (686) →
     function_call (687)`. O `tool_result` chegou antes do `tool_use` correspondente.
   - O alcance: **as 161 sessões de `chat_items` em produção** têm grupos de itens
     com timestamp repetido. Houve 2 falhas de `chat-send` em 24/11 às 00:28, antes
     do teste, e o padrão é compatível.
   - A sessão do mantenedor continua nesse estado até a correção. Como os `id` são
     sequenciais na ordem de inserção, ordenar por `id` resolve as sessões já
     gravadas sem migração de dados.
10. **Uma chamada extra à Claude em toda mensagem do chat do planejador.**
    - Antes de cada pergunta roda `planejamento-gerar-plano-dificuldade` ("2
      materias").
    - `montarDadosPlano` chama `injetarOptativasAdicionadas`, que monta as optativas
      salvas pelo aluno (aqui FGA0264 e DIN0035) **sem**
      `dificuldade_estimada`/`motivo_dificuldade` no `select`
      (`PlanejamentoController.ts:223`).
    - O lazy load (`:475`) acha que elas não têm dificuldade e chama o LLM de novo.
      O banco já tem os valores: 6 e 4, com fonte `llm`.
    - Isso custa de 1 a 2 s e uma chamada paga por mensagem, para todo aluno que já
      adicionou uma optativa pelo chat. Há 241 chamadas desse endpoint desde 10/11
      (nem todas são deste caso).
11. **`mover_materia` também aceita matéria em curso.** "Adia CIC0093" (MATR) foi
    respondido com *"Marquei CIC0093 para adiar… não alterou o cronograma"*. É o
    mesmo bug do item 4, confirmado pelo HTTP também para concluída (CIC0004:
    *"foi adiada"*).
12. **O `/chat/send` não grava `ai_tool_calls`.** Só o planejador chama
    `logAiToolCalls`, então as tools do orquestrador não aparecem na telemetria.

#### Confirmado de novo pelo HTTP

- **Pré-requisitos:** *"as informações que tenho não trazem a lista de
  pré-requisitos"* (item 5).
- **Verbosidade:** optativas de IA com 1.055 e 1.182 caracteres, 2 a 3 botões e um
  botão com semestre específico (2027.1). "Qual tem mais vagas" respondeu a turma
  certa e citou mais 4 com nomes de professores.
- **`adicionar_optativa`:** a CIC0287 foi "registrada, mas não encaixada", com
  "provável pré-requisito" (item 7).

#### O que o HTTP não reproduziu

A autocorreção falsa (item 1) não apareceu nesta rodada. No processo, apareceu 1 vez
em 2 execuções (`medium` sim, `low` não). **O sintoma é intermitente**, e a causa
(histórico sem os dados das tools) continua no código.

### 2.5 Outros pontos (análise de código e telemetria)

- `/chat/send` reenvia a sessão inteira (`SupabaseSession.getItems()` sem `limit`).
- `consultarInformacoesMateria` e `consultarTurmasMateria` usam `error || !data` e
  `.single()`, então uma falha de banco fica indistinguível de "não existe".
- Volume (14 dias, Haiku): `planejamento-chat` 1.062, `assistente-chat` 165,
  `chat-send` 36. **A prioridade é o planejador.**
- Temas das perguntas desde 13/11 (655 perguntas, contagem por palavra-chave):

  | Tema | Perguntas |
  |---|---|
  | Optativas | 188 |
  | Adiar/priorizar | 119 |
  | Créditos/formatura | 67 |
  | Adicionar | 45 |
  | Turma/horário | 19 |
  | Opinião | 19 |
  | Pré-requisito | 1 |

## 3. Plano de implementação (executar a fase 1A primeiro; depois 0, 1B, 2 a 7)

Branch local criada sem upstream: `git switch -c fix/darcy-respostas-diretas --no-track main`.
Um commit por fase, seguindo `COMMIT_GUIDELINES.md`. Sem push nem PR sem autorização.

### Fase 0 — Harness de teste no repositório

1. Promover o harness exploratório a `backend/scripts/darcy_conversas.ts`
   (`npm run ia:conversas`). Ele:
   - chama o serviço direto, sem logs nem cota;
   - suporta conversas de vários turnos que reenviam o histórico como o frontend faz;
   - cobre o planejador com plano, o contexto leve e o orquestrador;
   - aceita `EFFORT=low|medium` para comparar;
   - registra, por turno, caracteres, chamadas ao modelo, tools (com
     `classificarResultadoTool`) e flags (`diz-erro-sistema`, `autocorrecao`,
     `manda-secretaria`);
   - grava o relatório em `backend/scripts/out/` (no `.gitignore`).
2. Os casos são os 17 da seção 2.3, como asserções. Exemplos:
   - `adiar-concluida` não pode conter "foi adiada";
   - `multi-adicionar#1` não pode ter a flag `autocorrecao`;
   - `prerequisitos` precisa citar MAT0025 e não pode citar secretaria;
   - `multi-vagas#1` tem no máximo 300 caracteres.
3. O aluno de teste vem de `IA_E2E_ALUNO_EMAIL` (o mesmo do `ia:e2e`). Os dados do
   aluno nunca vão para o relatório versionado.
4. **Modo HTTP** (`--http`), para o backend local, que é o único jeito de pegar bugs
   de controller e de sessão como os itens 9 e 10:
   - o token vem de `IA_HTTP_TOKEN` e nunca é gravado no relatório;
   - o corpo segue `assistente.service.ts`/`plano-formatura.service.ts` e reenvia
     `restricoes`;
   - aborta antes de esgotar a cota diária (lê `cota` da resposta).

   Gasta cota e grava em `ai_usage_log`, `chat_sessions` e `chat_items` do banco
   configurado. Avisar isso no topo do script.

Gasta crédito Anthropic (centavos por rodada). Rodar sempre com aprovação.

### Fase 1A — Bugs de produção (correção urgente, independente do resto)

São três commits pequenos, que podem virar PR próprio antes das outras fases.

1. **Ordem dos itens da sessão do `/chat/send`** (`services/chat/supabase_session.ts`):
   - `getItems`: `.order("created_at", …).order("id", …)` na mesma direção;
   - `popItem`: o mesmo, decrescente;
   - não precisa de migração, porque `id` segue a ordem de inserção.

   Testes (`session-persistence.test.ts`): itens com o mesmo `created_at` voltam na
   ordem de inserção, com e sem `limit`. Para o mock do Supabase, conferir que a
   segunda ordenação é aplicada.

   Aceite: pelo HTTP, `/chat/send` em 2 turnos ("Quanto falta da minha
   integralização?" e depois "Me sugere optativas de banco de dados.") responde 200
   nas duas mensagens.
2. **Chamada de dificuldade repetida** (`PlanejamentoController.ts`,
   `injetarOptativasAdicionadas`):
   - incluir `dificuldade_estimada, motivo_dificuldade` no `select` de `materias`;
   - preencher `dificuldadeEstimada`/`motivoDificuldade` do `MateriaInput`, como o
     mapeamento da matriz faz (`:395`).

   Testes: `planejamento.test.ts` ou equivalente, com uma optativa injetada que já
   tem dificuldade no banco. `DificuldadeAgenteService.avaliarESalvarDificuldades`
   não pode ser chamado.

   Aceite: na telemetria, uma pergunta de `planejamento-chat` de um aluno com
   optativa adicionada não gera `planejamento-gerar-plano-dificuldade`.
3. **`mover_materia`** (`tools/plano_tools.ts`):
   - validar contra as **faltantes**, com o mesmo critério de `adicionar_optativa`
     (`ctx.fluxogramaAtual` ou `resumoSituacaoAluno`);
   - concluída → `situacao: "ja_concluida"`;
   - em curso → `situacao: "em_curso"`;
   - fora do currículo → `situacao: "fora_do_curriculo"`.

   Testes: novo caso em `planejamento-restricoes.test.ts` ou no teste das tools de
   plano, cobrindo concluída (CIC0004), em curso (MAT ou CIC da MATR) e faltante.

   Aceite: "Adia CIC0004" e "Adia CIC0093" (id_user 20) não podem confirmar o
   adiamento.

### Fase 1B — Tools que produzem resposta errada ou incompleta

1. Movido para a fase 1A (`mover_materia`).
2. **Pré-requisitos em `consultar_informacoes_materia`** (`tools/materia_tools.ts`):
   - acrescentar `pre_requisitos` com o texto de `expressao_original`, mais
     `codigos` e `nomes` resolvidos;
   - acrescentar `status_aluno` de cada pré-requisito (cumprido ou pendente) quando
     o contexto tem fluxograma;
   - atualizar a descrição da tool e a lista de tools no prompt.

   Testes: Supabase mockado, com matéria sem pré-requisito, com pré-requisito simples
   e com expressão E/OU.
3. **Resolver matéria por nome:**
   - `consultar_informacoes_materia`, `consultar_turmas_materia`,
     `consultar_status_materia` e `consultar_opinioes_disciplina` passam a aceitar
     `nome` como alternativa a `codigo`;
   - o código é resolvido por igualdade sem acento nem caixa em `nome_materia`, com
     preferência para a matriz do aluno;
   - com mais de um candidato, a tool devolve `situacao: "ambiguo"` com até 5
     opções.

   A regra 9 do prompt passa a mandar usar `nome` nessas tools, e não a busca
   semântica. Arábico/romano ("Cálculo 2" e "Cálculo II") entra numa função pura
   testada.
4. **`adicionar_optativa` sem encaixe:**
   - investigar o caso de CIC0287 para o id_user 20;
   - devolver os pré-requisitos pendentes pelo nome (via
     `parseExpressaoLogicaFromDb`), em vez de "provável".
5. **`buscar_optativas` do orquestrador** (`actuators/optativas_actuator.ts`):
   - quando o filtro de matriz zera o resultado, separar "os resultados são
     obrigatórias da sua matriz: X" de "são de outros cursos";
   - o `aviso` cita as obrigatórias encontradas.

Aceite: `npm test` verde e os casos `adiar-concluida`, `prerequisitos`,
`status-calculo1` (uma chamada de tool) e `orq-optativas` passam no
`ia:conversas`.

### Fase 2 — Dados das tools entre turnos (corrige a "autocorreção" falsa)

Promovida a alta prioridade, já que o teste reproduziu o sintoma.

**2a. Planejador** (`/planejamento/chat` e `/assistente/chat`). Opção recomendada:
- **Backend.** `AgenteResultado` ganha `fatos`: um resumo compacto do que as tools
  devolveram no turno, com nome da tool, argumentos e um resumo do resultado
  limitado a ~1,5 mil caracteres no total. Por exemplo, os códigos recomendados ou
  as turmas citadas.
- **Frontend.** `assistente-chat.store.svelte.ts` e `plano-formatura.service.ts`
  guardam `fatos` junto da mensagem do assistente e reenviam no histórico.
- **Backend no próximo turno.** `planejador_agente.service.ts` injeta os `fatos` como
  bloco `[Dados consultados nesta resposta]`, logo depois do texto da mensagem do
  assistente.
- **Prompt.** Nova regra: *"o histórico mostra o que foi consultado; não diga que
  não consultou nem 'corrija' uma resposta anterior sem um dado novo que a
  contradiga"*.
- **Segurança.** `fatos` vem do cliente, então é dado, não instrução: o bloco é
  rotulado, tem tamanho limitado e o backend o valida (só strings, com limite de
  itens). Quem forja `fatos` só engana o próprio chat, o mesmo risco de digitar o
  texto.
- **Testes.** `planejador-agente.test.ts` cobre a injeção e o limite de tamanho. No
  Vitest, a store preserva `fatos`. No `ia:conversas`, `multi-adicionar` passa sem
  a flag `autocorrecao`.
- **Alternativa.** Persistir no servidor como o `/chat/send` faz. É mais confiável e
  bem maior; fica fora deste plano.

**2b. `/chat/send` com histórico limitado:**
- usar as últimas 10 mensagens do aluno, com o corte sempre numa mensagem `user`;
- nunca separar um `function_call` do seu `function_call_result`, porque a API da
  Claude rejeita um `tool_result` órfão;
- implementar em `SupabaseSession`.

Testes: `session-persistence.test.ts`, com um cenário de corte no meio de um par de
tool.

### Fase 3 — Prompt enxuto e com limite explícito

Arquivos: `services/agente/system_prompt.ts` (com plano e sem plano) e o `INSTRUCOES`
de `services/chat/orquestrador_agent.ts`.

1. Nova seção **"Formato da resposta"**, logo depois do escopo:
   - Responda só o que foi perguntado, em 1 a 3 frases. Se a pergunta pede **uma**
     coisa ("qual tem mais vagas"), responda essa coisa e não liste as outras.
   - Use lista só quando o aluno pedir várias matérias, com no máximo 5 itens. Os
     blocos `[TURMA|…]` não contam.
   - Não justifique, não acrescente módulo livre, alternativas ou dicas que o aluno
     não pediu.
   - No máximo uma pergunta de continuação **ou** até 2 botões, só quando a próxima
     ação for óbvia. Sem botões com semestres específicos.
   - Não descreva quais tools usou.
2. Regras que passam de "sempre" para "quando relevante":
   - 10b: citar a base só quando citar um percentual;
   - 14: oferecer o trade-off em uma frase com botões;
   - 16: citar `n_avaliacoes` só se for menor que 5;
   - 17b: explicar as horas reservadas só se o aluno perguntar de optativas;
   - 18: perguntar sobre adicionar em uma linha, com botões "Adicionar" e "Agora não".
3. A regra 8 cobre só falha real. "Procure a secretaria" fica proibido também quando
   falta dado; nesse caso, dizer "não tenho esse dado".
4. Juntar a numeração duplicada (9/9c, 10/10b, 17/17b) e tirar ênfases em CAIXA
   ALTA que não sejam proibições.
5. Manter o prefixo estável para o cache: regras fixas antes, contexto do aluno
   no fim.

Testes: atualizar as asserções de texto de prompt em `planejador-agente.test.ts` e
`orquestrador-fase2.test.ts`.

Aceite no `ia:conversas`, comparado à rodada `medium` de 23/11:
- caracteres totais pelo menos 30% menores;
- `optativas-ia` com até 700 caracteres;
- `creditos-faltam` sem a explicação de horas reservadas;
- `multi-vagas#1` com até 300 caracteres;
- nenhum caso existente do `ia:e2e` regride.

### Fase 4 — Effort `low` como padrão do chat

O resultado preliminar dos testes já favorece `low`: menos texto, tokens, tools e
tempo, sem regressão nos 20 turnos, e sem a autocorreção falsa nem a "secretaria".

1. Em `config/claude.ts`, criar `CLAUDE_EFFORT.CHAT = env CLAUDE_EFFORT_CHAT`, com
   valores validados entre `low|medium|high` e **padrão `low`**.
2. Usar essa constante em `claude_chat.ts` (`chamarClaudeChat`) e em
   `claude_agents_model.ts`. O `chamarClaudeTexto` continua em `low`.
3. Confirmar com `ia:e2e` e `ia:conversas` depois das fases 1A a 3, porque o prompt
   novo muda a base. Se algum caso de tool regredir, o padrão volta para `medium`
   pela variável de ambiente, sem deploy de código.

Testes: `claude-chat.test.ts` e `claude-agents-model.test.ts` conferem que o effort
vem da configuração e que um valor inválido cai no padrão.

### Fase 5 — Contrato de resultado das tools (telemetria e clareza)

Rebaixada: o teste mostrou que o modelo já lida bem com "sem turma" e "inexistente".

| Campo | Significado | O que o modelo faz |
|---|---|---|
| `erro` | Falha do **sistema** (exceção, erro do Supabase, serviço fora) | Diz que houve falha e sugere tentar de novo |
| `erro_de_uso` | Argumento inválido do modelo | Refaz a chamada corrigida, sem citar ao aluno |
| `situacao` + `mensagem` | Resultado de negócio | Repassa o fato em uma frase |

- **Reclassificação.**
  - Viram `erro_de_uso`: código vazio, argumentos inválidos de plano e tool
    desconhecida.
  - Viram `situacao`: "não encontrada", "nenhuma turma", "já concluída/em
    curso/obrigatória/já adicionada", "não adicionada" e "requer plano".
  - `materia_tools.ts`, `aluno_tools.ts`, `plano_tools.ts` e `tool_registry.ts` são
    os arquivos afetados. Muitos já são tocados nas fases 1A e 1B.
- **`.maybeSingle()`** nas buscas de `materias`: um `error` do Supabase dá `erro` e a
  ausência de linha dá `materia_inexistente`.
- **`classificarResultadoTool`.** `erro=true` só para `erro`/`error`/`erro_de_uso`;
  `situacao` conta como `vazio=true`. Registrar no dossier a mudança de significado
  da série a partir do deploy.
- **Prompt.** As regras de `erro_de_uso` e `situacao` entram junto da regra 8.
- **Testes.** `ai-observabilidade.test.ts`, `tool-registry.test.ts` e os testes das
  tools tocadas.

### Fase 6 — Menos sondagem

1. `consultar_turmas_materia` aceita `codigos: string[]` (1 a 8), por
   compatibilidade com `codigo`, e faz uma consulta em lote. O formato `[TURMA|…]`
   não muda; conferir o parser em `frontend/`.
2. `buscar_materias_unb` já devolve `tem_turma_no_periodo`. A descrição e o prompt
   passam a dizer para não consultar turmas para decidir oferta, e sim só para
   mostrar horários quando o aluno pedir.
3. **Orquestrador.** As instruções do atuador de integralização dizem para chamar a
   tool **uma** vez. Avaliar se `consultar_integralizacao` precisa do atuador:
   chamar a função direto, como tool do orquestrador, corta 3 a 4 chamadas ao
   modelo. O revisor numérico pode rodar sobre a resposta final.
4. **Telemetria do orquestrador.** As tools do `/chat/send` passam a gravar
   `ai_tool_calls`, com o mesmo `classificarResultadoTool`. Isso pode ser um wrapper
   no `execute` das tools do orquestrador e dos atuadores, com `contextoIAAtual()`
   como no planejador. Sem isso, não dá para medir a sondagem nessa rota.
5. **Orquestrador.** Avaliar expor `consultar_opinioes_disciplina` (existe no
   planejador) para responder "qual é a mais fácil". É opcional: o volume do
   `/chat/send` é baixo.

Aceite: no `ia:conversas`, `orq-integralizacao` com até 3 chamadas ao modelo. Na
telemetria pós-deploy, o p90 de `consultar_turmas_materia` por pergunta fica em 2
ou menos.

### Fase 7 — Documentação e KB

- `docs/kb/subsystems/darcy-ai-orchestration.md` e `backend-api-and-motor2.md`:
  - contrato de resultado;
  - `fatos` entre turnos;
  - effort configurável;
  - pré-requisitos e resolução por nome;
  - validação do `mover_materia`;
  - limite de histórico do `/chat/send`;
  - mudança de significado da série `erro`.
- `docs/chatbot-orquestrador.md` e `docs/chat-agente-planejador-spec.md`, se citarem
  as regras alteradas.
- `npm run kb:check`, atualizando o snapshot dos dossiers tocados. Os `ERROR` de
  links de `nofluxo-dos-estudos` já existiam e não fazem parte deste plano.

## 4. Verificação final

1. `cd backend && npm test` e `npm run build` verdes. `cd frontend && npm run test:unit`
   e `npm run check`, por causa da fase 2a.
2. `npm run ia:e2e` e `npm run ia:conversas` (com aprovação de gasto) com todos os
   casos OK.
3. Depois do deploy (feito pelo mantenedor), telemetria com 7 dias de janela:
   - `completion_tokens` médio do `planejamento-chat` abaixo dos 486 atuais;
   - p90 de tools por pergunta em queda;
   - `consultar_turmas_materia` com `erro` abaixo de 5%, já com o contrato novo.

## 5. Fora de escopo

- `chat-memoria` (sabiazinho-4) com 14 de 14 falhas em 14 dias: não foi achado
  chamador em `backend/src`. Investigar à parte.
- Troca de modelo (Haiku → Sonnet), que é decisão de custo do mantenedor
  (`CLAUDE_MODEL_AGENTE`).
- Dados incompletos de matérias antigas, como MAT0007 com `carga_horaria` 0 e ementa
  "Não cadastrada": é um assunto do DBA.

## 6. Ordem, esforço e riscos

| Fase | Impacto | Esforço | Risco | Gasto de IA |
|---|---|---|---|---|
| 1A Bugs de produção (sessão do `/chat/send`, dificuldade repetida, `mover_materia`) | **Crítico** (500 na 2ª mensagem; adiar = 18% das perguntas) | Pequeno | Baixo | Não |
| 0 Harness (processo + HTTP) | Habilita medir | Pequeno | Nenhum | Sim |
| 1B Tools incompletas (pré-requisitos, nome, encaixe de optativa, aviso do orquestrador) | Alto | Médio | Baixo (testes unitários) | Não |
| 2 Fatos entre turnos | **Alto** (sintoma reproduzido) | Médio | Contrato front↔back | Não |
| 3 Prompt | **Alto** (verbosidade) | Pequeno | Regressão de comportamento (coberta pelo harness) | Não |
| 4 Effort `low` | Médio (−17 a −23%) | Pequeno | Reverter por env | Sim |
| 5 Contrato de resultado | Telemetria | Médio | Muda a série `erro` | Não |
| 6 Menos sondagem | Custo/latência | Médio | Contrato de tool compatível | Não |
| 7 KB | — | Pequeno | Nenhum | Não |

## 7. Execução (24/11/2026)

Branch `correcao_darcyAI`. Um commit por fase ou correção, sem push.

| Fase | Commit | Resultado |
|---|---|---|
| 1A.1 Ordem da sessão do `/chat/send` | `209b50a0` | O fake do teste agora imita o Postgres. 2ª mensagem sem 500 (aceite manual em 24/11: 2 mensagens seguidas pela interface, com o backend reiniciado) |
| 1A.2 Dificuldade repetida | `259fd66e` | Sem chamada extra de dificuldade por mensagem |
| 1A.3 `mover_materia` | `d8fa8888` | Concluída ou em curso → `situacao`, sem confirmar o adiamento |
| Plano | `f65338f9` | Este documento |
| 0 Harness | `465cec61` | `npm run ia:conversas` (processo e `--http`). Linha de base: 13 de 23 OK |
| 1B Tools incompletas | `c783e5f1`, `d75d05f3` | Pré-requisitos, busca por nome, motivo do não-encaixe, aviso de obrigatórias no orquestrador |
| 2a Fatos entre turnos | `ee65de85`, `fcb43de3` | Sem autocorreção falsa (3 de 3). O resumo é por campo, porque o corte do JSON cru recriava o problema |
| 2b Histórico do `/chat/send` | `a7be2396` | 10 turnos, corte no começo de um turno |
| 3 Prompt | `abb78d49` | −51% de caracteres, 21 de 23 OK |
| 4 Effort | `e3998790` | `CLAUDE_EFFORT_CHAT`, padrão `low`. `ia:e2e` 13 de 13 |
| 5 Contrato | `b7ee2276` | `erro` / `erro_de_uso` / `situacao` + `maybeSingle` |
| 6 Menos sondagem | `535e8fcb` | O revisor de integralização reprovava toda resposta ("2.130"); corrigido. Integralização: 6 → 3 chamadas. Tool de opiniões e `ai_tool_calls` no orquestrador. Turmas em lote |
| 7 KB e docs | (commit de docs) | Dossiers da Darcy e do backend, `docs/chatbot-orquestrador.md`, `.env.example` |

**Medição final** (`ia:conversas`, processo, aluno de teste id_user 20):

| Métrica | Antes | Depois |
|---|---|---|
| Turnos OK | 13 de 23 | 23 de 23 |
| Caracteres | 8.322 | 4.271 |
| Tokens de saída | 13.191 | 6.885 |
| Chamadas ao modelo | 56 | 46 |
| Tempo | 96 s | 55 s |

**Desvios em relação ao plano:**
- A fase 1B usa ILIKE de palavra inteira (4 padrões em paralelo). Um curinga simples casaria meia base.
- A fase 6 achou e corrigiu o falso positivo do revisor numérico, que não estava no diagnóstico.
- O 2a ganhou o resumo por campo depois de a autocorreção reaparecer com o prompt novo.
- A fase 6 ficou num commit só, porque os mesmos arquivos misturam as partes.

**Bateria manual de 24/11** (roteiro em `docs/darcy-bateria-testes-manuais.md`, rodado em modo processo com a conta do mantenedor). Achou um bug causado pelo 2b e três falhas que já existiam. Os quatro foram corrigidos:
- `4c9c83c3`: o `/chat/send` dava 400 da 12ª mensagem em diante. O corte de 10 turnos invalidava a assinatura dos blocos `thinking` guardados na sessão; agora eles só vão no turno atual.
- `0c402aab`: o Montador consulta turmas pelo código (`consultar_turmas_materia` no orquestrador).
- `209f2928`: a integralização do Montador traz as horas exigidas e o que falta; o percentual do histórico foi renomeado para deixar claro que é por contagem de obrigatórias.
- `701595c9`: optativa com pré-requisito pendente sai da recomendação (`pre_requisito_pendente`).

Na repetição, as 12 mensagens do Montador responderam. O `ia:conversas` deu 22 de 23. A falha era do script, que acusava "vazia" a resposta só com cartões de turma; corrigido em `97d926d7`.

**Busca de optativas do Montador alinhada à do planejador (24/11).** O Montador (`buscar_optativas`) e o planejador (`buscar_materias_unb`) eram duas implementações. Três diferenças davam resposta errada no Montador:
- recomendava optativa com pré-requisito pendente (CIC0287 sem a CIC0286);
- descartava a optativa substituta (código novo que vale pela da matriz);
- não tinha lista sem tema ("quais optativas eu posso fazer?" respondia que as encontradas eram de outros cursos).

Antes disso, "optativas de cálculo" não achava a MAT0027 (`1cb22f9c`). As duas buscas continuam separadas, porque o formato da resposta e o filtro de oferta do Montador diferem. As regras passaram a vir dos mesmos helpers: `preRequisitosPendentes`, `substitutosDasOptativas` e `listarOptativasDoCurso`. Com os dados reais, as três respostas ficaram certas. O `ia:conversas` deu 23 de 23.

**Pendências:**
- **Snapshot da KB.** `npm run kb:snapshot` não foi rodado. Este checkout está com CRLF no disco (o repositório guarda LF), e o snapshot hasheia os bytes crus, então gravaria hashes errados. Rodar num checkout LF depois do merge. O `kb:check` também tem erros anteriores: links de `nofluxo-dos-estudos`, tamanhos divergentes por CRLF e os planos de 19/10 em diante (este incluído) fora de `document-inventory.csv`/`plan-disposition.csv`.
- **Telemetria pós-deploy** (seção 4.3), a cargo do mantenedor.

