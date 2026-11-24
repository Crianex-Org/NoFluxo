# Nofluxo dos Estudos — identidade NoFluxo no lugar do visual Duolingo

Data: 2026-10-15 · Worktree: `nofluxo-dos-estudos-teste-design` · Complementa DEC-STUDY-013
Estado: **implementado localmente em 15/10/2026** (evidência: `docs/nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md`, seção de atualização) — v2 aprovada para implementação (revisão adversarial da v1: sem bloqueios, 8 achados maiores incorporados na §6, que prevalece)

## 1. Pedido

O mantenedor pediu distanciar o app do Duolingo com ícones/desenhos próprios. Um colega sugeriu
"colocar outro componente nosso, tipo o componente da matéria"; o mantenedor pediu inspiração no
site NoFluxo. Respostas explícitas: mudar **caminho + ícones + botões**; manter mecânicas de
recompensa (XP, ofensiva, meta, celebração) e o painel de feedback inferior; **ícone de ofensiva
próprio e animado** (SVG/Rive ou similar). Pergunta também respondida: o caminho mostra um bloco
por unidade porque o programa CGU tem um tópico por "Unidade".

## 2. Referência: site NoFluxo (examinado ao vivo em no-fluxo.crianex.com e no código)

- `frontend/src/lib/components/fluxograma/cards/SubjectCard.svelte`: cartão retangular, ícone de
  status + código em caixa alta + pílula "4cr", nome em caixa alta 2 linhas, cor por status
  (Aprovado verde, Matriculado roxo, Disponível laranja, Reprovado vermelho, Bloqueado cinza),
  faixa esquerda de 4px no tema claro, selos nos cantos inferiores (pré-requisito ✓/!).
- Cabeçalho de coluna "SEMESTRE n" em pílula com tinta roxa + pílula de horas.
- `PrerequisiteConnections.svelte`: conectores **ortogonais (cotovelo) com cantos arredondados e
  ponta de seta** — o "fluxo" é o desenho de marca.
- Landing/catálogo: botões em pílula, rótulo em caixa alta espaçado com ícone e brilho roxo;
  selos de ícone redondos roxos; títulos em caixa alta com a palavra-chave em roxo; cartões de
  curso com linha de brilho roxa no topo, quadrado de ícone e pílula "200 cr".

## 3. Mudanças

### 3.1 Caminho → "fluxo de estudo"

- **Nó = cartão de matéria** (`StudyMateriaCard`), largura limitada (≈ 280pt, nunca > tela − 32),
  coluna única, sem zigue-zague: linha 1 = ícone de status + código do tópico (prefixo numérico do
  título, ex. "1.1"; sem prefixo → "TÓPICO") + pílula "20q"; linha 2 = nome (sem o prefixo) em
  caixa alta, 2 linhas; faixa esquerda colorida + fundo pastel pela cor do status; selo inferior
  esquerdo "✓"/"!" de pré-requisitos quando o tópico tem pré-requisitos (verde atendidos, âmbar
  não). Cores = legenda do site: Dominado/Aprendido verde (ícone diferente: selo × check), Em
  andamento roxo, **Sugerido laranja ("Disponível")**, Não iniciado cinza. Nada é bloqueado
  (pré-requisito não atendido é só o selo "!").
- **Conectores ortogonais**: entre cartões consecutivos do mesmo grupo, `CustomPainter` desenha
  linha vertical com cotovelo arredondado e ponta de seta (cor `outline` / roxo quando o destino é
  o sugerido). Apenas gráfico (`ExcludeSemantics`).
- **Unidades**: unidade com **um** tópico vira um cartão com sobrelinha "UNIDADE 1" (o título da
  unidade) — sem faixa separada; unidade com vários tópicos ganha cabeçalho em pílula estilo
  "SEMESTRE n" (tinta roxa, caixa alta) + pílula "n conteúdos · x aprendidos".
- Remove: balão "COMEÇAR", anel circular, lábio 3D, coroa. O sugerido mostra "SUGERIDO" na pílula
  do cartão e borda laranja; o cartão ancorado de detalhes continua ("Estudar este conteúdo").
- Ramos mais profundos (cartões lilás) viram **cartão de curso do site**: superfície com linha de
  brilho roxa no topo, quadrado de ícone, pílula "x/y" no canto, nome em caixa alta, barra de
  progresso fina. "Ver programa" na raiz usa o mesmo cartão em versão destacada (fundo roxo).
- Legenda compacta de status (pontos coloridos como no site) no topo do fluxo.

