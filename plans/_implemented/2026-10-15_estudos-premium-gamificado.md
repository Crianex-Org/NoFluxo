# Nofluxo dos Estudos — design mais rico, roxo evidente e recompensas no estilo Duolingo

Data: 2026-10-15 · Worktree/branch: `nofluxo-dos-estudos-teste-design` (base `feat/nofluxo-dos-estudos` @ `406df2d21`)
Estado: **implementado localmente em 15/10/2026** (evidência: `docs/nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md`) — v3 aprovada para implementação (3 revisões adversariais na v1; re-revisão da v2 sem
bloqueios; achados N1–N10 da re-revisão incorporados na seção 7)

## 1. Pedido e decisões

Pedido do mantenedor (15/10): app com acabamento mais rico, que recompense o comportamento do
aluno, com animações próprias, roxo mais evidente e comportamento parecido com o Duolingo, usando
o Appllama MCP e as skills de design.

Respostas explícitas do mantenedor nesta conversa:

| Tema | Decisão |
|---|---|
| Fonte de XP/ofensiva | Endpoint do backend (mesmos números em qualquer aparelho) |
| Percurso | Caminho de nós em zigue-zague, **sem bloqueios** |
| XP por esforço × acerto | **Só acertos pontuam**; bônus de conclusão exige ≥ 5 acertos |
| Nome da sequência de dias | **"Ofensiva"** |
| API de teste | Rodar uma **segunda API** local em vez de parar a do checkout Codex (58430) |
| `.gitignore` | Adicionar `/.env.study-*` |

**DEC-STUDY-013** (nova, em `PROJECT_WIDE_DECISIONS.md`, com status, Accepted by/at,
`Supersedes`, evidência):

- Implementa a camada de recompensa de fase 1: XP, nível, ofensiva, meta diária e celebrações,
  com **chave para desativar** (DEC-STUDY-001). O servidor sempre calcula; a chave só esconde a
  camada (DEC-STUDY-002).
- **Não** implementa RPG, mundos, drops, energia, ligas, ranking, baús ou missões resgatáveis
  (economia continua na fase 2).
- **Substitui explicitamente**:
  - em DESIGN-CRITICA-20261014: "não copiar hard locks, streak ou mapa de game na fase 1" — fica
    permitido o caminho e a ofensiva; hard locks continuam proibidos;
  - em DESIGN-MOVIMENTO-20261014: "não se cria confete, XP, energia, ranking ou recompensa
    fictícia" — XP e celebração passam a existir; energia/ranking continuam fora; nada fictício.
- Princípios preservados: toda recompensa deriva de eventos aceitos pelo servidor; nenhuma
  cor/texto de correção antes do ACK; simulado nunca mostra veredito antes do encerramento
  (DEC-STUDY-006/011); domínio 80%/10, conclusão, diagnóstico e FSRS intocados; analytics
  obrigatório; isolamento por auth UUID; sem hard locks.
- O "atual" no caminho é **orientação**, não sequência obrigatória: "Sugerido pela ordem do
  programa" (DEC-STUDY-005: pré-requisitos orientam).
- Risco conhecido registrado: completar 10 questões continua marcando "prática concluída" mesmo com
  acertos baixos (regra DEC-STUDY-008); a gamificação não deve incentivar isso — por isso XP só
  para acertos e bônus com ≥ 5 acertos.

**Fora do escopo:** avaliação FSRS em 4 botões; mascote; notificações; congelamento de ofensiva;
web/admin; migrations; banco hosted; commit/push/merge/deploy (regra global: git só sob pedido).
A palavra "premium" não aparece em nenhum texto do app nem na DEC (colide com a ideia retirada de
"Premium pago").

## 2. Pesquisa Appllama (15/10)

31 créditos (1.440 → 1.409). ~45 telas de 14 apps e quadros do vídeo de lição do Duolingo,
examinados em montagens. Imagens de terceiros ficam em armazenamento privado da sessão.

