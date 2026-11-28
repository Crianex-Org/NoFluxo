# Piloto de atualização silenciosa dos portais

O Galaxy S10 usa o projeto Firebase dedicado `nofluxo-portal-pilot` no
plano Spark. O iPhone 16 de desenvolvimento usa APNs Sandbox diretamente.
O horário previsto para o envio diário é 7h em Brasília. A instalação precisa
ter sido aberta, estar no escopo local ativo e ter pelo menos um portal
conectado. A mensagem inclui somente o sinal de atualização, a versão e o
horário de emissão. A consulta e o cache acadêmico continuam no aparelho.

## Compilar uma instalação de teste

Use os dois flags `ENABLE_PORTAL_INTEGRATIONS=true` e
`ENABLE_PORTAL_SILENT_PUSH=true`. Para o caminho via FCM, passe os valores
da configuração pública do aplicativo registrado para a plataforma via
arquivo de Dart defines, fora do Git.

| Define | Android | iOS |
| --- | --- | --- |
| `NOFLUXO_FIREBASE_PROJECT_ID` | `project_info.project_id` | `PROJECT_ID` |
| `NOFLUXO_FIREBASE_SENDER_ID` | `project_info.project_number` | `GCM_SENDER_ID` |
| `NOFLUXO_FIREBASE_APP_ID` | `client_info.mobilesdk_app_id` | `GOOGLE_APP_ID` |
| `NOFLUXO_FIREBASE_API_KEY` | `api_key.current_key` | `API_KEY` |

O Android usa o pacote `br.unb.nofluxo.no_fluxo_app`. O iOS usa o bundle
`br.unb.nofluxo.noFluxoApp` com a capacidade Push Notifications e o modo
Remote notifications. O envio do Firebase para um iPhone físico requer
a configuração APNs correspondente ao app e ao ambiente do perfil. Para
uma compilação assinada do piloto, crie o arquivo local
`ios/Flutter/PortalPush.local.xcconfig` com
`NOFLUXO_PUSH_ENTITLEMENTS = Runner/Runner.entitlements`.
Use `NOFLUXO_PORTAL_PUSH_RECEIPTS=true` no binário dedicado à verificação.
Os recibos locais registram os estágios e o resultado por portal.

## Testar um envio via FCM

1. Abra a instalação e confirme a conexão com os portais. Obtenha o token
   FCM desse aparelho por um canal de teste privado e grave-o num arquivo
   local com permissão `0600`.
2. Coloque o app em segundo plano ou bloqueie a tela. Execute
   `python3 tools/send_portal_refresh.py --account <conta-piloto> --token-file <arquivo-privado>`
   com a Google CLI autenticada na conta do piloto.
3. Verifique a aceitação do envio, a execução do worker e o novo horário nas
   telas de dados. Um recibo do FCM prova a aceitação. Os recibos locais
   `started`, `*_reading` e `*_updated` comprovam as etapas no aparelho.
   `*_fresh_or_throttled` identifica uma leitura recente ou limitada.
4. O Android transfere o trabalho com rede para o WorkManager e deduplica
   tarefas simultâneas. O iOS limita a leitura no callback a 22 segundos.
   O SIGAA pode precisar de uma janela maior. Quando o app volta ao primeiro
   plano, a atualização normal pode concluir a leitura. O iOS decide quando
   entregar o push e concede uma janela curta.
5. Para medir os dias, agende o emissor diário para cada instalação de teste
   inscrita e acompanhe os recibos por sete dias. O piloto de alvo único
   requer o token atualizado da instalação. Ativação geral exige inscrições
   autorizadas, vínculo com o perfil e remoção de tokens inválidos.

