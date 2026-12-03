# Project Agave — Flutter

Aplicativo Android/iOS com a marca Project Agave, o design system existente e conta Supabase compartilhada. As instruções de execução abaixo descrevem o ambiente local e conservam o histórico das verificações. Para distribuição, use a seção **Builds e upload para as lojas**, com configuração pública de produção separada das credenciais privadas de assinatura/upload. Construir, enviar o binário, concluir os formulários e publicar são etapas distintas.

## Execução

Flutter 3.41.4 / Dart 3.11.1. Dependências fixadas no pubspec e pubspec.lock. Copie `.env.example` para `.env` e preencha somente a chave **pública anon da stack local**. O arquivo entra no bundle; nenhuma senha, service role ou credencial de provedor pode entrar nele. A stack usada nesta fatia tem Auth58421/API58430. Inicie o backend local descrito em `../docs/nofluxo-dos-estudos/JORNADA-LOCAL.md`.

```sh
flutter pub get
# Android: forwards explícitos mantêm o app em loopback, sem depender da rede do emulador.
adb -s emulator-5554 reverse tcp:58421 tcp:58421
adb -s emulator-5554 reverse tcp:58430 tcp:58430
flutter run -d emulator-5554
# iOS: escolha o ID do Simulator; não use celulares físicos.
flutter run -d <simulator-id>
flutter analyze
flutter test
```

Android permite HTTP apenas nos hosts locais da configuração de **debug**. O manifest de release não habilita HTTP global; backup Android está desativado. iOS permite rede local sem NSAllowsArbitraryLoads. O driver padrão mantém a instalação para inspeção posterior; `flutter test` nativo remove o app no teardown e pode falhar no comparador de goldens quando DDS é desativado. A integração usa credenciais sintéticas em `.env.integration.json` ignorado, passadas somente ao binário de teste:

```sh
flutter drive --driver=test_driver/integration_test.dart --target=integration_test/journey_test.dart -d <simulator-id> --no-dds --dart-define-from-file=.env.integration.json
```

Para evidência nativa coordenada, inicie o helper antes do driver. Ele escuta somente em `127.0.0.1:58431`, controla apenas o Simulator/serial explícitos e grava somente etapas autenticadas de estudo. O teste aguarda a confirmação do host, renderiza frames e verifica tema/escala antes de capturar; não usa atrasos de captura como prova. Cada execução deve ter diretório e log novos. Android também precisa do forward desse porto:

```sh
python3 tool/capture_mobile_evidence.py --output-dir /private/tmp/nofluxo-native-evidence --ios <simulator-id> --android emulator-5554 --adb /opt/homebrew/share/android-commandlinetools/platform-tools/adb
adb -s emulator-5554 reverse tcp:58431 tcp:58431
flutter drive --driver=test_driver/integration_test.dart --target=integration_test/journey_test.dart -d <simulator-id> --no-dds --dart-define=STUDY_NATIVE_CAPTURE=true --dart-define-from-file=.env.integration.json
```

O helper encerra e salva seus próprios gravadores ao receber SIGINT/SIGTERM. `integration_test/math_probe_test.dart` isola o renderer com uma fórmula e uma reação sintéticas; é uma regressão do componente, separada da jornada de conteúdo real. Não contém login nem define de credencial.

O teste exige STUDY_TEST_A_EMAIL/PASSWORD e STUDY_TEST_B_EMAIL/PASSWORD. Não grave os valores no README, nos logs, no `.env` do aplicativo ou em screenshots. Ao terminar, reconstrua `lib/main.dart` sem defines de integração.

## Recompensas e design (DEC-STUDY-013)

Percurso em caminho de nós (sem bloqueios), painel de feedback após o ACK, conclusão com acertos/XP/estrelas, ofensiva e meta diária. XP e ofensiva vêm de `GET /studies/activity` (`xp-v1`); o app só aplica a mesma regra aos ACKs da sessão aberta. A chave "Recompensas" em Conta esconde a camada; a meta diária e a chave valem por conta neste aparelho. Tokens novos vivem em `StudyPalette` (`lib/ui/theme.dart`) com teste de contraste.

Para rodar ao lado de outra API local em 58430, esta worktree pode usar a porta 58433 (somente `API_BASE_URL`; Auth continua 58421):

