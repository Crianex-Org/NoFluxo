# Concursos: catálogo e estatísticas por tópico

DEC-STUDY-030, pedido de 04/11/2026. Implementação local; publicação do novo
backend/schema e distribuição do novo app ainda pendentes. A correção isolada do
nome de Perito foi aplicada e conferida no banco produtivo.

## Catálogo

O nome apresentado passa a **Perito Criminal · Física e Química**. A descrição
de origem continua indicando provas da PCPE/PF; o título original dos documentos,
as revisões de conteúdo e os heads publicados são preservados.

CGU não foi removida: o preflight encontrou a release de prévia habilitada com
4.096 itens. A imagem servida `e960c05c…`, commit `7620e3a5…`, não contém
`previewObjectsPresent` nem a opção `maintainerPreviews` nos módulos compilados.
O health omite `maintainer_preview`. O código já preservava essa opção e seus
testes; é uma regressão do artefato servido. `verificar_rollout.py` agora exige
as capacidades `study`, `telemetry` e `maintainer_preview` para Studies API, além
do SHA esperado. A prévia mantém seu aviso e sua validação pendente.

## Fonte e unidade de contagem

Migration `202610120035_study_past_exam_occurrence.sql`:

| Registro | Responsabilidade |
| --- | --- |
| `past_exam_papers` | Identidade da prova, órgão, especialidade, ano, banca e revisão da fonte oficial. |
| `past_exam_questions` | Questão original, número, fonte/localizador e anulação; unicidade por prova. |
| `past_exam_topic_mappings` | Tópico versionado, revisão publicada e hash da evidência. |
| `concurso_exam_corpora` | Base por release do concurso, relação com o alvo, cobertura e total esperado quando conhecido. |

Relações `same_concurso` e `related_concurso` são explícitas, não inferidas do
título. O percurso atual de Perito usa **relacionadas**, sem apresentar PCPE/PF
como provas da PCDF. As duas bases nunca se misturam no denominador. Novas
releases exigem vínculo explícito; não se transportam estatísticas entre
contratos de tópicos diferentes silenciosamente.

Numerador: questões originais distintas que avaliam o tópico ou algum tópico
descendente da unidade. Denominador: questões distintas, não anuladas, já
mapeadas em tópicos da release naquela base. Unidades somam por união de IDs,
não por soma dos filhos. Uma questão pode avaliar vários tópicos; os percentuais
dos tópicos não precisam somar 100%. Colocações duplicadas, novas revisões e
respostas de estudantes não multiplicam a ocorrência histórica.

O importador `prepare_past_exam_occurrence.py` deriva a origem de transcrições
publicadas e emite ROLLBACK por padrão. No ensaio: **182 questões, 253 mapeamentos,
três provas**, cobertura parcial. Gabaritos, explicações e adoções não são
alterados. Questões geradas da CGU não são convertidas em ocorrências de prova.
Ausência de uma base é exibida como ausência de dados, nunca como 0% observado.

## Gaveta e ordenação

Segurar uma unidade/tópico abre a gaveta. Na prática, diagnóstico e revisão, o
botão de gráfico da questão resolve seus tópicos pelo item adotado no servidor.

- **No app:** respostas de todos os estudantes naquele percurso, em versões
  atualmente adotadas e tópicos selecionados, nos últimos 90 dias. Inclui
  prática, diagnóstico e revisão; não inclui simulados. Cada slot aceito entra
  uma vez no total da seleção. Os blocos por tópico podem se sobrepor.
- **Nas provas:** somente em concursos. Total da seleção, cada tópico, todas as
  provas ou uma prova específica, com indicação da base relacionada/parcial.
  A frequência observada não é probabilidade de cobrança futura.

Os nomes curtos das abas foram pedidos explicitamente pelo mantenedor.
O conteúdo da gaveta rola com o controller da sheet e mantém área segura no
rodapé. Estatísticas são buscadas ao abrir, sem reutilizar silenciosamente um
agregado offline antigo. Há estados de carregamento, falha/repetição, amostra
insuficiente e ausência de provas.

A ordem pode ser programa ou maior ocorrência. Só irmãos são reordenados;
unidades continuam com seus tópicos. Empates mantêm posição/ID determinísticos,
pré-requisitos não viram bloqueios e o currículo não é reescrito. A preferência
fica por conta e por percurso. Com a base visível, o salto automático para a
sugestão não esconde o seletor de ordem ao abrir a tela.