| Tipo de tela | Refs | Padrão adotado |
|---|---|---|
| Caminho | Duolingo `570060128/oth_b881m`, Busuu `379968583/oth_igxm2`, `oth_rcurh`, `oth_sib76` | Faixa de unidade com "lábio" 3D; nós em zigue-zague; nó atual com anel e balão; cartão de detalhes do nó |
| Topo da home | Duolingo, Airlearn `6479639235/oth_7zcoz`, Elevate `875063456/oth_jo2rk` | Pílulas de ofensiva/XP/meta; herói colorido com "Continuar" |
| Feedback | Vídeo Duolingo `570060128/onb_gdxb8`, Mimo `1133960732/oth_6pnhi`, `oth_cy42t`, Busuu `oth_1yioa`, `oth_s2it2` | Painel inferior com tinta verde/vermelha só no painel/ícone/borda; **CTA roxo** (Mimo) |
| Conclusão | Mondly `987873536/oth_ldh4n`, Airlearn `oth_b5sz1`, Bunpo `1279720052/oth_pcw65` | Tela na cor da marca, selo, blocos de estatística com contagem, texto adaptado à nota |
| Ofensiva | Duolingo `oth_1x10f`, Airlearn `oth_p0b08`, `oth_82s59`, Busuu `oth_eb4n4` | Chama que acende; fileira da semana; calendário com dias encadeados |
| Progresso | Elevate `oth_xmdaq`, Busuu `oth_kbr5x`, Babbel `829587759/oth_rhi63` | Medidor com marca de limite; gráfico semanal |
| Revisões | Duolingo Practice `oth_lvh42` | Herói colorido com a ação principal |

Roxo em três níveis: (1) sempre em CTA, progresso, seleção, aba ativa; (2) um bloco herói roxo por
tela; (3) telas cheias roxas só em recompensas. Cores de "moeda" fixas: laranja = ofensiva,
dourado = XP/estrelas, verde = acerto, vermelho = erro. Roxo nunca significa acerto.

## 3. Backend

### 3.1 `GET /studies/activity`

Rota em `learner-router.ts`, método `LearnerService.activity(user)`, dentro de `run()` (mesmo
padrão de leitura; o lock consultivo garante leitura consistente com `submit`/`theoryRead`).
**Um único SQL**, sem migration, usando índices existentes (`learner_attempts_user_order_idx`,
`learner_sessions_user_idx`, `learner_reads_user_idx`; `exam_answers` por usuário — conferir índice
na implementação e registrar o plano de execução).

Fontes, cada uma em CTE própria e combinadas por `UNION ALL` numa relação `events(day, xp, active)`
(nunca join entre tabelas de eventos, para não multiplicar XP):

| Evento | XP (`xp-v1`) | Ativa o dia? |
|---|---|---|
| Tentativa aceita correta | 10 | sim |
| Tentativa aceita incorreta | 0 | sim |
| Sessão concluída (respostas = `question_count`) **com ≥ 5 acertos** | +20 | — |
| Sessão perfeita (todas corretas, `question_count` ≥ 5) | +10 adicionais | — |
| Primeira leitura aceita de uma teoria (`item_id`; nova revisão do mesmo item não pontua) | 15 | sim |
| Releitura de teoria | 0 | sim |
| Resposta de simulado aceita (`exam_answers`) | 0 | sim |

- Disciplinas `test_fixture` e conjuntos de desenvolvimento ocultos por esta instância (mesmo
  filtro de `subjects()`) não entram.
- Tentativas `stale_at_accept` pontuam (o esforço aconteceu); domínio continua separado.
- Dia da sessão concluída = maior dia atribuído entre suas respostas.

**Dia de um evento** — sempre `(ts AT TIME ZONE 'America/Sao_Paulo')::date`; `today` vem do mesmo
SQL (`(clock_timestamp() AT TIME ZONE 'America/Sao_Paulo')::date`), nunca de `new Date()`:

- Tentativa: `LEAST(accepted_at, GREATEST(client_answered_at, session.created_at, accepted_at - interval '36 hours'))`.
- Leitura e simulado: `LEAST(accepted_at, GREATEST(client_*_at, accepted_at - interval '36 hours'))`
  (simulado usa o carimbo de aceite disponível na tabela).
- Tolerância de 36 h: uma resposta offline sincronizada na manhã seguinte conta no dia em que foi
  dada; não é possível reconstruir dias antigos com carimbos falsos. Registrar na DEC.

**Ofensiva:** o SQL devolve os dias ativos distintos; uma função TS pura
`streakFrom(activeDays, today)` calcula `current`, `longest`, `today_active` (única fonte da regra).
`current` conta até hoje, ou até ontem se hoje ainda não teve atividade; zera se o último dia
ativo for anterior a ontem.

**Resposta** (`Cache-Control: private, no-store` via `route()`; erros pelo mapa existente):

```json
{
  "rules": "xp-v1", "timezone": "America/Sao_Paulo", "today": "2026-10-15",
  "xp": { "total": 1234, "today": 90 },
  "streak": { "current": 4, "longest": 9, "today_active": true },
  "days": [ { "day": "2026-09-04", "xp": 0, "active": false } ],
  "counts": { "answered": 120, "correct": 88, "theory_reads": 14,
              "sessions_completed": 11, "perfect_sessions": 2 }
}
```

`days` = 42 dias (6 semanas), mais antigo primeiro.

### 3.2 Segunda porta local da API

