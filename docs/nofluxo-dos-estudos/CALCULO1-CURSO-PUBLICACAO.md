# Cálculo 1 — publicação da expansão do curso

Implementação preparada em 19/10/2026. A autorização do mantenedor abrange autoria,
revisão e publicação após aprovação das revisões, com teto de US$50 para Anthropic.
A execução produtiva foi concluída e verificada em 19/10/2026; os recibos de aplicação, deploy, publicação, HTTP, jornadas nativas e limpeza estão em `production/live-acceptance/` no pacote. O procedimento e os ensaios históricos abaixo permanecem separados desses comprovantes.

## Escopo e preservação

A primeira unidade publicada contém 180 questões e seis textos de teoria, na release
`9870b071-bec0-5841-bfab-74d73d23988b` da matéria
`44815c19-4568-5fee-93fb-29c85b9129d7`. A expansão acrescenta 28 tópicos,
840 questões e 28 teorias. O curso resultante contém 34 tópicos, 1.020 questões e
34 teorias; inclui quatro tópicos de preparação opcional antes de Funções.

O pacote `supabase/study-content/calculo1-curso-20261019/` conserva os 186 itens
originais como herança da release anterior. Não reinsere nem substitui seus IDs,
revisões, payloads ou placements. Nós, pré-requisitos e vínculos originais são
preservados. A posição do agrupador de Funções passa a suceder a preparação.
O publicador não altera tabelas de respostas, cartões, sessões ou progresso.

`subject.context` é compartilhado entre releases. A expansão faz merge de
`published_scope='full-course'` e `optional_preparation`, preservando todas as
outras chaves. O selo original inclui o contexto antigo; por isso a migration
0028 conserva esse contexto em um registro imutável e reconstrói a mesma prova
original. A prova do curso completo também exige a integridade dos itens herdados.
Alterações posteriores em conteúdo, adoções, referências ou mapeamento invalidam
as provas aplicáveis. Isso não concede elegibilidade por conhecimento presumido:
a opção e o diagnóstico de preparação pertencem ao fluxo do aluno.

## Evidências e gate independente

A migration `202610120028_study_university_course.sql` é aditiva. Não edita a
0025, não amplia o selo original de seis tópicos e não altera o gate CGU.
A role de execução continua com as mesmas cinco funções permitidas; não recebe
acesso a tabelas de revisão nem às novas funções de publicação.

Antes de abrir a conexão de banco, o publicador executa
`verify_calculo1_course.py` sem `--draft`. O verificador exige as revisões cegas e
finais e sua vinculação às respostas reais do provedor. O SQL acrescenta checagens
independentes de evidências para cada novo item:

- banco normalizado e payload do tópico original, com 30 questões;
- projeção cega exata, seu SHA256 e a resposta independente única;
- revisão final ligada ao SHA256 do tópico bruto e da revisão cega, sem pendências;
- resolução para o aluno, distratores e teoria aprovados;
- releitura final do pacote com 31 itens, hashes de conteúdo, fontes e mapeamento;
- coincidência entre o mapeamento efetivamente criado, contexto, placements e a
  fotografia revisada em `production/review-packets/<tópico>.packet.json`.

As revisões finais dessa fotografia devem ser salvas como
`production/review-packets/<tópico>.review.json`, com `profile` igual a
`universidade-matematica-v1`, `stage` igual a `production-mapping-final-reread`,
`packet_sha256`, `unresolved: []` e 31 entradas únicas em `items`.
Cada entrada exige `revision_id`, `review_hash`, `decision: "pass"`,
`issues: []`, `mapping_ok: true`, `explanation_ok: true` e, para questões,
`distractors_ok: true`. São resultados de revisão efetiva, nunca flags preenchidas
pelo publicador. O formato não declara campanha CGU nem substitui a revisão cega.

Os comprovantes usam `university_review`, com `semantic_status='not_run'`,
conforme o contrato universitário existente. As evidências documentam os revisores
e ferramentas realmente utilizados; o modo não declara validação CGU.

## Preparação e execução

Compile o backend (`npm --prefix backend run build`) e monte o pacote com o
assembler. Os nove manifests limitados a cem itens são transporte editorial;
o publicador os verifica e produz uma única nova release, sucessora da primeira
unidade. Não publica oito etapas incompletas no catálogo.

Use `course-composition.json.release_id` e confira sua igualdade com
`question-banks.index.json.final_release_id` para a identidade efetiva do curso.
O campo `release_id` do blueprint conserva um valor do planejamento e não é o
alvo operacional. Os IDs da montagem dependem do conteúdo e das referências
normalizadas; mudanças nessas entradas exigem remontagem, nova preparação e
revisão dos pacotes afetados. Listas/provas fornecidas são `author_reference`, e
as duas referências Stewart são `textbook`; essa classificação de fonte não
transforma uma lista de exercícios em livro didático.

