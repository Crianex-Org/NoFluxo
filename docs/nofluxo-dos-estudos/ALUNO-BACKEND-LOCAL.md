# Backend local do aluno — contratos e execução

Esta fatia implementa a jornada de estudo somente na stack `nofluxo-studies-local-20261012`: banco PostgreSQL58422, Supabase Auth58421 e HTTP learner58430. Não inicializa o wrapper hosted do backend. Claude/Voyage não são chamados. Autoria/validação editorial e acesso do aluno têm contratos separados.

## Identidade e conteúdo entregue

`createLearnerAuthenticator` verifica cada Bearer JWT com `auth.getUser` na URL local exata. Recusa usuário anônimo, ausência/token adulterado e URLs hosted/outras portas. A identidade em `res.locals.studyUserId` vem exclusivamente do usuário verificado. `User-ID` não identifica aluno e bodies com `user_id` são rejeitados por schemas strict.

`LearnerService` aceita somente revisões publicadas com proveniência `semantic`. `local_review` exige opt-in explícito do servidor **e** slug `cgu-infra-dev-*` **e** marcador `local_development_dataset:true`, além de enrollment local verificado em cada transação. `local_test` e revisões legadas estruturais são excluídas. Fixtures sintéticas de testes ficam fora do servidor normal; o terceiro argumento de constructor que as aceita é usado somente pela suíte. Revisão Sol continua distinta de validação Claude/API.

Download e slots usam DTO allowlist: IDs, formato, enunciado, dificuldade, opções `{id,text}`. Nenhum gabarito, explicação, distractor explanations, source excerpt, metadata ou FTS editorial é entregue antes da resposta. Teoria fornece resumo/Markdown. Após a submissão, o ACK contém correção/explicação da revisão respondida; somente seu dono pode recuperar essa sessão/história. Erros transitórios de Auth (rede, timeout, rate limit429 e5xx) retornam503, sem declarar credencial inválida; token inválido/ausente retorna401.

## Sessão, tentativa e evidência

Prática/diagnóstico/perguntas gerais têm10 slots persistidos pelo servidor. Diagnóstico exige10 questões distintas; com menos retorna aviso de indisponibilidade do diagnóstico. Prática de tópico com poucas questões pode repetir questões para manter serviço usável e retorna `NEEDS_MORE_QUESTIONS`. Revisão começa sempre pelos itens mais vencidos, sem deslocamento pelo total de tentativas anteriores; tem até10 **itens distintos vencidos**, sem preencher artificialmente uma revisão curta com repetição do mesmo item. `question_count` informa o tamanho da sessão.

ACKs novos persistem somente os campos pequenos de resultado/idempotência; a explicação pública é recuperada da revisão imutável fixada no slot. Replays, sessão e histórico conservam a explicação original mesmo após correção de conteúdo. ACKs históricos já armazenados com explicação permanecem intactos.

Cada resposta contém `event_id`, `session_id`, `slot_id`, answer boolean CE ou opção string ABCD/E e timestamp cliente. UUID de evento + hash canonical fornecem retry idempotente: mesmo evento/body devolve ACK original; alteração devolve409; um slot aceita uma tentativa; nova sessão pode repetir a mesma questão. Transação serializa eventos do mesmo usuário com advisory lock e segura o clock editorial em shared lock durante roster/grading. `accepted_seq` do servidor ordena a janela; data cliente é apenas descritiva. Lotes offline precisam enviar eventos na ordem da fila local.

Sessões, slots, tentativas, feedback e eventos de leitura são imutáveis por trigger PostgreSQL; cards são projeções mutáveis reconstruíveis. Tabelas têm RLS sem políticas de cliente e privilégios anon/authenticated revogados. Acesso acontece via API autenticada; o schema editorial não é exposto no PostgREST local.

Fingerprint de evidência inclui hash completo do payload, todas as alignments/contratos/objectives e placements. Comparar com a adoção atual torna inválida somente evidência alterada; trocar revisão mantendo payload/mapping iguais conserva crédito. Corrigir payload ou dividir/remapear tópico conserva a tentativa original e retira seu crédito atual. Responder offline à revisão antiga ainda recebe sua correção original com `stale_evidence:true`, sem novo crédito/card. Nenhum crédito é transferido silenciosamente ao filho de um split. `slot.current_evidence_valid` sinaliza invalidação atual separadamente do ACK original imutável.

## Progressão e repetição

- Prática completa:10 respostas **válidas** na sessão daquele tópico, independentemente dos acertos (DEC-STUDY-008).
- Conhecido: diagnóstico completo com≥8 acertos válidos.
- Aprendido: prática completa ou conhecido; leitura não é um bloqueio.
- Dominado:≥8 acertos nas últimas10 tentativas válidas do conteúdo, incluindo repetição, excluindo retry. Pode perder domínio em respostas posteriores, sem apagar conclusão de prática.
- Downloads/leitura incluem todas as alignments `teaches`; todas as alignments `assesses` recebem a evidência de acurácia da questão; conclusão/diagnóstico pertencem ao tópico explícito da sessão, evitando concluir automaticamente outro percurso por uma questão com múltiplos objetivos.
- Perguntas gerais usam apenas questões que avaliam ao menos um tópico aprendido. Prerequisites aparecem como orientação na árvore e não bloqueiam acesso.

