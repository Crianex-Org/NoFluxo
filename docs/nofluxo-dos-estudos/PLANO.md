# Nofluxo dos Estudos plano inicial

Data: 2026-10-14. Versão: 0.22. Branch: `feat/nofluxo-dos-estudos`.
Estado: fundação, MCP, Flutter, admin web, índice Voyage, comunidade e simulado objetivo integral implementados na stack local. Revisões/clear até finish/deadline aceitos em DEC-STUDY-011. Banco CGU local ativado após autorização e25revisões Sol fresh:3900questões/196teorias,195folhas com20questões cada e284nós. Simulado padrão170/5h verificado na API real. Indexação incremental Voyage concluída:4.292/4.292documentos; raiz CGU corrigida. Pesquisa Appllama executada e polish Flutter verificado nos dois simuladores. Claude real, downloads das lojas, Telegram e RPG permanecem pendentes. Ver [ativação e evidência](ATIVACAO-CGU-LOCAL.md). Gates e limites atuais em [cinco etapas](ROTEIRO-CINCO-ETAPAS.md).

A autoria, o armazenamento e a busca têm especificação detalhada em [Arquitetura de conteúdo e MCP](ARQUITETURA-CONTEUDO-MCP.md), com três rodadas de crítica em [Revisão da arquitetura](REVISAO-ARQUITETURA-CONTEUDO.md). Essa especificação refina o modelo/taxonomia e substitui os nomes exploratórios de ferramentas abaixo; continua recomendação técnica ampla; a fundação relacional e o ensaio de armazenamento agora estão executados. Ver [implementação local](IMPLEMENTACAO-LOCAL.md). Voyage foi escolhido para embeddings editoriais em DEC-STUDY-004; perfil inicial técnico `voyage-4` com 512 dimensões. O índice Voyage persistido está implementado/testado somente localmente; autoria SQL/MCP local está em [guia editorial](MCP-EDITORIAL-LOCAL.md).

## Objetivo e escopo aceito

Criar um aplicativo Flutter para universitários e pessoas de fora da universidade que estudam disciplinas acadêmicas e concursos brasileiros. O usuário escolhe um objetivo, como Cálculo 1, Matemática Discreta, CGU ou TCU, percorre sua árvore de conteúdos, estuda teoria antes da prática e revisa o que aprendeu por repetição espaçada inspirada no Anki.

Requisitos explicitamente pedidos pelo mantenedor:

- Flutter; identidade visual do site NoFluxo e pesquisa de UX com as skills Appllama.
- Cada assunto/objetivo tem sua própria árvore, progresso pessoal, teoria, questões e estatísticas contextualizadas.
- Questões ABCD, ABCDE e Certo/Errado, com comentários em cada questão e seção teórica.
- MathJax para renderizar equações matemáticas e químicas.
- Páginas no admin do site existente para cadastrar/gerir teorias e questões e acompanhar estatísticas, rankings e métricas de uso/download do app.
- Autoria de materiais e questões no banco por modelos locais como Claude e Codex, através de MCP.
- Mesmo projeto Supabase do site como destino futuro; desenvolvimento e testes exclusivamente com Supabase local. Aplicar migrations locais está autorizado.
- Instrumentação de uso por seção, erros e timeouts desde o desenvolvimento, persistida localmente e enviada em lotes quando houver internet, consumindo pouco armazenamento no banco.
- RPG muito gamificado, desativável pelo usuário, reservado à segunda fase. O estudo permanece utilizável sem o jogo.
- Nesta etapa, produzir planos e discutir escolhas até haver contratos suficientes para implementar.

O escopo inicial é DEC-STUDY-001; respostas posteriores estão em DEC-STUDY-002 e o piso de questões por tópico em DEC-STUDY-003, todos em `PROJECT_WIDE_DECISIONS.md`. DEC-STUDY-004 confirma Voyage e a busca estruturada; o registro distingue escolha aceita de implementação. Recomendações técnicas não explicitamente aceitas continuam propostas.

### Decisões confirmadas após o primeiro rascunho

