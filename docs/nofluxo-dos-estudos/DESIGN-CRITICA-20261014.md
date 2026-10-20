# Crítica independente do design — 14/10/2026

Estado: revisão concluída; direção abaixo proposta para a próxima implementação. Esta rodada não altera o app, o banco, o PDF ou os contratos de estudo.

## Veredito

O design atual ainda está visualmente pouco expressivo. A revisão anterior melhorou consistência, redundância de títulos e navegação; não atingiu a composição e a personalidade desejadas. Os três críticos independentes concordaram nisso após examinar as telas atuais e referências reais do Appllama. O revisor principal confrontou os achados com pixels e código.

A paleta do website é compatível com um resultado melhor. A maior deficiência está na hierarquia: catálogo, teoria, utilidades, progresso e estados vazios usam quase a mesma linguagem de caixas delineadas. O espaço livre frequentemente não explica o próximo passo. Uma conta nova pode ter poucos dados e ainda receber uma composição intencional.

## Método e limites

- Três subagentes separados: identidade/acesso/conta; jornada de aprendizado; navegação/estados/sensação visual. Todos leram as skills Flutter e Appllama e o dossier dono.
- Evidência atual: capturas do guia, Login/Conta/Percurso de `motion-r11` iOS/Android e Login normal escuro/texto ampliado. Telas de estudo que não mudaram na última revisão de marca continuam documentadas na [proveniência do guia](guia-fluxos/screenshots.json).
- Pesquisa live: identidade examinou 20 itens de referência, incluindo quadros extraídos de vídeos; aprendizado examinou 20 telas Lingvist e quatro detalhes de outros apps; estados examinou 20 telas únicas. O principal examinou 27 imagens SmartyMe e um quadro de vídeo de sua jornada. Há interseção entre os conjuntos; esses números não representam uma amostra única somável.
- 14 créditos Appllama nesta rodada: saldo 1.455 → 1.441. Referências baixadas prontamente e examinadas em pranchas e detalhes. Imagens de terceiros/URLs temporárias permanecem em armazenamento privado; refs estáveis abaixo permitem repetir a pesquisa.
- Movimento foi avaliado por amostragem temporal e imagens, sem uma nova interação no simulador ou avaliação completa em velocidade normal. Isso sustenta achados de composição/continuidade visual; não comprova latência, resposta tátil ou FPS físico.
- Nenhum teste de app foi reexecutado para este audit read-only. Os checks anteriores continuam evidência técnica separada; sua aprovação não encerra a avaliação visual.

## Achados consolidados

