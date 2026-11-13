# Explicações por alternativa e etapas — 19/10/2026

Estado: design aprovado, verificações locais concluídas e nova projeção da API
implantada e verificada em produção em **19/10/2026**. O visualizador Flutter
passou jornadas nativas sintéticas e builds debug normais; não houve publicação
em lojas. Os recibos locais e produtivos estão separados abaixo. O conteúdo de
Cálculo 1 permanece o mesmo, sem nova geração paga, reescrita dos bancos ou
alteração de schema.

## Jornada do estudante

Depois de uma resposta aceita pelo servidor, **Ver explicação** abre uma gaveta
inferior, separada da página da questão. Fechá-la devolve o estudante à mesma
questão; não responde novamente nem avança a sessão. A gaveta pode ser aberta
também pelo histórico de tentativas já aceitas.

O indicador **Passo n de total** fica no topo. As setas inferiores permitem voltar
e avançar; no último passo, o botão fecha a explicação. **Resolução** apresenta a
solução completa. **Alternativas** permite consultar A–E, identifica a alternativa
correta e a resposta escolhida e apresenta a explicação específica daquela opção.
A posição é conservada por seleção enquanto a gaveta permanece aberta.

A escrita aparece progressivamente depois da preparação das fórmulas, preservando
o espaço final do texto e exibindo cada expressão matemática inteira. **Mostrar
tudo neste passo** encerra a animação imediatamente, inclusive quando solicitado
antes de o MathJax terminar. A preferência de movimento reduzido mostra o texto
completo. O comportamento é opcional do visualizador; leituras comuns de teoria
mantêm a apresentação imediata. Texto longo continua rolável, e fórmulas largas
mantêm sua rolagem horizontal interna.

## Contrato de autoria

Cada campo continua sendo uma string Markdown/TeX: `payload.explanation` para a
resposta correta e `distractor_explanations[opção]` para cada alternativa errada.
Uma transformação ou decisão significativa por etapa; não uma etapa por frase.

```text
### Identificar a composição
Em $f(x)=(x^2+1)^3$, a função interna é $u(x)=x^2+1$.

:::concept Regra da cadeia
Se $u$ é diferenciável em $x$ e $g$ em $u(x)$,
então $(g\circ u)'(x)=g'(u(x))\,u'(x)$.
:::
---
### Aplicar a regra
$$
f'(x)=3(x^2+1)^2\cdot 2x=6x(x^2+1)^2.
$$
```

`---` sozinho em uma linha separa etapas. `:::concept Título opcional` abre um
cartão e `:::` sozinho em outra linha o fecha; sem título, aparece
**Conceito-chave**. Cartões não são aninhados. Código cercado, matemática em
display e o interior de um conceito preservam seus separadores. `\---` representa
um separador literal em prosa. O parser conserva texto de conceitos incompletos,
vazios ou aninhados, evitando descarte silencioso; nova autoria deve corrigi-los.
Os corpos passam pelo renderizador Markdown/TeX sanitizado, sem permitir HTML
arbitrário nem conexões de rede do conteúdo.

Texto legado sem marcadores continua sendo uma única etapa. Esta mudança não
reorganiza automaticamente as 1.020 resoluções e 4.080 refutações já publicadas.
Casos legados sem refutação específica mostram uma ausência explícita e permitem
consultar a resolução; a interface não inventa uma explicação. Itens Certo/Errado
mantêm a resolução comum e identificam a ausência de explicação individual quando
o banco não a fornece.

Os dois guias de IA documentam o mesmo formato e a revisão de hipóteses, domínios,
sinais e causas verificáveis dos erros: [guia geral](GUIA-AUTORIA-QUESTOES.md) e
[matemática universitária](GUIA-AUTORIA-MATEMATICA.md).

## Dados, histórico e offline

`LearnerService.publicAck` hidrata a resolução e somente as refutações textuais
das opções válidas depois de uma tentativa aceita. O payload vem da revisão
imutável vinculada ao slot respondido, e não da revisão mais recente do catálogo.
O mesmo vínculo é usado no ACK inicial, reenvio idempotente, recuperação de sessão
e histórico. A projeção pública da questão anterior à resposta continua sem
gabarito, solução, refutações ou metadados editoriais.