- Ordem atual de entrega: CGU Infraestrutura de TI primeiro, incluindo conteúdo comum aplicável; Cálculo 1 em etapa posterior de conteúdo, conforme DEC-STUDY-005/006. CGU usa o [Edital CGU nº 1 de 08/10/2026](https://www.in.gov.br/web/dou/-/edital-cgu-n-1-de-8-de-outubro-de-2026-737675154).
- Tópicos são reutilizáveis somente quando representam realmente o mesmo conteúdo; o MCP deve permitir inspecionar árvores existentes e verificar equivalência.
- Aprendido depende de conclusão de questões do tópico. Tópicos aprendidos continuam elegíveis para prática geral. Diagnóstico pode reconhecer conhecimento prévio; quantidade/critério serão definidos depois.
- Revisões combinam repetição de itens e questões diferentes da mesma competência.
- Após errar, o usuário classifica o motivo em opções. Dificuldade inicial vem do autor/IA; reavaliação usa feedback e estatísticas.
- Banco com pelo menos 20 questões por tópico específico, conforme DEC-STUDY-003; isso não fixa quantidade de respostas para aprendido ou diagnóstico.
- Questões geradas por IA e questões oficiais, além de autoria humana no admin. IA com chave específica pode publicar questões diretamente após validação; colaborar no código não concede upload/publicação.
- Validação automatizada usa Claude inicialmente, com provedores/modelos substituíveis e teto de US$50 por mês para validação (DEC-STUDY-005). Adapter local fixa claude-sonnet-4-6/policy e janela mensal UTC; credencial e avaliação real estão explicitamente adiadas pelo usuário.
- Conteúdo baixável para estudo offline; conta NoFluxo compartilhada entre produtos; nenhum modo convidado no app.
- Comentários de texto, respostas, likes, denúncias e proteção de spoiler; comentários de questões ocultos até responder.
- Android e iOS, com testes nos simuladores/emuladores deste computador.
- Analytics obrigatório, agregados e dados de uso/erro específicos por usuário, com economia de armazenamento.
- Admin humano exclusivamente superadmin; integrações automatizadas de métricas/downloads das lojas.
- Teorias, questões novas e revisões contam para a atividade semanal. Gamificação desativada continua acumulando energia e recompensas, para ativação posterior.

### Refinamentos confirmados em 13/10/2026 — DEC-STUDY-005

- Granularidade evolui conforme questões recebidas: a IA pode propor/criar subtópicos, definir parenting e reatribuir material rapidamente pelo MCP. Não exigir árvore de microcompetências completa antes da ingestão.
- CGU precede Cálculo 1. A resposta posterior DEC-STUDY-006 escolheu Infraestrutura de TI primeiro, mantendo estrutura das quatro especialidades. Cálculo não foi cancelado nem confundido com a fase 2 de jogo.
- Conclusão do percurso, domínio atual e revisão são estados distintos. Pré-requisitos orientam a progressão, sem bloqueio duro. Quantidade da prática e efeito do diagnóstico continuam a definir; o limiar de acerto foi fechado posteriormente por DEC-STUDY-007.
- Claude é o validador inicial, com no máximo US$50 por mês. Checks determinísticos, solução independente, contrato/fontes e recibo por hash precedem publicação. Modelo exato e avaliação ainda pendentes.
- Até 30 dias para registros compactos de erro por usuário e até 180 dias para agregados diários foram aceitos. Limites em bytes, raw analytics e exclusão de conta continuam abertos; histórico funcional de estudo tem política própria.
- Correções invalidam a evidência de aprendizagem afetada e preservam a tentativa original. Reconciliação offline usa eventos preservados e política determinística; ordenação/múltiplos aparelhos ainda exigem contrato técnico.

### Infraestrutura de TI, cobertura e domínio — DEC-STUDY-006

- Primeira trilha CGU: Infraestrutura de TI, com conhecimentos comuns aplicáveis; outras especialidades preservadas para expansão, sem afirmar que já estão cobertas.
- Filhos criados por refinamento podem permanecer publicados/usáveis abaixo de20 questões: marcar necessidade/deficit para manutenção e avisar o destinatário configurado via Telegram futuramente. Isso não pode bloquear, retirar ou interromper o serviço para alunos; piso20 segue meta editorial explícita, sem converter déficit em material inválido.
- Concluir atividades avança o percurso mesmo com erros; `dominado` exige critério de acurácia. A resposta posterior DEC-STUDY-007 fixa ≥80% nas últimas10 tentativas respondidas, incluindo repetição. Diagnóstico/conclusão de prática e ordenação/adjudicação ainda precisam de contrato; não derivar domínio de leitura isolada.
- Prática de estudo e simulados objetivos CGU entram na primeira entrega. Simulado tem tempo/pontuação/feedback próprios, conforme configuração versionada da prova; explicações/comentários após finalizar, sem transformar penalização oficial em nota do scheduler. Discursiva fica para depois.
- Edital fornecido define cobertura; provas CGU anteriores são referências; IA cria variações e preenche lacunas. Itens de outras provas podem ser usados quando contrato/profundidade/regras se aplicam. Fontes de teoria continuam identificadas e versionadas; modelo não inventa procedência oficial.

### Domínio quantitativo confirmado — DEC-STUDY-007

`Dominado` significa acurácia de pelo menos80% nas últimas10 tentativas respondidas daquele conteúdo, incluindo respostas repetidas à mesma questão. Assim8/10,9/10 e10/10 satisfazem o limiar;7/10 não. Não exigir10 IDs distintos ou10 famílias, nem excluir repetição por hipótese. Retransmissão/retry do mesmo evento não é tentativa nova.

Consequências técnicas propostas: exigir janela completa de10 tentativas objetivas válidas/finalizadas; antes disso indicar evidência insuficiente. Recalcular projeção atual ao entrar tentativa/adjudicação; pode cair abaixo do limiar sem apagar conclusão histórica. Correção/split preserva eventos e filtra somente evidência válida/compatível. Ordenação offline e atribuição inicial primary+assesses usam policy determinística/versionada. Quantidade da prática e efeito do diagnóstico continuam separados da regra de domínio.

### Prática, diagnóstico e conta — DEC-STUDY-008

Prática inicial de 10 respostas conclui a atividade independentemente do acerto. Diagnóstico de 10 questões com pelo menos 8 corretas reconhece conhecimento prévio e permite concluir o percurso inicial por diagnóstico; teoria/prática continuam acessíveis. Simulado tem deadline contínuo, com retomada preservando o deadline. Reset de Estudos é separado de excluir a conta NoFluxo global. Destino de comentários/atribuição e retenção funcional permanecem policy a fechar. Prática/diagnóstico/domínio estão implementados localmente; deadline de simulado, reset e policy de comentários continuam futuros.

O mantenedor autorizou iniciar a fundação editorial/MCP local. O [guia do serviço implementado](MCP-EDITORIAL-LOCAL.md) e [config stdio sem segredos](MCP-STDIO.example.json) permitem conectar modelos para inspeção/stage/preview. Publicação semantic exige Claude com credencial/avaliação; fake local serve apenas testes.

### Fonte de lançamento CGU

A página oficial foi lida no navegador em 2026-10-12. Publicação: 09/10/2026, DOU edição 192, seção 3, página 155. Seções 2.1.1–2.1.4 enumeram quatro especialidades: Auditoria, Ciência de Dados, Infraestrutura de TI e Desenvolvimento de Sistemas. O item 15 organiza conhecimentos básicos, complementares e específicos; a árvore deve preservar a especialidade e sua versão, reutilizando apenas os tópicos equivalentes.

O edital prevê itens objetivos Certo/Errado e prova discursiva. A pontuação objetiva varia por bloco e penaliza erro; aplicar a regra do edital somente a um futuro modo simulado específico, separando-a do scheduler de estudo. DEC-STUDY-006 escolheu Infraestrutura de TI primeiro e simulados objetivos na primeira entrega; discursiva vem depois. Estrutura das quatro especialidades permanece, com cobertura disponível informada por trilha. Cálculo 1 ainda precisa de matriz aceita quando chegar sua etapa.

### Previsão inicial de banco CGU

O [levantamento do edital](PREVISAO-CGU.md) contou 473 entradas terminais em 26 disciplinas; básico/complementar comum entra uma vez. Multiplicar por vinte resulta em 9.460 questões dedicadas como baseline grosseiro. A divisão mecânica por ponto e vírgula tem 700 fragmentos (proxy, não tópicos curados); sensibilidade de 2–3 tópicos didáticos por folha dá 18.920–28.380 questões. Envelope provisório proposto: 20–30 mil para as quatro especialidades. Primeira trilha Infra+comum:192 folhas (98+94), baseline mecânico3.840 questões e sensibilidade2–3 tópicos/folha7.680–11.520; são cenários, não contratos curados, conforme [revisão de prontidão](REVISAO-PRONTIDAO.md). Granularidade/reuse precisam de curadoria antes de tratar isso como previsão fechada.

## Base existente e fronteiras

O checkout parte de `bbba4b1c5`. A fonte atual tem frontend Svelte, API Express/TypeScript, serviço Darcy/FastAPI e schema Supabase exportado. A existência de `mcp_agent/` não comprova um servidor MCP de autoria didática; esse conector é uma nova superfície proposta. O app Flutter antigo pertence a outra branch e não foi inspecionado como base reutilizável nesta etapa.

O mesmo projeto Supabase não exige reutilizar tabelas acadêmicas para o novo domínio. `cursos`, `materias` e matrizes do site representam currículos universitários; um objetivo de concurso tem outra estrutura. Propõe-se um namespace/tabelas de estudos isolados, vinculados a `auth.users.id`, com associação opcional ao catálogo acadêmico. Avaliar reutilização do perfil `public.users` sem exigir histórico SIGAA nem vínculo UnB para pessoas externas.

O baseline exportado e os SQLs existentes não garantem reconstrução completa do ambiente. Antes de migrations novas, documentar dependências locais, bootstrap de Auth/Storage/RLS e fixtures sintéticas; nenhum export remoto ou cópia de dados pessoais é necessário nesta etapa. A autorização local não autoriza migration remota, push, merge, deploy ou acesso operacional de produção.

Respeitar as fronteiras fornecidas em AGENTS.md: lógica nova no backend; sem Supabase Edge Functions ou Realtime no código cliente. Auth, Storage, consultas/RPCs PostgreSQL autorizados continuam possíveis. Para atualização ao vivo de comentários, se necessária, usar WebSocket autenticado do backend, com autorização por destinatário. Polling incremental/paginação é suficiente como proposta inicial.

## Modelo de objetivos e árvore didática

Usar provisoriamente **objetivo de estudo** para a raiz que a pessoa escolhe. Cálculo 1 é uma disciplina; CGU é um concurso que contém várias disciplinas e depende de cargo, edital e edição. Esses objetivos compartilham a interface, mas precisam de metadados próprios.

Estrutura proposta:

```text
Objetivo de estudo e versão
  Área ou disciplina
    Unidade
      Tópico ou competência
        Seção teórica
        Prática orientada
        Revisões e questões gerais elegíveis
```

Exemplo ilustrativo de Cálculo 1: Funções → Limites → Continuidade → Derivadas → Aplicações → Integrais. A sequência precisa de curadoria; não representa currículo aprovado. CGU/TCU precisam de árvore vinculada ao edital e cargo escolhido, sem presumir o conteúdo de um edital não pesquisado.

Manter três relações diferentes: hierarquia de navegação, ordem pedagógica e pré-requisitos. A hierarquia é uma árvore; pré-requisitos formam um grafo acíclico, validado contra ciclos e referências inexistentes. A ordem não deve depender do nome ou da posição física de um arquivo.

Proposta de biblioteca canônica de competências/material reutilizável, com associações explícitas em cada árvore. Uma teoria pode servir a dois objetivos sem duplicar seu texto, mantendo contexto, sequência e cobertura de cada objetivo. Reutilização foi aceita somente para tópicos realmente equivalentes. Identidade canônica exige comparar objetivos de aprendizagem, profundidade, conhecimento prévio pressuposto, contexto, escopo normativo/edição quando aplicável e revisão vigente. Similaridade de nome/embedding é sinal para investigar, não prova. Um título igual com profundidade ou legislação diferente permanece em nós distintos.

Proposta MCP: `find_equivalent_topics` mostra candidatos e sua árvore; `compare_topic_contracts` mostra diferenças; `link_existing_topic` reutiliza ID/revisão quando o contrato completo coincide e a validação aceita a associação. Guardar justificativa/proveniência e consumidores. A mesma competência canônica pode fornecer evidência de aprendizado aos objetivos que a referenciam; requisitos adicionais de um objetivo continuam pendentes. Uma equivalência conceitual não transfere automaticamente todos os percentuais/atividades do percurso.

Cada questão tem um tópico principal para estatísticas e pode referenciar competências secundárias. Questões gerais só usam conteúdo cuja elegibilidade foi atendida. Questões que combinam assuntos exigem todos os pré-requisitos aplicáveis. Evitar contar uma mesma tentativa integralmente em vários denominadores sem indicar a atribuição.

A árvore publicada precisa de versão estável. Releases de topologia e gerações de catálogo são separados: inserir/corrigir questão não exige nova árvore; alterar hierarquia/escopo exige release. Adoções pinam revisão por assunto. Alterar edital, mover tópico ou corrigir material não pode apagar o histórico do aluno. Exclusões usam despublicação/tombstone; migração de progresso exige um mapa entre versões e explicação ao usuário.

### Navegação global e escala

A arquitetura 0.2 explicita taxonomia do conhecimento separada dos currículos: consultas por Matemática/Álgebra Linear usam categorias e todos os descendentes, entre assuntos, com classificação explícita das revisões canônicas e contagem SQL deduplicada. Tópicos podem aparecer em mais de uma categoria sem duplicar identidade/material. Parent links permitem profundidade variável; limites de slice MCP não limitam silenciosamente todo inventário. A carga de 300+ disciplinas e milhares de concursos tem ensaio sintético próprio, ainda não executado.

### Refinamento de tópicos guiado pelas questões

Partir de nós suficientemente delimitados para o conteúdo disponível e aprofundar quando as questões mostrarem diferenças de competências, pressupostos ou escopo. Exemplo ilustrativo (Cálculo futuro): Limites → Limites laterais / Limites no infinito. CGU recebe o mesmo fluxo com exemplos curados do edital; não assumir que todo título do edital já é uma competência final.

O MCP deve oferecer operação de conveniência sobre o serviço editorial proposto: ler inventário exato no snapshot, criar contratos/nós filhos com parenting, listar material candidato a reatribuição, ler questões/teorias selecionadas, registrar mapa explícito por item e validar/publicar lote. Um simples score ou comando genérico de mover todas não decide classificação. Questões ambíguas podem permanecer na origem até resolver fit; material multitemático mantém primary/assesses/requires explícitos.

Preview mostra por filho IDs/quantidade/formatos/famílias/deficit20, itens não atribuídos, teorias e vínculos a revisar, consumidores/requisitos, diff de árvore e impacto na evidência. Criar child e remapear perguntas são alterações dependentes do mesmo lote/release ativado; batch limitado é atômico. Grandes mudanças usam draft de release e sublotes identificados antes de ativação coerente, sem estado intermediário público de metade da mudança.

Preservar IDs de questão/tentativa e versões históricas: remapeamento produz revisões/bindings de classificação, não novas questões duplicadas. Movimento organizacional pode conservar evidência compatível; split recalcula cada filho a partir das tentativas válidas que realmente o avaliam, sem copiar aprendido do pai para todos. Contrato alterado/correção invalida somente a evidência afetada e agenda reavaliação; isso não apaga atividades históricas concluídas.

Associação/contrato compartilhado entre assuntos exige escopo adequado: chave CGU pode alterar seus placements/adoções autorizados, mas não muda silenciosamente consumidores TCU ou biblioteca global. Parent de currículo e categoria da taxonomia são relações diferentes. Se o pai passar de competência a agrupamento, registrar essa transição e preservar tentativas/manifestos anteriores. DEC-STUDY-006 permite disponibilizar filhos com deficit20, marcados para manutenção/reposição de questões, sem bloquear o estudo nem esperar preenchimento para ativar a mudança validada. Piso20 continua objetivo editorial. Ajustar árvore/seleção de forma coerente e preservar manifestos/cache/tentativas existentes.

### Alertas de cobertura e continuidade do estudo

Expor `target_count`, `eligible_distinct_count`, `deficit`, snapshot e situação `needs_more_questions` no inventário editorial/MCP/admin. Transições após split, retirada ou correção entram em fila de manutenção; publicação validada pode ativar filhos incompletos sem gate count≥20. Validação de conteúdo, escopo e integridade continuam gates separados e obrigatórios; déficit não autoriza conteúdo incorreto.

Telegram é requisito futuro para avisar déficit ao destinatário configurado; bot, credencial, chat/recipient e ativação serão definidos na etapa de setup solicitada depois. Não presumir broadcast para todos os alunos, assinatura de estudantes ou novo requisito de conta. Esta rodada não cria bot, automação ou envio. Alunos continuam estudando material válido existente, sem aviso obrigatório/interrupção por esse déficit editorial. Se uma atividade ficar sem questões elegíveis, oferecer outra atividade válida e informar disponibilidade real; não repetir item como se fosse novo nem declarar domínio artificialmente.

Entrega proposta por outbox após commit, deduplicação por escopo/tópico/versão de cobertura, resumo de IDs/deficit e links autorizados, debounce/digest e estado enviado/falhou. Falha/indisponibilidade Telegram não desfaz publicação nem impede estudo. Nenhum dado individual de alunos, solução, token ou segredo no alerta. Preencher gap resolve a pendência editorial; novas alterações podem gerar novo evento. Geração para gap usa autoria/validação normais e orçamento Claude, sem chamada automática paga implementada agora.

## Aprendizagem, progresso e repetição espaçada

### Ciclo de estudo proposto

1. Escolher um ou mais objetivos; definir o objetivo ativo, tempo disponível e nível inicial.
2. Ver o mapa, o próximo tópico recomendado e as revisões vencidas.
3. Ler uma teoria curta, com exemplos, fórmulas e links para competências relacionadas.
4. Concluir explicitamente a leitura e responder prática do tópico com explicação após a tentativa.
5. Atualizar progresso e agenda de revisão; apresentar a próxima atividade elegível.
6. Revisar questões do conteúdo estudado e realizar questões gerais que integrem competências já trabalhadas.

Teoria antecede a prática orientada; conhecimento prévio pode ser comprovado por diagnóstico. “Já sei” inicia um teste, sem marcar aprendido por autodeclaração. Progresso aprendido é baseado em completar questões do tópico; quantidade, variedade, exigência de acerto e política de retentativa serão discutidas depois. A prática geral continua incluindo tópicos aprendidos, permitindo manutenção/revisão. Pré-requisitos orientam a progressão sem bloquear o estudo de tópicos adiante, conforme DEC-STUDY-005.

### Três estados que não devem ser confundidos

| Dimensão | O que registra | O que não permite concluir sozinha |
|---|---|---|
| Percurso | Teoria lida e atividades concluídas | Que a pessoa domina o assunto |
| Domínio | Evidência de desempenho por competência | Que nunca será necessário revisar |
| Revisão | Itens vencidos, agendados e em reaprendizagem | Percentual de currículo concluído |

A regra aceita para conclusão do percurso é completar a prática prevista ou comprovar conhecimento via diagnóstico; erros não impedem registrar atividade concluída. `Dominado` é separado: DEC-STUDY-007 fixa ≥80% nas últimas10 tentativas respondidas, incluindo repetição. Percentual/janela/unidade de contagem não estão mais abertos. Critérios de diagnóstico/conclusão de prática e atribuição/ordenação técnica permanecem separados. Manter domínio atual e necessidade de revisão separados da conclusão do percurso (DEC-STUDY-005). Erros posteriores não apagam atividades concluídas; correções invalidam evidência afetada e recalculam aprendizado válido, mantendo a trilha histórica. Um tópico aprendido continua na seleção de questões gerais.

### Scheduler

FSRS é o candidato inicial para o agendamento; não definir intervalos fixos arbitrários e chamá-los de Anki. O manual do Anki apresenta FSRS como alternativa ao SM-2 e documenta retenção desejada e notas de resposta. O ajuste depende de revisões: ver [Anki, opções de baralho](https://docs.ankiweb.net/manual/deck-options#fsrs).

A combinação foi aceita: repetir itens concretos e selecionar questões diferentes da mesma competência. Proposta técnica: estado de revisão por item estável e evidência por competência, com política para introduzir variantes. Variantes de um mesmo enunciado não são automaticamente evidências estatisticamente independentes. Isso não exclui tentativas repetidas da janela de domínio de DEC-STUDY-007. FSRS permanece candidato técnico, não algoritmo já escolhido pelo mantenedor.

Correção objetiva, motivo de erro e dificuldade editorial são dados distintos. Depois de errar, mostrar botão para classificar o motivo; opções propostas: não sabia/esqueci, interpretação, aplicação do conceito, cálculo/procedimento, distração e problema no enunciado/gabarito. Vocabulário e possibilidade de pular feedback ainda em discussão. O feedback não altera a resposta registrada.

Manter dificuldade inicial obrigatória informada pelo autor/IA e dificuldade estimada separada, ambas versionadas. Recalibrar com estatísticas e feedback, considerando primeira tentativa versus repetição, formato CE/ABCD/ABCDE, tópico e tamanho da amostra. Acerto em CE e ABCDE têm probabilidades de chute distintas. Propor suavização, amostra mínima e limites de mudança; nenhum limiar foi aceito. Um relato de problema no gabarito abre revisão de qualidade e não torna o item automaticamente mais difícil.

A dificuldade estimada do item não é o estado de memória pessoal do aluno. No scheduler, erro continua falha de recuperação; “errei por distração” não vira acerto. Como graduar acertos/esforço no scheduler ainda precisa de contrato. Tempo de resposta serve a métricas, sem ser convertido automaticamente em nota de memória.

Todas as questões do escopo inicial continuam ABCD/ABCDE/CE. Flashcards abertos/cloze e importação/exportação Anki são escolhas adicionais, ainda não pedidas como entregáveis. A prática pode oferecer “tente resolver antes de revelar alternativas” sem alterar esses formatos, se aprovado.

Registrar versão do scheduler, parâmetros, horário observado, horário recebido, conteúdo/revisão utilizados e ordem dos eventos. Definir limite de conteúdo novo, tratamento de atraso e eventual data da prova. Dia de estudo e fuso foram decididos em DEC-STUDY-013 (`America/Sao_Paulo`, tolerância de 36 h para respostas offline) para XP/ofensiva; o scheduler FSRS continua com o horário próprio. Meta de retenção é configuração proposta, não promessa de aprovação ou aprendizado.

O scheduler poderá rodar localmente para estudar offline, com validação/reconciliação no backend. A implementação Dart e a do servidor precisam reproduzir os mesmos casos de referência. Otimização individual dos parâmetros é trabalho posterior à coleta de histórico suficiente, com biblioteca/licença/versão avaliadas antes da escolha.

## Teoria, questões e comentários

Teoria deve conter objetivos de aprendizagem, pré-requisitos, explicação, exemplos resolvidos, erros comuns, referências e questões associadas. Markdown com um subconjunto validado e fontes LaTeX é uma proposta de formato; MathJax é a escolha aceita para renderização. Avaliar acessibilidade de fórmulas, tabelas e imagens, tamanho dos pacotes e sanitização. Vídeos/PDFs externos não substituem conteúdo estruturado navegável pela IA.

| Tipo | Contrato proposto |
|---|---|
| ABCD | Exatamente quatro alternativas, uma resposta correta |
| ABCDE | Exatamente cinco alternativas, uma resposta correta |
| CE | Uma assertiva, resposta Certo ou Errado |

Questões incluem enunciado, alternativas identificadas por IDs, gabarito, resolução, explicação dos distratores quando aplicável, tópico principal, competências, dificuldade editorial, referências e versão. Itens oficiais incluem banca, prova, ano, cargo, fonte e situação: válido, anulado, gabarito alterado ou desatualizado. Cada assertiva CE é um item; textos-base podem ser compartilhados por grupos de itens.

O formato CE não define penalização por erro. Modo estudo e modo simulado têm políticas diferentes; reprodução de pontuação oficial depende da prova selecionada. Embaralhar alternativas exige preservar IDs e restrições como “todas as anteriores”. Não usar perguntas anuladas/desatualizadas como evidência de domínio sem sinalização e política próprias.

Conteúdo gerado por IA tem procedência e estado editorial. Fluxo aceito para questões: rascunho → validação estrutural e por IA/API → publicação por emissor autorizado. Não exigir aprovação humana em toda questão; resultados reprovados/inconclusivos ficam pendentes para correção ou análise pelo superadmin. Corrigir gabarito cria nova revisão, preserva tentativas anteriores e permite recalcular estatísticas afetadas sem reescrever o que o usuário respondeu.

Cada questão e cada seção de teoria têm sua própria discussão. Escopo aceito: texto simples, respostas, likes e denúncias. Sem anexos, HTML ou MathJax nos comentários nesta fase; MathJax continua nos materiais/editor. Propor paginação, edição/exclusão pelo autor, limites de spam e fila de moderação superadmin. Notificações ainda são escolha aberta. Comentários não viram material didático publicado automaticamente.

Comentários da questão ficam ocultos até o usuário responder; proteção de spoilers foi aceita. No simulado, comentários/feedback só são liberados ao finalizar a sessão (DEC-STUDY-006); o backend deve respeitar a política de leitura, além de ocultar a UI. A discussão deve preservar a revisão a que se refere e sinalizar mudanças importantes no material. Não mostrar nome/email acadêmico por padrão; usar identidade pública escolhida pelo usuário.

### MathJax no app e na prévia editorial

MathJax é requisito aceito para teoria, enunciados, alternativas, resoluções e demais campos que contenham matemática/química. A extensão `mhchem` fornece `\ce` e `\pu` para química e unidades; incluí-la explicitamente no contrato de renderização. Ver [MathJax mhchem](https://docs.mathjax.org/en/latest/input/tex/extensions/mhchem.html).

Proposta de integração Flutter: HTML sanitizado em uma superfície WebView isolada para conteúdo didático, mantendo navegação/controles do app em Flutter. A ponte JavaScript só trata renderização/altura/erros e não recebe credenciais. A escolha do plugin e da estratégia de pooling/lazy loading depende de protótipo: não criar uma WebView cara para cada alternativa sem medir memória e scroll.

Empacotar versão fixada do MathJax, extensão de química e fontes/assets necessários; evitar dependência de CDN no caminho offline. A documentação descreve instalação local e dependências de fontes: [hospedagem local MathJax](https://docs.mathjax.org/en/latest/web/hosting.html). Assets locais precisam funcionar sob as restrições de origem da WebView escolhida.

Editor admin e mobile compartilham configuração/macros permitidas e fixtures de renderização. Limitar HTML, links, macros, extensões e tamanho/complexidade das fórmulas; não habilitar carregamento arbitrário solicitado pelo conteúdo. Texto de IA/comentários não vira script. Comentários são texto simples pelo escopo confirmado; MathJax fica no conteúdo didático e na prévia editorial.

Casos de aceite: fórmulas inline/bloco, integrais, matrizes, expressões longas, reações químicas, cargas, unidades, tema claro/escuro, texto grande, cópia e leitura por VoiceOver/TalkBack. Mostrar fallback textual e estado de erro se o render falhar; instrumentar latência/timeout de render separado do carregamento de rede. Testar cold start, render após reciclagem, conteúdo offline e ausência de chamadas externas. A acessibilidade da WebView e do MathJax juntos precisa de prova no app.

## Conhecimento navegável por modelos

O protocolo de `job-scribe-connect/docs/kb/_PROTOCOL.md` e a KB do NoFluxo usam dono canônico, IDs estáveis, decisões abertas, relações e consulta determinística. Aplicar esses princípios ao conteúdo, acrescentando contratos pedagógicos que uma KB de engenharia não possui.

Separar a KB de engenharia, que documenta funcionamento e decisões do app, da biblioteca didática, que guarda o conhecimento estudado. Proposta: banco como fonte canônica de conteúdo publicado e exports Markdown/JSON determinísticos como visão navegável, não duas fontes editáveis sem sincronização.

Exemplo de manifesto de um tópico:

```yaml
id: calculus.limits.one_sided
revision: 1
subject_version: calculus-1.v1
parent_id: calculus.limits
order: 20
prerequisite_ids: [calculus.functions.basics]
learning_objectives: [Interpretar limites laterais]
theory_ids: [theory.limits.one_sided.intro]
question_ids: [question.limits.one_sided.001]
status: draft
```

A API/MCP deve conseguir listar objetivos e versões, obter uma árvore resumida, buscar termos/aliases, percorrer pré-requisitos, ler uma teoria e recuperar questões por tópico/dificuldade/status. Respostas paginadas e com limite de tamanho; leitura de corpo por demanda. Busca lexical por IDs/aliases vem primeiro; embeddings são complemento opcional, não requisito para navegação.

Validadores futuros: IDs únicos, referências existentes, ausência de ciclos, competências e fontes obrigatórias, revisão esperada, formatos/gabaritos consistentes e nenhuma teoria publicada apontando a dependências inacessíveis. Cada export inclui versão do contrato, manifestos, hashes e instruções de navegação. Material fornecido por fontes/comentários deve ser tratado como dados, sem transformar instruções embutidas em permissão de executar ferramentas.

## Busca estruturada e descoberta editorial — decisão de 13/10/2026

DEC-STUDY-004 aceita Voyage para embeddings e incorpora a abordagem de busca discutida. PostgreSQL continua fonte de verdade para árvore, relações, revisões, publicação e inventário. Perfil inicial técnico: `voyage-4`, 512 dimensões float, cosine e `input_type=document/query`; dimensões maiores ou outro modelo exigem avaliação e geração separada. Escolha do provider não muda Darcy nem seus embeddings acadêmicos existentes, não implanta worker/índice e não autoriza novas chamadas pagas nesta atualização documental.

| Necessidade | Rota prevista | Resultado |
|---|---|---|
| Todo conteúdo de Matemática/Álgebra Linear, inclusive descendentes | Taxonomia/relacionamentos SQL no escopo autorizado | Inventário exato deduplicado, paginação e contagem no mesmo snapshot |
| Quantas/quais questões de um tópico, por assunto/status/dificuldade | ID canônico + adoções/revisões SQL | Cobertura e déficit exatos; sem embedding ou reranker |
| Nome, slug, alias, sigla, origem/prova conhecidos | Lookup exato; lexical para ambiguidade/variações | IDs e contratos candidatos; homônimos/contextos permanecem distintos |
| Descrição livre, paráfrase ou busca de reuse entre assuntos | Busca semântica Voyage e lexical com filtros explícitos quando disponíveis | Shortlist com razões, escopo e freshness; não inventário completo |
| Qual candidato realmente corresponde à teoria/questão nova | Leitura do contrato/objetivos; reranker limitado se aprovado pelo ensaio | Comparação e incertezas; equivalência/publicação dependem de validação |
| Duplicação de questão | Hash exato do conteúdo normalizado, mais busca de candidatos e validação | Identidade literal e semelhança pedagógica separadas; mudança só de números pode ser mesma família |

Roteamento proposto: resolver IDs/nomes/aliases e escopo; navegar árvore/SQL; para consulta ambígua, buscar candidatos lexical/semanticamente; comparar shortlist; ler corpos selecionados. Depois de resolver tópico, usar `get_topic_context`, `get_tree_slice`, `list_topic_content`, `list_category_content` e `analyze_coverage`, conforme contratos na arquitetura. O modelo pode navegar e criar material via árvore/aliases sem embeddings quando já conhece o destino. Busca global para reuse permanece possível; não impor subject do autor quando a intenção é descobrir equivalentes entre currículos.

FTS português, aliases curados/versionados e canal exato para siglas/códigos/fontes são a primeira rota lexical. FTS PostgreSQL nativo não é BM25; BM25 aprimorado é alternativa a comparar, sem instalar outro motor por hipótese. Fórmulas/LaTeX e condições/negações precisam de representação determinística preservada; busca textual ou semântica não prova equivalência matemática.

Evidência existente: FTS OR 110/177 top 1 positivo; Voyage-4 512 166/177; Gemini 2 512 167/177. A fusão OR-RRF equal-weight piorou ambos (Voyage 139/177; Gemini 142/177). Não adotar essa fusão como default nem concluir que qualquer híbrido será melhor. Captura de candidatos por dois canais e reranking são experimentos distintos. A comparação provider/dimensão é pequena, com cinco tópicos, sem comprovação em todo catálogo.

Próximo ensaio técnico previsto: baseline Voyage-4 512 versus aliases/FTS aprimorados, BM25 se viável, união limitada de candidatos com reranker e roteamento semântico condicional. Expandir gold com tópicos próximos, homônimos Euler, variações legais/edital, paráfrases, queries exatas, falta de resultado e busca scoped/global. Separar dev/test; medir recall de candidatos, ranking, rejeição, equivalência indevida, custo/latência e bytes físicos. Reranker é candidato, não provider/modelo contratado nem chamada executada; comparar em shortlist pequena e fora de list/count.

Ensaio de armazenamento previsto: índice de contratos de tópico + summaries/chunks seletivos de teoria, com questões recuperadas por SQL, versus índice também por questão. Reduzir vetores pode economizar storage, mas perder descoberta de detalhes individuais; medir essa perda antes de reduzir cobertura. O perfil do piloto mantém projeções de tópico/questão/teoria já avaliadas; não descartar índices de questão silenciosamente. Mesmo provider/dimensão não duplica vetor por currículo consumidor. Reindexações têm geração, hash, cutover e rollback; falta de vetor ou falha do provider mantém navegação/FTS disponível e não prova ausência de conteúdo.

Prioridade de implementação: resolver contratos e granularidade → serviços exatos e MCP local autenticado → busca Voyage como projeção derivada → comparação opcional de rerank/índice reduzido. Nenhum score permite compartilhar tópico, corrigir gabarito ou publicar sem os contratos editoriais aceitos.

## Prática, simulados objetivos e acervo inicial

Na prática guiada: revelar explicação após responder, preservar a tentativa, oferecer classificação do erro e alimentar percurso/domínio/revisão separadamente. Conteúdo comum e específico da Infraestrutura de TI vem do contrato do edital; não equiparar acerto percentual a nota líquida de concurso.

No simulado objetivo CGU aceito: configuração pinada por edital/trilha/prova informa composição dos blocos, duração, pesos/penalização/omissão e regras de encerramento. Não inferir valores apenas por ser CE. Feedback, gabarito, explicações e comentários ficam depois da finalização. Persistir ordem/IDs/revisões de itens, respostas/omissões, estados e timing, com retomada e correção independente do scheduler. Definir pausa/offline/deadline como contrato antes de implementar; não prometer equivalência a prova real sem validar configuração. Discursiva está adiada; não incluir respostas abertas implicitamente.

Acervo previsto: edital define objetivos/cobertura; itens oficiais anteriores com banca/ano/prova/item/gabarito e fontes versionadas servem de referência. Material importado preserva identidade oficial e situação. Variação IA tem ID próprio, ligação de derivação e family quando correlacionada, marcada como adaptação/gerada, sem se passar por questão oficial. Gerar lacunas por cobertura/objetivos/dificuldade, sem inflar diversidade com troca de números. A política exata de famílias permanece aberta. Itens antigos dependem de adequação vigente/escopo/fonte; correção, anulação ou mudança normativa afetam elegibilidade/evidência, com histórico preservado. Seleção das primeiras provas/fontes é pesquisa técnica posterior, não escolha de estratégia a reabrir.

## MCP para autoria por Claude e Codex locais

Proposta inicial: servidor MCP local por stdio, que delega operações a um serviço de autoria do backend. O serviço usa o mesmo contrato de validação da futura administração humana. Um adaptador HTTP remoto pode vir depois, sem ser necessário para o primeiro ciclo local. A documentação MCP distingue recursos, ferramentas e transportes; ver [arquitetura do MCP](https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture).

Ferramentas exploratórias do rascunho; o contrato detalhado e consolidado está em [MCP: navegação progressiva e autoria](ARQUITETURA-CONTEUDO-MCP.md#mcp-navegação-progressiva-e-autoria):

| Operação | Finalidade |
|---|---|
| `list_subjects`, `get_subject_tree`, `search_content`, `read_topic` | Navegação determinística e leitura limitada ao escopo permitido |
| `find_equivalent_topics`, `compare_topic_contracts`, `link_existing_topic` | Verificar equivalência real antes de reutilizar tópico existente |
| `create_topic_draft`, `upsert_theory_draft`, `upsert_question_draft` | Escrever rascunhos com validação, fonte, autoria e chave de idempotência |
| `validate_content_batch`, `preview_content_diff` | Mostrar inconsistências e diferença concreta antes de publicar |
| `request_content_validation` | Executar/consultar validação automática por API sem publicar bytes alterados |
| `publish_content_revision` | Publicar questão validada com chave de autoria/publicação específica |

Publicação direta de questões por IA foi autorizada, com chave específica obrigatória para a capacidade editorial. Acesso ao repositório/ambiente de desenvolvimento não concede essa chave nem permissão de upload. Separar leitura de biblioteca, escrita de conteúdo e publicação por capacidades verificadas no serviço; em ambiente não local, todo ingresso editorial exige a credencial apropriada. A chave não é a service role do Supabase.

Proposta de credenciais por emissor, revogáveis/rotacionáveis, armazenadas como hash no servidor e fornecidas por ambiente/secret store local; registrar ID do emissor sem guardar a chave. Escopo por assunto/operação/ambiente e validade são controles técnicos propostos. Superadmins provisionam/revogam credenciais; um desenvolvedor sem chave pode testar somente fixtures locais, sem escrever no catálogo protegido.

Não oferecer SQL arbitrário como ferramenta de autoria. Validação no backend, auditoria compacta e controle de concorrência por revisão esperada. Escrita de rascunho não autoriza acesso a progresso, comentários privados, emails ou jogo. Credencial privilegiada fica no servidor e nunca no app ou prompt.

Configuração de desenvolvimento deve aceitar somente alvos locais conhecidos, falhar fechada em URL remota e indicar o ambiente em cada resultado. Um servidor MCP local ainda poderia apontar ao banco remoto sem esse controle. Configurar clientes Claude/Codex com segredos runtime, sem registrar credenciais na configuração versionada.

O modelo autorizado pode publicar questões após validação automática, sem aprovação humana obrigatória. Publicação de teoria usa a mesma infraestrutura, com capacidade explícita no escopo da chave. Um lote inválido deve ter semântica clara: recomendar validação e confirmação do lote inteiro, com falha atômica para publicação; importações grandes podem usar lotes explicitamente identificados. Registrar provenance/modelo quando disponível, sem guardar conversas/prompts completos por padrão.

## Validação de conteúdo por API substituível

Usar IA por API para validar material foi aceito, com formato de provedor intercambiável. Proposta de porta `ContentValidationProvider.validate(request) → ValidationResult`, sem nomes específicos de fornecedor no domínio de estudo. Adaptadores isolam autenticação, endpoints, payloads e diferenças de structured output; trocar fornecedor não equivale a apenas trocar base URL, pois capacidades e schemas podem diferir.

Entrada: hash/revisão do conteúdo, tipo, tópico e contrato pedagógico, fontes necessárias, gabarito/resolução e dificuldade inicial. Saída normalizada e validada: aprovado/reprovado/inconclusivo, achados com severidade/campo, razões e alterações sugeridas. Registrar provedor/modelo, versão de prompt/política, momento, hash e custo/uso resumidos. Configuração escolhe adaptador/modelo; parâmetros/segredos permanecem no backend.

Validadores determinísticos verificam primeiro formato, número de alternativas, gabarito, IDs/referências, árvore, MathJax/mhchem permitido e duplicatas. A IA verifica adequação ao tópico, ambiguidade, coerência entre enunciado/gabarito/resolução e sustentação pelas fontes; não usar confiança autodeclarada do modelo como prova de correção. Propor solução independente antes de confrontar gabarito, fixtures de erros conhecidos e avaliação periódica da taxa de falso aceite.

Publicação deve apontar exatamente para o hash aprovado. Edição posterior invalida o recibo; timeout, resposta malformada, falta de fonte e indisponibilidade do provedor produzem pendência, não aprovação. Retry com idempotência, limites de concorrência/tokens, rate limits e orçamento configurável. Claude foi escolhido como provedor inicial, com teto US$50/mês; adapter local fixa versão/policy e janela UTC, conforme guia editorial; credencial e avaliação real seguem explicitamente adiadas. Nenhuma chamada Claude foi executada.

Teto mensal de validação: ledger durável compartilhado entre emissores, workers, testes e modelos substitutos deste domínio; nunca US$50 por chave/lote. Reservar limite conservador do request antes do dispatch, incluindo entrada, saída máxima, categorias de cache/thinking quando aplicáveis e preço versionado. Valor gasto + reservas em voo/desconhecidas não pode superar o teto. Ao faltar saldo, job permanece pendente e publicação não é liberada; não fazer downgrade de política ou aprovação sem validação. Reconciliar uso/custo conhecido, conservar reserva em resposta perdida e não esconder retry como uma única cobrança. Na proposta original, janela mensal/fuso e concorrência estavam abertos; implementação editorial fixa UTC e reserva global serializada, e integração de faturamento continua futura; não aplicar gasto desconhecido do mês anterior ao saldo novo como se fosse zero. Preço/modelo iniciais foram verificados na implementação; reavaliar antes de trocar perfil. Ver [custos/usage Claude](https://platform.claude.com/docs/en/manage-claude/usage-cost-api) e [pricing](https://platform.claude.com/docs/en/about-claude/pricing). O ledger será controle do nosso serviço; limites organizacionais do provider não equivalem automaticamente a limite exclusivo deste app.

Conteúdo a validar é entrada não confiável: o modelo não recebe chave de publicação, dados de alunos ou autoridade de executar instruções do material. APIs de validação recebem somente o conteúdo editorial necessário. Usar fila assíncrona para lotes grandes, resultado por item e política explícita de publicação atômica; não duplicar validação cobrada após timeout sem reconciliação.

Autoria humana superadmin e MCP usam esse contrato. Política de override humano, se necessária, deve ser específica e auditada, ainda não definida. Automação reduz revisão manual, mas não comprova verdade de todas as questões; denúncias e mudança de gabarito continuam parte do ciclo de qualidade.

## Arquitetura e dados propostos

```mermaid
flowchart LR
  WEB[Admin Svelte do site] --> API
  APP[Flutter] --> LOCAL[SQLite cache e filas locais]
  APP --> AUTH[Supabase Auth local em desenvolvimento]
  APP --> API[Backend estudos autenticado]
  AI[Claude ou Codex local] --> MCP[MCP de autoria local]
  MCP --> API
  API --> DB[Supabase PostgreSQL estudos]
  API --> ASSETS[Supabase Storage conteúdo]
  API --> AGG[Agregados de uso e erros]
```

A mesma conta NoFluxo é usada em todos os produtos. O app não tem modo convidado; login é obrigatório. Criação/associação de perfil deve funcionar para pessoas externas, sem matrícula/histórico SIGAA. Autenticação mobile, links de recuperação e cache seguro de sessão precisam de testes separados. Schema dedicado versus prefixo `study_*` em `public` depende de exposição ao cliente, grants e convenções existentes. O desenho final ainda não escolhe essa opção.

Grupos de entidades conceituais, ainda sem DDL:

- Objetivos, versões da árvore, nós, ordem e dependências.
- Conteúdos e revisões, teorias, questões/alternativas, fontes e associações por competência.
- Matrículas em objetivos, conclusão de percurso e projeção de domínio.
- Tentativas/revisões compactas, estado do scheduler e configuração do aluno.
- Threads/comentários, denúncias e ações editoriais/moderação.
- Lotes de autoria, revisões esperadas e auditoria editorial.
- Agregados de uso/latência e grupos de erros.
- Na fase 2: party, inventário, habilidades, personagens, energia, ledger de recompensas, runs e ranking.

RLS e grants desde a primeira migration: alunos autenticados só acessam seu progresso/tentativas; leitura de material publicado pelo app exige conta; admin humano e moderação só por superadmin, verificado no servidor. Emissores MCP têm capacidades editoriais por chave, sem poderes sobre alunos. Operações privilegiadas no backend verificam identidade e destinatário. Queries e índices devem atender árvore por versão, revisões vencidas por usuário, paginação de comentários e agregados por assunto.

Configurações local/remoto são separadas. Propor diretório Flutter novo `nofluxo_estudos_app/`, sem restaurar resíduos do app acadêmico antigo. Riverpod, go_router e SQLite/Drift são candidatos a validar, não dependências já instaladas. Reutilizar o backend Express é a primeira hipótese para reduzir superfícies, com limites de módulos, autenticação e filas documentados.

## Administração no site NoFluxo

Ampliar o admin Svelte existente; não criar um segundo painel Flutter para administradores. A interface web e o MCP usam os mesmos serviços de autoria, validação, publicação, permissões e revisões. Registrar teoria ou questão pelo site é um fluxo humano completo da fase 1, e não apenas um console de banco.

Rotas candidatas sob `/admin/estudos`, a confirmar ao desenhar a navegação:

| Página | Operações/visão | Fase |
|---|---|---|
| Visão geral | Uso do app, saúde, adoção por objetivo e fila editorial | 1 |
| Objetivos e árvore | Criar/editar objetivos, versões, unidades, tópicos, ordem e pré-requisitos | 1 |
| Teorias | Editor, fontes, versão, prévia MathJax, rascunhos e publicação | 1 |
| Questões | ABCD/ABCDE/CE, gabarito/resolução, atribuição, fontes, importação e revisão | 1 |
| Estatísticas de estudo | Acerto/primeira tentativa/repetição, cobertura, dificuldade por questão/tópico/objetivo | 1 |
| Uso e qualidade | Atividade por seção, funil, retenção, latência, erros/timeouts, filas e tamanho de dados | 1 |
| Aquisição e downloads | Relatórios por loja/plataforma/data, primeiras aberturas e fontes de aquisição quando disponíveis | 1, com fontes externas conectadas posteriormente |
| Comentários e denúncias | Texto/respostas/likes, spoilers, fila de moderação superadmin, ações auditadas | 1 |
| Rankings e jogo | Andar máximo, ranking, resultados suspeitos e auditoria de recompensas | 2; estrutura planejada agora, sem resultados fictícios |

Propor editor Markdown + toolbar/ajuda LaTeX/mhchem, visualização da árvore e prévia, seleção de tópico e validação inline. Questões permitem ver versão usada no app, corrigir gabarito com diff e evitar sobrescrever edição concorrente. Export/import CSV/JSON de conteúdo são candidatos, com dry-run e validação, sem SQL livre. Fluxo rascunho/revisão/publicação deve ser o mesmo no site e no MCP.

A fonte atual em `frontend/src/lib/config/routes.ts::ADMIN_SCOPE_BY_PREFIX` classifica qualquer nova rota `/admin/*` não listada como `dashboard`. Não basta acrescentar links: todas as páginas do app no admin são exclusivas de superadmins, conforme decisão aceita. Verificar role no guard do site e no backend/RLS; escopo dashboard não basta e role declarada pelo cliente não autoriza acesso. Não implementar delegação humana a autores comuns agora. Credenciais técnicas de publicação MCP são distintas do acesso humano ao painel.

Downloads de loja, instalações/primeiras aberturas detectadas pelo app e contas cadastradas são indicadores diferentes. Usar relatórios oficiais com sua definição: [App Store Connect](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-dashboard) e [Play Console](https://support.google.com/googleplay/android-developer/answer/139628?hl=en). O cliente não observa downloads que nunca foram abertos; reinstalação/novo aparelho não deve ser descrito como pessoa nova sem evidência.

Integrações automatizadas das lojas foram aceitas, usando adaptadores oficiais e credenciais separadas por provedor. Ingestão agrega por origem, janela, timezone, data de atualização e chave de deduplicação; jobs com cursor/checkpoint, tratamento de relatórios atrasados/revisados e retentativa sem dupla contagem. Import manual não é o fluxo principal escolhido. Caminhos verificados: [Apple Analytics Reports API](https://developer.apple.com/help/app-store-connect-analytics/overview/analytics-reports-api), para relatórios de aquisição/downloads; [Google Play exports em Cloud Storage](https://support.google.com/googleplay/android-developer/answer/6135870?hl=en), para leitura programática de relatórios estatísticos. Relatórios de loja têm atrasos/cobertura próprios e não fornecem a investigação individual de erros do app, que vem da telemetria autenticada. Credenciais somente no backend. Desenvolvimento usa arquivos/fixtures sintéticos locais, sem acessar contas de loja. Ausência de integração aparece como dado indisponível, nunca zero downloads. Não somar plataformas/definições sem informar limites de deduplicação e atrasos.

Para a equipe decidir onde investir, cada gráfico fornece filtros, denominador, cobertura, versão do app e última atualização. Estatísticas de perguntas distinguem falta de domínio de defeito no enunciado/gabarito e de falha técnica. Rankings futuros derivam de runs validadas pelo servidor, com auditoria de correções; não viram ranking acadêmico. O painel acompanha storage e volume de ingestão junto de uso, para avaliar o orçamento de telemetria.

## Offline e sincronização

Download de conteúdos e estudo offline foram aceitos. Baixar unidades selecionadas com manifesto/versionamento, teoria, questões, MathJax/fontes/assets essenciais e agenda local. Proposta: comentários online ou cacheados inicialmente; escrita offline de comentários ainda não escolhida. O guia Flutter descreve repositórios que coordenam fontes local e remota: [suporte offline](https://docs.flutter.dev/app-architecture/design-patterns/offline-first).

Separar filas por finalidade:

| Fila | Política proposta |
|---|---|
| Tentativas, revisões e conclusão de estudo | Durável, nunca amostrada nem descartada pela política de analytics; ACK após persistência idempotente |
| Comentários pendentes, se autorizados offline | Estado enviado/pendente/falhou e revisão esperada; sem postar como outro usuário após logout |
| Telemetria | Compactável, limitada em bytes/idade, com contagem explícita de descarte |
| Jogo e recompensas, fase 2 | Pendência local reconciliada por servidor; não conceder ranking oficial a um resultado só declarado pelo cliente |

Cada operação possui ID único, usuário, versão de conteúdo, sessão e sequência local. Retry após timeout não duplica uma resposta nem uma conclusão. O ACK identifica eventos aceitos; falha parcial não apaga o lote inteiro. Cache/filas separados por conta; logout/troca de conta nunca envia eventos do usuário anterior sob a nova sessão.

Reconciliação aceita: coletar eventos preservados, detectar concorrência sobre o mesmo estado de revisão e recomputar com política determinística, sem sobrescrever pelo último snapshot recebido. A primeira implementação ordena por aceite monotônico do servidor, com bloqueio por usuário; relógio cliente é descritivo. Novas políticas de recompensa permanecem futuras. Relógio alterado, eventos atrasados e questões revisadas/despublicadas precisam de tratamento explícito. Regra de recompensa semanal deve usar a mesma política temporal, sem conceder duplicatas por replay.

No primeiro login e download há dependência de rede. Exibir versão do pacote, última sincronização e pendências. Corrigir conteúdo não deve deixar o usuário preso a um download impossível. Migrations de armazenamento local preservam filas durante atualização do app. Reinstalação antes de sync pode perder dados locais; discutir expectativa e opções de recuperação.

## Uso, erros, timeouts e armazenamento econômico

Instrumentação faz parte da fase 1, inclusive erros de sincronização. Propor taxonomia finita: `section_open`, `content_load`, `study_session_end`, `theory_complete`, `question_result`, `sync_result` e `error_group`. Conclusões/tentativas já persistidas pelo domínio alimentam métricas sem duplicar payloads completos em analytics.

Analytics obrigatório inclui agregados e dados de uso/erro específicos por usuário. Proposta: resumo por usuário/seção/janela e erros compactos por usuário/fingerprint/build, vinculados à identidade autenticada no backend. Dimensões compactas: versão/build, plataforma/faixa de OS, seção/rota de enum, operação, objetivo/unidade quando necessário, status/código de erro, latência em bucket e quantidade. Não enviar texto de comentários, enunciados, respostas livres, email, token, headers, URL com parâmetros nem estado completo da tela. Erros usam fingerprint sanitizado e amostras limitadas; stack traces só se houver política explícita e scrub.

Agregação local: contadores de abertura/sucesso/erro e histogramas de latência por dimensão e janela. Não salvar cada scroll, toque ou segundo de uso. A duração ativa deve excluir background e inatividade; tempo aberto não demonstra estudo. Servidor deduplica lote e agrega antes de armazenar, evitando JSONB ilimitado e explosão de chaves por dispositivo/versão.

Proposta inicial de orçamento, a discutir e medir:

- Flush em foreground a cada 3–5 minutos, na retomada/conectividade recuperada e ao encerrar uma sessão; debounce e jitter para reconexão em massa.
- Não prometer envio a cada poucos minutos quando o processo estiver suspenso; o sistema operacional limita tarefas em background. Internet detectada é sinal para tentar, não prova de que o endpoint responde.
- Retry exponencial com jitter, respeito a 429, deadline por operação, lote com teto em bytes e nenhuma tempestade de retries. “Offline esperado”, “timeout”, “token expirado” e “servidor indisponível” são categorias distintas.
- Buffer de telemetria inicial de até 2 MiB por instalação, sem incluir filas de estudo; overflow compacta primeiro e descarta o mais antigo contabilizando a perda. O orçamento precisa de ensaio em Android simples.
- Retenção aceita (DEC-STUDY-005): registros compactos de erro por usuário até 30 dias e agregados diários até 180 dias, aplicada e testada somente local. Buckets usam enums de seção/código, versão fora da chave, limites SQL e cap8devices; armazenamento físico/capacidade precisam de medição. Dados brutos de analytics até 7 dias quando indispensáveis continuam proposta, não retenção já aprovada.
- Métricas essenciais de produto têm contadores, não amostragem; diagnósticos detalhados podem ser amostrados com taxa conhecida. Preservar denominadores e informar cobertura da versão instrumentada.

O histórico compacto de revisões é dado funcional do scheduler, não log descartável de analytics. A retenção desse histórico e sua eventual compactação precisam preservar recalibração, reconciliação e rastreabilidade. Retenções de comentários/material também são próprias e não usam automaticamente o TTL de analytics.

Perguntas que o painel deverá responder: onde alunos abandonam o percurso; quais teorias são retomadas antes de erros; quais tópicos/questões concentram dificuldade; quais seções falham por versão/aparelho; qual p50/p95 e taxa de timeout por operação; qual porcentagem de lotes está pendente; quanto o banco cresce por aluno ativo.

Definir denominadores: abertura → carregamento bem sucedido; tentativas de request → timeout; sessões iniciadas → concluídas; acerto por questão versus por aluno e primeira tentativa versus repetição; DAU/WAU pela atividade de estudo escolhida. Pequenas amostras e dados atrasados não devem virar conclusões definitivas. Telemetria atrasada conserva data do evento e data de ingestão.

Analytics não é opcional, conforme decisão do mantenedor. Não implementar opt-out nem chamar essa política de consentimento voluntário. Documentar finalidade/campos/retenção na comunicação do produto; analytics não autoriza capturar conteúdo privado arbitrário. ID de usuário permite investigação individual por superadmins e deduplicação de DAU; agregados para tendências devem evitar payloads/timeline ilimitados. Retenção de erros30/agregados180 foi aceita; prazo dos demais resumos individuais, exclusão de conta e limites continuam abertos. Falha no envio de analytics não impede estudar; fila aplica os limites/contadores de perda definidos. As páginas de administração no site são requisito aceito da fase 1, com ranking de jogo na fase 2. SaaS externo não é requisito.

A regra de economia precisa ser demonstrada por carga local, tamanho de tabelas/índices, filas após vários dias offline e custo de queries; nenhuma capacidade foi medida nesta etapa.

## Identidade visual Flutter e pesquisa Appllama

Fonte visual do checkout: `frontend/src/app.css`, `frontend/src/lib/styles/nofluxo-ds.css`, `frontend/tailwind.config.ts`, `frontend/src/lib/stores/theme.ts` e `a11y.ts`. O site usa tokens semânticos, roxo como primary, superfícies claras/lilás e escuras, bordas, estados, raios e tipografia Inter/Poppins; tem preferências de alto contraste, texto maior, Lexend e movimento reduzido. O Tailwind também contém cores legadas Flutter; não confundir essa paleta legada com os tokens semânticos atuais.

Exemplos de origem para o tema: primary claro HSL `258 77% 56%`, primary escuro `270 91% 62%`, card claro branco e card escuro HSL `240 11% 6.8%`, radius base `0.625rem` e card `14px`. Conversão para unidades/tokens Flutter deve ser revisada visualmente, não substituir literalmente rem por dp. O site inicia em dark; o padrão mobile, dark ou sistema, permanece aberto.

Mapear esses papéis para um único `ColorScheme` e `ThemeExtension`, com claro/escuro, tipografia e escalas compartilhadas. O pedido de manter identidade NoFluxo justifica o roxo; não adotar o roxo de demo do Flutter. Portar linguagem da marca, com controles adaptativos, navegação nativa, suporte a acessibilidade e leitura de fórmulas. Gradientes/vidro do site são referências de marca; decidir onde ajudam leitura e desempenho mobile durante validação visual.

Usar `appllama-usage` e `appllama-app-design-skill` para método de pesquisa, com `flutter-app-design` governando implementação Dart. Não aplicar o default React Native/Expo da skill ao stack Flutter aceito. As três skills foram lidas; o MCP Appllama não está exposto nesta sessão e telas de terceiros ainda não foram estudadas. Endpoint e configuração foram verificados em fontes oficiais; procedimento em [Conectar Appllama](./CONEXAO-APPLLAMA.md), ainda sem conexão/autorização executadas.

Pesquisa pendente antes de protótipos finais: percorrer fluxos completos de apps de estudo/revisão, aprendizagem por trilha e leitura, estudando 20–30 telas pertinentes por tipo de fluxo. Começar pelo saldo de créditos quando o conector estiver disponível; guardar IDs, notas, navegação e referências permitidas. Extrair padrões, preservar marca e não copiar telas.

Navegação proposta para discussão: Hoje, Objetivos, Revisões e Perfil; fase 2 adiciona acesso ao Jogo sem comprometer o estudo. “Hoje” mostra revisões e continuidade do objetivo ativo; a árvore é acessível com progresso/estado por tópico. Teoria/questões têm fluxo de atenção completa e comentários acessíveis por detalhe/folha. Decidir se revisões merecem tab própria ou ficam em Hoje.

Testes aceitos para desenvolvimento: simulador iOS e emulador Android deste computador, incluindo gravação/inspeção de estados vazio/loading/offline/erro, temas, texto grande, fórmulas longas, leitor de tela, toque ≥44 pt iOS/48 dp Android, transições/back/teclado. Priorizar esse ambiente conforme instrução do mantenedor. Medidas obtidas nele são evidência de simulador; FPS/latência em aparelhos reais continuam não medidos, sem transformar aparelho físico em pré-condição para este ciclo.

## Fase 2 mundos e RPG opcional

Registrar a visão fornecida, mantendo sua realização para a segunda fase:

- Cada seção do objetivo vira um Mundo a conquistar; definir se “seção” corresponde à unidade ou área da árvore.
- O Mundo tem um caminho por teorias, prática e questões gerais. Essa camada visual usa os mesmos IDs e progresso pedagógico; não cria uma árvore paralela.
- Conclusões rendem equipamentos raros, habilidades, personagens e energia.
- Taxa de drops e raridade crescem conforme o ritmo semanal de teorias/questões concluídas.
- Energia permite jogar os modos disponíveis. O primeiro é uma dungeon endless de RPG por turnos com party, inspirada em For the King e Divinity 2, sem pressupor licença de assets ou copiar sistemas completos.
- Cada andar exige vencer determinado número de grupos de mobs e um boss, ficando mais difícil e melhorando recompensas.
- Recompensas da dungeon ficam abaixo das recompensas de Mundos em semanas de alta atividade.
- Ranking global pelo maior nível/andar alcançado.
- Gamificação pode ser desativada, preservando todas as funções de estudo; energia e recompensas continuam acumulando para ativação posterior, conforme decisão aceita. A preferência controla apresentação/uso do jogo, sem apagar ganhos válidos.

Decisões futuras: tamanho da party, combate/tipos de habilidade, modo de controlar personagens, duração de uma run, persistência/salvamento, derrota/checkpoints, dificuldade, energia/custos/regeneração, caps semanais, tabelas de drop, duplicatas, progressão infinita, desempate do ranking e temporadas. Não selecionar um motor de jogo antes de um protótipo de combate/performance Flutter.

Riscos que afetam contratos da fase 1: repetição de questões fáceis para farmar, autoavaliação falsa, spam de conclusões de leitura, replay de sync e relógio adulterado. Atividade semanal aceita inclui conclusão de teoria, questões novas e revisões. Propor elegibilidade/deduplicação e regras de caps para evitar farming; uma repetição fora da agenda não recebe automaticamente crédito ilimitado. Critérios quantitativos serão definidos depois, sem excluir revisões legítimas da regra aceita. Volume bruto e leitura aberta não comprovam aprendizado nem mérito competitivo.

Estado competitivo e recompensa precisam de autoridade do servidor e ledger idempotente na fase 2. Conteúdo offline pode dar pendências de recompensa, com ranking só depois da validação. Gamificação off continua acumulando energia/recompensas quando a fase 2 existir. Caps e eventual crédito retroativo desde a fase 1 permanecem abertos; não prometer retroatividade por ter apenas histórico de estudo. Não implementar ledger/combate agora; apenas preservar IDs de eventos e versões úteis para integração futura.

O princípio de marca contra ranking acadêmico punitivo permanece: este pedido é ranking de dungeon por desempenho de jogo. Não publicar ranking de alunos por domínio/acerto nem expor dados pessoais de estudo como placar.

## Sequência proposta e critérios de aceite

| Etapa | Entrega | Evidência para avançar |
|---|---|---|
| Planejamento atual | Resolver questões de produto, contratos e amostras da árvore | Decisões aceitas separadas de propostas; exemplos coerentes Cálculo e concurso |
| Pesquisa e desenho | Board Appllama, mapa de navegação e tokens Flutter | Referências examinadas, wireframes discutidos, estados previstos |
| Fundação local | Flutter, Auth, Supabase local reproduzível, schema/RLS e fixtures | Rebuild de banco local; login externo à UnB; testes de isolamento |
| Fatia funcional | CGU Infraestrutura de TI/comum, teoria, formatos de questão, progressão, revisões e simulado objetivo | Jornada completa, explicações, histórico e casos do scheduler verificados |
| Conteúdo e comunidade | MCP, admin web de conteúdo, publicação/revisões e comentários | IA e humano escrevem lote local pelo mesmo contrato; app recebe versão; MathJax, moderação e concorrência testados |
| Offline e observabilidade | Downloads de conteúdo conforme decisão, filas/ACK, admin de métricas e aquisição | Airplane mode, relançamento, troca de conta, falha de rede e crescimento de DB medidos |
| Aceite fase 1 | CGU Infraestrutura de TI + conteúdo comum e simulados objetivos; polimento iOS/Android; Cálculo/discursiva posteriores | Fluxos nos simuladores locais gravados/revisados; metas por ambiente e storage aceitas |
| Fase 2 | Protótipo RPG → Mundos/recompensas → endless/ranking | Regras de economia aceitas; antifraude, sync e gameplay validados |

A fatia funcional é uma unidade de validação, não uma redução silenciosa do escopo acadêmico e de concursos. Telemetria básica entra na fundação e acompanha todas as etapas; a linha posterior verifica sua robustez.

Testes a escrever junto da implementação: validação/ciclos de árvore; formatos/gabaritos; revisão publicada/correção; critérios de elegibilidade/domínio; fixtures do scheduler Dart/servidor; RLS negativa de dois usuários e de autor/editor; escopos do admin e paridade de validação web/MCP; MathJax/mhchem e sanitização; dedup/ordem/ACK; login e logout offline; política MCP local/revisão esperada; negar upload sem chave; gate de validação por hash e erros de provedor; comentários/denúncias; métricas/denominadores/overflow. Na fase 2 acrescentar ledger de recompensas, energia, RNG/combate autoritativo e ranking. A primeira fatia Flutter agora possui47 testes unit/widget executados; aceitação nativa completa permanece um gate separado documentado em JORNADA-LOCAL.md. A arquitetura de conteúdo detalha oracle SQL, concorrência/snapshots, key/receipt/outbox e gold set pt-BR; metas de recall/latência são propostas para ensaio, não resultados medidos.

Ao implementar cada fatia, definir e medir metas mensuráveis por cenário antes de seu aceite: startup, leitura cacheada, abertura online, resposta, deadline/timeout, perda de telemetria e bytes por usuário/dia. Android/iOS, rede e aparelho de referência são entradas dessas metas, não escolhas implícitas.

## Contratos ainda abertos após as respostas

As perguntas iniciais foram respondidas por intenção de produto; não repetir como abertas as escolhas já aceitas. Ficam os detalhes abaixo, sem números/autoridades inventados:

| ID | Contrato pendente | Próximo passo |
|---|---|---|
| N01 | Resolvido: primeira especialidade CGU | Infraestrutura de TI e comum aplicável; estrutura das quatro preservada (DEC-STUDY-006) |
| N02 | Adiado: preparação discursiva | Simulado objetivo agora; discursiva depois (DEC-STUDY-006) |
| N03 | Referência/matriz didática de Cálculo 1 | Adiada para etapa posterior; não bloqueia CGU |
| N04 | Resolvido: prática10 e diagnóstico10 com8 | DEC-STUDY-008; domínio80%/últimas10 incluindo repetição permanece DEC-STUDY-007 |
| N05 | Scheduler inicial implementado; evolução de graduação/variantes | ts-fsrs5.4.2, parâmetros persistidos, retenção0,9/fuzzfalse, erroAgain/acertoGood; esforço/confiança/calibração continuam evolução |
| N06 | Taxonomia de motivo de erro, escala de dificuldade e regra estatística | Definir amostra mínima/limites antes de recalibrar |
| N07 | Versão Claude, policy/gates, benchmark, credencial e override | Claude e máximo US$50/mês fechados; não reabrir provider/teto |
| N08 | Telemetria compacta inicial implementada; exclusão/reset a fechar | Watermark/seq por device/conta, cap8devices, contadores sem texto, erros30/uso180, loss accounting; histórico de estudo separado |
| N09 | Notificações de comentários e eventual envio offline | Texto/respostas/likes/reporting e liberação após finalizar simulado já aceitos |
| N10 | Combate/economia/drop rates/caps e retroatividade desde fase 1 | Fase 2; gamificação off acumula nessa fase |
| N11 | Tema mobile padrão e confirmação de gratuidade para este produto | Sem paywall introduzido por hipótese |
| N12 | Variedade/famílias, multitematicidade e reposição de cobertura | Child deficit20 pode ficar disponível; flag/manutenção/Telegram futuro aceitos, sem bloquear alunos |
| N13 | Contrato inicial implementado; ensaio de escala adicional | Ordem de aceite do servidor, idempotência de event/slot, locks por usuário/catalog clock e invalidação da evidência afetada com histórico preservado; fila por conta e ACK autorizado |
| N14 | Pesquisa/ingestão das primeiras provas e fontes teóricas | Estratégia resolvida: edital + provas passadas como referência; IA para variações/lacunas |
| N15 | Configuração objetiva CGU e protocolo offline de simulado | Deadline contínuo fechado em DEC-STUDY-008; duração/pontuação/fontes continuam pesquisa |

Não reabrir: Voyage, Claude, teto validação US$50/mês, CGU antes de Cálculo, granularidade evolutiva com split/remap MCP, prerequisites orientativos, estados de aprendizagem separados, retenção erros30/agregados180 e invalidação de evidência afetada com histórico preservado. Admin superadmin, conta sem convidado, analytics obrigatório, offline e publicação automática com chave/validação também já foram aceitos.

### Parecer de prontidão e implementação após DEC-STUDY-008

A [revisão independente de prontidão](REVISAO-PRONTIDAO.md) recomenda começar agora o serviço editorial/MCP local. Nenhuma nova resposta de produto bloqueia navegação/inventário autorizado, batches, validação por hash, split/remap e publicação local segura. A revisão identificou que a fundação SQL inicial tinha receipts só estruturais e faltavam capabilities, manifest de lote, grounding e inventário adopted autorizado; essas superfícies agora estão implementadas localmente conforme o guia abaixo.

Primeira fatia recomendada: amostra CGU Infra/nuvem, `inspect → stage → preview → validate → publish → recover`, contratos filhos/parenting/remap explícito, outro consumidor mantendo adoção antiga e filhos abaixo20 usáveis. Testar autorização, atomicidade, CAS, idempotência/recover, receipt stale, grounding e budget. Adapter fake é de teste/local e nunca aprovação semântica real; Claude live requer credencial/runtime e avaliação dentro do teto50. Admin e Flutter consumirão o mesmo serviço.

Depois conectar uma jornada de aluno com login externo, teoria/MathJax, questão/explicação sem spoiler, tentativa, conclusão/domínio/revisão separados, telemetria compacta e replay offline. Essa ordem não adia silenciosamente comentários/admin/offline/simulado/analytics do escopo de fase1.

As três perguntas propostas receberam resposta em DEC-STUDY-008: prática10/diagnóstico10 com8, deadline contínuo e reset Estudos separado da conta global. Não reabrir esses pontos. Policy de destino de comentários/atribuição e retenção funcional adicional permanece necessária antes de contas reais.

Primeira fatia agora implementada localmente: serviço editorial compartilhado, MCP stdio, inventários library/adopted, capabilities por chave, source excerpts, manifest/receipt de lote, publish/recover atômicos, budget e provenance de teste. Ver [guia editorial](MCP-EDITORIAL-LOCAL.md). API HTTP de aluno e Flutter estão implementados na fatia seguinte; admin, índice Voyage e avaliação Claude real continuam pendentes.

FSRS5.4.2, graduação inicial, sync ordenado/idempotente, ColorScheme e limites de analytics/índices estão implementados na fatia local. Aceitação nativa e armazenamento físico/escala continuam gates separados. Adapter/preços Claude, budget UTC e fonte/extrato foram fixados no serviço editorial local; avaliação real segue adiada. Feedback/tempo/scheduler não modificam silenciosamente80%/10. Telegram/Cálculo/discursiva/RPG continuam nas etapas já definidas. Segurança/correção básica é gate por fatia; cargas100k/1M e gold ampliado são gates de escala/qualidade posteriores, não condição para começar o código local.

## Referências e limites de evidência

Fontes locais revisadas: `AGENTS.md`; `docs/kb/INDEX.md` e `_PROTOCOL.md`; dossiers de projeto, frontend, backend, dados e segurança; tokens/tema/acessibilidade citados; `docs/marca-e-posicionamento.md`; `scripts/docs-kb/README.md`; protocolo e índice de `job-scribe-connect/docs/kb/` no checkout desta máquina. A organização KB do NoFluxo já deriva daquele projeto.

Documentação primária consultada em 2026-10-12: [Anki](https://docs.ankiweb.net/manual/deck-options#fsrs), [Flutter offline](https://docs.flutter.dev/app-architecture/design-patterns/offline-first), [Supabase local](https://supabase.com/docs/guides/local-development) e [MCP](https://modelcontextprotocol.io/docs/2026-07-28/learn/architecture). O ambiente local Supabase é uma stack de desenvolvimento fornecida por CLI/containers; execução e paridade precisam de prova própria.

A fundação do banco foi aplicada somente na stack local isolada, com questões/teorias da fixture publicadas localmente e armazenamento medido. O [benchmark de retrieval](RETRIEVAL-TESTES.md) executou embeddings hosted/locais e métricas condicionais. Nenhum Supabase hosted foi alterado. MCP editorial local e primeira fatia Flutter estão implementados; jogo e admin continuam futuros. Não há prova de performance em escala, pesquisa de telas Appllama concluída ou aceite de produto. Mudanças documentais devem passar `kb:check`, snapshot revisado e inspeção do diff.

## Ensaio de busca editorial executado — 12/10/2026

[Relatório e limites](RETRIEVAL-TESTES.md), [resultados](RETRIEVAL-RESULTADOS.json) e [corpus congelado](RETRIEVAL-CORPUS.json) documentam110 projeções/400 consultas, Voyage4 hosted/locais e Qwen. Recomenda-se testar Voyage4 512 como perfil inicial derivado e manter SQL autoritativo. Na data do ensaio a aprovação de fornecedor estava aberta; DEC-STUDY-004 escolheu Voyage em 13/10/2026. Configuração/índice produtivo e escala continuam pendentes; testes não implementam MCP/app/admin nem validam semanticamente novas questões via API. Nenhum threshold autoriza equivalência de tópicos.


## Comparação Gemini executada — 12/10/2026

O [ensaio Gemini](RETRIEVAL-GEMINI-TESTES.md) compara 001 em 512/768 e 2 em 512/768/1024 sobre os mesmos 110 documentos/400 consultas, com [resultados congelados](RETRIEVAL-GEMINI-RESULTADOS.json). Apenas Gemini foi chamado nesta rodada, dentro do cap cumulativo de US$0,50; comparadores anteriores vieram de cache. Na data do ensaio Gemini 2 512 foi candidato compacto, preservando Voyage-4 512 e Gemini 001 768 como comparadores por escopo. Em 13/10/2026 o mantenedor escolheu Voyage (DEC-STUDY-004), com perfil técnico inicial Voyage-4 512. A escolha não comprova superioridade geral: o corpus é pequeno, os gates têm false abstention/top 1 fora dos alvos e o ensaio não mede índice ANN em escala. Não há alteração de fornecedor/runtime do app, website ou Darcy; navegação e contagens continuam SQL autoritativo.

## Primeira população CGU Infra — 13/10/2026

98 itens terminais dos conhecimentos específicos receberam98 teorias e1.960 questões (20/tópico). O [catálogo staged e índice de inspeção](CGU-INFRA-CONTEUDO-STAGED.md) registra33 drafts, revisão independente Sol ligada aos hashes finais e preview no banco local. Claude API segue adiada; não há publicação. Basic/complementary e refinamento de folhas que agregam conceitos são trabalho posterior. Todos os drafts partem do mesmo head e exigem merge/rebase antes de publicação cumulativa; fixtures legadas exigem bootstrap semântico separado.

## Ingestão cumulativa e refinamento medidos —13/10/2026

As quatro etapas autorizadas foram executadas no dataset local separado `cgu-infra-dev-20261013`:33 imports cumulativos, fixtures legadas preservadas,1.960 questões/98 teorias medidas e split/remap real de20 questões para4 filhos com déficit não bloqueante. Modo `local_review` é replay auditado de Sol, não validação Claude/semantic. [Execução, benchmark e limites](CGU-INGESTAO-MEDICAO-REFINAMENTO.md). O teste de recuperação com8 checkpoints ausentes preservou head refinado/bindings/jobs. Claude continua pendente. A medição anterior head25,06MiB/histórico63MiB precede migration006, que compartilha memberships; nodes/manifests continuam completos. Na fatia seguinte app/FSRS/telemetria/tentativas foram implementados localmente; admin/Voyage persistido continuam pendentes.

## Execução aceita em DEC-STUDY-009 —13/10/2026

A ordem releases → aluno → Flutter foi executada na branch, seguida por revisores independentes de editorial/storage, learner, Flutter e telemetria/CI. Resultados atuais e gates nativos estão no [registro da jornada](JORNADA-LOCAL.md); esse registro substitui descrições anteriores de implementação pendente nesta proposta. A cadeia study001–012 foi aplicada somente local e reensaiada em schema privado com rollback.

Releases compartilham memberships imutáveis por intervalos, preservando resolver/compatibilidade e CAS; árvores/manifests ainda são snapshots completos. API de aluno usa tentativas imutáveis, slots autorizados, FSRS fixado, prática10, diagnóstico8/10 e domínio80%/últimas10 com repetição. Correções preservam o gabarito original e invalidam crédito atual afetado. Flutter entrega árvore, teoria, prática/diagnóstico, revisão, progresso, download, histórico e fila offline por conta, MathJax/mhchem bundled e métricas compactas obrigatórias. Esse código local não autoriza dados reais, publicação ou transferência hosted.

Revisões acrescentaram regressões para retries de validação com resultado incerto, histórico legado, paginação da taxonomia, leituras de histórico, ordem de revisões, ACK compacto, índice de tentativas por sessão, Auth429, filas/ACKs/troca de conta e guards da infraestrutura. Gates de escala100k/1M, validade pedagógica ao vivo com Claude, integração Voyage, reset/comentários e produção continuam distintos.

Fechamento local DEC-STUDY-009: três etapas e quatro revisões concluídas. 127 backend/11 suítes sem skips, Flutter47/analyzer0, bootstrap/capture40, CI11, KB26; jornadas iOS67s/Android89s com revisão visual e Android main normal com outage/relaunch/ACK único. Chain001–012 local e fresh rehearsal rolled-back. Builds normais sem valores QA e quatro senhas sintéticas rotacionadas. Escopo completo, índice Voyage, Claude API, admin/comentários/simulado/Telegram/RPG e produção continuam separados; ver JORNADA-LOCAL.md.


## Atualização incremental e polish —14/10/2026

[Execução e pesquisa Appllama](DESIGN-APPLLAMA-20261014.md) registra2.132novos vetores Voyage, cobertura atual4.292/4.292, custo incremental estimadoUS$0,011959 e ledgerUS$0,025051/capUS$0,50. Novo head metadata-only corrige a raiz paraCGU — Infraestrutura de TI sem invalidar aprendizado. Pesquisa autenticada94telas/22créditos orienta a hierarquia Flutter, mantendo tokens do site e escopo funcional. Gates/testes/evidência nativa do polish estão nesse registro; relatórios datados anteriores permanecem históricos.


## Guia de fluxos —14/10/2026

O [guia ilustrado em português](guia-fluxos/README.md) reúne PDF, fonte LaTeX e capturas reais locais dos fluxos implementados. Material de apresentação; não altera decisões de produto, permissões ou estado de deploy. Regras e pendências foram conferidas contra a fonte atual e os registros de ativação/design.


## Segunda revisão visual e navegação — 14/10/2026

[Relatório de design e movimento](DESIGN-MOVIMENTO-20261014.md) registra a solicitação aceita de modernização da UI: menos títulos/textos redundantes, cartões de percurso, progresso, feedback e movimento nativo. Desenvolve DEC-STUDY-012; mantém decisões de aprendizado/editorial/analytics. Testes e capturas locais, normal builds e limites estão no relatório.


## Logo e guia atualizado —14/10/2026

O wordmark NOFLX do website foi adaptado ao login e Conta do Flutter, com fonte local e sem o qualificador universitário. No acesso, “dos Estudos” complementa a marca sem repetir NoFluxo. O [guia LaTeX edição 2](guia-fluxos/README.md) passa a 28 páginas e inclui a segunda revisão, quadros e vídeos de navegação.79 testes Flutter/36 captor passaram; navegação nas duas plataformas e logo escuro/texto ampliado conferidos. Esta atualização desenvolve a apresentação aceita, sem nova decisão de produto ou mudança do banco.

Refinamento final da marca: sete testes afetados e analyzer aprovados; jornadas motion-r11 iOS/Android, capturas e guia atualizados. Builds main normais restaurados; a suíte completa79 permanece evidência da revisão anterior.

## Crítica visual independente —14/10/2026

[Relatório](DESIGN-CRITICA-20261014.md) conclui que a implementação ainda precisa uma composição visual mais expressiva. Três subagentes confrontaram capturas/source com Appllama; a próxima direção proposta prioriza estudo, orientação curricular, superfícies distintas e estados intencionais. Não foi aplicada nesta rodada, nem altera o contrato de dados/aprendizagem, orçamento ou status hosted.


## Terceira revisão visual aplicada —14/10/2026

A [composição orientada ao estudo](DESIGN-COMPOSICAO-20261014.md) implementa a direção da crítica anterior: arte original em tokens web, estudo/árvore/teoria/prática prioritários, filtros e contexto canônico do progresso, estados vazios compostos e navegação acessível. Revisão independente e gates finais constam no relatório/ledger. A anterior foi enviada como406df2d21; esta implementação é local e não muda contratos de aprendizado, budget, schema ou estado hosted. O guia PDF edição3 foi atualizado para apresentar somente esta composição, com capturas atuais e esquemas editoriais identificados.

## Melhoria editorial referenciada —14/10/2026

[Provas anteriores e staging](CGU-PROVAS-ANTERIORES-STAGED.md):primeiro candidato referenciado com57propostas/31tópicos,35referências oficiais/gabaritos finais, revisão individual Sol e ajustes de redação/dificuldade/famílias. Todas3.900questões foram triadas por heurísticas; o restante da revisão semântica e a calibração empírica continuam abertos. Nenhuma publicação/Claude real; respeita o pedido de revisão antes de ativação.


## Revisão integral do banco referenciada — 14/10/2026

[Benchmark e staging completo](CGU-BENCHMARK-BANCO-STAGED.md) desenvolve a melhoria editorial aceita: 3.900 decisões individuais finalizadas com Sol, 3.763 propostas em 39 lotes locais e 137 payloads mantidos. Painel de 46 âncoras histórico/intencional; redação, alternativas, condições, explicações e ratings revisados sem apresentar dificuldade editorial como medida empírica. Claude permanece pendente; banco publicado, budgets e heads preservados. Conflitos com 14 revisões do candidato anterior explicitados; 43 questões novas separadas. Sem nova decisão de produto, publicação, indexação ou deploy.
