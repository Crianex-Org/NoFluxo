# Simulado: barra de status clara e resultado no design atual

Data: 2026-10-16. Pendências do cabeçalho dobrável (commit 0d4a51d73): a barra de status do
sistema fica escura sobre o cabeçalho roxo; o resultado ainda usa o layout antigo de texto solto.

## Mudança

1. `inProgress` em `nofluxo_estudos/lib/ui/community.dart`: envolver o `Scaffold` em
   `AnnotatedRegion<SystemUiOverlayStyle>(value: SystemUiOverlayStyle.light)`, como o login.
2. Resultado (`done`), mesma tela e dados (`score.correct/total/unanswered`,
   `weighted_score/max_score`, `sections[{id, correct, wrong, unanswered, score, max_score,
   minimum, minimum_met}]`, `total_minimum`, `objective_minima_met`):
   - herói roxo: rótulo, pontos com contagem animada, selo de mínimos atingidos/não atingidos,
     três blocos: "c/t acertos", "e erros", "u omissões" (textos exatos usados por testes);
   - cartão por bloco com barra animada (pontos/máximo, negativo = 0) e marca do mínimo;
   - aviso de que discursiva/classificação oficial não fazem parte;
   - revisão com filtros Todas/Erradas/Em branco e cartões: "Questão n", chip de estado, sua
     resposta, "Gabarito: …" e texto da alternativa correta, explicação em painel suave, ações
     "O que eu errei?" (`exam-feedback-*`) e "Comentários".
   - Reduzir Movimento: contagem e barras instantâneas.

## Riscos e verificação

- Sem mudança de regra, API ou cache. Testes de `exam_revision_review_test.dart` (textos
  exatos e posição do resumo no topo) e `community_journey_test.dart` continuam válidos.
- Novo teste de widget: herói, seções, filtro "Em branco" e 320pt/2,0x sem overflow.
- Visual no simulador iOS: cabeçalho com barra de status clara, resultado claro/escuro.

## Revisão

Autorrevisão contra os testes e o formato do `score` em `backend/src/services/studies/exam-blueprint.ts`.
