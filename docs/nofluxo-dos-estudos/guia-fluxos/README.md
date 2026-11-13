# Guia ilustrado dos fluxos implementados — NoFluxo dos Estudos

Edição 7, em português, de 19/10/2026. A abertura inclui contexto, proposta de acesso, expansão universitária e uso do histórico acadêmico. Depois dela, o guia separa a jornada do estudante da administração e autoria, que ficam ao final. Antes do painel administrativo, explica a criação de percursos, a obtenção de referências e o uso dos guias de IA. As capturas anteriores mantêm suas datas e origem local. Esta edição acrescenta seis capturas nativas locais do novo leitor de explicações em iOS e Android, com dados sintéticos e transporte simulado. Elas não comprovam distribuição nas lojas nem execução nativa contra produção.

- [PDF atualizado — 46 páginas](guia-fluxos-nofluxo-estudos.pdf)
- [Preview do novo leitor de explicações (página 16)](preview.png)
- [Fonte LaTeX editável](guia-fluxos-nofluxo-estudos.tex)
- [Pacote editável com imagens e vídeos](fonte-guia-fluxos-nofluxo-estudos.zip)
- [Navegação iOS](videos/navegacao-ios.mp4) (Android: [vídeo da edição 2](videos/navegacao-android.mp4))
- [Proveniência e recortes das imagens](screenshots.json)
- [Conferência do PDF e do app](verification.json)
- [Design de gamificação e percurso](../DESIGN-GAMIFICACAO-20261015.md)

## Organização desta edição

- **Páginas 1–6 — contexto, expansão e mapa**: origem da proposta, acesso e sustentabilidade, divulgação em Cálculo 1, expansão por universidades e histórico acadêmico, seguidos do índice por parte.
- **Páginas 7–35 — Parte I: jornada do estudante**: entrada, percurso, teoria, prática, explicações, revisões, offline, histórico, simulado e comentários. Design, navegação e movimento também ficam nesta parte, antes da administração.
- **Páginas 36–38 — preparação do conteúdo**: abertura da Parte II, antes dos fluxos operacionais. Explica programa/objetivos, referências, autoria pela IA, revisão e publicação.
- **Páginas 39–45 — Parte II: operações administrativas A01–A07**: painel, autoria, publicação, MCP, manutenção e acompanhamento.
- **Página 46 — estado e evidências**: disponibilidade e limites por ambiente.

Cabeçalhos persistentes identificam a parte; os marcadores do PDF e o mapa levam aos capítulos corretos. A moderação administrativa sai do relato da jornada do aluno e fica no painel.

## Novo leitor de explicações — páginas 15–17

A prática agora mantém a correção compacta e a ação **Ver explicação**. A resolução longa abre um painel inferior separado, com paginação no topo, setas anterior/próximo e retorno à mesma questão ao fechar. As páginas 16–17 mostram a resolução correta, a explicação de uma alternativa incorreta, um bloco de conceito no Android e o leitor iOS em tema escuro com texto 2×.

**Resolução** mostra o desenvolvimento correto. **Alternativas** permite consultar A–E; a correta utiliza a resolução e cada incorreta sua justificativa específica. A opção marcada é identificada. O painel guarda a posição por alternativa enquanto aberto e não envia outra resposta nem avança o questionário. As explicações também podem ser relidas no histórico, inclusive offline quando já armazenadas. Uma resposta pendente de sincronização não libera gabarito ou explicações; textos antigos sem refutação individual oferecem a resolução existente e indicam a ausência.

O formato de autoria é retrocompatível: uma linha isolada `---` separa passos; um bloco `:::concept Título` encerrado por `:::` destaca conceitos, preservando Markdown e TeX. Sem marcadores, o texto permanece em um passo. A escrita progressiva acontece depois da composição matemática; **Mostrar tudo neste passo** a conclui, e **Reduzir Movimento** apresenta o texto completo. A página 17 inclui um exemplo e os dois guias atualizados acompanham o ZIP em `referencias/`.

As imagens vêm de `explanation_viewer_preview_test.dart` em 19/10/2026, com fixture local sintética, nos simuladores iOS e Android. Os recibos registram todas as alternativas, uma única submissão, fechamento sem avançar, histórico, offline sem spoilers, tema escuro, texto 2× e zero erros matemáticos. A observação inicial de escrita mostrou 32 átomos ocultos no iOS; no Android o quadro inicial já não tinha átomos ocultos, embora o recurso estivesse habilitado. Não se transforma esse resultado em prova de animação inicial observada nos dois sistemas.

## Expansão e histórico acadêmico

A página 4 explica a divulgação em salas de Cálculo 1: apresentar teoria, questões explicadas e revisões do aplicativo, e mostrar o site do NoFluxo para histórico, fluxograma e planejamento. A expansão começa pela UnB como parceria pretendida; parceiros oferecem matérias gratuitas ao aluno, enquanto ofertas fora de parceria ou piloto seriam pagas. Em outras universidades, pilotos gratuitos podem demonstrar uso e fundamentar a negociação para que a instituição financie a continuidade gratuita aos estudantes. Não declara visitas realizadas, adoção observada ou acordos firmados.