Hoje `studies-http.ts` exige a porta 58430 e o `AppConfig` do app também. Mudança mínima e
explícita, nos dois lados: **portas permitidas = {58430, 58433}**, mantendo HTTP, loopback, sem
query/fragment/credenciais, Auth 58421 e banco 58422. A API desta worktree roda em 58433 com o
mesmo arquivo de ambiente da API atual (mesmas flags de conteúdo); a API do checkout Codex continua
em 58430, intocada. O `.env` local do app desta worktree aponta `API_BASE_URL` para 58433 (arquivo
ignorado pelo Git). Android: `adb reverse tcp:58433`.

### 3.3 Testes backend

- Unidade: `streakFrom` (vazio, só ontem, hoje+ontem, lacuna de 1 dia, sequência antiga maior,
  `today` injetado); validação da porta (58430 e 58433 aceitas; 58434, host remoto, https recusados).
- Integração (`STUDY_INTEGRATION=1`, stack local), **usuários criados dentro do próprio teste**
  (os usuários A/B do arquivo já têm tentativas): usuário novo → zeros; sessão de 10 com 7 corretas →
  `xp.today = 70 + 20 = 90`, `streak.current = 1`, `today_active = true`; 4 corretas → 40 sem bônus;
  sessão perfeita → +30 total de bônus; teoria lida duas vezes → 15; carimbo cliente 5 dias antes →
  atribuído no máximo 36 h antes; usuário B não vê dados de A; HTTP sem token → 401. Asserções de dia
  usam o `today` devolvido pelo SQL (sem flakiness perto da meia-noite).
- Suíte `npm run test:studies` e `npm test` completas.

## 4. Cliente Flutter

### 4.1 Dados, preferências e isolamento

- `StudyController.activity()` → `get('activity')` com ramo explícito `path == 'activity'` em
  `_section` → seção de telemetria **`subjects`** (carrega na home; já aceita em cliente, servidor e
  banco). Registrado que mistura latência nessa seção.
- **Nenhuma tela nova chama `entered()` com seção nova**: `/streak` usa `progress`; preferências
  usam `settings`. Teste novo garante que toda chamada de `entered`/`report` usa a lista existente.
- `Activity.tryParse(json)` tipado e defensivo: campo ausente/inválido → `null`. `null`, 401, 404,
  falha transitória sem cache ou `rules` desconhecida → **camada de recompensa oculta** (nunca zeros).
  A atividade carrega num futuro separado e nunca bloqueia a tela principal.
- `activity()` devolve `{value, fromCache, fetchedAt}`. Cache de dia anterior: se `today` em cache ≠
  data atual de São Paulo, mostra `xp.today = 0`, `today_active = false`; mantém `current` só se o
  `today` em cache for ontem e `today_active` era verdadeiro; caso contrário a ofensiva aparece como
  "não confirmada". Rótulo discreto "atualizado em …".
- Preferências por conta: `StudyStore.prefs(owner)` / `setPrefs` (chaves `gamification/<owner>`,
  `goal/<owner>`, `last-subject/<owner>`, `seen-current/<owner>/<subject>`, `goal-shine/<owner>/<day>`),
  estado mantido no controller e recarregado em `_authChanged`; leitura que falha → padrão (ligada,
  Regular). `RouterMemoryStore` dos testes recebe overrides. "Último percurso" é validado contra a lista
  atual de `subjects`.
- Meta diária: **Leve 20 · Regular 50 · Sério 80 · Intenso 120 XP** (padrão Regular ≈ uma sessão com
  3 acertos+; valores ajustados ao `xp-v1` só de acertos).
- **Nível**: nível *n* exige `50·n·(n−1)` XP (1: 0, 2: 100, 3: 300, 4: 600…), busca inteira, testes nos
  limites 99/100/299/300.
- **XP da sessão** (contador e celebração) calculado **a partir dos ACKs desta sessão** lidos de
  `store.forSlot(...)` com `state == 'acked'`, deduplicados por slot: 10 por acerto; +20 se todos os
  slots estão acked e acertos ≥ 5; +10 se todos corretos e `question_count` ≥ 5. Rejeitadas não contam.
  Sessão retomada parte dos ACKs existentes. São eventos aceitos pelo servidor com a mesma regra
  documentada (constantes num só lugar, teste que compara com o backend). Com alguma resposta pendente,
  o XP aparece como "contado ao sincronizar". `activity` serve só para total, nível e ofensiva, e só
  quando não vem de cache e o owner/epoch não mudou.
- Antes/depois do tópico (sessões de prática/diagnóstico): snapshot do `progress` do tópico guardado
  por owner+sessão (sobrevive à retomada); variantes: "Tópico dominado", "Conhecimento prévio
  reconhecido" (`known`), "Aprendido", ou acertos recentes antes → depois.