O histórico entrega também a projeção segura da questão daquela tentativa e a
resposta efetivamente aceita. A conta precisa continuar autorizada a ler sua
própria sessão/histórico. O armazenamento local conserva o ACK recebido para
reabrir o material já sincronizado offline. Resposta local ainda pendente de ACK
não desbloqueia as explicações; um cache legado sem refutações não adquire dados
novos sem sincronizar. Não se faz consulta privilegiada direta pelo Flutter.

## Evidência e limite desta prévia

A [revisão independente](evidence-explanation-viewer-20261019/independent-review.json)
registrou **47 testes Flutter aprovados**: 14 do parser, 14 do visualizador,
cinco da escrita e 14 de sessão. A suíte Flutter completa passou **286/286**, e o analyzer completo não encontrou
problemas. O [recibo consolidado](evidence-explanation-viewer-20261019/verification.json)
registra hashes de fonte/evidências no fechamento dos checks locais, quando o
deploy ainda estava pendente. Esse recibo foi preservado sem alterações; a
implantação posterior está documentada na seção produtiva abaixo.
Os testes de widget substituem a ponte WebView; a renderização nativa foi
verificada separadamente, sem tratar esse stub como prova de MathJax real.

As jornadas [iOS](evidence-explanation-viewer-20261019/ios-native.json) e
[Android](evidence-explanation-viewer-20261019/android-native.json) passaram com
API simulada e dados sintéticos: uma resposta aceita, acesso às cinco alternativas,
fechamento na mesma questão, avanço apenas por Continuar, histórico e ausência de
spoilers na tentativa offline pendente. Ambos registraram seis expressões
matemáticas no primeiro passo e zero erros nativos de matemática. Tema escuro,
movimento reduzido e texto em escala 2× foram exercitados. O iOS observou também
32 elementos inicialmente ocultos durante a escrita; o registro Android não é
tratado como observação de um quadro intermediário dessa animação.

O [ensaio da escrita](evidence-explanation-viewer-20261019/writing-runtime.json)
executou oito casos sobre o HTML real com MathJax, incluindo estabilidade de layout,
fórmulas inteiras, término limitado, mostrar imediatamente antes/depois de preparar,
movimento reduzido, texto longo e cancelamento por geração. O
[ensaio do painel](evidence-explanation-viewer-20261019/panel-runtime.json) verificou
padding, cor, título e fórmulas dentro do mesmo painel HTML. Nenhum registrou erro
de página. As verificações nativas corrigiram recorte do conceito, aparência ao
alternar claro/escuro e layout do feedback sob a gaveta com movimento reduzido.
Capturas mostram composição; não são medição de fluidez ou capacidade física.
Um vídeo local opcional da prévia fica em
`nofluxo_estudos/build/previews/explanation-drawer-20261019.mp4`; é um artefato
de entrega ignorado pelo Git, separado das capturas e recibos versionados.

Capturas locais com dados sintéticos, apresentadas ao mantenedor para revisão:

**iOS — solução e conceito-chave**

<img src="evidence-explanation-viewer-20261019/ios-04-solution-concept.png" alt="Gaveta iOS com indicador de etapas no topo, solução e cartão de conceito matemático, além das setas inferiores." width="320">

**iOS — explicação da alternativa incorreta**

<img src="evidence-explanation-viewer-20261019/ios-06-wrong-option.png" alt="Gaveta iOS na aba Alternativas, com a opção incorreta identificada e sua explicação específica." width="320">

**iOS — tema escuro e movimento reduzido**

<img src="evidence-explanation-viewer-20261019/ios-08-dark-reduced-motion.png" alt="Explicação e fórmulas no tema escuro, com superfícies coerentes e movimento reduzido." width="320">

**iOS — texto ampliado para 2×**

<img src="evidence-explanation-viewer-20261019/ios-09-large-text.png" alt="Gaveta iOS com texto ampliado para duas vezes, conteúdo rolável e navegação inferior acessível." width="320">

**Android — solução e conceito-chave**

