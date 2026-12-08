# Simulador de IRA — plano e status

Plano para transformar o simulador de IRA (#315) numa ferramenta de decisão, no celular e no desktop. O objetivo é que o aluno entenda o peso de cada matéria, veja o que cada faixa de IRA destrava na UnB e descubra o que precisa tirar para chegar lá.

## Status

| Fase | Estado | Onde |
|---|---|---|
| 1. Base | **Feita** | PR #426 (`feat/315-ira-plano-formatura` → `release/v2.4.0`) |
| 2. Interface | Não iniciada | — |
| 3. Entendimento | Não iniciada | — |
| 4. Alcance | Não iniciada | — |
| 5. Depende de confirmação | Não iniciada | — |

O que a Fase 1 entregou:

- Store `frontend/src/lib/stores/ira-simulador.store.svelte.ts` com grupos, escolhas, cenário, persistência em localStorage por usuário e sincronização entre abas. Os rótulos "IRA simulado" do Plano de Formatura leem dele.
- Componentes em `frontend/src/lib/components/ira/` (`SimuladorIra.svelte`, `CalculoIraTex.svelte`).
- Rota `(protected)/simulador-ira` com item "Simulador de IRA" no menu Planejamento. O botão "Simular IRA" do Plano de Formatura navega para ela.
- Ao trocar de conta na mesma aba, `planoFormaturaStore.limparMemoria()` descarta o plano anterior. O `reset()` não serve para isso, porque grava as preferências padrão no backend do novo usuário.

## Como o IRA funciona

Resolução CEG 0001/2020, já implementada em `frontend/src/lib/utils/ira-simulador.ts`:

- IRA = Σ(E·Cr·Se) / Σ(Cr·Se), de 0 a 5. Cada matéria pesa `créditos × semestre`, com o semestre limitado a 6.
- Uma matéria do 6º semestre em diante pesa **6× mais** que uma de mesmos créditos do 1º. Menção ruim tarde custa caro; menção boa tarde recupera rápido.
- Reprovação com menção (MI, II, SR) fica para sempre, mesmo depois de refazer. REPF, trancamento e aproveitamento não entram.

## Onde o IRA pesa na UnB

| Uso | Regra encontrada | Fonte |
|---|---|---|
| Intercâmbio (INT) | IRA ≥ 2,7 para se inscrever | Editais INT nº 7 e nº 16 |
| Iniciação científica voluntária | IRA ≥ 2,8 | Edital PIBIC 2026/27 |
| PIBIC / PIBITI com bolsa | IRA ≥ 3,0 | Editais ProIC 2025 e 2026/27 |
| Dupla diplomação | IRA ≥ 3,0 (requisito) e desempate final | CEPE 130/2026, art. 14–15 |
| Mudança de curso | Classificação pela carga horária em obrigatórias do curso pretendido. Desempate: MP nas obrigatórias e optativas do curso pretendido cursadas na UnB → carga horária total no curso pretendido → IRA | Edital DEG/SAA 04/2026, itens 3.3 e 3.5; CEPE 0130/2026, art. 12, IV (lidos em 03/12/2026) |
| Matrícula em turma | Último desempate, depois de DACES, formando, posição no curso e aderência ao fluxo | Notícia SIGAA (2022) e página da SAA |
| Monitoria | IRA e MP entram na seleção; varia por unidade | Edital FE 2024 |
| Editais específicos | Podem exigir bem mais (ex.: IRA 4,0 no edital IL/UCD 2026) | Edital IL 01/2026 |
| Mestrado | Cada PPG pontua o histórico à sua maneira; o modelo do DPG não fixa IRA | Modelo de edital DPG 2026 |

Não confirmado:

- A fórmula exata da Média Ponderada (MP): o PDF da resolução deu 404. Sei só que é por curso e que módulo livre não entra.
- A ordem de prioridade de matrícula vigente: a fonte mais clara é de 2022.
- Mudança futura na fórmula do IRA: nenhuma proposta encontrada. A CEPE 130/2026 (junho/2026) mantém o IRA como está.

Por isso os marcos ficam num arquivo de configuração com fonte e data, e a tela sempre diz "confira o edital vigente".

## Problemas da interface antes do plano

- Tudo empilhado num modal estreito; no celular o resultado some ao rolar a lista de matérias. *(Fase 1 trocou o modal por página; o layout é da Fase 2.)*
- Menção escolhida por `<select>` nativo com 8 opções em cada linha: lento no toque.
- As barras da trajetória são normalizadas entre mínimo e máximo, então 4,10 → 4,12 parece um salto enorme.
- O histórico cursado aparece só como "Hoje"; não dá para ver a evolução real.
- A meta só responde "tire X em tudo", o que quase nunca é realista.
- Sem plano de formatura gerado, não há nada para simular.
- O subtítulo do sheet é cortado no celular (`truncate` em `ResponsiveSheet.svelte`).
- Só abre pelo Plano de Formatura, embora o IRA apareça no perfil e no fluxograma.

## Fases

### Fase 1 — Base (feita)

- Extrair o estado do simulador de `PlanoFormaturaView.svelte` para um store.
- Quebrar o modal em componentes em `lib/components/ira/`.
- Criar a rota `(protected)/simulador-ira` e registrar em `lib/config/routes.ts`.

### Fase 2 — Interface

- **Layout**: no desktop, duas colunas (resultado e gráfico fixos à esquerda, matérias à direita). No celular, cabeçalho fixo com IRA atual → simulado e o delta, e o resto rolando por baixo.
- **Seletor de menção**: chips `SS MS MM MI II SR` com alvo de toque de 44px no lugar do `<select>`; "Trancar / não cursar" como ação separada.
- **Gráfico de trajetória**: linha com escala fixa, histórico real + futuro simulado, e linhas horizontais nos marcos (2,7 / 3,0 / meta).
- **Entradas**: abrir o simulador pelos chips de IRA do perfil (`perfil/+page.svelte`) e do fluxograma (`ProgressSummarySection.svelte`, `FluxogramViewportChrome.svelte`).
- Corrigir o `truncate` do subtítulo, revisar estados vazios (sem histórico, sem plano, upload antigo) e remover o modal antigo.

### Fase 3 — Entendimento

- **Peso de cada matéria**: mostrar em cada linha quanto ela mexe no IRA (diferença entre SS e MM), ordenável.
- **Marcos do IRA**: painel "o que seu IRA destrava" com os limites da tabela acima, marcando atingido / falta X / em risco no cenário pessimista. Dados em `lib/config/ira-marcos.ts`, com fonte, data e link.
- **Meta inteligente**: em vez de menção uniforme, responder "X créditos de SS e o resto MS", e por semestre. Mostrar também a faixa possível (pior caso ↔ SS em tudo).
- **E se…**: comparar trancar × tirar MI × reprovar numa matéria; explicar na hora que refazer não apaga a reprovação.
- **Explicação em linguagem simples** acima do passo a passo em TeX.

### Fase 4 — Alcance

- **Simular sem plano**: matérias hipotéticas (créditos + menção) e a grade do Montador (`planejamento/grade`) como próximo semestre.
- **Cenários salvos**: guardar e comparar dois cenários.
- **Compartilhar**: exportar imagem ou PDF (`html2canvas-pro` e `jspdf` já estão no projeto).
- **Darcy**: botão "perguntar ao Darcy" com o contexto da simulação.

### Fase 5 — Depende de confirmação

- **Média Ponderada (MP)**: calcular e simular, depois de ler o art. 3º da resolução. É o que mais pesa em mudança de curso.
- **Calculadora pública** `/calculadora-ira` com entrada manual, sem login.

## Execução

Cada fase segue a skill `nofluxo-subagents`: analista de código antes, implementação pelo agente principal, testador e revisor de PR depois. Revisão mais rigorosa nas Fases 1 e 3 (estado compartilhado e matemática da meta, onde um erro muda o IRA mostrado); revisor de segurança só na calculadora pública. PRs vão para `release/v2.4.0`.

## Verificação

- `npm run test:unit` no frontend, com testes novos junto de `ira-simulacao.test.ts`.
- Conferir com um histórico real que o IRA recalculado bate com o oficial.
- Testar em 375px e 1280px, tema claro e escuro.
- Playwright (`tests-e2e/`): abrir o simulador, trocar uma menção, definir meta, ver um marco mudar de estado.
