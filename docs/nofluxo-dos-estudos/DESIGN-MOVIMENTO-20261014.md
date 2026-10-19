# Segunda revisão visual e movimento — 14/10/2026

Escopo: `feat/nofluxo-dos-estudos`, Flutter, Supabase local e os simuladores desta tarefa. O commit `eaae28460` foi enviado primeiro, preservando a implementação, o banco de desenvolvimento e o guia PDF. A solicitação seguinte autorizou reduzir redundâncias, modernizar a composição e adicionar movimento, mantendo o design system do website. Esta revisão desenvolve DEC-STUDY-012; não muda critérios de aprendizagem, conteúdo publicado, schema ou orçamento de validação.

## Pesquisa e composição

Uso efetivo das skills `appllama-app-design-skill`, `appllama-usage` e da adaptação `flutter-app-design`. Dois recortes de pesquisa, por nome e por linguagem visual, produziram 60 telas únicas; as imagens foram baixadas e examinadas em cinco pranchas locais. Três detalhes adicionais ajudaram a conferir os padrões selecionados. Sem boards pessoais disponíveis. 12 créditos nesta rodada; saldo conferido 1.466. As referências são estudadas em armazenamento privado; screenshots de terceiros e URLs temporárias não são redistribuídos neste repositório.

| Referência | Screen ref | Padrão estudado |
|---|---|---|
| Knowt: AI Flashcards & Notes — Study Material Detail | `6463744184/oth_dxn04` | Hierarquia do material e ação principal sem instruções repetidas |
| EF Hello Speak: Learn English — My Courses | `1324622665/oth_91j71` | Cartões de percurso com presença visual e CTA claro |
| Lingvist: Learn Languages Fast — My Progress | `969093402/oth_ovh78` | Progresso compacto e organização por grupos |
| Quizlet: More than Flashcards — Exam Prep Home | `546473125/oth_c8c3j` | Metadados concisos de treino e preparação |
| AlgoApp - Flashcards — Study Plan Detail | `689185915/oth_b2b8w` | Árvore modular e relação entre percurso e conteúdos |
| Du Chinese: Read&Learn Chinese — Reading Progress | `1052961520/oth_s4ee5` | Separação entre métricas e estados de aprendizado |


Aplicações dos padrões, sem copiar telas:

- Catálogo com cartões de percurso destacados, título legível, CTA único e uma marca vetorial própria baseada em uma árvore/caminho. A ilustração é decorativa, não uma métrica de progresso.
- Cabeçalho iOS grande que cede lugar ao compacto ao rolar: `alwaysShowMiddle:false` corrige a apresentação simultânea de títulos. Detalhes de percurso/tópico usam barra compacta e apenas um título de conteúdo.
- Remoção de parágrafos repetidos, chamadas equivalentes e do escopo técnico do contrato editorial na tela do estudante. As contagens de questões/teorias vêm do download autorizado; o contrato continua acessível ao MCP/editorial.
- O nó raiz que apenas repete o nome do percurso recebe a ação Ver programa quando for o único wrapper sem contrato de tópico. A identidade, a chave da linha e as relações da árvore não mudam. A comparação de rótulos serve só à apresentação; não declara equivalência pedagógica.
- Progresso destaca conteúdos aprendidos e mostra domínio/leitura como métricas separadas. Badges substituem parágrafos de estados; acertos recentes usam tentativas válidas e não inventam uma janela preenchida quando ainda faltam respostas.
- A regra 80%/10 tentativas permanece no diálogo de informação. Progresso aberto após conclusão oferece Voltar para estudar, sem reabrir o fluxo concluído.
- Login com marca própria e ação de largura consistente. Informações de telemetria aparecem em uma seção expansível da conta; ela não desliga analytics. Histórico vazio tem orientação específica.
- Acerto recebe Acertou e gabarito explícito. Erro confirmado usa o papel semântico de erro na alternativa selecionada. Nenhum resultado ou cor de erro é inferido antes do ACK. Prática e simulado usam a mesma chamada O que eu errei?.

## Movimento e navegação

