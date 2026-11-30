# Plano — Darcy recomendar optativas da matriz do aluno

Data: 17/11/2026 · Estado: implementado em 17/11/2026 (local, sem commit) · Área: backend, agente planejador

## 1. Problema

Pedindo "me recomenda optativas" na página `/assistente` ou no Plano de Formatura, a
Darcy (Claude Haiku) não recomenda e responde algo como *"O sistema não me informa
quais dessas são optativas válidas para o seu curso"*.

## 2. Diagnóstico

### 2.1 Qual código atende a pergunta

| Tela | Rota | Agente | Filtra pela matriz? |
|---|---|---|---|
| `/assistente` e chat do Plano de Formatura | `/assistente/chat`, `/planejamento/chat` | Planejador legado (`PlanejadorAgenteService` + `createDefaultRegistry`) | **Não** |
| Montador de Grade | `/chat/send` | Orquestrador (`optativas_actuator.ts`) | **Sim** |

Fonte: `frontend/src/lib/stores/assistente-chat.store.svelte.ts` (`contexto === 'montador'`
vai para `chatService` → `/chat/send`; o resto vai para `service.chatAgente` →
`/assistente/chat`).

### 2.2 O que a tool devolve hoje

No planejador, a única tool de recomendação é `buscar_materias_unb`
(`backend/src/services/agente/tools/materia_tools.ts`). Ela:

1. faz busca semântica no **catálogo inteiro da UnB** (embeddings via `/buscar-materias`);
2. separa só `ja_concluida`, `em_curso` e `obrigatoria_do_curso`;
3. marca **todo o resto** como `situacao_aluno: "disponivel"`, seja optativa da
   matriz do aluno, seja disciplina de outro curso.

O modelo recebe uma lista sem nenhuma informação de pertencer à matriz, e o prompt
(regra 17 de `system_prompt.ts`) fala em "recomendar optativas". O Haiku, mais
cauteloso que o Sabiá, se recusa a chamar de "optativa do seu curso" algo que a tool
não confirma. Isso é o comportamento descrito na issue.

Evidência real (testes de 17/11/2026, `ai_tool_calls` e `ai_usage_log`):
- "disciplinas sobre IA" → `buscar_materias_unb` (2,9 mil caracteres de resultado);
- "disciplinas optativas do meu curso, sobre IA" → `buscar_materias_unb`, depois
  `consultar_status_materia` e `consultar_plano`: o modelo tentou descobrir a
  natureza das matérias por outras tools e não conseguiu.

### 2.3 O dado já está carregado, só não é usado

`montarContextoAgente` (`PlanejamentoController.ts`) monta `ctx.materias` a partir de
`materias_por_curso` da matriz do aluno, **com `tipo_natureza`** (1 = optativa,
0 = obrigatória; regra em `DBA/database/README.md`). Para a matriz usada no teste
(`1856/3 - 2025.1`, id 328) há 168 disciplinas: 35 obrigatórias e **133 optativas**,
entre elas CIC0193, DPG0685, CIC0261, CIC0286, CIC0287 e CIC0288 (IA/aprendizado de máquina).

Ou seja: para responder bem não precisa de consulta nova ao banco no caso logado com
plano; basta cruzar o resultado da busca com `ctx.materias`.

`ctx.codigosComOferta` também já existe (matérias da matriz com turma no período).

### 2.4 A funcionalidade existe? Está comentada?

Existe em dois lugares, **não comentada**, mas fora do caminho da página `/assistente`:

| Onde | O que faz | Por que não ajuda hoje |
|---|---|---|
| `backend/src/services/chat/actuators/optativas_actuator.ts` (`buscarOptativas`, `resolveIdMatriz`, `optativasDaMatriz`) | Busca semântica restrita às optativas (`tipo_natureza = 1`) da matriz do aluno, sem já cursadas e com oferta | Só é registrada no orquestrador (`/chat/send`), usado só pelo Montador de Grade |
| `mcp_agent/api_producao.py` (`ferramenta_buscar_optativas`, tool `buscar_optativas_curso`) | Lista as optativas da matriz (era Maritaca) | Atende só `/assistente/analyze-sabia(-stream)`. No frontend, `sendMessageToSabia`/`streamMessageFromSabia` e `lib/actions/chatActions.ts` **não têm mais chamadores**, e a Maritaca paga ficou sem créditos (motivo da troca para a Claude, #413) |

Isso explica o "funcionava no passado": o recurso da época Maritaca está no serviço
Python, que a página não usa mais; o planejador que a substituiu nunca recebeu o
filtro por matriz.

### 2.5 Lacunas adicionais

- **Pedido sem tema** ("me recomenda optativas", "quais optativas eu posso fazer?"):
  nenhuma tool do planejador lista as optativas da matriz; `buscar_materias_unb`
  exige `termos_busca`.
- **Modo leve:** sem `planoInput` (aluno sem histórico/currículo no front) ou se
  `Utils.checkAuthorization`/`user-id` falhar, `/assistente/chat` cai em
  `criarContextoLeve()` com `ctx.materias = []`. Aí nem o cruzamento é possível.
- **Teste E2E fraco:** o caso `busca-tema` de `scripts/e2e_claude_qualidade.ts` só exige
  um código `AAA9999` qualquer na resposta; passa mesmo recomendando matéria de outro curso.

## 3. Abordagem recomendada

Corrigir no planejador legado, aproveitando o que já existe. Não migrar a página
`/assistente` para o orquestrador agora (mudança de protocolo: sessão no servidor ×
histórico no cliente, tools de plano diferentes; maior e com mais risco) e não
reativar o caminho Python/Maritaca (sem créditos e desconectado do frontend).

### Passo 1 — `buscar_materias_unb` classifica pela matriz

Em `materia_tools.ts`, quando `hasPlanoContext(ctx)`:

- montar um mapa `codigo → tipo_natureza` de `ctx.materias` (com `norm()`);
- nova situação para cada resultado:
  - `optativa_do_curso` (`tipo_natureza === 1`, não concluída, não em curso),
  - `fora_da_matriz` (não está em `ctx.materias`: só vale como **módulo livre**),
  - as atuais `ja_concluida`, `em_curso`, `obrigatoria_do_curso`;
- devolver em blocos separados: `optativas_do_curso` (ordenadas por similaridade,
  com `tem_turma_no_periodo` de `ctx.codigosComOferta` e `carga_horaria`),
  `outras_disciplinas_modulo_livre` (limitado, ex. 5) e `nao_recomendaveis`;
- `matriz_considerada: true` no JSON, para o modelo saber que a classificação é real;
- considerar equivalências: se o código buscado for substituto de uma optativa da
  matriz (`construirSubstitutosPorCodigo`, já usado no controller), classificar como
  `optativa_do_curso` (evita perder matérias que mudaram de código).

Sem plano no contexto (modo leve): ir ao **Passo 3**.

### Passo 2 — nova tool `listar_optativas_do_curso`

Para pedidos sem tema. Em `materia_tools.ts` (ou `plano_tools.ts`), registrada em
`tools/index.ts`, `requiresPlano: true`:

- entrada opcional: `filtro` (texto livre para nome/departamento), `apenas_com_oferta`
  (padrão `true`), `limite` (padrão 30, teto 60);
- saída: optativas da matriz (`ctx.materias` com `tipo_natureza === 1`) sem as
  concluídas/em curso, com código, nome, carga horária, departamento, oferta no período
  e dificuldade estimada quando houver; mais `total_optativas_pendentes`,
  `chOptativaFaltante` (do resumo do plano) e uma `instrucao_llm` curta ("liste os
  códigos; sugira por afinidade com o histórico; ofereça adicionar ao plano");
- ordenação: com oferta primeiro, depois por nível/código (determinística).

Sem I/O novo: tudo vem do contexto já montado.

### Passo 3 — modo leve resolve a matriz no servidor

Quando o contexto não tem plano mas o aluno está logado:

- extrair para um módulo compartilhado (ex. `services/agente/matriz_optativas.ts`) as
  funções `resolveIdMatriz` e `optativasDaMatriz` de `optativas_actuator.ts` (hoje
  privadas) e fazer o atuador importar de lá, sem mudar o comportamento dele;
- resolver a matriz do aluno no servidor a partir de `historicos_usuarios`
  (mesma lógica de `identificarAluno` em `PlanejamentoController.ts`), **nunca** do
  corpo da requisição;
- com a matriz: `buscar_materias_unb` filtra pelo conjunto de optativas;
  `listar_optativas_do_curso` lista a partir dele;
- sem matriz (aluno sem histórico): a tool devolve
  `{ aviso: "sem_matriz", instrucao_llm: "peça para enviar o histórico ou cadastrar o curso" }`
  e o modelo responde isso, em vez de "o sistema não me informa".

Detalhe a resolver na implementação: `/assistente/chat` hoje só chama
`montarContextoAgente` com `Utils.checkAuthorization` + header `user-id` + `planoInput`.
Verificar por que o contexto cai no modo leve em casos reais (ex.: `buildPlanoInput`
devolvendo `null` sem `curriculoCompleto`) antes de criar o fallback.

### Passo 4 — prompt do planejador

Em `system_prompt.ts`:

- listar a tool nova (item 14) e descrever as situações novas;
- regra 17 reescrita: "Para recomendar optativas, use `optativas_do_curso` (busca por
  tema) ou `listar_optativas_do_curso` (sem tema). Essas são optativas da matriz do
  aluno, confirmadas pelo sistema. `outras_disciplinas_modulo_livre` não contam como
  optativa: só mencione como módulo livre, deixando isso claro. Se a tool avisar
  `sem_matriz`, peça o histórico.";
- quando não houver tema, perguntar a área de interesse **ou** listar as com oferta,
  sem recusar.

### Passo 5 — testes (devem acompanhar o código)

`backend/tests-ts/`:

- `buscar_materias_unb`: com `ctx.materias` simulado (uma optativa, uma obrigatória,
  uma concluída e uma de fora), cada resultado cai no bloco certo; `matriz_considerada`;
  equivalência vira `optativa_do_curso`; modo leve com matriz resolvida no servidor;
  modo leve sem matriz → `sem_matriz`;
- `listar_optativas_do_curso`: exclui concluídas/em curso, filtro por texto, ordena
  com oferta primeiro, respeita o limite;
- registry: a tool nova está em `createDefaultRegistry` e no prompt;
- `optativas_actuator`: os testes atuais continuam passando depois da extração das funções;
- `scripts/e2e_claude_qualidade.ts` (chamada real, manual):
  - `busca-tema` passa a exigir códigos **dentro** das optativas da matriz do aluno de teste;
  - caso novo `optativas-sem-tema` ("Quais optativas eu posso fazer?") exigindo
    `listar_optativas_do_curso` e códigos da matriz;
  - caso negativo: a resposta não pode conter "não me informa"/"não sei quais são optativas".

Conferência manual no Docker local: as perguntas da issue na página `/assistente`, depois
`ai_tool_calls` para ver as tools usadas.

### Passo 6 — documentação

- `docs/kb/subsystems/backend-api-and-motor2.md`: tools do planejador e o cruzamento com a matriz;
- `docs/kb/subsystems/darcy-ai-orchestration.md`: registrar que o caminho Sabiá do
  frontend está sem chamadores (candidato a remoção em outra mudança);
- `npm run kb:check`.

## 4. Fora do escopo (registrar, não fazer agora)

- Migrar `/assistente` e Plano de Formatura para o orquestrador (`/chat/send`).
- Remover o código morto do caminho Sabiá no frontend (`sendMessageToSabia`,
  `streamMessageFromSabia`, `lib/actions/chatActions.ts`) e decidir o futuro de
  `/assistente/analyze-sabia*`.
- Recomendar por afinidade com o histórico (embeddings das concluídas) no planejador;
  o `grade_actuator` já faz algo parecido e pode ser reaproveitado depois.

## 5. Riscos e cuidados

| Risco | Cuidado |
|---|---|
| Matriz do aluno errada ou desatualizada | Resolver só no servidor; a de `historicos_usuarios` mais recente, como o resto do código |
| Optativa que mudou de código some da recomendação | Tratar equivalência (Passo 1) |
| Lista longa demais (133 optativas) estoura tokens | `limite` com teto, só pendentes, oferta primeiro; resumo de totais |
| Matriz sem optativas cadastradas (dado incompleto) | Distinguir "nenhuma cadastrada" de "nenhuma sobre o tema" no aviso |
| Filtro de escopo bloquear pedido de optativas | Já coberto ("optativas" está na lista DENTRO do `escopo_gate`); incluir na bateria |

## 6. Critérios de aceite

1. "Me recomenda optativas sobre IA" (aluno da matriz 1856/3) cita só optativas da
   matriz (ex.: CIC0286, CIC0287), sem concluídas, e diz quais têm turma no período.
2. "Quais optativas eu posso fazer?" lista optativas pendentes da matriz, sem recusar.
3. Aluno sem histórico recebe um pedido claro para enviar o histórico.
4. Nenhuma resposta diz que o sistema não informa quais são as optativas.
5. Testes unitários novos verdes, suíte do backend sem regressão, `tsc` limpo, e2e
   manual com os casos novos passando.

## 7. Arquivos previstos

| Arquivo | Mudança |
|---|---|
| `backend/src/services/agente/tools/materia_tools.ts` | Classificação pela matriz; tool `listar_optativas_do_curso` |
| `backend/src/services/agente/tools/index.ts` | Registrar a tool nova |
| `backend/src/services/agente/system_prompt.ts` | Regra 17 e lista de tools |
| `backend/src/services/agente/matriz_optativas.ts` (novo) | `resolveIdMatriz`, `optativasDaMatriz`, matriz do aluno no servidor |
| `backend/src/services/chat/actuators/optativas_actuator.ts` | Importar do módulo compartilhado (sem mudar comportamento) |
| `backend/src/controllers/assistente_controller.ts` | Só se o fallback do modo leve exigir passar o id do aluno |
| `backend/tests-ts/*` | Testes do Passo 5 |
| `backend/scripts/e2e_claude_qualidade.ts` | Casos novos e critério mais forte |
| `docs/kb/subsystems/*.md` | Passo 6 |