| Prioridade | Evidência atual | Problema | Refinamento concreto |
|---|---|---|---|
| Alta | [Estudar](guia-fluxos/images/ios-subjects.png), `SubjectsScreen` | Uma ficha do assunto e muito espaço sem orientação. Abrir percurso descreve navegação, sem tornar o estudo protagonista. | Assunto como contexto; uma ação principal real para começar um conteúdo ou retomar uma atividade existente; revisão e programa como acessos compactos. Não inventar metas/estatísticas para ocupar espaço. |
| Alta | [Percurso](guia-fluxos/images/ios-tree.png), `TreeScreen` | O CTA mais forte inicia um simulado de 170 itens/5 horas; o programa está abaixo de quatro utilidades, atrás de Ver programa. | Mostrar capítulos/conteúdos e orientação de estudo primeiro. Simulado continua acessível em seção secundária. Agrupar progresso/histórico. Tornar wrapper redundante transparente na apresentação, preservando IDs e navegação. |
| Alta | [Tópico](guia-fluxos/images/ios-topic.png), `TopicScreen` | Lista de capacidades: contagens, Ler teoria genérico e botões grandes concorrentes. Pouca sensação de uma aula composta. | Objetivo curto, teoria identificável e sequência teoria → prática → resultado. Um foco primário baseado em estado real, diagnóstico/download como controles secundários ainda acessíveis. |
| Alta | [Progresso](guia-fluxos/images/ios-progress.png), `ProgressScreen` | 196 tópicos como cartões de peso parecido, títulos longos e pills equivalentes. A lista perde contexto curricular. | Resumo compacto; grupos por capítulo/estado; filtros Em estudo, Dominados, Todos; destaque do tópico atual/recente. Contagem real de acertos/tentativas recentes; conclusão, conhecido e domínio continuam distintos. |
| Alta | `LoadView`, amostras Android `motion-r11` | Carregar substitui o destino por Scaffold vazio/spinner; falhar troca o título por Vamos tentar de novo. | Preservar título/back/scaffold da página, placeholders coerentes e retry da região. Dados autorizados em cache onde o contrato permitir. Não alterar transições nativas para esconder esse corte. |
| Alta | [Revisões](guia-fluxos/images/ios-reviews.png), [Conta](guia-fluxos/images/ios-account.png) | Em dia vira um tile inerte isolado. Conta termina com títulos de listas sem conteúdo nem explicação. | Estado pronto/vazio composto: mensagem curta, motivo e uma ação real para estudar. Conta com sessões salvas reais ou um estado vazio explícito. Falha/carregamento/zero revisões não devem parecer a mesma situação. |
| Média | [Login](guia-fluxos/images/ios-login.png), [texto ampliado](guia-fluxos/images/ios-logo-large-text.png) | NOFLX, dos Estudos, instrução, form e footer parecem blocos independentes. Em escala máxima, o subtítulo domina o acesso. | Lockup compacto NOFLX/dos Estudos, descriptor subordinado, uma proposição útil e uma ilustração original discreta de teoria/prática/revisão. Form como região coerente. Menos espaço decorativo em texto ampliado, sem limitar escala dos textos de interface. |
| Alta | [Conta](guia-fluxos/images/ios-account.png), `AccountScreen` | Logout, sync e gestão de métricas aparecem antes da atividade de aprendizado. Parece uma página de manutenção. | Identidade pessoal compacta; sessões/simulados primeiro; sync em status discreto; dados/aparelhos como grupo secundário; logout no final. Analytics continua obrigatório. |
| Média | `StudyTile`, `StudyPanel`, telas acima | Quase tudo vira o mesmo retângulo arredondado branco com borda. Não há ritmo entre ler, agir e navegar. | Três papéis: superfície de identidade do assunto; canvas de leitura; linhas agrupadas de utilidades. Reservar grandes painéis tonais para a atividade principal. Acento roxo empregado em ação/estado, não em toda a página. |
| Média | [Questão](guia-fluxos/images/ios-question.png), `AnswerChoice` | Enunciado, espaçamento e opções consomem área em caixas; o marcador selecionado continua checkmark mesmo quando o verdict recebido é falso. | Leitura mais aberta e opções com touch targets preservados. Seleção neutra antes do envio; marcadores inequívocos de resultado após ACK. Pendente offline continua sem correção presumida. Não truncar alternativas para caber tudo na primeira tela. |
| Média | [Simulado](guia-fluxos/images/ios-exam.png), `ExamScreen` | Descrição, relógio grande, regra do prazo e utilidades antecedem o enunciado repetidamente. | Status compacto de tempo/item/navegação; regra explicada no início e disponível em ajuda; questão como principal conteúdo. Preservar deadline contínuo, edição/clear e scoring. |
| Média | `TreeScreen`, rotas em `main.dart` | Pouca orientação de ancestrais; ramo e folha têm apresentações parecidas. Links frios são risco derivado de fonte, não bug reproduzido. | Contexto de pai/ancestral, filhos diretos e distinção ramo/folha. Manter árvore arbitrária; verificar stack de deep link separadamente se suportada. Não achatar 196 tópicos em um caminho linear. |

## Referências e o que aproveitar

| App / tela | Screen ref Appllama | Padrão aplicável | Adaptação necessária |
|---|---|---|---|
| Lingvist — Home Dashboard | `969093402/oth_xunvy` | Composição significativa mesmo sem atividade; identidade, ação e números têm papéis diferentes. | Usar apenas dados reais; não adicionar objetivo diário/calendário só porque o exemplo os tem. |
| EF Hello — My Courses | `1324622665/oth_91j71` | Identidade reconhecível dos conteúdos, artwork e hierarquia entre coleção e curso. | Artwork original no sistema NoFluxo; sem copiar gradiente/paleta/gifts. |
| Stella — Lesson 1 Overview | `6739937896/oth_3efak` | Um passo atual claro e atividades de apoio mais discretas. | Preservar tema do website e acesso flexível; não importar módulos inexistentes/recompensas. |
| Knowt — Study Material Detail | `6463744184/oth_dxn04` | Preview/contexto do material e ação de estudo têm funções distintas. | Ler campos realmente expostos, sem fingir que existe um título de teoria no contrato atual. |
| SmartyMe — Engineering Path Home | `6736654449/oth_fyatc` | Orientação visual de conteúdo e continuidade entre etapas. | Taxonomia e pré-requisitos são relações diferentes. Não copiar hard locks, streak ou mapa de game na fase 1. |
| SmartyMe — All Topics | `6736654449/oth_72mc2` | Assuntos reconhecíveis por identidade e descrição curta. | Ilustração restrita e legível; cartões menores e catálogo que suporte muitos assuntos. |
| Du Chinese — Study queues | `1052961520/oth_w41j0` | Composições distintas para tarefas e estados de revisão. | Só exibir próximas datas/filas quando realmente disponíveis pela API. |
| Bunpo — Progress | `1279720052/oth_cacpc`, `oth_epeyw` | Uma métrica principal e detalhes subordinados. | Não confundir precisão recente, leitura, conclusão e domínio. |
| Drawing Desk — Empty lesson state | `588358613/oth_9gzbf` | Explicação específica e ação Find Lesson. | Navegar para programa existente, sem criar uma funcionalidade nova fictícia. |
| TIDE — Settings | `1077776989/oth_1cwbq` | Linhas alinhadas e utilidades agrupadas. | Aplicar à Conta sem oferecer opt-out de analytics. |
| Oto — Profile | `1528362618/oth_rqytf` | Atividade pessoal prioritária e estado vazio intencional. | Manter identidade NoFluxo, sem trocar marca por estatísticas não disponíveis. |