- `progress` por disciplina fica em cache no controller enquanto a pilha existe, invalidado ao
  voltar de uma sessão (evita refazer a projeção a cada nível da árvore).
- Teste A → B → A cobre preferências, cache de atividade, último percurso, snapshot e `/streak`, e uma
  requisição de `activity` em voo que termina após a troca (deve lançar `AccountChanged`).

### 4.2 Linguagem visual

Tokens novos **somente** em `theme.dart`, num `ThemeExtension<StudyPalette>` com `lerp`
(`web_tokens.g.dart` continua gerado e intocado):

| Papel | Claro | Escuro | Uso |
|---|---|---|---|
| `brand` | token `primary` | token `primary` | CTA, progresso, seleção |
| `brandDeep` | HSL 258 72 40 | HSL 266 70 36 | lábio 3D; fundo de herói/celebração no escuro |
| `brandHeroEnd` | HSL 262 80 50 | = `brandDeep` | 2º tom do herói (mesmo matiz) |
| `onBrand` / `onBrandMuted` | branco / branco 90% | idem | texto sobre roxo |
| `brandSoft` | token `accent` | token `accent` | seleção, trilhas |
| `streak` / `streakDeep` | HSL 28 100 52 / 22 90 38 | HSL 30 100 56 / 28 95 62 | chama (ícone com contorno) / números |
| `xp` / `xpDeep` | HSL 44 100 50 / 36 95 32 | HSL 45 100 58 / 45 95 66 | ícone de raio, estrelas / números |
| `success` / `successSoft` | token `status-success` / HSL 142 60 94 | token / HSL 142 40 14 | painel de acerto |
| `danger` / `dangerSoft` | token `destructive` / HSL 0 80 96 | token `status-danger` / HSL 0 45 16 | painel de erro |
| `lipNeutral` | token `border` | token `border-strong` | lábio de cartões/opções |

- Texto só em pares que passam AA: números de ofensiva/XP em `*Deep` (claro) ou nos tons claros
  (escuro); laranja/dourado puros só como preenchimento de ícone com contorno. Texto secundário sobre
  roxo ≥ 90% branco. **Teste de contraste** sobre `StudyPalette` (≥ 4,5:1 texto, ≥ 3:1 gráficos) nos
  dois temas; valores finais ajustados até o teste passar.
- Superfícies usam `surface`, nunca "branco" literal. Zero literais de cor fora de `theme.dart`.
- Gradiente só entre `brand` → `brandHeroEnd` (mesmo matiz) em heróis e celebração. Sem glow, sem
  vidro, sem raios.
- Formas: ações 3D 14; cartões 16; herói/unidade 20–24; badges 8; nós circulares.
- Heróis ficam **abaixo** da barra de navegação do `StudyPage` (nunca atrás do título grande
  translúcido). Telas com topo roxo (Login, celebração) usam `AnnotatedRegion<SystemUiOverlayStyle>`
  com ícones claros.
- `ChunkyButton` **envolve um `FilledButton` real** (a chave vai para o `FilledButton` interno; foco,
  semântica e estado desabilitado continuam nativos); o lábio é decoração atrás e o deslocamento ao
  pressionar vem do `WidgetStatesController`. Variantes: roxa, clara sobre roxo, contorno.
- `AnswerChoice` mantém classe e campos (`text`, `selected`, `onTap`, `verdict`, `section`):
  cartão em `surface` com borda 1,5 + lábio; selecionada = roxo + `brandSoft` e **rádio preenchido**
  (não check). Após ACK de prática: borda/ícone verde ou vermelho. Novo parâmetro
  `revealsVerdict` (padrão falso no `ExamScreen`): **simulado nunca mostra veredito, cor, tremor ou
  háptico de resultado**; teste de regressão no simulado.
- Ícones: Cupertino no iOS, Material no Android; sem emoji na interface. Chama
  `CupertinoIcons.flame_fill` / `Icons.local_fire_department_rounded`; XP `bolt_fill` / `bolt_rounded`.
- Números de recompensa em peso 800, algarismos tabulares.

### 4.3 Telas (contrato com os testes no §5)

1. **Estudar (home)** — com gamificação: pílulas (ofensiva, XP de hoje com anel da meta, nível) que
   levam a `/streak`; herói "Meta diária". **Sempre** (com ou sem gamificação): cartão "Continuar"
   para o último percurso válido. Fileira da semana. Cartões de percurso continuam `CourseCard`
   ("Abrir percurso"), com face roxa e lábio.