### 3.2 Ícones próprios (desenhados, sem emoji)

- **Ofensiva animada** (`OfensivaMark`, `CustomPainter` + `AnimationController`): um pequeno
  fluxo — três nós ligados por conector em cotovelo com seta; quando ativo, um pulso percorre o
  conector e os nós acendem em sequência (laranja), terminando aceso; inativo = traço cinza.
  Tamanhos: pílula (22), card da conclusão (56), tela Ofensiva (96, com contagem animada). Anima
  uma vez por montagem (≤ 1,2 s), **nunca em loop**; Reduce Motion → estado final estático.
  Substitui a chama em todas as telas (home, conclusão `FlameIgnite`, `/streak`, semana,
  calendário).
- **XP**: troca o raio (símbolo do Duolingo) por um **token "nó"** desenhado: círculo com seta de
  saída em cotovelo (`XpMark`), dourado; pílulas e chips mostram "+10 XP".
- **Nível**: troca o escudo/hexágono por pílula estilo "SEMESTRE" ("NÍVEL 3").
- Estrelas da conclusão continuam (comuns a muitos apps), em dourado.

### 3.3 Botões e cartões de resposta

- `ChunkyButton` (mantém nome/API e o `FilledButton` interno por causa dos testes): **pílula**
  (StadiumBorder), rótulo em caixa alta com espaçamento 1.0, ícone opcional à esquerda, brilho
  roxo suave (sombra roxa 30%), pressão = escala 0,97 em 100 ms; sem lábio 3D. Tons: roxo, claro
  sobre roxo, contorno.
- `AnswerChoice`: sem lábio; cartão com faixa esquerda de 4px (padrão do cartão de matéria):
  neutro → borda; selecionado → faixa e tinta roxas; acerto → verde; erro → vermelho. Rádio
  preenchido continua. Simulado continua sem veredito.
- `PressLip` deixa de ser usado; remover.

### 3.4 Tipografia de marca

- Títulos de herói em caixa alta com a palavra-chave em roxo claro (padrão do site): "META
  **DIÁRIA**", "SEU **PERCURSO**", "REVISÕES DE **HOJE**" — somente em heróis/cabeçalhos curtos,
  nunca em texto de leitura.
- Sobrelinhas em pílula (como "PLATAFORMA INTELIGENTE DA UNB").

## 4. Testes e verificação

- Mantém chaves (`node-<id>` no cartão; `start-exam`, `finish-theory`, `next-question`, etc.),
  classes (`PathNode` pode ser substituído — atualizar `path_design_test`; `AnswerChoice`,
  `CourseCard`), textos usados nos testes.
- Novos testes: código/nome do tópico extraídos do título; agrupamento (unidade 1 tópico →
  cartão com sobrelinha; vários → cabeçalho); semântica do cartão (rótulo com código, nome,
  estado, "sugerido"); `OfensivaMark` sem tickers após assentar e estático em Reduce Motion;
  320pt/200% nos dois temas; contraste dos pares novos (texto de status sobre pastel ≥ 4,5:1).
- `flutter analyze`, `flutter test`, simulador iOS e Android (claro/escuro), gravação de um ciclo
  de resposta e da animação da ofensiva; atualizar PDF de telas e evidência.
- Pre-flight: zero literais de cor fora do tema; nenhum raio/chama/coroa restante (`grep` por
  `bolt`, `flame`, `rosette`).

## 5. Riscos

- Cartões em coluna única ocupam mais altura que nós circulares: limitar a 2 linhas e manter
  rolagem automática para o sugerido.
- Caixa alta em nomes longos reduz legibilidade: aplicar só ao nome no cartão (2 linhas,
  reticências) com rótulo semântico em caixa normal.
- Sem commit/push/merge (regra global).

## 6. Revisão da v1 (prevalece sobre §3–§4)

1. **Unidade nunca vira cartão mesclado.** Toda unidade (inline ou link) é uma linha de cabeçalho
   própria, não interativa quando inline, com a chave `node-<unitId>` e `Semantics(header)`; as
   jornadas que tocam todos os ancestrais continuam válidas. Cabeçalho compacto (não pílula
   estádio): sobrelinha "UNIDADE" + título em caixa normal + "x/y aprendidos" (`leafProgress`).
   Unidades de 1 tópico ficam leves porque o cabeçalho é compacto e o conector é contínuo.
2. **Botões em caixa normal** ("Estudar este conteúdo", "Praticar 10 questões" etc.); caixa alta
   só em sobrelinhas, códigos e pílulas. Título bicolor só onde nenhum teste verifica o texto.