## Direção proposta

Uma experiência acadêmica com identidade de caderno de estudo e orientação clara pelo programa. NOFLX permanece o ponto expressivo da marca. O roxo e os neutros do website continuam canônicos. Uma família original de ilustrações vetoriais/editoriais discretas distingue assuntos/capítulos; a arte tem função de identidade e explicação, não simula progresso.

O layout combina um foco de estudo, hierarquia curricular legível, superfícies abertas para teoria/questões e utilidades agrupadas. Títulos, números, detalhes e CTAs recebem pesos diferentes. A variação de composição resolve a monotonia sem introduzir uma segunda paleta nem transformar cada área em um painel chamativo.

O primeiro protótipo deve cobrir **Estudar → Percurso → Tópico → Questão → Progresso**, acompanhado por Login/Conta/Revisões com a mesma linguagem. O teste visual precisa comparar estados novos e retornantes, não apenas um catálogo de conta vazia. A meta é deixar óbvio o próximo estudo e fazer cada tipo de tela parecer deliberadamente desenhado.

## Dependências: o que já existe e o que precisa decisão própria

Árvore, relações de pré-requisito, contagens, scope/objectives do tópico, conteúdo/summary de teoria, progresso agregado, revisões vencidas e sessões locais já oferecem material para a maior parte da composição. A UI terá que juntar projeções existentes e cuidar de carregamento/cache/autorização; isso não exige um novo banco para começar.

- Retomar exige verificar uma sessão realmente incompleta. Um tópico visitado pode ser apresentado como recente, mas não como sessão em andamento. Lembrar último assunto/tópico por conta exige persistência client e invalidação na troca de identidade. Recomendação cross-device autoritativa é uma dependência separada.
- Taxonomia admite profundidade arbitrária e contém relações de escopo, não um percurso obrigatório. Pré-requisitos orientam estudo; não são hard locks novos. Usar capítulos/filhos/ancestrais, sem converter todos os ramos em uma linha.
- O download atual não expõe um campo formal de título da teoria. Um heading Markdown verificado pode servir como fallback de apresentação; um novo campo editorial/API precisa ser tratado explicitamente.
- Progresso retorna counts agregados da janela válida. Um medidor numérico é possível; uma fita de dez respostas corretas/erradas exige tentativas individuais, não pode ser inventada a partir de last10_correct. Domínio permanece 80% nas últimas dez tentativas válidas, incluindo repetições.
- Revisões retorna vencidas, não todo o calendário futuro. Não prometer uma data de próxima revisão inexistente no contrato.
- Sem nova autenticação/guest, gameplay, ranking, energia, metas ou métricas inventadas. Analytics obrigatório, deadline de prova, offline/ACK e correções/invalidadores continuam intactos. Cálculo 1 e Claude real continuam pendentes conforme o plano.

## Ordem e aceitação para a próxima implementação

1. Fixar uma composição e papel de superfície para cada tela; construir o trecho Estudar/Percurso/Tópico para provar identidade e hierarquia antes de propagar componentes.
2. Reorganizar Questão/Simulado/Progresso, usando dados verdadeiros e evitando cards grandes para toda utilidade. Corrigir a ambiguidade seleção/verdict como apresentação.
3. Aplicar a mesma linguagem a Login/Conta/Revisões/Histórico e ciclos loading/error/offline. Preservar identidade da página durante carregamento.
4. Revisar pixels lado a lado com os padrões escolhidos, em escala de telefone, com críticos independentes. Conta nova, atividade existente, 12+ assuntos longos, árvore profunda, 196 conteúdos e zero/muitas revisões precisam de composição intencional.
5. Verificar 320px, maior texto, light/dark, teclado, MathJax, textos longos e estados de ACK. Não aceitar reduzir texto/touch targets para melhorar densidade.
6. Regravar jornadas nativas com back completo/cancelado, troca de abas, press feedback, transição carregando/pronto/erro e logout. Amostragem visual não vira benchmark físico; testes funcionais não substituem aceitação estética.

Este documento registra achados e proposta, não uma aprovação de implementação futura ou uma nova decisão de produto. O [guia atual](guia-fluxos/README.md) continua descrevendo o que foi implementado; ele não foi redesenhado nesta rodada.
