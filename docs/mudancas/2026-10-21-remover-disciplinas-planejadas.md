# Remoção da seção "Disciplinas planejadas" do fluxograma

**Data:** 2026-10-21 · **Branch:** `feature/remover-disciplinas-planejadas` · **Área:** frontend (`meu-fluxograma`)
**Tarefa:** "[UX] Remover a seção 'Disciplinas planejadas' do fluxograma" (sem issue numerada).

---

## 1. Objetivo

Remover da interface do fluxograma a seção de planejamento de disciplinas e a
exibição de carga horária "planejada", junto com o estado local exclusivo dela.

Restrições seguidas:

- **Plano de Formatura** (`/plano-formatura`) e **Montador de Grade**
  (`/planejamento/grade`) não foram alterados.
- **Nenhum dado foi apagado** no banco ou no backend. Registros com status
  `PLANEJADO` em `dados_users.optativas_manuais` continuam salvos e continuam
  aparecendo nas colunas do diagrama.
- Nenhum estilo novo: a barra que ficou reaproveita as classes do componente antigo.

## 2. Contexto encontrado antes da mudança

1. **Não existia mais forma de planejar uma disciplina pela UI.** O método
   `addOptativa` da store não é chamado por nenhum componente. A seção só listava
   planejamentos antigos, já salvos no perfil.
2. **A CH "planejada" já valia sempre 0.** Em `integralizacao.service.ts`, o
   valor `chOptativaPlanejada` era a constante `0`. Os percentuais "com
   planejamento" eram iguais aos percentuais reais.
3. **O botão "Salvar no perfil" ficava dentro da seção removida.** Ele é o único
   meio de persistir as edições do editor de status manual
   (`ManualStatusEditor.svelte`, no modal da disciplina: APR / REP / MATR / TRC).
   O método que grava (`saveOptativasPlanejadas`) é o mesmo que a tarefa pedia
   para apagar.

Por causa do item 3, apagar tudo literalmente faria as edições manuais de status
ficarem só no navegador, perdidas ao recarregar e sem aviso. **Decisão:** remover
a lista de disciplinas planejadas, mas manter uma barra mínima de "Alterações
para salvar", e renomear o método de gravação em vez de apagá-lo.

## 3. O que foi alterado

### 3.1 Seção do dashboard

| Arquivo | Mudança |
|---|---|
| `frontend/src/lib/components/fluxograma/dashboard/OptativasAdicionadasSection.svelte` | **Removido.** Continha o título "Disciplinas planejadas", a lista "Planejadas no fluxograma (futuras)" com botão de remover e o botão "Salvar no perfil". |
| `frontend/src/lib/components/fluxograma/dashboard/AlteracoesPendentesSection.svelte` | **Novo.** Barra "Alterações para salvar" com o botão "Salvar no perfil" e a lista "Histórico local (pendente de envio)". Só aparece para usuário logado com alteração manual pendente (`store.precisaSalvarPerfil`). |
| `frontend/src/routes/meu-fluxograma/+page.svelte` | Importa e monta `AlteracoesPendentesSection` no lugar da seção antiga. A condição passou de `precisaSalvarPerfil \|\| optativasAdicionadas.length > 0` para só `precisaSalvarPerfil`. |
| `frontend/src/routes/meu-fluxograma/[courseName]/+page.svelte` | Mesma troca da rota acima. |

### 3.2 Carga horária

| Arquivo | Mudança |
|---|---|
| `frontend/src/lib/components/fluxograma/dashboard/CargaHorariaDashboard.svelte` | Removidos os campos `planejada`, `pctComPlanejamento` e `faltamAposPlanejamento` das categorias. Saíram os textos "aprov. + planej.", "Planejado no fluxograma", "Faltam após o planejamento" e "Optativas cobertas (aprovado + planejado)". Os anéis passam a usar `cat.pct` direto. O card mostra `realizado / exigido`, e ao expandir mostra Realizado, Exigido e "Faltam" ou "Completo". |
| `frontend/src/lib/services/integralizacao.service.ts` | Removidos `chOptativaPlanejada`, `pctOptativaComPlanejamento` e `faltamChOptativaAposPlanejamento` do retorno. Eram constantes derivadas e não mudavam nenhum número. |
| `frontend/src/lib/types/matriz.ts` | Removidos os mesmos três campos opcionais de `IntegralizacaoResult`. |

Os totais, os percentuais e o toggle Horas/Créditos continuam vindo de
`realizado`, `exigido` e `faltam`, sem nenhuma mudança de cálculo.

### 3.3 Store do fluxograma (`frontend/src/lib/stores/fluxograma.store.svelte.ts`)

| Item | Mudança |
|---|---|
| `removeOptativaPlanejada` | **Removido.** Só repassava a chamada para `removeOptativa`. |
| `removeOptativaPlanejadaESalvar` | **Removido.** Era um alias de compatibilidade do método acima. |
| `optativasPlanejadasRefs` (derivado + getter) | **Removido.** Não tinha consumidores. |
| import `OptativaPlanejadaRef` | Removido da store; o tipo continua em `types/user.ts` porque a leitura do perfil ainda o usa. |
| `saveOptativasPlanejadas` | **Renomeado para `salvarAlteracoesPerfil`.** O comportamento é o mesmo: grava `optativas_manuais` no Supabase. A mensagem de erro para usuário sem conta agora fala em "alterações no perfil". |