FSRS usa [ts-fsrs5.4.2](https://github.com/open-spaced-repetition/ts-fsrs/tree/main/packages/fsrs), fixado com lockfile, parâmetros completos persistidos, retenção0,9, fuzz desabilitado, learning steps1m/10m e relearning10m. Erro→Again; acerto→Good. Card é separado de domínio. Após alteração de evidência, o item aparece vencido/reset na fila; a próxima resposta válida começa card novo, preservando tentativas anteriores. Model training e autoavaliação Hard/Easy continuam evolução.

Feedback após erro aceita somente `content_gap`, `misread`, `calculation`, `memory`, `uncertain`, uma classificação idempotente por tentativa. Recalibração global de dificuldade não é implementada por este endpoint.

## Rotas

Prefixo `/studies`, todas autenticadas:

| Método/caminho | Resultado |
|---|---|
| GET subjects | Catálogo permitido; título público pode vir de `context.display_title` |
| GET subjects/:id/tree | Árvore/prerequisites/contagens autorizadas por tópico e déficits20 |
| GET subjects/:id/topics/:topicRevisionId/download | Teoria e questões públicas para cache |
| POST sessions | Prepara slots de prática/diagnóstico/general/review |
| GET sessions/:id | Slots e ACKs próprios já confirmados |
| POST attempts | Aceite/grade/ACK imutável/FSRS |
| POST attempts/:eventId/feedback | Classificação fixa após erro |
| GET subjects/:id/progress | Leitura/aprendizado/conhecido/domínio separados |
| GET subjects/:id/reviews | Itens vencidos ou evidência obsoleta |
| GET review-counts | Contagem por percurso visível; zero para percursos sem cards |
| GET subjects/:id/history | Histórico próprio, limit≤100, cursor accepted_seq |
| POST theory-reads | Evento idempotente de leitura |
| GET activity | XP/ofensiva/meta próprios (`xp-v1`, DEC-STUDY-013): soma de eventos aceitos, 42 dias e ofensiva; somente leitura, sem migration |

Histórico aplica cursor/ordem/limite≤100 no SQL antes de ler ACKs; a projeção de progressão lê somente dados pequenos de identidade, sessão, acerto e fingerprint, sem explicações/ACKs/respostas. A projeção ainda varre o histórico pequeno de evidência do usuário naquele subject para conservar conclusões antigas válidas; agregação SQL incremental é otimização posterior.

As contagens de revisão são agrupadas no PostgreSQL, com a mesma adoção e
evidência da fila por percurso. A projeção de progresso pula os fingerprints
das questões em percursos sem respostas e das teorias ainda não lidas. O preparo de uma
sessão grava os slots em lote. Essas consultas não exigem migration ou RPC
novo.

No Studies API de produção, o evento de log `study_request` registra rotas
do aluno que terminaram com HTTP 5xx ou levaram pelo menos 750 ms. O campo
`duration_ms` inclui autenticação; `handler_ms` mede o processamento após a
autenticação, incluindo espera e consultas ao banco. O log contém o molde da
rota, sem IDs, query string, credenciais ou conteúdo. Use os logs do
deployment `nofluxo-studies-api` para investigar requisições; os logs do
serviço Deploy API registram a operação de publicação.

A API usa JSON limitado, rate limit e erros com códigos fixos sem SQL/token/body. Ainda não é deploy hosted. Downloads não permitem correção nova sem conexão: questões podem ser respondidas offline a partir de sessão previamente autorizada, depois corrigidas no servidor. Explicações anteriormente confirmadas podem ser relidas offline.

## Setup e verificação

`setup_learner.py` verifica Docker/enrollment, exige migration007 e obtém credenciais somente do status da stack local. Cria duas contas sintéticas confirmadas via admin local, sem enviar email/SMS, e salva `.env.study-learner`0600 ignorado. Não grava chaves externas. O app recebe somente URL/anon key públicas, nunca service key ou credencial de banco. As suítes criam outras contas efêmeras no início para não contaminar progresso de QA ou esgotar quotas de sessões em reexecuções; dados históricos sintéticos permanecem na stack isolada.

```sh
python3 scripts/studies/local_database.py
python3 scripts/studies/setup_learner.py
STUDY_INTEGRATION=1 npm --prefix backend run test:studies
npm --prefix backend run type-check
npm --prefix backend run studies:http
```

Python requer3.11+. Execução destes comandos modifica somente o banco local explicitamente autorizado. Resultados de testes devem ser registrados no relatório da jornada, separados de aprovação de produto/produção. Ausência de API/model key não bloqueia esta verificação.
