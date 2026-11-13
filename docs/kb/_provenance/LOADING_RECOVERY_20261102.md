# Estudos: carregamento e retomada de sessão

Revisão delimitada de 02/11/2026, branch local `codex/estudos-loading-recovery`, baseada em `21a3f1d42` (primeiro acesso/CGU preservados). O checkout principal `new-monitoring` permaneceu intocado. Não houve push, merge, deploy, publicação em loja, chamada paga, mudança de credencial, conteúdo ou SQL.

## Problema e correção

O cliente anterior copiava `auth.token` diretamente para `/studies` e não aguardava a renovação do SDK após o background. O primeiro 401 encerrava o carregamento com “Sua sessão expirou”. O parâmetro `refresh` de `StudyController.get` não alterava o comportamento, e cada chamada fazia um novo GET, mesmo simultânea ou logo após outra tela consumir o mesmo recurso.

Agora, `SupabaseAuthGateway.accessToken` aguarda a renovação do SDK se o JWT estiver expirado ou a até 60 segundos da expiração. As solicitações concorrentes usam a deduplicação do SDK instalado (`gotrue 2.25.0`). Cada espera é limitada a 12 segundos. Se o servidor ainda responder 401, a API usa o token mais novo ou solicita renovação e repete o mesmo pedido uma vez. Corpos e event IDs são preservados; 403, timeout e 5xx não disparam esse reenvio. O middleware de produção autentica antes de executar os routers de estudo. A conta é conferida nas fronteiras assíncronas e imediatamente antes de cada envio.

Leituras reutilizáveis: catálogo, árvore, progresso, revisões, histórico e download por tópico. Requisições iguais em voo são compartilhadas; respostas novas são copiadas por consumidor e mantidas por até 30 segundos, com limite de 24 entradas. São invalidadas por POST bem-sucedido, ACK de tentativa/leitura/exame, troca de conta e retomada. Refresh explícito ignora a cópia. Moderação, consentimento, aparelhos, sessões, exames e `persist:false` não usam essa memória. A cache durável SQLite e a fila de respostas continuam com seus contratos; fallback offline não é promovido a resposta fresca em memória.

Na retomada, `StudyApp` conserva o router e dispara uma recuperação compartilhada. Páginas com falha ou leitura suspensa, teoria, revisões e estatísticas podem refazer leituras; a recuperação da página não aguarda uma fila longa terminar de sincronizar. `inactive` isolado (por exemplo, uma interrupção breve do sistema) não dispara o fluxo completo de background. Estatísticas mostram cada fonte assim que termina, sem esperar a mais lenta. Telemetria de carregamento deixa de bloquear a entrega do conteúdo à tela.

## Evidências

- Antes da correção, quatro regressões novas falharam: recuperação de 401, limite de repetição, troca de conta durante renovação e compartilhamento de GETs. O último observou dois envios para duas leituras simultâneas; depois passou com um envio, nenhum GET adicional na reutilização recente e um GET adicional no refresh explícito.
- `test/session_refresh_test.dart` usa o gateway Supabase real com transporte sintético: sessão expirada, próxima da expiração, ainda válida, offline e revogada. Duas chamadas online compartilham uma renovação; nenhuma requisição `/studies` ultrapassa a barreira. Offline mantém a identidade, e revogação encerra o acesso. Retentativas de transporte offline do próprio SDK são distintas da única rotação compartilhada online.
- `test/loading_recovery_test.dart`: corpo/event ID preservados após 401; 5xx sem replay; conta trocada sem envio tardio; cache com cópias independentes; moderação/aparelhos/exames sem reutilização; invalidação em escrita/conta/retomada; fallback offline sem novo TTL; seções de estatísticas visíveis antes do histórico lento.
- `test/page_recovery_test.dart`: página com erro ou leitura suspensa refaz a leitura ao receber retomada, página carregada permanece visível, e o timeout tardio da leitura antiga não substitui o conteúdo recuperado.
- A expectativa de contagem no teste existente `session_cache_release_test.dart` passa a permitir dois GETs para 401. A proibição de cair em conteúdo de sessão obsoleto após 401/403 continua verificada.
- `integration_test/loading_recovery_test.dart` e `test_driver/loading.dart`: jornada nativa sintética de falha inicial, 401/renovação atrasada, recuperação sem botão, tabs, árvore/subárvore, tópico, progresso, estatísticas, histórico, preservação da rota, escuro e texto 2×. Nenhuma conta produtiva ou provedor externo é usado. Lifecycle é dirigido pelo binding nativo do teste.