3. **Testes a atualizar**: `path_design_test` (sai `zigzag`; `UnitBand` → novo cabeçalho; mantém
   regex "sugerido agora" na semântica do cartão), `currentKey` no novo cartão, ícones Material de
   `AnswerChoice` mantidos (`cancel_rounded`, `check_circle_rounded`, `radio_button_checked_rounded`).
   `pathEntries`/`suggestedTopic` inalterados (agrupamento só na renderização).
4. **Escopo completo de ícones**: todos os usos de `flameIcon`/`boltIcon`/`rosette`/`shield`/troféu
   em `rewards_ui.dart`, `session_ui.dart` e `screens.dart` migram para marcas próprias;
   `BrandStatTile`, `BrandStatTileLite`, `StudyEmptyState` e `_StatTile` passam a aceitar `Widget`
   no lugar do ícone. `PressLip` sai também de `ContinueHero`.
5. **Código do tópico**: `topicCode(title)` puro → `(code?, name)` com regex
   `^(\d{1,2}(?:\.\d{1,2}){0,3})\s+(\S.*)$`, aplicado a qualquer nó; sem código, o espaço some
   (nunca "TÓPICO"). Nome em **caixa normal** (títulos chegam a 268 caracteres); 2 linhas, sem
   limite acima de 1,3× de texto. Cartão de detalhes mostra o título completo. Testes de tabela com
   títulos reais do manifesto CGU.
6. **Conector = espinha contínua**: uma trilha vertical à esquerda atravessando cabeçalhos e
   cartões do nível, com cotovelo arredondado entrando em cada cartão (desenho ortogonal do site),
   pintada por linha em altura fixa da própria linha (sem medir outros widgets). **Sem pontas de
   seta** (no site seta = pré-requisito; aqui é ordem do programa). Cor `outline` (≥ 3,4:1);
   trecho até o sugerido em roxo.
7. **Ofensiva animada só onde é rara**: `OfensivaMark` é estática em pílulas, semana, calendário,
   perfil (sem controller). Anima apenas no cartão da conclusão (`finishedHere` e acendeu hoje) e no
   herói de `/streak` no máximo 1×/dia (`prefs.streakShownDay`). Reduce Motion → quadro final sem
   controller. Teste: `transientCallbackCount == 0` após assentar.
8. **Cores de status do app**, não literais do site: `StudyPalette` ganha `statusSoft/statusInk`
   para dominado/aprendido (verde, de `status-success`), em andamento (roxo `brandSoft/brandInk`),
   não iniciado (neutro), com teste de contraste ≥ 4,5:1 nos dois temas. Faixa esquerda usa o tom
   forte (≥ 3:1). Palavra em destaque sobre herói roxo só em texto grande (≥ 24pt) com HSL 267 92 88;
   em superfície clara usa `brandInk`.
9. **Sugerido continua roxo** (marca = ação) com pílula "SUGERIDO"; laranja fica só para a
   ofensiva. Selo de pré-requisito só se houver pré-requisitos nos dados, com texto neutro
   "pré-req. pendente" (sem "!").
10. Brilho roxo do CTA justificado por `.nf-cta-glow` (`docs/design-system.md`), **só no tema
    claro**; pressão 0,97 vira 1,0 em Reduce Motion. Registrar em DEC-STUDY-013 que esta revisão
    substitui o lábio 3D e os ícones chama/raio da implementação anterior.
11. Linha 1 do cartão em `Wrap`; "SUGERIDO" em linha própria; estados verdes com palavra visível
    ("DOMINADO"/"APRENDIDO"); legenda em `Wrap`.
12. Marcas com traço ≥ 2pt a 22pt, conferidas a 13pt, sempre ao lado de número/rótulo.
13. Subtítulo "dias no fluxo" junto à contagem da ofensiva (marca própria); demais mecânicas
    mantidas por DEC-STUDY-013.
14. Ramos profundos usam novo `BranchCard` (não `CourseCard`, que as jornadas usam para o
    catálogo); semântica do cartão "Tópico 1.1, <nome>, <estado>[, sugerido agora]".

## 7. Entrega

Implementado conforme §6. Desvios: código do tópico não aparece no herói do tópico (o título do download não traz prefixo); selo de pré-requisito não implementado porque os dados atuais não têm pré-requisitos; botões do tema (`FilledButton`/`OutlinedButton`) também passaram a pílula para coerência.

