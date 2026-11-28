# Preparação de NoFluxo UnB para as lojas

## Identidade do planejador

| Campo | Google Play | App Store |
| --- | --- | --- |
| Conta | Crianex Developer | Equipe Crianex `RMASD3RQXB` |
| Nome | NoFluxo UnB | NoFluxo UnB |
| Identificador | `br.unb.nofluxo.no_fluxo_app` | `br.unb.nofluxo.noFluxoApp` |
| Idioma principal | Português (Brasil) | Português (Brasil) |
| Versão inicial no código | `0.1.0+1` | `0.1.0+1` |
| Categoria sugerida | Educação | Educação |
| Preço | Gratuito | Gratuito |

Os identificadores pertencem ao planejador. As fichas existentes do Project Agave e do Bonsai Learning representam outros apps.

O App ID e a ficha iOS foram registrados na equipe Crianex. O rascunho está em 0.1.0 e usa o SKU `nofluxo-unb-ios`. [Ficha no App Store Connect](https://appstoreconnect.apple.com/apps/6839835320/distribution/ios/version/inflight)

## Beta 0.1.0 (2) em 27/11/2026

- O primeiro acesso oferece conectar SIGAA e Aprender3 separadamente ou
  configurar depois em **Perfil → Integrações**. A primeira sincronização
  começa após salvar o acesso de cada portal.
- **Google Play** — build 2 publicado na faixa **Teste interno** e
  confirmado como disponível para testadores internos. A lista
  **NoFluxo UnB · Beta Android**, com três contas, está selecionada na
  faixa. [Link para participar](https://play.google.com/apps/internaltest/4700296464501918894).
- **TestFlight** — build 2 com declaração de criptografia salva e
  status `Ready to Submit`. Apple impede o envio à revisão externa
  enquanto o build 1 da mesma versão está em `Waiting for Review`.
  Três contas estão no grupo externo.
- A análise estática e os 393 testes do Flutter passaram. A interface foi
  verificada nos simuladores iOS e Android com dados de demonstração.
  Os builds habilitam a atualização manual. O envio silencioso diário
  continua no piloto dos aparelhos inscritos.

## Beta 0.1.0 (1) em 27/11/2026

- **Google Play** — Build 1 publicado na faixa Teste interno. O
  [link de inscrição](https://play.google.com/apps/internaltest/4700296464501918894)
  funciona para as contas Google cadastradas na lista da faixa. A ficha de
  produção continua em preparação.
- **TestFlight** — Build 1 assinado com Apple Distribution da Crianex e
  enviado ao [TestFlight](https://appstoreconnect.apple.com/apps/6839835320/testflight).
  O build 0.1.0 (1) foi enviado para revisão da beta externa e está em
  `Waiting for Review` (27/11/2026). O App Store Connect já tem a
  declaração de HTTPS/TLS, a resposta `No` para distribuição na França,
  o contato de revisão e o roteiro da beta. O grupo externo tem um
  link de convite com limite de 20 participantes, disponível no
  App Store Connect. Após aprovação, inicie os testes manualmente no
  grupo externo para liberar a instalação.
- Os dois builds habilitam as integrações SIGAA e Aprender3 e a atualização
  manual. O envio diário silencioso permanece no piloto dos aparelhos
  inscritos. A análise estática e os 388 testes automatizados passaram.

## Builds

O Android usa as três variáveis de assinatura `NOFLUXO_ANDROID_UPLOAD_STORE`, `NOFLUXO_ANDROID_UPLOAD_PASSWORD` e `NOFLUXO_ANDROID_UPLOAD_ALIAS`. A chave de upload e o arquivo `.env` desta estação ficam no diretório privado `~/Library/Application Support/CriaNex/NoFluxo Planner Signing`. Preserve o par em armazenamento seguro da equipe antes de depender desta estação para futuros lançamentos.

```sh
set -a
source "$HOME/Library/Application Support/CriaNex/NoFluxo Planner Signing/.env"
set +a
flutter build appbundle --release
```

O fluxo de distribuição iOS exige o App ID do planejador, um perfil de distribuição da equipe Crianex e um registro no App Store Connect para o mesmo bundle ID. O ambiente desta revisão usa Xcode 26.2. Para compilar localmente antes da configuração do perfil, use `flutter build ipa --release --no-codesign`. [Requisitos de SDK da Apple](https://developer.apple.com/news/upcoming-requirements/?id=04282026a) · [Criação de registro no App Store Connect](https://developer.apple.com/help/app-store-connect/create-an-app-record/add-a-new-app)

O `Info.plist` do Runner declara `ITSAppUsesNonExemptEncryption=false`
como padrão para a configuração atual. Confira a declaração se a
criptografia do app ou o plano de distribuição na França mudar.
[Chave de conformidade de exportação da Apple](https://developer.apple.com/documentation/bundleresources/information-property-list/itsappusesnonexemptencryption)

## Autenticação e privacidade

- O login Google do planejador usa o fluxo PKCE do Supabase e o retorno `nofluxo://auth-callback`. A validação de lançamento deve confirmar a abertura do seletor Google, o retorno ao app e a sessão com perfil carregado em Android e iOS. [Deep links no Supabase](https://supabase.com/docs/guides/auth/native-mobile-deep-linking?os=android&platform=flutter)
- Com Google no iOS, a revisão da Apple exige uma opção equivalente que permita ocultar o e-mail. O Project Agave possui Sign in with Apple e revogação próprios de seu bundle. Para usar a mesma arquitetura no planejador, validar o App ID, a audiência do Supabase e o fluxo de revogação do bundle do planejador antes de enviar à revisão. [Diretriz 4.8](https://developer.apple.com/app-store/review/guidelines/#login-services) · [Revogação e exclusão](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple)
- A ação **Perfil → Excluir conta** abre a página de solicitação do NoFluxo. Antes da revisão, validar o fluxo com uma conta de teste autorizada, incluindo a reautenticação e a confirmação. [Exclusão de conta](https://no-fluxo.crianex.com/excluir-conta) · [Política de privacidade](https://no-fluxo.crianex.com/privacidade) · [Requisitos de exclusão do Google Play](https://support.google.com/googleplay/android-developer/answer/13327111)
- Nas declarações de dados das lojas, conferir o uso de conta, histórico acadêmico importado, conteúdo de prazos manuais sincronizados, mensagens enviadas à Darcy, chamados de suporte e identificadores de notificação contra os comportamentos da versão enviada. As declarações finais dependem da configuração usada no build.

## Texto inicial da ficha em português

**Título** — NoFluxo UnB

**Descrição curta** — Planeje sua grade, acompanhe o curso e organize seus prazos na UnB.

**Descrição** — Organize seu semestre em uma tela inicial personalizável. Confira as aulas do dia, acompanhe sua grade e adicione prazos e lembretes. Importe seu histórico acadêmico para acompanhar disciplinas concluídas e pendentes no fluxograma. Consulte turmas e tire dúvidas sobre o planejamento com a Darcy.

NoFluxo é gratuito para estudantes e mantido pela Crianex. As informações acadêmicas oficiais continuam nos canais da universidade.
