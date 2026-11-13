# Jornada local de estudo — implementação e evidências

Data: 13/10/2026. Branch `feat/nofluxo-dos-estudos`. O mantenedor autorizou executar, em ordem, releases compartilhadas, backend do aluno e primeira jornada Flutter, seguidos de revisão independente e regressões. Todas as alterações de banco/Auth foram na stack local isolada; Claude real continua pendente por instrução do mantenedor.

## Estado verificável

As três etapas e as quatro revisões independentes foram concluídas no escopo local. O gate backend passou **127 testes em 11 suítes, sem skips, em 44,311 s**. Type-check passou; ESLint do backend registrou 0 errors e 813 warnings no checkout/fixtures. A cadeia study **001–012** foi aplicada na stack enrolled e reensaiada em schema privado novo, com rollback verificado.

Flutter passou **47 testes unit/widget em 4 s** e analyzer sem issues em 4,3 s. As jornadas nativas completas passaram no iOS v19 em **67 s** e Android v20 em **89 s**, com revisão independente de capturas e quadros amostrados do movimento coberto. A prova adicional com o Android `lib/main.dart` normal verificou indisponibilidade real da API e persistência após terminar/relançar o processo. Ambos os builds normais foram instalados sem defines/valores de QA.

O [registro estruturado](JORNADA-VERIFICACAO.json) reúne contagens, hashes e limites. Editorial/storage, learner, Flutter e telemetria/CI receberam revisores independentes; `REVIEW-*.json` distingue reprodução anterior à correção, regressão executada, fonte e runtime. Não há achado bloqueante pendente nesses escopos locais.

## Releases e armazenamento

Migration 006 substitui cópias de memberships/placements inalterados por versões imutáveis com intervalos de releases. `study.resolve_adoptions` é o leitor canônico; IDs novos não devem ser unidos à tabela legada `adoption_placements`. CAS, autorização, inventário, coverage e histórico usam o resolver. Árvores, prerequisites e manifests ainda são snapshots completos; linhas legadas permanecem intactas.

O benchmark sintético de **1.000 subjects × 20 questões × 12 releases** comparou 134.848.512 B de memberships completos com 16.998.400 B de versões compartilhadas/routing: **7,93× menor nessa representação**. O ensaio de helpers verificou 1.000 subjects e profundidade 256. Não é medição de toda a base, cobrança ou capacidade de produção; exclui conteúdo, nodes, manifests/receipts, audit, legacy e tentativas. Ver [método](SHARED-ADOPTIONS-IMPLEMENTACAO.md) e [resultados](SHARED-ADOPTIONS-SCALE.json).

A coorte development mantém **128 nodes, 98 teorias e 1.960 questões**. O fingerprint da fixture original continua `e6f6e05ac75955e5147868bc75ad9dc14b73b9d8c2b221f246e026d6662084f6`, rechecado após os testes finais. A revisão verificou 98 pares de artefatos, 1.960 bindings e 33 manifests aprovados sem chamadas de provider. `local_review` é separado de validação semântica/publicação produtiva. Os quatro filhos refinados mantêm 3/4/6/7 questões, com déficits não bloqueantes; reposição e Telegram continuam no plano.

## Contrato do aluno

Conta Supabase compartilhada, sem guest. JWT é verificado no servidor; identidade enviada pelo cliente não autoriza acesso. Auth local 58421, PostgreSQL 58422 e API 58430 são alvos estritos deste protótipo. Falhas/429/5xx do upstream Supabase Auth produzem 503; token inválido/revogado produz 401. A quota de sessões abertas da API produz 429. Schema editorial não tem grants de escrita para clientes.

Sessões/slots fixam revisões originais. Tentativas são imutáveis, com UUID/hash de evento e uma resposta por slot. Retry idêntico devolve o ACK original; corpo diferente conflita. Ordem pedagógica usa aceite monotônico do servidor e bloqueio por usuário; relógio cliente é descritivo. Correções/remaps invalidam somente evidência atual afetada, preservando gabarito, explicação e tentativa originais.

Prática exige **10 respostas válidas independentemente de acerto**; diagnóstico exige **10 questões distintas e 8 acertos**. Domínio exige **8 acertos nas últimas 10 tentativas válidas**, incluindo repetições em novas sessões. Retry de transporte não é nova tentativa. Leitura, aprendido, diagnóstico, domínio e revisão são separados; prerequisites orientam sem bloquear. FSRS 5.4.2 tem parâmetros/versão persistidos, retenção 0,9 e fuzz desativado, com erro→Again e acerto→Good inicialmente. Feedback após erro aceita opções fixas; esforço/confiança e recalibração de dificuldade são evolução.