<img src="evidence-explanation-viewer-20261019/android-04-solution-concept.png" alt="Gaveta Android com a solução matemática e o cartão de conceito-chave integrados ao visualizador." width="320">

**Android — tema escuro e movimento reduzido**

<img src="evidence-explanation-viewer-20261019/android-08-dark-reduced-motion.png" alt="Visualizador Android no tema escuro com movimento reduzido, explicação e navegação por etapas." width="320">

Os testes específicos do backend cobrem a projeção dos 1.020 itens de Cálculo 1,
com quatro refutações exatas por questão, retirada de spoilers, replay, revisão
imutável, histórico, conflito e isolamento por conta. A fixture de ledger em
memória verifica o serviço, sem representar integração real PostgreSQL ou teste
HTTP produtivo. O conjunto focado de backend passou 35 verificações, com 30 testes opcionais
de banco/Auth sem execução por ausência do ambiente; TypeScript passou. A nova
suíte de opções contribui dez testes. Esses limites são explícitos no recibo
consolidado; testes opcionais sem banco não são promovidos a testes executados.

Fontes de implementação: `nofluxo_estudos/lib/data/explanation.dart`,
`lib/ui/explanation_viewer.dart`, `lib/ui/reader.dart`, `lib/ui/screens.dart`,
`lib/ui/session_ui.dart` e `lib/data/controller.dart` sob `nofluxo_estudos/`, além de
`backend/src/services/studies/learner.ts`. Regressões específicas estão em
`nofluxo_estudos/test/explanation*_test.dart` e
`backend/tests-ts/studies-option-explanations.test.ts`. Testes presentes no checkout
não são tratados como testes executados.

## Implantação e verificação produtiva

A prévia foi apresentada e aprovada pelo mantenedor antes da implantação. O
[deploy](evidence-explanation-viewer-20261019/production-deployment.json) terminou
com health observado em 19/10/2026 às 11h25, e o
[smoke HTTP autenticado](evidence-explanation-viewer-20261019/production-smoke.json)
concluiu às 11h29, horário de Brasília, em
`https://no-fluxo-api-estudos.crianex.com`.

A imagem servida é
`registry.kubernetes.crianex.com/nofluxo-studies-api@sha256:6f3482961566623141db3ac65de29d447921a9d1b56d5e865018cb65022e843f`.
Ela preserva a base produtiva imutável
`sha256:6d1c053bebd94a0e24475061ce393db11cdc0aae64532e999e5de5591b0c8066`
e acrescenta somente `/app/dist/services/studies/learner.js`, compilado da fonte
`7acfca6abbe258b25537efc387f0cadf14013b9f`, com SHA256
`f1cfca0b7dfbc088521a43ea98140e6fc941b520053f08a069998a5fd94401eb`.

A [inspeção da imagem](evidence-explanation-viewer-20261019/production-overlay-verification.json)
confirmou que as nove camadas anteriores são prefixo exato da nova imagem e que
a única camada adicionada contém esse arquivo. A configuração ficou idêntica,
exceto por `GIT_COMMIT`. O
[plano](evidence-explanation-viewer-20261019/production-overlay-plan.json), o
[Dockerfile exato](evidence-explanation-viewer-20261019/production-overlay.Dockerfile)
e a [comparação da base](evidence-explanation-viewer-20261019/production-baseline-source-comparison.json)
preservam a proveniência. O health anuncia `7acfca6` como revisão da mudança do
serviço do aluno, **não** como reprodução integral de todos os módulos do backend
a partir desse checkout: os módulos produtivos anteriores, incluindo moderação,
foram preservados, e `moderation_alerts: true` continuou presente.

O smoke produtivo verificou:

- Os **1.020 enunciados e alternativas públicos** nos 34 tópicos, sem gabaritos,
  soluções ou refutações antes da resposta.
- Duas respostas aceitas, uma correta e uma errada, comparando a resolução e as
  **quatro explicações individuais exatas de cada questão** com a revisão esperada.
  Isso corresponde a oito refutações verificadas por HTTP; a conferência local
  abrangente de 4.080 refutações continua sendo evidência separada.