A página 5 propõe um envio de histórico da universidade com duas finalidades explicadas antes da submissão: conferir instituição/vínculo para a oferta e aproveitar os dados acadêmicos na mesma conta do site. O estudante confere a extração antes de confirmar. Histórico antigo não comprova matrícula ativa por si só. O site já possui importação acadêmica; integrar elegibilidade e acesso aos Estudos é uma evolução proposta. O histórico de respostas de estudo é outro registro.

## Como a criação de conteúdo é explicada

**Concursos:** obter o edital no site oficial do órgão ou da banca; conferir cargo, área, edição e retificações; registrar URL e itens do programa. Provas identificadas calibram forma e dificuldade, sem substituir o escopo do edital.

**Universidade:** ementa/plano delimitam a disciplina; arquivos ou links fornecidos pelos estudantes — listas, provas, notas de aula, apostilas e bibliografia — orientam linguagem, estrutura e trabalho esperado. O exemplo Cálculo 1 diferencia referência de estilo de autorização para inserir conteúdo de uma unidade futura.

**IA guiada:** a explicação foi confrontada com o [guia geral de autoria](../GUIA-AUTORIA-QUESTOES.md) e o [perfil de matemática universitária](../GUIA-AUTORIA-MATEMATICA.md). Mostra planejamento de cobertura, exercício e resolução, critérios diferentes por perfil, revisão cega, conferência com chave e publicação vinculada à versão. Resolução para o aluno e refutações de distratores são obrigatórias. Os dois guias também acompanham o ZIP em `referencias/`.

O relato não apresenta upload de materiais no app, geração autônoma ou nova administração produtiva como implementados. O contexto da edição 4 foi preservado e a proposta de acesso foi refinada conforme a orientação do mantenedor; o [registro produtivo da expansão de Cálculo 1](../CALCULO1-CURSO-PUBLICACAO.md) continua sendo a referência da disponibilidade real.

## Origem das capturas preservadas

As telas vêm das jornadas nativas (`journey_test`, `community_journey_test`, `motion_journey_test`) com o coordenador de captura, mais `integration_test/guide_capture_test.dart` para telas que as jornadas não alcançam (percurso da unidade, painel de detalhes, conclusão, ofensiva, revisões, histórico e login em tema escuro/texto ampliado). Esse teste usa um helper local de screenshot em 127.0.0.1:58432 e não faz parte da suíte regular.

**Histórico Android preservado:** nas edições 3–6, a recaptura geral ficou incompleta porque o emulador travou. A imagem do conceito da edição 7 é uma nova captura Android e aparece na página 17. As imagens e o vídeo Android antigos continuam na pasta com sua proveniência, sem afirmar recaptura dos demais fluxos.

## Compilação

Requer XeLaTeX com TeX Gyre Heros, Latin Modern Mono, babel/brazil, graphicx, tcolorbox e TikZ. A fonte usa imagens locais; não precisa de shell escape nem rede. Na pasta do guia:

```sh
mkdir -p /tmp/nofluxo-guia-latex
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error -output-directory=/tmp/nofluxo-guia-latex guia-fluxos-nofluxo-estudos.tex
xelatex -no-shell-escape -interaction=nonstopmode -halt-on-error -output-directory=/tmp/nofluxo-guia-latex guia-fluxos-nofluxo-estudos.tex
cp /tmp/nofluxo-guia-latex/guia-fluxos-nofluxo-estudos.pdf .
```

Duas passagens resolvem referências e números de página. Auxiliares ficam fora do repositório. O editor embutido compila fonte standalone; este projeto tem imagens adicionais, por isso o PDF exportado usa XeLaTeX local.

## Conferência e limites

PDF A4 de 46 páginas, com 53 imagens referenciadas. A compilação final usa duas passagens de XeLaTeX; contagens de avisos e inspeção visual ficam em `verification.json`. As páginas alteradas são renderizadas e revistas em tamanho ampliado; folhas de contato cobrem o conjunto. Os marcadores, o mapa e os cabeçalhos mantêm a separação estudante/administração.

A abertura de contexto, a estratégia comercial e o histórico acadêmico foram preservados por comparação dos capítulos. Esta revisão modifica o mapa, a prática, os dois novos capítulos do leitor, a referência ao formato na autoria por IA e o estado final. O ZIP foi reconstruído com os guias atuais, imagens, vídeos e metadados; não contém chaves, credenciais ou arquivos privados do ambiente de testes.

A verificação da interface inclui 47 testes focados (parser, leitor, escrita e sessão) e uma execução separada de 39 testes de revisão/leitor; essas contagens se sobrepõem e não devem ser somadas. A análise dos arquivos revisados não encontrou problemas. As jornadas nativas de explicações passaram em iOS e Android, com dados locais sintéticos. As capturas não demonstram desempenho físico, adoção, instalação nas lojas ou execução nativa contra a API produtiva. O curso completo publicado e o rollout da API possuem comprovantes próprios. A API já entrega as explicações por alternativa após o aceite; a interface exige o build atualizado do aplicativo. A verificação de entrega produtiva dos alertas Telegram continua separada; o processo de autoria continua sujeito a revisão independente.

O vídeo iOS começa depois do login para não mostrar o e-mail da conta sintética. A validação Claude/API do acervo CGU continua pendente; a publicação do curso completo de Cálculo 1 está no registro próprio. O novo formato permite autoria por passos, sem declarar que as 1.020 questões existentes já foram reescritas com marcadores.
