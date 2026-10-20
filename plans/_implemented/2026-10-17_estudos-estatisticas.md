# Estatísticas do estudante com gráficos animados

Data: 2026-10-17. Pedido do mantenedor: uma página de estatísticas para o aluno acompanhar o
próprio progresso, com gráficos animados.

## Dados (sem mudança de backend)

- `GET /studies/activity` (global): `days[42]{day,xp,active}`, `xp.total/today`,
  `streak.current/longest`, `counts{answered,correct,theory_reads,sessions_completed,
  perfect_sessions}` (backend/src/services/studies/learner.ts `activity`). O app hoje só lê
  `theory_reads`; `Activity` passa a ler os demais contadores (opcionais, sem quebrar o parse).
- `GET /studies/subjects/:id/progress`: por tópico `valid_attempts`, `last10_correct`, `learned`,
  `mastered`, `theory_read`.
- `GET /studies/subjects/:id/tree`: nós para agrupar tópicos por disciplina (ancestral de altura
  ≤ 2 até as folhas; títulos em caixa alta viram frase).
- `GET /studies/subjects/:id/history?limit=100`: `correct` e `client_answered_at` → acerto por dia.

## Tela `/stats/:subject` (`lib/ui/stats_ui.dart`), entrada "Estatísticas" em "Mais" na raiz

1. Resumo: XP total (contagem), nível com anel até o próximo, ofensiva atual/recorde, acerto geral
   (anel, `correct/answered`).
2. "XP nos últimos 42 dias": barras com crescimento escalonado, linha tracejada da meta diária,
   hoje destacado, toque mostra dia e XP.
3. "Acertos recentes": linha de acerto diário (últimas ≤100 respostas) que se desenha, com área.
4. "Conteúdos": donut geral (aprendidos/total) e barra empilhada por disciplina (dominados,
   aprendidos, em andamento, não iniciados) animada.
5. Linha final: sessões concluídas, sessões perfeitas, teorias lidas.

Pintores próprios (sem dependência nova). Reduzir Movimento: estados finais imediatos. Cada gráfico
tem `Semantics` com resumo textual. Recompensas desligadas: oculta XP/nível/ofensiva, mantém acertos
e conteúdos. Falha de uma fonte esconde só o bloco correspondente.

## Verificação

Testes de widget com dados controlados (agrupamento por disciplina, porcentagens, toque na barra,
Reduzir Movimento, 320pt/2,0x sem overflow) e de parse dos contadores. Visual no simulador iOS
(claro/escuro) e gravação da animação.

## Revisão

Autorrevisão contra os formatos do backend citados acima.