`PageTransitionsTheme` explicita Cupertino no iOS e predictive back no Android; páginas usam `MaterialPage` e mantêm o gesto nativo. O simulado é uma tarefa modal de tela inteira, assim como a sessão de prática; sair não pausa o prazo do servidor. As abas continuam pares, preservam suas pilhas e não deslizam horizontalmente entre si.

O cartão responde ao toque com escala curta e impede duas aberturas enquanto a navegação está em andamento. Após retornar, volta a aceitar interação. A troca de questão usa fade de 220 ms, saída de 150 ms, com a árvore de saída sem ponteiros nem semântica. Assim, um toque tardio não responde ao slot seguinte. O indicador de progresso interpola somente o valor efetivo. Em Reduce Motion, os movimentos próprios ficam instantâneos; gestos/transições de navegação seguem a plataforma.

Não se anima texto em leitura nem se cria confete, XP, energia, ranking ou recompensa fictícia. Não há cores literais novas nos widgets: os papéis vêm de `ColorScheme`, alimentado pelos 20 tokens web; o papel semântico de erro permanece distinto do acento de marca. Escala de formas: 24 no cartão de percurso, 16 nos painéis/ações, 12 nos campos e 8 nos badges.

## Verificação

77 testes Flutter passaram, analyzer sem issues; 34 regressões do captor e 3 verificações de paridade de tokens passaram. As seis jornadas finais abaixo passaram com o nome da entrada conferido no log. Os tempos são de teste debug, não latência de usuário ou benchmark.

| Jornada | Run aceito | Tempo do teste |
|---|---|---|
| ios-learning | `learning-r5` | 01:52 |
| android-learning | `learning-r2` | 01:36 |
| ios-exam | `full-r2` | 00:24 |
| android-exam | `full-r2` | 00:30 |
| ios-navigation | `motion-r5` | 00:11 |
| android-navigation | `motion-r6` | 00:14 |


Regressões úteis desta mudança: toque no conteúdo que está saindo, Reduce Motion com interação imediata, abertura única do percurso, conteúdo longo em 320 px/200% nos dois temas e retorno ao catálogo a partir do progresso de conclusão. Testes existentes passaram a localizar contexto e feedback por estrutura/chaves, evitando depender de frases removidas. O teste de continuação verifica a ausência do botão real de conclusão, mantendo seu propósito mesmo quando o texto muda.

As jornadas usam contas sintéticas confirmadas no Auth local. Para revisão, o setup prepara uma tentativa incorreta por meio da API normal em outro tópico que não fica aprendido; o tempo real durante build/jornada deixa o cartão vencer. Não edita clocks, cards ou regras FSRS para forçar resultado. O helper confere o nome do teste efetivamente executado antes de aceitar sucesso; o iOS tem build explícito do target e encerramento do app anterior antes de dirigir o binário.

Execuções descartadas/superadas:

- Learning iOS r1 ainda procurava a frase antiga de apresentação; o seletor foi substituído pela presença do cartão carregado.
- Learning iOS r2 pressupunha cartões antigos em uma conta nova; o prewarm pela API removeu essa dependência de estado anterior.
- Motion iOS r1 executou a jornada de comunidade anterior; não comprova gesto/teclado. Foi descartada e repetida com rebuild/checagem da entrada.
- Motion Android r1 tinha um argumento de teste incompatível; a interação usa `timedDragFrom`.
- Motion Android r2 encontrou timeout de adb antes de iniciar o teste; a execução foi repetida depois de conferir o dispositivo.
- Motion Android r5 percorreu as etapas de UI, mas o encerramento da captura retornou 503; não foi aceito. A repetição r6 passou com captura finalizada e entrada runtime conferida.
- O AVD inicial estava sem o skin configurado. Foi iniciado com framebuffer 1440×3120, primeiro com RAM de 2 GB e depois com a RAM padrão do AVD ao reiniciar apenas o processo desta tarefa, sem editar o AVD ou salvar snapshot. Isso não é medição de performance física.

## Evidências e limites