## Privacidade e rollout

As tabelas históricas têm RLS, leitura restrita ao backend e registros imutáveis.
A única travessia do RLS de respostas é a função
`topic_usage_statistics(uuid,uuid,uuid[])`, SECURITY DEFINER, search_path vazio,
escopo de head/tópicos atual e execução restrita a `study_learner`. Nenhuma
identidade ou resposta individual é retornada. Cada bloco exige ao menos cinco
pessoas e vinte respostas; abaixo disso, contagens e acertos ficam nulos.
Não foi concedida leitura ampla de dados pessoais ao backend.

**Ordem operacional obrigatória:** publicar primeiro a API com a allowlist de
15 funções e o reparo CGU; depois aplicar a migration 0035 pelo bundle guardado;
em seguida executar o backfill da release exata e verificar catálogo/estatísticas
autenticados. A função nova concedida antes da API nova faria a verificação de
EXECUTEs da imagem antiga recusar o runtime. Nada de conceder permissões extras
para contornar essa verificação. A UI nova precisa de um novo binário móvel.

## Evidências e limites

Ensaios reais usam apenas `study_scratch_occurrence20261104_v2`, com contas
sintéticas. A cadeia SQL completa foi aplicada em schema privado e revertida.
O ensaio da API verificou amostra insuficiente, 50 respostas de cinco usuários,
união de tópicos, escopo inválido e RLS por leitura independente. Outros checks
recusam alteração de origem, evidência falsa e cobertura completa sem prova.

Referências visuais: 20 telas Appllama de cursos e progresso, incluindo Kahoot,
Lingvist, Bunpo e Knowt; composição mantém tema, cartões e navegação existentes.
Capturas/filme nativos e logs ficam no pacote local
`output/concurso-occurrence-20261104/`; suas amostras visuais são sintéticas.
Simuladores verificam renderização e interação, não FPS em aparelho físico.

O build da imagem foi concluído localmente, sem publicação. O fluxo que enviaria
fonte ao build host foi recusado pela revisão automática de aprovação por risco
de saída de código. Nenhuma transferência, push de imagem ou rollout dessa
tentativa ocorreu. Publicação API/schema permanece pendente de aprovação
específica; o nome isolado já aplicado não equivale ao rollout da funcionalidade.
Nenhum provedor pago de IA foi chamado nesta entrega.


## Gráficos interativos — complemento de 04/11/2026

Pedido adicional do mantenedor: gráficos que ajudem a comparar os tópicos. A
camada Flutter reutiliza o mesmo payload; não há nova consulta, migration,
permissão ou taxa de provedor. As abas continuam **No app** e **Nas provas**.

- No app: anel de acertos/erros da seleção e ranking de taxa de erros por tópico,
  com amostra exata ao tocar. Estatísticas suprimidas continuam sem gráfico.
- Nas provas: barras por prova, ranking de ocorrência dos tópicos e mapa de calor
  tópico × prova. Cada coluna usa seu próprio total de questões mapeadas. Tocar
  numa barra/célula aplica o mesmo filtro de prova do seletor existente.
- Frequência × dificuldade: ocorrência da prova/base selecionada no eixo X e
  taxa de erros coletiva dos últimos 90 dias no eixo Y. Cada ponto é um tópico;
  ponto e legenda são selecionáveis. Só aparece com pelo menos dois tópicos que
  tenham amostra suficiente nos dois conjuntos. Não mede o usuário individual,
  não cria pontuação de prioridade e não prevê a próxima prova.

Comparações mostram no máximo oito tópicos por gráfico e identificam esse
recorte; os detalhes completos continuam disponíveis. Zero confirmado e dado
indisponível têm apresentação diferente. Gráficos usam escala de 0–100 e o tema
existente, números e controles sem depender apenas de cor. Nenhuma série temporal
foi inventada: a API atual não fornece histórico agregado por período.

Os testes verificam normalização por prova, ausência de amostra versus zero,
supressão de dados, seleção e ausência de overflow a 320pt/200% em ambos os temas.
Capturas e jornadas nativas usam amostras sintéticas em
`output/concurso-graphs-20261104/`. São provas locais de renderização/interação,
sem publicação nem renovação dos resultados de produção acima.
