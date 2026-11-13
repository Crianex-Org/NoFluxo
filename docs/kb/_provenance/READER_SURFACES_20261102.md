# Alternativas e explicação: superfícies e rolagem

Correção técnica local de 02/11/2026 em `codex/estudos-answer-reader`, sobre `9ead96282`. O checkout principal e os commits anteriores de sessão/carregamento permanecem preservados. Não autoriza nem executa push, merge, SQL, mudança de conteúdo, provedor pago ou publicação nas lojas.

## Implementação

- `reader.dart`: leitores embutidos antes usavam `scaffoldBackgroundColor` como fundo nativo e HTML, produzindo um retângulo preto dentro das alternativas em escuro. Agora ambos os fundos são transparentes por padrão no modo embutido; cores explícitas continuam respeitadas. Não há repintura/reload de MathJax ao selecionar ou corrigir uma alternativa apenas para trocar a cor do card.
- Leitores embutidos delegam a rolagem vertical ao Flutter: overflow vertical HTML desativado e overscroll nativo desativado. A rolagem horizontal de equações/tabelas permanece disponível. `TheoryReader` independente conserva fundo e rolagem da página.
- A altura antes era informada só após MathJax startup. Agora `ResizeObserver` acompanha mudanças reais do conteúdo/viewport, com notificações agrupadas por frame, deduplicação de altura e arredondamento para cima mais 2 px. O bridge rejeita mensagens de geração antiga e `resize` não conclui readiness de um conteúdo ainda carregando. Não executa typesetting novamente nem gera nova confirmação de leitura.
- `explanation_viewer.dart`: o conteúdo de cada passo usa `SingleChildScrollView` e `Column`, conservando as superfícies nativas durante a rolagem e o controller da `DraggableScrollableSheet`. Cabeçalho e navegação inferior ficam fora desse scroll. O padding final permanece dentro da área rolável, e o rodapé continua protegido por SafeArea.

## Verificação

`test/review_test.dart` verifica transparência nativa/HTML, overscroll e mensagens de altura, incluindo rejeição antes de readiness e de geração antiga. Os testes existentes de sanitização, escrita, alternativa, histórico, paginação, tema, acessibilidade e continuidade da questão permanecem na suíte.

`integration_test/reader_surface_test.dart` usa uma fixture da mesma soma de frações mostrada nas imagens do usuário, no `SessionScreen`, nas alternativas e na gaveta reais, com MathJax/SVG local. Transporte e banco são sintéticos. No emulador Android, a fixture inicializa o provedor Chromium com HTML mínimo antes de iniciar os leitores: os ensaios frios atingiram o deadline existente de 15 segundos. A aplicação conserva esse deadline. O ensaio verifica layout, não tempo de inicialização fria. Confere:

1. Fundo CSS transparente das alternativas e nenhuma falha de MathJax.
2. Crescimento e redução da altura Flutter após adicionar/remover um parágrafo no DOM de teste, sem novo carregamento de página.
3. Drag dentro da área de leitura move o scroll externo, enquanto `window.scrollY` permanece zero.
4. Rolagem ao final, expansão de “Rever enunciado”, limite inferior do leitor acima do rodapé, e conteúdo DOM inteiro dentro da altura reservada.
5. Claro, escuro e texto 2×, mudança de passo, fechamento de volta à mesma questão e apenas uma resposta enviada.

Resultados finais e capturas locais são reunidos em `output/estudos-reader-surfaces-20261102/`. São evidência de builds debug/simuladores; não comprovam distribuição do novo binário nem FPS de release em aparelho físico. Recortes no topo da área de leitura, quando o usuário rolou para baixo, pertencem ao viewport; o teste verifica que o final não fica escondido sob a navegação.

## Limites documentais

A KB deste checkout recuperado já apresentava 601 erros antes da mudança. `kb:check` e a tentativa de `kb:snapshot` são registrados sem restaurar artefatos históricos alheios nem promover uma revisão parcial a snapshot global. O script frontend `check:boundaries` não está presente nesta branch; não houve mudança no Svelte, Supabase Functions ou Realtime do cliente.

## Resultado local

Suíte Flutter completa: 383 aprovados, quatro skips por bancos de conteúdo ausentes. Analyzer sem problemas. Jornada nativa iOS aprovada em claro/escuro/2× com MathJax real, medições do DOM e limites Flutter. `kb:check`: 601 erros antes e depois, sem novos diagnósticos; `kb:snapshot` bloqueado pelos links históricos, sem mudança no snapshot. `check:boundaries` tentou executar e retornou script ausente.

| Fonte revisada | SHA-256 |
| --- | --- |
| `nofluxo_estudos/lib/ui/reader.dart` | `0890dee2ea9b198fbf9bfa2dd4339f7f6a96d8027f417ad4d8533b1f1b2e7b5e` |
| `nofluxo_estudos/lib/ui/explanation_viewer.dart` | `aef0709ac970f4c81037dab1bfa399f42af12315e890e0c909130c8169933ed7` |
| `nofluxo_estudos/test/review_test.dart` | `c14ecbc5a953c460cdd3410b44f17a4b0f6cfc143f98fba554d0ca8f200743d6` |
| `nofluxo_estudos/integration_test/support/explanation_fixture.dart` | `313dad5ca8c2c4d4686fb6e8a757033a839f784f0a202bcc8e5b97a5af7692b9` |
| `nofluxo_estudos/integration_test/reader_surface_test.dart` | `ddb3de7b2ca9a51a10305ec4a7f6516bc99fa12caea9fabef127b186ad25ff52` |
| `nofluxo_estudos/test_driver/reader.dart` | `e28324077e545d8058b9dc1dc6286917f394fff6cf342cdf30fa30a9992ba137` |

## Limite observado no Android

A aceitação visual nativa no emulador Android não foi concluída: os leitores atingiram falha de readiness antes das primeiras verificações de cor/rolagem, mesmo após inicializar Chromium. Um APK comparativo usou os dois leitores anteriores de `9ead96282` com a mesma fixture atual e também falhou nessa primeira espera, antes de qualquer asserção nova de transparência. Isso registra a mesma falha no baseline; não transforma a execução nova em aprovada nem prova latência em aparelho físico. Os dois arquivos revisados foram restaurados byte a byte após o build comparativo, e o APK fixado foi recompilado. A evidência positiva de renderização/rolagem desta entrega é iOS; Android conserva cobertura de widgets/analyzer e precisa de aceitação nativa em um ambiente que complete a inicialização.