Mantidos de propósito, porque o diagrama e o modal ainda usam:
`optativasAdicionadas`, `optativasBySemester`, `optativaPlanejadaSemestrePorCodigo`,
`isOptativaPlanejada`, `removeOptativa`, `historicoManualPendenteSalvar` e
`precisaSalvarPerfil`. O `addOptativa` também ficou (já sem chamadas), porque a
tarefa não pedia sua remoção.

### 3.4 Modal da disciplina

`frontend/src/lib/components/fluxograma/modal/SubjectDetailsModal.svelte`: o botão
**"Remover do fluxograma"** (exibido quando a disciplina consta como planejada)
passou a chamar `store.removeOptativa` em vez de `store.removeOptativaPlanejada`.
O comportamento é o mesmo: remove localmente, fecha o modal e exige "Salvar no
perfil" para persistir.

### 3.5 Base de conhecimento

`docs/kb/subsystems/frontend-and-academic-planning.md`: o parágrafo sobre
persistência local agora cita `AlteracoesPendentesSection` e
`salvarAlteracoesPerfil`, e registra que a seção e a CH planejada saíram da UI.

## 4. Verificação

| Verificação | Resultado |
|---|---|
| Busca por `saveOptativasPlanejadas`, `removeOptativaPlanejada`, `OptativasAdicionadasSection`, `optativasPlanejadasRefs`, campos de CH planejada e "Disciplinas planejadas" em `src/` e `tests-e2e/` | Nenhuma ocorrência restante. |
| `svelte-check` | Nenhum erro nos arquivos alterados. Os 10 erros reportados já existiam (testes a11y, `ManualStatusEditor`, `SemestrePlanCard`, `upload-historico`, `fluxogramas`). |
| `npm run test:unit` | 929 testes passaram. Não havia testes dos métodos removidos para atualizar. Ver as falhas na tabela abaixo. |
| Container de dev (`docker compose`) | O Vite compila todos os arquivos alterados e `/meu-fluxograma` responde 200. |
| Backend | Não afetado; `npm test` do backend não foi necessário. |

Falhas e erros do `npm run test:unit`, nenhum ligado a esta mudança:

| Problema | Causa |
|---|---|
| 3 testes falham em `src/lib/styles/tema-estados-fluxograma.test.ts` | O teste procura trechos com `\n`, mas no checkout feito pelo Windows os arquivos estão em CRLF. Duas das três regiões ficam em arquivos não tocados. Não ocorre no CI (LF). |
| 5 erros nos testes de acessibilidade | O pacote `jsdom` está declarado no `package.json` mas não instalado no `node_modules` local. |

## 5. Como testar manualmente

Pré-requisito: frontend rodando (`docker compose up -d` ou `cd frontend && npm run dev`)
e uma conta com histórico enviado.

> **Atenção:** o `frontend/.env` de desenvolvimento aponta para o Supabase remoto.
> "Salvar no perfil" grava de verdade. Use uma conta de teste ou anote o valor de
> `optativas_manuais` antes de testar.

1. **Seção removida:** em `/meu-fluxograma`, não deve aparecer o card "Disciplinas planejadas" nem "Planejadas no fluxograma (futuras)".
2. **Carga horária:** abra o modal "Carga horária (SIGAA)" clicando no card de integralização.
   - Os percentuais e o formato `realizado / exigido` devem aparecer.
   - Nenhum texto de "planejado" deve aparecer.
   - O toggle Horas/Créditos deve funcionar.
3. **Salvar no perfil:**
   1. Abra uma disciplina e marque um status em "Status da Disciplina".
   2. A barra "Alterações para salvar" deve aparecer no topo.
   3. Clique em "Salvar no perfil" e recarregue a página (F5): o status deve continuar lá.
4. **Remover disciplina planejada:**
   1. Marque com status manual (ex.: MATR) uma disciplina que **não** esteja no histórico oficial. Pode ser uma disciplina de semestre futuro.
   2. Salve e recarregue a página.
   3. Abra a disciplina de novo: deve aparecer "Disciplina planejada no fluxograma." e o botão "Remover do fluxograma".
   4. Clique no botão, salve e recarregue: a disciplina não deve voltar.
5. **Sem regressão:**
   - Sem login, a barra de salvar não aparece.
   - No modo tela cheia, a barra fica oculta.
   - `/plano-formatura` e `/planejamento/grade` funcionam normalmente.
   - Nos temas claro e escuro, a barra continua legível.

## 6. Pontos em aberto (fora do escopo)

- **Rótulo enganoso no modal (já existia):** ao carregar a página,
  `hydrateOptativasFromManuais` trata como "planejada" toda entrada de
  `optativas_manuais` que não esteja no histórico oficial, seja qual for o status.
  Por isso uma disciplina marcada como MATR manualmente aparece no modal como
  "Disciplina planejada no fluxograma".
- **`addOptativa` sem chamadas:** é código morto e pode ser removido em outra tarefa.
- **Disciplinas `PLANEJADO` antigas:** continuam no banco e no diagrama. Removê-las
  em definitivo exige decisão do time e não foi feito aqui.
