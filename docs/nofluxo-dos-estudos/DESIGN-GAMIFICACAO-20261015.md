# Recompensas, caminho de estudo e roxo evidente — 15/10/2026

Escopo: worktree `nofluxo-dos-estudos-teste-design` (base `feat/nofluxo-dos-estudos` @ `406df2d21`), Supabase local enrolled, iPhone 17/iOS 26.2 e Pixel 6 Pro/API 35 desta máquina. Decisão: DEC-STUDY-013. Plano revisado: `plans/_implemented/2026-10-15_estudos-premium-gamificado.md`. Sem commit, push, merge, deploy, migration ou banco hosted.

## Pesquisa

Appllama MCP: 31 créditos (1.440 → 1.409), ~45 telas de 14 apps (Duolingo, Mimo, Elevate, Mondly, Busuu, Speak, Babbel, Airlearn, Bunpo, Knowt, Gizmo, Finch, Atlas Photo, ASL Bloom) e quadros do vídeo de lição do Duolingo. Refs e padrões adotados estão no plano (§2). Imagens de terceiros ficaram fora do Git.

## O que mudou

- **Paleta** `StudyPalette` (`lib/ui/theme.dart`): roxo em três níveis (ação/seleção; um herói por tela; telas cheias só em recompensas), laranja = ofensiva, dourado = XP, verde/vermelho = resultado. Gradiente só entre dois tons do mesmo roxo. Contraste testado nos dois temas (`design_palette_test.dart`).
- **Componentes**: `ChunkyButton` (um `FilledButton` real sobre "lábio" 3D), `AnswerChoice` com rádio preenchido antes do ACK e verde/vermelho depois; `revealsVerdict:false` no simulado.
- **Sessão**: barra segmentada, painel de feedback em `bottomNavigationBar` (só tinge após ACK; neutro enquanto o envio está em voo), elogio variado, "+10 XP", contador da sessão, "SEQUÊNCIA ×N" com carimbo em ×5/×10.
- **Conclusão**: tela roxa com selo, acertos "x de y corrigidas", precisão, XP (regra `xp-v1` sobre os ACKs da própria sessão), 1–3 estrelas, antes → depois do tópico, chama quando a sessão acende a ofensiva do dia, confete só em sessão perfeita/tópico dominado/primeira meta do dia. Celebra só na montagem em que a última questão foi respondida.
- **Caminho**: unidades com tópicos-folha viram faixa roxa com nós em zigue-zague; ramos mais profundos viram cartões lilás com "x/y aprendidos"; nó sugerido pela ordem do programa e pré-requisitos (sem bloqueio); cartão ancorado com "Estudar este conteúdo". Simulado continua visível na raiz.
- **Home/Ofensiva/Revisões/Progresso/Conta/Login/Tópico**: pílulas de ofensiva/XP/nível, herói "Meta diária" com "Continuar", semana, tela `/streak` com calendário encadeado, herói de revisões com total real, herói de domínio e medidor contínuo de acertos recentes com marca de 80%, perfil com nível/XP/recorde e chave "Recompensas" + meta diária, login roxo, herói do tópico.
- **Backend**: `GET /studies/activity` (somente leitura, sem migration) e porta local alternativa 58433 (`learnerPort`).

## Verificação

| Gate | Resultado |
|---|---|
| `flutter analyze` | sem issues |
| `flutter test` | **127/127** (baseline 79; 48 novos; 3 ajustes intencionais em testes existentes: overrides de preferências nos fakes, rolagem até "Sair da conta", `exams` no fake) |
| Backend `tsc --noEmit` | limpo |
| `studies-learner` com `STUDY_INTEGRATION=1` | **30/30** (19 antes; inclui XP 90/40/130, leitura única, simulado sem XP, nulo não ativa, isolamento A/B, 401, backdate 36 h e 20 h) |
| `npm test` (backend) | 884 passaram, 139 integrações puladas sem a flag |
| iOS 26.2 | home, percurso (3 níveis), cartão do nó, tópico, questão, acerto, erro, revisão completa 7/9 → +90 XP (servidor 100 → 190, igual ao cálculo do app), ofensiva, conta, dark mode |
| Android API 35 | login roxo, home 210 XP, caminho com ícones Material |

Imagens e o vídeo da sessão estão em [`evidence-gamificacao-20261015/`](evidence-gamificacao-20261015/). A gravação foi inspecionada quadro a quadro: encontrou um flash da mensagem offline durante o envio online (corrigido: o painel fica neutro com indicador até o ACK) e, nas capturas, um botão 3D encolhido, faixas roxas em excesso, lábio cinza invisível, barras semanais vazias e duplicação do título na home — todos corrigidos com regressões onde aplicável.