```sh
STUDY_LEARNER_PORT=58433 npm --prefix ../backend run studies:http
# .env local: API_BASE_URL=http://127.0.0.1:58433 ; Android: adb reverse tcp:58433 tcp:58433
```

## Comportamento e limites

- Login real, sem convidado; tokens persistidos por flutter_secure_storage, com logout local confiável mesmo sem revogação online. Troca de conta reconstrói stacks e separa todo cache/fila por auth UUID.
- Árvore navegável por filhos sem profundidade fixa, teoria e prática/diagnóstico de10; revisão usa o número de questões efetivamente retornado pelo servidor. O backend controla conclusão, domínio80%/10, diagnóstico e FSRS; o cliente não inventa domínio ou gabarito.
- Baixar prepara uma sessão online e salva teoria/questões públicas em SQLite. Respostas são persistidas antes da confirmação; sem conexão ficam pendentes. Apenas ACK autorizado do servidor libera gabarito/explicação. Retransmissões preservam o event_id e conflitos permanecem visíveis no histórico local.
- Tentativas, leituras e feedbacks têm fila durável por conta. Explicações recebidas podem ser relidas offline via histórico local; logout preserva a fila, mas impede outra conta de enviá-la. Respostas dependem de slots preemitidos; não há chave oculta no download.
- MathJax3.2.2 tex-svg-full e licença estão bundled. SVG inclui fontes e mhchem offline; pacotes TeX restritos excluem autoload/require/HTML. Markdown passa por allowlist HTML, sem atributos, scripts, imagens, iframes ou navegação; CSP bloqueia conexões e recursos remotos. Stems, opções e explicações usam o mesmo renderer. As opções ignoram eventos do WebView para que o botão externo receba a seleção.
- Telemetria compacta obrigatória: counters por seção/código/dia UTC, freeze transacional, device UUID por instalação, sequência por conta, ACK exato, flush3min/retomada/manual. Limites256counterrows/64batches por conta e dropped_count. Não envia corpo de questão, texto de erro livre, token ou senha.
- Layout nativo via go_router, tabs adaptativos, tema do sistema claro/escuro com tokens de frontend/src/app.css, escala8 e cantos superellipse. Nenhuma pesquisa Appllama20–30telas ou desempenho físico é alegada; fallback visual e evidência estão no dossier da jornada.

## Evidência

A revisão independente executou **47/47 testes unitários e de widgets**, com analyzer sem problemas. Os casos incluem reopen real SQLite, namespace por conta, slot/event idempotência, ACK incorreto e semanticamente inválido,401/409, troca de conta durante request, repetição de batch/seq, telemetria limitada, sanitização, histórico offline, logout do SDK real com rede falhando, navegação assíncrona da teoria, readiness/timeout/generation do renderer, leitura bloqueada antes de readiness e atribuição de métricas ao modo correto. O helper de contagens DOM cobre int/double/string e rejeita frações, valores não finitos e payloads inválidos: WKWebView retornou2.0 e Android retornou2 nos testes reais.

As jornadas completas passaram em **iOS v19 (67s)** e **Android v20 (89s)**, na API/Auth locais. Verificaram leitura aceita, prática10 e progresso, tema escuro e escala de texto renderizados, MathJax/mhchem bundled na teoria e em alternativa, resposta pendente sem gabarito, isolamento A→B→A, ACK exato/histórico uma vez, e grading de prática geral, diagnóstico e revisão com contagem real. As capturas XL incluem o conteúdo longo rolado. Esse teste usa interrupção do transporte injetada; não representa reinício de processo.

Uma verificação separada usou **lib/main.dart padrão no Android**, sem flags/credenciais de integração. Com somente a API58430 parada e Auth58421 ativo, uma resposta preparada ficou pendente sem correção; force-stop/relaunch preservou a autenticação e o mesmo owner/event/body/estado em SQLite. Após restaurar a API e tocar Sincronizar agora, houve um ACK local e uma entrada no histórico autenticado; o banco servidor passou de0 para1 para o UUID observado. A explicação recebida foi conferida na tela normal de histórico. Não houve uninstall nem limpeza de dados nessa prova.

Os dois simuladores receberam builds padrão de lib/main.dart. A auditoria privada confirmou ausência de valores QA nos dois bundles e de defines de integração. As quatro senhas sintéticas locais foram rotacionadas pelo coordenador depois dos testes. Somente a configuração pública local entra no asset.env; arquivos QA continuam ignorados.