Use uma conexão em variável de ambiente `CALCULO_DATABASE_URL`, sem imprimir seu
valor ou gravá-lo no Git. Os únicos destinos aceitos são o projeto de produção
específico via session pooler na porta 5432, com CA verificada, ou
`127.0.0.1:{58422,58443}/study_scratch_calculo_course`. Produção exige também
`CALCULO_PRODUCTION=true`; nenhum segredo é carregado automaticamente de arquivos.
A migration deve entrar pelo bundle guardado da cadeia, depois da revisão e do
ensaio local; não aplicar SQL avulso em produção.

1. `node scripts/studies/publish_calculo1_course.cjs prepare` cria a fotografia
   real de banco e **sempre faz rollback**, inclusive da atualização de contexto.
2. Revisores independentes leem os 28 pacotes e produzem os relatórios finais
   ligados aos hashes. Mudanças na fonte ou mapeamento exigem nova preparação e
   revisão dos pacotes alterados.
3. `node scripts/studies/publish_calculo1_course.cjs dry-run` executa o gate
   completo, todos os comprovantes, publicações, adoções, selo e troca de head,
   e **faz rollback**. Os pacotes devem permanecer idênticos aos revisados.
4. Depois de passar no ensaio e nas verificações reais da aplicação,
   `node scripts/studies/publish_calculo1_course.cjs publish` repete as mesmas
   validações e faz um único commit atômico. O head esperado fica bloqueado até
   a troca; qualquer conflito ou divergência reverte toda a transação.
5. Repetição aceita somente o mesmo bundle, a mesma head e um selo ainda válido,
   retornando `already_published` sem reimportar. Se houver qualquer diferença,
   interrompe a execução para investigar.

## Ensaios locais e limites da evidência

`node --test scripts/studies/test_calculo1_course_publication.cjs` verifica a
allowlist de destinos sem banco. Com `CALCULO_SQL_TEST=true`, o mesmo teste exige
PostgreSQL 15.8 no scratch 58443, a cadeia completa e a primeira unidade já
publicada. Os dados sintéticos de teste são explicitamente rotulados e toda
mutação de evidência acontece em rollback. Esse teste comprova os controles,
sem afirmar a correção matemática dos exercícios.

`node scripts/studies/check_calculo1_course_runtime.cjs seed` cria dois usuários
locais e uma resposta/sessão na release antiga, antes da expansão. Após publicar
somente no scratch, `... verify` verifica todos os 34 downloads, ausência de
spoilers, sessões por tópico, diagnósticos nos quatro tópicos opcionais,
340 respostas com resolução exata e repetição idempotente, isolamento entre
usuários e continuidade da resposta/sessão original. O teste remove somente os
seus dois usuários locais e confirma a validade de ambas as releases.
A fotografia intermediária fica privada em `/private/tmp`.

A implementação do gate foi revisada por subagente independente. O primeiro
ensaio da cadeia e dos 20 testes de destino/SQL passou em PostgreSQL 15.8, incluindo
uma expansão sintética de 868 itens, selo completo, herança e rejeição de drift,
inteiramente em rollback.
O ensaio integral com os 840 novos exercícios, os 28 pacotes de mapeamento e o
runtime real foi concluído no scratch, conforme os recibos abaixo. A verificação
da aplicação efetivamente publicada permanece obrigatória.


## Verificação do pacote isolado — 19/10/2026

O gate estrito passou sobre as revisões finais efetivas dos 28 tópicos: 840 questões
novas, 180 questões herdadas inalteradas, 1.020 resoluções para o aluno, 4.080
refutações editoriais e 34 teorias. Isso valida as evidências e a integridade
conferidas pelo script; não constitui prova simbólica universal nem publicação.
A revisão dos 28 mapeamentos criados no scratch e o ensaio real foram concluídos.
A execução produtiva posterior está registrada na seção final de aceitação.

No checkout isolado, passaram 14 regressões do pacote, 25 de encoding/proveniência
do provedor e seis do helper de preparação/adaptação. Seis suítes backend passaram
95 testes, com 23 integrações opcionais de banco não executadas; TypeScript passou.
Os nove arquivos Python da entrega passaram Black 25.11.0 e Flake8 7.3.0. O teste de
markup preserva desigualdades reais e continua recusando tags/esquemas executáveis.

A evidência de renderização em `evidence/render/` do pacote cobre os 28 tópicos,
840 questões e resoluções novas e 3.360 refutações nos tamanhos 320/390, com captura
real do leitor/MathJax: 116 PNGs da auditoria integral e 34 capturas do delta final.
Todos os 17 blocos de questões corrigidos em nove tópicos foram inspecionados em
320px, incluindo TVM 11/18. `verification.json` tem SHA256
`108269ec721c66da3fb383c46ad4560af23c0a9e23186984e5eea803a9daf12e` e
`visual-review.json`, `87eed8274beef7bbccaa38a5ff836f96d323596970fb5c66ee0704dce2f5e18c`.
O recibo conserva uma limitação tipográfica menor registrada como não bloqueante na revisão em
Integração por partes, questão 19, alternativa E: parte da notação da integral está fora de delimitadores
TeX. O payload matemático revisado foi preservado; não há alegação de que essa
notação foi corrigida nem de leitura manual de cada linha inalterada.
A jornada sintética anterior permanece separada da aceitação posterior com Auth/API de produção descrita abaixo.


