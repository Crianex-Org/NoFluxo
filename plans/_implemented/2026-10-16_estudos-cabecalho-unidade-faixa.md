# Cabeçalho de unidade com faixa e setas por baixo (percurso em cartões)

Data: 2026-10-16. Pedido do mantenedor: o título da unidade ("1 Estado e legitimidade · 0/1") é
cruzado pela seta do percurso; dar fundo ao título e fazer a seta passar por baixo dele.

## Estado atual (lido em `nofluxo_estudos/lib/ui/trail_ui.dart`)

- `TrailRow(header: true)` envolve `TrailUnitHeader` em `CustomPaint(painter: _TrailPainter)`.
  O painter é desenhado **atrás** do child.
- No ramo `header` do painter: se `incoming && nextX != null`, desenha a vertical da seta de
  `y=0` a `y=size.height` em `x` e um divisor horizontal no rodapé com um "pulo" semicircular
  em `x`; senão, só o divisor reto.
- `TrailUnitHeader` é texto transparente (rótulo + contador), padding `fromLTRB(0,10,0,18)`;
  por isso a vertical aparece atravessando o texto.
- Usado só em `screens.dart` (~l. 436) para `UnitEntry` nos estilos que usam `TrailRow`
  (cartoes, padrão, e trilha, debug).

## Mudança

1. `TrailUnitHeader`: o rótulo e o contador ficam dentro de uma **faixa opaca**
   (`DecoratedBox` com `ShapeDecoration`, cor `StudyPalette.brandSoft`, `RoundedSuperellipseBorder`
   raio 10, padding interno h12/v8). Margem externa vertical mantida (10 acima, 14 abaixo) para
   que a seta fique visível entrando e saindo da faixa. Texto continua `brandInk`.
2. `_TrailPainter` ramo header: mantém **só** a vertical contínua (quando `incoming && nextX`);
   remove o divisor e o pulo — a faixa já delimita a unidade. Como o painter fica atrás do child,
   a seta passa por baixo da faixa e reaparece abaixo dela. Sem `incoming` (primeira unidade) ou
   sem próxima, nada é desenhado. Remover os parâmetros `divider` e `surface` de `_TrailPainter`
   (o primeiro fica sem uso; o segundo já não era lido) e da chamada em `TrailRow`.
3. Comentários de `TrailRow`/`TrailUnitHeader` atualizados (não falam mais em divisor/pulo).

Fora de escopo: estilo `fluxo` (não usa `TrailRow`), legenda, cartões, lógica de sugestão.

## Riscos e verificações

- **Contraste** `brandInk` sobre `brandSoft`: já coberto em `test/design_palette_test.dart:53`
  (5,42:1 claro; 7,55:1 escuro).
- **Opacidade**: a faixa precisa ser opaca para esconder a seta. Acrescentar `brandSoft.a == 1`
  ao teste de paleta nos dois temas.
- **Texto ampliado**: faixa cresce com o texto; rótulos longos ("9 Estado e modelos de
  desenvolvimento econômico") quebram linha dentro da faixa, contador à direita.
- **Semântica** inalterada (header, label "título, x de y aprendidos").
- **Testes**: `flutter test` e `flutter analyze`; teste de widget escopado em `TrailUnitHeader`
  (decoração com `brandSoft`), checando a ordem: o cabeçalho está no child de um `CustomPaint` com
  `foregroundPainter == null`. Rodar claro/escuro e 320pt com texto 2,0 sem overflow. Verificação visual no simulador iOS
  (claro/escuro) na disciplina Estado, incluindo a primeira unidade (sem seta acima).
- Guia PDF (edição 3) mostra o cabeçalho antigo nas páginas 5–6; recapturar só se pedido
  (`integration_test/guide_capture_test.dart` gera essas telas).

## Revisão

Revisor independente (2026-10-16): sem bloqueios; achados não bloqueantes incorporados acima
(contraste já coberto, asserção de opacidade, parâmetros mortos, teste escopado com z-order).