Stills aceitos e recibos sanitizados estão em [JORNADA-LOCAL.md](../docs/nofluxo-dos-estudos/JORNADA-LOCAL.md) e em ../docs/nofluxo-dos-estudos/evidence/. Gravações de estudo e inventários de hashes ficam referenciados no dossier; não incluem login nem senhas. O helper de captura foi revisado com21 regressões e smoke de recorder real no emulador, incluindo quoting do shell remoto, PID/path próprios e cleanup. Gravações de simuladores não comprovam60fps nem desempenho físico.

Comentários/admin/simulado completo/Telegram/RPG continuam no plano; não fazem parte desta jornada local inicial.


## Atualização CGU integral —14/10/2026

Comunidade, admin e preset normal170CE/5h foram implementados depois da jornada inicial acima. Banco local agora contém3900questões/196teorias, com revisão Sol offline e Claude API pendente. O harness `integration_test/community_journey_test.dart` verifica170slots e grupos40/40/90 quando STUDY_EXAM_FIXTURE=false; fixture20 permanece opt-in explícito. Consulte [ativação local](../docs/nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md) e [cinco etapas](../docs/nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) para evidência atual; parágrafos da primeira jornada são históricos. Reinstalar build main normal sem defines QA após qualquer integração.


## Agrupamento de percursos (DEC-STUDY-015)

Na tela Estudar, `Todos` reúne seções de Universidade, Concursos e, quando necessário, Outros percursos. Cada filtro e cabeçalho usa a contagem do catálogo autorizado retornado pela API/cache. O grupo vem de `kind`, nunca do nome do curso. Tipos ausentes/desconhecidos continuam acessíveis em Outros percursos; as duas áreas principais permanecem selecionáveis mesmo vazias, com explicação e ação Ver todos os percursos.

A seleção fica em `StudyPrefs.courseGroup`, dentro das preferências SQLite por UUID da conta neste aparelho, e acompanha retorno de percurso/reinício. Contas antigas começam em Todos; valor inválido volta a Todos. O cartão Continuar escolhe o último percurso dentro da área selecionada, ou o primeiro disponível; desaparece quando a área não tem percursos. XP/ofensiva/meta continuam sendo os totais da conta. Trocar de área não cria rota nem intercepta Back; abrir um percurso mantém o push existente. Os cartões são filhos separados da lista lazy; fontes grandes usam o espaço horizontal inteiro para o título.

Pesquisa: 26 telas reais via Appllama, Udemy Course Discovery (8), EF Hello Course Library (9) e Audible Browse (9), consultadas em 17/10/2026. Padrões adotados: filtros com rótulos, seções de categoria e linhas de curso; identidade, tokens e navegação próprios preservados. Referências baixadas em `/private/tmp/nofluxo-grouping-research/`; URLs do MCP expiram.

Regressões: `flutter test test/course_groups_test.dart` cobre tipos/aliases/fallback, contagens, migração de preferência, filtro, vazio/retorno, abertura/back, isolamento de conta e 320px/200% nos dois temas. A jornada `integration_test/grouping_design_test.dart` usa exclusivamente catálogo/auth/HTTP sintéticos e banco SQLite em memória; não autentica nem modifica conteúdo publicado. Executar com `flutter drive --no-pub --driver=test_driver/integration_test.dart --target=integration_test/grouping_design_test.dart -d <simulator-id> --no-dds`. O define opcional `STUDY_GROUP_CAPTURE` solicita capturas ao helper loopback na porta 58435; não é necessário para as asserções.

Capturas e gravações da verificação local ficam em `/private/tmp/nofluxo-grouping-evidence/`. Esses exemplos demonstram agrupamento e não significam que Cálculo/Álgebra/Direito foram publicados no catálogo real. Simuladores em debug são evidência visual, sem medição de desempenho em aparelho físico. `check:boundaries` continua ausente nesta branch; nenhuma superfície Svelte/Supabase cliente foi alterada ou guard contornado. O snapshot da KB será renovado apenas para os caminhos revisados nesta tarefa, preservando o drift prévio de trabalhos independentes.

