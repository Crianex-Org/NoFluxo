# UFRN: plano de ação a partir de 28/11/2026

> Proposta de execução do [EPIC #394](https://github.com/Crianex-Org/NoFluxo/issues/394) a partir do estado
> verificado em 28/11/2026. Cada item diz sua situação; o plano como um todo não foi aprovado. Nada foi aplicado
> em produção.

**Objetivo:** levar o NoFluxo à UFRN com um código e um banco, sem mudar o comportamento da UnB em nenhum PR.

## Decisões em vigor

| Decisão | Situação | Diferença em relação ao EPIC #394 |
|---|---|---|
| Universidade é enum de código (`public.universidade`: `unb`, `ufrn`). Horários, regex de código, marca e recursos ficam na config do código (DEC-UFRN-001) | Definida pelo mantenedor em 25/11; registrada em `PROJECT_WIDE_DECISIONS.md` (commit `0b17957a`) | O EPIC propunha a tabela `universidades` e `universidade_id smallint` |
| Login continua no Supabase; o SIGAA entra como botão "Conectar SIGAA" | Definida em 25/11 | Igual |
| Refresh token do SIGAA guardado, cifrado pelo backend (AES-256-GCM, chave fora do banco), para ressincronizar sem novo consentimento | Definida em 25/11; registrada como DEC-UFRN-002 (commit `0b17957a`) | O EPIC descartava os tokens após a importação |
| Testes rodam no Supabase local com dump do schema de produção ([`supabase/local-app`](../supabase/local-app/README.md)) | Adotado em 28/11 para testes, custo zero. **Falta o mantenedor decidir** se ele substitui a homologação como condição para migration em produção | O EPIC exigia um Supabase de homologação hospedado antes de qualquer migration em produção. Limite do local: não recebe callback OAuth público |

## Estado verificado em 28/11/2026

- **Ambiente local:** `supabase start --workdir supabase/local-app` aplica o schema da produção (dump do mesmo dia,
  só leitura) e um seed sintético. Frontend e backend sobem contra ele; catálogo, fluxograma e login conferidos.
- **`20261125_universidade_multi_tenant.sql`:** aplica e reaplica sobre o schema real. `cursos.id_curso` era
  `bigint` sem IDENTITY e passou a gerar a partir de 1.000.000.000; `calendario_academico` recebeu a coluna;
  `authenticated` perdeu o UPDATE em `users.universidade` e mantém o de `email` e `nome_completo`.
- **`20261125b_contas_sigaa.sql`:** aplica e reaplica sobre a anterior (teste PGlite em
  `backend/tests-ts/db/contas-sigaa.pglite.test.ts`). É da F5. Sem PKCE, porque o cliente do SIGAA não envia
  `code_challenge`, e com `login_externo` para a tela mostrar "Conectado como".

Achados:

1. **O catálogo não filtra por universidade.** Com o seed fictício da UFRN, o build da UnB lista os cursos da UFRN em
   `/fluxogramas`. Nenhuma linha da UFRN pode entrar em produção antes do PR7.
2. **Unicidades globais continuam valendo** (`materias.codigo_materia`, `matrizes.curriculo_completo`,
   `calendario_academico.periodo`). Até o PR3, a UFRN não pode repetir código, currículo ou período da UnB.
3. **`GET /cursos/all-cursos` consulta `creditos_por_curso`, que não existe na produção.** O frontend não usa a rota.
   Fora do escopo; vale uma issue própria.
4. **`normalizar_cursos_id_legado` (script 01) tratava todo `id_curso >= 100000` como legado.** Com o IDENTITY do
   PR1, isso pegaria os cursos da UFRN e os da UnB criados pelo fallback sem id. Corrigido no PR2.

## Ordem de execução

Cada PR é integrável sozinho e não muda a UnB. Toda migration roda primeiro no ambiente local; em produção, quem
aplica é o mantenedor, pelo SQL Editor.

### Agora: F1, blindagem da UnB (branch `feat/ufrn-f1-blindagem`)

1. **Ambiente local e este plano.** Primeiro commit da branch.
2. **Feito (commit `32677116`). PR1: migration `20261125`**, com teste PGlite em `backend/tests-ts/db/` no padrão dos testes de migration
   existentes: aplica e reaplica, IDENTITY a partir de 1.000.000.000, matriz e curso da mesma universidade,
   privilégio por coluna em `users`. Depois de aprovada, o mantenedor aplica em produção **antes** do PR2: o
   `scrape_turmas_lite` roda a cada 30 minutos e falha se a coluna não existir.
3. **Feito nesta branch. PR2: escopo por universidade nos scripts do DBA.** Os scripts 01 a 05 filtram leituras e
   escritas por `config.UNIVERSIDADE = "unb"`; o 04 seleciona pelo join com `materias`, porque `turmas` não tem a
   coluna; o 05 já faz upsert por `(universidade, periodo)`; a normalização de legado só pega a faixa
   100000–999999999 da UnB. Workflows não mudam: chamam os mesmos scripts. Evidência: 7 casos em
   `DBA/tests/test_escopo_universidade.py`, todos falhando com os scripts anteriores, e ensaio no ambiente local
   (o 04 antigo apagaria 20 turmas de 2026.2, 6 delas da UFRN; o novo apagou as 14 da UnB).
4. **Feito nesta branch. PR3: troca das unicidades globais** pelas compostas que o PR1 já cria
   (`20261125c_unicidades_compostas.sql`), com testes PGlite em
   `backend/tests-ts/db/unicidades-compostas.pglite.test.ts` (remove a unicidade global de `materias.codigo_materia`
   e `matrizes.curriculo_completo`, e substitui a PK de `calendario_academico` por `(universidade, periodo)`).
5. **Aceite da F1:** no ambiente local, com o seed da UFRN, rodar os scripts da UnB com dados mínimos deixa zero
   linhas da UFRN alteradas. Para automatizar no CI falta uma fonte de schema: o dump da produção fica fora do Git.
   O job `testes-studies` já instala o Supabase CLI; a alternativa sem dump é o harness PGlite do backend.

### Em paralelo, sem depender da API da UFRN

6. **Feito (commit `0b17957a`).** DEC-UFRN-001 e DEC-UFRN-002 registradas em `PROJECT_WIDE_DECISIONS.md`.
7. **F0, dados abertos: substituída pela API.** O portal `dados.ufrn.br` está fora do ar desde 28/11 (aceita a
   conexão e não responde). A API da UFRN entrega o mesmo catálogo ao token M2M: `/curso/v1/cursos`,
   `/curso/v1/matrizes-curriculares` e `/curso/v1/componentes-curriculares?id-matriz-curricular=`. O que a API chama
   de matriz curricular é o currículo, ou seja, o `id-curriculo` do discente; o `id-matriz-curricular` do discente é
   outra coisa (curso, turno e ênfase). A API devolve `disciplina-obrigatoria` nulo: obrigatória é
   `semestre-oferta > 0`, conferido no currículo 03/2019.1 noturno de Tecnologia da Informação (as 22 obrigatórias
   somam as 1.260 h de `ch-total − optativas − complementar`). As 274 matrizes sem curso da amostra de janeiro não
   foram reexaminadas. Em 29/11 o portal voltou e os conjuntos acadêmicos foram baixados para
   `DBA/dados/ufrn-dados-abertos/2026-11-29/` (fora do Git): cursos, estruturas curriculares, componentes,
   currículo-componente da graduação, turmas de 2000.1 a 2025.2, unidades e docentes, com os dicionários; 73
   arquivos, 209 MB, cada um com URL e sha256 em `manifesto.json`. Os conjuntos com dado pessoal de discente
   (discentes, matrículas, situações, socioeconômico) ficaram de fora. Nada foi importado.
8. **Feito nesta branch, só no ambiente local. F3, PR10, importador do catálogo pela API**
   (`DBA/ufrn/importar_catalogo.py`, `DBA/ufrn/api_ufrn.py`), com `--curriculo`, `--curso`, `--ativos`, `--dry-run` e
   relatório de rejeições. Recusa Supabase que não seja local sem `--permitir-remoto`. Contrato em
   [`DBA/database/README.md`](../DBA/database/README.md#catálogo-da-ufrn-epic-394-f3). Evidência: 11 casos em
   `DBA/tests/test_ufrn_importar_catalogo.py`; carga real do currículo 133797961 no Supabase local (332 componentes,
   22 obrigatórias, 128 pré-requisitos, 6 co-requisitos, 86 equivalências, 0 rejeições), repetida sem mudar
   contagens e sem tocar as 12 matérias da UnB. Para isso a `20261125c` foi aplicada no banco local.

### Depois da F1: F2, multi-tenant no código

PR4, config por universidade e tenant no backend; PR5, horários (M1-M6 da UFRN); PR6, regex de código
(`DIM0541.1`); **PR7, filtro do catálogo (achado 1)**; PR8, um build do frontend por universidade; PR9, marca.
Escopo detalhado no EPIC.

Universidade do aluno (feito localmente em 28/11, decisão do mantenedor): é escolhida em `/primeiro-acesso`, que
grava a linha de `public.users` já com `universidade`; o cadastro por email ou Google não a grava mais. As opções
vêm de `PUBLIC_UNIVERSIDADES` (`unb,ufrn`); sem a variável só há a UnB e a página grava sem perguntar. O PR8 deixa
de ser o que define a universidade: no máximo pré-seleciona. É provisório: o caminho previsto é o aluno ter vários
vínculos, e hoje `users.universidade`, `contas_sigaa` (chave `id_user`) e `dados_users` (uma linha por usuário)
supõem um só. Leitura da universidade no frontend: `UserModel.universidade`.

**PR4 e PR7: feitos nesta branch, só no ambiente local (29/11).** A universidade de uma operação é a do usuário
autenticado (`users.universidade`), nunca um cabeçalho; sem usuário, UnB. Os ids internos são globais, então o filtro
fica nas entradas: listar cursos e matrizes, buscar matéria por nome ou código, achar matriz pelo texto do currículo.

- Banco: `20261129_casar_disciplinas_universidade.sql` restringe o `casar_disciplinas` à universidade de
  `auth.uid()` (sem login, UnB). Parte da definição da produção (dump de 28/11), que tem o campo `turma` ausente da
  `20260928_casar_disciplinas_premortem.sql` do repositório: não reaplicar a de setembro depois desta.
- Frontend: `universidadeDoCatalogo()` (`frontend/src/lib/services/universidade-atual.ts`) espera a sessão
  carregar e devolve a universidade do usuário; `supabase-data.service`, `materias.service`, `turmas.service` e a
  busca de `/disciplinas` filtram por ela, com cache separado por universidade.
- Backend: `backend/src/services/universidade.service.ts` resolve pelo token (`universidadeDaRequisicao`) ou pelo
  aluno (`universidadeDoUsuario`, `universidadeDoContexto`). Usam: `PlanejamentoController` (matriz, substitutos,
  optativas adicionadas, nomes do semestre), a gravação da dificuldade (antes gravava pelo código nas duas), tools e
  atuadores do Darcy, e as rotas públicas `/cursos`, `/materias`, `/fluxograma` e `/fluxograma/integralizacao`.
- Evidência: `backend/tests-ts/db/casar-disciplinas-universidade.pglite.test.ts` (8 cenários; os 37 da suíte
  antiga continuam passando), `backend/tests-ts/universidade-tenant.test.ts`,
  `frontend/src/lib/services/catalogo-universidade.test.ts` (8 casos, todos falham sem o filtro) e
  `universidade-atual.test.ts`. No ambiente local, com a 20261129 aplicada: o aluno da UFRN vê só os 3 cursos da
  UFRN em `/fluxogramas` e abre o fluxograma de Tecnologia da Informação; o da UnB e o visitante veem só os da
  UnB; a busca de `/disciplinas` por "CALCULO" não traz MAT0025/MAT0026 para o aluno da UFRN; a integralização
  com currículo da UFRN responde 200 só com o token da UFRN (404 sem token, com token da UnB ou com
  `X-Universidade: ufrn`).
- **Fora do PR7, ainda sem universidade:** `periodo_letivo_atual`/`periodo_letivo_em` escolhem o período em
  `calendario_academico` sem olhar a universidade; a busca semântica do Sabiá (`/buscar-materias`) varre
  `materias_vetorizadas` inteira; as views `materias_estatisticas_avaliacoes` (lida por código na dificuldade) e
  `materias_estatisticas_historico` agregam por código; a rota legada `GET /fluxograma/fluxograma` devolve as
  equivalências genéricas das duas. Nenhuma afeta a UnB enquanto não houver calendário, vetores, avaliações e
  equivalências genéricas da UFRN em produção.

### Dependem da API da UFRN

F4 (turmas pela API), F5 ("Conectar SIGAA") e F6 (Darcy). Acesso resolvido em 28/11, segundo o mantenedor: as
credenciais estão no `backend/.env` (OAuth do usuário, M2M e API key). O cliente do SIGAA entrou no commit
`01ea7928`; as rotas `/ufrn/*` do mesmo commit, sem login no NoFluxo e devolvendo tokens, foram removidas em 28/11.

**F5, botão "Conectar SIGAA": feito nesta branch, sem a importação.** Rotas autenticadas `/sigaa/status`,
`/sigaa/iniciar`, `/sigaa/concluir`, `/sigaa/conectar-scrape`, `/sigaa/vinculos`, `/sigaa/selecionar-vinculo` e
`/sigaa/desconectar` sobre o cliente do SIGAA; state de uso único (só o hash
no banco, 10 minutos, preso ao usuário); refresh token cifrado com AES-256-GCM (`SIGAA_TOKEN_KEYS`, contexto
`sigaa_tokens:<id_user>`); nenhum token volta ao navegador. O card aparece em `/upload-historico` só para
`users.universidade = 'ufrn'` com a integração configurada. Evidência: testes do backend (cifra, serviço,
controller e migration) e do frontend (serviço, componente com axe, contraste), e ensaio no Supabase local com
cliente SIGAA falso (grava, recusa state reusado, 409 para conta já conectada, desconecta). **Não verificado:** a
troca real de código na UFRN, que exige o login de um aluno, e o formato real da resposta de
`getUsuarioInfo` (o backend aceita `id-usuario`/`login` e variações; se vier outro formato, responde
`SIGAA_RESPOSTA_INESPERADA` e loga só os nomes dos campos). Depois, o mantenedor conectou uma conta real no
ambiente local pelo login por senha, com vínculo e matriz gravados.

**Decisão do mantenedor (28/11): login por senha temporário, em teste fechado.** A UFRN permite, por enquanto, a
conexão com usuário e senha do SIGAA (`/sigaa/conectar-scrape`); depois ela será feita com OAuth normal. Até lá só
as contas listadas em `SIGAA_EMAILS_PERMITIDOS` conectam: vale o email confirmado da sessão do Supabase, não
`users.email`, que o usuário pode alterar. Lista vazia libera ninguém; `*` libera todas as contas da UFRN.
Fora da lista o botão não aparece e as rotas de conexão respondem 403 `SIGAA_TESTE_FECHADO`; desconectar
continua valendo. O login por senha tem limite de 10 tentativas por IP e 5 por usuário a cada 15 minutos
(`RATE_LIMIT_SIGAA_SCRAPE_*`, em memória e por pod), com 429 `MUITAS_TENTATIVAS`. Evidência: testes em
`backend/tests-ts/sigaa-conexao.test.ts` e `backend/tests-ts/rate-limit-sigaa.test.ts` (dois falham sem a checagem) e
ensaio local com uma conta da UFRN fora da lista (403 em iniciar, senha e vínculos, sem chamada à UFRN).

O `redirect_uri` da credencial é `mobile.sti.ufrn.br`, então a UFRN não devolve o aluno ao NoFluxo: o card pede para
colar o endereço de retorno. Quando a UFRN cadastrar um endereço do NoFluxo (a própria `/upload-historico`), basta
trocar `UFRN_MOBILE_REDIRECT_URI`; o card detecta e conclui sozinho.

**Importação do histórico: feita nesta branch, falta o ensaio com o aluno real.** `POST /sigaa/importar-historico`
(autenticada, teste fechado, 10 por usuário a cada 15 minutos) renova o access token, lê o `id-curriculo` do
discente, acha a matriz pelo `id_externo` e lê `/matricula/v1/matriculas-componentes` com o token do aluno (o M2M é
recusado nessa rota). Cada `id-componente` vira código e nome pelo catálogo; os que faltam são buscados na API, até
40. A situação vira o status da UnB por uma tabela fixa (`SITUACOES_MATRICULA`); situação fora da tabela responde 422
`SITUACAO_DESCONHECIDA`, sem converter nada. A resposta é o JSON do parser de PDF com `id_curso_selecionado` e
`matriz_selecionada`, então o `casar_disciplinas` resolve a matriz da UFRN sem depender do nome. O botão
"Importar histórico do SIGAA" do card segue o fluxo do upload (casar, revisar, salvar). Corrigido junto: a seleção
de vínculo gravava `id-matriz-curricular`; agora grava `id-curriculo`. Evidência: `backend/tests-ts/sigaa-historico.test.ts`,
`backend/tests-ts/sigaa-conexao.test.ts`, `frontend/src/lib/stores/uploadStore.sigaa.test.ts` e
`frontend/src/lib/components/upload/ConectarSigaa.a11y.test.ts`. **Não verificado:** o formato real de
`/matriculas-componentes` (`media-final`, situações presentes), que só aparece com o login do aluno. Professor e
turma não vêm (exigiriam uma chamada por turma); a menção é a média numérica.

## Regras para produção

- `20261125` em produção antes de publicar o PR2: os scripts passam a filtrar pela coluna `universidade`.
- Nenhuma linha da UFRN em produção antes de PR2, PR3 e PR7 estarem em produção.
- `20261129` em produção depois da `20261125` (a função lê `matrizes.universidade` e recusa aplicar sem ela). Antes de
  aplicar, guardar o `pg_get_functiondef` do `casar_disciplinas` de produção para poder voltar.
- `20261125c` só depois do deploy deste código e antes da primeira linha da UFRN: ela troca a chave de
  `calendario_academico` para `(universidade, periodo)`, e o script 05 antigo (upsert por `periodo`) deixa de gravar.
  O código novo funciona com a `20261125` sozinha.
- `20261129` já inclui a `20261015130000_casar_disciplinas_turma.sql` da `main`; não reaplicar a de outubro depois.
- `PUBLIC_UNIVERSIDADES` fica sem definir (só UnB) no build de produção até o PR7 (frontend, backend e `20261129`)
  estar em produção: com `ufrn`, qualquer cadastro novo pode escolher a UFRN.
- Calendário da UFRN em `calendario_academico` só depois de `periodo_letivo_*` receberem a universidade; vetores,
  avaliações e equivalências genéricas da UFRN, só depois de a busca do Sabiá e as views filtrarem por ela.
- `20261125` em produção antes de publicar o frontend do primeiro acesso (`e03d9377`): ele grava `universidade` no
  insert de `users`, e sem a coluna todo cadastro novo falha. Alunos que já têm cadastro não passam pela página.
- Push e merge só com autorização do mantenedor.

## Pendências do mantenedor

- **Confirmar que a credencial OAuth foi emitida para o NoFluxo** e pedir à UFRN um `redirect_uri` do NoFluxo.
- **`SIGAA_TOKEN_KEYS` e `SIGAA_EMAILS_PERMITIDOS` no ambiente de produção** (fora do Git), junto com
  `20261125b`. Sem a lista, ninguém conecta.
- **Decidir se o Supabase local substitui a homologação hospedada** como condição do EPIC para migration em produção.
- **Aplicar `20261125` em produção** depois do PR1 aprovado.
- **Domínio e marca da UFRN,** antes do lançamento (F7).

## Evidência e limites

- Schema conferido contra o dump da produção de 28/11, não contra o export de julho do repositório.
- O catálogo local é sintético. Nenhum dado real da UFRN foi baixado; este plano não verificou chamadas à API.
- Contagens dos dados abertos vêm da amostra de janeiro de 2026 citada no EPIC e precisam ser refeitas a partir do
  download de 29/11 (item 7).
- Códigos com ponto (`DIM0541.1`): o parser compartilhado corta o ponto, então o importador rejeita a expressão que
  os contém e a lista no relatório, até o PR6. No currículo 133797961 não houve nenhuma.
