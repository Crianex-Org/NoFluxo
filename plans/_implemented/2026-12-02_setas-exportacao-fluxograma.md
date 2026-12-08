# Setas de dependência nas exportações (PDF do Plano e PNG do Fluxograma)

Data: 2026-12-02 · Estado: **implementado (2026-12-02) — limite de 12 iterações atingido; entregue o estado da iter-11, ver `-iteracoes.md`** · Área: frontend
Dossier dono: `docs/kb/subsystems/frontend-and-academic-planning.md`

## 1. Objetivo

Deixar as setas de pré-requisito e co-requisito das duas exportações com setas
inequívocas para quem lê só a imagem: cada seta rastreável da origem ao destino,
direção visível, tipos distinguíveis sem depender de cor, legenda presente e o
render da exportação fiel ao desenho pretendido. Ordem: PDF primeiro, depois PNG.

Fora do escopo: a tela interativa (hover, modo "Todas", modo cadeia) não muda de
desenho; só precisa continuar funcionando (verificação no navegador local).

## 2. Linha de base (iter-00, medido em 2026-12-02)

Harness local (`localhost:5173`, scratchpad `art/iter-00/`): dados de curso reais
lidos como visitante anônimo, Motor 2 mockado (plano = obrigatórias por nível,
aluno no 1º semestre), toda escrita ao Supabase abortada. Exportações disparadas
pelos botões reais ("Exportar PDF" e "Com todas as conexões").

Cursos: Ciência da Computação 1856/4 (denso, 38 pré + 1 co entre cards),
Engenharia de Software 6360/2 (médio, 34 + 2), Engenharia Elétrica 6335/3
(mais co-requisitos e cadeias longas, 57 + 6). O gabarito sai do mesmo grafo que
alimenta cada exportação (harness, calculado à parte do código de exportação: PNG a partir de
`materias[].preRequisitos` + `courseData.coRequisitos`; PDF pelas regras de
`PlannerSvelteFlow`, expressão completa) e bate aresta a aresta nos dois alvos
nos três cursos. Fração de pré-requisitos que pulam semestre (hoje viram texto
no PNG): CC 21/38, ES 9/34, EE 17/57. Todos os co-requisitos entre cards são do
mesmo semestre (CC 1, ES 1 par mútuo FGA0071↔FGA0073, EE 6).

Achados:

| # | Exportação | Problema | Causa |
|---|---|---|---|
| B1 | PDF | **Nenhuma seta sai no PDF**; só o rótulo "co-req" | `handleExportPDF` passa o `.svelte-flow` ao html2canvas; o SVG das arestas usa `var(--planner-edge)` em `style`/marker, que não resolve na rasterização do SVG |
| B2 | PDF | Página = só a área visível do canvas (≈4 de 8–10 semestres, linhas cortadas) | captura do viewport do xyflow no zoom/pan atual |
| B3 | PDF | Pré e co no mesmo traço (aresta `animated` do xyflow já é tracejada); setas `smoothstep` dobram todas no meio do vão → trechos verticais sobrepostos | escolha de tipo de aresta |
| B4 | PDF | Sem legenda | — |
| B5 | PNG | Co-requisitos não aparecem | `saveScreenshot` só passa `preRequisitos` |
| B6 | PNG | Várias setas chegam ao mesmo ponto (meio da borda esquerda) e as pontas se empilham; saídas de um card compartilham o mesmo trecho | `rotearVizinhas` usa o centro vertical do card para todas |
| B7 | PNG | Tipo de seta não é explicado na legenda (só trilhas por cor); ponta pequena (9 px) | — |

`PlannerPrerequisiteConnections.svelte` está importado e sem uso em
`PlanoFormaturaView`; não é apagado (regra), só deixa de ser citado como fonte
do PDF. `npm run check:boundaries` não existe no frontend desta main: registrado
como indisponível.

## 3. Decisões de desenho

D0. **Uma fonte de arestas para os dois alvos.** Função pura nova
`arestasDiretas(curso, codigosPresentes) → {de, para, tipo, grupo?}[]` em
`utils/export-arestas.ts`, a partir de `curso.preRequisitos` e
`curso.coRequisitos` com a expressão completa (mesma regra do PlannerSvelteFlow).
PDF e PNG passam a usá-la; o PNG deixa de ler `materias[].preRequisitos`
(que `populatePrerequisites` pode encher com ancestrais transitivos —
`factories/index.ts:892-931`). Discrepância da linha de base explicada: o
carregamento do fluxograma usado pela tela e pelo harness
(`fluxograma.service.ts:294-312`) repovoa `materias[].preRequisitos` só com os
diretos da expressão, por isso o gabarito coincidiu; o caminho transitivo da
factory existe em outra rota de carga e é o risco que D0 elimina). Teste: matéria com cadeia A→B→C não ganha
aresta A→C. O canvas do PlannerSvelteFlow na tela não muda (não é refatorado
nesta entrega; a função replica a regra dele). Equivalência fixada em dois
níveis: Vitest com saídas escritas à mão (expressão vazia → código simples,
expressão com OU, cadeia sem transitivo) e o spec e2e comparando os ids
`edge-…`/`edge-co-…` do canvas com `arestasDiretas`.