Resultado final em 17/10/2026: analyzer sem issues e 164 testes Flutter aprovados, incluindo 8 regressões novas de agrupamento. Jornada sintética nativa aprovada em iPhone 17/iOS 26.2 (64s) e Pixel 6 Pro/API 35 (67s), com filtros, abertura/back, temas, vazio após refresh e fonte 200%; screenshots/gravações finais separados da rodada anterior ao refinamento de fonte grande. O helper de captura desta sessão está em `/private/tmp/nofluxo_group_capture.py`. Não mede FPS de dispositivo físico.


## Pré-cálculo opcional — 19/10/2026

A árvore do curso pode expor `optional_preparation: {unit_node_id, topic_revision_ids}`. O backend só projeta esse contrato quando a unidade existe no release servido e sua lista corresponde exatamente aos tópicos assessáveis da subárvore. Não expõe o restante de `subject.context`, não infere identidade por título e não altera autorização. O pacote de Cálculo 1 identifica a unidade Pré-cálculo antes de Funções.

A entrada oferece Revisar pré-cálculo, Testar meus conhecimentos e Ir direto ao curso. O teste usa o diagnóstico autenticado existente **por tópico**, com dez questões e ao menos oito acertos para registrar Conhecido no servidor. A contagem de tópicos confirmados vem de `progress.known`; uma sessão mista curta não declara domínio de toda a preparação. Cada diagnóstico mantém a correção e as explicações normais das sessões.

Ir direto ao curso salva uma preferência de navegação reversível em `StudyPrefs.skippedPreparation`, por conta neste aparelho. Não envia tentativas, não registra aprendizado e não concede XP. A unidade sai das sugestões/entrada rápida, mas continua recuperável pelo cartão inicial e pela ação Incluir pré-cálculo no percurso. Revisar também a inclui novamente. Nenhum tópico do curso fica bloqueado por pré-requisito ou diagnóstico. O primeiro acesso pelo cartão Estudar conteúdo abre essas escolhas; depois de pular, ele inicia o primeiro tópico fora da unidade opcional.

Regressões: `test/preparation_test.dart` cobre entrada rápida, pular/restaurar, diagnóstico do tópico exato, isolamento A→B→A e 320px/200% nos dois temas. `integration_test/preparation_journey_test.dart` é uma jornada visual **sintética**, com SQLite em memória e Auth/API simulados; não faz login real nem altera dados publicados. Pode ser executada com o driver padrão sem credenciais ou captura. O define opcional `PREPARATION_CAPTURE` espera um helper restrito a loopback na porta58436. Evidências/limites estão em [PRECALCULO-JORNADA-20261019.md](../docs/nofluxo-dos-estudos/PRECALCULO-JORNADA-20261019.md).


Verificação de build da entrega de Cálculo 1 em 19/10/2026: o build debug normal passou para iOS Simulator (`Runner.app`, Xcode 39,9 s) e Android (`app-debug.apk`, Gradle 47,0 s), no checkout isolado revisado. Não é publicação em loja nem execução da jornada nativa contra produção. O recibo com hashes dos logs e das fontes relevantes fica em `supabase/study-content/calculo1-curso-20261019/evidence/build-verification.json`. O build TypeScript emitido também passou. `npm --prefix frontend run check:boundaries` permanece indisponível nesta branch (script ausente); esta entrega não altera fontes do frontend Svelte nem introduz uma exceção ao limite de Supabase.

### Aceitação em produção — 19/10/2026

