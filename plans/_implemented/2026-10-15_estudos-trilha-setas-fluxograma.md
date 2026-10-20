# Experimento: trilha estilo Duolingo com setas do fluxograma

Data: 2026-10-15 · Worktree: `nofluxo-dos-estudos-teste-design` · Complementa DEC-STUDY-013
Estado: **implementada (experimento)** (revisão: sem bloqueios; §Revisão prevalece)

## Pedido

"Fazer testes" da lista de conteúdos como caminho estilo Duolingo, ligado pelas **setas do
fluxograma** (referência: `fluxo_software.pdf`, fluxograma oficial UnB de Engenharia de Software).
O fluxo atual continua como padrão ("manter como está").

## Referência das setas (PDF examinado)

Linhas finas azuis, **ortogonais com cantos retos**, saindo da lateral de um cartão e entrando na
lateral/topo de outro com **ponta triangular cheia**; cruzamentos usam **"pulo" semicircular**
(line hop) sobre a linha cruzada.

## Escopo (experimento, atrás de preferência)

- Preferência por conta `pathStyle`: `fluxo` (padrão, atual), `trilha` (nós circulares) e
  `trilhaCartoes` (cartões de matéria compactos). Seletor em Conta › Estudo, rotulado
  "Estilo do percurso (teste)". Persistência igual às demais preferências.
- **Geometria determinística**: cada linha do nível tem altura fixa por tipo (cabeçalho de
  unidade 48; tópico 140 em `trilha`, 120 em `trilhaCartoes`), multiplicada pela escala de texto
  (limitada a 2×); posições x seguem o zigue-zague (0, −1, −1.6, −1, 0, 1, 1.6, 1 × amplitude;
  amplitude 0 com texto > 1,3× e reduzida < 360pt). Um único `CustomPaint` atrás da coluna desenha
  todas as setas a partir dessas coordenadas — sem medir widgets.
- **Seta entre tópicos consecutivos** (ordem do programa, não pré-requisito): sai da lateral do nó
  voltada para o próximo (ou da base se mesma coluna), segue horizontal até o x do próximo, desce
  e entra pelo topo com ponta triangular. Cor `outline`; trecho até o sugerido em roxo.
- **Cabeçalho de unidade** = linha divisória fina horizontal com rótulo à esquerda e "x/y" à
  direita; quando uma seta vertical cruza essa linha, a linha da unidade recebe o **pulo**
  semicircular (assinatura do fluxograma). Cabeçalho continua não interativo com `node-<id>`.
- Nó `trilha`: círculo 64 com cor de status (verde/roxo/neutro), **código do tópico** dentro
  ("1.1"; sem código → ícone de status), título abaixo (2 linhas), "SUGERIDO" em pílula acima do
  sugerido; semântica igual ao cartão atual. Nó `trilhaCartoes`: `StudyMateriaCard` com largura
  ~62% da coluna, deslocado pelo zigue-zague.
- Toque abre o mesmo cartão ancorado ("Estudar este conteúdo"); chaves `node-<id>` no nó.
- Ramos não-inline continuam `BranchCard` (fora da trilha).

## Testes

- Unidade: geometria (x/y por linha, rotas das setas, detecção de cruzamento com cabeçalhos).
- Widget: os três estilos renderizam o mesmo nível sem exceção em 320pt/200% e 400pt/1×, claro e
  escuro; semântica e chave `node-<id>` presentes; preferência isolada por conta.
- Simulador iOS: capturas dos três estilos no nível "Estado, democracia…" e PDF comparativo.

## Riscos

- Altura fixa corta títulos muito longos (2 linhas + reticências; detalhes completos no cartão).
- Setas significam ordem do programa, não pré-requisito — legenda deixa explícito.
- Experimento: nenhum teste de integração muda; padrão continua `fluxo`.

## Revisão (prevalece)

1. **Pintura por linha**, como `FlowRow`: cada `TrailRow` recebe x anterior/atual/próximo e pinta só
   seus trechos (entrada pelo topo com ponta, saída lateral + descida). Altura intrínseca; ramos
   (`BranchCard`) interrompem a trilha e outra começa depois. Sem alturas fixas nem canvas global.
2. Zigue-zague com `Align` dentro da largura da linha (sem translate fora dos limites); amplitude
   reduzida < 360pt e zero com texto > 1,3×.
3. Setas = ordem do programa (pedido explícito). Sem trecho roxo; só o nó sugerido é destacado.
   Legenda "Setas: ordem do programa".
4. Chave `node-<id>` e `currentKey` no nó tocável; teste de widget toca o centro do nó em cada
   estilo e espera "Estudar este conteúdo".
5. Círculo com selo de status (ícone) além da cor; semântica = código, título, estado, "sugerido".
6. Pulo semicircular só no divisor da unidade, abaixo do texto, no x onde a seta cruza.
7. `pathStyle` desconhecido → `fluxo`; seletor só em build de debug (`kDebugMode`).


## Entrega (15/10/2026)

Implementado atrás de `pathStyle` (padrão `fluxo`; seletor "Estilo do percurso (teste)" só em debug):
`lib/ui/trail_ui.dart` (`TrailRow`, `TrailCircleNode`, `TrailUnitHeader`, `TrailLegend`),
`TreeScreen.trailRow` em `screens.dart`, `StudyPrefs.pathStyle`. O estilo de matéria é `cartoes`
(não `trilhaCartoes`). Ajuste após o simulador: a seta sai **abaixo** do conteúdo do nó (antes
cruzava o título) e o zigue-zague só reduz abaixo de 300pt de conteúdo. Verificação: `flutter
analyze` limpo, `flutter test` 142/142 (inclui `trail_design_test.dart`: 3 estilos × 400pt/1× e
320pt/2×, toque em `node-<id>`, semântica), iOS 26.2 em trilha e cartões. Comparativo:
`docs/nofluxo-dos-estudos/evidence-gamificacao-20261015/NoFluxo-dos-Estudos-trilha-setas-20261015.pdf`.
Limite observado: no programa CGU cada unidade tem um só tópico, então toda seta cruza um divisor.

## Escolha do mantenedor (15/10/2026)

O mantenedor escolheu **Cartões (matéria + setas)** como percurso padrão. `StudyPrefs.pathStyle` e
`pathStyleFrom` passam a cair em `cartoes`; build de release usa sempre `cartoes` (builds anteriores
gravaram `fluxo` como padrão nas preferências), e o seletor de debug mantém Fluxo/Trilha só para
comparação. `flutter analyze` limpo, `flutter test` 142/142.
