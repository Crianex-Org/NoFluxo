# Terceira revisão visual: composição e jornada de estudo — 14/10/2026

Escopo: Flutter em `feat/nofluxo-dos-estudos`, API/Supabase locais e simuladores desta tarefa. O pedido foi publicar a iteração anterior e implementar outra considerando a [crítica independente](DESIGN-CRITICA-20261014.md). A anterior foi commitada e enviada como `406df2d218a68f1a15ff99f4eefd4bd860d77769`; o HEAD remoto foi conferido. Esta terceira revisão é uma alteração local, ainda sem commit/push. Não constitui deploy nem nova aprovação de conteúdo.

## Direção aplicada

A identidade continua NOFLX, com “dos Estudos” no acesso, e usa as cores semânticas derivadas do CSS do website. Não foi criada outra paleta. O problema atacado é composição: dar papéis diferentes ao percurso, estudo, utilidades e estados sem atividade. Ilustrações originais em `study_art.dart` mostram um caderno, páginas e uma questão; a variante de Infraestrutura de TI mostra servidores conectados. Usam `ColorScheme`, adaptam-se ao tema e ficam fora da árvore semântica. Não representam progresso ou recompensas.

| Superfície | Mudança visível e propósito |
|---|---|
| Acesso | Marca compacta, proposta curta, ilustração e formulário em sequência. A arte é omitida em texto ampliado para priorizar os campos. |
| Estudar | Assunto, arte menor e ação Estudar conteúdo compõem a entrada principal. Programa, revisão e progresso têm papéis distintos; o parágrafo introdutório repetido saiu. |
| Percurso | Capítulos aparecem antes de utilidades e do simulado de cinco horas. Ordinais são ordem curricular, não tentativas nem etapas conquistadas. Wrapper estritamente redundante fica transparente; seu ID/rota continuam acessíveis. |
| Conteúdo | Etapas Entenda a teoria → Coloque em prática. A teoria recebe seu título Markdown real ou fallback ordinal; diagnóstico e download ficam secundários. |
| Questão | Enunciado em superfície aberta, alternativas compactas e controle persistente. Seleção neutra antes do ACK; X vermelho para erro confirmado, check para acerto confirmado. |
| Correção | Resultado → alternativa correta → explicação → classificação do erro → comentários. Discussão deixa de preceder a aprendizagem. |
| Progresso | Resumo do banco inteiro, filtros Em estudo/Dominados/Todos, contexto por capítulo e paginação visual em lotes de 20. Conteúdos sem tentativas deixam de repetir o mesmo estado em dois lugares. |
| Revisões | Zero pendências tem estado composto, assunto real e ação Seguir estudando. Não inventa data de próxima revisão. |
| Conta | Identidade e estudos salvos primeiro; dados/aparelhos e sincronização depois. Coleção vazia explica o que será guardado e oferece Escolher conteúdo. Sincronizar é ação neutra. |
| Simulado | Relógio menor/tabular, regra do prazo em diálogo informativo e ação de índice. Resultado destaca pontuação ponderada; acertos ficam como informação complementar, sem repetir Seu resultado. A tarefa modal usa Fechar; Encerrar mantém confirmação e significado distinto. |
| Loading/erro | Destino, título e back permanecem reconhecíveis. Placeholder estático e retry substituem o Scaffold anônimo; sem shimmer permanente. |

A entrada Home aponta para o primeiro conteúdo avaliável na ordem canônica. Ela **não** afirma retomar a última atividade nem recomendar conteúdo personalizado. A projeção é um DFS iterativo, com proteção contra ciclos; inclui tópicos internos avaliáveis e não bloqueia nós com déficit de questões. `HomeStudyEntry` rejeita resposta obsoleta de outro assunto/owner/epoch. Cada assunto adicional mantém sua própria rota e busca.

A árvore original não muda. `chapterForTopic` agrupa por ID canônico, preserva raízes significativas e ignora somente um único wrapper sem tópico que repete o título do assunto. Para tópicos com múltiplas posições, um capítulo válido é escolhido de forma determinística por position/title/ID locais, sem afirmar ser a primeira posição no DFS global. Contexto em Progresso usa apenas árvore em cache com o mesmo ID de release da resposta atual; cache de outro release não empresta títulos. Filtros operam sobre estados do servidor e não alteram o agregado. Quando todos os conteúdos ativos já estão dominados, o filtro inicial é Todos, evitando um vazio enganoso.

Domínio continua 80% nas últimas dez tentativas válidas, incluindo repetição. Seleção offline não declara correção/aprendizado. Histórico, filas por conta, MathJax/mhchem, deadline contínuo, revisão/clear de prova e analytics obrigatório permanecem os contratos existentes. Nada desta revisão publica questões, aplica migrations ou chama Claude/Voyage.

## Pesquisa Appllama e crítica

Aplicadas as skills Flutter e Appllama. A pesquisa anterior foi retomada a partir das referências já examinadas; um detalhe adicional de Stella foi consultado nesta implementação (um crédito; saldo anterior 1.441). Não houve coleta do catálogo. Media de terceiros e URLs temporárias ficam privadas; somente capturas próprias são guardadas como evidência.

| Referência estável | Padrão estudado |
|---|---|
| EF Hello `1324622665/oth_91j71` | Identidade do percurso com arte e hierarquia curricular |
| Stella `6739937896/oth_3efak` | Etapa de estudo dominante e utilidades subordinadas |
| Lingvist `969093402/oth_xunvy` | Estado sem atividade intencional, sem números fictícios |
| Knowt `6463744184/oth_dxn04` | Material reconhecível antes de ações concorrentes |
| SmartyMe `6736654449/oth_fyatc`, `oth_72mc2` | Composição de lições e navegação em contexto |
| TIDE `1077776989/oth_1cwbq`, Oto `1528362618/oth_rqytf` | Uso de espaço/superfícies em estados leves |