[Preview](evidence-motion-20261014/preview.png), [antes/depois](evidence-motion-20261014/before-after.png), [gravação de navegação iOS](evidence-motion-20261014/ios-navigation.mp4), [Android](evidence-motion-20261014/android-navigation.mp4) e [ledger](evidence-motion-20261014/evidence.json). O vídeo de navegação vai de login/teclado à saída e termina antes do teardown; a prática e o simulado têm seus registros próprios. As pranchas de movimento e a auditoria dos builds normais estão no mesmo diretório.

As capturas representam dados e contas sintéticos locais. Revisão visual/movimento em simulador debug não prova 60 fps, desempenho de aparelho físico, aprovação nas lojas, deploy ou adoção. Reduce Motion foi exercitado nos testes de widget; não é uma alegação de inspeção dos ajustes de acessibilidade de ambos os sistemas.

O comando `npm --prefix frontend run check:boundaries` foi tentado antes do primeiro commit, mas o script não existe neste checkout. Esta rodada não muda o cliente web nem introduz Functions/Realtime; isso não substitui o guard documental solicitado no AGENTS do checkout principal. O guide PDF anterior é um snapshot de `eaae28460`; as imagens desta revisão documentam a interface subsequente.

Claude API continua pendente por solicitação do mantenedor; não houve chamada Voyage/Gemini/Claude, publicação de material, migration, operação hosted, merge ou deploy nesta revisão. A API local existente permanece disponível para os builds normais.


A gravação inicia em login, catálogo ou árvore conforme a entrada. Uma nova regressão protege o início precoce e impede reiniciar o recorder entre catálogo e árvore. O teste de movimento encerra pelo evento de limpeza esperado antes de desmontar o app. Os casos de abort/stall/erro de limpeza do recorder mantêm sua verificação de PID/birthtime e timers próprios.


Conferência final: as 58 capturas próprias foram revisadas em quatro pranchas, além do preview, antes/depois e das duas gravações de navegação amostradas a cada 250 ms. Os campos de login têm foco na captura iOS; o teclado de software está visível no Android. O simulador iOS estava com teclado físico habilitado, portanto esta captura não comprova sobreposição do teclado iOS.

Os dois builds normais `lib/main.dart`, sem defines QA, foram compilados e reinstalados. A auditoria de 54 valores privados conhecidos encontrou zero correspondências em 98 arquivos iOS e 559 entradas descompactadas do APK. A lista temporária de senhas QA foi removida. [Auditoria dos builds](evidence-motion-20261014/normal-build-audit.json). Analyzer final sem issues.


KB: 26 testes passaram, inventário atualizado e snapshot renovado após revisão dos owners/consumidores. Diff do snapshot limitado aos arquivos desta revisão, sem remoções.

### Reproduzir o botão de voltar Android

`motion_journey_test.dart` usa o captor local em 58431 e, no Android, um endpoint privado em 58432 para pressionar o botão do sistema via adb. O helper usado na execução ficou fora do Git junto com os defines de contas sintéticas. Para reproduzir sua parte de entrada, salve e execute este código localmente; a API não aceita comandos arbitrários, usa somente o emulador 5554 e deve ser encerrada após o teste. O driver usa o arquivo privado de defines no mesmo formato dos demais testes de integração; não incluí-lo no Git.

```python
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import subprocess

class BackHandler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        if self.path != "/back" or int(self.headers.get("Content-Length", "0")) > 16:
            self.send_response(400)
            self.end_headers()
            return
        self.rfile.read(int(self.headers.get("Content-Length", "0")))
        subprocess.run([
            "/opt/homebrew/share/android-commandlinetools/platform-tools/adb",
            "-s", "emulator-5554", "shell", "input", "keyevent", "4"
        ], check=True, timeout=10, stdout=subprocess.DEVNULL)
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"{}")

ThreadingHTTPServer(("127.0.0.1", 58432), BackHandler).serve_forever()
```

Faça o reverse de 58432 para o mesmo emulador, além dos ports 58421/Auth, 58430/API e 58431/capture usados na jornada. O driver iOS não usa esse endpoint; o gesto é enviado pelo próprio tester. Os logs aceitos conferem a entrada efetivamente executada.
