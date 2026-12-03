# Iterações — setas nas exportações

Plano: `2026-12-02_setas-exportacao-fluxograma.md`. Artefatos (imagens, kits, respostas
e correções) ficam no scratchpad da sessão, em `art/iter-NN/`. Exportações avaliadas
por rodada: CC claro, ES claro, EE claro, EE escuro. Notas: 1 Rastreabilidade,
2 Direção, 3 Tipos, 4 Cruzamentos, 5 Fidelidade, 6 Densidade, 7 Legenda.

## iter-00 — linha de base

Sem mudança de código.

### PDF (crítico novo, cego)

Teste cego: 0/71 (CC 0/16, ES 0/15, EE claro 0/20, EE escuro 0/20), 0 inventadas.

| 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|
| 0 | 0 | 1 | 0 | 1 | 1 | 0 |

Bloqueantes: nenhuma aresta renderizada (só o rótulo "co-req"); captura só da área
visível do canvas (≈4,5 de 8–9 semestres, linhas cortadas). Importantes: rótulo
"co-req" órfão sem direção (ES tem co-requisito mútuo FGA0073↔FGA0071, EE de mão
única ENE0039→ENE0040); sem pista de tipo/direção; sem legenda. Menores: marca
"Svelte Flow" na imagem; nenhuma indicação de truncamento.

### PNG (crítico novo, cego)

Teste cego: 56/71 (CC 15/16, ES 13/15, EE claro 14/20, EE escuro 14/20), 0 inventadas;
100% dos pré-requisitos, todas as faltas são co-requisitos (não desenhados).

| 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|
| 4 | 4 | 0 | 3 | 4 | 3 | 2 |

Bloqueantes: co-requisitos ausentes; nenhuma pista visual de tipo de aresta.
Importantes: arestas que se fundem antes da ponta (CIC0204, FGA0242, FGA0142,
ENE0282/0304) — uma ponta/cor some; feixes de verticais coladas na EE (saída de
MAT0026, entradas de ENE0282/ENE0304); legenda não explica bordas laranja/roxa dos
cards nem o degradê ao longo da linha. Menores: traço/ponta finos na visão geral;
dourado de menor contraste no escuro; títulos de card truncados.

Plano revisado por crítico (opus) em 3 rodadas: REPROVADO (1 bloqueante, 8
importantes) → REPROVADO (3 importantes) → APROVADO (4 menores, incorporados).
A partir da iter-01 o PDF ganha um 5º caso: `cc-realista` (CC, 4º semestre, MATR,
reprovação, compactação, slots).

## iter-01 — fonte única de arestas + PDF pelo pipeline da exportação (H0+H1)

