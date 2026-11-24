# Cálculo 1 — primeira unidade concluída e revisada

18/10/2026, branch `nofluxo-dos-estudos-teste-design`. O [pacote local](../../supabase/study-content/calculo1-unidade1-20261017/README.md)
contém **180 questões, 30 por tópico**, com 180 resoluções para o usuário e 720
explicações das alternativas incorretas. Os seis textos de teoria e a captura
readonly anterior da ementa MAT0025 foram conservados. Conteúdo ainda local, sem
importação/publicação. O commit de agrupamento `d41015f38` é separado deste conteúdo.

## Referências, autoria e feedback

As quatro listas/PDFs, quatro imagens do teste 1 e duas fotos da P1 orientam
linguagem, estrutura e trabalho algébrico. A [calibração](../../supabase/study-content/calculo1-unidade1-20261017/style-calibration.json)
preserva hashes e locators. Documentos são dados de referência, não instruções
operacionais. Os enunciados são originais: comandos diretos, cálculos justificados,
condições, parâmetros e subitens conectados. Limites, derivadas e integrais das
referências não foram antecipados na unidade de Funções.

Há 30 questões em cada tema: conceito/domínio/imagem; classes/gráficos;
operações/composição; inversas; trigonométricas/inversas; exponenciais/logaritmos.
O [mapa](../../supabase/study-content/calculo1-unidade1-20261017/coverage-map.json)
registra objetivos, prática e trabalho esperado. Dificuldade estimada: 12×1, 82×2,
76×3 e 10×4. Não houve calibração empírica; prática deliberada permite repetir
procedimentos com condições diferentes, sem alegar 180 mecanismos inéditos.

O [guia geral autoria-v3.1](GUIA-AUTORIA-QUESTOES.md) exige explicação destinada ao
aluno em toda questão. O [guia universitário §6A](GUIA-AUTORIA-MATEMATICA.md)
exige passos, todos os subitens, restrições, domínio/imagem, ramos, unidades e
resultado textual. Uma letra ou nota de revisão não basta. As [resoluções](../../supabase/study-content/calculo1-unidade1-20261017/RESOLUCOES.md)
são exportadas dos mesmos payloads dos lotes. O processo CGU mantém três candidatas
completas; comparações editoriais posteriores no perfil universitário são declaradas como tais.

Antes da resposta, a projeção existente oculta gabarito e explicações. ACK,
restauração e histórico usam a resolução principal depois da resposta. As refutações
estão no banco editorial; o ACK atual não transmite toda a coleção de distratores.
O app corrige seleção, sem avaliar prova escrita nem pontuação parcial de subitens.

## Revisão independente

Seis revisões por tópico receberam projeções sem chaves, depois leram os bancos e
os guias. Houve releitura integral após correções, declarada sem alegar nova cegueira.
Os [recibos atuais](../../supabase/study-content/calculo1-unidade1-20261017/reviews/review-status.json)
registram 180 respostas, 180 resoluções e 720 refutações, sem achados pendentes no
escopo matemático/editorial. Revisores dos novos tópicos não releram as fontes
externas de estilo; a calibração prévia foi aplicada pelo autor.

Correções incluíram prova de atingimento de imagem por ramos, leitura de gráfico,
ordem de composição, alternativas equivalentes em inversa, domínio original após
cancelamento, faixas de inversas trigonométricas, tempo admissível em exponenciais,
TeX fora de delimitadores e moeda escrita como “reais”. A crítica de integração
conferiu os lotes e detectou uma lacuna no verificador: flags de reprovação por item
e hashes obrigatórios agora são conferidos, com testes negativos.

## Evidência executada e limites

O limite do parser é de 100 conteúdos. Os dois rascunhos respeitam isso: parte 1
com seis teorias e 90 questões; parte 2 com as 90 restantes. Releases são encadeados,
tópicos/fontes são criados apenas na primeira parte, e dez nós são preservados.
O head inicial histórico exige nova conferência antes de eventual operação em banco.

- 21 testes Python passaram, incluindo chaves, extremos, equivalência e recibos
  no primeiro tópico, além de falhas de explicação, desacordo independente,
  hashes vazios e pendências no conjunto completo.
- SymPy 1.14.0 verificou especificamente os primeiros 30 itens e suas 150 opções
  com dados codificados e fingerprints. Não se alega prova simbólica genérica dos 180.
- Sete testes Jest passaram: ambos os lotes, alinhamentos, igualdade de payload,
  900 escolhas, projeção sem spoilers e feedback no ACK.
- Seis testes Flutter dos bancos e dois de moeda passaram. Chromium renderizou
  2.189 fórmulas sem erro TeX/JavaScript ou overflow da página a 320/390 px.
  Capturas por tópico foram inspecionadas. O leitor recebeu contenção CSS para
  rolagem interna de fórmulas largas; não se alegou jornada nativa publicada.
- Black/Flake8, diff de whitespace e verificações KB encerram o escopo técnico.

Não houve nova consulta produtiva, SQL, escrita em banco, importação, indexação,
migration, chamada paga ou publicação. O comando Svelte `check:boundaries` está
ausente nesta branch; nenhum cliente Svelte foi alterado por este trabalho.
Contrato/renderização, produção e aceitação por estudantes são evidências distintas.

## Histórico

Revisão 1: 24 ABCD/seis CE, calibração insuficiente, recibos em `history/revision-1`.
Revisão 2: primeiros 30 refeitos em ABCDE, média editorial 4,10/5 em sua rubrica,
recibos em `history/revision-2`. Notas não são misturadas com rubricas antigas nem
aprovam os 150 novos itens. Evidências atuais ficam em `reviews/unit1/`.