D1. **Um renderizador de exportação para os dois alvos, PDF montado a partir
dos dados.** `handleExportPDF` deixa de rasterizar o xyflow. Uma função monta,
fora da tela, um quadro com uma coluna por semestre (`data-semester`) a partir de
`plano`, `materiasMATR` e `semestreAtual`: cabeçalho igual ao da tela (rótulo +
% integralizado), cards de exportação (código, nome, carga; sem botões de ação;
largura 260 px), coluna "Em curso" quando houver MATR, slots de
optativa/complementar como cards sem setas. Código repetido: vale a primeira
ocorrência (MATR antes do plano), com teste. O quadro passa pelo mesmo
`montarCopiaComConexoes` generalizado do PNG. Resolve B1/B2/B4 e evita herdar
botões de toque e nós duplicados do DOM da tela.

D2. **Nenhum `var()` no SVG da exportação**, inclusive nos fallbacks (card sem
trilha): cores concretas por tema calculadas em JS. Teste: a descrição do SVG
gerada pela função pura não contém `var(`.

D3. **Setas entre semestres vizinhos; pulos de semestre como texto junto ao
destino** — "↳ também requer CÓD (sem. N)". Mantida (desenhar todas embolava;
na linha de base o crítico achou o texto a fonte mais confiável e acertou 100%
dos pré-requisitos). O texto conta como chegada no teste cego (já instruído).
Se o crítico apontar o texto como problema de rastreabilidade/densidade, a
alternativa prevista é corredor horizontal acima das colunas (como o modo
"Todas" da tela).

D4. **Tipos por duas pistas além da cor.** Pré-requisito: traço contínuo +
ponta triangular cheia. Co-requisito: traço tracejado + ponta aberta (chevron).
Sentido: do co-requisito para quem o exige (convenção do Planner). Par mútuo
(A co B e B co A) desenhado uma vez, tracejado com chevron nas duas pontas.
Mesmo semestre (todos os casos medidos): colchete pela direita da coluna em
faixa dedicada (não divide faixa com as saídas de pré-requisito), saindo e
entrando pela borda direita em portas reservadas a colchetes. Co-requisito em
semestre anterior: seta tracejada normal pelo vão. Posterior: ver D11. Texto de pulo para
co-requisito: "↳ cursar junto com (ou antes) CÓD". Nenhum `<text>` no SVG
(fonte não carrega): marcadores são formas.

D5. **Portas distintas nas bordas.** Cada aresta tem ponto próprio de saída
(borda direita) e de chegada (borda esquerda), ordenados pelo Y da outra ponta.
Espaçamento mínimo = altura do marcador + 4 px; começa na faixa central e cresce
até a altura útil do card (margem 10 px). Se ainda não couber, o card da
exportação (quadro do PDF e cópia do PNG, nunca a tela) ganha
`min-height = n × (marcador + 4) + 20`, calculado antes de medir. A ponta
termina 3 px antes da borda (cards do PNG têm borda colorida). Teste com 1, 3 e
7 chegadas (7 exige crescer o card).

D6. **Faixas por vão sem sobreposição**, com as portas próprias; ordem das
faixas escolhida para reduzir cruzamentos; contorno da cor do fundo sob cada
traço (halo) para os cruzamentos lerem como passagem por cima.

D7. **Escala e tamanho.** Traço ≥ 2,5 px no tamanho natural, ponta ≥ 12 px.
SVG dimensionado pelo bounding box das rotas + margem (o colchete da última
coluna não pode sair do SVG; html2canvas-pro não respeita `overflow:visible`),
e vão extra após a última coluna. Escala da captura limitada por área
(≤ 16 Mpx, limite de canvas do iOS) e por lado (12000 px). **PDF declarado
documento digital** (leitura em tela com zoom, como o PNG): uma página do
tamanho do conteúdo, orientação pela proporção, escala física 1 px CSS =
0,2646 mm (texto de card de 14 px = 10,5 pt a 100%); a meta de densidade da
rubrica é "legível a 100% de zoom no leitor de PDF". Impressão em A4/A3 fica
fora do critério e é registrada como limitação (paginação por blocos de
semestres seria a evolução, com pulos entre páginas virando texto D3); imagem PNG (sem artefato de JPEG nas
linhas) com fallback para JPEG 0,92 se o arquivo passar de 15 MB.
`captureScreenshot` é dividido em `capturarCanvas` (devolve o canvas) e o
download, para o PDF reaproveitar. Fundo escuro unificado (`#0a0a0f`).

