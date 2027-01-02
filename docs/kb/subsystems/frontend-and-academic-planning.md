---
id: SUB-frontend
aliases:
  - frontend Svelte fluxograma conexões
  - PDF histórico upload exportação
  - grade planejamento módulo livre
watches:
  - scripts/design/**
  - docs/nofluxo-dos-estudos/**
  - docs/marca-e-posicionamento.md
  - .claude/skills/motor2-frontend-check/**
  - .claude/skills/motor2-e2e-test/**
  - backend/src/controllers/**
  - backend/src/types/planejamento.ts
  - supabase/**
related:
  - SUB-backend
  - SUB-ai
  - SUB-data
  - SUB-security
  - SUB-ops
title: Frontend e planejamento acadêmico
owns:
  - frontend/**
  - nofluxo_estudos/**
status: source-reviewed
last_verified: 2026-10-08
---

# Frontend e planejamento acadêmico

Revisão pontual de Estudos em 04/11/2026: as aulas originais de Perícia usam o
leitor e a navegação existentes (`theoryName`, tela de tópico, `TheoryReader`).
`integration_test/perito_theory_reader_test.dart` recebe conteúdo por define de
teste e verifica MathJax, overflow e acesso ao rodapé/fontes, sem credenciais nem
escritas remotas. Acrescentar adoções de teoria não altera revisões ou gabaritos
das questões. A presença do teste não comprova publicação ou execução nativa;
os recibos da campanha registram esses resultados separadamente.

## Purpose

O frontend atual em `frontend/` implementa o produto web NoFluxo: catálogo de
cursos e disciplinas, fluxograma por matriz, importação de histórico SIGAA,
integralização, planejamento até a formatura, montagem de grade com oferta real,
Darcy, suporte e administração. O mobile Flutter histórico `no_fluxo_app/` é separado da nova fatia de Estudos em `nofluxo_estudos/`, acompanhada abaixo.

Esta página foi conferida contra o código do checkout em 2026-10-08. O estado
`source-reviewed` significa revisão de implementação e configuração; não confirma
build, testes executados, migrations aplicadas, políticas RLS existentes no banco,
qualidade visual atual ou o domínio/revisão servida em produção.

## Current behavior

### Empacotamento e limites de execução

- `frontend/package.json` declara SvelteKit 2, Svelte 5, TypeScript, Tailwind 4,
  Supabase, Bits UI, PDF.js, `html2canvas-pro` e `@xyflow/svelte`. A presença da
  dependência XYFlow não identifica o renderizador atual do fluxograma.
- `svelte.config.js` usa `adapter-static`, arquivos em `build/`, fallback
  `index.html` e pré-compressão. A aplicação servida por esse build estático não
  tem servidor SvelteKit persistente para executar handlers por requisição.
- O layout raiz define `ssr = true`; o grupo `(protected)` define `ssr = false` e
  `prerender = false`. Landing `/` e `/conheca` definem `prerender = true`.
  O código combina pré-renderização de páginas públicas e navegação cliente.
- `vite.config.ts` configura PWA com `registerType: autoUpdate`, manifest e
  Workbox. Isso é configuração de build, não evidência de instalação ou operação
  offline de consultas Supabase/IA.
- `src/lib/config.ts` recebe `PUBLIC_API_URL`, `PUBLIC_REDIRECT_URL` e
  `PUBLIC_ENVIRONMENT`. `src/lib/supabase/client.ts` recebe URL e chave pública
  anônima do Supabase. Segredos privados não devem entrar no bundle.
- `utils/api.ts::apiRequest` prefixa endpoints com `PUBLIC_API_URL` e inclui
  cabeçalhos de autenticação por padrão. Muitas consultas e gravações do produto
  usam diretamente Supabase em vez da API Express.

### Rotas e autenticação

| Área | Rotas / entrada atual | Regra observada no código |
| --- | --- | --- |
| Apresentação e políticas | `/`, `/home`, `/conheca`, `/termos`, `/privacidade`, `/acessibilidade` | Públicas no guard; `/home` faz navegação cliente. |
| Conta | `/login`, `/signup`, `/login-anonimo`, `/password-recovery`, `/auth/callback`, `/auth/reset-password` | Supabase Auth; callback OAuth troca o código no cliente. |
| Consulta acadêmica | `/fluxogramas`, `/disciplinas`, `/meu-fluxograma/[courseName]` | Prefixos públicos em `authGuard.ts`; permitem explorar cursos. Desde 27/10/2026 (#368), `/disciplinas` está fora da navbar, do drawer mobile, do `nav-config.ts` e do `sitemap.xml`; a rota continua acessível por URL. |
| Fluxograma pessoal | `/meu-fluxograma` | O `load` espera bootstrap e redireciona a `/upload-historico` quando não há `user.dadosFluxograma`. |
| Planejamento | `/planejamento/grade`, `/planejamento/turmas`, `/assistente` | Grupo `(protected)` admite conta ou modo anônimo; serviços e páginas podem exigir conta para ações específicas. |
| Histórico, formatura e suporte | `/upload-historico`, `/plano-formatura`, `/simulador-ira`, `/suporte` | Grupo protegido exige conta real, não apenas modo anônimo; o visitante vai para `/login?redirect=` (importar histórico incluído desde o #469). |
| Administração | `/admin/dashboard`, `/admin/tickets`, `/admin/configuracoes` | Conta real e escopo `dashboard`, `tickets` ou `settings`; superadmin passa via `hasAdminScope`. |
| Desenvolvimento | `/dev/impersonar`, `/dev/planner-toque`, `/dev/grade-mobile` | Auxiliares de desenvolvimento; o `load` de impersonação exige `import.meta.env.DEV` e ambiente não-prod. Não tratar como capacidades de produção. |

O guard efetivo é `src/lib/guards/authGuard.ts`. O layout protegido chama
`guardProtectedRoute` antes de montar a página, espera
`authService.ensureSessionBootstrapped`, verifica sessão e aplica
`decideProtectedRouteAccess`. O layout raiz também chama `checkAuth` durante a
navegação. As regras desses dois caminhos não são idênticas: `checkAuth` aceita
modo anônimo cedo; o guard do grupo exige conta real nos prefixos acima.

`authService.databaseSearchUser` resolve a identidade Supabase e consulta `users`
pelo `auth_id`, com `dados_users`. O papel e escopos vêm do RPC `get_my_admin`;
falha dessa consulta degrada para não-admin. O store mantém `nofluxo_user` e
`nofluxo_anonimo` no localStorage e normaliza dados legados snake_case/camelCase.
Ele exige `idUser` numérico positivo e email para hidratar o perfil, mas um perfil
local não é prova de autorização de API ou banco. Essa autorização depende da
sessão e das verificações de backend/RLS/RPC.

O cliente Supabase é memoizado no browser para compartilhar um único cliente
Auth e evitar disputa de locks de renovação. A implementação não memoiza no
contexto sem `window`. Tokens e PKCE usam o armazenamento de cookies configurado
pelo cliente. A página raiz encaminha códigos OAuth e links de recovery para as
rotas próprias quando chegam em `/`.

### Importação do histórico e persistência

1. `uploadStore.uploadFile` chama `uploadService.parsePdfLocally`, executando
   PDF.js no browser. `pdfParser.ts::parsePdf` coordena extração por posições de
   disciplinas e regex para curso, matrícula, matriz, IRA, carga horária,
   suspensões, períodos, pendências e equivalências.
2. O parser consolida tentativas por disciplina: mantém aprovações
   APR/CUMP/DISP por período, preserva matrícula recente e trata repetíveis. O
   parser usa texto/posições; não há OCR neste fluxo revisado.
3. `uploadService.casarDisciplinas` remove `full_text` do payload e chama RPC
   `casar_disciplinas`, com tentativa de cancelamento após 30 segundos. O PDF
   bruto não é enviado por esse caminho; dados acadêmicos extraídos são enviados.
4. Resposta ambígua pode abrir seleção de curso/matriz. O store oferece
   `retryWithSelectedCourse`, reabertura/cancelamento da seleção e modo manual
   `startManualMode`.
5. `saveAndNavigate` normaliza dados, injeta equivalências do PDF, persiste para
   conta real, atualiza o perfil local e navega ao fluxograma. O estado de upload
   expõe fases e simulação de progresso; esses percentuais não são progresso
   medido do parser ou da consulta SQL.

`supabaseDataService.saveFluxogramaData` faz upsert de `dados_users` por `id_user`,
preservando a linha atual e armazenando `fluxograma_atual` como JSON serializado.
Quando há metadados de envio, tenta inserir um registro em `historicos_usuarios`.
Falha desse segundo insert gera aviso no console; a gravação do estado atual pode
ter sucesso mesmo sem nova linha de histórico. As duas operações não formam uma
transação atômica no frontend.

### Fluxograma, matrizes e integralização

O renderizador atual é `FluxogramContainer.svelte`, com colunas de semestre
`SemesterColumn.svelte`, cards DOM e conexões em
`PrerequisiteConnections.svelte`. Há pan de desktop, scroll nativo em telas de
toque compactas, pinch/zoom, modo foco, navegação por semestre, seleção de
matéria e dialog de cadeia de pré-requisitos. Não foram encontrados imports de
`@xyflow/svelte` nos componentes de fluxograma revisados.

`fluxogramaStore` centraliza curso/matriz, disciplinas por semestre, conjuntos
concluídas/cursando/reprovadas, optativas planejadas e concluídas manualmente,
unidade de carga, zoom e conexões `off/direct/chain/all`. Carregamentos de curso
usam sequência de invalidação para evitar respostas antigas repopularem o store
após troca ou reset; o utilitário `iniciarCarregamento` também cancela efeitos
obsoletos de integralização.

`/meu-fluxograma` prioriza a matriz curricular salva no histórico, inclusive
quando está inativa no SIGAA, em vez de substituí-la automaticamente pela matriz
ativa mais nova. `fluxogramaService` delega as consultas a
`supabaseDataService`, que monta curso, `materias_por_curso`, pré/co-requisitos,
equivalências e requisitos de matriz. A página permite visualizar outra matriz.

`integralizacao.service.ts::getIntegralizacao` compara exigências da matriz e
realizado do aluno. Prefere cargas integralizadas do PDF quando aplicáveis; no
recálculo por disciplinas usa grade, histórico e equivalências. Deduplica grade
por código e natureza conservadora. `pct` (em `utils/percentual-integralizacao.ts`,
reexportado pelo serviço) arredonda para baixo (69,83% vira 69%) e só retorna 100
quando a exigência está cumprida; abaixo dela limita a 99. As barras do fluxograma
(`ProgressSummaryBar`, `ProgressSummarySection`, `FluxogramViewportChrome`) e o
`SituacaoPanel` usam o mesmo `pct`, sem `Math.round`. IRA calculado (simulador,
plano, perfil, banner de mudança de curso, PDF) sai por `utils/ira.ts::formatarIra`:
sempre 4 casas, cortadas sem arredondar; o IRA do histórico continua exibindo o
texto do PDF. O serviço
`mudanca-curso-requisitos.service.ts` suporta comparação/simulação de outro curso.
`dupla-diplomacao-requisitos.service.ts` calcula o indicativo de dupla diplomação;
os banners usam `RequisitosBanner.svelte` para apresentar os requisitos.
A análise de dupla diplomação distingue o curso atual do segundo curso e explica
os requisitos de provável formando, IRA e a exceção de verão a conferir no edital.
`dupla-diplomacao-planejamento.ts::planejarDisciplinasPara70` informa as horas
faltantes para os 70% e o menor número de disciplinas entre as pendentes conhecidas,
com uma combinação expansível. Usa as cargas reais, deduplica códigos, exclui as
concluídas/equivalentes, os estágios e as atividades complementares obrigatórias
identificadas por nome, e respeita os saldos de obrigatórias e optativas. Não avalia
oferta nem pré-requisitos. Sem carga suficiente na grade, mantém a quantidade
indeterminada; não estima por carga média. A identificação de estágio/complementar
por nome continua dependente da qualidade dos dados da matriz.
`ProgressToolsSection.svelte` mantém acesso às duas simulações. O item "Mudança de Curso" do
menu Planejamento (só com histórico) leva a `/meu-fluxograma?mudanca=1`; o
`ProgressToolsSection` abre o seletor ao ver o parâmetro e o tira da URL com
`replaceState`. Na simulação, `ProgressSummaryBar` recebe `isSimulacao`: mostra o
selo "Curso pretendido" e esconde semestre e IRA, que são do curso atual. Na branch
`feat/requisitos-mobile`, essas ações ficam no cabeçalho por `simulationActions`;
a análise de requisitos também é apresentada ali, sem repetir os banners no rodapé. A página
`meu-fluxograma/[courseName]/+page.svelte` usa `escolherCargaFluxograma` no
carregamento inicial e na tentativa após erro, preservando a escolha da matriz
e iniciando as conexões no modo `direct` em qualquer dispositivo. A seleção de
`chain`, `all` ou `off` continua disponível nos controles do fluxograma.

Alterações de optativas e disciplinas manuais podem ficar locais no app:
`historicoManualPendenteSalvar` sinaliza a necessidade de “Salvar no perfil”,
botão da barra `AlteracoesPendentesSection.svelte` (só aparece com alteração
pendente). `salvarAlteracoesPerfil` efetiva a persistência para conta com
fluxograma. A antiga seção “Disciplinas planejadas” do dashboard e a CH
“planejada” do card de carga horária foram removidas da UI; os dados
`PLANEJADO` em `optativas_manuais` continuam no banco e no diagrama.

`saveScreenshot` captura o DOM em PNG via `utils/screenshot.ts`, escolhe captura
sem linhas ou com todas as conexões, aguarda atualização de layout e restaura
modo/hover em `finally`. Isso é exportação de imagem do fluxograma, não exportação
do histórico acadêmico em PDF.

Exportações com setas (PNG "Com todas as conexões" e PDF "Quadro com conexões"
do Plano de Formatura) usam um renderizador próprio, separado da tela:
`utils/export-arestas.ts` (`arestasDiretas`: pré/co-requisitos diretos pela
expressão completa, como o PlannerSvelteFlow; as funções de grupos OU existem e
têm teste, mas não são desenhadas — exibir alternativas piorou a leitura na
iteração 12 e foi revertido, então alternativas OU ainda aparecem como
setas/textos comuns), `utils/export-conexoes.ts` (funções puras: portas próprias
por aresta, um tronco por origem e vão com ponto de divisão, faixas sem x
compartilhado entre origens, pontes em arco nos cruzamentos, rotas estritamente
ortogonais, colchete tracejado para co-requisito do mesmo semestre com pares
adjacentes, cor por disciplina de origem — paleta de 12 cores, 6 matizes × 2
luminosidades, com coloração por conflito; substitui a cor por trilha — e rodapé
"Também requer/Cursar junto com" com "(sem. N)" do cabeçalho) e
`utils/export-conexoes-dom.ts` (cópia fora da tela, SVG sem `var()`, legenda).
`screenshot.ts::capturarCanvas` limita a área (≤ 16 Mpx). Pré-requisitos de
semestre não vizinho viram texto no card com toco de seta.

Desde 2026-12-08 o modo **"Todas" da tela** usa o mesmo desenho: em
`PrerequisiteConnections.svelte`, `calcularModoTodas` mede colunas/cards, planeja
com `utils/conexoes-modo-todas.ts::planejarModoTodas` (ordem por coluna que cruza
menos, rodapés, altura das portas), roteia com `rotearConexoes`, colore com
`atribuirCoresDeOrigem` e desenha num SVG `data-conexoes-todas` (pontes, pontas,
pontos de divisão; no hover as setas do card ficam em destaque e as demais a 15%).
Diferente da exportação, a tela mostra **todas** as setas de pré-requisito: as que
pulam semestres (ex.: APC → Estruturas de Dados) saem pelo tronco da origem e
atravessam as colunas do meio por um corredor horizontal livre de cards
(`export-conexoes.ts::corredoresDasLongas`, passado como `longas` a
`rotearConexoes`; sem vão livre, o corredor passa abaixo dos cards). Só
co-requisito de semestre não vizinho continua como texto ("Cursar junto com").
A cor na tela é **por sequência** (ideia do grupo, 2026-12-08):
`conexoes-modo-todas.ts::sequenciasDeContinuacao` faz cada origem passar a cor
para a continuação de cadeia mais longa (ex.: Cálculo 1 → Cálculo 2 → Métodos
Numéricos na mesma cor), e `atribuirCoresDeOrigem(..., grupoDe)` colore os grupos
com as regras de contraste de sempre. A exportação segue colorindo por origem.
No celular (modo compacto), entrar no "Todas" afasta o zoom para caberem 2 semestres
(`fluxogram-viewport.ts::zoomVisaoGeralTodas`, piso 0,55, abaixo do piso de leitura
de propósito; a pinça aproxima) e sair volta o zoom anterior se o aluno não mexeu
nele (efeito no `FluxogramContainer`). Tocar numa matéria abre a faixa
`TodasLiberaFaixa.svelte` com o que ela libera (`materiasLiberadas`); tocar num nome
rola só o diagrama até o card.
O plano vai para `fluxogramaStore.layoutModoTodas`: `SemesterColumn` junta
obrigatórias/optativas/extras numa lista só e ordena pela posição, aplicando margem
à direita para as faixas do vão; `SubjectCard` cresce para as portas e mostra o
rodapé `data-rodape-todas`. O layout converge em poucos quadros (chave estável,
limite de 6 passos), recalcula na troca de tema e é limpo fora do modo "Todas" e
ao desmontar o diagrama. Diretas e Cadeia continuam com `prerequisite-routing`
(arco simples no hover); o Planner (xyflow) não usa esse código. A captura PNG
"Com todas as conexões" troca para `off` antes de clonar, então a cópia não herda
a ordem/rodapés da tela.

A folha "Exportar plano" do `PlanoFormaturaView` oferece dois formatos, gerados
ao escolher: **Lista** (padrão; `plano-pdf.ts`, vetorial A4, sempre claro, para
imprimir) e **Quadro com conexões** (`plano-pdf-conexoes.ts`): o quadro é montado
dos dados por `utils/export-plano-quadro.ts` (MATR, slots, rótulos), passa pelo
renderizador acima e vira uma página do tamanho do conteúdo com PNG comprimido
(`'FAST'`, ~1 MB), no tema da tela; arquivo `plano-formatura-<curso>-conexoes.pdf`.
Compartilhar/Baixar/Visualizar valem para os dois. Evidência e notas por
iteração: `plans/_implemented/2026-12-02_setas-exportacao-fluxograma*.md`; e2e
determinístico `tests-e2e/exportacao-setas.spec.ts` (HAR de leituras públicas).

### Plano de formatura e montador de grade

`planoFormaturaStore` mantém plano Motor 2, preferências, onboarding, limite de
créditos, restrições e chat. `planoFormaturaService.gerarPlano` chama
`POST /planejamento/gerar-plano` com currículo, códigos concluídos, semestre atual
e limite de créditos. Preferências são lidas/gravadas em `dados_users` via
Supabase. O chat do plano chama `POST /planejamento/chat`, enviando histórico,
`planoInput` e restrições. A falha de geração lança erro; não confirma viabilidade
acadêmica real quando a API responde.

O montador em `/planejamento/grade`:

- Busca o período em `GET /planejamento/periodo-letivo` (`getPeriodoLetivo`, que
  lê `calendario_academico` no backend) e turmas de oferta real em `turmas`,
  consultadas em `periodoOferta`; estado salvo continua chaveado por `periodo`.
  `grade-pool.service.ts` forma candidatas da matriz do aluno; o semestre do plano
  serve como ordem de preferência, não como fonte exclusiva das disciplinas.
- `PeriodoLetivo` traz também `fase` (`em_aulas|ferias|matricula|rematricula|
  matricula_extraordinaria`) e `janelas` (ISO -03:00, `null` = sem dado); a
  validação em `turmas.service.ts` deriva `fase` de `emAulas` e zera janelas em
  resposta antiga e descarta janelas malformadas sem lançar. Helpers em
  `utils/periodo-letivo.ts` (`rotuloFase`, `resumoJanelas`, formato dd/MM e HH:mm em
  America/Sao_Paulo); `AvisoPeriodoLetivo.svelte` junta fase e oferta estimada num
  bloco âmbar em `/planejamento/grade` e `/planejamento/turmas`. Também vêm
  `dataInicio`/`dataFim` ('AAAA-MM-DD', data pura, validada; formatada sem fuso:
  "2027.1 começa em 15/03"), `janelasProximo` (janelas do `proximo`; ausente = vazias)
  e `origemFase` (`periodo|proximo|null`; desconhecido = null). Com `origemFase`
  `proximo` os rótulos citam o período ("Matrícula 2026.2: 24/06 a 30/06"); em aulas
  o aviso lista só janelas futuras já divulgadas do próximo (máx. 3 linhas), senão
  nada.
- Inclui matrícula atual e, quando o histórico permite, pré-seleciona a turma
  real. `gradeStore` trava essa seleção para não trocar a matrícula no solver.
  O aluno pode desligar `incluirCursando`, liberando horário e crédito dessas
  disciplinas para a montagem, sem apagar o conjunto factual de cursando; com o
  modo desligado, `definirTurmasReais` não recoloca a matrícula na grade ativa
  ao carregar (só mantém a aba "Grade atual").
- O botão "Montar grade" fica na barra de ações, com o alvo `data-tour="montar"`.
- Mantém pool, seleções, cenários, prioridades, filtros de turno, removidas e
  as travas manuais (`travadas`, validadas também em `grade_estado.service.ts`).
  Persistência local é por usuário e período (`nofluxo:grade:...`); isso não
  significa sincronização de todos os cenários entre dispositivos.
- Usa máscaras `bigint` de horários SIGAA para conflitos. `autoMontarGrade` em
  `horario-slots.ts` usa busca limitada a 200.000 nós e pode devolver `truncado`;
  não prometer ótimo global em toda montagem.
- Respeita horários ocupados, professor confirmado, turnos e orçamento de
  créditos. O peso distingue prioridades explícitas, obrigatórias, naturezas
  ainda necessárias e naturezas saturadas. Matrículas reais preservadas podem
  consumir mais que o teto escolhido; o algoritmo não as apaga para cumprir teto.
- Carrega `situacao-academica.service.ts` a partir do mesmo cálculo de
  integralização do fluxograma. Falha vira `null`, e carga complementar sem fonte
  confiável permanece desconhecida em vez de ser tratada como zero pendente.
- O chat pode produzir prévia de rearranjo por professor. A página guarda snapshot
  e oferece aceitar ou manter grade anterior; preferências confirmadas de
  professor/turno são persistidas pela API `preferencias-grade-*`.

O painel Situação também oferece sugestões de módulo livre por tema. O caminho
é `grade/+page.svelte::buscarModuloLivre` →
`grade-pool.service.ts::candidatosModuloLivre` →
`modulo-livre.service.ts::buscarSugestoesModuloLivre` →
`POST /planejamento/modulo-livre-sugestoes`. A busca semântica vem primeiro;
consulta literal ao catálogo é fallback quando o cliente recebe falha, não quando
a resposta semântica válida está vazia. O pool filtra disciplinas da matriz,
concluídas, cursando e já incluídas, e exige turmas no período consultado.

`responderModuloLivre` e `buscarModuloLivre` guardam escolha, tema e currículo
por `planoFormaturaStore.setPreferenciaModuloLivre`; a persistência das
preferências no Supabase é best effort e não regenera o plano. Recusar limpa
sugestões sem apagar a carga ainda pendente. `SituacaoPanel` apresenta sugestões
e liga `onIncluir` ao `onAdd` do montador, que chama
`grade/+page.svelte::adicionarAoPool`. Isso adiciona a disciplina ao pool para
seleção/montagem; não equivale a matrícula SIGAA nem a turma automaticamente
selecionada.

A busca direta pode produzir embeddings Gemini pagos mesmo fora do chat. Conforme
a revisão de [backend](./backend-api-and-motor2.md#sugestões-de-módulo-livre-e-preferências-de-grade)
e [segurança](./auth-security-and-privacy.md), esse endpoint autenticado não faz
reserva da cota diária, checagem do teto de custo global nem recebe o limiter
adicional de rotas IA pagas. O limite de perguntas mostrado no Darcy não deve ser
interpretado como cobertura deste fluxo. É um limite observado na fonte; gasto
e configuração servida não foram verificados.

`/planejamento/turmas` oferece pesquisa de turmas por disciplina, docente, horário
ou local. `vagaAssinaturasStore` e `vagaNotificacaoService` integram seguir matéria
ou turma, notificações e leitura de avisos. O botão de seguir exige assinaturas
carregadas e turma com vagas conhecidas esgotadas. No `TurmasVagasPanel`
(/disciplinas), com oferta estimada (férias, `ofertaEstimada=true`) a listagem vem
de `periodoOferta`, mas "Seguir toda a matéria" grava em `periodo` (o que vai
começar; `periodoAssinaturaMateria`), porque o trigger de vaga só avisa no mesmo
`ano_periodo`; as turmas estimadas mostram "Período encerrado" desabilitado. A
aba Turmas do fluxograma (`SubjectClassesTab`/`SeguirVagaButton`) ainda não tem
essa distinção. A chegada de aviso depende do
pipeline de dados/servidor; o frontend não prova que o scraper ou notificações
operaram em produção.

Movimentos da semana (`ScheduleGrid.svelte`, biblioteca `motion`): entrada em ordem
aleatória, deslizamento (`animate:flip`) quando o bloco muda de lugar e balanço no
hover (`utils/grade-motion.ts`). Enquanto a Darcy responde, ou por um intervalo curto
após montagem/ação do chat (`stores/embaralho.store.svelte.ts`), os blocos da visão
semanal desfocam e flutuam. É só visual; “reduzir movimento” desliga. A agenda do
celular desfoca do mesmo jeito. Não houve verificação visual automatizada.

### Darcy, suporte e administração

**Mascote do Darcy (derived-code).** O assistente é representado por dois componentes
em `components/icons/`: `DarcyMascote` (cores fixas; botão flutuante, chat vazio,
cabeçalho do chat e modal de login) e `DarcyIcon` (uma cor, `currentColor`; menu,
botões e listas). O `Bot` do lucide resta apenas no card "Custos de IA" do dashboard
admin, que trata de provedores de modelo.

No botão flutuante (Montador e Plano), a estrela gira e o chat abre; ao fechar, ela volta
como gota, quicando e respingando (`DarcyAnimacao`, linha do tempo em
`utils/darcy-abertura.ts`). `DarcyTrabalhando` aparece sobre a grade desfocada enquanto ela
muda ou a Darcy responde e, no plano, só quando a Darcy o altera (`aplicarPlanoDoChat` pede
o efeito ao `embaralhoStore`). É só visual; "reduzir movimento" desliga as animações.

**Aviso de resposta do suporte (derived-code).** O sino (`NotificationsMenu`,
no desktop e na barra do celular, só para conta real) soma as notificações de
vaga aos chamados com `unread_count > 0` vindos de `get_my_tickets`
(`stores/ticketsNaoLidas.ts`, polling de 60 s). O item leva a
`/suporte?tab=meus&ticket=<id>`, que abre o chat; a leitura do chat remove o aviso.
Não há migration, push nem e-mail.

Há três clientes de chat distintos em uso no código:

| Contexto | Cliente / endpoint | Estado |
| --- | --- | --- |
| Página `/assistente` | `assistenteChatStore` → `AssistenteService.chatAgente` → `/assistente/chat` | Histórico completo enviado pelo cliente e contexto de plano opcional. |
| FAB do montador | `montadorChatStore` → `ChatService.enviarMensagem` → `/chat/send` | Pipeline orquestrador/atuadores; envia mensagem e contexto de oferta/grade. |
| Plano de formatura | `planoFormaturaStore` → `planoFormaturaService.chat` → `/planejamento/chat` | Histórico, plano e restrições enviados pelo cliente. |

Os stores da Assistente e do Montador têm instâncias separadas. O contexto de
plano é construído com currículo, concluídas, semestre e preferências salvas. A
Assistente também conserva métodos de análise Sabiá/RAGFlow e SSE no serviço;
a existência desses métodos não significa que a página de chat atual use SSE.

`darcyCotaStore` trata login obrigatório (401), cota individual (429), teto global
(503) e pedido de mais perguntas. A Assistente admite abertura em modo anônimo no
guard, mas abre modal de login sem conta. Visitante sem sessão nem modo anônimo
é redirecionado para login antes de montar a página pelo guard protegido.
Erros de cota/login retiram a pergunta
do histórico para permitir reenvio; outros erros produzem resposta amigável.

`ticketService` usa Supabase, RPCs e Storage para criação, listagem, mensagens,
anexos assinados, mudança de status, leitura de tickets e aprovação/recusa de
pedidos Darcy. `dashboardService` consulta métricas administrativas de usuários,
cursos, tickets, IA/cota/saldo, demanda, scraping e segurança. Os gráficos diários
do dashboard usam `GraficoBarras` (tooltip por hover/toque/setas); a série de cadastros
é preenchida com zeros por dia de Brasília em `serie-diaria.ts`, e a migration
`20261105_user_growth_brasilia.sql` faz o mesmo na RPC `get_user_growth`. No card de custos de IA, o destaque
à esquerda é o custo do provedor atual (modelos `claude-*` somados em
`custo-modelo-atual.ts`); o total geral fica no topo da coluna "Por modelo". Sem
nenhum modelo `claude-*` no período, o destaque volta a ser o total. `systemSettingsService`
consulta/grava configuração e modo de scraping via RPCs. Autoridade real dessas
ações depende dos RPCs e políticas no banco, além do bloqueio de tela.

Confirmação no suporte (DEC-SUPPORT-001, implementação local em 11/12/2026):
`TicketChat.svelte` oferece “Sim, resolveu” e “Ainda preciso de ajuda” ao dono
quando a última mensagem é do suporte e o chamado está aberto. Os botões usam
`ticketService.sendMessage`, enviando uma mensagem comum com a escolha, visível
no histórico para usuário e equipe. O encerramento permanece com o suporte;
não há migration, RPC nova nem mudança direta de status por esses botões.
As transições já existentes de `ticket_add_message` continuam valendo.
Durante o envio, botões e composer ficam bloqueados; falhas permitem tentar
novamente, e o rascunho é preservado. Chamados encerrados não oferecem a ação,
pois a API existente bloqueia mensagens nesse estado. Os testes de interação
estão em `TicketChat.a11y.test.ts`. Implementação local, sem publicação.

### Tema, acessibilidade e navegação

No cabeçalho recolhido do fluxograma, a legenda compacta fica abaixo das
informações do curso, alinhada ao título, em uma linha no desktop (`md+`). Sua
faixa ocupa a largura do cabeçalho sem comprimir ou deslocar as ações à direita.
O mobile mantém seu layout.


`DuplaDiplomacaoModal.svelte` acompanha os tokens de tema de texto, borda e fundo,
com cores de destaque adaptadas ao claro/escuro e superfícies escuras sob `.dark`,
seguindo o padrão de `MudancaCursoModal.svelte`.


Tokens ficam em `src/app.css`, utilitários em `lib/styles/nofluxo-ds.css`,
primitivas em `components/ui`. `theme.ts` suporta claro/escuro/sistema, com escuro
padrão e persistência local. `app.html` antecipa tema/acessibilidade antes do paint.
`a11y.ts` mantém alto contraste, texto grande, Lexend, movimento reduzido e foco
mais forte. O layout possui skip link e foco no conteúdo após navegação SPA.
`components/a11y/OuvirButton.svelte` (menu de acessibilidade e `/acessibilidade`) é
só um marcador: leitura em voz alta não existe; o botão fica `aria-disabled` com o
selo "Em implementação".
Na navbar do visitante (`components/layout/Navbar.svelte`, variantes floating e
bar), o centro tem só Fluxogramas (Disciplinas saiu em #368); **Entrar** (`Button` outline) fica
à direita, logo antes de **Criar conta**, no snippet `visitorActions`. O drawer
mobile (`navbar/MobileDrawer.svelte`) segue a mesma ordem. Coberto por
`Navbar.a11y.test.ts`.
Isso documenta a implementação; conformidade WCAG integral requer auditoria.

## Campus e unidade dos cursos — 21/12/2026

`cursos.campus` e a unidade (`cursos.id_unidade` -> `unidades`, resolvida para a
faculdade ou instituto por `lib/utils/unidade.ts`) aparecem no card e no
cabeçalho do fluxograma como campus em destaque e sigla; no cabeçalho, tocar
mostra o nome completo. `/fluxogramas` filtra o campus por botões e a unidade
pela busca, que lista as unidades conforme se digita; tipo e turno ficam em
"Filtros". Os modais de curso mostram o campus. Sem dado (ou sem a tabela
`unidades` no banco), nada disso aparece.

O cookie de sessão do Supabase local tem nome próprio
(`lib/supabase/nome-cookie-sessao.ts`), porque cookies de `localhost` valem para
qualquer porta. `npm run dev:local` / `dev:prod` (`scripts/dev.mjs`) sobem
front, back e mcp_agent apontando para um banco só.

## Source evidence

Os principais pontos para reconferir esta página são:

| Afirmação | Fonte / símbolo |
| --- | --- |
| Build estático, rotas pré-renderizadas e SSR por grupo | `frontend/svelte.config.js`; `src/routes/+layout.ts`; `src/routes/(protected)/+layout.ts`; `src/routes/+page.ts` |
| Rotas e autenticação efetivas | `src/lib/guards/authGuard.ts::{isPublicRoute,guardProtectedRoute,decideProtectedRouteAccess}`; `services/auth.service.ts::{databaseSearchUser,ensureSessionBootstrapped}` |
| Perfil, cliente Supabase e consultas diretas | `stores/auth.ts`; `supabase/client.ts::createSupabaseBrowserClient`; `services/supabase-data.service.ts` |
| Parse/casamento/gravação | `services/pdf/pdfParser.ts::parsePdf`; `services/upload.service.ts::{parsePdfLocally,casarDisciplinas}`; `stores/uploadStore.ts::saveAndNavigate`; `supabase-data.service.ts::saveFluxogramaData` |
| Renderizador e status acadêmico | `components/fluxograma/layout/{FluxogramContainer,SemesterColumn,PrerequisiteConnections}.svelte`; `stores/fluxograma.store.svelte.ts`; `types/{materia,user,equivalencia}.ts` |
| Integralização e simulação | `services/integralizacao.service.ts::{getIntegralizacao,pct}`; `utils/percentual-integralizacao.ts::pct`; `utils/ira.ts::formatarIra`; `services/mudanca-curso-requisitos.service.ts`; `utils/expressao-logica.ts` |
| Plano Motor 2 e montador | `services/plano-formatura.service.ts`; `stores/plano-formatura.store.svelte.ts`; `services/grade-pool.service.ts`; `stores/grade.store.svelte.ts::montarAutomatico`; `utils/horario-slots.ts::autoMontarGrade` |
| Exportar PDF do plano de formatura | `components/plano-formatura/PlanoFormaturaView.svelte::handleExportPDF` → `utils/plano-pdf.ts` (jsPDF vetorial, entrega via `utils/grade-pdf.ts`); `PlanoFormaturaPrint.svelte` segue para Ctrl+P; dados de `plano-impressao.ts` |
| Oferta, preferências e notificações | `services/{turmas,oferta-turmas,preferencias-grade,vaga-notificacao}.service.ts`; `routes/(protected)/planejamento/grade/+page.svelte` |
| Clientes Darcy e cota | `stores/assistente-chat.store.svelte.ts`; `services/{assistente,chat}.service.ts`; `stores/darcy-cota.store.svelte.ts`; `utils/darcy-cota.ts` |
| Admin/suporte e design | `services/{ticket,dashboard,system-settings}.service.ts`; `stores/{theme,a11y}.ts`; `src/app.css`; `src/app.html`; `components/layout/{Navbar.svelte,navbar/MobileDrawer.svelte}` |

Todos os caminhos `src/...` acima são relativos a `frontend/`.

## Tests (not rerun)

Foram inspecionados configuração e arquivos de testes, sem executar a suíte
nesta exploração documental. A existência de testes não representa resultado de
execução ou cobertura completa.

- `npm run test:unit` usa Vitest. `vite.config.ts` separa projeto lógico `unit`
  (Node) e `a11y` (jsdom, resolução browser, arquivos `*.a11y.test.ts`). Os specs
  Playwright de `tests-e2e/` são excluídos da coleta unitária por `include`.
- Existem testes de `authGuard`, AuthService, autenticação das chamadas IA,
  contratos do novo chat, erros/cota e isolamento de contexto do montador.
- PDF: `pdfDataExtractor.test.ts`, `pdfPositionExtractor.test.ts`, harness e
  suites `__tests__/edge_cases.test.ts` / `all_pdfs.test.ts`. Fixtures acadêmicas
  são materiais de teste; não reproduzir dados pessoais nos documentos KB.
- Fluxograma: corrida de carregamento, lógica de expressões/pré-requisitos,
  equivalências, integralização, viewport e códigos de disciplinas.
- Grade: limites de crédito, máscaras livres, travas, limpar/reiniciar,
  prioridade/natureza, matrícula atual, pool da matriz, oferta, saldo e módulo
  livre. `horario-slots.orcamento.test.ts` cobre orçamento do solver.
- `npm run test:integration` usa Playwright Chromium, um worker, sem retries,
  `localhost:5173` e servidor `npm run dev`. Há specs de a11y, impersonação,
  setas, montagem manual, regressão mobile e exploração de login/upload/IA.
  `exportacao-setas.spec.ts` confere o PNG com conexões e o PDF "Quadro com
  conexões" com HAR fixa; `setas-tela-todas.spec.ts` confere o modo "Todas" da
  tela (setas longas presentes, APC com saídas, sem cruzar cards, sem "Também requer", hover, volta ao `off`). Em 2026-12-02, `setas-prereq.spec.ts` passou no modo
  "Todas" e falhou nos modos Diretas/Cadeia por causa preexistente: compara
  `stroke` com hex, e a tela usa `var(--edge-…)` desde os tokens de tema. No
  Node 25 local, as suítes `LoginForm`/`ExcluirConta.a11y` falham ao importar
  `stores/auth.ts` (`localStorage` global do Node).
  Specs exploratórios podem depender de ambiente/dados; revisar seus fixtures
  antes de interpretar um resultado como integração isolada.
- `npm run check`, lint, format e cobertura são scripts disponíveis. Não há
  contagem de erros de svelte-check verificada nesta revisão de fonte.

## Implementation boundaries and open questions

O [README frontend](../../../frontend/README.md) foi reconciliado com a fonte:
build estático com pré-renderização pública, fluxograma DOM/SVG, PDF no browser,
RPCs Supabase e clientes distintos de planejamento/chat. A documentação retirada
tem disposição e hashes no
[registro de retirada](../_provenance/document-retirement.csv); não deve ser usada
como guia atual de implementação.

1. `src/lib/config/routes.ts` lista catálogo/fluxogramas como protegidos e seu
   `PUBLIC_ROUTES` omite termos/privacidade. O guard efetivo tem lista diferente.
   Consumidores futuros do helper `requiresAuth` precisam conferir essa divergência.
2. Não há pasta `routes/api/` no frontend atual. Os arquivos `+page.server.ts`
   de callback/home e `health/+server.ts` conservam apenas comentários de remoção;
   o deployment estático não fornece uma API SvelteKit por requisição.
3. `plano-formatura.service.ts` comenta retorno `null` quando backend indisponível,
   mas a implementação lança erro. Documentar erro é consistente com o corpo atual.
4. O comentário de `grade-pool.service.ts::candidatosModuloLivre` ainda descreve
   busca literal no catálogo; o corpo executa busca semântica primeiro e usa
   catálogo literal apenas no fallback de falha. O fluxo documentado acima segue
   a implementação, não esse comentário.
5. O caminho cliente usa `PUBLIC_API_URL`. `config.apiUrl` tem fallback local,
   enquanto `apiRequest`
   concatena diretamente a variável pública. Confirmar env de build antes de
   diagnóstico de endpoint.
6. Novo e legado Darcy coexistem nas rotas acima. Export PNG não é export de PDF;
   gravação do estado atual e insert de histórico não são transação atômica;
   alteração manual local exige salvar no perfil para persistência remota.
7. Não foi conferida operação pública, banco aplicado, disponibilidade de RPCs,
   bucket de anexos, dados recentes de turmas, custo/cota real da IA ou sincronismo
   de preferência entre dispositivos. Esses itens permanecem verificação runtime.

## Rechecagem da base da PR

A correção upstream do link GitHub de Vinícius em `SobreNosSection.svelte` foi
incorporada da main; o diff contra main não introduz alteração de runtime nesse componente.
O README/GIF da main foi preservado, com o router de engenharia KB acrescentado.


## Comunicação e medição propostas — 08/10/2026

[Marca](../../marca-e-posicionamento.md) orienta apoio ao estudante, gratuidade e
origem/limites das recomendações. O caminho atual de PDF é local no browser;
ativação deve distinguir parse, casamento e persistência, sem token LLM presumido
por upload. Data de atualização, selo de conferência e reporte por disciplina
com retorno são critérios/backlog, não funcionalidades provadas por este texto.

As skills frontend/E2E restauradas usam os scripts/rotas atuais e diferenciam
dependências locais de Supabase/IA remotos. O plano incorpora teclado, tabelas,
texto além de cor e pesquisa de acessibilidade; não declara WCAG de todo o produto.


## Planejamento Nofluxo dos Estudos — 12/10/2026

O [plano do Nofluxo dos Estudos](../../nofluxo-dos-estudos/PLANO.md) prevê Flutter com os tokens semânticos deste frontend, MathJax/mhchem e novas páginas Svelte sob o admin para autoria, métricas e rankings futuros. A fonte `config/routes.ts::ADMIN_SCOPE_BY_PREFIX` tem fallback dashboard para novas rotas admin: papéis/guards precisam de contrato específico. Nenhuma tela, rota ou integração foi implementada; DEC-STUDY-001 e OPEN-STUDY-001 distinguem escopo de propostas.


### Contratos confirmados do app em 12/10/2026

DEC-STUDY-002 confirma app autenticado sem convidado, comentários texto/respostas/likes ocultos até responder, material baixável, testes iOS/Android nos simuladores locais e admin das novas páginas somente superadmin. Isso substitui as opções propostas no rascunho inicial; guards/renderização/rotas permanecem não implementados.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Admin futuro e Flutter usam o mesmo serviço editorial e contratos versionados de teoria/questões; teoria tem validação específica, MathJax/mhchem compartilhado com preview. Busca/catálogo editorial não expõe gabarito antes da resposta. Nenhuma tela, rota ou biblioteca cliente foi implementada. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Admin poderá mostrar coverage/deficit por tópico; agrupamentos não precisam20 questões próprias. Quantidade exigida ao aluno/diagnóstico continua aberta. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

A fundação de banco foi implementada localmente; Flutter/admin Svelte/comentários/scheduler ainda não existem. Fixtures usam MathJax, mas renderização não testada. Coverage20/inventários são SQL restritos ao backend; futuras telas precisam contrato de delivery/guard sem exposição de respostas e sem EdgeFunctions/Realtimediretos. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

O ensaio editorial lexical e de embeddings locais/hosted foi executado sobre 110 documentos/400 consultas, sem mudar o frontend Svelte, criar cliente de provider, implementar Flutter/admin ou expor projeções editoriais a alunos. Resultados medem recuperação no corpus de cinco tópicos; não demonstram UX, renderização MathJax, proteção de gabarito ou funcionamento do futuro MCP. Não houve SQL no Supabase hosted.

Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

Rodada Gemini editorial executada sobre 110 documentos/400 consultas congelados; nenhum código cliente, tela Flutter/admin, rota ou integração MCP/aluno foi alterado. O comando `npm --prefix frontend run check:boundaries` foi tentado, mas retornou `Missing script`: este checkout não possui esse script, portanto não há aprovação desse guard nesta rodada. Não introduzir cliente Edge Functions/Realtime nem interpretar benchmark editorial como teste de delivery, spoilers ou MathJax. Nenhuma migration nova ou SQL hosted.

Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Admin/Flutter consumirão os serviços exatos/de descoberta; nenhuma tela, cliente ou provider direto foi introduzido. Granularidade e aprendido/diagnóstico permanecem decisões pendentes; não confundir coverage20 com critério de conclusão.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Prerequisites orientam sem bloqueio; conclusão/domínio/revisão separados. Correção invalida evidência afetada sem apagar tentativa. CGU primeiro, Cálculo depois; child deficit20 e UI de correção ainda a definir.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Percurso avança com atividade mesmo com erros; dominado exige acurácia. Déficit editorial não bloqueia alunos. Simulado objetivo com feedback/comentários após finalizar; discursiva posterior. Nenhuma tela implementada.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Domínio80%/últimas10tentativas inclui repetição; conclusão/revisão separados. Jornada Flutter seguinte precisa delivery sem spoiler, evidência/replay/offline; timer de simulado e prática/diagnóstico ainda são contratos de experiência.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.

## Primeira jornada Estudos Flutter —13/10/2026

`nofluxo_estudos/` implementa a nova fatia Flutter/Dart, distinta do app mobile histórico. Auth usa conta Supabase compartilhada sem guest, somente stack local58421 e API58430 neste protótipo. SQLite e filas são por auth UUID; tokens usam secure storage. Slots preparados online permitem responder offline sem gabarito embutido; confirmação exige ACK válido antes de expor correção. Logout/troca de conta invalidam epochs e navegação. MathJax/mhchem bundled usa renderer sanitizado/CSP sem CDN. ColorScheme central deriva dos tokens web, com navegação e controles adaptativos.

47unit/widget tests e analyzer sem issues passaram após revisão independente: ACK de feedback, resposta sem correção, logout da Conta, sessão cacheada durante troca de usuário e configuração local incorreta ganharam regressões. Testes adicionais cobrem leitura com ACK atrasado, correção que chega após avançar, ausência de spoilers, logout offline real do SDK e double-tap em Continuar. As jornadas completas e suas revisões visuais são evidências separadas executadas: iOS67s/Android89s, além de relançamento Android com API realmente indisponível. Os testes unitários sozinhos não promovem esses gates. Telemetria compacta é obrigatória; seu contrato pertence ao backend/data/security. [Guia app](../../../nofluxo_estudos/README.md), [registro da jornada](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [revisão](../../nofluxo-dos-estudos/REVIEW-FLUTTER.json). Comentários/admin/simulado/Telegram/RPG permanecem no plano.

## Fechamento da revisão Estudos —13/10/2026

Flutter47unit/widget e analyzer0 passaram; navegação, teoria, correção, dark/XL, MathJax/mhchem, offline/contas e relançamento exigem evidência nativa específica. Svelte admin/comentários/simulado completo continuam futuros. Guard frontend check:boundaries ausente neste checkout; não foi aprovado/bypassado. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.

## DEC-STUDY-010 — Design compartilhado e operação editorial

Tokens HSL de frontend/src/app.css são fonte autoritativa para web_tokens.g.dart. scripts/design gera20papéis em light/dark, paritycheck e rejeição de entradas ambíguas; theme.dart mantém overrides dark de acessibilidade explícitos e navegação/typografia/shape nativos. O renderer inline mede o conteúdo, sem mínimo do viewport. Ver ROTEIRO-CINCO-ETAPAS.md e gates por etapa; não promover builds a produção.


## Estudos — revisão da fonte em14/10/2026

Admin Svelte /admin/estudos e app Flutter usam tokens semânticos do CSS web. Admin consulta superadmin no servidor, autoria guiada e manifests/preview, iframe MathJax opaco com scripts fixos por nonce; HTML autor escapado. Flutter tem comunidade, SQLite2 e revisões/clear de prova com fila por conta. check:boundaries ausente nesta branch é limitação registrada, sem bypass. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


## Estudos — ativação local autorizada em14/10/2026

Autorização explícita do mantenedor resolveu o gate anterior.25batches rebased e aprovados por revisão Sol fresh foram publicados somente no Supabase enrolled local:3900questões/196teorias,4096adoções,284nós/196contratos,195folhas com20/1. Taxonomia28 conserva17anteriores; chave temporária exclusiva/shared_write revogada imediatamente, chave regular inalterada. Auditoria READ ONLY preservou fingerprint original e verificou25receipts/jobs local_review/API0. Preset CGU170/5h real passou smoke de Auth/seleção/CAS/clear/score/aprendizagem final. Claude API e vetores incrementais do novo material permanecem pendentes. Registro atual: [ativação e limites](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md); artefatos em `supabase/study-content/cgu-activation-20261014/`. Status bloqueados anteriores são história datada. Sem hosted/push/merge/deploy.


Verificação complementar desta ativação:198regressões backend/20suítes e30capture regressions passaram; iOS/Android executaram o preset normal170/5h com offline/revision/clear/ACK/finish/result, aprovados por crítico de stills/motion sem bloqueios. O captor Android agora confere starttime de PID e trata somente zombie correspondente como encerrado sem sinal. Builds main normais sem defines QA restaurados, bytes privados conhecidos ausentes. Artefatos/limites e runs rejeitados em [registro de ativação](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md).


### Estudos: indexação scoped, label e polish —14/10/2026

[Registro da execução e design](../../nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md): indexSubject autoriza chave/subject/head e preserva cache/budget;2.132novos vetores/cobertura4.292, metadata-only root title sem invalidar conteúdos, pesquisa Appllama real e UI Flutter com tokens web.202regressões backend passaram; gates nativos do polish no registro. Sem Claude real ou estado hosted. Owner/consumidores desta área revisados junto da mudança.


### Guia ilustrado dos fluxos Estudos —14/10/2026

[PDF e fonte LaTeX](../../nofluxo-dos-estudos/guia-fluxos/README.md) documentam acesso, estudo, revisão, offline, simulado, comentários, autoria/admin/MCP, manutenção da árvore e telemetria. Capturas reais locais com dados sintéticos, origem e recortes registrados; telas históricas qualificadas e recursos pendentes separados. Documento de apresentação da implementação, sem mudança de runtime nem promoção a produção. Fonte e consumidores desta área conferidos no guia.


### Estudos: segunda revisão visual e movimento — 14/10/2026

[Relatório e evidências](../../nofluxo-dos-estudos/DESIGN-MOVIMENTO-20261014.md) registram a pesquisa Appllama e o polish Flutter: títulos sem duplicação, composição por tokens web, feedback semântico e transições nativas. 77 testes Flutter, 34 regressões do captor e seis jornadas locais aprovadas; builds normais reinstalados com auditoria de bytes privados. Esta atualização do owner/consumidores trata apresentação e testes; contratos de dados, Auth, telemetria, aprendizado e provedores permanecem os documentados. Não comprova deploy ou performance física.


### Estudos: logo do website e guia LaTeX revisado —14/10/2026

[Guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md): PDF de 28 páginas, capturas da segunda revisão e quadros/vídeos de navegação. Wordmark do frontend aplicado a Login/Conta com fonte local e cores dos tokens;79 testes Flutter e 36 regressões de captura aprovados. Corrida ps/proc ao encerrar o recorder Android corrigida com rechecagem limitada e proteção contra PID reutilizado. Builds normais reinstalados. Mudança de marca/apresentação e documentação, sem alteração dos contratos de aprendizado, Auth, editorial ou telemetria. Owner/consumidores revisados nesta superfície.


Refinamento de marca no [guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md),14/10/2026: NOFLX sem UNB; acesso com “dos Estudos”, sem repetir NoFluxo. Sete testes afetados/analyzer e jornadas motion-r11 nas duas plataformas aprovados; PDF e capturas atualizados. Owner/consumidores conferidos; mudança de apresentação local, sem novos contratos de dados ou estado hosted.


[Crítica visual independente dos Estudos](../../nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md),14/10/2026: três subagentes, pesquisa live Appllama e confronto com fonte/capturas. Hierarquia, estados e identidade ainda precisam refinamento; direção proposta, sem alteração de runtime ou contrato. Owner/consumidores revisados; testes técnicos anteriores não encerram aceitação estética.

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança.

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: agrupamento de percursos — 17/10/2026

DEC-STUDY-015: `CourseGroup` classifica por `kind` publicado, com Universidade, Concursos e fallback Outros percursos. `SubjectsScreen` mantém Todos, filtros com contagens e seções; `courseCatalogEntries` fornece filhos separados à lista lazy, com cartões compactos e layout empilhado em fonte grande. `StudyPrefs.courseGroup` persiste por conta/aparelho e filtra também o candidato a Continuar; recompensas continuam globais. Não há inferência por título, nova taxonomia SQL, API ou mudança de autorização. Vazio é recuperável por Ver todos os percursos. [Contrato e verificação](../../../nofluxo_estudos/README.md#agrupamento-de-percursos-dec-study-015); jornada nativa usa fixtures sintéticas, sem prova de publicação dos exemplos. Owner e consumidores project/security revisados nesta superfície; drift prévio de outras áreas preservado.


### Estudos: piloto de Cálculo 1 — 17/10/2026

[Relatório do piloto](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md): leitura produtiva
restrita à ementa MAT0025; seis teorias e exatamente 30 questões do primeiro tópico
em `supabase/study-content/calculo1-unidade1-20261017/`. Verificações offline e revisão
independente executadas. Revisão 2 refez os mesmos 30 itens pelas quatro listas,
quatro imagens do teste e duas fotos da P1; guia geral v3.0 encaminha ao perfil
universitário, com prática deliberada, dificuldade matemática e adaptação ABCDE
explicitadas. Revisão 1 permanece histórica e não é retroaprovada. Sem escrita
em banco, indexação, API paga ou publicação. Scripts/pacote pertencem a data; consumidores
conferidos para parser/learner, leitor Flutter, fonte, segurança e operação.
Snapshot renovado só para os caminhos deste piloto; drift de trabalhos simultâneos
não é promovido a revisão ou aceitação.


### Estudos: unidade 1 de Cálculo 1 concluída — 18/10/2026

Atualiza o escopo do piloto acima: seis teorias e 180 questões (30 por tópico),
180 resoluções destinadas ao aluno e 720 refutações. [Relatório atual](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md).
Guias geral v3.1 e universitário exigem explicações completas. Revisão cega inicial
por tópico e releitura integral após correções têm hashes em `reviews/unit1/` do
pacote. Dois lotes offline encadeados respeitam o limite de 100 conteúdos (96+90).
Parser/learner/ACK e ausência de spoilers foram testados; leitor Flutter/MathJax
renderizado a 320/390 px, com contenção de fórmulas largas. Ementa deriva da consulta
readonly anterior. Sem nova consulta produtiva, SQL, importação, indexação, API paga
ou publicação. Data é dono; consumidores de parser, aluno, leitor, fonte, segurança
e operação foram conferidos. Snapshot só deste escopo; drift simultâneo permanece separado.


### Estudos: composição orientada ao estudo —14/10/2026

[Terceira revisão visual](../../nofluxo-dos-estudos/DESIGN-COMPOSICAO-20261014.md): arte original por tokens web, currículo antes de utilidades, teoria→prática→correção, progresso por IDs canônicos/release compatível, estados vazios e loading reconhecíveis. Owner/consumidores revisados; contratos de dados/Auth/ACK/domínio/analytics continuam os existentes. Evidência de simuladores e source/testes separada de publicação/produção; anterior406df2d21 publicada, revisão atual local. Gates e limites específicos no relatório/ledger.

### Estudos: guia visual edição 3 — 14/10/2026

[Guia PDF e LaTeX atuais](../../nofluxo-dos-estudos/guia-fluxos/README.md): somente a composição atual do Flutter, capturas nativas e quadros de navegação; administração/MCP por esquemas identificados. 28 páginas renderizadas e revisadas, fontes incorporadas e referências resolvidas. Owner e consumidores conferidos quanto à apresentação dos fluxos; esta edição não altera código, contratos, banco, permissões ou estado hosted. Evidências e limites em verification.json; checks do app reutilizados do ledger da composição atual.

### Estudos: provas anteriores e candidato editorial staged —14/10/2026

[Registro e pacote para revisão](../../nofluxo-dos-estudos/CGU-PROVAS-ANTERIORES-STAGED.md):35referências oficiais/gabaritos finais,57propostas (14revisões/43novas) em31tópicos, solves Sol e correções de redação/rating/família. Uma triagem heurística percorreu3.900questões; não se confunde com revisão semântica de todo o banco. Stage/preview/MCP local, chave restrita read/stage/official_import; estado publicado e budget preservados, Claude/API pendente. Owner e consumidores conferidos quanto aos contratos de fonte/família/objetivo, publicação, learning evidence e apresentação; nenhuma mudança runtime do app/backend ou hosted.


### Estudos: benchmark histórico e revisão integral staged — 14/10/2026

[Revisão integral e limites](../../nofluxo-dos-estudos/CGU-BENCHMARK-BANCO-STAGED.md): 46 âncoras oficiais verificadas, 3.900 decisões individuais com revisão final Sol, 3.763 propostas em 39 lotes staged/preview locais e 137 itens mantidos. 2.267 itens mudam enunciado ou alternativas; 94 propostas mudam só proveniência e preservam payload/evidência de aprendizagem. Rubrica por dimensão, objetivos e versões exatos; revisões conscientes das versões anteriores e histórico de rejeições explícitos. O painel intencional não demonstra frequência, holdout, calibração empírica ou fidelidade de prova completa. Banco publicado, budgets, receipts e heads preservados por auditoria READ ONLY; Claude/API pendente, sem hosted/push/deploy. O candidato anterior de 57 propostas permanece separado, com 14 sobreposições documentadas.

Consumidor conferido: conteúdo publicado do aluno e apresentação atual preservados; propostas não aparecem no app até futura ativação autorizada. Sem alteração Flutter/Svelte nesta campanha. Guard check:boundaries indisponível nesta branch, comando tentado e limitação registrada.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): o owner SUB-frontend conferiu os helpers Flutter `journey_test.dart`, `community_journey_test.dart`, `motion_journey_test.dart`, `cold_resume_test.dart` e seus coordenadores em `tool/`. As jornadas de aprendizagem r2 passaram no Android em 110,156 s e no iOS em 108,465 s, com driver e captura concluídos e release fixado em `846d5609-2aa8-56a9-aec5-36db88d0fcdd`, vinculado ao índice congelado. As provas incluem teoria, prática, correção, offline e fronteira de conta. As jornadas de comunidade e simulado passaram no Android em 79,009 s e no iOS em 77,731 s. Os três pareceres visuais independentes aprovaram o escopo observado das quatro jornadas, com limites explícitos para vídeos parciais, dark/texto ampliado e ausência de fórmulas LaTeX/SVG. As falhas anteriores dos harnesses e a recuperação continuam históricas.

`StudyController.prepare`, em `lib/data/controller.dart`, reconsulta e valida a sessão online e a evidência dos slots pendentes, preservando fila, ACKs e releases antigos compatíveis. JSON ou slots inválidos, 401/403 e troca de conta não viram fallback offline. `test/session_cache_release_test.dart` cobre as regressões tardias; os logs registram 114 testes Flutter, 12 focados e analyzer sem issues. Essa correção e as provas de API, modos e indexação estão verificadas, sem equivaler à aceitação de processo frio.

A continuação fria Android passou mantendo o checkpoint original após uma falha retida; houve encerramento dos processos anteriores, novo PID, mesmo container, evento/corpo exatos, restauração sem spoiler e envio, ACK e histórico únicos. O harness de resume mudou para revelar o controle de sincronização sob uma lista longa; não se declara identidade dos binários prepare/resume. A continuação iOS r3 também passou: PID original 14339 e resume 54398, sem novo prepare, com mesmo evento/corpo e simulado. O driver de prepare está indisponível e o término original não foi explícito; ausência observada e inspeção do checkpoint sustentaram a recuperação. Os builds normais foram restaurados nas duas plataformas; a revisão independente combinada concluiu 109 checks pass e zero bloqueios. `capture_mobile_evidence.py` coordena captura limitada em loopback e filtra o ambiente entregue às ferramentas nativas. `public_question_answer.dart` escolhe somente campos públicos e rejeita gabaritos, com dez testes; `reveal_account_sync.dart` tem regressão de conta com lista longa. A suíte posterior passou em 125 testes Flutter e o analyzer focado não encontrou issues. Os helpers `run_cold_proof.py`, `resume_cold_proof.py` e `restore_normal_builds.py` têm 29 testes host registrados, após a correção da descoberta da VM. Não houve mudança de fluxo Svelte nesta etapa. Claude permanece pendente; o fechamento da KB cabe ao root, com inventário, check e snapshot; o registro vinculado concentra os artefatos e as limitações.

Os builds normais foram lançados com entrada `lib/main.dart`, sem defines QA nem driver, e as duas homes foram vistas. `check:boundaries` foi tentado, mas o script não existe neste checkout; a falha está registrada e não há alteração de cliente Svelte. A restauração preservou dados apesar da relocação do caminho iOS; os detalhes e limites do scanner estão no registro.


### Consolidação Estudos — 18/10/2026

Mantidos agrupamento e apresentação atuais do design; integrados revalidação de sessão em cache, busca do catálogo, filtros de progresso, fechamento de modal e helpers de retomada. Os testes antigos foram ajustados aos marcadores e textos atuais, mantendo as provas de isolamento e ausência de envio. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

### Estudos: runtime produtivo e Cálculo 1 — 18/10/2026

DEC-STUDY-016 e [registro de execução](../../nofluxo-dos-estudos/CALCULO1-PRODUCAO.md):
24 migrations ensaiadas em PG15.8 e aplicadas por bundle com verify_chain full/ok,
role study_learner sem privilégios editoriais, RLS por usuário autenticado e
exclusão de dados de aluno no ciclo Auth. Runtime separado na porta3326, target
explícito studies-api e hostname autorizado; all mantém os três alvos anteriores.
Publicação universitária distingue revisão independente de campanha CGU e sela
seis tópicos/180 questões/seis teorias; guias exigem resoluções para o aluno.
33 verificações de serviço/banco isolado (60 respostas), seis negativas, sete HTTP
com mocks e 1.122 regressões backend passaram. Owner/consumidores revisados para
fonte, SQL, Auth, leitor/app e operação. Os186 conteúdos estão publicados; HTTPS público serve commit4f4f486d1,
27 checks reais de API/60 respostas e uma jornada iOS passaram. Exclusão dos dois
usuários sintéticos preservou o conteúdo. Build normal sem QA instalado/iniciado;
recibos e limites (comunidade/simulados ausentes, sem publicação em lojas) no registro.
Aceitação limitada ao core de estudo; fonte, ensaio e produção têm provas separadas. Drift simultâneo
fora deste escopo permanece preservado.


### Estudos: contexto e proposta na abertura do guia — 18/10/2026

DEC-STUDY-017: o [guia de fluxos](../../nofluxo-dos-estudos/guia-fluxos/README.md)
passa a explicar a reunião relatada pelo mantenedor com a diretora do Centro de
Tecnologia da UFRN, a continuidade do uso durante o semestre e a união com o app
CGU de Otavio. Duas páginas de abertura apresentam prática, explicações,
repetição espaçada e gamificação, além de gratuidade universitária e proposta
futura de R$ 5 por matéria/R$ 15 por concurso. Valores sem periodicidade definida;
sem cobrança implementada. A diretriz de marca registra essa proposta específica,
sem mudar a gratuidade do planejamento acadêmico. Estado final do guia passa a
reconhecer Cálculo 1/API em produção e preserva a origem local das capturas.
Revisão documental dos owners/consumidores; nenhum runtime, pagamento ou deploy
é alterado. Compilação, PDF renderizado e fontes editáveis no recibo da edição.


Reorganização do [guia de fluxos, edição 5](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026: Parte I reúne jornada, design, navegação e movimento do estudante;
Parte II fica ao final, com três páginas que explicam criação de percursos,
referências e guias de IA antes das operações administrativas A01–A07.
Edital oficial/retificações delimitam concursos, com provas identificadas para
calibrar a forma de cobrar; ementa e materiais fornecidos pelos estudantes
orientam cursos universitários. A explicação foi conferida nos guias geral e de
matemática: perfis distintos, resoluções/distratores, revisão cega e publicação
vinculada à versão. Documentação de processo, sem novo upload no app, geração
autônoma, autorização editorial ou runtime implementado. Owner/consumidores
conferidos; capturas e evidências de aplicação conservam seus escopos anteriores.


Expansão do [guia de fluxos, edição 6](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026 (DEC-STUDY-018): divulgação nas salas de Cálculo 1 apresenta o app e
o planejamento no site; gratuidade para parceiros, UnB como início pretendido,
pilotos em outros campi e negociação institucional após uso demonstrável.
A proposta de histórico acadêmico explica conferência de instituição/vínculo e
reaproveitamento dos dados na mesma conta do site, com revisão pelo estudante.
Importação existente não comprova autenticidade ou matrícula ativa; elegibilidade
integrada e contratos permanecem propostas. Owner/consumidores revisados: nenhuma
mudança de autenticação, upload, pagamento, runtime ou produção nesta edição.


Transferência complementar para `Documents/GitHub/NoFluxo`, 19/10/2026:
[registro](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Integrados
runtime/API produtiva e configuração do app dos commits originais 4f4f486d1/7613a2b46,
registro/evidências de Cálculo 1 e guia edição 6, incluindo DEC-STUDY-016–018.
As melhorias já presentes na branch privada e as histórias anteriores foram
preservadas. Owner/consumidores revistos para merge de fonte e documentação;
nenhuma credencial, banco, migration remota ou novo deploy nesta transferência.

## Segurança de comentários do Estudos — 19/10/2026

**Fonte (derived-code).** Site: página pública `frontend/src/routes/estudos/regras` (em `PUBLIC_ROUTES_EXACT` de `authGuard.ts`, `lib/config/routes.ts` e `sitemap.xml`), com links em `estudos/privacidade` e `estudos/suporte`; aba **Moderação** em `frontend/src/routes/(protected)/admin/estudos/+page.svelte` com `lib/components/admin/ModerationQueue.svelte` e `lib/services/studies-admin.service.ts` (fila, motivos, bloqueios, selo de atraso, suspensões; a aba avisa quando `/studies/admin/*` responde 404 na API de produção). App Flutter (`nofluxo_estudos/`): `lib/data/comment_filter.dart` + `comment_filter.g.dart` (gerado, paridade com o filtro do backend), `api.dart`/`controller.dart`/`store.dart` (status da comunidade sem cache persistente, bloqueios, aceite), `lib/ui/community.dart` (denunciar, bloquear, excluir o próprio comentário, aceite das regras, ocultação dos botões quando `comments=false`) e `links.dart` (`StudyLinks.rules`). Testes presentes: `authGuard.test.ts`, `nofluxo_estudos/test/comment_filter_test.dart` e `community_safety_test.dart`.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Preparação opcional de Cálculo 1 — 19/10/2026

`nofluxo_estudos/lib/ui/curriculum.dart::OptionalPreparation.fromTree` valida a unidade e a lista exata de tópicos da subárvore declarada pelo backend. `preparation_ui.dart` e `screens.dart` mostram Revisar pré-cálculo, Testar meus conhecimentos e Ir direto ao curso antes de Funções. O diagnóstico continua autenticado por tópico: dez questões distintas e ao menos oito acertos para Conhecido, usando `progress.known` do servidor. O curso pode ser acessado sem testar ou atingir essa meta.

`StudyPrefs.skippedPreparation` armazena apenas a escolha reversível de navegação, por conta/aparelho; não cria tentativa, conhecimento ou XP. Entrada rápida e percurso respeitam a preferência; a preparação permanece recuperável. A árvore observa o epoch da conta, descarta respostas antigas e recria a projeção após troca de usuário. O cartão Simulado CGU aparece apenas para tipos de concurso. A fatia foi verificada com sete regressões focadas, analyzer e jornadas sintéticas iOS/Android, nos limites descritos em `docs/nofluxo-dos-estudos/PRECALCULO-JORNADA-20261019.md`. Conteúdo e grading reais publicados exigem evidência operacional separada; a jornada visual utiliza destinos sintéticos.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. As verificações nativas em `native-ios/verification.json` e `native-android/verification.json` passaram com Auth/API produtivos, preparação opcional, diagnóstico, explicação após resposta e leitura de teoria. O teste final tem SHA256 `b2d9cc4b4f9047d3b1095d6d84c7993efedbb5deb5e64860e57ddc721f3428a8`; somente seu harness recebeu correções de navegação/espera. A falha inicial foi preservada em `native-ios-initial-navigation-harness-failure.json`; seis frames selecionados têm hashes em `screenshots-verification.json`.

## Exclusão de conta autoatendimento — 19/10/2026

**Fonte (derived-code).** Página pública prerenderizada `frontend/src/routes/excluir-conta/` (acessível deslogada, exigência do Google Play; liberada em `authGuard.ts`) com a máquina de estados em `frontend/src/lib/components/conta/ExcluirContaFluxo.svelte`. Serviços: `conta-exclusao.service.ts` (regra "na dúvida, perguntar o status"; depois do ban o cliente nunca retoma sozinho), `reautenticar.ts` (senha/Google/código por e-mail, grava `user_id_esperado` antes e compara o `user.id`; não usa `authService.signIn` nem registra listener) e `reauth-callback.ts` (ramo `reauth=1` de `/auth/callback`, sem criar linha em `public.users`). Ajustes em `LoginForm.svelte`, `post-login-redirect.ts` e nas páginas `estudos/privacidade`/`estudos/suporte`; o app Flutter aponta para a página em `nofluxo_estudos/lib/data/links.dart`. Testes presentes (Vitest e a11y): `conta-exclusao.service.test.ts`, `reautenticar.test.ts`, `reauth-callback.test.ts`, `ExcluirConta.a11y.test.ts`, `CallbackReauth.a11y.test.ts`. A verificação visual em navegador/simulador **não foi feita** por esta revisão.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos pendentes (só o mantenedor obtém): `JWT_EXPIRY` do projeto, retenção de backup/PITR, SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), termos dos provedores de IA e payload do `mcp_agent`, e-mail da conta-sentinela editorial, preflight de colunas suspeitas (plano §5.3). **Item aberto (bundle).** `supabase/prod-apply/` contém um bundle avulso, `study_chain_4fda74fbaabd.psql` (0001-0021, 0024-0026, 0028; **sem 0027 e sem 0029**), que **não deve ser aplicado**. Falta regenerar o bundle correto (`study_chain_f41da1264b9d.psql`, com 0027-0029) com `scripts/studies/build_prod_apply.py`, o que aguarda OK explícito do mantenedor; sem `--prune-stale` sem esse OK. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. **Ordem de produção planejada (adendo v2, linha 4):** API de estudos com a allowlist da 0027 -> migração `public` `20261018_exclusao_conta.sql` no SQL Editor -> backend principal com `ACCOUNT_DELETION_ENABLED=false` -> bundle `study` 0027-0029 -> smoke -> flags. Runbook completo (preflight, sentinela, `pg_cron`, contas demo): `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

[Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): `AnswerExplanationButton` abre uma gaveta inferior pós-ACK, com indicador no topo, navegação por setas embaixo, seleção Resolução/Alternativas e passos conservados por seleção. `ExplanationDocument.parse` reconhece `---` e `:::concept`, preservando conteúdo legado, matemática, código e marcadores malformados. `RichStudyText`/`TheoryReader` animam somente o visualizador, com fórmulas inteiras, opção imediata e movimento reduzido. Histórico e ACK locais permitem reabrir explicações já sincronizadas; tentativa ainda pendente não as libera. Fonte revisada, parser14/14/analyzer0; prévia nativa e aceite final registrados separadamente no documento. O mantenedor aprovou a prévia e autorizou o deploy depois dos checks; a implantação ainda precisa de recibo operacional.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): a nova projeção pós-ACK está disponível na API produtiva. O visualizador em gaveta tem fonte `7acfca6`, 286 regressões Flutter, analyzer e jornadas nativas sintéticas aprovados; os builds debug normais iOS/Android passaram. O smoke HTTP produtivo verificou feedback/alternativas, sessão e histórico, mas não substitui jornada nativa autenticada produtiva. Capturas do documento permanecem sintéticas; não houve publicação em loja nem alteração dos 1.020 itens do curso.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

[Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): o formato existente `---`/`:::concept` foi aplicado somente às 30 resoluções corretas do candidato; as 120 refutações e os demais campos permanecem intactos. O teste Dart percorre as 30 soluções com parser/sanitizador reais; a renderização em Chromium cobre claro390/1× e escuro320/2×. É evidência local de conteúdo/HTML, sem nova UI, jornada nativa produtiva ou publicação. A disponibilidade produtiva anterior do visualizador não disponibiliza o piloto.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

A ampliação aceita em DEC-STUDY-022 é de conteúdo: as 1.020 resoluções corretas usam os marcadores já suportados pela gaveta, sem alterar o código de interface. As 4.080 refutações mantêm seus textos; a API continua entregando feedback somente depois do ACK e a revisão histórica permanece vinculada à tentativa.

`nofluxo_estudos/test/calculo_steps_course_test.dart` exercita os bancos completos pelo parser real. Passaram 1.035 testes Dart, incluindo os testes existentes do parser, e o analyzer ficou limpo. `check_calculo_steps_course_render.cjs` verificou 6.166 blocos/18.966 expressões SVG/68 capturas com sanitização, `readerHtml`/CSS e MathJax reais, em claro390px/1x e escuro320px/2x, prosa/conceito. A prova é estática por bloco; não repete a animação em todos os blocos nem uma jornada nativa autenticada em produção. Não houve alteração de frontend Svelte nem publicação em loja nesta fatia.

[Registro, recibos e limites](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


#### Execução produtiva das resoluções corretas — 19/10/2026

A atualização posterior à fonte local foi implantada pela imagem imutável
`sha256:d9e8b3894a97c8a5278f570812b3a608f29c868627435405209514a8ddfde46d`,
fonte `855a221cc19deaf76ecb5b73af2eb253da7c4549`, preservando configuração fora da
imagem e comentários/moderação. Migration 0030, prepare/dry-run com rollback,
revisão operacional, publicação da release `1bcb8345-4c45-5b65-8845-67f2f37d3e87`,
repetição idempotente e releitura têm recibos separados. O dry-run teve lock de 42,253 s
e a publicação 42,489 s; não há garantia de interrupção zero ou de duração máxima.
Os dez fingerprints produtivos eram de tabelas vazias; a preservação com histórico
não vazio foi exercitada separadamente no scratch.

O smoke autenticado passou 34 tópicos/1.020 questões públicas sem spoilers e 68 respostas
(34 corretas/34 erradas), cada uma com a resolução e quatro refutações exatas, além
de replay, recuperação, histórico e isolamento. A consulta usou `limit=100` para 68 registros, sem
travessia de múltiplas páginas nesta execução. Duas contas sintéticas
foram excluídas e a limpeza foi verificada. A amostra de feedback é de dois itens
por tópico; revisão matemática/mapeamento dos 1.020 e renderização estática integral
continuam evidências próprias. Nenhuma publicação em loja ou nova jornada nativa
autenticada produtiva foi realizada. DEC-STUDY-022 está `verified-production` para
API e conteúdo; os estados pendentes na seção anterior descrevem o checkpoint
de fonte anterior à execução.

[Recibos e limites finais](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


### Cálculo 1: carregamento e hashes canônicos em lote — 20/10/2026

O app consulta árvore e progresso em paralelo para a mesma conta. A correção é interna ao backend/SQL, sem alteração de telas/Dart. O mesmo par HTTP, com lock por usuário conservado, passou de mediana 6.947,738 para 2.085,242 ms (69,99% menor), três amostras por etapa; o primeiro par posterior 4.100,055 ms está incluído. Árvore/progresso públicos foram iguais antes/depois. São observações HTTP, sem nova jornada nativa, percentil ou prova de capacidade.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


### Plano de Formatura: exportar PDF pela impressão — 27/10/2026

Issue #313. "Exportar PDF" em `/plano-formatura` deixou de fotografar o canvas
xyflow (html2canvas + jsPDF carregado de `esm.sh`), que só capturava a área
visível do zoom/pan e herdava o fundo escuro do tema. Agora chama
`window.print()`; `PlanoFormaturaPrint.svelte` fica oculto na tela, é movido para
o `<body>` e, em `@media print`, é o único filho visível: o plano inteiro por
semestre (em curso + planejados, slots de optativa/complementar incluídos), em
A4, com cores fixas claras independentes de `.dark`. Rótulos de semestre, horas e
% integralizado vêm de `plano-impressao.ts`, compartilhado com o
`PlannerSvelteFlow`. Testes unitários em `plano-impressao.test.ts`; PDF conferido
localmente via Playwright (Chromium, tema dark) numa rota scratch com dados
falsos, não na rota autenticada nem em produção.

O canvas (`PlannerSvelteFlow`) desenha também os slots de optativa/complementar,
pelo nó `SvelteFlowSlotNode` (que usa o `SlotCard` da visão em lista). Antes só as
matérias com código viravam card, e o cabeçalho do semestre somava as horas dos
slots: "420h" com 180h de matérias visíveis. O % integralizado por semestre de
`calcularIntegralizacaoPorSemestre` usa `pct()` (para baixo; 100 só sem horas
faltando), como as barras do fluxograma.

### Plano de Formatura: PDF vetorial como o do Montador — 26/11/2026

Branch `feat/plano-formatura-pdf-vetorial` (a partir da `main`). O botão
"Exportar PDF" passa a seguir o esquema do PDF do Montador de Grade da
`release/v2.4.0`: `utils/plano-pdf.ts` desenha o PDF a partir dos dados
(`montarSemestresImpressao`), com jsPDF + jspdf-autotable — A4 retrato, sempre
claro, uma tabela por semestre (faixa laranja = crítica, azul = optativa),
cabeçalho/rodapé no padrão do `grade-pdf.ts` e paginação. Um `Dialog` gera o
arquivo ao abrir e oferece Compartilhar (Web Share) / Baixar / Visualizar,
reaproveitando a entrega de `grade-pdf.ts` (copiado verbatim da release, junto
com o teste, para o merge da release não conflitar). `PlanoFormaturaPrint`
continua montado para quem imprime com Ctrl+P. Testes: `utils/plano-pdf.test.ts`
(modelo + geração real em Node) e fiação em `plano-formatura-pdf.test.ts`. PDF de
amostra conferido localmente com dados falsos; sem verificação na rota autenticada
nem em produção.

## Revisão de primeiro acesso e prévia CGU — 2026-11-01

Onboarding Flutter em `StudySetupScreen`, guard após disponibilidade real do perfil, duas perguntas Concursos/Faculdade e multisseleção do catálogo autorizado. Preferência portável em metadados da conta, edição em Conta, escolhidos primeiro e catálogo restante explorável. Pesquisa Appllama 26 imagens/2 vídeos; 364 testes Flutter aprovados, quatro skips, analyzer limpo e jornadas nativas iOS/Android aprovadas. O novo binário ainda não foi distribuído. A árvore mostra `content_notice` quando a API identifica prévia CGU.

Detalhes e limites: [primeiro acesso](../../nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) e [prévia CGU](../../nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md). Esta nota revisa apenas os caminhos desta entrega; não renova evidência de áreas alheias.


## Carregamento e retorno do background — 02/11/2026

`AuthGateway.accessToken` é a barreira usada por `StudyApi.request`; o gateway Supabase renova JWTs expirados ou a até 60 segundos de expirar antes do envio. Uma resposta 401 pode renovar e repetir o pedido uma vez. `StudyController.get` compartilha leituras concorrentes do catálogo, árvore, progresso, revisões, histórico e download por tópico, com cópias independentes e reutilização em memória por até 30 segundos (24 entradas). Refresh explícito ignora a cópia; ACKs de estudo, POSTs, troca de conta e retomada invalidam a reutilização.

`StudyApp` distingue background real de `inactive` transitório e preserva o router na retomada. `StudyRecovery` permite que `LoadView`, teorias, revisões e estatísticas com falha tentem carregar novamente sem toque. Estatísticas revelam cada fonte assim que termina. A fila de respostas e os IDs não são reconstruídos. Evidência e limites: [revisão delimitada](../_provenance/LOADING_RECOVERY_20261102.md).


## Superfícies das respostas e rolagem da explicação — 02/11/2026

O leitor MathJax embutido usa fundo nativo/HTML transparente, permitindo que a própria alternativa mostre sua cor de seleção/resultado. `ExplanationDrawer` mantém uma única rolagem Flutter (`SingleChildScrollView` com o controller da gaveta) e o rodapé separado. `ResizeObserver` atualiza a altura do conteúdo após mudança real de layout, com arredondamento/margem de 2 px, geração verificada e sem novo typesetting. O leitor independente de teoria conserva sua rolagem e fundo da página.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).

Pós-voo da prévia CGU, 02/11/2026: publicação e rollout verificados após CI, com o mesmo selo do snapshot. Catálogo autenticado retorna CGU (validação pendente) e Cálculo 1; o curso anterior, sua taxonomia e os dados de estudo foram preservados. Namespace separado para as taxonomias locais evita sobrescrever dependências publicadas. Somente o Studies API recebeu nova imagem; UI de primeiro acesso ainda é fonte local e não houve submissão de loja ou merge. [Recibo delimitado](../../nofluxo-dos-estudos/evidence/cgu-production-20261102.json).


Preparação da entrega Estudos 1.0.3/build24 (02/11/2026): integra as correções de
carregamento/sessão e leitor/explicações com a base de primeiro acesso. Push e
submissão às lojas autorizados pelo mantenedor. Evidência de fonte/testes,
artefatos assinados e estados de loja são distintos; ver
[recibo delimitado](../_provenance/STORE_RELEASE_1_0_3_20261102.md).

Pós-voo 1.0.3/build24: Apple `WAITING_FOR_REVIEW` com liberação automática após
aprovação e Google production24/commit aceito, hash do bundle conferido.
Disponibilidade pública depende das lojas; [recibo](../../nofluxo-dos-estudos/store/release-receipt-20261102-1.0.3.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

Nenhuma tela mudou no piloto de transcrição. A leitura de `nofluxo_estudos/lib/ui/reader.dart` identificou a barreira atual para imagens/SVG; fidelidade de arquivo não prova compatibilidade do aluno. Proposta exige hold `blocked_unsupported_media` até implementação/renderização verificada. Fórmulas de um caso do piloto foram inspecionadas com KaTeX, sem aceite geral do app. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Consumidor conferido para o formato `---`/`:::concept` das resoluções. O parser Dart real reconheceu quatro passos e um conceito no exemplo PF2025Q75. Não houve mudança de tela, leitor, ACK ou cache; figuras do arquivo local não demonstram compatibilidade de mídia no app ou publicação de conteúdo. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.


## Concursos e estatísticas — revisão pontual 04/11/2026

No Flutter, unidades/tópicos abrem estatísticas por pressão longa e a questão usa botão de gráfico. As abas pedidas são No app/Nas provas; há filtro por prova, base parcial/relacionada, estados de ausência/erro, ordenação de irmãos e preferência por conta/percurso. Fonte, testes nativos e build não representam distribuição nas lojas. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): Gráficos locais da gaveta: anel de acerto, ranking de erro/ocorrência, comparação por prova, mapa de calor e dispersão frequência × dificuldade. Barras/células mudam o filtro existente; pontos/legendas mostram os valores. Usa só o payload existente e a paleta/tipografia atuais, sem dependência de charts nova. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).


## Project Agave — alteração pontual de identidade (04/11/2026)

DEC-STUDY-031 renomeia somente o app de estudos e suas referências visíveis,
preservando design tokens, fontes, ícone, navegação e identidade de instalação.
Nome em Android/iOS, wordmark, consentimento, suporte/regras/privacidade e
materiais das lojas foram alinhados na fonte. IDs OAuth, banco local, chaves de
autenticação e a conta compartilhada não mudam. A seleção de IPA valida um único
artefato independentemente do nome do arquivo, mantendo os guards existentes.
[Escopo, testes e limites](../../nofluxo-dos-estudos/PROJECT-AGAVE.md). Versão
1.0.6/build27 preparada localmente; nenhuma nova submissão/implantação nesta fatia.
Esta revisão não renova o restante do dossier.

## Project Agave — respostas locais e cache de estudo (06/11/2026)

Prática, diagnóstico, revisão, edições do simulado e conclusão de leitura usam
a fila SQLite por conta antes de liberar a interface. O envio reaproveita o UUID
do evento e drena em ordem, independentemente da telemetria. A abertura do app,
a retomada, o temporizador e a ação manual retomam a fila. O ACK persistido
atualiza a tela aberta e libera gabarito, explicação e recompensas conforme o
contrato do servidor. No simulado, edição e limpeza preservam a sequência CAS e
o encerramento aguarda a fila de respostas antes da nota oficial.

O cache em memória limita a 24 projeções por conta. Catálogo, árvore e download
reutilizam leituras por até dois minutos, estatísticas agregadas por um minuto
e progresso/revisões/histórico por 30 segundos. ACKs invalidam progresso,
revisões e histórico, preservando conteúdo publicado e estatísticas agregadas
ainda válidos pelo TTL. Estatísticas por questão ficam apenas em memória.
O cache SQLite anterior continua sendo a recuperação de conteúdo em falhas
transitórias. Telas cobertas adiam novas leituras de recompensas até reaparecer.

### Carregamento de páginas, revisões e listas locais

Estudar, árvore, unidade e teoria mostram a cópia SQLite da conta enquanto
a leitura autorizada atualiza a tela. A unidade solicita resumos e contagem
de questões, e a leitura solicita uma aula. O botão de download mantém a
cópia completa para acesso offline. Histórico carrega páginas de 20 itens e
busca o detalhe aceito sob demanda, reaproveitando ACK e sessão locais ou
um detalhe salvo. Estatísticas usa apenas data e acerto da amostra recente,
mantendo o dia no fuso do dispositivo. Revisões compartilha a consulta de
contagens. As rotas e os formatos anteriores servem de compatibilidade.

A atualização do SQLite para v3 indexa as sessões e simulados existentes
sem alterar seus corpos. Conta lê os resumos e o total da fila, e a busca
por uma sessão filtra pelo percurso, tópico, modo e slots pendentes no índice. Simulado recém-criado
usa a resposta já validada e registrada pelo servidor na abertura inicial.
Curtir atualiza a linha local e reconcilia a contagem do ACK, com reversão
quando o envio falha. O leitor carrega MathJax quando há delimitadores de
matemática, mantendo o mesmo CSP, sanitização e protocolo de prontidão.


## Card "Conectar SIGAA" no upload (EPIC #394, F5) — 28/11/2026

`/upload-historico` monta `ConectarSigaa.svelte` no estado inicial, acima da área de envio do PDF. O card só renderiza quando `GET /sigaa/status` responde `disponivel: true` (conta da UFRN e integração configurada); para a UnB, ou se o status falhar, não renderiza nada. "Conectar SIGAA" pede a URL ao backend e abre a UFRN em outra aba; como o `redirect_uri` atual é `mobile.sti.ufrn.br`, o aluno cola o endereço de retorno (ou só o código) e o card conclui com o state guardado. Se o `redirect_uri` for a própria página, o card navega na mesma aba e, na volta, tira `code`/`state` do endereço com `replaceState` antes de concluir. Cliente da API e leitura do retorno em `lib/services/sigaa-conexao.service.ts`. Testes: `sigaa-conexao.service.test.ts`, `ConectarSigaa.a11y.test.ts` (fluxos e axe) e o contraste do card em `uploadTema.contrast.test.ts`. O texto da página e o link do SIGAA no modal de ajuda seguem a universidade da conta (`dadosUniversidade`, `lib/config/universidades.ts`); a dica do dropzone é neutra.

## "Importar histórico do SIGAA" no card — 28/11/2026

Com vínculo escolhido, o card `ConectarSigaa.svelte` mostra o botão de importação; o resultado entra em `uploadStore.processarHistoricoSigaa`, que pula a leitura do PDF e segue o mesmo caminho (`casar_disciplinas`, revisão, salvar). Montador de grade e plano de formatura dependem desse fluxograma salvo; o montador ainda não tem turmas da UFRN (F4). Evidência: `frontend/src/lib/stores/uploadStore.sigaa.test.ts`, `frontend/src/lib/components/upload/ConectarSigaa.a11y.test.ts` e `frontend/src/lib/services/sigaa-conexao.service.test.ts`.

## Escolha da universidade no primeiro acesso — 28/11/2026

`/primeiro-acesso` (`EscolhaUniversidade.svelte`, sem navbar, `ssr = false`) aparece depois do cadastro por email, do primeiro login com Google e de login com cadastro interrompido, levando o destino em `?next=`. Oferece as universidades de `PUBLIC_UNIVERSIDADES` como grupo de rádio; com uma só, grava sem perguntar e mostra só "Preparando sua conta...". Quem já tem linha em `users` é redirecionado. O cadastro por email perdeu a mensagem "Conta criada com sucesso" e vai direto para a página. `UserModel.universidade` vem de `createUserModelFromJson` (só valores do enum) e é o ponto de leitura da universidade no frontend; nenhuma tela filtra por ela ainda (PR7). Evidência: `EscolhaUniversidade.a11y.test.ts` (axe sem violações), `SignupForm.primeiro-acesso.a11y.test.ts`, `LoginForm.a11y.test.ts`, `routes/auth/callback/callback.primeiro-acesso.a11y.test.ts`, `factories/user-model.test.ts`.

## Catálogo filtrado pela universidade do aluno (EPIC #394, PR7) — 29/11/2026

`universidadeDoCatalogo()` (`frontend/src/lib/services/universidade-atual.ts`) devolve `authStore.user.universidade` (UnB para visitante, modo anônimo e valor desconhecido) e, com a sessão ainda carregando, espera `authService.ensureSessionBootstrapped()`: as páginas buscam o catálogo no `onMount`, antes do layout carregar o usuário. Filtram por ela as consultas de entrada: `supabase-data.service` (`getAllCursos`, `getAllMatrizesWithCurso` e `getMatrizesResumoPorCurso`, com cache por universidade; `getMatrizByCurriculoCompleto`, inclusive o fallback código/versão; `getCourseFlowchartData`; `getMateriasByCode`; o fallback por prefixo de `getMatrizesByCurso` usa a universidade do próprio curso), `materias.service` (`searchMaterias`, `getMateriasByCodigos`), `turmas.service.searchTurmas` (descarta turma achada por docente/horário/sala cuja matéria é de outra) e a busca e o grafo global de `/disciplinas`. Consultas por `id_materia`/`id_matriz` não mudam. Teste: `frontend/src/lib/services/catalogo-universidade.test.ts` e `universidade-atual.test.ts`. Fora: `periodo_letivo_atual` não olha a universidade (ver o plano de ação da UFRN).

## Selo de módulo livre no fluxograma — 04/12/2026 (local)

`extrasCursadasBySemester` em `stores/fluxograma.store.svelte.ts` sintetiza cards
(id negativo) para o que o aluno cursou fora da matriz. `isModuloLivre` em
`types/materia.ts` é o selo: card sintetizado que não vale optativa
(`equivaleOptativa`). `cursadasQueContamNaMatriz` em `types/equivalencia.ts` decide o
que já cumpre a matriz, com a mesma regra da tool `consultar_modulo_livre_cursado`
(`backend/src/services/agente/modulo_livre_cursado.ts`):

- só consome as fontes de equivalência cuja expressão está satisfeita pelo que o
  aluno concluiu; satisfeita só contando as em curso, consome só as em curso. Um
  "A E B" com só A não esconde A, mesmo com a origem cumprida por outro caminho;
- o par `codigoEquivalente` do histórico conta nos dois sentidos: o par de
  obrigatória some (não fica módulo livre) e o de optativa vira optativa;
- a cursada que vale optativa some se a própria optativa já tem card (planejada ou
  linha do histórico), para não duplicar card e horas;
- dedup por código + período (repetível soma cada vez), como o backend.

`codigoNaMatriz` faz o card que vale uma optatória também ser tratado como optatória
(etiqueta em `SubjectCard`, filtro em `SemesterColumn`). Testes:
`fluxograma.store.moduloLivre.test.ts` (fixture de paridade do backend, sem
`it.fails`) e `types/cursadas-que-contam-na-matriz.test.ts`.

## Status por tentativa nos cards extras — 04/12/2026 (local, #468)

Disciplina repetível pode ter aprovação anterior e matrícula atual no mesmo código.
Nos cards de `extrasCursadasBySemester`, `SemesterColumn` entrega a tentativa
(`extra.dados`) ao `SubjectCard`, e status, dados do card e horas concluídas da coluna
saem dela (`isMateriaAprovada`), não de `completedCodes`. Os demais cards seguem o
status por código; o modal de detalhes também continua por código. Teste:
`layout/SemesterColumn.repetivel.a11y.test.ts`.