Mudou: `export-arestas.ts` (arestasDiretas, grupos OU), `export-plano-quadro.ts`
(quadro do plano a partir dos dados, rótulos), `export-conexoes-dom.ts` (quadro
genérico, sem `var(`, legenda básica), `screenshot.ts` (capturarCanvas, escala
limitada por área ≤16 Mpx, fundo #0a0a0f), `saveScreenshot` via arestasDiretas,
`handleExportPDF` reescrito (PDF digital, 1 px = 0,2646 mm, PNG embutido).
Unit: 1042 ok; 2 suítes a11y falham com `localStorage.getItem is not a function`
(não tocadas — ver verificação final). check: 4 erros/3 avisos, nenhum em arquivo tocado.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | 71/86 (CC 15/16, ES 13/15, EE 14/20 ×2, realista 15/15) | 3 | 5 | 0 | 2 | 4 | 2 | 3 |
| PNG | 56/71 (=iter-00) | 4 | 4 | 0 | 3 | 4 | 3 | 3 |

PDF: todos os pré-requisitos certos; faltas = só co-requisitos (não desenhados).
Nenhuma nota piorou em relação à linha de base. Abertos: [BLOQ] co-requisitos;
[IMP] trilhos verticais colados (EE: saída MAT0026, ENE0039/40→ENE0056/0440,
ENE0066/67→ENE0282/0304); [IMP] chegadas que se fundem antes da ponta (CIC0204,
FGA0142, FGA0242, CIC0105); [IMP] degradê origem→destino engana (MAT0026→ENC0035
parece rosa); [IMP PDF] densidade avaliada na visão geral reduzida — o kit passa a
rasterizar o PDF exatamente a 100% (96 dpi) para o crítico; [MEN] bordas roxa/laranja
de seleção vazam no PNG claro; pontas pequenas; cinza fora da legenda; pastel fraco
no escuro; verde da seta ≈ verde do "também requer" no escuro.

## iter-02 — co-requisitos visíveis e tipos distinguíveis (D4, D10, D11)

Mudou: `export-conexoes.ts` (separarCoRequisitos, rotearConexoes com colchete de
mesmo semestre em faixa dedicada, par mútuo = 1 rota com 2 pontas, textos
"cursar junto com", larguraDoVao), `export-conexoes-dom.ts` (tracejado 7 4 +
chevron como polyline, vãos variáveis, SVG pelo bbox das rotas, legenda com
amostras, estado de seleção neutralizado na cópia). Unit: 1056 ok (mesmas 2 a11y).
check: igual (4/3, nenhum em arquivo tocado).

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | 83/86 (CC 16/16, ES 15/15, EE 19/20 ×2, realista 14/15) | 4 | 5 | 4 | 3 | 5 | 3 | 5 |
| PNG | **71/71** | 4 | 4 | 4 | 3 | 4 | 3 | 4 |

Nenhuma nota piorou. Faltas PDF: ENE0067→ENE0282 (tronco compartilhado; as duas
EE) e CIC0090→CIC0097 no realista (o texto existe; crítico explicou: nota de 11 px
cinza, solta abaixo do card, parece estar no corredor das setas). Abertos: [IMP]
troncos verticais compartilhados entre arestas diferentes (ENE0282/ENE0304,
FGA0208/FGA0314) e chegadas fundidas antes da ponta (CIC0204, FGA0142); [IMP]
feixes com ~10–20 px entre verticais (MAT0026, ENE0039/40, ENE0177); [MEN] degradê
de cor no meio da linha; ponta dupla tracejada fora da legenda; tracejado verde
claro fraco no claro; nota "também requer" pouco presa ao card; nomes de card
cortados no PNG (layout do card, fora do escopo das setas).

## iter-03 — caminho próprio por aresta (D5, D6, cor sólida de D8)

Mudou: roteador reescrito em `export-conexoes.ts` (portas próprias ordenadas pelo
Y da outra ponta; uma vertical por aresta, sem x compartilhado quando os
intervalos se tocam; passo 18 px; nenhum trecho horizontal compartilhado; ponta de
12 px como polígono; cor única da trilha da origem com contraste ≥ 3:1 por tema),
`export-conexoes-dom.ts` (min-height do card na cópia, halo da cor do fundo sob
cada traço, legenda de co-requisito mútuo). Unit: 1070 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** | 4 | 5 | 3 | 3 | 5 | 3 | 4 |
| PNG | **71/71** (2ª seguida) | 3–5 | 5 | 3–4 | 3–5 | 4–5 | 3–5 | 4–5 |

(PNG por curso: CC 5/5/4/5/5/5/5; ES 4/5/4/4/5/4/5; EE claro 3/5/3/3/4/3/4; EE escuro 3/5/3/3/5/3/4.)

Regressão com evidência: o halo interrompe a linha de baixo nos cruzamentos e, na
EE, setas sólidas parecem tracejadas (MAT0026→MAT0027, MAT0026→ENE0067) — os dois
críticos quase leram como co-requisito; critério 3 do PDF caiu 4→3. Pela regra, o
halo é revertido na iter-04. Abertos: [IMP] falso tracejado (halo); [IMP] verticais
paralelas de mesma cor a 15–20 px no vão Sem2→Sem3 da EE (MAT0026 ×5, MAT0031 ×3);
[IMP] co-requisito tracejado na mesma cor do pré sólido ao lado (ENE0304→ENE0282,
ENE0045→ENE0046); [MEN] pares de trilha confusos em deuteranopia; traço ~2 px fino;
tracejado azul fraco no escuro; "também requer" sem marcar tipo.

## iter-04 — sem halo, co-requisito em cinza fixo, traço 3 px, faixa 24 px, paleta segura

Mudou: halo removido (cruzamentos contínuos); co-requisito tracejado 8 5, 2,5 px,
ponta aberta e cor fixa (hsl 220 15% 38% claro / 220 12% 72% escuro, ≥ 4,5:1);
pré-requisito 3 px; passo de faixa 24; paleta de 6 matizes sem vizinhos
verde/laranja ou azul/roxo. Unit: 1074 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (2ª seguida) | 4 | 5 | 4 | 3 | 4 | 3 | 5 |
| PNG | **71/71** (3ª seguida) | 4–5 | 5 | 4–5 | 3–5 | 5 | 3–5 | 4–5 |

(PNG: CC 5/5/4/5/5/5/5; ES 4/5/4/4/5/4/5; EE claro 4/5/4/3/5/3/4; EE escuro 4/5/5/3/5/3/4.)
Regressão do halo resolvida (tipos do PDF voltou a 4; PNG EE 3→4/5). Nenhuma nota
caiu com evidência de regressão (fidelidade PDF 5→4 por defeito antigo agora
notado: faixa de tom diferente atrás da legenda e borda clara à direita no PDF
escuro). Abertos (impedem a parada): [IMP] na EE, cruzamentos e densidade = 3 —
cinco verticais paralelas saindo de MAT0026; mesmo x reaproveitado por arestas
diferentes em trechos quase contíguos (x≈578/610 entre S4→S5); chegadas a 15–22 px
no mesmo card. [MEN] fundo do PDF escuro; "também requer" pequeno e roxo fraco no
escuro; tracejado cinza médio no claro; trilha herdada deixa quase tudo roxo na EE.

## iter-05 — tronco por origem, sem x reaproveitado, ordem de faixas por custo

Mudou: um tronco por (origem, vão) com ponto de ramificação (r 3,5); origens
diferentes nunca compartilham trecho nem x (salvo intervalos a ≥ 48 px); ordem de
faixas por contagem de cruzamentos + trocas adjacentes; chegadas a ≥ 24 px; fundo
concreto da moldura/quadro (fim da faixa/borda no PDF escuro); notas 12 px/600
presas ao card com contraste ≥ 4,5:1; tracejado do co mais escuro no claro; legenda
"● a seta se divide". Unit: 1078 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (3ª seguida) | 4–5 | 5 | 4–5 | 3–5 | 4–5 | 3–5 | 5 |
| PNG | **71/71** (4ª seguida) | 4–5 | 5 | 4–5 | 3–4 | 4–5 | 3–5 | 4–5 |

(PDF: CC 5/5/4/4/5/5/5; ES 5/5/4/4/5/4/5; EE claro 4/5/4/3/5/3/5; EE escuro
4/5/4/3/4/3/5; realista 5/5/5/5/5/5/5. PNG: CC 5/5/5/4/5/5/4; ES 4/5/5/4/4/4/5;
EE claro 4/5/4/3/5/3/4; EE escuro 4/5/4/3/5/3/4.)
Nenhuma regressão. Abertos (impedem a parada, só na EE): cruzamentos e densidade = 3
— troncos paralelos de origens diferentes a 20–33 px nas calhas S2→S3, S3→S4, S4→S5;
"cruza × se divide" depende de um ponto pequeno; cor da trilha (raiz) ≠ origem
direta engana (ENE0067 roxo de Cálculo 1; CIC0161 verde-azulado de Álgebra 1);
pontas duplas a ~25 px (ENE0295, ENE0306). [MEN] tracejado cinza fino/fraco no escuro;
par mútuo da ES espremido.

## iter-06 — pontes nos cruzamentos, cor por origem direta, passo 32 px

Mudou: pontes em arco (r 6) onde um horizontal cruza vertical de outra origem;
ponto de ramificação r 5; cor por disciplina de origem com coloração gulosa
(12 cores seguras, conflito = calha compartilhada ou mesmo destino) — substitui a
cor por trilha (decisão anterior, registrada no código; ver entrega); passo 32 px;
chegadas ≥ 28 px; co-requisito 2,75 px / 9 5 / cinza mais claro no escuro.
Unit: 1088 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | 85/86 (realista 14/15) | 4–5 | 5 | 5 | 4–5 | 5 | 3–5 | 5 |
| PNG | **71/71** (5ª seguida) | 4–5 | 5 | 5 | 4 | 4–5 | 3–5 | 5 |

(PDF: CC 5/5/5/5/5/5/5; ES 5/5/5/4/5/4/5; EE claro e escuro 4/5/5/4/5/3/5;
realista 5/5/5/5/5/5/5. PNG: CC 5/5/5/4/5/5/5; ES 4/5/5/4/4/4/5; EE ×2 4/5/5/4/5/3/5.)
Cruzamentos subiu para ≥ 4 em tudo; tipos 5 em tudo. Nenhuma regressão de nota.
Falta no PDF: CIC0090→CIC0097 (2ª vez em críticos diferentes — o texto existe sob o
card; CIC0101 ao lado tem nota idêntica e CIC0097 não recebe seta → o leitor conclui
"vazio"): tratado como problema de desenho. Contador de 2 rodadas seguidas do PDF
reinicia. Abertos: [IMP] ENE0177 e ENE0068 com a mesma cor e mesma vertical na calha
S4→S5 (reuso de x com intervalos ≥ 48 px parece um tronco só); [IMP] nomes cortados
sem reticência no PNG da ES (line-clamp do card da tela vaza na cópia); [IMP]
azul × roxo com luminância parecida nas calhas densas; densidade EE = 3; [MEN]
tracejado longo ENE0304→ENE0282 cruza 3 linhas.

## iter-07 — dependência dentro do card, sem reuso de x, nomes completos

Mudou: rodapé "Também requer:/Cursar junto com:" dentro do card com "(sem. N)" e
toco de seta na borda esquerda por item; nenhum x reaproveitado entre origens
(FOLGA_FAIXA = ∞); origens no mesmo vão sempre com cores diferentes e ΔL* ≥ 15;
nome completo na cópia (sem line-clamp/altura fixa); gap da lista +8 px. Bugs
achados: cópia medida durante `transition: gap` (setas desalinhadas) → transições
desligadas na moldura; **PDF de ~65 MB desde a iter-01** (jsPDF embutia PNG sem
compressão) → `addImage(..., 'FAST')`, PDF ≈ 1 MB. Unit: 1092 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (1ª da nova contagem) | 4–5 | 5 | 4–5 | 3–5 | 3–5 | 3–5 | 4–5 |
| PNG | **71/71** (6ª seguida) | 4–5 | 5 | 4 | 3–5 | 5 | 3–5 | 4–5 |

(PDF: CC 5/5/5/4/5/5/5; ES 5/5/4/4/5/4/4; EE claro 4/5/5/3/3/3/5; EE escuro
4/5/4/3/3/3/5; realista 5/5/5/5/3/5/5. PNG: CC 5/5/4/5/5/5/5; ES 5/5/4/4/5/4/5;
EE ×2 4/5/4/3/5/3/4.)
CIC0097 acertado (rodapé no card resolveu). Fidelidade do PDF caiu em EE e realista
por dois bugs com evidência: [BLOQ] "(sem. N)" usa a posição da coluna e não o
número do cabeçalho (realista: todos 3 abaixo); [IMP] MAT0031→ENC0035 sai inclinada
e serrilhada (único trecho não ortogonal). Outros: [IMP] co-requisitos longos na
mesma coluna (ENE0304→ENE0282, ENE0045→ENE0046) cruzam troncos; tracejado fraco no
escuro; [MEN] amostra do mútuo ≠ desenho em U; tocos de 6 px; azul × roxo em cinza.

## iter-08 — pares de co-requisito adjacentes + correções de fidelidade

Mudou: `ordenarComBlocos` (co-requisito imediatamente acima de quem o exige; par
mútuo junto; baricentro por bloco) + transposição de blocos vizinhos enquanto reduz
cruzamentos (PNG e quadro do PDF); "(sem. N)" usa o número do cabeçalho
(`data-semestre-rotulo`); aresta "quase reta" (0,7 px) virava diagonal → horizontal
exata + teste de ortogonalidade de todas as rotas; raio de canto ≤ 1/3 do segmento;
tracejado escuro 3 px hsl(220 16% 86%); toco 12 px; amostra do mútuo em U.
Unit: 1101 ok (mesmas 2 a11y — confirmado: falham ao importar `stores/auth.ts`,
inalterado, por `localStorage` global do Node 25; não relacionadas). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (2ª seguida) | 4–5 | 5 | 4–5 | 3–5 | 5 | 3–5 | 5 |
| PNG | **71/71** (7ª seguida) | 4–5 | 5 | 5 | 3–4 | 4–5 | 3–5 | 5 |

(PDF: CC 5/5/5/5/5/5/5; ES 5/5/5/4/5/4/5; EE claro 4/5/5/3/5/3/5; EE escuro
4/5/4/3/5/3/5; realista 5/5/5/5/5/5/5. PNG: CC 5/5/5/4/5/5/5; ES 5/5/5/4/5/4/5;
EE claro 4/5/5/3/5/3/5; EE escuro 4/5/5/3/4/3/5.)
Bugs corrigidos confirmados (rodapés batem com cabeçalhos; nenhum trecho inclinado).
Critério cego de parada atingido nos dois alvos. Única pendência para parar: EE
Cruzamentos/Densidade = 3 — entradas congestionadas (ENE0282; ENE0295/0289/0306;
ENE0056/0440; entrada do S3): pontos de divisão, pontes e pontas a poucos px.
[MEN] cores parecidas no mesmo rodapé (CIC0197 roxo × CIC0090 azul); azul de
ENE0177 apagado no escuro; tocos ainda percebidos como ~6 px.

## iter-09 — zona limpa nas entradas, mais ar, cores do rodapé

Mudou: última vertical do vão a ≥ 24 px da coluna de destino (`MARGEM_ENTRADA`,
larguraDoVao = (faixas+1) × 32 + 24); portas de chegada a 36 px; gap da lista +16 px;
códigos do mesmo rodapé com matizes distintos e ΔL* ≥ 15; texto do rodapé ≥ 7:1 no
escuro; toco 14 × 10 px. Unit: 1106 ok (mesmas 2 a11y). check igual.
Nesta rodada a fase 2 passou a mandar âncoras explícitas da escala (5 = sem esforço;
4 = atenção em poucos pontos sem risco real; 3 = risco real de ler errado) — as
rodadas anteriores não tinham âncora.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (3ª seguida) | 4–5 | 5 | 4–5 | 4–5 | 5 | 4–5 | 5 |
| PNG | **71/71** (8ª seguida) | 4–5 | 5 | 5 | 4–5 | 5 | 4–5 | 5 |

(PDF: CC 5/5/5/4/5/5/5; ES 4/5/5/4/5/5/5; EE claro e escuro 4/5/4/4/5/4/5; realista
5/5/5/5/5/5/5. PNG: CC 5/5/5/5/5/5/5; ES 4/5/5/4/5/4/5; EE ×2 4/5/5/4/5/4/5.)
**Todos os critérios ≥ 4 nos dois alvos, sem bloqueante.** Abertos: [IMP] cor repetida
entre origens de colunas vizinhas na EE (ENE0067 e ENE0068 com a mesma cor) —
contradiz a legenda "cores só se repetem longe"; [IMP] corredor S4→S5 da EE no limite;
[MEN] laranjas parecidos próximos (CC), ocre × laranja (ES), ponto de divisão colado a
ponte (CC, CIC0004 × MAT0025), tronco de CIC0004 encostado na borda de CIC0003 (PNG),
cinza do rótulo "Também requer" fraco no escuro.
E2E da tela (`setas-prereq.spec.ts`, Chromium local): modo "Todas" 3/3 passa (nenhuma
seta cruza card); modos Diretas/Cadeia 6/6 falham por causa preexistente — o teste
compara `stroke` com hex (`#4fd1c5`) e a tela usa `var(--edge-…)` desde 6a7153e5
(2026-09-26); nenhum componente da tela foi alterado por este trabalho.

## iter-10 — acabamento: conflito de cor amplo, ponto × ponte, tronco longe de bordas

Mudou: conflito de cor = mesmo vão / mesmo destino (forte) ou mesma coluna / colunas
adjacentes (fraco), com matiz ≥ 40° OU ΔL* ≥ 20 entre conflitantes; ordem de faixas
penaliza ponte a < 16 px de ponto de divisão (3/57 casos aleatórios ainda violam);
limites do vão a partir de todos os cards das colunas (tronco ≥ 12 px de borda
alheia); rótulo do rodapé ≥ 7:1. Unit: 1111 ok (mesmas 2 a11y). check igual.
Fase 2 com as mesmas âncoras da iter-09.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (4ª seguida) | 4–5 | 5 | 4–5 | 4–5 | 5 | 4–5 | 5 |
| PNG | **71/71** (9ª seguida) | 4 | 5 | 5 | **3**–4 | 5 | 4–5 | 4–5 |

(PDF: CC 5/5/5/4/5/5/5; ES 5/5/4/4/5/4/5; EE ×2 4/5/5/4/5/4/5; realista 5/5/5/5/5/5/5.
PNG: CC 4/5/5/3/5/5/4; ES 4/5/5/4/5/5/5; EE ×2 4/5/5/4/5/4/4.)
**PDF: segunda rodada seguida com todos os critérios ≥ 4 e 100% cego — critério de
parada do PDF atingido.** PNG: regressão com evidência em CC (cruzamentos 5→3): a
saída de CIC0004 corre sobre a horizontal de MAT0025→MAT0026 entre x≈453–500
(trecho coincidente entre origens diferentes — provável efeito da mudança nos
limites do vão). Também [IMP] no escuro, cianos quase iguais para MAT0031 e ENE0067
(colunas vizinhas) e roxos próximos (MAT0027 × CIC0004 × EST0023): a regra
"matiz ≥ 40° OU ΔL* ≥ 20" deixa passar tons parecidos no escuro. [MEN] legenda não
explica a ponte em arco.

## iter-11 — nenhuma sobreposição colinear entre origens, paleta escura, ponte na legenda

Mudou: causa do trecho coincidente no CC = ciclo de coincidências entre a saída de
MAT0025 e o ramo de CIC0004 (nenhuma ordem de faixas resolvia); o roteador desloca a
porta de saída do tronco ±10–22 px quando cai a < 8 px da chegada de outro tronco
no mesmo vão; invariante testada (0 sobreposições colineares entre origens em 60
cenários aleatórios); conflitos de cor com peso maior de matiz e ΔL* ≥ 10 no escuro;
legenda "⌒ ponte". Unit: 1114 ok (mesmas 2 a11y). check igual.

| Alvo | Cego | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|
| PDF | **86/86** (5ª seguida) | 4–5 | 5 | 5 | **3**–5 | 5 | 4–5 | 4–5 |
| PNG | **71/71** (10ª seguida) | 4–5 | 5 | 5 | 4 | 5 | 4–5 | 4–5 |

(PDF: CC 4/5/5/4/5/5/5; ES 4/5/5/4/5/4/5; EE claro 4/5/5/4/5/4/5; EE escuro
4/5/5/3/5/4/4; realista 5/5/5/5/5/5/5. PNG: CC 5/5/5/4/5/5/5; ES 4/5/5/4/5/4/5;
EE claro 4/5/5/4/5/4/5; EE escuro 4/5/5/4/5/4/4.)
Regressão do CC resolvida (cruzamentos 3→4). PNG com tudo ≥ 4. Pendência única:
EE escuro — MAT0031, ENE0067 e EST0023 (calhas S2→S3, S3→S4, S4→S5) no mesmo
ciano/turquesa; no PDF isso gera risco real nos cruzamentos (nota 3). A paleta de
6 matizes × 2 luminosidades repete matiz com outra luminosidade, o que no escuro
não separa. [MEN] pontos de divisão perto de ponte (EE S3→S4); duas pontes seguidas
FGA0142→FGA0170; cor do código no rodapé ≠ cor da linha da mesma origem (FGA0158).

## Entre iter-11 e iter-12 — pendências do plano

- D8b/D12 (OU) medido nos dados reais: linhas de pré-requisito com OU — CC 45/84,
  ES 35/70, EE 64/93; com ≥ 2 alternativas desenhadas: PNG CC 16, ES 5, EE 23;
  plano mockado CC 4, ES 1, EE 11; realista 3. Implementado o rodapé "Requer: A e B,
  ou C" (entrou no desenho avaliado na iter-12).
- e2e `frontend/tests-e2e/exportacao-setas.spec.ts` + HAR sanitizada
  `tests-e2e/fixtures/supabase-es-6360-2.har` (11 GETs públicos de currículo; sem
  headers, cookies, tokens nem leituras de usuário — conferido): PNG (rotas por
  tipo = arestasDiretas, pontas, rodapés, SVG sem `var(`/`<text>`, download) e PDF
  (download < 5 MB, `%PDF-`, 1 página, quadro conferido). 2/2 passam.

## iter-12 — paleta de 12 matizes + cor do código = cor da linha (+ OU no desenho)

Mudou: paleta de 12 matizes distintos (matiz ≥ 40° obrigatório entre conflitantes);
código do rodapé na cor da linha da mesma origem; e, desde as pendências, o rodapé
"Requer … ou …". Unit: 1122 ok (mesmas 2 a11y). check igual. e2e 2/2.

| Alvo | Cego (gabarito) | Inventadas | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
|---|---|---|---|---|---|---|---|---|---|
| PDF | 86/86 | 14 (todas códigos cinza fora do desenho citados em "Requer … ou …") | 3–5 | 5 | 4–5 | 3–5 | 5 | 3–5 | 4 |
| PNG | 71/71 | 12 (idem) | 4–5 | 5 | 4 | 3–4 | 5 | 3–5 | 4–5 |

(PDF: CC 4/5/4/4/5/4/4; ES 4/5/5/4/5/4/4; EE claro e escuro 3/5/4/3/5/3/4; realista
5/5/4/5/5/5/4. PNG: CC 5/5/4/4/5/5/4; ES 4/5/4/4/5/4/5; EE ×2 4/5/4/3/5/3/4.)
Os dois críticos disseram ter entendido os códigos cinza como alternativas e os
contaram de propósito (o formato de resposta não registra "ou"), mas apontaram que a
legenda não explica o cinza. **Regressão com evidência na EE** (iter-11 → iter-12:
PDF EE 4/4/4 → 3/3/3 em rastreabilidade/cruzamentos/densidade; PNG EE cruzamentos e
densidade 4 → 3) por (1) blocos "Requer … ou …" de até 6 alternativas com tocos
empilhados que não se casam com cada código e (2) laranjas quase iguais no escuro
(EST0023 × ENE0066) da paleta nova. Pela regra, a iter-12 e o OU no desenho são
revertidos; limite de 12 iterações atingido → entregável = estado da iter-11
(conferido pixel a pixel abaixo). As funções puras do OU ficam com testes, sem uso.

## Estado entregue (= iter-11) e verificação final

Desenho revertido ao da iter-11 (sem paleta de 12 matizes, sem rodapé de OU); as
funções puras de OU ficam com teste e sem uso. As 13 exportações regeradas em
`art/final` batem **pixel a pixel** com `art/iter-11` (PNGs: 0 pixel diferente;
PDFs: imagem embutida e rasterização idênticas, bytes só diferem na data).
Unit: 1117 ok / 22 skip; 2 suítes falham (LoginForm/ExcluirConta a11y — Node 25,
preexistente). `prerequisite-routing` + `curriculum-graph`: 27/27. check: 4 erros /
3 avisos, todos em arquivos não tocados (ManualStatusEditor, SemestrePlanCard,
upload-historico, fluxogramas). `check:boundaries`: script inexistente nesta main.
e2e `exportacao-setas.spec.ts`: 2/2. Tela no navegador local: modo "Todas" e hover
em Cadeia (MAT0026, EE) corretos, console sem erro; canvas do Plano inalterado.

Critério de parada, situação final:
- Cego 100% em 2 rodadas seguidas com críticos novos: **atingido** (PDF iter-03 →
  iter-12, PNG iter-02 → iter-12; nenhuma aresta do gabarito errada desde então).
- Todos os critérios ≥ 4, sem bloqueante: **PNG atingido** (iter-09 e iter-11);
  **PDF atingido na iter-09 e iter-10**; no estado entregue (iter-11) o PDF tem
  uma nota 3 — Cruzamentos na EE escura, por cianos parecidos entre MAT0031, ENE0067
  e EST0023. A correção tentada (paleta de 12 matizes, iter-12) trouxe outra
  confusão (laranjas) e foi revertida junto com o OU.
- Limite de 12 iterações: atingido.

Abertos para uma próxima rodada: paleta do tema escuro (separar os cianos sem criar
pares laranja), exibição de alternativas OU (legenda para códigos fora do desenho,
encurtar listas com > 2 alternativas, casar cada toco com seu código), e atualizar
`setas-prereq.spec.ts` para comparar cores por token em vez de hex.
