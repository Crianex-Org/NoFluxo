# Pré-cálculo opcional — jornada e verificação de 19/10/2026

Cálculo 1 passa a oferecer uma preparação opcional antes de Funções. O contrato é explícito: `subject.context.optional_preparation` informa `unit_node_id` e `topic_revision_ids`; o learner só o projeta quando corresponde exatamente à subárvore do release servido. Não expõe o restante do contexto editorial. O novo pacote de curso informa quatro tópicos: álgebra/fatoração; equações/inequações/módulo; potências/radicais/logaritmos; trigonometria/geometria analítica. A unidade 1 e seus conteúdos não foram alterados por esta implementação de navegação.

O primeiro acesso por Estudar conteúdo oferece revisar, testar ou ir direto ao curso. Revisar abre a unidade pelo push existente; testar abre uma lista de diagnósticos por tópico e usa a sessão autenticada existente (`mode=diagnostic`, dez questões, ao menos oito acertos para Conhecido). A contagem exibida vem de `progress.known`, sem extrapolar uma sessão mista para toda a preparação. O curso continua acessível mesmo quando a meta do diagnóstico não é atingida.

Ir direto ao curso leva ao primeiro tópico fora da unidade opcional e grava uma preferência reversível por conta/aparelho. Não cria tentativas, aprendizado ou XP. O cartão permanece acessível para incluir a preparação novamente. O cartão de entrada rápida respeita essa escolha. O cabeçalho Simulado CGU agora aparece somente nos tipos de concurso publicados; não aparece em uma matéria universitária.

A mudança reutiliza `StudyPanel`, botões nativos, tokens e rotas existentes. A pesquisa visual já documentada em [DESIGN-APPLLAMA-20261014.md](DESIGN-APPLLAMA-20261014.md) orienta hierarquia e modos de estudo. Não há paleta, animação ou sistema de navegação paralelo.

## Evidências locais

- [Contato iOS](evidence-precalculo-20261019/ios-contact.png), [gravação iOS](evidence-precalculo-20261019/ios-journey.mov): iPhone 17/iOS 26.2; jornada aprovada em 35 segundos, vídeo de 33,1 segundos.
- [Contato Android](evidence-precalculo-20261019/android-contact.png), [gravação Android](evidence-precalculo-20261019/android-journey.mp4): Pixel 6 Pro/API 35; jornada aprovada em 37 segundos, vídeo de 32,8 segundos. O AVD existente iniciou com seu framebuffer1440×3120, sem a skin cosmética ausente e sem alterar sua configuração.
- [Inventário com hashes e limites](evidence-precalculo-20261019/verification.json): inclui as nove capturas por plataforma, contatos e vídeos.

As jornadas usam Auth/HTTP sintéticos e SQLite em memória. Verificam entrada opcional, diagnóstico do tópico exato, retorno com projeção Conhecido, pular para Funções, voltar, restaurar, tema escuro, fonte200% e rota de revisão. A tela de diagnóstico/conteúdo de destino é um stub de navegação: não é prova de grading real, de material novo publicado nem de qualidade pedagógica. As sessões reais continuam no fluxo existente, com explicação recebida após ACK.

Os testes Flutter de preparação cobrem também320px/200% nos dois temas, entrada rápida, preferências persistidas A→B→A, ausência de recompensas ao pular, tentativa de toque duplo e descarte de resposta antiga A→B→A. A projeção backend rejeita unidade ausente/assessável, lista parcial/estranha, IDs duplicados ou de tipo inválido. Resultado registrado:7 testes focados finais;20 testes backend aprovados e23 integrações opcionais de banco não executadas; TypeScript e analyzer limpos. A suíte Flutter completa passou226 testes antes das duas regressões extras da revisão independente.

Uma revisão independente por `calculo_api_budget` inspecionou os contratos e os sete testes focados finais, sem achados bloqueantes remanescentes. A jornada iOS foi reexecutada sobre a fonte final após as correções, aprovada em31 segundos.

A inspeção nativa corrigiu um defeito real: a rolagem automática até o tópico sugerido escondia as escolhas de preparação. Agora essa entrada permanece no topo. A revisão independente também motivou guard de toque duplo e isolamento por epoch no carregamento de progresso. Capturas revisadas nos dois temas e fontes grandes; gravações amostradas em2fps e transição de diagnóstico iOS inspecionada em60fps. Não é medição de desempenho em dispositivo físico.

Nenhuma chamada paga, credencial privada, escrita em produção, commit, push ou deploy foi feita nesta fatia de navegação. O restante do material e sua revisão/importação pertencem ao pacote de curso coordenado separadamente.