Três críticos independentes participaram da revisão da implementação, com os recortes identidade/acesso/conta, aprendizagem e estados/navegação. O principal também examinou pixels e código. A primeira Home iOS foi rejeitada: introdução e tópico longo competiam com a ação. O texto extra saiu, a arte diminuiu e o preview ficou secundário. O primeiro Progresso agrupava por título e descartava raízes sem verificar redundância; foi corrigido para IDs e wrapper estrito.

Na rodada seguinte, os críticos encontraram o preview de altura fixa inseguro entre escalas 1,25/1,4 e uma ação duplicada quando uma linha combinava navegação com trailing empilhado. Ambos foram corrigidos e cobertos por regressões. Os comentários foram movidos para depois da explicação. Uma captura Home mostrou a transição disabled→enabled do botão; a evidência final espera `onPressed` válido e estilo assentado, sem alterar o tema para esconder a captura transitória.

A captura nativa de Conta na maior escala iOS revelou os labels das abas sobrepostos. `StudyShell` agora aplica ao `CupertinoTabBar` o mesmo sizing sem escala usado pelo `CupertinoTabScaffold` nativo do Flutter; o corpo continua na escala integral do sistema. Material mantém seu comportamento nativo. A rodada seguinte apontou que ícones decorativos estreitavam palavras nas utilidades a 3,12×; esses ícones agora cedem seu espaço acima da escala 1,3, mantendo tamanho real do texto e das ações. Testes verificam labels em células distintas, troca de aba e escala do corpo preservada.

A crítica do simulado também identificou Cancelar como rótulo ambíguo para apenas fechar uma prova cujo prazo continua. O botão modal agora diz Fechar, respeita `canPop` e não chama finish; Encerrar permanece separado e confirmado. Uma regressão verifica o retorno ao percurso, sem afirmar que o relógio parou.

Os títulos canônicos de capítulos em caixa alta continuam sendo texto editorial. Não foi aplicado title case automático que corromperia siglas como TCP/IP/CGU. É uma oportunidade posterior de revisão de títulos de apresentação, sem bloqueio nesta rodada.

## Evidências e verificação

102 testes Flutter e analyzer sem issues;36 regressões de captura e3 testes de paridade dos20 tokens light/dark aprovados. Regressões incluem profundidade1000/ciclos, raízes e títulos duplicados, respostas obsoletas de owner/assunto, release incompatível, filtros sem alterar agregado, escalas1,25/1,4/2/3,12,14 assuntos longos, intenção independente de ações e fechamento modal. Esses fixtures não são benchmark de escala produtiva.

| Jornada | Run aceito | Tempo do teste debug | Resultado |
|---|---|---|---|
| ios · motion | `motion-r16` | 00:27 | aprovado |
| android · motion | `motion-r16` | 00:29 | aprovado |
| ios · learning | `learning-r12` | 01:25 | aprovado |
| android · learning | `learning-r11` | 01:28 | aprovado |
| ios · exam | `full-r7` | 00:42 | aprovado |
| android · exam | `full-r7` | 00:47 | aprovado |

As provas CGU usam o preset real170/5h,40básicos+40complementares+90específicos; o teste não responde todos os170 itens. Verifica alteração/clear offline, CAS/ACK, finish e resultado; comentários e aparelhos fazem parte da jornada. Teoria/MathJax/mhchem, diagnóstico, revisão, troca de conta e replay único também passaram nas jornadas de estudo.

Builds normais `lib/main.dart`, sem defines QA, reinstalados e lançados nos dois simuladores. Auditoria dos bundles e evidências não encontrou bytes privados conhecidos; fonte/ licença da marca conferidas. O check:boundaries obrigatório foi tentado, mas o script não existe nesta branch; não foi bypassado e não houve edição do cliente Svelte. KB26 testes aprovados, inventários completos e snapshot atual após revisão/inspeção do diff; git diff --check limpo. Estes são gates documentais separados da execução nativa.

[Preview atual](evidence-composicao-20261014/preview.png), [movimento iOS](evidence-composicao-20261014/ios-motion.mp4) e [Android](evidence-composicao-20261014/android-motion.mp4). As capturas PNG conservam dimensões originais; vídeos derivados mantêm o tempo e reduzem a resolução para1280px de altura. O ledger registra origem/hash e as rodadas rejeitadas.

Os três críticos encerraram os achados requeridos nas superfícies inspecionadas. Caixa alta de títulos editoriais continua uma oportunidade posterior; não há mudança estética adicional requerida. Material de referência de terceiros não está neste pacote.

Ver [ledger desta revisão](DESIGN-COMPOSICAO-VERIFICACAO.json) para hashes de fonte, runs aceitos/rejeitados, provas e limites. O [guia LaTeX edição 3](guia-fluxos/README.md) agora apresenta somente esta composição: capturas atuais, navegação e movimento, sem comparações ou telas de versões anteriores. Os fluxos editoriais usam diagramas explicitamente identificados.

Movimento conserva push/back nativos, gesto iOS completo/cancelado, abas pares, press feedback e fade de questões já implementados. Não foram acrescentadas animações sobre texto de leitura. Evidência de simuladores/debug, stills e amostragem de vídeo não é benchmark de FPS físico, latência ou resposta tátil. O piloto com estudantes e testes de performance em aparelhos continuam uma etapa distinta.