A expansão foi publicada na release `e2118501-0e6e-5f98-9954-4181e812170f`: 34 tópicos, 1.020 questões e 34 teorias. Os recibos sanitizados estão em `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. A API pública serviu o commit `5b2ae91`; o teste HTTP autenticado conferiu os 1.020 enunciados/alternativas públicos e as 34 teorias, aceitou 340 respostas (182 certas e 158 erradas), comparou 340 explicações e registros de histórico e verificou reenvio idempotente, isolamento entre contas e quatro diagnósticos de pré-cálculo com 8/10 por tópico. As refutações de distratores continuam editoriais; o campo exibido ao aluno é a resolução `payload.explanation` após responder.

A jornada com Auth/API de produção passou em iOS Simulator e Android Emulator. A biblioteca e a API usam a fonte `5b2ae91`; o teste recebeu apenas correções de navegação/espera, identificado separadamente pelo SHA256 `b2d9cc4b4f9047d3b1095d6d84c7993efedbb5deb5e64860e57ddc721f3428a8`. O primeiro ensaio iOS falhou ao tentar restaurar a preparação enquanto uma rota aguardada ainda estava aberta; o recibo de falha foi preservado. O teste final faz pop da rota, espera o controle habilitado/atingível e a prontidão dos leitores matemáticos. Não houve alteração de conteúdo ou biblioteca para fazê-lo passar. Seis capturas reais preservam os frames selecionados de questão, explicação e teoria; não representam inspeção visual de todas as 1.020 questões.

Após os testes, os dois usuários sintéticos foram excluídos. As consultas somente de leitura encontraram zero linhas relacionadas a esses IDs nas sete tabelas de estudo/telemetria verificadas e nas nove referências públicas verificadas; os 1.054 conteúdos e os 186 itens originais permaneceram intactos. Builds normais de `lib/main.dart` passaram em ambas as plataformas, sem defines/chaves QA, conforme `normal-build-verification.json`; o app normal foi instalado/iniciado apenas no simulador iOS da tarefa. Não houve publicação em loja nem instalação em aparelho pessoal.

### Explicações de todas as alternativas — prévia aprovada em 19/10/2026

O novo [visualizador e suas capturas](../docs/nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md) abre uma gaveta inferior depois da resposta aceita: resolução completa, explicação individual de cada opção, indicador no topo e setas de etapas embaixo. A IA pode separar passos com `---` sozinho em uma linha e destacar conceitos com `:::concept Título opcional`/`:::`; textos legados continuam em uma etapa. Escrita animada respeita movimento reduzido e permite mostrar imediatamente o passo. Sessão recuperada e histórico usam a revisão da tentativa; o cache reabre offline apenas explicações já aceitas/sincronizadas. A observação anterior de refutações editoriais descreve a implantação histórica `5b2ae91`; esta nova interface/projeção foi aprovada pelo mantenedor e passou 286 testes Flutter, analyzer e jornadas nativas sintéticas iOS/Android. O deploy está autorizado após os checks, ainda pendente de recibo operacional nesta atualização. Nenhum conteúdo do curso foi reescrito.

### Explicações por alternativa — API implantada em 19/10/2026

A projeção pós-resposta passou pelo [deploy e smoke produtivos](../docs/nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): 1.020 questões públicas sem spoilers e duas respostas com resolução, quatro refutações exatas por questão, replay, recuperação, histórico e isolamento entre contas. Os dois usuários sintéticos foram excluídos, com zero linhas relacionadas nas referências conferidas. A imagem preserva a base produtiva imutável e troca apenas `learner.js` da fonte `7acfca6`; o health anuncia essa revisão da funcionalidade, não uma reconstrução integral do backend a partir dela. Moderação e demais módulos produtivos foram preservados. O visualizador passou os testes/jornadas sintéticos e builds debug normais iOS/Android; não houve publicação em loja nem prova nativa autenticada contra produção nesta nova fatia. Curso, schema e a release `e2118501-0e6e-5f98-9954-4181e812170f` permaneceram inalterados. O parágrafo de prévia acima registra o estágio anterior ao deploy.

## Builds e upload para as lojas — 20/10/2026

Os scripts em `scripts/` seguem a operação build/upload usada no Runter e mantêm os identificadores desta aplicação: Android `com.crianex.nofluxo_estudos`, iOS `com.crianex.nofluxoEstudos`, equipe Apple `76MU4893XR`. Esses dois wrappers de build não enviam para revisão nem fazem rollout. O upload Android desse wrapper cria somente um rascunho da faixa interna. Para produção e revisão, use o fluxo novo abaixo.

Prepare dois arquivos ignorados diferentes. `.env.production` aceita **somente** `SUPABASE_URL`, `SUPABASE_ANON_KEY` pública e `API_BASE_URL`, com os hosts de produção verificados. Nunca copie o `.env.production` da raiz do repositório para o aplicativo: ele contém configuração de servidor. Credenciais de loja ficam em `.env.store`, conforme `.env.store.example`, com permissões 0600 e chaves privadas fora do Git. Os scripts leem valores dotenv literais, sem executar shell. Variáveis do ambiente prevalecem.

Requisitos: Flutter/Dart da versão usada pelo projeto, Android SDK/JDK, upload keystore configurado em `android/key.properties`; para iOS, Xcode, CocoaPods, identidade Apple Distribution válida e perfil App Store da equipe correta. Baixe `bundletool-all-1.18.3.jar` da [release oficial Google](https://github.com/google/bundletool/releases/tag/1.18.3) e configure `BUNDLETOOL_JAR`. Para upload Play, instale as dependências Python em um ambiente virtual:

```sh
python3 -m venv /private/tmp/nofluxo-store-venv
/private/tmp/nofluxo-store-venv/bin/python -m pip install -r scripts/requirements-store.txt
export PYTHON_BIN=/private/tmp/nofluxo-store-venv/bin/python
bash scripts/build_aab.sh --check
bash scripts/build_aab.sh --build-number 21
bash scripts/build_ipa.sh --check
bash scripts/build_ipa.sh --build-number 21
```

Execute a partir desta pasta, ou use o caminho completo do wrapper a partir da raiz. `--build-number` altera o número da entrega, sem editar `pubspec.yaml`; escolha um número ainda não utilizado na loja. `--build-name X.Y.Z` altera opcionalmente a versão comercial. `--clean` também limpa Android; iOS sempre limpa antes para evitar frameworks de simulador em um archive de aparelho. A opção `--no-tree-shake-icons` preserva a compatibilidade com o build desta máquina.

```sh
# Depois de inspecionar o artefato, validação local sem rede:
bash scripts/build_aab.sh --upload-only /caminho/app-release.aab --dry-run
# Upload separado, ou acrescente --upload ao comando de build:
bash scripts/build_aab.sh --upload-only /caminho/app-release.aab
bash scripts/build_ipa.sh --upload-only /caminho/Project Agave.ipa
```

O IPA é enviado pelo Transporter com `ASC_KEY_ID`, `ASC_ISSUER_ID` e o arquivo `.p8` existente; o upload termina em processamento no App Store Connect. Não publica o app. A conta de serviço Google precisa ter acesso ao app Project Agave no Play Console; não basta funcionar em outro produto. O primeiro binário pode precisar ser enviado pelo Console antes de a API de edição aceitar o app. Uma resposta 403 exige conferir essas duas condições; o script não amplia permissões. Não edite a mesma aplicação no Console durante um upload pela API, porque as edições podem conflitar.

Os artefatos validados e recibos sanitizados permanecem em `.releases/X.Y.Z+N/android/` e `ios/`, fora de `build/`, sobrevivendo a `flutter clean`. AAB: certificado da chave configurada, pacote, versão, target SDK >=36, ausência de debuggable, ambiente público de produção e alinhamento ELF >=16KB de todas as bibliotecas nativas 64 bits. Isso não substitui testes em aparelho nem validação de alinhamento ZIP dos APKs gerados pelo Play. iOS: assinatura do archive, frameworks de aparelho, bundle ID, versão, equipe, perfil App Store válido e ambiente público. O recibo registra SHA256, HEAD e hash do diff rastreado do app; trabalho não commitado continua explícito e arquivos novos não rastreados precisam ser incluídos na revisão do mantenedor.

O `.env` de desenvolvimento é restaurado byte a byte e com seu modo original mesmo se o build falhar. Se o processo for encerrado abruptamente, um `.release-backup.env` bloqueia a próxima execução: confira e recupere o arquivo antes de repetir. Uma tentativa incerta de commit da API Play preserva o recibo e exige conferir o Console; não repita automaticamente.

```sh
python3 -m unittest discover -s scripts -p 'test_*.py'
bash -n scripts/build_aab.sh scripts/build_ipa.sh
```

Estado observado em 20/10/2026: AAB `1.0.0+20` construído e validado; o envio pelo Console foi aceito como rascunho interno. O403 inicial da API Play foi resolvido por acesso explicitamente autorizado, limitado a leitura/qualidade e releases de teste deste app; uma sonda criou edição vazia200, leu a faixa interna200 e descartou a edição204, sem upload ou mudança de release. O IPA foi enviado e o build20 ficou VALID no App Store Connect, anexado à versão em preparação. Certificado Apple Distribution e perfil App Store foram criados para a equipe `76MU4893XR`, sem revogar outras identidades. Build e aceite de upload são evidências separadas; conferir o recibo mais recente antes de afirmar distribuição.


## Produção sem navegador — 30/10/2026

`store_release.py` acrescenta build, upload, preparação e submissão para revisão por API. Os wrappers `deploy_android.sh` e `deploy_ios.sh` usam esse fluxo. Os wrappers preferem automaticamente `.venv-store/bin/python` e respeitam `PYTHON_BIN` quando definido. O ambiente foi instalado e validado nesta máquina. A configuração privada continua em `.env.store`, conforme o template existente; nenhuma chave nova é criada ou embutida no aplicativo.

Execute na pasta `nofluxo_estudos` do checkout canônico. Prepare o ambiente uma vez:

```sh
python3 -m venv .venv-store
.venv-store/bin/python -m pip install -r scripts/requirements-store.txt
export PYTHON_BIN="$PWD/.venv-store/bin/python"
"$PYTHON_BIN" scripts/store_release.py status
```

O status Apple informa o estado da versão. A API de tracks Google informa a configuração da faixa; `completed` **não comprova aprovação nem disponibilidade pública**. A consulta Google usa uma edição temporária, descartada sem commit. Ela não submete nem muda a release.

Para a próxima atualização, escreva notas reais em pt-BR (máximo500 caracteres no Play), escolha versão/número inéditos e execute as plataformas em sequência. Exemplo de próxima versão — **não executado nesta entrega**:

```sh
# Mostra o plano sem rede ou alterações; é também o padrão sem --execute.
bash scripts/deploy_android.sh --version 1.0.2 --build-number 22 \
  --notes-file scripts/release-notes/1.0.2.pt-BR.txt --build --submit-review --dry-run