2. **Percurso** (`TreeScreen`) — também carrega `progress` (falha não bloqueia; nós neutros).
   - Filho ramo → faixa roxa 3D ("UNIDADE" só no primeiro nível; abaixo, só o título), chave
     `node-<id>` na faixa.
   - Filho tópico folha → nó circular de 64–72pt com **título visível** (até 2 linhas, largura
     limitada) e chave `node-<id>`, num caminho em zigue-zague (deslocamentos 0, ±40, ±64; metade
     abaixo de 360pt; coluna única com texto > 1,3×), ligados por traço tracejado
     (`ExcludeSemantics`). Espaço vertical escala com o `textScaler`.
   - Estado com precedência `Dominado > Aprendido > Em andamento > Não iniciado`. O anel mostra
     **acertos recentes** (`last10_correct` sobre `min(valid_attempts,10)`), com esse rótulo no cartão.
   - "Atual" = primeiro tópico não aprendido, na ordem `position`, cujos pré-requisitos estão
     aprendidos (fallback: ordem `position`), calculado **no nível exibido**. Balão "COMEÇAR" preso
     dentro da área de conteúdo. Nenhum bloqueio.
   - Toque no nó abre um **cartão ancorado** (`OverlayPortal`, barreira, escala 0,95 → 1 + fade,
     Reduce Motion → fade, fecha com toque fora/voltar via `PopScope` de estado transitório, foco
     movido para o cartão) com título, estado, "N questões · N teorias" e **"Estudar este conteúdo"**
     (→ `/topic/...`). A rota `/subject/:s/node/:leaf` (deep link) continua mostrando "Estudar este
     conteúdo".
   - Semântica do nó: botão, rótulo "<título>, <estado>[, sugerido agora]", dica "Abre detalhes".
   - Raiz: caminho primeiro; seção "Mais" (Simulado CGU com `start-exam`, Prática geral com
     `general-practice`, Meu progresso, Histórico) **construída de forma não preguiçosa**; sem rolagem
     automática quando não há nó atual no nível. Botão "Voltar ao atual" como pílula acima da barra de
     abas (não cobre nós).
3. **Tópico** — herói roxo com título e medidor de acertos recentes (do `progress` em cache);
   passos Teoria → Prática → Resultado; `ChunkyButton` "Praticar 10 questões" (legenda "até +130 XP"
   só com gamificação); diagnóstico e download secundários.
4. **Teoria** — "Concluir leitura" continua `FilledButton` (via `ChunkyButton` interno). A tela fecha
   **imediatamente** após o fluxo atual; o toast "+15 XP" aparece no `TopicScreen` pelo
   `ScaffoldMessenger` raiz só se a atividade (não-cache) confirmar a primeira leitura; senão nada.
5. **Sessão** — topo: fechar (tooltip "Fechar", sem folha de confirmação, `pop` direto como hoje),
   barra segmentada (uma fatia por questão, preenchimento 220 ms), contador de XP da sessão (troca de
   dígito), "SEQUÊNCIA ×N" a partir de 3 acertos (carimbo ×5/×10 só na barra superior).
   - **Painel de feedback em `bottomNavigationBar`** (não sobrepõe o corpo): desliza 200–220 ms
     `easeOutQuint` + fade; ícone 0,9 → 1 em 150 ms. Acerto: `successSoft`, elogio variando entre 6
     textos sem repetir em seguida. Erro: `dangerSoft`, "Vamos rever esta questão" e `Text` simples
     "Resposta correta: X" com a chave `correct-answer-label`. Pendente: texto exato "Resposta salva. A
     correção ficará disponível ao sincronizar.". Rejeitada: aviso atual. CTA "Continuar" roxo (chave
     `next-question`) em todos os casos. Semântica `liveRegion`.
   - Explicação, "Comentários" (`question-comments`) e "O que eu errei?" seguem no corpo; teste toca
     `question-comments` com o painel visível.
