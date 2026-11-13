# Indexação incremental, título da árvore e design Flutter — 14/10/2026

Escopo: branch `feat/nofluxo-dos-estudos`, Supabase local matriculado, iPhone17/iOS26.2 e Pixel6Pro/API35 desta máquina. A autorização cobre chamadas Voyage incrementais e pesquisa Appllama. Claude real continua pendente; nenhum banco hosted, push, merge ou deploy faz parte desta execução.

## Conteúdo e índice

O worker agora oferece `indexSubject` com chave editorial read ativa, subject autorizado e seleção apenas dos hashes de documentos presentes no head atual. A seleção materializa revisões/hashes uma vez por batch e preserva cache compartilhado, locking, ledger e cap. Jobs de outro subject não são consumidos por esse comando. O indexador global existente permanece disponível para o worker.

[`index-result.json`](../../supabase/study-content/cgu-design-index-20261014/index-result.json) registra 2.132 documentos novos, total4.292/4.292 prontos:4.096 conteúdos adotados e196 contratos. Nenhum documento atual ficou pendente. Estimativa incremental de lista/ledger:US$0,011959; ledger mensalUS$0,025051, capUS$0,50 inalterado. Não é conciliação de fatura nem afirmação sobre free tier. A fonte de preço é [Voyage](https://docs.voyageai.com/docs/pricing). Contagens/árvore/inventários continuam SQL autoritativo; vetores ajudam a encontrar candidatos, sem autorizar equivalência ou publicação.

[`root-label-result.json`](../../supabase/study-content/cgu-design-index-20261014/root-label-result.json) registra a nova raiz **CGU — Infraestrutura de TI**, head `56bdce06-d265-4b2a-a81d-24a9ca666e97`. Título de navegação isolado não muda learning shape:adoptions, contratos e bindings preservados. Reparenting/posição/id/topic binding continuam alterações de aprendizado e exigem validação de conteúdos afetados. Receipt `deterministic-owner-metadata`, `navigation-label-only-v1`, custo0 e0validation targets; não é revisão semântica Sol/Claude. Histórico e publicação anterior permanecem imutáveis.

## Pesquisa real com Appllama

O servidor configurado `Appllama` respondeu autenticado com OAuth e ferramentas reais. `list_my_boards` não retornou boards. Pesquisados Quizlet, Speak, Busuu e Gizmo; examinados fluxos Study Set/Flashcards, Speak Course, Course Path/Lesson Exercise e Quiz. Buscas keyword `study` e semantic de dashboard/prática/progresso percorreram3páginas cada. Ao todo94 telas únicas examinadas em8contact sheets, com inspeção ampliada e `get_screen` de4referências selecionadas. Saldo observado após a pesquisa:22créditos usados de1.500,1.478restantes. Não houve contratação de plano nem extração de credenciais.

| App/ref MCP | Padrão observado | Adaptação NoFluxo |
|---|---|---|
| Quizlet `546473125/oth_og5s2` | Título da coleção separado de modos de estudo, linhas com hierarquia clara | Título/contexto do percurso e linhas de navegação com ícone neutro, título e descrição |
| Speak `1286609883/oth_qa0y2` | Próxima ação destacada entre lições quietas | Entrada do simulado claramente destacada, ferramentas secundárias mais discretas |
| Busuu `379968583/oth_jq3o1` | Resultado com resumo seguido de revisão | Resumo de acertos/pontos/blocos separado da revisão das questões |
| Gizmo `1610516671/oth_80l6z` | Enunciado legível e seleção explícita em alternativas agrupadas | Superfície de leitura, marcador de seleção e contraste sem revelar correção antecipada |
| Busuu `379968583/oth_igxm2` | Capítulos e percurso escaneáveis | Cabeçalhos/contexto da árvore e espaçamento consistente entre seções |

Imagens da biblioteca ficam somente em `/private/tmp` para pesquisa; não são assets do app nem cópia da biblioteca no Git. As referências orientam hierarquia e controles. Cores, forma da marca, produto e conteúdo continuam NoFluxo; RPG permanece fase2.

## Implementação e critérios de review

`web_tokens.g.dart` continua gerado de20papéis semânticos do CSS existente, sem edições manuais. `theme.dart` mapeia selection/background/border também para tokens explícitos, com overrides dark de acessibilidade já existentes. Uma família de superfícies, superellipse16, hierarquia de texto nativo com maior line-height, ações com altura mínima52, sem tipografia baixada, gradientes, glass ou animações de entrada de listas.

`StudyIntro`, `StudyPanel` e `StudyTile` centralizam contexto, leitura e navegação. O tile deixa títulos/subtítulos expandir em largura pequena/texto grande. `AnswerChoice` expõe seleção semanticamente e mantém hit target do botão inteiro, inclusive fórmulas via IgnorePointer. Press feedback usa InkWell/controles nativos existentes e transições de rota da plataforma; não foram introduzidas animações customizadas que exijam um modo separado de redução de movimento.

O curso, árvore, tópico, prática, simulado, resumo de resultado e progresso ganharam hierarquia. A contagem de conteúdos dominados deriva do payload real; não há streak/percentual/recompensa inventado. Comentários, revisões e conta recebem os mesmos tokens/tipografia/superfícies. Confirmação de encerramento usa AlertDialog.adaptive/CupertinoDialogAction no iOS e ações Material no Android. Android declara predictive-back callback; stack/router/guards e fluxo de aprendizado não foram alterados.

## Verificação

Backend:202testes/22suítes, incluindo escopo do índice/revoked key/cache e edição de label versus reparenting, todos passaram. Flutter:71testes/analyzer0; captura33regressões, paridade de tokens3 e toolingKB26, todos passaram. [Evidência nativa/índice de arquivos](evidence-design-20261014/evidence.json). Testes novos exercitam labels longos/320px/200% em dark e light, escolha selecionável e navegação para o subject correto.

Simulador não comprova60FPS em aparelho físico ou escala produtiva. Conteúdo gerado/variado permanece revisão Sol local; qualidade pedagógica em uso real e Claude API são gates distintos. Estatísticas do piloto usam usuários sintéticos; não são adoção pública ou downloads das lojas.


### Aceite local concluído

Jornada completa de aprendizagem: iOS learning-r4 e Android learning-r6; teoria/MathJax,10questões com explicações, progresso, dark, texto grande, download/offline/ACK, trocaA→B→A, prática geral, diagnóstico e revisão. Escalas reais observadas no Flutter:iOS3,117647 e Android1,5; restauradas para light/1,0. Simulado integral170/5h, alteração/clear/finish/resultado/comentários/dispositivos: iOS full-r3 e Android full-r4. [Preview](evidence-design-20261014/preview.png), [motion iOS](evidence-design-20261014/ios-exam.mp4), [motion Android](evidence-design-20261014/android-learning.mp4).

As tentativas rejeitadas/supersedidas estão no JSON de evidência. O review corrigiu seeks de listas lazy, centragem dos taps sob barras fixas e cleanup dos ajustes de aparência/texto após interrupção, com3regressões novas no harness. Não foram aceitos resultados de teste interrompido ou alvo incorreto como jornada completa. O Pixel precisou de cold boots por indisponibilidade de serviços de sistema; a rodada final passou com GPUhost,3GiB/2cores, sem wipe. O CLI Flutter usou Git do sistema e fsmonitor desabilitado somente nos processos de teste, sem mudanças de configuração global.

Builds normais de lib/main.dart recompilados, instalados e abertos nos dois simuladores. [Auditoria](evidence-design-20261014/normal-build-audit.json):10valores privados conhecidos ausentes em657arquivos descompactados, incluindo credenciais sintéticas e chaves de provedores/editorial/service. Não é detector geral de segredos. Configuração QA temporária desta rodada removida depois dos testes. [Readback somente leitura](../../supabase/study-content/cgu-design-index-20261014/post-design-readback.json): head/título corretos,4.292ready/0pending,4.096adoptions preservadas e head original inalterado, sem chamada de provedor.