Referências oficiais: [Apple background notifications](https://developer.apple.com/documentation/usernotifications/pushing-background-updates-to-your-app),
[FCM Flutter](https://firebase.google.com/docs/cloud-messaging/flutter/receive-messages) e
[Google WorkManager](https://developer.android.com/develop/background-work/background-tasks/persistent/getting-started/define-work).

## Entrega direta do APNs no iPhone físico

O piloto registra o iPhone para notificações remotas quando os dois flags
de integração e push silencioso estão ativos. Use um perfil de desenvolvimento
do time Crianex (`RMASD3RQXB`) que inclua Push Notifications para
`br.unb.nofluxo.noFluxoApp`. Para um build AOT de teste assinado com esse
perfil de desenvolvimento, defina `APS_ENVIRONMENT=development`.

No [console Apple de notificações](https://icloud.developer.apple.com/dashboard/notifications),
selecione a instalação de desenvolvimento e envie um push do tipo
`background`, com prioridade 5 e `content-available: 1`. O payload
contém `type: portal_refresh`, `v: "1"` e `requested_at` em UTC.
Confirme o recebimento no APNs e verifique os dois resultados no aparelho
enquanto o NoFluxo estiver em segundo plano.

Em 27/11/2026, o iPhone 16 foi provisionado no time Crianex. O build AOT
foi instalado pela rede local com `aps-environment=development`. A Apple
aceitou o primeiro push às 16h13 e o reteve por condições de energia do
aparelho. O app processou o primeiro sinal às 16h20min33s, em segundo
plano. O Aprender3 gravou o resultado em 6 segundos e o SIGAA em 15.

A Apple confirmou a entrega da segunda notificação às 16h21min07s. O
recibo do aparelho confirmou que o Aprender3 gravou o resultado às
16h21min11s e o SIGAA às 16h21min17s, com o NoFluxo em segundo plano.
O teste permitiu uma leitura imediata para verificar o cache sem aguardar
o intervalo de atualização diária. O build limpo, com a regra normal de
atualidade, foi instalado depois da verificação.

Na mesma sessão de teste, `nofluxo://auth-callback` foi adicionado à lista
de URLs de redirecionamento do Supabase Auth de produção. É o callback
PKCE registrado pelo app Flutter para o login do Google.

## Emissor diário do iPhone 16

O LaunchAgent local `br.unb.nofluxo.portal-refresh.iphone16-pilot` usa o
relógio do Mac configurado para Brasília e chama o emissor diariamente
às 7h. O envio
requer a sessão do macOS disponível e acesso à rede. Após repouso do Mac,
o macOS pode executar o envio quando o computador acordar. O APNs decide
quando entregar o sinal ao iPhone.

O script `tools/send_apns_portal_refresh.py` usa Python 3, `cryptography`
e o curl do macOS com HTTP/2. A credencial do emissor é uma chave APNs
Sandbox com o tópico exclusivo `br.unb.nofluxo.noFluxoApp`. O arquivo
da chave e o token do aparelho ficam no diretório privado do piloto,
com permissão `0600`. A opção `--check` verifica os arquivos e a
assinatura localmente. O emissor usa a janela de quatro horas adotada
pelo app para aceitar a mensagem.

Uma resposta APNs 200 identifica um pedido aceito. Para verificar a
entrega e a leitura diária, compare o horário desse recibo com o status
do aparelho. Um portal com dados recentes pode registrar
`*_fresh_or_throttled`. Depois de entrar no app com outra conta, confirme
que SIGAA e Aprender3 estão conectados no escopo em uso. Para parar o
piloto do iPhone, desative somente seu LaunchAgent pelo rótulo acima.

Na verificação de 27/11/2026, o LaunchAgent enviou um sinal de
desenvolvimento ao iPhone 16 e terminou com código 0. O log de entrega
registrou a aceitação às 18h46min56s e a chegada ao aparelho às
18h46min59s, em Brasília. Os recibos dos dois portais pertencem ao
teste em segundo plano das 16h21. Consulte o log de entrega da Apple para
correlacionar novos envios com os recibos do aparelho.

## Verificação do piloto em 27/11/2026

- Projeto Firebase Spark criado sob CriaNex, com os dois identificadores
  nativos do planejador registrados.
- O Galaxy S10 permaneceu em segundo plano durante toda a leitura disparada
  por um sinal local de teste. O WorkManager registrou leitura e gravação de
  resultados tanto do SIGAA quanto do Aprender3. O binário de teste permitiu
  uma leitura imediata apesar da atualização recente.
- O build do iOS para simulador foi concluído. A entrega remota em aparelho,
  o provisionamento APNs e a recorrência diária têm validação própria.
- O Galaxy S10 recebeu também um sinal remoto real via FCM e o worker concluiu
  em segundo plano. Como os dois caches haviam acabado de ser atualizados,
  a regra de atualidade dispensou uma segunda consulta aos portais.
- O emissor diário do Galaxy S10 foi ativado neste Mac às 7h, no horário de
  Brasília, com o LaunchAgent `br.unb.nofluxo.portal-refresh.s10-pilot`.
  A execução de verificação do próprio job obteve um recibo do FCM e
  terminou com código 0. O Mac precisa ter a sessão disponível e acesso
  à rede para disparar o envio.
- Antes do teste físico, o simulador iOS aceitou a injeção local do
  payload. A execução no aparelho foi confirmada pelos recibos do teste
  direto do APNs acima.