6. **Conclusão** (mesma rota; chave `session-done` em "Ver meu progresso", `go` como hoje).
   - Celebra **só quando `next()` leva a posição ao fim nesta montagem**; sessão concluída reaberta
     mostra resumo estático.
   - Fundo roxo (`brandDeep` no escuro); selo entra com mola; título adaptado à nota ("Gabaritou!",
     "Mandou muito bem!", "Bom progresso!", "Vamos revisar juntos?").
   - Blocos com contagem: **XP** (§4.1), **Acertos x de y corrigidas** (pendentes informadas). Sem
     "Tempo".
   - 1–3 estrelas (60/80/100%) só com tudo corrigido e `question_count` ≥ 5.
   - Cartão do tópico antes → depois (§4.1). Se esta sessão acendeu a ofensiva de hoje (atividade
     não-cache), chama acendendo com número rolando.
   - **Confete** só em: sessão perfeita, primeira meta diária do dia ou "Tópico dominado". Sem raios.
   - CTA secundária = `pop()` para a origem, rotulada por modo ("Voltar ao conteúdo", "Voltar às
     revisões", "Voltar ao percurso"). iOS: sem gesto de borda (fullscreenDialog); Android: voltar
     retorna à origem.
   - Sem gamificação: fundo roxo, acertos e cartão do tópico; sem XP, estrelas, chama, confete ou
     háptico forte.
7. **Ofensiva** (`/streak`, GoRoute de nível raiz, push a partir das pílulas; seção de telemetria
   `progress`) — herói roxo com número, chama, "Recorde: N dias"; semana; calendário de 6 semanas com
   dias seguidos ligados; próxima marca (3/7/14/30/50/100). Com gamificação desligada, deep link mostra
   aviso neutro com atalho para ligar em Conta.
8. **Revisões** — herói roxo "Revisões de hoje" com total somado das linhas carregadas
   ("calculando…" enquanto parcial; falhas não contam como zero); CTA "Revisar agora"; linhas continuam
   `StudyTile`; vazio comemorativo "Tudo em dia".
9. **Progresso** — herói roxo com nível/XP (gamificação) acima do `MasteryOverview` (mantido com o
   tooltip "Como é calculado o domínio?"); por tópico, **medidor contínuo** (preenchido = acertos
   recentes, tom suave = erros recentes, vazio = restante) com marca de 80%; textos de acertos atuais
   mantidos. Nada sugere ordem das respostas.
10. **Conta** — herói de perfil (nível em selo, XP total, ofensiva atual/recorde, barras de 7 dias);
    grupo "Estudo": Meta diária (controle segmentado adaptativo) e Gamificação (`Switch.adaptive`),
    que atualizam as telas ao vivo (controller notifica); depois sessões/simulados salvos,
    sincronização, "Sobre os dados de uso" (menciona a visão de atividade diária), aparelhos, e "Sair
    da conta" por último (`logout`, `manual-sync` mantidas).
11. **Login** — herói roxo **dentro da rolagem** (colapsa com teclado e texto grande), NOFLX em
    branco (`NoFluxoWordmark` ganha parâmetro de cor), frase "Teoria, prática e revisão no seu ritmo."
    (sem promessa de aprovação). Chaves mantidas.
12. **Carregamento** — `LoadView` ganha `title` em todos os call sites e mantém barra/voltar; esqueleto
    estático no formato final (sem shimmer infinito).
13. **Coerência sem gamificação de resultado** — `ExamScreen`, `CommentsScreen`, `HistoryScreen`,
    `DevicesScreen`: mesmos tokens, `ChunkyButton`/`AnswerChoice` restilizados, **sem veredito antes
    do encerramento, sem XP, sem celebração**.

### 4.4 Movimento (finito; Reduce Motion → instantâneo ou fade; molas num só `Springs`)

| Animação | Frequência | Especificação |
|---|---|---|
| Pressionar botão/opção | dezenas/dia | lábio desce em 80 ms, volta com mola sem quique |
| Painel de feedback | dezenas/dia | 200–220 ms `easeOutQuint` + fade; ícone 150 ms |
| Fatia da barra | dezenas/dia | 220 ms (`StudyMotion.state`) |
| Contador de XP | dezenas/dia | troca de dígito 150 ms, sem chip voando |
| Carimbo ×5/×10 | raro | 600 ms na barra superior, nunca sobre texto |
| Celebração | poucas/dia | selo 500 ms; estrelas 150 ms cada; contagens 600 ms com 120 ms de defasagem |
| Confete | raro (§4.3.6) | 1,4 s, uma vez, `ExcludeSemantics` |
| Chama acendendo | 1×/dia | cinza → laranja + salto 500 ms; dígito rola 400 ms |
| Nó atual | ao mudar | pulso de 2 ciclos só quando o nó atual mudou desde a última visita (por owner/subject); senão anel estático |
| Anel da meta | ao mudar | anima do último valor exibido para o novo; brilho dourado uma vez por dia (`goal-shine`) |

Sem tremor de opção (borda e ícone bastam; WebView MathJax no Android). Nenhum loop infinito. Sem
animação de entrada em linhas de lista. Transições de página/abas da plataforma. Hápticos:
`selectionClick` na seleção, `successNotification`/`warningNotification` no ACK de prática (como hoje),
`heavyImpact` uma vez na celebração com gamificação.

### 4.5 Matriz da gamificação desligada

| Superfície | Ligada | Desligada |
|---|---|---|
| Home | pílulas, meta, semana, Continuar, percursos | Continuar, percursos |
| Caminho | igual | igual (é navegação) |
| Tópico | legenda "até +130 XP" | sem legenda |
| Sessão | contador, sequência, carimbo, elogio | elogio e painel; sem contador/sequência/carimbo |
| Conclusão | XP, estrelas, chama, confete, háptico | acertos e cartão do tópico |
| `/streak` | tela completa | aviso neutro |
| Progresso / Conta | heróis com nível/XP/ofensiva | herói de aprendidos / perfil sem XP |

## 5. Fases, testes e verificação

Cada fase termina com `flutter analyze` sem issues, `flutter test` verde (contagem citada da saída)
e uma passada no simulador antes da próxima. Baseline medido: **79/79** testes, analyzer limpo;
backend `studies-learner` 19/19 com integração local.

1. **Tokens e componentes** — `StudyPalette` + teste de contraste; `ChunkyButton` sobre `FilledButton`;
   `AnswerChoice` restilizado (mesma classe/campos, rádio, `revealsVerdict`); `Springs`. Sem mudança
   de comportamento: os 79 testes passam sem edição.
2. **Sessão** — painel em `bottomNavigationBar`, barra segmentada, conclusão sem gamificação
   (acertos x de y, antes → depois, celebrar uma vez), CTA secundária por modo. Testes novos: 4 estados
   do painel, sem cor antes do ACK, `question-comments` tocável com painel, celebração única, simulado
   sem veredito.
3. **Caminho** — nós com título e semântica, cartão ancorado, "Mais" não preguiçoso, 320×568 a 2,0 nos
   dois temas com título longo e nó atual em +64. Atualiza `journey_test`, `motion_journey_test` e
   `community_journey_test` (toque no nó → cartão → "Estudar este conteúdo").
4. **Backend e chave** — `/activity` (§3), portas {58430, 58433}, parse defensivo, preferências com
   overrides no `RouterMemoryStore`, chave na Conta, testes da matriz desligada, A → B → A, `/activity`
   com 404/401/transitório/sem cache e com o JSON de outra rota (`{"subjects":[]}`).
5. **Superfícies de recompensa** — pílulas/meta, contador, XP/estrelas/chama na conclusão, `/streak`,
   toast de teoria no `TopicScreen`, cache de dia anterior.
6. **Heróis restantes** — Progresso, Revisões, Login, Conta, esqueletos; coerência §4.3.13.

Contrato com testes existentes (mantido salvo indicação): chaves listadas acima; classes `CourseCard`,
`AnswerChoice` (campos), `StudyTile` nas linhas de revisão, `MasteryOverview`, `TheoryReader`;
`FilledButton` sob as chaves `finish-theory`, `next-question`, `confirm-answer`; tooltip "Fechar";
textos "Abrir percurso", "Estudar este conteúdo", "Resposta salva…", prefixo "Resposta correta:";
`LinearProgressIndicator` só no `TheoryReader`; `CupertinoSliverNavigationBar` sem herói atrás.
Fakes de widget/integração passam a responder `activity`. Alterações intencionais em testes ficam
listadas na evidência.

Pre-flight anti-slop (grep no diff): literais de cor fora do tema = 0; gradientes fora de
herói/celebração = 0; emoji na interface = 0; textos duplicados para a mesma intenção = 0.

**Simulador:** API desta worktree em 58433; iPhone 17 (iOS 26.2) e emulador Android, claro/escuro,
maior texto; conta sintética local criada para o teste (credenciais só em arquivo ignorado). Gravação do
fluxo completo e inspeção quadro a quadro. Simulador debug não prova 60 fps.

**KB/docs:** DEC-STUDY-013; dossiers `frontend-and-academic-planning`, `backend-api-and-motor2`,
`auth-security-and-privacy` (`.gitignore`, visão de atividade, porta extra), `darcy-ai-orchestration`,
`data-ingestion-and-schema`, `deployment-ci-and-operations`, `project-and-documentation`;
`docs/nofluxo-dos-estudos/ALUNO-BACKEND-LOCAL.md` (`GET /activity`), `PLANO.md` (dia de estudo e fuso
decididos), `nofluxo_estudos/README.md` (porta 58433, gamificação), evidência
`docs/nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md`; `npm run kb:check` e `kb:snapshot` com
inspeção do diff. Linhas de inventário (`document-inventory.csv`, `plan-disposition.csv`) dependem de
arquivos rastreados: ficam pendentes até o usuário autorizar `git add`. Ao concluir, mover este plano
para `plans/_implemented/` (sem git).

## 7. Ajustes da re-revisão (prevalecem sobre o texto acima)

- **N1** Filtro de disciplinas no `/activity` = **mesmo predicado e flags de `subjects()`**
  (`allowSyntheticFixtures`, `allowDevelopment`); os fixtures de integração continuam visíveis.
- **N2** Integração: **um usuário novo por cenário** (ou deltas sobre baseline). Tolerância de 36 h
  testada com leitura de teoria (sessões novas ficam presas ao `created_at` de hoje).
- **N3** Leituras de teoria não têm âncora no servidor: são datadas **somente por `accepted_at`**.
  Tentativas mantêm a tolerância (âncora `session.created_at`). Simulado: `accepted_at` da resposta;
  limpar resposta (`answer = null`) não ativa o dia. `counts.answered` não inclui simulado.
- **N4** A raiz da árvore mantém uma entrada do simulado (`start-exam`) **visível acima do caminho**
  (card compacto no herói do percurso); "Mais" fica com prática geral/progresso/histórico.
- **N5** `StudyPalette.of(context)` tem fallback derivado do `ColorScheme`/brilho quando a extensão
  não existe (testes que montam `MaterialApp` sem `studyTheme`). Contrato de testes corrigido:
  `LinearProgressIndicator` também existe em `MasteryOverview`/`ExamScreen`; chaves/textos usados
  incluem `start-practice`, `start-diagnostic`, `download-topic`, `subject-<id>`, `theory-<id>`,
  `exam-answer-*`, `FilledButton` "Encerrar", "Meu progresso", "8 acertos nas últimas 10 tentativas
  válidas", "x/y acertos".
- **N6** XP da sessão = união de ACKs locais (`forSlot`, acked) e `slot['ack']` do payload,
  deduplicada por slot.
- **N7** Gatilhos: toast "+15 XP" quando `counts.theory_reads` (não-cache) aumenta em relação ao
  snapshot tirado antes da leitura; "acendeu a ofensiva" quando `today_active` passa de falso a
  verdadeiro em relação ao snapshot por owner+sessão. Constantes `xp-v1` num fixture compartilhado
  `docs/nofluxo-dos-estudos/xp-v1.json` lido pelos testes Jest e Flutter. `activity()` usa caminho
  próprio (não `get()`), guardando `fetched_at` dentro do JSON em cache. O cliente usa UTC−3 fixo
  para "hoje" (Brasil sem horário de verão; documentado).
- **N8** Celebração define `AppBar.systemOverlayStyle`; Login estende o herói sob a barra de status
  (sem `SafeArea` no topo do herói). "Voltar ao atual" ancorado acima da área segura inferior.
- **N9** CTA secundária da conclusão = "Voltar" (`pop`) — sem rótulo por modo.
- **N10** Simulado via `exam_sessions` (índice `study_exam_user`); chaves `goal-shine` antigas
  removidas ao gravar a nova; telas ouvem o controller para mudanças de preferência.
- **Porta extra:** função pura `learnerPort(env)` em `studies-http.ts` (testada), log com a porta
  real; `AppConfig` aceita 58433 **só** em `API_BASE_URL` (testes: 58433 ok, 58434 recusada, 58433 em
  `SUPABASE_URL` recusada). Comando: `STUDY_LEARNER_PORT=58433 npm --prefix backend run studies:http`.
  `nofluxo_estudos/.env` local → 58433 (rebuild). Scripts `verify_full_cgu.ts`/`setup_learner.py`
  continuam em 58430.
- DEC-STUDY-013 traz "Complementa DEC-STUDY-001/002". Pré-requisito em ramo = ramo aprendido quando
  todas as folhas abaixo estão aprendidas. Memo de `progress` entra no reset de epoch e no A → B → A.
  Painel de feedback com altura máxima e rolagem interna em texto grande; cartão ancorado limitado à
  tela. Teste de contraste verifica texto contra os dois tons do gradiente.

## 6. Riscos e pendências

- Fuso fixo de Brasília (alunos em outros fusos viram o dia às 0h de Brasília); telemetria segue em
  dias UTC.
- Tolerância de 36 h para respostas offline.
- Preferências por aparelho; visão de atividade diária fica em cache SQLite por owner (incluir no
  escopo de reset de DEC-STUDY-008; não exposta a admin/analytics/ranking).
- Limite de 120 req/min por IP compartilhado pelos dois simuladores; atividade com debounce no cliente.
- Sem commits, salvo pedido explícito.

## 8. Entrega (15/10/2026)

Implementado conforme §3–§7, com estes desvios registrados:

- Simulado fica logo abaixo da faixa "Ver programa" na raiz (visível sem rolar), não acima dela.
- Unidades com tópicos-folha são exibidas inline sob a faixa (dados reais têm um tópico por "Unidade"); ramos mais profundos viram cartões lilás com progresso.
- Não implementados: pílula "Voltar ao atual", pulso do nó atual ao mudar, brilho dourado diário e rótulo "atualizado em …".
- `/activity` coalescido no cliente (uma requisição em voo, reuso de 2 s até novo evento aceito).
- Plano N2 × N3: a tolerância de 36 h foi testada com tentativas em sessões criadas com `created_at` anterior (leituras usam só `accepted_at`).