D8. **Legenda única nos dois alvos**, sempre presente quando houver qualquer
aresta: amostra de traço contínuo + ponta cheia ("A → B: A é pré-requisito de
B; B depende de A"); tracejado + chevron ("co-requisito: cursar junto, ou
antes"); "↳ também requer" (pré-requisito de semestre não vizinho); cor =
trilha (cadeia que começa em …). Cor sólida por trilha (sem degradê ao longo
da linha — confundia nos cruzamentos). Bordas coloridas dos cards explicadas
ou neutralizadas no quadro da exportação. Nota: "pré-requisitos já cursados
ficam fora do plano" no PDF.

D8b. **Alternativas (OU).** A expressão pode ser `((A E B) OU C)`; setas
achatadas sugerem que tudo é obrigatório. H0 mede a ocorrência nos três
cursos; onde existir, o destino ganha linha de texto "requer A e B, ou C" e as
setas desse grupo não mudam de forma. Teste com expressão OU.

D9. **Tela intocada.** Nada muda em `PrerequisiteConnections.svelte`,
`prerequisite-routing.ts`, `PlannerSvelteFlow.svelte` nem nos cards da tela.
Gate de não regressão: testes de `prerequisite-routing`/`curriculum-graph`
verdes, `tests-e2e/setas-prereq.spec.ts` verde, roteiro manual (abaixo).

D10. **Vão variável.** Largura de cada vão = (faixas de pré-requisito + faixas
de colchete + 1) × passo mínimo (14 px), com piso de 96 px. Teste.

D11. **Co-requisito "posterior".** Sem caso medido; vira texto no destino
("↳ cursar junto com CÓD (sem. N, depois)"), sem rota de volta.

D12. **OU × pulo.** Em destino com grupo OU, a linha "requer A e B, ou C"
substitui o "também requer" das origens desse grupo; legenda ganha "linha
'requer … ou …' = alternativas".

D13. **Cards e cabeçalhos do PDF.** Card de exportação mostra código, nome,
carga e os selos "opt." e "crítica" (os que orientam a leitura do plano);
motivo/dificuldade e botões ficam de fora (não são dependência). Rótulo e
% integralizado do cabeçalho são extraídos para uma função pura
(`rotulosDoPlano`) usada pelo quadro do PDF; o PlannerSvelteFlow mantém a cópia
dele (D9) e o spec e2e compara o texto dos cabeçalhos do canvas com
`rotulosDoPlano`.

## 4. Arquivos

- `frontend/src/lib/utils/export-arestas.ts` (+ `.test.ts`) — D0, D8b.
- `frontend/src/lib/utils/export-conexoes.ts` (+ `.test.ts`) — tipos, portas,
  faixas, colchetes, texto de pulo, descrição pura do SVG (D2–D6).
- `frontend/src/lib/utils/export-conexoes-dom.ts` — aplica a descrição, legenda,
  quadro genérico (D1, D7, D8).
- `frontend/src/lib/utils/export-plano-quadro.ts` (+ `.test.ts` para a parte pura:
  colunas, rótulos, deduplicação, slots) — D1.
- `frontend/src/lib/utils/screenshot.ts` (+ teste) — `capturarCanvas`, limite de
  área, fundo.
- `frontend/src/lib/stores/fluxograma.store.svelte.ts::saveScreenshot` — usa D0.
- `frontend/src/lib/components/plano-formatura/PlanoFormaturaView.svelte` —
  `handleExportPDF`.
- `frontend/tests-e2e/exportacao-setas.spec.ts` — e2e mínimo (Motor 2 mockado,
  como o harness): dispara as duas exportações, confere no quadro fora da tela
  antes da captura que o nº de traços por tipo = `arestasDiretas` nos cards, que
  os marcadores existem, que o SVG não tem `var(`, e que o download acontece.
  Determinístico: curso servido por fixture JSON interceptada com `page.route`
  (sem Supabase ao vivo) e Motor 2 mockado. O CI não tem job Playwright hoje;
  o spec fica pronto para entrar nele.
- Dossier `frontend-and-academic-planning.md` + snapshot do KB.

## 5. Método de iteração

- H0 (dados: D0, D8b medição, co-requisitos no PNG) vem antes das hipóteses
  visuais.
- Executor (sonnet) aplica uma hipótese por iteração e regenera as exportações
  com o harness (scratchpad; ferramenta de medição, não gate de CI).
- Crítico (opus) novo a cada rodada, um para o PDF e um para o PNG; recebe só
  imagens (visão geral + recortes). Fase 1 cega: para cada card perguntado (os
  mais difíceis: mais entradas, pulos, destinos de co-requisito; ≥ 15 arestas
  por exportação) lista todas as chegadas (seta ou texto) com origem e tipo;
  correção automática. Fase 2: recebe gabarito + correção e dá nota 0–5 por
  critério com evidência.
- Exportações por rodada: CC claro, ES claro, EE claro, EE escuro e, no PDF,
  mais um plano realista: CC, aluno no 4º semestre, coluna "Em curso" (MATR),
  1–3 concluídos, uma reprovação replanejada, limite de 24 créditos com
  compactação (escalonador guloso topológico do harness, imitando o Motor 2) e
  slots de optativa.
- Gabarito pós-D0: calculado pelo harness com código próprio (independente de
  `arestasDiretas`), a partir de `curso.preRequisitos`/`coRequisitos` e da
  expressão, restrito aos cards presentes; ~10 arestas conferidas à mão contra o
  texto de `expressaoOriginal` na fixture.
- Reversão: se a taxa cega cair, ou se uma nota cair ≥ 1 ponto com evidência
  concreta de regressão (não variação de crítico), a mudança é revertida antes da
  próxima hipótese.
- Registro em `plans/2026-12-02_setas-exportacao-fluxograma-iteracoes.md`.
- Parada: 100% cego em todas as exportações em 2 rodadas seguidas com críticos
  novos, todos os critérios ≥ 4, sem bloqueante, testes/check verdes, tela
  verificada. Limite: 12 iterações.

## 6. Hipóteses previstas (ordem)

0. Dados: `arestasDiretas` nos dois alvos, co-requisitos no PNG, medição de OU.
1. PDF: quadro a partir dos dados + pipeline único + captura limitada + legenda
   básica (D1, D2, D7 parcial, D8 parcial).
2. Tipos: traço/ponta por tipo, colchete de mesmo semestre, par mútuo (D4).
3. Portas distintas + faixas + halo + cor sólida (D5, D6, D8).
4. Ajustes do crítico (espessura, contraste, OU, corredor se necessário).

## 7. Verificação

- `npm run test:unit`, `npm run check` (frontend); `check:boundaries` indisponível
  nesta main (registrado).
- Casos de borda cobertos por teste/inspeção: curso/plano sem arestas (sem
  legenda de tipos, sem SVG vazio quebrado), plano só com MATR, plano vazio
  (botão não quebra), mesmo código em duas colunas, PDF tema escuro, PDF com
  viewport de celular (390×844, harness) sem botões no card e dentro do limite
  de área.
- `tests-e2e/exportacao-setas.spec.ts` e `tests-e2e/setas-prereq.spec.ts` verdes;
- Tela: roteiro manual no navegador local
  — `/fluxogramas`: hover em modo diretas, modo "Todas", modo cadeia, troca de
  tema; `/plano-formatura` (harness): canvas renderiza setas, pan/zoom, botão
  PDF baixa; console sem erro novo.

## 8. Riscos

- html2canvas-pro + SVG: a exportação PNG atual prova que SVG inline com cores
  concretas e marcadores por id renderiza; tracejado e marcador aberto são
  conferidos na primeira iteração.
- Fonte dos cards de exportação do PDF: HTML (não SVG), herda as fontes da página.
- `jsPDF` vem de `esm.sh` em runtime (dependência externa já existente): fora do
  escopo trocar; registrado.
- Variação entre críticos novos: mitigada pela correção automática da fase cega.
- O plano realista vem de escalonador do harness, não do Motor 2 real (sem
  backend nem conta real neste ambiente local); limitação registrada.

## Integração na release/v2.4.0 (2026-12-02)

A release já tinha trocado o "Exportar PDF" do Plano por um PDF vetorial em lista
(`plano-pdf.ts`, commit 5649a7d9). Decisão do mantenedor: manter os dois. A folha
"Exportar plano" ganhou a escolha **Lista** (padrão, para imprimir) ou **Quadro com
conexões** (`plano-pdf-conexoes.ts`, o PDF deste plano); Compartilhar/Baixar/Visualizar
valem para os dois. O e2e `exportacao-setas.spec.ts` confere que a Lista continua
sendo gerada e baixa o Quadro (`plano-formatura-<curso>-conexoes.pdf`).
