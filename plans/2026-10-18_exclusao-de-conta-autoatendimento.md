# Exclusão de conta por autoatendimento (site NoFluxo + app NoFluxo dos Estudos)

> **Nota de implementação (2026-10-19).** Implementado no checkout, **sem aplicação em produção nem deploy**. A migração do
> `study` ficou `supabase/migrations/202610120029_study_account_erasure.sql` (não 0023) e **reaproveita** o marcador
> `study_private.user_erasure` da 0026/0027; a migração `public` é `supabase/migrations/20261018_exclusao_conta.sql`. O
> adendo `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1) **vence** este texto em: §2 D5; §5.2 passos 1 e 14;
> §6.2 a–c (sem `erasure_grants`, sem `_deny_learner_mutation`, sem redefinir o guard de comentários; um só corpo em
> `study._erase_learner`, recusas em `study._erase_refusal`); §8.2 (testes de `erasure_grants`/guard, trocados pelos de
> imutabilidade com o marcador); numeração 0023 -> 0029 em §6.3/§6.4; ordem de produção do §6.4 (API de estudos com a
> allowlist da 0027, migração `public`, backend com a flag desligada, bundle 0027-0029, smoke, flags). As tabelas de
> revisão abaixo ficam como registro histórico.
> Decisões do mantenedor (2026-10-19): `JWT_EXPIRY` de produção = 3600 s (Management API); plano Supabase Pro (backups diários por 7 dias, sem PITR; confirmar a troca no Dashboard antes de ligar a exclusão); IA só no site: Gemini pago (logs até 55 dias, sem uso para melhoria) e Maritaca (descarte após a resposta, logs de erro até 30 dias, técnicos 18 meses). Textos públicos atualizados de acordo. Runbook de produção: `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Data: 2026-10-18. Pedido do mantenedor: fluxo **real** de exclusão de conta no site. O usuário logado
confirma numa página e a conta e os dados são apagados, em vez de só pedir por email. Motivação: o
Google Play exige uma página web de exclusão de conta e de dados, e a Apple 5.1.1(v) espera exclusão fácil.

Estado: **v3.1 — revisada (2 rodadas) e verificada (execução em PG 15.8 + PostgREST v14.5, 18/10/2026); pronta para implementar após aprovação do mantenedor**.. A v1 passou por duas revisões
adversariais (`deletion-sql-immutability`, `deletion-auth-ux-lgpd`) e pelos itens cruzados #1/#2 de
`comments-data-security`. A v2 passou pela 2ª rodada (`r2-sql-crossplan`, `r2-auth-app-compliance`), e a
v3 resolve esses achados. As decisões do mantenedor de 2026-10-18 estão incorporadas. Os mapas achado →
resolução (v2 e v3) estão no fim. Nada foi implementado.

**Dono dos textos compartilhados.** Os textos finais de `estudos/privacidade` (§2, §4, §5, §7 e
`versao`), `estudos/suporte` e das notas ao revisor/tabela do `LISTING.md` são escritos **uma vez** no
plano de comentários (§8.5 de `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md`). Este plano só
os referencia; cada PR aplica as partes marcadas com a sua etiqueta ([C] ou [E]).

Classes de evidência (docs/kb/_PROTOCOL.md):
- **[lido]**: li o arquivo ou a função citada neste checkout.
- **[comando]**: rodei um comando somente leitura, incluindo `BEGIN READ ONLY` no Supabase local
  127.0.0.1:58422.
- **[revisão]**: fato verificado por um revisor e citado com o arquivo e a linha dele.
- **[inferido]**: dedução ou conhecimento externo, a confirmar na implementação.

Fonte e SQL não provam o estado de produção; o export de 16/07/2026 é antigo.

Rótulo **padrão adotado; mantenedor pode vetar**: marca um padrão que o mantenedor mandou adotar. Ele vale,
mas pode ser revertido sem nova revisão de desenho.

## 1. Ponto de partida

- **Não existe código de exclusão de conta** em `backend/src` nem em `frontend/src` [comando: grep por
  "excluir"/"delete-account" nas rotas].
- **O backend principal acessa o banco só pelo supabase-js**, com `SUPABASE_URL` +
  `SUPABASE_SERVICE_ROLE_KEY` e sem conexão Postgres direta [lido: `backend/src/supabase_wrapper.ts`,
  `.github/workflows/deploy.yml`]. Por isso, o SQL do fluxo roda por **RPC PostgREST**, numa função do schema
  `public`.
- **A autenticação de rota valida o token no Auth.** `Utils.getAuthenticatedUser` remove um "Bearer "
  opcional e chama `auth.getUser(token)` [lido: `backend/src/utils.ts:26-41`]. A API de estudos faz o mesmo
  [lido: `learner-router.ts`]. O bypass de impersonação de `checkAuthorization` exige
  `NODE_ENV!=='production'` e `ALLOW_DEV_IMPERSONATE` [revisão: `utils.ts:52-75`].
- **Versões do Auth.**
  - Backend: supabase-js 2.50.0 / auth-js 2.70.0, com `admin.deleteUser(id, shouldSoftDelete?)`,
    `admin.signOut(jwt, scope)`, `getClaims(jwt)` e `ban_duration` [comando: `.d.ts`].
  - `getClaims` cai em `getUser()` quando o token é HS256 [revisão: `GoTrueClient.js:2173-2181`].
  - Frontend: auth-js 2.97.0 e `@supabase/ssr` 0.8.0, que usa `flowType: "pkce"` por padrão [revisão:
    `createBrowserClient.js:38`].
  - GoTrue local: v2.196.0 [comando: docker ps].
- **Comportamento do GoTrue v2.196.0** [revisão: código-fonte upstream na tag]:
  - `/logout` passa por `requireAuthentication`, que **recusa usuário banido** (403 `user_banned`).
  - Refresh e `/user` também recusam banido.
  - O refresh **não** renova o claim `amr` (`RefreshTokenGrant` não chama `AddClaimToSession`), e o
    timestamp do `amr` é `claim.UpdatedAt`.
  - Senha, OAuth e OTP criam cada um uma sessão nova.
  - `deleteUser(id,false)` faz um `Destroy` definitivo.
- **Rotas e limites do backend.**
  - O registro é `/${controller.name}/${route}` [lido: `backend/src/index.ts`; revisão: `:95`].
  - O wrapper transforma qualquer exceção em `500 {error:'Internal server error'}` [revisão:
    `index.ts:101-146`].
  - O rate limit é global por IP, em memória e por pod; o limiter de IA é de 20/min [revisão:
    `rate_limit.ts:55-58,78-85`].
  - O desligamento dá 25 s para drenar [revisão: `utils/shutdown.ts:24`].
- **Frontend.**
  - É uma SPA estática com uma guarda só, `authGuard.ts`, e `PUBLIC_ROUTES_EXACT` [lido].
  - O login é por senha e por Google OAuth (`prompt:'consent'`).
  - O callback `/auth/callback` aceita `?next=`, filtrado por `resolvePostLoginRedirect` [lido:
    `post-login-redirect.ts:8-16`]. O filtro só recusa `//` e `://`, então aceita `/\evil.com` [lido].
  - `handleOAuthCallback` **cria a linha em `public.users`** para uma identidade Google nova [revisão:
    `auth.service.ts:315-319`].
  - O botão Google do `LoginForm` chama `signInWithGoogle()` **sem** repassar o `?redirect=` [revisão:
    `LoginForm.svelte:124`].
  - `authService.signIn` mexe no estado global do `authStore` [revisão: `auth.service.ts:181-190`].
  - Existe um "modo anônimo", que é uma flag no `localStorage` [lido: `lib/stores/auth.ts:15`].
- **Listener de auth (fato verificado).** O callback de `onAuthStateChange` em
  `frontend/src/routes/+layout.svelte:78-92` é `async` e faz `await authService.databaseSearchUser()`, que
  chama `getUser`/`getSession` [lido]. Porém `authService.onAuthStateChange`
  (`frontend/src/lib/services/auth.service.ts:470-473`) o embrulha num callback **síncrono**:
  `(event, session) => { callback(event, session); }`, que **não devolve a promise** [lido]. Assim o
  auth-js não espera por ele e não segura o lock: é um fire-and-forget tolerado pela regra global.
  - Risco: alguém trocar o embrulho para `=> callback(...)` (que devolve a promise) recria o deadlock.
  - Ação neste plano: guarda descrita em §3.6, com comentário e teste unitário. A página nova não adiciona
    nenhum listener.
- **Textos públicos atuais.**
  - Prometem: exclusão **por email**, resposta em 15 dias, logs de acesso por 6 meses (Marco Civil art. 15),
    contagens diárias por até 180 dias, falhas por até 30 dias, e que a cópia local "permanece até você
    desinstalar o app" [lido: `estudos/suporte` §`#excluir-conta`, `estudos/privacidade` §§2,5,7;
    revisão: `privacidade:93-96`].
  - A política geral só diz "solicitar a exclusão" e cita Google AdSense/DoubleClick [revisão:
    `routes/privacidade/+page.svelte:54`].
- **App.**
  - `StudyLinks.deletion = '$_site/suporte#excluir-conta'`, com `_site = …/estudos` [lido:
    `nofluxo_estudos/lib/data/links.dart:7-9`].
  - O tile em Conta tem `Key('open-deletion')` e o título "Excluir conta ou dados" [lido:
    `lib/ui/screens.dart:2272-2278`]; o teste `test/review_test.dart:1383` usa essa chave [comando].
  - O app só tem login por senha, **sem cadastro** [revisão: `lib/data/auth.dart:50`].
  - O LISTING manda os revisores usarem a conta demo [revisão: `store/LISTING.md:64`].
- **Schema `study`.**
  - Não está em produção [lido: `plans/2026-10-18_estudos-api-deploy-separado.md`,
    `PRODUCAO-CONTEUDO.md` §9].
  - **BLOCKER-PROD-STUDY-01**: FKs `NO ACTION` + `_deny_mutation` impedem excluir usuário com dados de
    estudo [lido: PRODUCAO-CONTEUDO.md §8]. Este plano resolve esse bloqueio.
- **Plano paralelo de comentários** (`plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md`), em revisão
  por outro agente. A numeração foi acordada pelo mantenedor:
  - A comentários fica `202610120022_study_comment_safety.sql`, que cria:
    - o guard `study._comment_update_guard` (SECURITY DEFINER), que nega DELETE e qualquer troca de
      `parent_id`;
    - `comment_blocks(blocker_id, blocked_id, source_comment_id NULL ON DELETE SET NULL)`, com o índice
      `study_comment_blocks_blocked` em `blocked_id`;
    - `comment_block_actions(user_id, day, actions)`, o contador diário de bloqueios (FK `user_id` NO
      ACTION);
    - `comment_suspensions(user_id, actor_id, lifted_by, source_comment_id NULL SET NULL)`;
    - `community_terms_acceptances(user_id, version)`;
    - em `comment_moderations`: `source IN ('moderator','auto_reports','author','suspension')`, com
      `actor_id` NULL só para `auto_reports`;
    - os status `visible`/`held`/`hidden`/`deleted_by_author`.
  - **Este** plano fica com a **0023**.

## 2. Decisões de desenho (resumo)

