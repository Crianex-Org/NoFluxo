# UFRN: plano de ação a partir de 28/11/2026

> Proposta de execução do [EPIC #394](https://github.com/Crianex-Org/NoFluxo/issues/394) a partir do estado
> verificado em 28/11/2026. Cada item diz sua situação; o plano como um todo não foi aprovado. Nada foi aplicado
> em produção.

**Objetivo:** levar o NoFluxo à UFRN com um código e um banco, sem mudar o comportamento da UnB em nenhum PR.

## Decisões em vigor

| Decisão | Situação | Diferença em relação ao EPIC #394 |
|---|---|---|
| Universidade é enum de código (`public.universidade`: `unb`, `ufrn`). Horários, regex de código, marca e recursos ficam na config do código (DEC-UFRN-001) | Definida pelo mantenedor em 25/11; **ainda não registrada** em `PROJECT_WIDE_DECISIONS.md` | O EPIC propunha a tabela `universidades` e `universidade_id smallint` |
| Login continua no Supabase; o SIGAA entra como botão "Conectar SIGAA" | Definida em 25/11 | Igual |
| Refresh token do SIGAA guardado, cifrado pelo backend (AES-256-GCM, chave fora do banco), para ressincronizar sem novo consentimento | Definida em 25/11 (cabeçalho de `20261125b_contas_sigaa.sql`) | O EPIC descartava os tokens após a importação |
| Testes rodam no Supabase local com dump do schema de produção ([`supabase/local-app`](../supabase/local-app/README.md)) | Adotado em 28/11 para testes, custo zero. **Falta o mantenedor decidir** se ele substitui a homologação como condição para migration em produção | O EPIC exigia um Supabase de homologação hospedado antes de qualquer migration em produção. Limite do local: não recebe callback OAuth público |

## Estado verificado em 28/11/2026

- **Ambiente local:** `supabase start --workdir supabase/local-app` aplica o schema da produção (dump do mesmo dia,
  só leitura) e um seed sintético. Frontend e backend sobem contra ele; catálogo, fluxograma e login conferidos.
- **`20261125_universidade_multi_tenant.sql`:** aplica e reaplica sobre o schema real. `cursos.id_curso` era
  `bigint` sem IDENTITY e passou a gerar a partir de 1.000.000.000; `calendario_academico` recebeu a coluna;
  `authenticated` perdeu o UPDATE em `users.universidade` e mantém o de `email` e `nome_completo`.
- **`20261125b_contas_sigaa.sql`:** aplica sobre a anterior. É da F5: as tabelas ficam vazias até o backend existir.

Achados:

1. **O catálogo não filtra por universidade.** Com o seed fictício da UFRN, o build da UnB lista os cursos da UFRN em
   `/fluxogramas`. Nenhuma linha da UFRN pode entrar em produção antes do PR7.
2. **Unicidades globais continuam valendo** (`materias.codigo_materia`, `matrizes.curriculo_completo`,
   `calendario_academico.periodo`). Até o PR3, a UFRN não pode repetir código, currículo ou período da UnB.
3. **`GET /cursos/all-cursos` consulta `creditos_por_curso`, que não existe na produção.** O frontend não usa a rota.
   Fora do escopo; vale uma issue própria.

## Ordem de execução

Cada PR é integrável sozinho e não muda a UnB. Toda migration roda primeiro no ambiente local; em produção, quem
aplica é o mantenedor, pelo SQL Editor.

### Agora: F1, blindagem da UnB (branch `feat/ufrn-f1-blindagem`)

1. **Ambiente local e este plano.** Primeiro commit da branch.
2. **PR1: migration `20261125`**, com teste PGlite em `backend/tests-ts/db/` no padrão dos testes de migration
   existentes: aplica e reaplica, IDENTITY a partir de 1.000.000.000, matriz e curso da mesma universidade,
   privilégio por coluna em `users`. Depois de aprovada, o mantenedor aplica em produção **antes** do PR2: o
   `scrape_turmas_lite` roda a cada 30 minutos e falha se a coluna não existir.
3. **PR2: escopo por universidade nos scripts do DBA.** `04_reconciliar_turmas.py` apaga só da universidade da
   rodada; `normalizar_cursos_id_legado` (script 01) só toca a UnB; workflows passam `unb` explicitamente. Um teste
   Pytest por escopo.
4. **PR3: troca das unicidades globais** pelas compostas que o PR1 já cria, ajustando o `on_conflict` dos scripts,
   inclusive o do `05_insert_calendario_academico.py`.
5. **Aceite da F1:** no ambiente local, com o seed da UFRN, rodar os scripts da UnB com dados mínimos deixa zero
   linhas da UFRN alteradas. Para automatizar no CI falta uma fonte de schema: o dump da produção fica fora do Git.
   O job `testes-studies` já instala o Supabase CLI; a alternativa sem dump é o harness PGlite do backend.

### Em paralelo, sem depender da API da UFRN

6. **Registrar DEC-UFRN-001 e a decisão do refresh token** em `PROJECT_WIDE_DECISIONS.md`.
7. **F0, dados abertos:** baixar os CSVs atuais (componentes, matrizes, cursos, vínculos) e explicar as 274 matrizes
   sem curso e os 2.337 vínculos sem componente da amostra de janeiro de 2026. A explicação decide o desenho do
   importador.
8. **F3, PR10, importador do catálogo** (`DBA/ufrn/importar_catalogo.py`, com `--dry-run` e relatório de rejeições),
   exercitado só no ambiente local até F1 e PR7 estarem em produção.

### Depois da F1: F2, multi-tenant no código

PR4, config por universidade e tenant no backend; PR5, horários (M1-M6 da UFRN); PR6, regex de código
(`DIM0541.1`); **PR7, filtro do catálogo (achado 1)**; PR8, um build do frontend por universidade; PR9, marca.
Escopo detalhado no EPIC.

### Dependem do acesso à API da UFRN

F4 (turmas pela API), F5 ("Conectar SIGAA": `20261125b`, backend e tela) e F6 (Darcy). O callback OAuth exige uma
URL registrada na UFRN; o ambiente local sozinho não basta para ensaiar a F5.

## Regras para produção

- `20261125` em produção antes de publicar o PR2.
- Nenhuma linha da UFRN em produção antes de PR2, PR3 e PR7 estarem em produção.
- Push e merge só com autorização do mantenedor.

## Pendências do mantenedor

- **Acesso à API da UFRN:** client id e secret, API key e redirect URI. Bloqueia F4 pela API e F5.
- **Decidir se o Supabase local substitui a homologação hospedada** como condição do EPIC para migration em produção.
- **Aplicar `20261125` em produção** depois do PR1 aprovado.
- **Domínio e marca da UFRN,** antes do lançamento (F7).

## Evidência e limites

- Schema conferido contra o dump da produção de 28/11, não contra o export de julho do repositório.
- O catálogo local é sintético. Nenhum dado real da UFRN foi baixado e nenhuma chamada à API foi feita.
- Contagens dos dados abertos vêm da amostra de janeiro de 2026 citada no EPIC e precisam ser refeitas.