API entrega catálogo/árvore, download público autorizado, sessões, respostas, feedback, progresso, revisões, histórico e leitura. Questões públicas não incluem gabarito ou explicação antes do ACK. Slots preparados online permitem responder offline; explicações já recebidas podem ser relidas no cache. Histórico remoto entrega correção/data/validade atual, sem stem/opções completos; reconstrução completa da questão histórica é evolução. [Guia backend](ALUNO-BACKEND-LOCAL.md).

## Flutter e prova nativa

`nofluxo_estudos/` é a fatia Flutter 3.41.4/Dart 3.11.1. Possui árvore/tópico, teoria, prática/diagnóstico, revisões, progresso, histórico, download e Conta. ColorScheme central deriva dos tokens roxo/lilás web, com controles/navegação adaptativos. SQLite/filas são por auth UUID; secure storage guarda sessão. A fila persiste antes do avanço, valida ACKs tipados e protege awaits com epochs ao trocar usuário. MathJax 3.2.2/mhchem estão bundled, com Markdown sanitizado, CSP, navegação e pacotes TeX restritos, sem CDN.

Skills Flutter/Appllama foram consultadas. Appllama MCP não estava exposto: pesquisa limitada às listagens oficiais de [AnkiMobile](https://apps.apple.com/us/app/ankimobile-flashcards/id373493387), [Duolingo](https://apps.apple.com/us/app/duolingo-learn-languages/id570060128) e tokens do site; não alegar estudo de 20–30 telas. Fontes técnicas: [ts-fsrs](https://github.com/open-spaced-repetition/ts-fsrs), [Anki](https://docs.ankiweb.net/deck-options), [Flutter offline](https://docs.flutter.dev/app-architecture/design-patterns/offline-first).

Os 47 testes cobrem parsing público, sanitização/renderers, cache/fila, retry/conta, logout offline real do SDK, ACK de teoria/feedback/resposta, correção atrasada e proteção contra double-tap em Continuar. A falha de retorno da teoria foi observada no iOS: ACK salvo, tela não retornava. A remoção do refresh global redundante do router e a regressão corrigiram o comportamento; a causa exata do contexto invalidado permanece inferência. Opções respondidas permanecem legíveis e a alternativa correta só aparece após ACK.

As duas jornadas completas verificaram teoria/leitura, prática, progresso, modos geral/diagnóstico/review, troca de contas e event UUID aceito exatamente uma vez após replay. Capturas fresh dark/XL receberam confirmação do SO, métricas renderizadas e revisão: iOS escala 3,1176 e Android 1,5. Math SVG retornou 2/double no WebKit e 2/int no Android; o harness normaliza ambos sem aceitar números inválidos. Capturas iniciais idênticas ao modo claro e uma captura de carregamento foram rejeitadas. Ver [capturas iOS](evidence/ios-v19/manifest.json), [Android](evidence/android-v20/manifest.json), [guia app](../../nofluxo_estudos/README.md) e [revisão](REVIEW-FLUTTER.json).

A prova adicional executou **`lib/main.dart` normal no emulator-5554**. Depois de preparar teoria/prática pela UI, o root parou somente a API 58430 e confirmou Auth 58421 disponível. Uma resposta ficou salva e sem correção. Após force-stop/reabertura sem desinstalar, autenticação/catálogo e a mesma linha owner/event/body permaneceram, com ACK null. Restaurada a API, sincronização manual produziu fila zero, ACK local 1, histórico 1 e contagem PostgreSQL **0→1** para `65244756-a3c4-40c1-9f90-5b91f45d44d7`. A captura final mostra a explicação recebida; um checkpoint inicial spinner-only foi rejeitado. [Comprovante sanitizado](evidence/normal-main/cold-proof-receipt.json) e [observações do root](evidence/normal-main/manifest.json).

O reinício com indisponibilidade real foi testado somente no Android. Não foi teste de rádio/airplane mode. O vídeo cobre árvore→teoria→prática→progresso; etapas posteriores têm capturas/assertions separadas. Não há medição de FPS, performance release/aparelho físico, back físico Android ou edge-swipe iOS. A altura de uma alternativa com fórmula curta continua melhoria visual não bloqueante.

## Telemetria e infraestrutura

Telemetria obrigatória usa contadores por usuário/dia UTC/seção/código fixo, sem corpo de questão, texto livre, senha, token ou stack. Flush em minutos/start/resume, fila limitada e descarte contabilizado. Watermark monotônico por (user,device), máximo 8 devices, deduplica sem receipt por tap. Erros ficam 30 dias; uso/perdas 180 dias. Eventos com mais de 7 dias recebem ACK expired sem incrementar buckets; watermarks não expiram. Startup+timer diário fazem retenção no entry local; nenhum worker hosted foi ativado. Gestão de dispositivos além do cap 8 é evolução.

Renderer mantém o scope imutável de sua tela: prática/general/diagnostic/review e histórico/history, separados de teoria/progresso. Cinco regressões de tela verificam contadores SQLite e teoria offstage. Migration 012 acrescenta somente history ao CHECK/enum, sem backfill ou alteração de 008. As 14 regressões independentes PostgreSQL/HTTP incluem buckets separados, replay, concorrência, UTC, retenção, saturação, autorização/roles e cascade.

**40 testes de bootstrap/captura** passaram em Python 3.14 e 3.11: 19 de bootstrap e 21 de captura. API/Auth/migrations devem estar enabled; histórico é prefixo ordenado antes da aplicação e completo depois; sucesso CLI sozinho não declara ready. O capture helper recebeu regressões após falha nativa Android: quoting do `sh -c` remoto e reconhecimento estrito de PID ausente, preservando erros de permissão/device. O ensaio real do próprio recorder verificou PID/path, SIGINT e cleanup, separado da aceitação da jornada.

**11 guards CI/deploy** passaram. O workflow mantém triggers/gates e acrescenta jobs path-filtered Studies/Flutter com stack local/fixtures próprias, descoberta de `studies-*.test.ts` e `test_*bootstrap.py`, incluindo o capture helper. Não usa provider pago ou Secrets. Execução real no GitHub não foi feita. Timeouts de fixture são 60 s somente em casos/hooks PostgreSQL; Auth/unitários mantêm 10 s. Assertions e timeouts de aplicação/Auth/SQL não mudaram.

**KB: 26 testes aprovados**, inventário reconciliado e snapshot renovado após revisão de fonte; strict e drift passaram sem divergência. `frontend/check:boundaries` foi tentado e está ausente neste checkout: nenhum PASS desse guard ou mudança Svelte é alegado. Não foi introduzido cliente Edge Functions/Realtime na fatia Flutter.

## Correções e limites restantes

Editorial: outcome unknown bloqueia novo dispatch até reconciliação; migration 010 protege fallback legado histórico; taxonomia tem paginação assinada/pin de release, com regressão de 501 irmãos e negativas de escopo/tamper/expiry. Learner: histórico pagina em SQL; progresso transfere campos mínimos; review escolhe itens vencidos mais antigos; ACK armazena correção compacta e hidrata explicação original; migration 011 indexa sessão; Auth429 preserva credenciais. Flutter: ACKs, awaits/conta, logout offline, leitor e double-tap receberam regressões. Bootstrap/CI: readiness/chain/discovery, fixture learner selfcontained e controles de captura foram corrigidos.

Progresso ainda percorre histórico fino; roster/cards atuais e quota de 50 sessões abertas sem expiração são gates de evolução. A redução lógica de ACK no ensaio de 164 tentativas não mede armazenamento físico total. Cap 8 devices e ausência de política de abandono não significam capacidade ilimitada.

As quatro senhas QA sintéticas locais foram rotacionadas depois dos testes: antigas recusadas, novas aceitas, configs privadas 0600/ignoradas atualizadas, sem emitir valores. Builds normais iOS/Android foram auditados sem valores/defines QA. Nenhum push, merge, deploy, Supabase hosted ou chamada Claude/Voyage nesta fatia.

Comentários/respostas/likes/reporting/spoilers, admin superadmin/autoria/estatísticas, simulado completo, Telegram, índice Voyage persistido e RPG fase 2 continuam no plano aceito. Reset Estudos/exclusão global e rewards não foram implicitamente implementados. Esta entrega é a primeira jornada local aceita, não aceite do produto completo ou de capacidade de produção.