| # | Decisão | Por quê |
|---|---|---|
| D1 | Rota pública `/excluir-conta`, prerenderizada, com estados deslogado e logado. O h1 usa o título exato da loja, "NoFluxo dos Estudos", junto com "NoFluxo" (o site), e os passos ficam no topo. "Crianex" **não** aparece como desenvolvedor. | O Google Play exige URL acessível deslogado e o nome do app **ou** do desenvolvedor como na loja. O nome do app basta, e o desenvolvedor na loja é a pessoa física, não "Crianex" [revisão r2-auth #18]. |
| D2 | A prova de login recente é o claim `amr` do access token com `timestamp` ≤ 10 min, verificada no backend **antes** de qualquer efeito. | O refresh não renova `amr` [revisão]; não precisa de tabela nova de nonce. |
| D3 | Ordem síncrona: `iniciar` → `signOut(global)` (não fatal) → **ban** (se falhar: unban idempotente) → **lotes de estudo** (§4.7) → RPC atômica final → Storage → `deleteUser` → `login_removido` → 2ª passagem após a validade do JWT → `concluida`. | O ban antes do signOut fazia o `/logout` dar 403 [revisão]. O ban é a prova exigida pelas RPCs. Os lotes existem porque a RPC roda sob o `statement_timeout` de 8 s do `authenticator` (§4.7). A 2ª passagem cobre a janela do JWT no PostgREST. |
| D4 | O SQL de `public` fica em funções SECURITY DEFINER (dono `postgres`, VOLATILE, EXECUTE só para `service_role`): `public.excluir_dados_estudo_lote` e `public.excluir_dados_da_conta`. Elas só agem com um pedido do mesmo `auth_id` num status permitido **e** com o usuário banido; derivam o email de `auth.users`; chamam as funções de `study` se o schema existir. | Enquanto o status é `iniciada`, nada foi apagado e a falha desfaz tudo. O primeiro lote grava `apagando` na mesma transação: daí em diante o pedido só anda para a frente. A posse da service key não basta para apagar "qualquer um" por uma chamada só. |
| D5 | A imutabilidade é preservada por **autorização transacional**: os triggers (SECURITY DEFINER) só aceitam o DELETE de aluno com uma linha em `study.erasure_grants` para `pg_current_xact_id()` e o mesmo usuário; só `postgres` escreve nessa tabela. | Não muda FK nem libera UPDATE, e não depende de GUC (BLOCKER-02). |
| D6 | Os comentários do titular são **apagados de fato**, inclusive os `deleted_by_author`. As respostas de outros alunos ficam e perdem o pai (`parent_id = NULL`). Comentários denunciados ou moderados também são apagados (**padrão adotado; mantenedor pode vetar**). | Não há conta "lápide" e o texto do titular sai. |
| D7 | **Recusas, cada uma com um procedimento.** (a) Linha em `public.admins`: outro superadmin remove o papel. (b) Autoria editorial ou moderação de terceiros: o mantenedor transfere a autoria para a conta-sentinela com uma função só-`postgres` (§6.2). Moderações `source='author'` **não** recusam. A conta demo **não** é recusada (§8.4). | A trilha editorial precisa de um autor responsável, e a recusa não pode ser um beco sem saída (art. 18). |
| D8 | O registro do pedido fica em `public.exclusoes_conta`. É **pseudonimizado (hash sha256 do `auth_id`)**, guarda o protocolo (`pedido_id`), datas, status e contagens, e é retido por **5 anos**. Base: LGPD art. 7 II/VI + art. 16 I; CDC art. 27. O id fica em claro só enquanto há trabalho pendente. | Serve de prova de atendimento. Por que sha256 e não HMAC: ver §6.1. |
| D9 | O email continua como alternativa (falha, admin, sem email confirmado, exclusão só dos dados do app), com resposta em **15 dias** (**padrão adotado; mantenedor pode vetar**). | Pedido explícito do mantenedor. |
| D10 | Não há tela de exclusão no app. O tile "Excluir conta", em Conta, abre `https://no-fluxo.crianex.com/excluir-conta`. | Decisão do mantenedor: a Apple 5.1.1(v) aceita link direto quando o app não cria contas, e o app só faz login. |

## 3. UX — página `/excluir-conta` (pt-BR)

**URL.** Fica `/excluir-conta` (**padrão adotado; mantenedor pode vetar**).

**Arquivos novos:**
- `frontend/src/routes/excluir-conta/+page.svelte` e `+page.ts` (`prerender = true`);
- `frontend/src/lib/services/conta-exclusao.service.ts`, com teste.

**Onde registrar a rota:**
- `PUBLIC_ROUTES_EXACT` (`authGuard.ts`) e `PUBLIC_ROUTES` (`lib/config/routes.ts`);
- sitemap e `PageMeta`.

**Estilo.** O mesmo das páginas `/estudos/*` (`.estudos-doc`).

### 3.1 Topo fixo (HTML prerenderizado, visível para o revisor do Play)
- **h1**: "Excluir sua conta — NoFluxo e NoFluxo dos Estudos". "NoFluxo dos Estudos" é o título exato
  da loja (`LISTING.md`: "Nome (ambas)"). Não há "(Crianex)" no h1.
- **Logo abaixo, "Como excluir" em 3 passos:**
  1. Entre com a sua conta nesta página.
  2. Confirme sua identidade.
  3. Digite EXCLUIR e confirme.
- **"Vale para o site e para o app, que usam a mesma conta."**
- **Depois vêm:**
  - o que é apagado (site e app);
  - o que é mantido, por quanto tempo e por quê (§5.4), incluindo os operadores (§5.5);
  - o caminho por email (falha, admin, email não confirmado, só dados do app), com resposta em até 15 dias,
    para `contato@crianex.com` (o mesmo endereço das páginas atuais e do plano de comentários).

### 3.2 Estados (máquina com `$state`)

1. **Carregando** (bootstrap do `authStore`): skeleton com `aria-busy`.
2. **Deslogado.**
   - Inclui o HTML prerenderizado e o **modo anônimo** (flag local).
   - Botão "Entrar para continuar" → `/login?redirect=%2Fexcluir-conta`.
   - O caminho por email aparece em destaque, porque quem nunca confirmou o email não consegue sessão.
3. **Retomada.** Ao abrir, se `sessionStorage` tem um `pedido_id` e um `user_id_esperado` desta aba, chama
   primeiro `POST /conta/exclusao-status` (§3.4). Isso vale antes de mostrar o resumo ou exigir login.
4. **Logado — resumo.**
   - Mostra "Você está conectado como <email>".
   - Mostra as contagens de `GET /conta/exclusao-resumo` (só números).
   - Avisos:
     - "Um simulado em andamento será perdido" (**padrão adotado; mantenedor pode vetar**);
     - "Comentários seus, inclusive os denunciados, serão apagados; respostas de outras pessoas ficam sem o
       comentário original".
   - Se houver bloqueio (`CONTA_ADMIN`, `CONTA_COM_AUTORIA_EDITORIAL`), mostra a recusa e o email, com o
     texto "o mantenedor transfere a autoria e você recebe o link de volta".
5. **Reautenticação** (passo 1 de 2). A página **não** chama `authService.signIn`. Usa um
   `reautenticar.ts` dedicado, que fala com `supabase.auth` direto e não toca no `authStore` global.
   - **Antes de qualquer método:** grava `excluir_conta.user_id_esperado = user.id` em `sessionStorage`.
   - **Senha** (se `providers` contém `email`):
     - formulário com um campo `username`/email `readonly`, `autocomplete="username"`;
     - campo de senha com `autocomplete="current-password"` e colagem permitida;
     - chama `signInWithPassword`;
     - se o `user.id` do resultado for diferente do esperado: aborta, `signOut({scope:'local'})` e mostra
       "Você entrou com outra conta".
   - **Código por email** (sempre disponível; é a única opção sem senha):
     - `signInWithOtp({email, options:{shouldCreateUser:false}})`, depois
       `verifyOtp({email, token, type:'email'})` **na mesma aba**. O revisor leu o GoTrue v2.196.0
       (`verify.go`, `verifyPost`): o código é verificado e a sessão é emitida sem flow-state, então funciona
       sob PKCE, com `amr` = `otp` [revisão r2-auth #8].
     - **O comprimento não é fixo.** O GoTrue hospedado permite configurar o tamanho do OTP. O campo aceita
       `^\d{6,10}$`, sem `maxlength=6`, e o rótulo diz "código enviado para o seu email", sem citar
       "6 dígitos". O preflight registra o valor real.
     - O campo usa `inputmode="numeric"` e `autocomplete="one-time-code"`.
     - **Reenviar com contagem regressiva.** O botão "Reenviar código" fica desabilitado por 60 s
       após cada envio, com o texto "Reenviar em 0:42" (atualizado a cada segundo, sem `aria-live` por
       segundo; um anúncio só quando habilitar). Se o GoTrue responder 429 (`over_email_send_rate_limit`),
       a contagem recomeça e a mensagem diz "Aguarde antes de pedir outro código".
     - **Template só com código.** O template "Magic Link" de produção passa a ter só `{{ .Token }}`, sem
       `{{ .ConfirmationURL }}`. Assim o email não traz um link PKCE que falharia em outro aparelho. Nenhum
       outro fluxo usa `signInWithOtp` [revisão r2-auth #8: grep]. Isso é conferido no preflight (§6.4).
     - Pré-requisito: verificar se há SMTP próprio, porque os limites/hora do mailer embutido e o rate
       limit de OTP do GoTrue podem bloquear [inferido].
   - **Google** (se o usuário só tem Google):
     - chama `signInWithOAuth({provider:'google', options:{redirectTo:
       origin + '/auth/callback?next=' + encodeURIComponent('/excluir-conta?etapa=confirmar') + '&reauth=1',
       queryParams:{prompt:'select_account'}}})`.
     - Ramo dedicado no callback: com `reauth=1`, `/auth/callback` faz só a troca do código por sessão.
       **Não chama** `handleOAuthCallback`, logo não cria nada em `public.users`. Depois compara o
       `user.id` com `user_id_esperado`.
     - **`user_id_esperado` ausente** (por exemplo, a troca terminou numa aba nova sem o `sessionStorage`)
       conta como divergência.
     - **Divergência:** a troca do código já **substituiu** a sessão original. Então o callback faz
       `signOut({scope:'local'})`, e o usuário fica **totalmente deslogado**. A página volta ao estado
       **Deslogado** com o aviso "Você escolheu outra conta Google. Por segurança, saímos da sua sessão.
       Entre de novo com a conta que quer excluir." Não volta ao passo 1.
     - Resíduos aceitos e divulgados neste plano (não na página):
       - uma identidade Google nova ainda cria um `auth.users` no GoTrue;
       - se a conta Google escolhida tiver um email verificado igual ao de **outra** conta NoFluxo, o GoTrue
         pode **vincular** essa identidade Google à outra conta (vínculo automático por email). É um efeito
         colateral sobre outra conta, e não há como evitá-lo do lado do cliente [inferido do comportamento
         de vínculo do GoTrue; não executado; conferir no gate §8.3].
     - O PKCE aqui é na mesma aba/navegador, então não sofre o problema do email.
   - O front confere o `amr` localmente só para pular o passo; quem decide é o backend (D2).
6. **Confirmação** (passo 2 de 2).
   - **Protocolo antes do envio.** Ao entrar no passo, o `pedido_id` (UUID v4, `crypto.randomUUID()`) é
     gerado, guardado em `sessionStorage` e **mostrado**: "Protocolo do pedido: <pedido_id>", com botão
     "Copiar protocolo" e a dica "Guarde este número. Se a página fechar, ele serve para consultar o
     pedido com o suporte." Assim o titular tem o protocolo mesmo se a aba fechar durante o processamento.
   - Campo "Digite EXCLUIR para confirmar": aceita após `trim()` e comparação sem diferenciar maiúsculas.
   - Checkbox "Entendo que a exclusão é permanente e vale para o site e o app".
   - Botão destrutivo "Excluir minha conta", desabilitado até os dois serem válidos.
7. **Processando.**
   - **Antes do POST**, a página relê `supabase.auth.getSession()` e compara `session.user.id` com
     `user_id_esperado`. Se diferirem (por exemplo, outra aba trocou de conta, já que a sessão vive em
     cookies compartilhados), aborta sem POST e mostra "A conta conectada mudou em outra aba. Nada foi
     apagado. Recarregue a página." O mesmo id vai no body (`user_id_esperado`) e o backend confere de novo
     (§4.2).
   - O botão vira "Excluindo…". Uma região `aria-live="polite"` dá o progresso, com bloqueio de duplo
     clique e `beforeunload`.
8. **Resultado** (§3.3).

### 3.3 Mapa de respostas → estado (regra: na dúvida, perguntar o status)

| Resposta do POST | Estado mostrado |
|---|---|
| 200 `{status:'concluida', protocolo}` | Sucesso (abaixo). |
| 202 `{status:'em_andamento', protocolo}` | Polling do status. Texto: "Seu pedido está sendo processado; ele termina automaticamente. Protocolo: <pedido_id>". |
| 401 `REAUTENTICACAO_NECESSARIA` **antes** de efeito (o backend só devolve isso no passo 0) | Volta ao passo 1. |
| 409 `CONTA_DIFERENTE` (passo 0, sem efeito) | "A conta conectada mudou. Nada foi apagado. Recarregue a página e confira a conta." |
| 409 `CONTA_BLOQUEADA` (passo 0, sem efeito) | "Sua conta está bloqueada; a exclusão automática não está disponível. Escreva para contato@crianex.com." |
| 409 `PEDIDO_ATIVO {status}` (outro protocolo já ativo para a mesma conta) | Não re-POSTa. Passa a mostrar o status do pedido ativo: "Já existe um pedido de exclusão em andamento para esta conta". Polling pelo **novo** `pedido_id` não faz sentido: a resposta traz o `pedido_id` ativo (só para o próprio titular autenticado), e a página passa a acompanhá-lo. |
| 409 `PEDIDO_ENCERRADO` (o mesmo `pedido_id` terminou em `falhou_sem_efeito`) | Gera um `pedido_id` novo e volta ao passo 2. |
| 401/403 de outro tipo, qualquer 5xx sem `codigo`, erro de rede ou timeout | **Primeiro** consulta o status com o `pedido_id`. Só re-POSTa se a resposta for 404 (pedido desconhecido), e no máximo **uma vez** por `pedido_id`. |
| 5xx com `codigo:'NADA_APAGADO'` (explícito) | "Nada foi apagado. Por segurança, você foi desconectado em **todos** os aparelhos, inclusive no app. Entre de novo para tentar outra vez ou use o email". O backend só manda isso depois de confirmar o unban (§4.4). |
| 409 `CONTA_ADMIN` / `CONTA_COM_AUTORIA_EDITORIAL` | Explica e oferece o email (procedimento D7). |
| 429 | "Muitas tentativas; tente mais tarde". |
| 503 `EXCLUSAO_INDISPONIVEL` | "Exclusão automática temporariamente desligada; nada foi apagado" + email. |

**O cliente nunca retoma por conta própria depois do ban.** Um novo POST com o mesmo `pedido_id` só é
enviado se o status for 404, e só uma vez por `pedido_id` (marca `reenviado=1` no `sessionStorage`). Se
o 2º POST também acabar em erro sem código, a página só consulta o status e mostra o caminho por email.
Isso evita o laço 500 → 404 → re-POST entre duas abas. Quem retoma é a reconciliação (§4.5).

**Status consultado → tela:** `em_andamento` → polling; `concluida` → sucesso; `falhou_sem_efeito` → a
mesma tela de `NADA_APAGADO`. O servidor só devolve `falhou_sem_efeito` **depois** de confirmar o unban
(§4.1). Antes disso, a resposta continua `em_andamento`, para nunca mandar "entre de novo" a quem ainda
está banido.

**Polling** do status: backoff de 2 s, 4 s, 8 s, até 30 s, por no máximo 10 min. Depois disso a tela diz
"Vamos terminar automaticamente; guarde o protocolo <pedido_id>; se em 24 h sua conta ainda existir, escreva
para contato@crianex.com".

**Tela de sucesso:**
- "Sua conta foi excluída. Protocolo: <pedido_id>". O protocolo é a única chave para o titular falar do
  pedido depois.
- O que ficou retido (§5.4).
- "Você foi desconectado em todos os aparelhos."
- "No celular: desinstale o app NoFluxo dos Estudos ou limpe os dados do app para apagar a cópia local."
- O front faz `signOut({scope:'local'})` (erro ignorado), limpa os stores e o `localStorage` e mantém a tela,
  que não depende de sessão.

### 3.4 Acessibilidade
- **Estrutura:** um `h1`; passos com `h2` e a indicação "Passo 1 de 2"; o foco vai para o título de cada
  estado novo.
- **Formulários:** `label` explícito, `aria-describedby` para ajuda e erro, `aria-invalid`.
- **Erros:** ficam em `role="alert"` (não só por cor); o progresso fica em `aria-live="polite"`.
- **Controles:** botões nativos, alvo ≥ 44 px, contraste AA, sem animação essencial.
- **Ferramentas:** a skill `accessibility-audit`, com `tests-e2e/a11y.spec.ts` como modelo.

### 3.5 Ajustes no login existente (necessários para o fluxo)
- `LoginForm.svelte`: o botão Google repassa o `?redirect=` como
  `redirectTo: origin + '/auth/callback?next=' + encodeURIComponent(redirect)`.
- `resolvePostLoginRedirect`: passa a recusar candidatos que contenham `\`, com um teste para `/\evil.com`.

### 3.6 Guarda do listener de auth
- **Em `auth.service.ts:470-473`**, um comentário explica que o embrulho deve continuar síncrono e não
  devolver a promise do callback, citando a regra do deadlock do auth-js.
- **Teste unitário** em `auth.service.test.ts`:
  - mocka `supabase.auth.onAuthStateChange`, captura o callback interno e passa um callback `async` de
    usuário;
  - afirma que o callback interno retorna `undefined`, e não uma `Promise`.
- **A página nova não registra listener.** Ela lê a sessão por `getSession()` fora de callbacks.
- **Corrigir o `+layout.svelte`** para usar um callback síncrono com `setTimeout` fica como recomendação
  separada, fora deste escopo: hoje o comportamento é tolerado.

## 4. Backend

**Arquivos novos:**
- controller `backend/src/controllers/conta_controller.ts` (`name: "conta"`);
- serviço `backend/src/services/conta_exclusao.service.ts`, com lógica pura e testável, recebendo o
  Supabase injetado;
- limiters em `config/rate_limit.ts`, registrados em `index.ts`.

### 4.1 Rotas
- **`GET /conta/exclusao-resumo`** (autenticada). Chama `public.exclusao_conta_resumo(p_auth_id)` e devolve
  `{ bloqueio, contagens }`.
- **`POST /conta/excluir`** (autenticada). Body: `{ pedido_id: uuid v4, confirmacao: string,
  user_id_esperado: uuid }`.
  - `pedido_id` é validado no servidor com a regex de UUID v4 (versão 4, variante 10xx); fora disso, 400.
  - `confirmacao` passa por `trim().toUpperCase() === 'EXCLUIR'`.
  - `user_id_esperado` é obrigatório; ver §4.2 passo 5.
- **`POST /conta/exclusao-status`** (**sem** auth). Body: `{ pedido_id }`.
  - Usa POST para o id não cair na query string, que vai para os logs de acesso do Traefik.
  - Devolve só `{status: 'em_andamento'|'concluida'|'falhou_sem_efeito'}`.
  - Id desconhecido ou inválido → **o mesmo** `404 {codigo:'PEDIDO_DESCONHECIDO'}`.
  - Mapa: `iniciada`, `apagando`, `dados_apagados`, `arquivos_pendentes` → `em_andamento`;
    `login_removido`, `concluida` → `concluida`; `falhou_sem_efeito` → `falhou_sem_efeito` **só se**
    `desbanido_em IS NOT NULL` (unban confirmado), senão `em_andamento`.
  - Precisa existir porque, depois do ban, o token deixa de valer.

### 4.2 AuthN/AuthZ (passo 0, sem efeito)
1. `getAuthenticatedUser(req)` valida o token no Auth. Recusa `user.is_anonymous`.
2. Lê os claims com `getClaims(token)` **antes** de qualquer efeito e exige
   `max(amr[].timestamp) >= now − 600 s`. Se falhar → 401 `REAUTENTICACAO_NECESSARIA`.
3. Só o próprio usuário. O `auth_id` vem **só** do token; o header `User-ID` é ignorado; não usa
   `checkAuthorization`.
4. Flag `ACCOUNT_DELETION_ENABLED` (padrão `false`) → 503 `EXCLUSAO_INDISPONIVEL`.
5. **Mesma conta da tela.** No `POST /conta/excluir`, `body.user_id_esperado` ausente ou diferente do
   `sub` do token → 409 `CONTA_DIFERENTE`, **antes** de `iniciar`. Cobre a troca de conta em outra aba: a
   sessão vive em cookies compartilhados (`client.ts`, `setAll` com `document.cookie`), e qualquer login
   novo de outra conta também passaria pelo teste do `amr` [revisão r2-auth #3].
6. **Ban preexistente.** `auth.admin.getUserById(sub)`; se `banned_until > now()` → 409 `CONTA_BLOQUEADA`,
   sem efeito. Na prática o `getUser` do passo 1 já recusa um usuário banido. Este passo fecha a janela de
   um ban aplicado entre os dois, para que o unban deste fluxo nunca levante um ban que ele não aplicou.
   Hoje não existe outro uso de `ban_duration`/`banned_until` no repo [revisão r2-auth #10: grep].

### 4.3 Limites
- **`POST /conta/excluir`:** 5 req / 15 min por IP. No banco, no máximo 5 pedidos por sujeito em 24 h e um
  índice único parcial de pedido ativo por sujeito.
- **`GET /conta/exclusao-resumo`:** 30 req / 15 min por IP.
- **`POST /conta/exclusao-status`:** 120 req / 15 min por IP. É generoso por causa de NAT de campus e do
  polling, que tem backoff (§3.3).
- Todos são configuráveis por env. Limitação conhecida: os limiters são em memória e por pod, e zeram a cada
  deploy; o limite real é o do banco.

### 4.4 Ordem dos passos (POST)

**Regra geral.** Enquanto o status é `iniciada`, nada foi apagado. A primeira transação que apaga algo
(o primeiro lote, §4.7) grava `apagando` **no mesmo commit**. Daí em diante o pedido só anda para a
frente. Erros depois desse ponto viram 202 `em_andamento`, e a reconciliação termina o trabalho.

0. Passo 0 (§4.2, incluindo `CONTA_DIFERENTE` e `CONTA_BLOQUEADA`), depois o resumo. Se houver bloqueio
   → 409, sem efeito.
1. **`exclusao_conta_iniciar(p_pedido, p_auth_id)`**, sob `pg_advisory_xact_lock(hashtextextended(p_auth_id::text,0))`:
   - pedido novo, sem outro ativo → cria a linha `iniciada`, com `auth_id_pendente` e `solicitado_em`;
   - `pedido_id` que já existe com **outro** `sujeito_sha256` → 409 `PEDIDO_INVALIDO`;
   - **outro** `pedido_id` ativo para o mesmo sujeito (o índice único parcial) → a função detecta isso
     **antes** do INSERT e devolve `{codigo:'PEDIDO_ATIVO', pedido_id, status}` → 409 `PEDIDO_ATIVO`.
     Não chega a violar o índice, logo não vira 500 do wrapper;
   - mesmo pedido ainda `iniciada` ou `apagando` (outra aba está processando) → 202 `em_andamento`, sem
     repetir nenhum passo;
   - mesmo pedido `dados_apagados`/`arquivos_pendentes` → 202 (a reconciliação termina);
   - mesmo pedido `concluida`/`login_removido` → 200 idêntico;
   - mesmo pedido `falhou_sem_efeito` → 409 `PEDIDO_ENCERRADO`; o cliente gera um id novo;
   - mais de 5 pedidos do sujeito em 24 h → 429.
2. **`auth.admin.signOut(token, 'global')`**, ainda com o usuário **não** banido.
   - Revoga refresh tokens e sessões em todos os aparelhos.
   - Um erro aqui **não é fatal**: é registrado em `ultimo_erro` e o fluxo segue, porque ban e `deleteUser`
     cobrem o caso.
3. **`auth.admin.updateUserById(id, { ban_duration: '876000h' })`.**
   - Bloqueia novo login, refresh, `/user` e, portanto, as duas APIs.
   - **Erro no ban** (timeout, 5xx, resposta perdida): o ban pode ter sido aplicado mesmo assim. Por
     isso o backend **sempre** manda o unban idempotente (`ban_duration:'none'`):
     - unban OK → `exclusao_conta_marcar(p,'falhou_sem_efeito')` (§6.1), depois
       `exclusao_conta_desbanido(p)` (grava `desbanido_em` e zera `auth_id_pendente`) → 500
       `{codigo:'NADA_APAGADO'}`;
     - unban com erro → **não** marca nada. A linha fica `iniciada`, e a resposta é 500 sem código. O
       cliente consulta o status e recebe `em_andamento`. A reconciliação (§4.5) refaz o unban e marca a
       falha.
4. **Lotes de estudo, depois a RPC final** (§4.7, §6.1).
   - Laço: `public.excluir_dados_estudo_lote(p_pedido, p_auth_id)` até `restante = false`, no máximo
     `EXCLUSAO_MAX_LOTES` chamadas (padrão 200) e 60 s de relógio na requisição. Ao passar disso, a
     resposta é 202 e a reconciliação continua os lotes.
   - Depois, `public.excluir_dados_da_conta(p_pedido, p_auth_id)`: o resto do `study` e todo o `public`,
     numa transação só. Grava `dados_apagados` e as contagens **na mesma transação**.
   - O fetch do backend para cada RPC tem timeout de **20 s**, maior que o `statement_timeout` efetivo
     (8 s local; o preflight registra o hospedado, §6.4). O timeout do cliente HTTP fica sempre maior que
     o do banco, para o backend não desistir de uma transação que ainda vai commitar.
   - **Qualquer erro, timeout ou resposta perdida** numa dessas chamadas →
     `exclusao_conta_marcar(p,'falhou_sem_efeito')` **primeiro**. A função toma o mesmo advisory lock e
     faz `SELECT … FOR UPDATE` na linha, então **espera** a transação da RPC terminar, se ainda houver
     uma. Ela devolve `{mudou, status}`:
     - `mudou = true` (estava `iniciada`): unban; se o unban der certo, `exclusao_conta_desbanido(p)` →
       500 `NADA_APAGADO`. Se o unban falhar → 500 sem código (status `em_andamento`); a varredura de
       `falhou_sem_efeito` banido (§4.5) refaz o unban;
     - `mudou = false` com status `apagando`/`dados_apagados` (a RPC commitou; a resposta se perdeu) →
       segue para o próximo lote, para a RPC final ou para o passo 5. Nunca faz unban;
     - `mudou = false` com status `falhou_sem_efeito` (a reconciliação marcou antes) → unban idempotente
       e o mesmo tratamento de `mudou = true`;
     - a própria `marcar` falha → 500 sem código; o cliente consulta o status, e a reconciliação decide.
5. **Storage.** Lista e remove `ticket-attachments/<auth_id>/…`, paginado. Em erro → `arquivos_pendentes`
   e **para aqui** (202). O passo 6 só roda com o Storage limpo, porque o preflight pode encontrar FK de
   `storage` para `auth.users` (§6.4), e então o `deleteUser` falharia.
6. **`auth.admin.deleteUser(id, false)`.**
   - Até 3 tentativas com backoff; "user not found" conta como sucesso.
   - Erro de FK (dado criado na janela) → reexecuta a RPC final uma vez. Ela é idempotente para pedidos
     `dados_apagados`; o requisito de ban continua valendo.
7. **`exclusao_conta_login_removido(p)`** → status `login_removido` e `auth_apagado_em = now()`. Responde
   200 `concluida`. Se o passo 6 esgotar as tentativas → 202 `em_andamento`.
8. **(Assíncrono) 2ª passagem.** Quando `auth_apagado_em + JWT_EXPIRY + 10 min` passar:
   - `exclusao_conta_segunda_passagem(p)` apaga de novo, em `public`, as tabelas **sem FK** (§5.1, marcadas
     "2ª") por `auth_id_pendente`;
   - depois grava `concluida` e `auth_id_pendente = NULL`.
   - A função só age se `NOT EXISTS auth.users(id)`, ou seja, só limpa resíduo de usuário inexistente.

### 4.5 Reconciliação (job)
- **Onde roda:** um job no backend a cada 5 min, mais um CLI `node` para o mantenedor.
- **Reivindicação com lease:** `exclusao_conta_reivindicar(p_limite)` faz
  `UPDATE … SET lease_ate = now() + '5 min' WHERE pedido_id IN (SELECT … WHERE lease_ate IS NULL OR
  lease_ate < now() … FOR UPDATE SKIP LOCKED LIMIT p_limite) RETURNING`. Pods sobrepostos no rolling update
  e o CLI não pegam o mesmo pedido.
- **Varreduras:**
  - **`iniciada` há mais de 2 min.** A correção não depende de um tempo máximo da RPC (a premissa da v2,
    "≤ 120 s", estava errada; ver §4.7). Ela vem da trava: `marcar` espera a transação em curso. Passos:
    `marcar` → se `mudou`, unban → `desbanido`. Um request lento que chame a RPC depois disso é recusado,
    porque o status não é mais `iniciada` (e o usuário não está mais banido).
  - **`falhou_sem_efeito` com `desbanido_em IS NULL`** (unban não confirmado): lê `banned_until` por
    `getUserById(auth_id_pendente)`; se `> now()`, unban; depois `desbanido`. Usuário inexistente também
    conta como desbanido.
  - **`apagando` há mais de 2 min**: continua os lotes, depois a RPC final e os passos 5 → 7. Nunca faz
    unban.
  - **`dados_apagados`/`arquivos_pendentes` há mais de 2 min**: passos 5 → 7.
  - **`login_removido` já vencido**: passo 8.
- **Alerta:** depois de 24 h sem sucesso, loga um alerta (só `pedido_id` e o hash curto).
- **Runbook:** consulta somente leitura em `exclusoes_conta` mais a exclusão manual no Dashboard.

**Logs:** nunca registrar email, token ou id em claro; só `pedido_id` e os 8 primeiros caracteres do hash.

### 4.6 Sessões ativas e janela do JWT
- **No Auth:** depois do passo 2, as sessões não existem mais; depois do passo 3, o refresh e o `/user`
  recusam. A outra aba recebe `SIGNED_OUT` pelo `BroadcastChannel` do auth-js [revisão:
  `GoTrueClient.js:183-188`].
- **No PostgREST:** o PostgREST confere só a assinatura e a validade do JWT [revisão]. Por isso, um access
  token emitido antes do passo 2 continua aceito por até `JWT_EXPIRY` (padrão 3600 s; confirmar no preflight).
  - Com esse token, outra aba ou o app podem gravar em tabelas expostas.
  - Depois do passo 6, inserções em tabelas com FK para `auth.users` falham.
  - Tabelas **sem FK** são limpas na 2ª passagem.
  - Texto da política: "dados gravados por um aparelho ainda conectado são apagados em até ~1 h e 10 min".
- **App:** o refresh falha e o supabase_flutter emite `signedOut` [inferido].
- **`mcp_agent`:** o grep não encontrou validação própria de JWT [comando: grep por
  `get_user`/`jwt.decode`/`JWT_SECRET`, sem resultado]. Confirmar na implementação que ele só é chamado pelo
  backend autenticado.

### 4.7 Tempo de execução: `statement_timeout`, lotes e `safeupdate`

**Fato** [comando: `BEGIN READ ONLY` em `pg_db_role_setting`, local, 2026-10-18; revisão r2-sql #4]:
- `authenticator` tem `statement_timeout=8s`, `lock_timeout=8s` e
  `session_preload_libraries=supautils, safeupdate`;
- `authenticated` tem 8 s, `anon` 3 s, e `service_role` não tem nada próprio.
- Uma chamada RPC do PostgREST como `service_role` roda, portanto, sob **8 s**, e não sob 120 s.
- Um `SET statement_timeout` na própria função **não** estende esse limite: o revisor rodou uma função
  com `SET statement_timeout='60s'` e `pg_sleep(2)` sob 1 s de sessão, e ela foi cancelada.
- Medida do revisor (PG 15 num laptop, com todos os índices da 0023): `apagar_dados_da_conta` para 100k
  tentativas, 100k slots, 10k sessões e 3.686 cartões levou **4,8 s**. Num hospedado mais lento, isso
  passaria de 8 s [inferido]. O resultado seria `NADA_APAGADO` permanente para os usuários mais ativos.

**Estratégia escolhida: lotes idempotentes antes da chamada atômica final.**
- `public.excluir_dados_estudo_lote(p_pedido, p_auth_id)` (§6.1) exige as **mesmas** precondições da
  RPC final: advisory lock, pedido do mesmo `auth_id` em `iniciada` recente ou `apagando`, e usuário
  banido. Ela chama `study.apagar_lote_de_estudo(u, 2000, 1500)` (§6.2 f), que é só-`postgres`.
- Cada lote apaga até 2.000 linhas por comando, nas tabelas volumosas do aluno (cartões, feedback,
  tentativas, slots, sessões, leituras), na ordem das FKs. Ele para quando passa de 1,5 s de orçamento.
  Na medida acima, isso dá ≈ 45 mil linhas/s; um comando de 2.000 linhas leva ≈ 0,05 s, com margem
  grande até 8 s mesmo num hospedado 3× mais lento [inferido da medida; a confirmar no ensaio §8.2].
- **No primeiro lote**, antes de apagar qualquer coisa, a função aplica as recusas D7 (admin e autoria
  editorial). Ela grava `apagando` na mesma transação. As recusas, portanto, ainda acontecem com o
  status `iniciada` e sem efeito.
- Depois dos lotes, a RPC final apaga o resto do `study` (simulados, comentários etc., de volume
  pequeno) e todo o `public` numa transação só. O teste de desempenho (§8.2) exige que ela fique abaixo
  de **2 s** com o fixture pesado, já depois dos lotes.

**Não adotado: `ALTER ROLE service_role SET statement_timeout='120s'`.**
- É uma mudança persistente de configuração no banco hospedado. Vale para **todas** as requisições
  `service_role`, inclusive as do backend principal, e tira delas a rede de segurança dos 8 s.
- Depende de o PostgREST aplicar as configurações do papel impersonado. Isso varia com a versão e teria
  de ser verificado em produção.
- Mesmo com 120 s, um usuário ainda mais pesado voltaria a estourar. Os lotes escalam com o volume.

**`safeupdate`.** O `authenticator` pré-carrega o `pg-safeupdate`, que recusa `DELETE`/`UPDATE` sem
`WHERE` em qualquer comando analisado na sessão, inclusive dentro de funções plpgsql [inferido do
mecanismo de hook; a confirmar no teste via PostgREST]. Regra: **todo** `DELETE`/`UPDATE` das funções
deste plano tem `WHERE` explícito (a renderização do revisor já tem). Os testes chamam as RPCs **pelo
PostgREST local** (`supabase` CLI, porta da API), não só por `psql` (§8.3).

## 5. Inventário de dados e destino

### 5.1 Schema `public` (+ Storage + Auth)

**Guardas.** Toda tabela fora do baseline `latest_init_from_export.sql` é acessada por `to_regclass(...)` +
`EXECUTE`, e a coluna é conferida em `information_schema.columns`. Isso vale para `ticket_messages`,
`ticket_reads`, `darcy_*`, `ai_saldo_registros`, `preferencias_grade`, `ai_usage_log.user_id` e `chat_*`
[revisão: o export de 16/07 não tem essas tabelas].

**Coluna "2ª".** Marca as tabelas sem FK que a 2ª passagem limpa de novo.

| Dado | Vínculo | Destino | 2ª | Evidência |
|---|---|---|---|---|
| `users` (email, nome, auth_id) | `auth_id = p` **ou** (`auth_id IS NULL AND email =` email de `auth.users`, comparação exata, sem `lower()`) | **apagar**. Nunca toca linha com outro `auth_id` | — | [revisão: `users_controller.ts:34-49,96-101`] |
| `dados_users` | `id_user` FK NO ACTION | **apagar** antes de `users` | — | [lido: export] |
| `historicos_usuarios` | `id_user` CASCADE | **apagar** explicitamente | — | [lido: export] |
| `notificacoes`, `vaga_assinaturas` | `id_user` CASCADE | **apagar** | — | [lido: export] |
| `preferencias_grade` | `id_user`, sem FK | **apagar** | sim | [lido: migração] |
| `chat_items`, **depois** `chat_sessions` | `session_id = user_id`; DDL fora do repo | **apagar** (com guarda) | sim | [lido: `supabase_session.ts`] |
| `ai_usage_log` (user_id, `request_excerpt`) | `user_id`, sem FK | **anonimizar**: `user_id=NULL`, `request_excerpt=NULL` | sim | [lido: `20260929_darcy_cota.sql`] |
| `darcy_uso_diario`, `darcy_cota_concessoes` (do usuário) | `user_id`, sem FK | **apagar** | sim | [lido] |
| `tickets` do usuário (+ `ticket_messages`, `ticket_reads`, `ticket_audit_log` por CASCADE) | `created_by` é NOT NULL com FK SET NULL, logo `deleteUser` falharia | **apagar**; `ticket_reads` do usuário em outros tickets também | — | [lido; revisão] |
| `ticket_audit_log.actor_id`, `tickets.assigned_to` (de terceiros) | FK SET NULL, coluna anulável | deixa o FK agir (allowlist §6.1) | — | [lido: export] |
| Storage `ticket-attachments/<auth_id>/…` | prefixo | **remover** | — | [lido] |
| `admins` | `auth_id` | **recusar** (D7a) | — | [lido] |
| `system_settings.updated_by` (NO ACTION) | ex-admin | `= NULL` na função | — | [lido] |
| `ai_pricing.updated_by`, `admins.created_by` | SET NULL ou sem FK | FK age (allowlist) | — | [lido] |
| `darcy_cota_concessoes.aprovado_por`, `ai_saldo_registros.registrado_por` | uuid sem FK | **retido** (registro contábil de admin); divulgado | — | [revisão] |
| `ticket_messages.author_id` de **ex-admin** em tickets de terceiros | NOT NULL, sem FK | **retido** (pertence ao ticket do outro titular); divulgado | — | [revisão] |
| `auth.users` + identities, sessions, refresh, mfa, one_time_tokens | — | **apagar** (`deleteUser`, hard) | — | [lido] |
| `auth.audit_log_entries` (email em `payload.actor_username`, IP) | — | **retido como log de acesso, 6 meses**, depois expurgado (§5.4) | — | [revisão: 804 linhas locais com `actor_username`] |
| Logs de acesso (Traefik/backend) | — | 6 meses (Marco Civil art. 15) | — | [lido] |
| Backups/PITR | — | até a rotação; divulgado | — | [inferido] |
| `exclusoes_conta` | hash | 5 anos (D8) | — | — |

Divergência local: `public.users.auth_id` é NO ACTION localmente e CASCADE no export [comando]. A função
apaga explicitamente nos dois casos.

### 5.2 Schema `study` (cadeia 0001–0023)

**FKs para `auth.users` hoje (0001–0021):** 14 `NO ACTION` e 3 telemetria CASCADE [comando:
`pg_constraint`, `BEGIN READ ONLY`, 2026-10-18]. As 14 são:
- `content_revisions.created_by`;
- `learner_sessions`, `learner_attempts`, `learner_cards`, `learner_feedback`, `learner_theory_reads`;
- `admin_actions.actor_id`;
- `comments`, `comment_likes`, `comment_reports`, `comment_moderations.actor_id`;
- `exam_sessions`, `exam_answers`, `exam_feedback`.

A 0022 adiciona **7** FKs `NO ACTION` para `auth.users`: `comment_blocks` (2: `blocker_id`, `blocked_id`),
`comment_block_actions` (1: `user_id`), `comment_suspensions` (3: `user_id`, `actor_id`, `lifted_by`) e
`community_terms_acceptances` (1) [lido: SQL da 0022 no plano de comentários §7; revisão r2-sql #1]. A v2
dizia "2+3+1" e esquecia `comment_block_actions`. O revisor rodou o cenário: depois de
`apagar_dados_da_conta(A)` sem esse DELETE, `DELETE FROM auth.users WHERE id=A` falha com 23503 em
`comment_block_actions_user_id_fkey`. Na RPC real, a verificação final de FKs levantaria, e todo usuário
que já bloqueou alguém receberia `NADA_APAGADO` para sempre.

**Triggers** [comando; revisão]:
- `learner_immutable` (BEFORE UPDATE OR DELETE) em learner_sessions/slots/attempts/feedback/theory_reads;
- `study_exam_slots_immutable`, `study_exam_answers_immutable`, `study_exam_feedback_immutable`;
- `exam_sessions` só tem `study_exam_rules_immutable` (UPDATE).

**Fatos usados nas recusas:**
- `admin_actions` **não tem trigger** [comando: `pg_trigger` = 0].
- `content_revisions` é selada por `_immutable_published` **só quando `status='published'`**
  [lido: 0001:337].
- `content_revisions.created_by` é anulável [lido: 0001:224].

| Ordem | Tabela | Destino |
|---|---|---|
| 0 | recusas: `admin_actions.actor_id`, `content_revisions.created_by`, `comment_moderations.actor_id` com `source <> 'author'`, `comment_suspensions.actor_id`/`lifted_by` | `CONTA_COM_AUTORIA_EDITORIAL` (D7b) |
| 1 | `INSERT INTO study.erasure_grants (xact,user_id,finalidade) VALUES (pg_current_xact_id(),u,'exclusao') ON CONFLICT DO NOTHING` | — |
| 2 | `learner_cards` (u) | apagar (também em lotes, §4.7) |
| 3 | `learner_feedback` **por `attempt_id` das tentativas de u** (sem FK composta [revisão]) | apagar (também em lotes) |
| 4 | `learner_attempts`, depois `learner_slots` (via sessões de u), depois `learner_sessions`, depois `learner_theory_reads` | apagar (também em lotes) |
| 5 | `exam_feedback` **pelos `answer`/`session` de u**, depois `exam_answers` (um DELETE só; a auto-FK é checada no fim do comando), depois `exam_slots`, depois `exam_sessions` | apagar; o simulado em andamento é perdido |
| 5a | **Travas da seção de comentários**, antes de qualquer escrita nela: `pg_advisory_xact_lock(hashtextextended(u::text,812041))` (a mesma chave de `run()` em `community.ts:25`) e `PERFORM 1 FROM study.comments WHERE user_id=u FOR UPDATE` | — (ver "Concorrência" abaixo) |
| 6 | `comment_blocks WHERE blocker_id=u OR blocked_id=u` | apagar |
| 6a | `comment_block_actions WHERE user_id=u` (contador diário; sem dependência de ordem) | apagar |
| 7 | `community_terms_acceptances WHERE user_id=u` | apagar |
| 8 | `comment_suspensions SET source_comment_id=NULL` quando aponta para comentário de u; depois `DELETE comment_suspensions WHERE user_id=u` | — |
| 9 | likes/denúncias feitos por u **ou** sobre comentários de u | apagar |
| 10 | `comment_moderations` sobre comentários de u, ou com `actor_id=u AND source='author'` | apagar |
| 11 | `UPDATE comments SET parent_id=NULL WHERE parent_id IN (comentários de u) AND user_id<>u` | desliga as respostas de terceiros |
| 12 | `DELETE comments WHERE user_id=u` (um comando só, inclui `deleted_by_author`) | apagar |
| 13 | `telemetry_devices/daily/loss_daily` | apagar explicitamente |
| 14 | `DELETE` da própria grant | — |

`search_jobs.input` não tem vínculo com o usuário e fica fora [lido: 0014].

**Concorrência com escritas de outros alunos** [revisão r2-sql #10; inferido, a testar]. A função
`public` usa a chave `hashtextextended(id,0)`, e a API de estudos usa `(…,812041)` por chamador. Sem a
trava do passo 5a, uma resposta, curtida ou denúncia de B sobre um comentário de A, commitada depois do
passo 11, faria o passo 12 falhar na checagem NO ACTION. A RPC inteira voltaria (`NADA_APAGADO`).
- Com o passo 5a, a checagem de RI de B (`FOR KEY SHARE` na linha do comentário de A) espera o
  `FOR UPDATE` da exclusão. Quando a exclusão commita, B falha limpo: 23503 na inserção, ou 0 linhas no
  `SELECT … FOR UPDATE` da denúncia. A API de estudos tem `lock_timeout` de 5 s; se a espera passar
  disso, B recebe 55P03.
- O plano de comentários (§9) mapeia 23503 em alvo de comentário e 55P03 para `NOT_FOUND`/503 explícitos
  em `comment()`, `react()` e `block()`.
- Não há ciclo de travas: a exclusão toma `(u,0)`, depois `(u,812041)`, depois as linhas de u. A API de
  estudos nunca toma a chave `(…,0)`. A suspensão pelo moderador toma `(moderador,812041)` e depois
  `(alvo,812041)`, mas o alvo da exclusão está banido e não age.

**Contagens e linhas apagadas.** Cada `DELETE` faz `GET DIAGNOSTICS c = ROW_COUNT` e soma em `n`. O
teste (§8.2) compara essas contagens com as linhas semeadas. Isso pega um BEFORE trigger que devolva
NULL e pule linhas em silêncio (r2-auth #5).

### 5.3 Preflight de colunas suspeitas (produção, somente leitura)

**Consulta.** Lista todas as colunas `uuid` e as colunas com nome `%email%`, `%user%`, `%author%`,
`%actor%`, `%_by`, `auth_id` ou `id_user`, em schemas não sistêmicos (exceto `auth`, `storage`, `extensions`,
`pg_*`, `information_schema`). Compara o resultado com esta **allowlist**:

- **Cobertas pela função:** todas as colunas das tabelas de §5.1 e §5.2.
- **Retidas e divulgadas:** `darcy_cota_concessoes.aprovado_por`, `ai_saldo_registros.registrado_por` e
  `ticket_messages.author_id` (ex-admin).
- **FK age:** `tickets.assigned_to`, `ticket_audit_log.actor_id`, `ai_pricing.updated_by`,
  `admins.created_by`.
- **Sem dado de usuário:** ids de catálogo acadêmico, `security_scans` e `search_jobs`.

Qualquer coluna fora da lista **bloqueia o deploy** até ser classificada neste plano.

O preflight também conta as linhas legadas (`users.auth_id IS NULL`); localmente são 0 [revisão].

### 5.4 O que fica retido (texto da página e das políticas)

| Item | Prazo | Base |
|---|---|---|
| Registro do pedido (`exclusoes_conta`: hash sha256 do id, protocolo, datas, status, contagens) | 5 anos após a conclusão; pedidos `falhou_sem_efeito`, 6 meses | art. 7 II/VI e art. 16 I LGPD; CDC art. 27 (prescrição de 5 anos) [inferido: raciocínio jurídico] |
| Logs de acesso (Traefik/backend) e `auth.audit_log_entries` (email, IP, evento de login) | 6 meses, depois expurgo | Marco Civil art. 15 |
| Backups/PITR do Supabase | até a rotação do plano (confirmar o prazo no preflight) | — |
| Respostas de outras pessoas a seus comentários | ficam, sem o comentário original | — |
| Trechos antigos de perguntas à Darcy (`ai_usage_log` anteriores a 2026-09-29, sem `user_id`) | até a política de retenção do log; não dá para ligá-los à conta | [revisão] |
| Mensagens de ex-administradores em tickets de outras pessoas; `aprovado_por`/`registrado_por` | enquanto durar o registro do outro titular ou o contábil | — |

**Expurgo de `auth.audit_log_entries`.** Uma função só-`postgres`,
`public.expurgar_auth_audit_log(p_limite int)`, apaga as linhas com `created_at < now() - '6 months'` em
lotes. É agendada por `pg_cron`, se existir, ou chamada pelo job de reconciliação **via** uma RPC dedicada só
para `service_role`.
- Pré-requisito no preflight: `has_table_privilege('postgres','auth.audit_log_entries','DELETE')`.
- Se o `postgres` hospedado não tiver DELETE ali, ou se o projeto já desliga o audit em Postgres
  (`GOTRUE_AUDIT_LOG_DISABLE_POSTGRES`), registrar a configuração real e ajustar só o texto [inferido].

### 5.5 Operadores e uso compartilhado (art. 18 §6)

Listados na página `/excluir-conta` e na política do **site** (`/privacidade`), com o que a exclusão
alcança. A política do **app** cita só o Supabase e diz que a Darcy é um recurso do site (texto final no
plano de comentários §8.5, parágrafo [E] de §4) [revisão r2-auth #16b]:
- **Supabase (hospedagem do banco, Auth e Storage):** alcançado pela exclusão; resta só o backup até a
  rotação.
- **Provedores de IA usados pela Darcy, só no site** (Maritaca, Google Gemini, via `mcp_agent`): as
  perguntas enviadas pelo site ficam sob a retenção do provedor. O app **não** envia dados a serviços de
  IA (`estudos/privacidade` §3, que continua verdadeiro).
  - Confirmar nos termos de API se há retenção e treinamento [inferido].
  - Confirmar que nenhum identificador de conta é enviado [inferido; ver §6.4].
  - Se houver retenção, o runbook prevê comunicar o provedor como o art. 18 §6 exige, ou registrar que não
    há vínculo com a conta.
- **Google AdSense/DoubleClick (site):** usa cookies do navegador, sem vínculo com a conta NoFluxo; não é
  alcançado pela exclusão. Explicar como limpar os cookies.

## 6. Migrações

### 6.1 `supabase/migrations/20261018_exclusao_conta.sql` (schema `public`, SQL Editor)

**Cabeçalho** no padrão de `20260929_darcy_cota.sql`: o que cria, "ANTES do deploy do backend" e um bloco de
REVERSÃO. O arquivo é idempotente e roda entre `BEGIN … COMMIT` com `SET LOCAL lock_timeout='3s'` e
`statement_timeout='60s'` (no SQL Editor; a execução das funções em produção segue §4.7).

**Tabela `public.exclusoes_conta`:**
- `pedido_id uuid PK`;
- `sujeito_sha256 text NOT NULL CHECK(length=64)`;
- `auth_id_pendente uuid`;
- `origem text CHECK IN ('web')`;
- `status text CHECK IN ('iniciada','apagando','dados_apagados','arquivos_pendentes','login_removido','concluida','falhou_sem_efeito')`;
- `tentativas int`;
- `ultimo_erro text CHECK(length<=80)`;
- `contagens jsonb`;
- `lease_ate timestamptz`;
- `solicitado_em`, `apagando_em`, `dados_apagados_em`, `auth_apagado_em`, `desbanido_em`, `concluido_em`
  (timestamptz).

**Índices e acesso:**
- único parcial `(sujeito_sha256) WHERE status IN ('iniciada','apagando','dados_apagados','arquivos_pendentes','login_removido')`;
- `(status, solicitado_em)`;
- RLS ligada sem policies;
- **`REVOKE ALL … FROM PUBLIC, anon, authenticated, service_role`** [revisão r2-sql #5]. O
  `pg_default_acl` local do `public` dá `arwdDxtm` a `service_role` em tabelas novas [comando: `BEGIN READ
  ONLY`, 2026-10-18]. Sem esse REVOKE, quem tem a service key poderia inserir uma linha `iniciada` direto
  (pulando o limite de 5 por 24 h e a checagem de sujeito) e depois alterar ou apagar a prova de 5 anos.
  Todo acesso passa pelas funções SECURITY DEFINER abaixo, cujo dono é `postgres`.

**Hash: sha256 simples, não HMAC.** A razão: a entrada é um UUID v4, com 122 bits aleatórios, então não há
ataque de dicionário que um segredo impeça. Quem tem o id em claro (backups, logs) teria o segredo no mesmo
ambiente. O HMAC só acrescentaria custódia e rotação de chave sem reduzir risco. O vínculo com o titular é o
protocolo (`pedido_id`) mostrado a ele.

**Funções.** Todas são `SECURITY DEFINER`, dono `postgres`, `VOLATILE`, `SET search_path = ''`, com nomes
qualificados, `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated` e `GRANT EXECUTE … TO service_role`.
**Todo `DELETE`/`UPDATE` tem `WHERE`** (`safeupdate`, §4.7).
- **`exclusao_conta_resumo(p_auth_id) → jsonb`**: só leitura; contagens e bloqueios.
- **`exclusao_conta_iniciar(p_pedido, p_auth_id) → jsonb`**, sob
  `pg_advisory_xact_lock(hashtextextended(p_auth_id::text,0))`:
  - recusa um pedido de outro sujeito;
  - devolve `PEDIDO_ATIVO` com o `pedido_id` e o status do pedido ativo, se houver outro, antes do INSERT;
  - devolve o status do mesmo pedido, se ele já existir (§4.4 passo 1);
  - aplica o limite de 5 por 24 h.
- **`excluir_dados_estudo_lote(p_pedido, p_auth_id) → jsonb`** (§4.7). Precondições, sob o advisory lock:
  - existe uma linha com `pedido_id = p_pedido`, `auth_id_pendente = p_auth_id` e
    (`status = 'iniciada' AND solicitado_em > now() - interval '15 min'`) **ou** `status = 'apagando'`;
  - `auth.users.id = p_auth_id` existe com `banned_until > now()`;
  - se o status é `iniciada`: aplica as recusas D7 de `public` (`admins`) e, pelo `study`, a recusa
    editorial, **antes** de apagar; depois `UPDATE … SET status='apagando', apagando_em=now() WHERE
    pedido_id=p_pedido AND status='iniciada'`, na mesma transação do lote;
  - se `to_regnamespace('study') IS NULL`, devolve `{restante:false}` (e grava `apagando` do mesmo jeito);
  - senão, `EXECUTE 'SELECT study.apagar_lote_de_estudo($1,2000,1500)'` e devolve o resultado.
  - Falha de precondição → `RAISE 'EXCLUSAO_NAO_AUTORIZADA'`, sem efeito.
- **`excluir_dados_da_conta(p_pedido, p_auth_id) → jsonb`.** Exige, sob o advisory lock:
  - existe uma linha `exclusoes_conta` com `pedido_id = p_pedido`, `auth_id_pendente = p_auth_id` e status
    `iniciada` (com `solicitado_em > now() - interval '15 min'`), `apagando` ou `dados_apagados`;
  - o retry de `dados_apagados` (e a continuação de `apagando`) vale sem limite de tempo, porque o pedido
    já passou do ponto sem volta;
  - `auth.users.id = p_auth_id` existe com `banned_until > now()`.

  Se qualquer um falhar → `RAISE 'EXCLUSAO_NAO_AUTORIZADA'`, sem efeito. O email vem de `auth.users`, não de
  parâmetro. Depois aplica as recusas D7, apaga `public` (§5.1) e chama o `study`:
  - `IF to_regnamespace('study') IS NOT NULL THEN`;
  - se `to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NULL` → `RAISE
    'ESTUDOS_SEM_SUPORTE_A_EXCLUSAO'` (rollback);
  - senão, `EXECUTE`. O revisor testou esse esqueleto (precondições e `EXECUTE` na mesma transação) em
    PG 15.8 scratch: sem pedido, pedido velho, usuário não banido ou outro `auth_id` →
    `EXCLUSAO_NAO_AUTORIZADA`; `anon` → permission denied [revisão r2-sql, "Verified resolved";
    `scratchpad/rev2/public.sql`].

  **Verificação final:** percorre **todo** `pg_constraint` com `confrelid='auth.users'::regclass` fora de
  `auth`, qualquer que seja a ação, **incluindo `storage`**. Falha se restar linha de `p_auth_id`, exceto
  numa allowlist explícita (FKs `SET NULL` em colunas anuláveis cujo efeito é aceito, mais os CASCADE):
  - `public.tickets.assigned_to`, `public.ticket_audit_log.actor_id`, `public.ai_pricing.updated_by`,
    `public.admins.created_by`;
  - `study.telemetry_devices/daily/loss_daily.user_id`;
  - as FKs de `storage` que o preflight encontrar (por exemplo `storage.objects.owner`), **só** se
    existirem. As linhas de Storage saem no passo 5, que roda antes do `deleteUser` (§4.4). Localmente não
    há FK de `storage` para `auth.users` [comando: `pg_constraint`, 0 linhas]; no hospedado, isso não foi
    verificado.

  `tickets.created_by` (NOT NULL + SET NULL) **não** está na allowlist. Por fim, grava `dados_apagados` e as
  contagens na mesma transação.
- **`exclusao_conta_marcar(p_pedido, p_status, p_erro) → jsonb {mudou, status}`.** Lê `auth_id_pendente`
  sem trava, toma `pg_advisory_xact_lock(hashtextextended(auth_id::text,0))` (espera qualquer RPC em
  curso), depois relê com `SELECT … FOR UPDATE`. `falhou_sem_efeito` só se a linha ainda é `iniciada`.
  **Não** zera `auth_id_pendente`: a varredura de unban precisa dele.
- **`exclusao_conta_desbanido(p_pedido)`**: grava `desbanido_em = now()` e zera `auth_id_pendente`, só
  para `falhou_sem_efeito`.
- **`exclusao_conta_login_removido(p)`**, **`exclusao_conta_segunda_passagem(p)`** (só se o usuário não
  existe mais em `auth.users`), **`exclusao_conta_reivindicar(p_limite)`** (lease, SKIP LOCKED).
- **`exclusao_conta_status(p_pedido) → text`**: devolve NULL para um id desconhecido; a rota converte em 404
  e aplica o mapa de §4.1.
- **`expurgar_auth_audit_log(p_limite)`**: §5.4.

**A garantia real** fica escrita no cabeçalho e no dossier: quem tem a service key consegue apagar
**uma conta inteira**, mas só depois de banir o usuário e abrir um pedido registrado pelas funções (ambos
auditáveis; a tabela não aceita escrita direta nem do `service_role`). Não consegue apagar linhas
sozinhas, nem dados de estudo sem passar pela conta toda, nem alterar ou apagar o registro do pedido.
Isso não protege contra um vazamento da service key, que já permite `deleteUser`.

**Fim da migração.** Um bloco `DO` faz `RAISE` se:
- `has_function_privilege('anon'|'authenticated', f, 'EXECUTE')` for verdadeiro para qualquer função nova;
- `has_table_privilege(r, 'public.exclusoes_conta', p)` for verdadeiro para `r` em
  `anon`, `authenticated`, **`service_role`** e qualquer `p` em `SELECT`, `INSERT`, `UPDATE`, `DELETE`,
  `TRUNCATE`, `REFERENCES`, `TRIGGER`.

O motivo é o `pg_default_acl` do `public`, que dá EXECUTE e `arwdDxtm` a anon/authenticated/service_role
[revisão; comando].

### 6.2 `supabase/migrations/202610120023_study_account_erasure.sql` (schema `study`, via bundle)

**Formato.** O arquivo é `BEGIN;` standalone … `COMMIT;` standalone, como 0019–0021, porque `Migration._strip`
exige isso [revisão: `build_prod_apply.py:131-137`]. Nenhuma linha pode ser exatamente
`END;`/`BEGIN;`/`COMMIT;`/`ROLLBACK;`: os corpos plpgsql terminam em `END` + `$fn$;`. O prefixo
`20261012` é obrigatório (`PATTERN`). Depende da 0022 (comentários).

**Esboço concreto.** A base é a renderização do revisor, **testada em PG 15.8 scratch** sobre
`prodlike_fixture.sql` + o bundle 8ce1 (0001–0021) + a 0022 do plano de comentários
(`scratchpad/rev2/202610120023_study_account_erasure.sql`, `seed.sql`) [revisão r2-sql, "Verified
resolved"]. As mudanças da v3 estão marcadas `-- v3` e **não** foram executadas [inferido; a testar em
§8.2]: o DELETE de `comment_block_actions`, as travas da seção de comentários, as contagens por
`GET DIAGNOSTICS`, a função de lotes e o helper de recusa.

```sql
BEGIN;
-- a. grants transacionais (sem FK: não trava auth.users)
CREATE TABLE study.erasure_grants (
  xact xid8 NOT NULL, user_id uuid NOT NULL,
  finalidade text NOT NULL CHECK (finalidade IN ('exclusao','transferencia_autoria')),
  PRIMARY KEY (xact, user_id, finalidade));
ALTER TABLE study.erasure_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.erasure_grants FROM PUBLIC, anon, authenticated, service_role;

-- b. imutabilidade do aluno: UPDATE sempre nega; DELETE só com grant do dono nesta transação
CREATE FUNCTION study._deny_learner_mutation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE dono uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF TG_TABLE_NAME = 'learner_slots' THEN
    SELECT s.user_id INTO dono FROM study.learner_sessions s WHERE s.id = OLD.session_id;
  ELSIF TG_TABLE_NAME = 'exam_slots' THEN
    SELECT s.user_id INTO dono FROM study.exam_sessions s WHERE s.id = OLD.session_id;
  ELSE
    dono := OLD.user_id;
  END IF;
  IF dono IS NOT NULL AND EXISTS (SELECT 1 FROM study.erasure_grants g
      WHERE g.xact = pg_current_xact_id() AND g.user_id = dono AND g.finalidade = 'exclusao') THEN
    RETURN OLD;                                   -- DELETE autorizado: devolve OLD, nunca NEW (NULL)
  END IF;
  RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
END
$fn$;
ALTER FUNCTION study._deny_learner_mutation() OWNER TO postgres;
-- os 8 triggers, com os mesmos nomes (learner_immutable × 5; study_exam_{slots,answers,feedback}_immutable)
DO $t$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['learner_sessions','learner_slots','learner_attempts','learner_feedback','learner_theory_reads'] LOOP
  EXECUTE format('CREATE OR REPLACE TRIGGER learner_immutable BEFORE UPDATE OR DELETE ON study.%I FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation()', t);
 END LOOP;
END $t$;
CREATE OR REPLACE TRIGGER study_exam_slots_immutable BEFORE UPDATE OR DELETE ON study.exam_slots
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();
CREATE OR REPLACE TRIGGER study_exam_answers_immutable BEFORE UPDATE OR DELETE ON study.exam_answers
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();
CREATE OR REPLACE TRIGGER study_exam_feedback_immutable BEFORE UPDATE OR DELETE ON study.exam_feedback
  FOR EACH ROW EXECUTE FUNCTION study._deny_learner_mutation();

-- c. guard de comentários: ramos de grant no topo, cada um com o seu RETURN; depois o corpo da 0022 sem alteração
CREATE OR REPLACE FUNCTION study._comment_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF EXISTS (SELECT 1 FROM study.erasure_grants g WHERE g.xact = pg_current_xact_id()
               AND g.user_id = OLD.user_id AND g.finalidade = 'exclusao') THEN
      RETURN OLD;                                 -- DELETE com grant
    END IF;
  ELSIF OLD.parent_id IS NOT NULL AND NEW.parent_id IS NULL
        AND (to_jsonb(NEW) - 'parent_id') = (to_jsonb(OLD) - 'parent_id')
        AND EXISTS (SELECT 1 FROM study.erasure_grants g JOIN study.comments p ON p.user_id = g.user_id
                    WHERE p.id = OLD.parent_id AND g.xact = pg_current_xact_id() AND g.finalidade = 'exclusao') THEN
    RETURN NEW;                                   -- só parent_id -> NULL, pai de quem tem grant
  END IF;
  -- corpo da 0022, verbatim (plano de comentários §7, item 7): nega DELETE, campos imutáveis, sentinelas
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  -- … (mesmas linhas da 0022) …
  RETURN NEW;
END
$fn$;

-- d. transferência de autoria editorial (D7b): _content_revision_sealed + transferir_autoria_editorial
--    (prosa abaixo; não renderizada pelo revisor)

-- e. índices (a 0022 já cria comment_blocks(blocked_id) e comment_moderations(comment_id, created_at DESC))
CREATE INDEX study_learner_cards_last_attempt ON study.learner_cards(last_attempt_id);
CREATE INDEX study_exam_answers_supersedes ON study.exam_answers(supersedes_event_id) WHERE supersedes_event_id IS NOT NULL;
CREATE INDEX study_exam_answers_user ON study.exam_answers(user_id);
CREATE INDEX study_learner_feedback_user ON study.learner_feedback(user_id);
CREATE INDEX study_exam_feedback_user ON study.exam_feedback(user_id);
CREATE INDEX study_comments_parent ON study.comments(parent_id);
CREATE INDEX study_comment_likes_user ON study.comment_likes(user_id);
CREATE INDEX study_comment_reports_user ON study.comment_reports(user_id);

-- f. recusa editorial compartilhada  -- v3
CREATE FUNCTION study._recusa_editorial(p_user uuid) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF EXISTS (SELECT 1 FROM study.admin_actions WHERE actor_id = p_user)
     OR EXISTS (SELECT 1 FROM study.content_revisions WHERE created_by = p_user)
     OR EXISTS (SELECT 1 FROM study.comment_moderations WHERE actor_id = p_user AND source <> 'author')
     OR EXISTS (SELECT 1 FROM study.comment_suspensions WHERE actor_id = p_user OR lifted_by = p_user) THEN
    RAISE EXCEPTION 'CONTA_COM_AUTORIA_EDITORIAL';
  END IF;
END
$fn$;

-- f'. lotes do aluno (§4.7)  -- v3
CREATE FUNCTION study.apagar_lote_de_estudo(p_user uuid, p_limite int, p_orcamento_ms int) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE inicio timestamptz := clock_timestamp(); total bigint := 0; c bigint; etapa int := 1;
BEGIN
  IF p_limite NOT BETWEEN 100 AND 10000 OR p_orcamento_ms NOT BETWEEN 100 AND 5000 THEN
    RAISE EXCEPTION 'LOTE_INVALIDO';
  END IF;
  PERFORM study._recusa_editorial(p_user);
  INSERT INTO study.erasure_grants VALUES (pg_current_xact_id(), p_user, 'exclusao') ON CONFLICT DO NOTHING;
  WHILE etapa <= 6 AND clock_timestamp() - inicio < p_orcamento_ms * interval '1 millisecond' LOOP
    CASE etapa   -- ordem das FKs: cartões -> feedback -> tentativas -> slots -> sessões -> leituras
      WHEN 1 THEN DELETE FROM study.learner_cards WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_cards WHERE user_id = p_user LIMIT p_limite));
      WHEN 2 THEN DELETE FROM study.learner_feedback WHERE ctid = ANY (ARRAY(
        SELECT f.ctid FROM study.learner_feedback f JOIN study.learner_attempts a ON a.id = f.attempt_id
         WHERE a.user_id = p_user LIMIT p_limite));
      WHEN 3 THEN DELETE FROM study.learner_attempts WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_attempts WHERE user_id = p_user LIMIT p_limite));
      WHEN 4 THEN DELETE FROM study.learner_slots WHERE ctid = ANY (ARRAY(
        SELECT sl.ctid FROM study.learner_slots sl JOIN study.learner_sessions s ON s.id = sl.session_id
         WHERE s.user_id = p_user LIMIT p_limite));
      WHEN 5 THEN DELETE FROM study.learner_sessions WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_sessions WHERE user_id = p_user LIMIT p_limite));
      ELSE DELETE FROM study.learner_theory_reads WHERE ctid = ANY (ARRAY(
        SELECT ctid FROM study.learner_theory_reads WHERE user_id = p_user LIMIT p_limite));
    END CASE;
    GET DIAGNOSTICS c = ROW_COUNT;
    total := total + c;
    IF c < p_limite THEN etapa := etapa + 1; END IF;
  END LOOP;
  DELETE FROM study.erasure_grants WHERE xact = pg_current_xact_id() AND user_id = p_user AND finalidade = 'exclusao';
  RETURN jsonb_build_object('apagadas', total, 'restante', etapa <= 6);