Validação final unitária: 382 aprovados e quatro skips por bancos de conteúdo ausentes; analyzer sem problemas. Checagem estrutural: `git diff --check` limpo. `kb:check` permanece bloqueado pelos mesmos 601 diagnósticos anteriores, com diferença vazia; `kb:snapshot` também falha nos links históricos ausentes, e o snapshot global permanece intacto. `npm --prefix frontend run check:boundaries` foi tentado: esse script não existe no frontend desta branch recuperada; nenhum código Svelte foi alterado. Capturas e gravações estão em `/private/tmp/nofluxo-loading-*` durante esta sessão; o conjunto selecionado é copiado para `output/estudos-loading-recovery-20261102/`.

## Limites

Reutilização de requisições e revelação progressiva reduzem espera comprovadamente no transporte controlado. Não foram medidos p50/p95 de cada página produtiva nem FPS de release em dispositivo físico. Testes em debug/simuladores não sustentam porcentagens de aceleração em produção. Uma sessão realmente revogada exige novo login. Falhas de rede conservam dados/respostas locais e não autorizam estudo novo com conteúdo de sessão recusado pelo servidor.

O checkout recuperado já possuía 601 erros no `kb:check`, incluindo artefatos históricos ausentes e divergências de inventário. Os bloqueios não são corrigidos por esta mudança de runtime, e o snapshot global não deve ser renovado como se áreas alheias tivessem sido revisadas. Os dossiers frontend, segurança, backend, dados, operações e projeto registram somente o escopo revisado aqui.

## Fontes revisadas

| Caminho | SHA-256 |
| --- | --- |
| `nofluxo_estudos/lib/data/api.dart` | `62cfb1b1938c3a7d2f8fb301bccd423e74f233300dab85a0707040c61a6770e7` |
| `nofluxo_estudos/lib/data/auth.dart` | `40b010870caf46558e5239f91103eb190bc4fe1196c86ad7077e5b5c2758b45e` |
| `nofluxo_estudos/lib/data/controller.dart` | `c2ca63889381ef2c6e116c269dced1eb3fbdc615eafada8051d5ceae0922c181` |
| `nofluxo_estudos/lib/main.dart` | `c8542c92452320bf1f8bf83c9240d82f7b3ca3b40cc62490bd2ed5bb6e775b85` |
| `nofluxo_estudos/lib/ui/common.dart` | `872f94f46bdb1a6749f0abe69535be03e764a886501b24bb1300f017a0660a7e` |
| `nofluxo_estudos/lib/ui/screens.dart` | `fd45acfda348b0c50c29401b4ab7fc391cee2ca3ec549ea87e0c2a845f29ed4e` |
| `nofluxo_estudos/lib/ui/stats_ui.dart` | `0628c164cec8c28ae0413c0ad4634de1712102e83ce1e2145716fc2c6b199dd2` |
| `nofluxo_estudos/test/loading_recovery_test.dart` | `0138d8eeb716a1a69c6683eefb6012598c0e5450347b4c8659f924f7c5bee684` |
| `nofluxo_estudos/test/session_refresh_test.dart` | `67ee1c57d61636939f00753294ff29462d0643ca6eab3e2efb3153b400c03283` |
| `nofluxo_estudos/test/page_recovery_test.dart` | `8aa66be3899505f3c95864b1330e272f2bf8d3fe984727cf14b1eb01072daba8` |
| `nofluxo_estudos/test/session_cache_release_test.dart` | `06c1b0a78dc4cb0016af40dc7ec5431c8712f84f2766aa4e284b4b3d1c658428` |
| `nofluxo_estudos/integration_test/loading_recovery_test.dart` | `3f9176ab0625142050354bda97505c6cb5ed811c0414c4b153ecc72fdc5512aa` |
| `nofluxo_estudos/test_driver/loading.dart` | `f2fa16b8b42df9206bb5b1f43f9248cec3ad33013ca9db7e69550f89e55df042` |