Revisões adversariais: 3 no plano v1 (backend, Flutter/testes, contratos), re-revisão da v2 sem bloqueios, 2 de código (Flutter e backend). Achados de código corrigidos: confete sob Reduce Motion, ação semântica e foco nos nós, "Tudo em dia" após falha, requisições duplicadas de `/activity` (coalescência + reuso de 2 s), anel da meta entre contas, sugestão antes do progresso, corrida de preferências na troca de conta, resumo sem saída, carimbo repetido, filtro `user_id`, `to_char` nas datas e testes do backdate.

## Limites e pendências

- Simulador debug não prova 60 fps nem desempenho físico; Android teve ANR do sistema no primeiro boot (cold boot com GPU host resolveu, sem wipe).
- Jornadas de integração (`journey_test`, `motion_journey_test`, `community_journey_test`) foram ajustadas onde o fluxo mudou, mas não foram executadas nesta rodada (exigem helper de captura e credenciais de integração).
- Não implementados do plano: pílula "Voltar ao atual", pulso do nó atual ao mudar, brilho dourado diário da meta e rótulo "atualizado em …" (offline mostra "último valor salvo").
- Meta diária e chave de recompensas são por aparelho; fuso fixo de Brasília; simulado não dá XP.
- O checkout Codex de `feat/nofluxo-dos-estudos` tem trabalho **não commitado** nos mesmos arquivos (`screens.dart`, `common.dart`, `controller.dart`, `main.dart`, `community.dart`); integrar as duas linhas exigirá merge manual.

## Atualização: identidade NoFluxo (15/10/2026, tarde)

Pedido: distanciar do Duolingo usando componentes do site NoFluxo ("componente da matéria"). Plano revisado adversarialmente (sem bloqueios; 8 achados maiores incorporados): `plans/_implemented/2026-10-15_estudos-identidade-nofluxo.md`.

- **Caminho → fluxo**: cartões de matéria (código "1.1", "20q", faixa e tinta de status, "SUGERIDO"), espinha com cotovelos arredondados ao estilo de `PrerequisiteConnections`, cabeçalhos de unidade não interativos com "x/y", legenda de status, ramos no estilo dos cartões de curso do site. Explica e resolve o "um bloco por unidade": o programa CGU tem um tópico por unidade.
- **Marcas próprias** (`lib/ui/marks.dart`): ofensiva em "escada de nós" com animação de pulso (só na conclusão quando acende o dia e no herói de `/streak` 1×/dia; Reduce Motion = quadro final), token de XP (cartão liberando um conector), pílula "NÍVEL n". Nenhum ícone de chama, raio, escudo, coroa ou troféu restante.
- **Botões e respostas**: pílulas com brilho roxo (só tema claro), pressão por escala 0,97; respostas com faixa de status de 4px.
- Verificação: `flutter analyze` limpo; `flutter test` 133/133; simulador iOS claro/escuro (home, raiz, ramos, fluxo, cartão de detalhes, tópico, questão, acerto, ofensiva) e gravação da animação. Docker local travou e foi reiniciado com autorização do mantenedor (sem perda de dados). Telas em `NoFluxo-dos-Estudos-telas-v2-20261015.pdf`.


## Experimento: trilha com setas do fluxograma (15/10/2026, noite)

Pedido: testar a lista de conteúdos como caminho estilo Duolingo ligado pelas setas do fluxograma oficial UnB (`fluxo_software.pdf`). Plano: `plans/_implemented/2026-10-15_estudos-trilha-setas-fluxograma.md`.

- Preferência `pathStyle` por conta: `fluxo` (padrão, inalterado), `trilha` (círculos com código "1.1" e selo de status) e `cartoes` (cartão de matéria a ~62% da largura). Seletor só em build debug (Conta › Estudo).
- Setas ortogonais finas, cantos retos, ponta triangular cheia; "pulo" semicircular onde a seta cruza o divisor da unidade. Setas = ordem do programa (legenda explícita), sem trecho roxo.
- Verificação: `flutter analyze` limpo, `flutter test` 142/142, iOS 26.2 nos três estilos. Comparativo: `NoFluxo-dos-Estudos-trilha-setas-20261015.pdf`.
- **Decisão**: Cartões (matéria + setas) virou o percurso padrão; release ignora o valor salvo (builds anteriores gravavam `fluxo`); Fluxo/Trilha ficam só no seletor de debug.

## Ajuste: cabeçalho de unidade com faixa (16/10/2026)

Pedido: o título da unidade era cruzado pela seta. Plano revisado (sem bloqueios): `plans/_implemented/2026-10-16_estudos-cabecalho-unidade-faixa.md`.

- `TrailUnitHeader` ganhou faixa opaca `brandSoft` (superellipse 10); a seta é pintada atrás do cabeçalho e passa por baixo da faixa. Divisor e "pulo" removidos.
- Testes: opacidade de `brandSoft` (paleta) e faixa/ordem de pintura no percurso; o teste da legenda agora rola até ela (a lista rola para o tópico sugerido). `flutter test` 142/142, analyzer limpo; simulador iOS 26.2 claro e escuro.