END
$fn$;

-- g. exclusão completa (resto do aluno, simulados, comunidade, telemetria), uma transação
CREATE FUNCTION study.apagar_dados_da_conta(p_user uuid) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = '' AS $fn$
DECLARE n jsonb := '{}'; c bigint;
BEGIN
  PERFORM study._recusa_editorial(p_user);                                       -- v3 (antes: IF inline)
  INSERT INTO study.erasure_grants(xact, user_id, finalidade)
  VALUES (pg_current_xact_id(), p_user, 'exclusao') ON CONFLICT DO NOTHING;
  DELETE FROM study.learner_cards WHERE user_id = p_user;
  GET DIAGNOSTICS c = ROW_COUNT; n := n || jsonb_build_object('learner_cards', c);  -- v3; idem em cada DELETE
  DELETE FROM study.learner_feedback WHERE attempt_id IN (SELECT id FROM study.learner_attempts WHERE user_id = p_user);
  DELETE FROM study.learner_attempts WHERE user_id = p_user;
  DELETE FROM study.learner_slots WHERE session_id IN (SELECT id FROM study.learner_sessions WHERE user_id = p_user);
  DELETE FROM study.learner_sessions WHERE user_id = p_user;
  DELETE FROM study.learner_theory_reads WHERE user_id = p_user;
  DELETE FROM study.exam_feedback WHERE event_id IN (SELECT event_id FROM study.exam_answers WHERE user_id = p_user);
  DELETE FROM study.exam_answers WHERE user_id = p_user;
  DELETE FROM study.exam_slots WHERE session_id IN (SELECT id FROM study.exam_sessions WHERE user_id = p_user);
  DELETE FROM study.exam_sessions WHERE user_id = p_user;
  -- seção de comentários: travas antes de qualquer escrita  -- v3 (r2-sql #10)
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user::text, 812041));
  PERFORM 1 FROM study.comments WHERE user_id = p_user FOR UPDATE;
  DELETE FROM study.comment_blocks WHERE blocker_id = p_user OR blocked_id = p_user;
  DELETE FROM study.comment_block_actions WHERE user_id = p_user;                -- v3 (r2-sql #1)
  DELETE FROM study.community_terms_acceptances WHERE user_id = p_user;
  UPDATE study.comment_suspensions SET source_comment_id = NULL
   WHERE source_comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  DELETE FROM study.comment_suspensions WHERE user_id = p_user;
  DELETE FROM study.comment_likes
   WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  DELETE FROM study.comment_reports
   WHERE user_id = p_user OR comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user);
  DELETE FROM study.comment_moderations
   WHERE comment_id IN (SELECT id FROM study.comments WHERE user_id = p_user)
      OR (actor_id = p_user AND source = 'author');
  UPDATE study.comments SET parent_id = NULL
   WHERE parent_id IN (SELECT id FROM study.comments WHERE user_id = p_user) AND user_id <> p_user;
  DELETE FROM study.comments WHERE user_id = p_user;
  DELETE FROM study.telemetry_devices WHERE user_id = p_user;
  DELETE FROM study.telemetry_daily WHERE user_id = p_user;
  DELETE FROM study.telemetry_loss_daily WHERE user_id = p_user;
  DELETE FROM study.erasure_grants
   WHERE xact = pg_current_xact_id() AND user_id = p_user AND finalidade = 'exclusao';
  RETURN n;