- Reenvio idempotente com o mesmo feedback; recuperação da seleção/ACK da sessão;
  duas entradas exatas de histórico paginado; revisão imutável e negação 404 para
  outra conta, cujo histórico permaneceu separado.
- Permanência da release de Cálculo 1
  `e2118501-0e6e-5f98-9954-4181e812170f`, dos manifests e das fontes verificadas.
  Nenhum conteúdo foi republicado e nenhuma migration foi aplicada nesta entrega.

Os [dois usuários sintéticos foram excluídos](evidence-explanation-viewer-20261019/production-cleanup.json).
A verificação somente de leitura encontrou zero linhas dos IDs de teste nas sete
tabelas de estudo/telemetria e nove referências públicas conferidas. A exclusão foi
restrita à fixture desta execução.

Os [builds debug normais](evidence-explanation-viewer-20261019/normal-build-verification.json)
de `lib/main.dart` passaram para Android e iOS Simulator, sem defines QA, com as
três chaves públicas de configuração produtiva. Isso é evidência de build local,
separada do smoke HTTP da API: não comprova jornada nativa autenticada contra
produção, publicação em loja ou instalação em aparelho pessoal. As capturas acima
continuam identificadas como prévias sintéticas. O app normal foi instalado e iniciado somente no simulador iOS desta tarefa, às
11h32 de 19/10/2026 (Brasília), permitindo testar a configuração produtiva. Isso não
representa uma jornada autenticada completa. O build Android otimizado é uma etapa
de entrega separada, com seu próprio recibo abaixo.

O [APK otimizado para teste](evidence-explanation-viewer-20261019/optimized-apk-verification.json)
também passou, com aproximadamente 60,9 MB. Foi empacotado em uma cópia privada
que removeu somente a dependência de desenvolvimento `integration_test`, contornando
um erro do registrador gerado pelo SDK instalado para esse modo. As 28 fontes Dart
de `lib/` e a configuração pública foram verificadas como idênticas à fonte
`7acfca6`; nenhuma fonte rastreada foi alterada por esse empacotamento. O APK usa a
chave debug para instalação de teste, sem `android/key.properties`; não é um pacote
assinado para envio às lojas. A instalação/inicialização no emulador Android da
tarefa foi verificada visualmente na tela normal de login, sem instalação em
aparelho pessoal nem jornada autenticada de questões contra produção. O APK de
teste é entregue no caminho local ignorado
`nofluxo_estudos/build/releases/nofluxo-estudos-explanations-7acfca6-test.apk`.
O recibo debug anterior permanece separado e intacto.

A [integração no checkout canônico](evidence-explanation-viewer-20261019/canonical-integration.json)
preservou o trabalho não relacionado e passou 72 testes focados com analyzer limpo.
Esse gate de integração de fonte é separado dos 286 testes da cópia isolada, dos
recibos HTTP produtivos e da distribuição dos binários.

A publicação anterior de Cálculo 1 permanece documentada separadamente em
[CALCULO1-CURSO-PUBLICACAO.md](CALCULO1-CURSO-PUBLICACAO.md).

## Documento de fluxos e limite da KB compartilhada

O [guia principal de fluxos](guia-fluxos/README.md) foi atualizado com a gaveta,
etapas, conceitos, alternativas e capturas atuais. O PDF tem 46 páginas, sem
avisos de compilação; as páginas 15–17 e 46 passaram pela revisão visual final.
O pacote de fonte contém 83 entradas, incluindo os dois guias de autoria com
bytes conferidos. O [recibo do guia](guia-fluxos/verification.json) separa
compilação, capturas e revisão visual dos comprovantes da API.

A [verificação de integração](evidence-explanation-viewer-20261019/canonical-integration.json)
registra também um limite anterior à integração documental: `kb:check` no
checkout compartilhado encontrou 12 divergências de tamanho/hash em inventários
de quatro arquivos de outro trabalho (`backend/.env.example`,
`docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` e os dois planos de comentários e
exclusão de conta de 18/10/2026). Essas linhas e o ledger de planos foram
preservados. O check da cópia isolada com os metadados desta fatia é uma evidência
separada; não permite declarar que a KB inteira do checkout compartilhado passou.
