# Simulado: cabeçalho dobrável com relógio e índice animados

Data: 2026-10-16. Pedido do mantenedor: alinhar o simulado ao design atual; o relógio deve
"dobrar" para o topo e o botão de navegar entre questões deve virar um ícone no canto superior
direito do cabeçalho dobrável; tudo animado.

## Estado atual (lido em `nofluxo_estudos/lib/ui/community.dart`, `_ExamScreenState.build`)

`StudyPage` com texto solto: label, "Tempo restante" + relógio (`Key('exam-clock')`), aviso,
`OutlinedButton` "Ir para uma questão" (`Key('exam-index')`) que abre lista de `ListTile`
"Questão N", contador, barra linear, enunciado, alternativas, confirmar/limpar/pular, encerrar,
"Atualizar prazo / retomar". Rota `/exam/:id` é `fullscreenDialog`.

## Mudança (só o simulado em andamento; resultado fica para depois)

1. `Scaffold` + `CustomScrollView` com `SliverPersistentHeader(pinned)` `_ExamHeader`:
   - expandido: degradê `p.hero` com base arredondada, rótulo "SIMULADO CGU", relógio grande,
     "O prazo continua fora do app", barra de respondidas/em branco;
   - dobrado: uma linha com fechar (esq.), pílula do relógio + "n/N" (centro) e ícone de índice
     (dir., `Key('exam-index')`, tooltip "Ir para uma questão");
   - interpolação por `shrinkOffset` (tamanho/posição do relógio, opacidade do resto);
     snap ao soltar no meio; ao mudar de questão, anima para dobrado.
   - relógio único (`Key('exam-clock')`); < 15 min dourado; < 5 min pulso por segundo;
     prazo zero → "Prazo encerrado".
2. Questão em `AnimatedSwitcher` por posição: fade + deslize na direção do movimento; chip da
   seção (Básicos/Complementares/Específicos) e "Questão n de N".
3. Índice em bottom sheet: contagem, legenda e grade por seção de blocos numerados
   (`Key('exam-jump-i')`, semântica "Questão N, respondida/em branco/atual"), entrada escalonada.
4. Mantidos: `exam-answer-*`, `exam-confirm`, `exam-clear`, `exam-finish`, TextButtons
   "Revisar respostas / omissões" e "Atualizar prazo / retomar" (usados por testes).
   O teste de integração da comunidade passa a tocar `exam-jump-0` em vez de "Questão 1".
5. Reduzir Movimento: durações zero, sem pulso, sem snap animado. Texto ampliado: relógio do
   cabeçalho com escala limitada (como o login) para caber no dobrado.

## Riscos e verificação

- Regra de negócio intacta: nada muda em `answer`, `finish`, `load`, prazo ou fila.
- `exam_revision_review_test.dart` e `community_journey_test.dart` continuam passando.
- Widget test novo: dobra (relógio presente nos dois estados), índice salta para a questão,
  Reduzir Movimento sem animações pendentes, 320pt/2,0x sem overflow.
- Visual no simulador iOS (exige Docker local de pé para login).

## Revisão

Autorrevisão (o mantenedor interrompeu a rodada anterior de subagentes): checado contra testes
existentes, chaves e regras de prazo; sem alteração de dados ou API.