END
$fn$;

-- h. donos e EXECUTE: só postgres
ALTER FUNCTION study._recusa_editorial(uuid) OWNER TO postgres;
ALTER FUNCTION study.apagar_lote_de_estudo(uuid,int,int) OWNER TO postgres;
ALTER FUNCTION study.apagar_dados_da_conta(uuid) OWNER TO postgres;
REVOKE EXECUTE ON FUNCTION study._recusa_editorial(uuid), study.apagar_lote_de_estudo(uuid,int,int),
  study.apagar_dados_da_conta(uuid) FROM PUBLIC, anon, authenticated, service_role;
-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
```

Notas sobre o esboço:
- **b.** Como a função é SECURITY DEFINER, o `service_role` recebe 55000 num UPDATE, e não 42501. Um
  **DELETE** como `service_role` em `learner_*` dá **42501**, porque o `service_role` só tem
  SELECT/INSERT/UPDATE ali (0007:59), e a checagem de privilégio vem antes do trigger. Em `exam_answers`,
  um DELETE dá 55000 [revisão r2-sql #6: executado]. `_deny_mutation` fica intacto.
- **c.** O revisor confirmou que a renderização reproduz todas as regras da 0022: DELETE sem grant → 55000;
  grant de outra transação, de outro usuário ou `transferencia_autoria` → 55000; `service_role` → 55000
  [revisão r2-sql: executado]. Se um ramo de grant caísse em `RETURN NEW` num DELETE (NEW é NULL), o
  trigger pularia a linha em silêncio. Por isso cada ramo tem o seu `RETURN`, e o teste confere a
  contagem de linhas (§8.2). Os testes do guard da 0022 rodam de novo contra a cadeia 0001–0023.
- **d. Transferência de autoria editorial (D7b).**
  - `study._content_revision_sealed()` (SECURITY DEFINER):
    - é igual a `_immutable_published`, com o mesmo texto `IMMUTABLE_PUBLISHED: %` e o mesmo código 55000;
    - acrescenta um ramo único: UPDATE em que só `created_by` muda **e** existe grant
      `(xact, OLD.created_by, 'transferencia_autoria')`.
  - `CREATE OR REPLACE TRIGGER content_revision_sealed` passa a usar essa função. As outras 4 tabelas
    continuam em `_immutable_published`.
  - `study.transferir_autoria_editorial(p_de uuid, p_sentinela uuid) RETURNS jsonb`, só `postgres`
    (EXECUTE revogado de todos, inclusive `service_role`):
    - exige que `p_sentinela` exista em `auth.users` com
      `raw_app_meta_data->>'nofluxo_sentinela'='editorial'` e `p_de <> p_sentinela`;
    - insere a grant `transferencia_autoria`;
    - troca `content_revisions.created_by`, `admin_actions.actor_id` (sem trigger),
      `comment_moderations.actor_id` (source `moderator`/`suspension`) e
      `comment_suspensions.actor_id`/`lifted_by` para a sentinela, sempre com `WHERE`;
    - apaga a grant e devolve as contagens.
  - A sentinela é uma conta criada uma vez pelo mantenedor no Dashboard, banida, sem senha usável, com o
    app_metadata acima. Ela é a "Equipe editorial NoFluxo".
- **e.** A v2 dizia "`comment_blocks(blocked_id)`, omitido se a 0022 final já o criar". A 0022 cria
  `study_comment_blocks_blocked`, então a 0023 **não** cria esse índice. O revisor conferiu a lista
  completa de índices depois de 0021 + 0022 + 0023: não há outras duplicatas [revisão r2-sql #7].
- **f'.** Os lotes cobrem só as tabelas volumosas do aluno, cujo volume dominou a medida de 4,8 s. Os
  simulados e a comunidade ficam na chamada final, que é atômica. `ctid` é estável aqui: as linhas de
  aprendizagem são imutáveis, e o usuário banido não escreve em `learner_cards`.
- **g.** A ordem segue §5.2 e foi executada pelo revisor de ponta a ponta: todas as linhas de A somem,
  as de B ficam, as respostas de B perdem o pai, e `DELETE FROM auth.users` de A funciona **depois** do
  DELETE de `comment_block_actions` [revisão r2-sql #1 e "Verified resolved"].

**Por que não enfraquece a imutabilidade:**
- UPDATE continua proibido em learner/exam.
- O DELETE e a troca de `created_by` exigem uma linha que nem `service_role` nem a futura role da API
  conseguem inserir.
- As FKs não mudam.
- Risco residual: quem conecta como `postgres` já podia desligar triggers, e isso não piora.
- Assim, a recusa D7 não se justifica por "registros selados" (falso para `admin_actions` e para revisões
  não publicadas). A justificativa é a **responsabilização editorial**: cada publicação e ação de moderação
  precisa de um autor identificável. Por isso existe a transferência para a sentinela.

### 6.3 Interação com bundle, ledger e banco local

**Um só desenho de adopt, com dono no plano de comentários.** O desenho é o de §7.1 do plano de
comentários: adopt por **prefixo** das fontes, com comprimento ≥ caso B, gravando no ledger exatamente o
prefixo, e com um dicionário `ADOPT_PROBES` que exige uma sonda por versão > 0021. O "caso C" da v2 sai
deste plano [revisão r2-sql #3]. Ele não aceitava 0001–0022 quando a 0023 existe, e essa é justamente a
pilha de quem recriou o banco pelo CLI entre os dois merges.

Este plano **só contribui**:
- `ADOPT_PROBES["202610120023"] = "to_regclass('study.erasure_grants') IS NOT NULL AND
  to_regprocedure('study.apagar_dados_da_conta(uuid)') IS NOT NULL AND
  to_regprocedure('study.apagar_lote_de_estudo(uuid,integer,integer)') IS NOT NULL"`;