# Constrói, valida a assinatura, envia e submete a produção para revisão.
bash scripts/deploy_android.sh --version 1.0.2 --build-number 22 \
  --notes-file scripts/release-notes/1.0.2.pt-BR.txt --build --submit-review --execute

# Mesma versão/número no iOS. A declaração criptográfica exige confirmação explícita.
bash scripts/deploy_ios.sh --version 1.0.2 --build-number 22 \
  --notes-file scripts/release-notes/1.0.2.pt-BR.txt --build --submit-review \
  --exempt-encryption --execute
```

Com `--build`, o fluxo atualiza somente a versão em `pubspec.yaml` e `lib/data/app_version.dart`, executa analyzer/testes Flutter e chama o builder assinado existente. Outros arquivos/edições locais são preservados. A versão permanece atualizada se o build falhar, permitindo investigar e repetir. Sem `--build`, reutiliza o artefato em `.releases/X.Y.Z+N/`; `--artifact /caminho` seleciona outro binário que também deve passar a validação. Não rode os builders antigos simultaneamente com esse fluxo; o lock do novo comando só coordena suas próprias execuções.

Apple aguarda o processamento do IPA, cria/reutiliza a versão manual, anexa o build correto, preenche “O que há de novo” e verifica screenshots e acesso de revisão herdados. `--exempt-encryption` só é adequado enquanto a declaração de criptografia isenta continuar verdadeira; se ela já existir no build, não a altera. Sem `--submit-review`, prepara a versão sem enviá-la. A liberação posterior é um comando separado e só aceita `PENDING_DEVELOPER_RELEASE`:

```sh
# Para a atualização 1.0.1 atualmente em revisão: executar só depois da aprovação.
bash scripts/deploy_ios.sh --version 1.0.1 --release-approved --dry-run
bash scripts/deploy_ios.sh --version 1.0.1 --release-approved --execute
```

Google envia diretamente à faixa `production`, com rollout100%, preservando países/configurações existentes. Não cancela análise ativa: usa `changesInReviewBehavior=ERROR_IF_IN_REVIEW`. Com publicação gerenciada desligada, Google pode publicar após aprovar. Não substitui release parcial/pausada/rascunho existente nem reaproveita número antigo. O comando de upload interno anterior continua disponível separadamente.

A conta de serviço Google precisa de permissão **Release to production** somente neste app. O diagnóstico abaixo escreve o mesmo payload em uma edição temporária, valida e descarta; nunca faz commit. É uma sonda de permissão, não uma release:

```sh
"$PYTHON_BIN" scripts/store_release.py permissions --execute
```

Os recibos ficam em `.releases/X.Y.Z+N/android-production.json` e `ios-production.json`; liberação Apple usa `.releases/X.Y.Z/ios-production.json`. Um commit Google com resultado incerto impede nova tentativa automática e preserva a edição. Consulte o status/recibo antes de qualquer recuperação. Os erros não imprimem tokens, senhas de revisão nem corpos privados das respostas.

Esses comandos cobrem atualizações binárias normais de apps existentes. Novos acordos, verificações da conta, questionários de política e respostas a exigências de revisão ainda podem exigir o Console. Eles preservam o país Brasil e a publicação manual Apple; não alteram políticas, credenciais de revisão, permissões de terceiros nem configuração de backend.

Validação local:

```sh
"$PYTHON_BIN" -m unittest discover -s scripts -p 'test_*.py'
bash -n scripts/build_aab.sh scripts/build_ipa.sh scripts/deploy_android.sh scripts/deploy_ios.sh
```

Na entrega de30/10, 24 testes Python passaram. Apple1.0.1/build21 foi confirmada `WAITING_FOR_REVIEW`; Google21(1.0.1), “Alterações em análise”. A submissão efetiva desta entrega precedeu os novos wrappers de produção; não foi feito outro commit de produção apenas para testar o script. Recibo de evidências: `docs/nofluxo-dos-estudos/store/release-receipt-20261030.json` na raiz do repositório.


Aviso Apple ITMS-90068 recebido para build21: entrega aceita, requisito futuro a partir de abril2027. O binário já submetido continua com mínimo13.0; as fontes do próximo build passam a iOS15.0 no projeto Xcode (Debug/Profile/Release), Podfile e AppFrameworkInfo.plist. O builder rejeita novos archives com mínimo inferior a15. O requisito Apple de SDK27 a partir de abril2027 continua separado; mudar o deployment target não atualiza o Xcode/SDK. Esta correção local não substitui nem cancela a revisão atual.


Permissão produtiva concluída após o mantenedor confirmar “Apply it”: acesso do uploader existente ampliado somente para `com.crianex.nofluxo_estudos`, sem administrador/financeiro/outros apps. Google inclui política/links diretos no pacote de produção. Releitura no Console confirmou o estado salvo; sonda CLI aceitou PUT da faixa production e validate, descartando a edição sem commit. Isso verifica a permissão; não cria uma nova release nem cancela a revisão21.


## Login social — fonte local de30/10/2026

Google(Android/iOS) e Apple(iOS) foram implementados nas telas de entrada/cadastro, preservando email/senha e perfil compartilhado. A configuração produtiva Apple está incompleta e não existe novo binário distribuído deste recurso. Contratos, secrets server-only, custódia/revogação/exclusão e gates de entrega em [SOCIAL-AUTH-20261030.md](../docs/nofluxo-dos-estudos/SOCIAL-AUTH-20261030.md); evidência em `store/social-auth-receipt-20261030.json`.

Fixture nativo sem credenciais, Auth/API sintéticos e SQLite em memória:

```bash
OAUTH_EVIDENCE_DIR=/private/tmp/nofluxo-social-evidence flutter drive --no-pub \
  --driver=test_driver/social_entry.dart \
  --target=integration_test/social_entry_journey_test.dart -d <device-id> --no-dds
```

Não usar esse target como app normal nem como binário de loja. O fixture valida interface/cancelamento/navegação, não autenticação real com Google/Apple. Builds normais continuam usando `lib/main.dart` pelos scripts existentes.


## Primeiro acesso por objetivo

Contas sem `user_metadata.study_setup_v1` escolhem Concursos ou Faculdade e os percursos retornados pela API publicada. A configuração acompanha a conta entre aparelhos e pode ser editada em Conta → Meu caminho de estudo. Escolher depois e sair continuam disponíveis; falha de rede não fabrica conclusão. Os escolhidos aparecem primeiro, preservando acesso ao restante do catálogo. Consulte [primeiro acesso](../docs/nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) para pesquisa Appllama, contratos, testes e imagens. A [prévia CGU](../docs/nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md) tem validação pendente por autorização explícita; não equivale aos modos de conteúdo revisado. Esta fonte ainda precisa de uma nova versão nas lojas para distribuir o onboarding.