Os builds normais da fonte isolada revisada também passaram: iOS Simulator debug
(`Runner.app`, Xcode 39,9 s), Android debug APK (Gradle 47,0 s) e TypeScript emitido.
O recibo `evidence/build-verification.json` registra hashes dos logs e das fontes
relevantes. Esses builds antecedem o commit de release e não comprovam jornada
nativa autenticada em produção ou publicação em loja. O script frontend
`check:boundaries` está ausente na branch de base; a tentativa foi registrada como
indisponível. Nenhuma fonte Svelte foi alterada por esta entrega.


## Ensaio final do pacote real em scratch — histórico anterior à produção

Os 28 relatórios independentes de mapeamento correspondem aos hashes dos pacotes
reais preparados, com 31 itens únicos por tópico. `production/scratch-prepare.json`
registra a fotografia e o rollback; o status de revisão pendente nesse recibo é o
estado histórico no instante da preparação, anterior aos relatórios finais.

`production/scratch-dry-run.json` registra o gate completo com rollback: o head
original, os 186 conteúdos e a tentativa preexistente permaneceram intactos.
`production/scratch-publication.json` registra a publicação efetiva no PostgreSQL
15.8 isolado, e `scratch-idempotency.json` confirma `already_published`. Todos
esses recibos declaram `production:false`; não são publicação no serviço remoto.

`production/scratch-runtime.json` registra 144 verificações do serviço real com a
role `study_learner`: os 34 tópicos; 340 respostas aceitas com explicação exata e
reenvio idempotente; quatro diagnósticos e 40 respostas de diagnóstico; continuidade
de sessão/histórico anteriores; isolamento entre contas. Os dois usuários de teste
foram removidos, as tabelas relacionadas ficaram limpas para esses IDs e os 1.054
conteúdos permaneceram presentes. O script executado tem SHA256
`aa329afb3fd6a91635f95750d3bea9d09239f1da6c8ace748394fb11d72c5491`.
O ensaio levou 265,557 s no ambiente local; não mede latência ou capacidade produtiva.
HTTP/Auth públicos, deploy da API e jornada nativa contra produção foram verificados depois desse ensaio local, nos recibos da seção seguinte.

### Aceitação em produção — 19/10/2026

A expansão foi publicada na release `e2118501-0e6e-5f98-9954-4181e812170f`: 34 tópicos, 1.020 questões e 34 teorias. Os recibos sanitizados estão em `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. A API pública serviu o commit `5b2ae91`; o teste HTTP autenticado conferiu os 1.020 enunciados/alternativas públicos e as 34 teorias, aceitou 340 respostas (182 certas e 158 erradas), comparou 340 explicações e registros de histórico e verificou reenvio idempotente, isolamento entre contas e quatro diagnósticos de pré-cálculo com 8/10 por tópico. As refutações de distratores continuam editoriais; o campo exibido ao aluno é a resolução `payload.explanation` após responder.

A jornada com Auth/API de produção passou em iOS Simulator e Android Emulator. A biblioteca e a API usam a fonte `5b2ae91`; o teste recebeu apenas correções de navegação/espera, identificado separadamente pelo SHA256 `b2d9cc4b4f9047d3b1095d6d84c7993efedbb5deb5e64860e57ddc721f3428a8`. O primeiro ensaio iOS falhou ao tentar restaurar a preparação enquanto uma rota aguardada ainda estava aberta; o recibo de falha foi preservado. O teste final faz pop da rota, espera o controle habilitado/atingível e a prontidão dos leitores matemáticos. Não houve alteração de conteúdo ou biblioteca para fazê-lo passar. Seis capturas reais preservam os frames selecionados de questão, explicação e teoria; não representam inspeção visual de todas as 1.020 questões.

Após os testes, os dois usuários sintéticos foram excluídos. As consultas somente de leitura encontraram zero linhas relacionadas a esses IDs nas sete tabelas de estudo/telemetria verificadas e nas nove referências públicas verificadas; os 1.054 conteúdos e os 186 itens originais permaneceram intactos. Builds normais de `lib/main.dart` passaram em ambas as plataformas, sem defines/chaves QA, conforme `normal-build-verification.json`; o app normal foi instalado/iniciado apenas no simulador iOS da tarefa. Não houve publicação em loja nem instalação em aparelho pessoal.

A migration entrou pelo bundle guardado `study_chain_4fda74fbaabd.psql`; o selo publicado é `94314a10381415ca03b48c6a7e7d8563c799df1623ef9beed3d3ace63b88e715` e o SHA256 do bundle de conteúdo é `f758c94f0944b586458094d00190db0d7cddd31bf263c7e0275c3df2062539f4`. O primeiro comando de deploy terminou antes de a revisão esperada aparecer no endpoint público: `deployment-initial-health-pending.json` preserva a falha de comprovação, e `deployment-receipt.json` registra a observação posterior do commit correto. Os recibos de dry-run e publicação têm horários separados e o primeiro confirma rollback.