- os **objetos exigidos** da 0023 para o `completeness()` (abaixo);
- as checagens novas do `VERIFY_CHAIN`, todas **condicionais à existência**.

**`VERIFY_CHAIN`: checagens condicionais** [revisão r2-sql #2]. O `adopt_block` chama
`verify_chain('full')` antes de gravar o ledger, inclusive num prefixo 0001–0021 ou 0001–0022. Se as
funções da 0023 entrassem na lista "maintainer-only", que emite `function_missing` quando
`to_regprocedure IS NULL`, nenhum prefixo abaixo de 0023 seria adotável. O revisor rodou isso e obteve
`STUDY_VERIFY_CHAIN_FAILED stage=full problems=function_missing:study.apagar_dados_da_conta(uuid),
function_missing:study.transferir_autoria_editorial(uuid,uuid)`. Regra da v3:
- `study.apagar_dados_da_conta(uuid)`, `study.apagar_lote_de_estudo(uuid,integer,integer)`,
  `study._recusa_editorial(uuid)` e `study.transferir_autoria_editorial(uuid,uuid)`: **se existirem**,
  não podem ser executáveis por `service_role` (`function_executable:service_role:…`). Se não existirem,
  nada é registrado;
- `study.erasure_grants`, **se existir**: sem nenhum privilégio para `service_role`;
- `_deny_learner_mutation`, `_comment_update_guard` e `_content_revision_sealed`, **se existirem**:
  `prosecdef = true`.
- As três funções maintainer-only que já existem (`import_content_bundle`, `verify_content_import`,
  `record_agent_validation`) continuam exigindo existência, como hoje.

**Existência só no `completeness()`.** O `completeness()` roda depois de todos os blocos de arquivo. Ele
ganha um bloco gerado a partir de um dicionário `REQUIRED_OBJECTS` por versão presente nas fontes. Para a
0023, ele exige as quatro funções, `study.erasure_grants`, e os triggers de §6.2 b usando
`_deny_learner_mutation`. Falta → `STUDY_CHAIN_INCOMPLETE (missing …)`. Uma versão sem entrada em
`REQUIRED_OBJECTS` não exige nada além do ledger.

**Testes de adopt contra o bundle final** (em `test_build_prod_apply.py`/`test_ledger_bootstrap.py` e no
`rehearse_pg15.sh`): um scratch com histórico 0001–0021 sem ledger e outro com 0001–0022 sem ledger, ambos
adotados pelo bundle **final** (0001–0023). Cada um termina com 23 linhas no ledger e `verify_chain('full')`
ok. Um teste unitário confere que o `VERIFY_CHAIN` gerado não tem `function_missing` para nenhuma função
da 0023.

**Bundle: cada PR regenera** [revisão r2-sql #8]. A v2 dizia "quem mesclar por último regenera", o que
está errado: o passo 0 do `scratch_checks` roda `--check` e falha com qualquer divergência.
- A ordem é fixa: a 0022 (comentários) entra **antes** da 0023. A 0023 faz `CREATE OR REPLACE` do guard da
  0022, referencia tabelas da 0022, e o ledger exige a 0022 como predecessora.
- O PR da 0022 roda `build_prod_apply.py --prune-stale`, que gera o bundle de 22 versões e apaga o
  `study_chain_8ce1edc072ac.psql`.
- O PR da 0023 roda de novo e apaga o bundle da 0022.
- **Cada remoção de arquivo precisa do OK explícito do mantenedor**, nas duas vezes (regra global).

**Ledger:** `scratch_checks.sh:79,95` passam de `"22"` (depois da 0022) para `"23"`. A tupla do REVOKE
final em `test_build_prod_apply.py` ganha a 0023. `test_ledger_bootstrap.py` (`>= 21`, índice 20) continua
válido.

**Banco local hoje:** histórico até 0018 e sem ledger [comando]. O adopt segue o §7 do runbook, primeiro
no clone `study_adopt_rehearsal`. A nota do plano de comentários (§7.1) vale aqui também: a 0022 quebra o
INSERT de `moderate()` até o código dela chegar, então as worktrees que compartilham o banco local devem
mesclar o código antes de migrar.

**Produção:** o `study` ainda não foi aplicado. O próximo apply usa o bundle com 23 versões. Um bundle
antigo → a função `public` recusa com `ESTUDOS_SEM_SUPORTE_A_EXCLUSAO`.

**Ensaio:** os resultados do bundle 8ce1 (`ENSAIO-PG15-20261018.md`) ficam históricos; refazer
`rehearse_pg15.sh`.

**`test_content_import.sql:385-387`:** trocar a mensagem "BLOCKER-PROD-STUDY-01 stays documented" por
"FKs NO ACTION mantidas; exclusão via erasure_grants (0023)" e manter o `>=14`.

### 6.4 Ordem de aplicação em produção
1. **Preflight somente leitura (SQL Editor):**
   - FKs reais para `auth.users` e `public.users`, **incluindo os schemas `storage`** (por exemplo
     `storage.objects.owner`). Cada FK de `storage` encontrada entra na allowlist da verificação final
     (§6.1). O passo 5 (Storage) já roda antes do `deleteUser` [revisão r2-sql #11];
   - **configuração dos papéis**: `SELECT r.rolname, s.setconfig FROM pg_db_role_setting s JOIN pg_roles r
     ON r.oid = s.setrole WHERE r.rolname IN ('authenticator','service_role','authenticated','anon')`. O
     resultado registra o `statement_timeout`/`lock_timeout` efetivos e o `safeupdate`. Se o
     `statement_timeout` efetivo for menor que 8 s, o orçamento dos lotes (1,5 s) e o limite (2.000) são
     revistos antes de ligar a flag. O timeout do fetch do backend fica maior que esse valor (§4.4)
     [revisão r2-sql #4];
   - colunas suspeitas vs a allowlist (§5.3);
   - linhas legadas;
   - colunas de `chat_*`;
   - `storage.buckets`;
   - `cron.job`;
   - `pg_stat_activity`;
   - `JWT_EXPIRY`;
   - SMTP próprio; template "Magic Link" **só** com `{{ .Token }}`; tamanho do OTP (`MAILER_OTP_LENGTH`) e
     intervalo mínimo entre emails por usuário (§3.2);
   - retenção de backup/PITR;
   - audit do GoTrue em Postgres e privilégio de DELETE (§5.4);
   - payload que o `mcp_agent` envia aos provedores (sem id de conta).
2. Aplicar `20261018_exclusao_conta.sql`.
3. Criar a conta-sentinela editorial (§6.2 d).
4. Deploy do backend com `ACCOUNT_DELETION_ENABLED=false`, depois smoke com uma conta de teste (inclusive
   um usuário com volume pesado de estudo, quando o `study` existir), depois ligar a flag.
5. Deploy do frontend; trocar a URL no Play Console (Data safety) e no app.
6. Quando o `study` for para produção: bundle com 0022+0023 (runbook §4), sem mudança no backend.


## 7. Consistência (textos, app, docs)

- **Textos compartilhados com o plano de comentários** [revisão r2-auth #16a]. Os textos finais de
  `estudos/privacidade` (§2 Comentários, §2 "No seu aparelho", §4, §5, §7 e `versao`), de
  `estudos/suporte` (contato, FAQ e `#excluir-conta`) e do `LISTING.md` (tabela de URLs, notas ao revisor
  pt/en, pendências) estão escritos **uma vez** em §8.5 do plano de comentários. Os parágrafos marcados
  **[E]** são deste plano, e os **[C]**, do plano de comentários. Cada PR aplica as suas etiquetas. O PR que
  entrar por último aplica o restante e grava `versao` com a data dele. Pontos deste plano que o texto
  final já incorpora:
  - suporte `#excluir-conta`: o passo principal é "Exclua em no-fluxo.crianex.com/excluir-conta"; o email
    `contato@crianex.com` fica como alternativa (admin, falha, email não confirmado, só dados do app), com
    15 dias; mais as retenções;
  - privacidade §5: exclusão imediata, respostas de outros sem vínculo, registro do pedido
    **pseudonimizado (hash)** por 5 anos, logs e audit de login por 6 meses, backups até a rotação, limpeza
    final em até ~1 h 10 min;
  - privacidade §2: "ao excluir a conta, seus comentários (inclusive denunciados) e as denúncias que você
    fez são apagados" [revisão r2-auth #16d];
  - privacidade §4: a Darcy é do site; o app não envia dados a serviços de IA [r2-auth #16b];
  - "desinstale o app ou limpe os dados do app" para a cópia local;
  - contato sempre `contato@crianex.com`, sem placeholder `<email>` [r2-auth #16c];
  - `LISTING.md`: a linha "Exclusão de conta (Play)" passa a `https://no-fluxo.crianex.com/excluir-conta`,
    e as notas ao revisor viram uma só nota pt/en com **duas contas demo** (A para navegar, B para testar
    a exclusão) [r2-auth #16e, #17].
- **`/privacidade` (site):** link para `/excluir-conta`, lista de operadores e retenções (§5.4–5.5).
- **App:**
  - `links.dart`: `deletion = Uri.parse('https://no-fluxo.crianex.com/excluir-conta')`, absoluto, fora de
    `_site`, porque `_site` termina em `/estudos`;
  - `screens.dart`: o tile `open-deletion` passa a ter o título "Excluir conta" e o subtítulo "Abre a página
    de exclusão no site", mantendo a `Key`;
  - teste em `review_test.dart` que confere a URL aberta.
- **`store/LISTING.md`:** texto final em §8.5 do plano de comentários (ver acima); este plano remove a
  pendência "fluxo real de exclusão de conta".
- **`PRODUCAO-CONTEUDO.md`:**
  - 23 migrações e o novo bundle;
  - BLOCKER-PROD-STUDY-01 resolvido pela 0023;
  - runbook da sentinela e da transferência de autoria;
  - o runbook **único** "preparar/recriar contas demo" vem do plano de comentários §8.4 (§8.4 aqui);
  - nota no rollback.
- **KB:**
  - revisar os dossiers `auth-security-and-privacy`, `backend-api-and-motor2`,
    `frontend-and-academic-planning`, `data-ingestion-and-schema` e `deployment-ci-and-operations`;
  - nova entrada DEC em `PROJECT_WIDE_DECISIONS.md`;
  - rodar `npm run kb:check`, depois `kb:snapshot`;
  - atualizar `plans/README.md` se preciso.
- **`deploy.yml`/manifest:** `ACCOUNT_DELETION_ENABLED`, os limites das rotas e `EXCLUSAO_JWT_EXPIRY_S` (para
  a 2ª passagem).

## 8. Testes

### 8.1 Backend (Jest)
- **`conta-exclusao.test.ts`** (Supabase falso):
  - 401 sem token ou anônimo; 401 com `amr` velho, sem nenhuma chamada admin;
  - confirmação ` excluir ` é aceita; `pedido_id` não-v4 → 400;
  - **`user_id_esperado` ausente ou diferente do `sub` → 409 `CONTA_DIFERENTE`, sem chamar `iniciar`**;
  - **`banned_until` futuro no passo 0 → 409 `CONTA_BLOQUEADA`, sem efeito**;
  - 409 admin/editorial; `PEDIDO_INVALIDO` (pedido de outro sujeito);
  - **`PEDIDO_ATIVO`** (outro pedido ativo) → 409 com o `pedido_id` ativo; mesmo pedido `iniciada`/
    `apagando` → 202 sem repetir passos;
  - ordem exata: `iniciar` → `signOut` → ban → lotes → rpc final → storage → `deleteUser` →
    `login_removido`;
  - **`signOut` com erro → segue**;
  - **ban com erro e unban OK → unban sempre chamado, depois `marcar`, depois `desbanido`, depois
    `NADA_APAGADO`, sem lotes nem rpc**;
  - **ban com erro "mas aplicado" (o falso Auth registra o ban e devolve 5xx) e unban OK → usuário não
    fica banido**;
  - **ban com erro e unban com erro → 500 sem código, linha continua `iniciada`, nenhuma marcação**;
  - **rpc/lote com erro e `marcar` devolvendo `mudou=true` → unban → `desbanido` → `NADA_APAGADO`**;
  - **`marcar` com `mudou=false` e status `apagando`/`dados_apagados` → segue, sem unban**;
  - **`marcar` com `mudou=false` e status `falhou_sem_efeito` → unban idempotente**;
  - **unban falha depois de `marcar` → 500 sem código; status consultado = `em_andamento`**;
  - **ordem `marcar` antes de unban** no caminho da RPC (espião de chamadas);
  - **timeout do fetch das RPCs = 20 s**, maior que o `statement_timeout` configurado (constante testada);
  - laço de lotes: para em `restante=false`; passa de `EXCLUSAO_MAX_LOTES` → 202;
  - Storage com erro → `arquivos_pendentes`, 202, **sem** `deleteUser`;
  - `deleteUser` falha → 202; "user not found" = sucesso;
  - reconciliação: `iniciada` > 2 min (`marcar` + unban + `desbanido`); `falhou_sem_efeito` com
    `desbanido_em NULL` e `banned_until` futuro → unban; `apagando` → continua lotes; `dados_apagados` →
    passos 5–7; 2ª passagem;
  - lease: duas instâncias não pegam o mesmo pedido;
  - status: POST, 404 uniforme, `login_removido` aparece como `concluida`, `apagando` como
    `em_andamento`, `falhou_sem_efeito` sem `desbanido_em` como `em_andamento`;
  - logs sem email nem id.
- **`db/exclusao-conta.pglite.test.ts`** (padrão `darcy-cota.pglite.test.ts`):
  - base: baseline + `ticket_chat*` + `darcy_cota` + `preferencias_grade` + a migração nova, com um stub de
    `auth.users` que tem `banned_until`;
  - apaga tudo do usuário e nada de outro;
  - legado: a linha `auth_id NULL` com o email exato é apagada; email com caixa diferente ou outro
    `auth_id` → intocada;
  - `dados_users` NO ACTION; tickets e cascatas; `chat_items` antes de `chat_sessions`; ausência de tabelas
    fora do baseline → ok;
  - anonimização de `ai_usage_log`; `system_settings.updated_by`;
  - **sem pedido, pedido velho, usuário não banido ou outro `auth_id` → `EXCLUSAO_NAO_AUTORIZADA` e nada
    apagado**, tanto no lote quanto na RPC final;
  - o primeiro lote grava `apagando` e recusa admin/editorial **antes** de apagar;
  - `iniciar` com outro pedido ativo → `PEDIDO_ATIVO` (não viola o índice);
  - `marcar` devolve `{mudou,status}`; não zera `auth_id_pendente`; `desbanido` zera;
  - verificação final pega um ticket remanescente (`created_by` NOT NULL) e uma tabela nova com FK
    qualquer; uma FK simulada `storage.objects.owner` só passa porque está na allowlist;
  - recusa de admin; sem `study` → ok; `study` sem função → recusa sem efeito;
  - o bloco `DO` de grants passa; `anon`/`authenticated` não executam; **`service_role` sem nenhum
    privilégio de tabela em `exclusoes_conta`** (INSERT direto → 42501); funções `VOLATILE`;
  - 5 por 24 h; 2ª passagem só sem usuário em `auth.users`.
- **`rate-limit.test.ts`:** os três limiters. Mais `ci-workflows.test.ts`, se a env entrar no workflow.

### 8.2 SQL do `study`
- **Fixture.** `scripts/studies/ci/prodlike_fixture.sql` ganha, no stub de `auth.users`, as colunas usadas
  pelos testes: `raw_app_meta_data jsonb`, `raw_user_meta_data jsonb`, `banned_until timestamptz`,
  `deleted_at timestamptz` e `is_anonymous boolean`. Hoje o stub tem só `id, aud, role, email,
  last_sign_in_at, created_at` [revisão r2-sql #9: consultado]. Sem isso, os testes de
  `transferir_autoria_editorial` falham com 42703 no `scratch_checks`/`rehearse_pg15`. A mudança vai no
  mesmo PR da 0023, com `CREATE TABLE IF NOT EXISTS` + `ALTER TABLE … ADD COLUMN IF NOT EXISTS`, para
  continuar idempotente.
- **`scripts/studies/test_account_erasure.sql`**, rodado por `ci/scratch_checks.sh` (depois do bundle,
  sobre `prodlike_fixture.sql`) e por `rehearse_pg15.sh`. Base: o `seed.sql` do revisor
  (`scratchpad/rev2/seed.sql`, que já semeia `comment_block_actions`):
  - semeia dois alunos com: sessões, tentativas, cartões, feedback, leituras, simulado com revisão,
    comentários (inclusive um `deleted_by_author` e um denunciado e moderado), resposta de B a A, bloqueio,
    **contador `comment_block_actions` dos dois**, suspensão de A com `source_comment_id`, aceite de
    termos e moderação `source='author'` de A;
  - `apagar_dados_da_conta(A)` não é recusada pela moderação `author`, remove tudo de A e nada de B; a
    resposta de B fica com `parent_id NULL`; **o `comment_block_actions` de B continua**;
  - **contagens:** o `jsonb` devolvido tem, por tabela, exatamente o número de linhas semeadas de A, e
    um `count(*)` antes/depois confirma (pega um trigger que pule linhas devolvendo NULL);
  - **lotes:** `apagar_lote_de_estudo(A, 100, 5000)` repetido até `restante=false` com 1.000 tentativas
    semeadas; nenhuma linha de B some; uma chamada com orçamento mínimo devolve `restante=true` e é
    retomável; depois, `apagar_dados_da_conta(A)` termina o resto;
  - **como `SET ROLE service_role`** [revisão r2-sql #6: executado]:
    - UPDATE em `learner_*`/`exam_*` → **55000 `IMMUTABLE`**;
    - **DELETE em `learner_*` → 42501** (o `service_role` não tem DELETE ali; 0007:59);
    - DELETE em `exam_answers` → 55000;
    - DELETE em `comments` e troca de `parent_id` → 55000;
    - INSERT em `erasure_grants` → permission denied;
  - como `postgres` **sem** grant → `IMMUTABLE`; grant de outra transação ou de outro usuário não libera;
    grant `transferencia_autoria` não libera DELETE;
  - `service_role` não executa `apagar_dados_da_conta`, `apagar_lote_de_estudo`, `_recusa_editorial` nem
    `transferir_autoria_editorial`;
  - moderador ou autor editorial → recusa (no lote e na chamada final); depois de
    `transferir_autoria_editorial(A, sentinela)` → passa, e uma revisão publicada continua
    `IMMUTABLE_PUBLISHED` para qualquer outra mudança;
  - **concorrência** (duas conexões): B insere uma curtida no comentário de A enquanto a exclusão de A
    segura o `FOR UPDATE`; B espera e falha com 23503 depois do commit; a exclusão de A **não** falha;
  - FK NO ACTION count inalterado; `verify_chain('full')` ok; depois, `DELETE FROM auth.users` de A
    funciona;
  - **assert de CI:** toda tabela de `study` com FK para `auth.users` aparece no `prosrc` de
    `apagar_dados_da_conta` (consulta em `pg_constraint` × `pg_proc`). Ele pegaria a ausência de
    `comment_block_actions`.
- **`test_build_prod_apply.py`:**
  - 0023 começa com `BEGIN;` e termina com o REVOKE geral + `COMMIT;`, sem `END;` solto;
  - `ADOPT_PROBES` tem a entrada da 0023; `REQUIRED_OBJECTS` tem os objetos da 0023;
  - o `VERIFY_CHAIN` gerado não emite `function_missing` para funções da 0023 (checagem condicional);
  - **adopt de 0001–0021 e de 0001–0022 contra o bundle final** (§6.3), no `rehearse_pg15.sh`;
  - **todo `DELETE`/`UPDATE` dos corpos das funções da 0023 tem `WHERE`** (checagem textual simples,
    complementar ao teste pelo PostgREST).
- **Lock:** a 0023 não trava `auth.users` (`erasure_grants` não tem FK), então **não** ganha teste de lock
  próprio; o de 0001 em `rehearse_pg15.sh` basta. Medir só o tempo da 0023 no ensaio.
- **Desempenho** (no clone `study_adopt_rehearsal` ou num scratch PG 15.8), com o fixture pesado do
  revisor (100k tentativas, 100k slots, 10k sessões, 3,7k cartões) mais 10k comentários e 2k respostas de
  simulado:
  - cada lote fica abaixo de 2 s **sob `SET statement_timeout='8s'`**;
  - a chamada final, depois dos lotes, fica abaixo de 2 s;
  - `EXPLAIN` sem Seq Scan nos checks de RI.

### 8.3 Local de ponta a ponta (127.0.0.1:58422)
- **Parte `public`:** PGlite (§8.1), ou um banco scratch com `prodlike_fixture.sql` mais as tabelas `public`
  necessárias.
- **Proibido:** `supabase migration up` para `20261018_exclusao_conta.sql`. Ele grava a versão em
  `schema_migrations` e dispara `STUDY_LEDGER_HISTORY_MISMATCH`. Se for preciso no banco local, aplicar só
  com `psql -f`.
- **RPCs pelo PostgREST local** (não só por `psql`) [revisão r2-sql #4]: chamar
  `excluir_dados_estudo_lote` e `excluir_dados_da_conta` com a service key local, pela API do Supabase
  local. Isso prova que a execução respeita o `safeupdate` e o `statement_timeout` de 8 s do
  `authenticator`, com o usuário pesado.
- **Gate do GoTrue local**, antes do resto da implementação, com uma conta de teste criada pelo mantenedor ou
  por seed do projeto:
  - `amr` após senha, OTP e refresh;
  - `signOut(global)` antes do ban → ok;
  - `signOut` depois do ban → 403;
  - `getUser` falha depois de ambos;
  - `verifyOtp` com o código do email, com o tamanho configurado;
  - template só com código (sem link);
  - PostgREST aceita o JWT antigo até expirar (prova a necessidade da 2ª passagem);
  - vínculo automático de identidade Google com email igual (resíduo de §3.2), se o provedor Google local
    estiver configurado; senão, fica registrado como não verificado.

### 8.4 Contas demo (revisão das lojas)
- O revisor **pode** excluir a conta demo. Não há recusa especial.
- As notas ao revisor trazem **duas contas**: **A** para navegar (estudo, comentários, denúncia,
  bloqueio) e **B** para testar a exclusão. Assim, a exclusão de B não impede outro revisor nem um novo
  envio [revisão r2-auth #17].
- O runbook é **único** e fica no plano de comentários (§8.4, "Runbook único: preparar/recriar contas
  demo"). Ele junta o checklist de comentários com a recriação daqui: recriar A e/ou B pelo cadastro do
  site, confirmar email, semear tentativas **na revisão publicada atual**, semear um comentário de uma
  terceira conta, devolver a `visible` um comentário semeado que um revisor deixou `held`, garantir A sem
  aceite das regras e conferir o login no app.

### 8.5 Frontend (Vitest)
- **`conta-exclusao.service.test.ts`:**
  - mapa de respostas (§3.3): 5xx sem código e erro de rede → consulta o status primeiro;
  - `NADA_APAGADO` explícito;
  - 401 depois do POST não vai direto para a reautenticação;
  - **re-POST no máximo uma vez por `pedido_id`** (o 2º 404 não gera 3º POST);
  - **`PEDIDO_ATIVO` → passa a acompanhar o pedido ativo, sem POST**;
  - **`CONTA_DIFERENTE`/`CONTA_BLOQUEADA` → mensagens próprias**;
  - **o body leva `user_id_esperado`**;
  - backoff com teto.
- **`reautenticar.test.ts`:**
  - `user.id` diferente → aborta e faz `signOut` local;
  - não toca `authStore`;
  - OTP usa `verifyOtp` na mesma aba; aceita códigos de 6 a 10 dígitos; contagem regressiva de 60 s no
    reenviar e reinício no 429.
- **Callback:** com `reauth=1`, não chama `handleOAuthCallback`; **`user_id_esperado` ausente =
  divergência**; divergência → `signOut` local e estado Deslogado com o texto "entre de novo".
- **Página:**
  - **troca de conta em outra aba:** `getSession()` relido antes do POST devolve outro `user.id` → nenhum
    POST, mensagem de conta mudada;
  - **protocolo visível e copiável no passo 2, antes do POST**;
  - h1 com "NoFluxo dos Estudos", sem "Crianex".
- **`post-login-redirect.test.ts`:** `/\evil.com` é recusado.
- **`LoginForm`:** o Google repassa o `redirect` codificado.
- **`auth.service.test.ts`:** guarda do listener síncrono (§3.6).
- **Guard:** `/excluir-conta` é público.
- **Componente:**
  - aceita `excluir`/` EXCLUIR `;
  - botão desabilitado até a confirmação + checkbox;
  - foco e `role="alert"`;
  - modo anônimo = deslogado.
- **Playwright:** `a11y.spec.ts` inclui a página.

### 8.6 App (Flutter)
- `review_test.dart`: o tile `open-deletion` abre `https://no-fluxo.crianex.com/excluir-conta`.

### 8.7 Checklist manual em produção (conta de teste)
1. A página abre deslogada, com o h1 e os passos no HTML prerenderizado.
2. Fluxo com senha → resumo → reautenticação → protocolo visível → EXCLUIR → 200 e o mesmo protocolo.
3. Consultas somente leitura:
   - nenhuma linha do `auth_id` em §5;
   - `exclusoes_conta` em `login_removido` e depois `concluida`, com `auth_id_pendente NULL` após a 2ª
     passagem;
   - Storage vazio;
   - usuário ausente do Auth.
4. Outra aba e o app deslogam.
5. Repetir com conta Google, incluindo a tentativa de escolher **outra** conta Google, que deve abortar e
   deixar deslogado, e com o código por email aberto em outro aparelho.
6. Admin → 409. Autor editorial → 409, transferência pelo mantenedor, nova tentativa → 200.
7. Flag desligada → 503.
8. Duas abas: trocar de conta na aba B e confirmar na aba A → nenhuma exclusão; mensagem de conta mudada.
9. Recriar as contas demo (§8.4).


## 9. Riscos

- **GoTrue inferido:** `amr`, `signOut` antes do ban e OTP vêm de leitura do código upstream. O gate é o
  §8.3, antes do resto.
- **Tabelas criadas em produção fora do repo:** mitigado pelo preflight de colunas com allowlist (bloqueante)
  e pela verificação final de FKs.
- **Janela do JWT no PostgREST:** mitigada pela 2ª passagem e divulgada. Uma tabela sem FK que não esteja
  marcada "2ª" escaparia; por isso o preflight existe.
- **Conta banida e com dados:** só acontece se a reconciliação estiver parada. Há alerta em 24 h. A
  varredura de `iniciada` e a de `falhou_sem_efeito` sem `desbanido_em` desfazem o ban; o status só diz
  "nada apagado" depois do unban confirmado.
- **Ponto sem volta no primeiro lote:** depois que o primeiro lote commita (`apagando`), uma falha não
  desfaz nada. O pedido termina pela reconciliação, e o titular vê "em andamento". É coerente com o pedido
  confirmado, mas significa que a exclusão parcial (só estudo) pode existir por alguns minutos.
- **`statement_timeout` hospedado diferente do local:** o preflight registra o valor, e os parâmetros do
  lote são revistos antes de ligar a flag (§4.7, §6.4).
- **Vínculo automático de identidade Google** com outra conta de mesmo email durante a reautenticação:
  resíduo aceito (§3.2).
- **Ban concorrente de um admin** durante os segundos do fluxo seria levantado pelo unban. Não existe
  outro uso de ban hoje; o passo 0 recusa um ban preexistente (§4.2).
- **Ban seguido de unban:** o usuário é deslogado em todos os aparelhos mesmo quando nada foi apagado. Isso é
  dito na tela.
- **Respostas de outros** perdem o contexto do comentário pai.
- **Cópia do guard da 0022 na 0023** pode divergir se a 0022 mudar depois. Mitigação: os testes da 0022
  rodam sobre a cadeia completa, e a re-revisão cruzada compara os dois corpos.
- **Ledger e ensaio:** a 0023 muda o sha da cadeia; evidências antigas deixam de valer.
- **Backups:** dado apagado persiste até a rotação; divulgado.
- **Clickjacking/CSRF:** a rota usa `Authorization`, não cookie, então CSRF não se aplica. Manter
  frame-ancestors [inferido].

## 10. Fora do escopo

- **Tela de exclusão dentro do app.** É decisão do mantenedor (D10). O app abre a página.
- **Exclusão parcial e portabilidade:** continuam por email.
- **Apagar o próprio comentário e bloquear usuário:** são do plano de comentários (0022).
- **Retenção automática de telemetria (30/180 dias):** é do plano da API de estudos. A exceção é o expurgo de
  `auth.audit_log_entries` (§5.4), que entra aqui.
- **Email de confirmação pós-exclusão:** o backend não envia email.
- **Tornar síncrono o callback do `+layout.svelte`:** recomendado à parte (§3.6).
- **Ações de FK e `_deny_mutation` das tabelas de conteúdo:** não mudam, e BLOCKER-02 fica fora.
  - Exceção registrada: o trigger `content_revision_sealed` passa a usar `_content_revision_sealed` só para
    permitir a transferência de autoria com grant (§6.2 d).

## 11. Perguntas ao mantenedor (restantes)

Respondidas em 2026-10-18 e incorporadas:
- retenção de 5 anos e hash;
- comentários denunciados apagados;
- simulado em andamento;
- tela no app;
- URL;
- 15 dias;
- código por email (o comprimento real vem do preflight);
- conta demo (agora duas: A para navegar, B para excluir; runbook único no plano de comentários).

Restam:
1. Duração real do JWT em produção (`JWT_EXPIRY`), que entra no preflight e define o atraso da 2ª passagem e
   o texto "~1 h 10 min".
2. Prazo de backup/PITR do plano Supabase atual, para o texto.
3. Se o projeto grava o audit do GoTrue em Postgres e se o `postgres` hospedado pode expurgá-lo; senão,
   como cumprir os 6 meses.
4. Termos de retenção dos provedores de IA (Maritaca, Gemini) para o §5.5.
5. Quem é a conta-sentinela editorial (email interno) e se `pg_cron` está disponível para os expurgos.
6. OK para remover o bundle da 0022 com `--prune-stale` no PR da 0023 (o da 0022 pede o OK para o 8ce1).
7. Configuração dos papéis no hospedado (`statement_timeout`, `safeupdate`), lida no preflight (§6.4).

## Revisão

### Revisão (v1) — 2026-10-18
- Revisões adversariais: `deletion-sql-immutability` (SQL, imutabilidade, bundle, inventário) e
  `deletion-auth-ux-lgpd` (auth, falhas, UX/a11y, LGPD e lojas).
- Itens cruzados: #1 e #2 de `comments-data-security`.
- Decisões do mantenedor (2026-10-18) aplicadas na v2.

## Revisão (v2) — achado → resolução

Histórico da v2. Onde a v3 substitui uma resolução (por exemplo o "caso C", o "código de 6 dígitos",
"(Crianex)" no h1 e "quem fizer merge por último"), vale a tabela da v3 no fim.

**SQL/imutabilidade (`deletion-sql-immutability`)**

| # | Sev. | Resolução |
|---|---|---|
| 1 | BLOCKER | A numeração foi acordada: comentários = 0022, exclusão = **0023**. A 0023 redefine `_comment_update_guard` com os ramos de grant para DELETE e para `parent_id → NULL`, inclusive `deleted_by_author` (§6.2 c). A ordem de exclusão dos comentários segue o achado (§5.2, passos 6–12). Moderação `source='author'` não recusa. Tabelas novas cobertas. Índice duplicado de `comment_moderations` removido. Ledger 21 → 23; tupla de REVOKE 0020–0023; `--prune-stale` por quem fizer merge por último; edição coordenada de `privacidade` §2/§5. |
| 2 | MAJOR | A 0023 usa `BEGIN;`/`COMMIT;` standalone, sem `END;` solto; o teste está em `test_build_prod_apply.py` (§6.2, §8.2). |
| 3 | MAJOR | `_deny_learner_mutation` é SECURITY DEFINER, dono `postgres`, `search_path ''`, com o UPDATE primeiro dando `IMMUTABLE` 55000. Teste com `SET ROLE service_role` (§6.2 b, §8.2). |
| 4 | MAJOR | Todos os índices do achado (§6.2 e), mais a cronometragem com 100k tentativas e a confirmação do `statement_timeout` (§8.2). |
| 5 | MAJOR | A verificação final cobre todas as FKs, qualquer ação, com uma allowlist explícita; `tickets.created_by` fica fora da allowlist. Assert de CI: toda FK de `study` aparece no `prosrc` (§6.1, §8.2). |
| 6 | MAJOR | A função `public` exige um pedido `iniciada` recente do mesmo `auth_id` e `banned_until > now()`, e deriva o email de `auth.users`. A garantia real está escrita (§6.1). |
| 7 | MAJOR | Caso C de adopt em `local_database.py` e `adopt_block`, com sondas da 0022/0023 e testes (§6.3). |
| 8 | MINOR | Bloco `DO` final de asserção de privilégios; funções `VOLATILE` (§6.1). |
| 9 | MINOR | `to_regclass` em toda tabela fora do baseline; preflight de colunas com allowlist bloqueante; `chat_items` antes de `chat_sessions` (§5.1, §5.3). |
| 10 | MINOR | Resíduos divulgados: `ai_usage_log` antigo, respostas de ex-admin, `aprovado_por`/`registrado_por` (§5.4). |
| 11 | MINOR | Legado só com `auth_id IS NULL AND email =` email de `auth.users` (exato); nunca outro `auth_id`; contagem no preflight; a lacuna de troca de email fica registrada aqui como resíduo aceito (§5.1). |
| 12 | MINOR | Justificativa de D7 corrigida (responsabilização editorial, não "selado"); a contagem fica em **14** [comando]; a mensagem de `test_content_import.sql` será atualizada (§5.2, §6.2, §6.3). |
| 13 | MINOR | Sem teste de lock próprio para a 0023; o de 0001 basta; mede-se só o tempo (§8.2). |
| 14 | MINOR | Parte `public` via PGlite ou `prodlike_fixture`; `supabase migration up` proibido para a migração `public` (§8.3). |
| 15 | MINOR | Feedback apagado pelos ids de tentativa/resposta do próprio usuário (§5.2 passos 3 e 5). |

**Auth/UX/LGPD (`deletion-auth-ux-lgpd`)**

| # | Sev. | Resolução |
|---|---|---|
| 1 | BLOCKER | `signOut(global)` antes do ban, com erro não fatal; teste Jest (§4.4 passo 2, §8.1). |
| 2 | MAJOR | Não há retomada pelo cliente depois do ban; o front consulta o status primeiro; retoma só a reconciliação (§3.3, §4.4). |
| 3 | MAJOR | A reconciliação varre `iniciada` velha: unban + `falhou_sem_efeito`; a RPC recusa sem ban (§4.5). |
| 4 | MAJOR | Releitura do status depois de erro na RPC; `marcar` condicional `WHERE status='iniciada'` (§4.4 passo 4, §6.1). |
| 5 | MAJOR | `codigo:'NADA_APAGADO'` explícito; qualquer outro 5xx ou erro de rede consulta o status (§3.3). |
| 6 | MAJOR | `user_id_esperado` em `sessionStorage`; ramo `reauth=1` no callback sem `handleOAuthCallback`; comparação de id em todos os métodos (§3.2). Resíduo: uma identidade Google nova ainda cria `auth.users`. |
| 7 | MAJOR | Código de 6 dígitos (`signInWithOtp` + `verifyOtp` na mesma aba); o template precisa de `{{ .Token }}`; SMTP e rate limit no preflight (§3.2, §6.4). |
| 8 | MAJOR | 2ª passagem depois de `JWT_EXPIRY` + 10 min, mantendo `auth_id_pendente` até ela; texto "~1 h 10 min" na política (§4.4 passo 8, §4.6). |
| 9 | MAJOR | Limiters separados (POST apertado, resumo moderado, status generoso) e backoff com teto no cliente; a referência errada ao `createAiLimiter` foi removida (§4.3, §3.3). |
| 10 | MAJOR | Decisão do mantenedor: sem recusa; runbook de recriação da conta demo e nota ao revisor (§8.4, §7). |
| 11 | MAJOR | `auth.audit_log_entries` tratado como log de acesso: 6 meses, depois expurgo por função só-`postgres`; configuração e privilégio no preflight; divulgado (§5.4). |
| 12 | MAJOR | **Ajustado com fato verificado:** o callback do layout é `async`, mas o embrulho em `auth.service.ts:470-473` é síncrono e não devolve a promise, então o auth-js não espera por ele (fire-and-forget tolerado). A página nova não adiciona listener; guarda com comentário e teste (§1, §3.6). A refatoração do layout fica fora do escopo. |
| 13 | MINOR | O h1 cita "NoFluxo dos Estudos (Crianex)"; passos no topo; retenções listadas (§3.1). |
| 14 | MINOR | Link direto para `/excluir-conta`; tile "Excluir conta"; nota de que as contas são criadas só no site (§7, D10). |
| 15 | MINOR | "Desinstale o app ou limpe os dados do app" (§3.3, §7). |
| 16 | MINOR | "Pseudonimizado (hash)"; base art. 7 II/VI + art. 16 I, CDC art. 27; sha256 escolhido por uma razão explícita (§6.1, §5.4). |
| 17 | MINOR | Operadores e uso compartilhado listados, com o alcance da exclusão (§5.5). |
| 18 | MINOR | Procedimento: `study.transferir_autoria_editorial` (só `postgres`) para a sentinela, com grant `transferencia_autoria` (§6.2 d). |
| 19 | MINOR | (a) Pedido de outro sujeito → 409. (b) UUID v4 validado. (c) Status por POST com body. (d) 404 uniforme (§4.1, §4.4). |
| 20 | MINOR | `LoginForm` repassa o redirect codificado; o `next` aninhado é codificado; `\` é recusado (§3.5). |
| 21 | MINOR | Lease com `FOR UPDATE SKIP LOCKED`; o reexecutar da RPC é idempotente para `dados_apagados` (§4.5, §6.1). |
| 22 | MINOR | EXCLUIR comparado sem diferenciar maiúsculas e com trim; `autocomplete` e campo `username`; `role="alert"`; modo anônimo; reautenticação dedicada; aviso de saída em todos os aparelhos; caminho para email não confirmado (§3). |

**Cruzados (`comments-data-security`)**

| # | Resolução |
|---|---|
| 1 | Numeração: 0022 = comentários, 0023 = exclusão; índice duplicado removido; ledger e tupla atualizados (§6.2, §6.3). |
| 2 | Sem GUC: o guard de comentários aceita DELETE e `parent_id → NULL` só com grant. Destino único: comentários apagados. `source_comment_id` é anulável com SET NULL (feito na 0022) e também é anulado explicitamente. Suspensões do titular são apagadas; moderações `author` são apagadas, e as de moderador recusam até a transferência (§5.2, §6.2 c/d). |

**Não adotado / pendente**
- Corrigir agora o callback `async` do `+layout.svelte`: não adotado neste plano. O embrulho síncrono torna
  o código seguro hoje; fica a guarda com teste e a recomendação à parte.
- Recusa da conta demo (sugestão alternativa do revisor auth #10): não adotada por decisão do mantenedor.
- HMAC: não adotado (razão em §6.1).
- Dependências de re-revisão:
  - o corpo final do `_comment_update_guard` da 0022 (a 0023 copia esse corpo);
  - se a 0022 já cria `comment_blocks(blocked_id)` e `comments(parent_id)`;
  - o caso C de adopt, que deve ter uma implementação compartilhada.

## Revisão (v3) — achado → resolução

Revisões da 2ª rodada: **r2-sql** = `r2-sql-crossplan.md` (SQL, migração, bundle, cruzado; renderizações
testadas em PG 15.8 scratch em `scratchpad/rev2/`); **r2-auth** = `r2-auth-app-compliance.md` (auth, app,
conformidade, cruzado). Achados que só tocam o plano de comentários estão listados aqui com a referência
de onde foram resolvidos.

**r2-sql**

| # | Sev. | Resolução |
|---|---|---|
| 1 | MAJOR | `DELETE FROM study.comment_block_actions WHERE user_id=u` no passo 6a de §5.2 e no esboço da 0023 (§6.2 g). Contagem de FKs da 0022 corrigida para **7** (§5.2). O seed e o teste semeiam o contador dos dois alunos, e o assert de `prosrc` cobriria a ausência (§8.2). A purga dos "2 dias" é do plano de comentários (job + DELETE preguiçoso em `block()`, §8.4 de lá). |
| 2 | MAJOR | Checagens novas do `VERIFY_CHAIN` **condicionais à existência**; a existência é exigida só no `completeness()`, por `REQUIRED_OBJECTS` (§6.3). Testes de adopt de 0001–0021 e de 0001–0022 contra o bundle final (§6.3, §8.2). |
| 3 | MAJOR | "Caso C" removido. Um só desenho, o do plano de comentários §7.1 (prefixo + `ADOPT_PROBES`); este plano só contribui `ADOPT_PROBES["202610120023"]`, `REQUIRED_OBJECTS` e as checagens condicionais (§6.3). |
| 4 | MAJOR | Premissa "≤ 120 s" corrigida: 8 s do `authenticator` [comando], e o `SET` na função não estende [revisão: executado] (§4.5, §4.7). Estratégia escolhida: **lotes idempotentes** (`excluir_dados_estudo_lote` → `study.apagar_lote_de_estudo`, só-`postgres`), com as mesmas precondições (`iniciada`/`apagando` + banido) e depois a chamada atômica final (§4.4, §4.7, §6.1, §6.2 f'). **Não adotado** o `ALTER ROLE service_role SET statement_timeout`: mudança global e persistente no hospedado, dependente da versão do PostgREST, e que não escala (§4.7). Preflight dos papéis hospedados (§6.4). `safeupdate`: todo DELETE/UPDATE com WHERE, checagem textual e teste pelo PostgREST local (§4.7, §8.2, §8.3). |
| 5 | MAJOR | `REVOKE ALL ON public.exclusoes_conta FROM … service_role`; o bloco `DO` final verifica os privilégios de tabela de `service_role` também; texto da "garantia real" ajustado (§6.1); teste de INSERT direto → 42501 (§8.1). |
| 6 | MINOR | DELETE em `learner_*` como `service_role` → **42501**; UPDATE → 55000; DELETE em `exam_answers`/`comments` → 55000 (§6.2 notas, §8.2). |
| 7 | MINOR | `comment_blocks(blocked_id)` removido da 0023: a 0022 já cria `study_comment_blocks_blocked`; sem outras duplicatas [revisão] (§6.2 e). |
| 8 | MINOR | Cada PR regenera o bundle; ordem fixa 0022 → 0023; cada um poda o anterior com OK do mantenedor a cada vez (§6.3, §11 Q6). |
| 9 | MINOR | `prodlike_fixture.sql` ganha `raw_app_meta_data`, `raw_user_meta_data`, `banned_until`, `deleted_at` e `is_anonymous` no stub de `auth.users`, no mesmo PR, de forma idempotente (§8.2). |
| 10 | MINOR | Travas no início da seção de comentários: `pg_advisory_xact_lock(hashtextextended(u::text,812041))` + `FOR UPDATE` nos comentários de u (§5.2 passo 5a, "Concorrência"; §6.2 g). O mapeamento 23503/55P03 → erro explícito na API de estudos é do plano de comentários §9. Teste de concorrência em §8.2. |
| 11 | MINOR | O preflight inclui `storage`; FKs de `storage` encontradas entram na allowlist da verificação final; o `deleteUser` só roda com o Storage limpo (§4.4 passo 5, §6.1, §6.4). |
| 12 | MINOR | Do plano de comentários (a 0022 quebra o INSERT de `moderate()` até o código chegar); nota de runbook lá (§7.1) e referência aqui (§6.3). |

**r2-auth**

| # | Sev. | Resolução |
|---|---|---|
| 1 | MAJOR | Erro no ban → **sempre** unban idempotente; `falhou_sem_efeito` só depois do unban OK; se o unban falhar, a linha fica `iniciada` e a reconciliação refaz. Nova varredura: `falhou_sem_efeito` com `desbanido_em NULL` → unban. O status só mostra `falhou_sem_efeito` com o unban confirmado (§4.1, §4.4 passo 3, §4.5). Jest: "ban com erro mas aplicado" e "unban falha" (§8.1). |
| 2 | MAJOR | Caminho da RPC: `marcar` **primeiro**, sob o mesmo advisory lock + `FOR UPDATE`, devolvendo `{mudou,status}`; unban só se `mudou` (ou se já está `falhou_sem_efeito`); ramo definido para cada status relido; fetch do backend com 20 s, acima do `statement_timeout` (§4.4 passo 4, §6.1). |
| 3 | MAJOR | `user_id_esperado` no body → 409 `CONTA_DIFERENTE` antes de `iniciar`; a página relê `getSession()` antes do POST; Jest, Vitest e item do checklist manual (§3.2 passo 7, §4.1, §4.2 passo 5, §8). |
| 4 | MAJOR | Igual a r2-sql #1 (§5.2, §6.2). Índice `comment_blocks(blocked_id)` omitido; `comments(parent_id)` mantido (§6.2 e). |
| 5 | MINOR | `RETURN OLD` no DELETE com grant e `RETURN NEW` no ramo `parent_id → NULL`, explícitos por ramo; teste de contagem de linhas apagadas (§5.2, §6.2 c, §8.2). |
| 6 | MINOR | Mesmo pedido em `iniciada`/`apagando` → 202; outro pedido ativo → 409 `PEDIDO_ATIVO` com o pedido ativo (detectado antes do INSERT); no máximo um re-POST por `pedido_id` (§3.3, §4.4 passo 1). |
| 7 | MINOR | (a) Divergência no Google → `signOut` local e estado Deslogado com "entre de novo". (b) `user_id_esperado` ausente = divergência. (c) Vínculo automático com outra conta de mesmo email documentado como resíduo aceito (§3.2, §9). |
| 8 | MINOR | Comprimento do OTP não fixo (`^\d{6,10}$`); reenviar com contagem de 60 s e reinício no 429; template "Magic Link" só com `{{ .Token }}`; preflight do tamanho e do intervalo (§3.2, §6.4, §8.3). |
| 9 | MINOR | Protocolo mostrado e copiável no passo 2, antes do POST (§3.2 passo 6). |
| 10 | MINOR | Ban preexistente → 409 `CONTA_BLOQUEADA` no passo 0 (§4.2 passo 6); resíduo do ban concorrente registrado (§9). |
| 11 | MAJOR | Do plano de comentários (filtro: `!|$@` nas bordas); resolvido lá (§3.2). |
| 12 | MAJOR | Do plano de comentários (PII/links); resolvido lá (§3.3–§3.4). |
| 13 | MINOR | Do plano de comentários (`unorm_dart`); resolvido lá (§3.1). |
| 14 | MINOR | Do plano de comentários (resumo de 12 h no Telegram; texto do suporte); resolvido lá (§5.5, §8.5). |
| 15 | MINOR | Do plano de comentários (purga do contador de bloqueios); resolvido lá (§8.4). |
| 16 | MINOR | (a) Dono único dos textos: plano de comentários §8.5, com etiquetas [C]/[E] (Estado, §7). (b) A política do app diz que a Darcy é do site (§5.5, §7). (c) Sempre `contato@crianex.com` (§3.1, §3.3, §7). (d) "As denúncias que você fez são apagadas ao excluir a conta" (§7; texto final lá). (e) Linha do LISTING → `/excluir-conta` e uma só nota pt/en (§7; texto final lá). |
| 17 | MINOR | Duas contas demo nas notas (A navegar, B excluir) e runbook único no plano de comentários §8.4, incluindo as tentativas na revisão atual e a volta do comentário `held` a `visible` (§8.4). |
| 18 | MINOR | h1 com o título exato da loja, "NoFluxo dos Estudos", sem "Crianex" (D1, §3.1, teste em §8.5). |

**Dependências de re-revisão da v2, agora fechadas:**
- corpo final do `_comment_update_guard` da 0022: o revisor testou a 0022 do plano de comentários como
  está e a renderização da 0023 com os ramos no topo (§6.2 c);
- índices: a 0022 cria `comment_blocks(blocked_id)`; a 0023 cria `comments(parent_id)` (§6.2 e);
- adopt: um só desenho, no plano de comentários §7.1 (§6.3).

**Ainda não verificado (a fazer na implementação):** as partes `-- v3` do esboço da 0023 (lotes, travas,
contagens, helper de recusa) não foram executadas; o efeito do `safeupdate` dentro de funções e o tempo
dos lotes no hospedado dependem do teste pelo PostgREST e do preflight; o vínculo automático do Google não
foi executado; as FKs de `storage` no hospedado não foram consultadas.

## Verificação final (v3.1) — 18/10/2026

Verificador Opus executou o SQL da v3 (0022 verbatim; 0023 e migração `public` renderizados a partir dos esboços, trechos inventados marcados `[RENDER]`) num PG 15.8.1.135 descartável e num PostgREST v14.5 descartável, ambos removidos depois. Arquivos renderizados (referência para a implementação; trechos marcados `[RENDER]` precisam de revisão): `plans/2026-10-18_anexos-verificacao-sql/` [comando]. Veredito: **pronto para implementar**, sem bloqueadores. Resultados executados:

- `safeupdate` (pré-carregado no `authenticator`) **vale dentro de plpgsql SECURITY DEFINER**, `EXECUTE` dinâmico e funções SQL: DELETE sem WHERE → `21000`; como `postgres` é permitido. Todo statement da 0023/`public` passou. O `statement_timeout` de 8 s do `authenticator` corta o RPC como `service_role` (`57014`) [comando] — substitui o "inferido do mecanismo" de §4.7.
- Aluno pesado (100k tentativas/100k slots/10k sessões/3,7k cartões/20k feedback/5k leituras): lotes 1,55/1,56/1,54/1,06 s; rechamada `{0,false}` em 40 ms; chamada final 0,59 s, idempotente; via PostgREST 1,51/0,49 s [comando].
- Transições `iniciada→apagando→dados_apagados`, `marcar` sob lock (esperou 3,0 s um lote em voo e devolveu `{mudou:false,status:apagando}`), pré-condições (`EXCLUSAO_NAO_AUTORIZADA` em todos os casos negativos), recusa editorial e `transferir_autoria_editorial`, privilégios (`service_role` 42501 em `exclusoes_conta`, `erasure_grants` e funções de `study`; EXECUTE só nas 6 funções públicas), imutabilidade (UPDATE learner 55000; DELETE learner 42501; exam/comments 55000; postgres sem grant → IMMUTABLE), lock da seção de comentários (curtida concorrente esperou 2,0 s e falhou com 23503; exclusão confirmou), outros usuários intactos, `DELETE FROM auth.users` depois OK, adopt por prefixo 0001–0021 e 0001–0022 → ledger 23 com `verify_chain('full')` ok [comando].

Correções de texto adotadas nesta versão (achados MINOR da verificação; vencem qualquer trecho anterior em contrário):

1. Assert de CI "toda tabela de `study` com FK para `auth.users` aparece no código da exclusão": comparar com a **união** do `prosrc` de `apagar_dados_da_conta`, `_recusa_editorial` e `apagar_lote_de_estudo` (sozinha, `apagar_dados_da_conta` não cita `content_revisions` nem `admin_actions`).
2. Teste "orçamento mínimo devolve `restante=true`": semear ≥ 20k linhas (com 1k tentativas o lote termina em ~70 ms com `restante=false`), ou testar a retomada com `p_limite=100` e contagens por tabela.
3. Contagens: cada lote acumula as contagens por tabela em `exclusoes_conta.contagens` na mesma transação; a chamada final **mescla** (soma) em vez de substituir; uma reexecução idempotente nunca zera o registro.
4. Volume de simulados/comentários: o lote também cobre `exam_feedback`, depois `exam_answers` em ordem `accepted_seq DESC` (exigido pela auto-FK `supersedes_event_id`), depois `exam_slots` e `exam_sessions`; fixture de desempenho com simulados completos de 170 questões (≥ 20k respostas; medido 1,49 s para 22,6k respostas + 7,5k feedback + 10k comentários na chamada final sem lote) e gate de 2 s por chamada. O preflight de produção mede a velocidade do host antes de ligar `ACCOUNT_DELETION_ENABLED`.
5. Adopt local por prefixo: além das sondas de existência, comparar uma impressão digital de `supabase_migrations.schema_migrations.statements` (ou do corpo aplicado) com a fonte para 0022/0023; se divergir (rascunho aplicado numa worktree), recusar com orientação para recriar o banco local. Só afeta o banco local.
6. Evidência de `safeupdate` em §4.7 atualizada conforme acima.
