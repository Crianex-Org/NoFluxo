---
id: SUB-ops
aliases:
  - deploy rollout CI Docker K3s Kubernetes testes
watches:
  - nofluxo_estudos/**
  - scripts/studies/**
  - supabase/local-study/**
  - docs/nofluxo-dos-estudos/**
  - .claude/settings.json
  - .claude/skills/motor2-git-workflow/**
  - frontend/package.json
  - backend/package.json
  - mcp_agent/requirements.txt
  - package.json
  - CONTRIBUTING.md
  - DOCKER_README.md
related:
  - SUB-backend
  - SUB-frontend
  - SUB-ai
  - SUB-data
  - SUB-security
title: Deploy, CI e operações
owns:
  - .dockerignore
  - .github/**
  - scripts/deploy/**
  - kubernetes_docs/**
  - k8s.*.Dockerfile
status: source-reviewed
last_verified: 2026-10-08
---

# Deploy, CI e operações

Revisão pontual em 04/11/2026: a cadeia gerada de Estudos inclui a migration0034
de revisões de teoria. O fluxo de publicação de aulas faz preflight do projeto,
head, sequência, árvore e inventário; ensaia em scratch; aplica a cadeia por
bundle com ledger; e publica um novo release preservando as questões. Dados de
conteúdo usam a API/leitor existentes, sem exigir build de loja ou deploy do
backend. Código/bundle no disco não é prova de aplicação: pós-voo SQL, leitura
autenticada e renderização nativa têm recibos distintos na campanha.

Esta página descreve configuração e código revisados no checkout. Não houve
consulta ao cluster, GitHub Actions, registry, banco ou endpoints públicos, nem
execução de deploy. As URLs, réplicas e infraestrutura abaixo são os alvos
configurados; não constituem comprovação do estado em produção. `AGENTS.md`
proíbe `git push` e merge sem autorização explícita do mantenedor.

## Caminho de publicação atual

O workflow [Deploy](../../../.github/workflows/deploy.yml), job `deploy`, espera
`workflow_run` concluído do workflow chamado `CI` na branch `main`. Além do
nome, sua condição exige o arquivo `.github/workflows/pipelineCI.yml`, conclusão
`success`, evento de origem `push` e `head_repository.full_name` igual ao
repositório. Isso evita publicar pelo fim do workflow de documentação ou por
um PR de fork. O checkout usa `workflow_run.head_sha`, preservando o commit que
passou no CI mesmo se o HEAD de `main` avançar. `workflow_dispatch` permite
publicação manual dos alvos `all`, `backend`, `frontend` e `mcp-agent` e **não
exige o gate anterior de CI**. A configuração utiliza `environment: production`;
as regras de proteção desse ambiente não são verificáveis pelos arquivos locais.

O job instala Python 3.11, `requests` e `python-dotenv`, configura Buildx/QEMU,
autentica no registry privado com até cinco tentativas de login e executa
`scripts/deploy/deploy_local.py` com `--platform linux/amd64 --wait --stream-logs`.
O SHA publicado segue como `GIT_SHA`. Não há filtro de caminhos no workflow de
deploy: uma publicação automática usa `all` após o CI bem-sucedido de `main`,
inclusive para mudanças só de documentação. O gate depende exclusivamente do
workflow `CI`; não espera a conclusão de `Security and Code Quality`,
`Security Scan` ou `Acessibilidade (axe)`.

Depois do deploy, `verificar_rollout.py` consulta o endpoint público de versão
por até 600 segundos. Sucesso da Deploy API é aceitação do pedido; a segunda
etapa exige que cada alvo responda com o commit esperado. Isso verifica versão
publicada, não cobre autenticação, banco, respostas de IA ou fluxos do usuário.

O workflow [Deploy Auto-retry](../../../.github/workflows/deploy-auto-retry.yml)
executa `gh run rerun --failed` quando um run de `Deploy` falha e
`run_attempt < 4`. Sua condição abrange **qualquer falha**, não apenas login no
registry; portanto uma falha de rollout também pode provocar nova publicação
do job em outro runner. O comentário atribui a motivação a falhas de rede por IP
do runner; isso é histórico registrado, não diagnóstico realizado nesta revisão.

## Unidades publicáveis e configuração

A fonte específica do NoFluxo é [deploy_config.py](../../../scripts/deploy/deploy_config.py),
símbolos `AppConfig`, `APPS` e `get_app_config`. Todos os alvos declaram namespace
`non-business-apps`, classe `non-business`, uma réplica e build context na raiz.
O payload produzido por `_deploy_payload` ativa TLS, porta, health path,
domínio, classe e variáveis de runtime; não especifica requests/limits, estratégia
de atualização, métricas ou detalhes das probes do cluster. Esses detalhes
dependem da Deploy API externa, cujo servidor não está neste checkout.

| Alvo | Deployment / imagem | Porta do contêiner | Domínio configurado | Health e versão |
| --- | --- | --- | --- | --- |
| `backend` | `nofluxo-backend` | 3325 | `api-nofluxo.crianex.com` | `/health` |
| `frontend` | `nofluxo-frontend` | 3000 | `no-fluxo.crianex.com` | `/health.json` |
| `mcp-agent` | `nofluxo-mcp-agent` | 8000 | `darcy-nofluxo.crianex.com` | `/health` |

- Backend exige `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
  `SUPABASE_ANON_KEY` e `MCP_AGENT_API_KEY`. Variáveis opcionais incluem RAGFlow,
  Maritaca, Google e `GIT_SHA`. Valores estáticos são `NODE_ENV=production`,
  `PORT=3325` e `SABIA_API_URL=http://nofluxo-mcp-agent`. A URL sem porta é
  configuração para o Service interno; o mapeamento de porta desse Service não
  está comprovado pelo código local.
- Frontend exige `PUBLIC_SUPABASE_URL` e `PUBLIC_SUPABASE_ANON_KEY` no build.
  `PUBLIC_API_URL`, `PUBLIC_REDIRECT_URL` e `PUBLIC_ENVIRONMENT` têm valores
  estáticos de produção; `GIT_SHA` é build arg opcional. Não injeta variáveis de
  runtime no nginx: mudar configuração pública exige reconstruir o bundle.
- MCP agent exige `MARITACA_API_KEY`, `GOOGLE_API_KEY`, `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY` e `MCP_AGENT_API_KEY`; `GIT_SHA` é opcional.
  `ALLOWED_ORIGINS` declara as origens do frontend e backend de produção.

Os valores secretos não pertencem à KB. O workflow referencia GitHub Secrets;
o deploy local carrega `.env.local`, `.env` do alvo e `--env-file` pelo símbolo
`load_env_files`. `.env.local` só preenche variáveis ausentes; `.env` do alvo e
arquivo explícito usam `override=True`. Backend/MCP usam `.env` da raiz por
`build_context`; frontend usa `frontend/.env` por `env_folder`. Credenciais da
Deploy API são resolvidas em `main` antes do carregamento por alvo.

## Imagens efetivamente construídas

| Dockerfile | Build | Runtime e limitações do artefato |
| --- | --- | --- |
| [k8s.backend.Dockerfile](../../../k8s.backend.Dockerfile) | Node 20 Alpine, `npm ci --ignore-scripts` com fallback para `npm install --ignore-scripts`, `npx tsc` | Node `dist/index.js`, usuário 1001, `/health` na porta 3325. Copia `node_modules` completo do builder, inclusive dependências de desenvolvimento; não embute parser Python/OCR. |
| [k8s.frontend-svelte.Dockerfile](../../../k8s.frontend-svelte.Dockerfile) | Node 20 Bullseye, pnpm 10.12.1, `pnpm install --frozen-lockfile`, `pnpm build` | nginx 1.27 Alpine, SPA fallback para `index.html`, arquivos `/_app/` com cache de um ano e `gzip_static`; `/health.json` com `Cache-Control: no-store`. Gera JSON contendo `GIT_SHA` e remove sidecars `health.json.gz`/`.br` gerados antes da sobrescrita, para `gzip_static` não servir o SHA antigo. Headers de segurança (#441, 27/11/2026) no snippet `/etc/nginx/snippets/seguranca.conf`: HSTS, nosniff, `X-Frame-Options: SAMEORIGIN`, Referrer-Policy, Permissions-Policy e CSP mínima sem `script-src`; `server_tokens off`. Todo `location` com `add_header` próprio precisa dar `include` no snippet (nginx não herda); `scripts/deploy/test_deploy_config.py` reprova se faltar. |
| [k8s.mcp-agent.Dockerfile](../../../k8s.mcp-agent.Dockerfile) | Python 3.11 slim, dependências de `mcp_agent/requirements.txt` instaladas em `/install` | Copia os módulos `*.py` da raiz de `mcp_agent`; Uvicorn `api_producao:app`, porta 8000, dois workers, usuário 1001. Não copia diretórios auxiliares na imagem final. |

Os healthchecks de Docker e os `healthPath` enviados à Deploy API são camadas
diferentes: o primeiro consta da imagem, enquanto o segundo depende de como a
API gera manifests. O backend fornece `commit: process.env.GIT_SHA || null` em
`backend/src/index.ts`, rota `/health`; o agent fornece `os.getenv("GIT_SHA")` em
`mcp_agent/api_producao.py`, função `health_check`.

O [.dockerignore](../../../.dockerignore) exclui `.env.local`, `.env*` das três
pastas de aplicação, caches, documentos, DBA, Supabase e sobras Flutter. Não tem
regra geral para `.env` da raiz. Os Dockerfiles atuais copiam arquivos específicos
e não copiam esse `.env` para a imagem, mas sua exclusão do build context não
está garantida pela regra atual. Isso é uma limitação de configuração observada;
não houve leitura de arquivos secretos nem investigação de exposição.

## CLI local, digest e confirmação de rollout

[deploy_local.py](../../../scripts/deploy/deploy_local.py) implementa o cliente
específico do produto; os scripts de `kubernetes_docs/` são helpers/templates
separados. Símbolos principais:

- `run_local_deploy`: coleta build args/runtime env, constrói e publica imagem,
  resolve digest em `GET /registry/{image_name}/digest?tag=...`, salva
  `BuildIdState` e envia `POST /build` com `buildId` e `deploy=True`. Pode aguardar
  status e logs com `DeployApiClient` ou `stream_logs_until_done`.
- `BuildIdState`, `save_state`, `load_state`, `_default_state_path`: estado por
  alvo em `.deploy/build-id.<alvo>.json` relativo ao diretório de execução,
  contendo digest e metadados de imagem. `run_local_deploy` chama `save_state`
  depois da resolução do digest e **antes** de `client.start_build` e da
  confirmação de publicação. O cache não é recibo de deploy bem-sucedido.
  Rodar da raiz e de `scripts/deploy/` usa caches diferentes.
  `--redeploy` usa esse digest; não significa rollback para
  uma versão anteriormente comprovada como saudável.
- `build_parser`: plataforma padrão `linux/amd64,linux/arm64`; `native` desativa
  plataforma explícita. Buildx publica durante o build quando aplicável.
  `--no-push` só suprime o push: o fluxo ainda resolve digest e solicita deploy,
  portanto não é modo de build local isolado. `--no-cache` não existe no parser.
- `run_local_deploy --dry-run` não executa build/push/requisições, mas exige env
  obrigatório e credenciais e oculta os valores no preview. Já
  `run_redeploy --dry-run` imprime o payload completo com valores de runtime:
  sua saída pode conter segredos. Não usar esse preview em logs compartilhados.

[verificar_rollout.py](../../../scripts/deploy/verificar_rollout.py) implementa
`apps_do_alvo`, `commit_no_ar`, `mesmo_commit` e `esperar`. Consultas incluem
cache buster e `Cache-Control: no-cache`; erro de rede/JSON retorna `None`.
Compara SHA completo ou abreviado por prefixo, com mínimo de sete caracteres,
usa prazo monotônico e intervalo padrão de 15 segundos. Localmente o comando
de deploy não chama esse verificador: é preciso executar a confirmação
separadamente quando uma publicação tiver autorização.

## CI, qualidade, testes e publicações auxiliares

[pipelineCI.yml](../../../.github/workflows/pipelineCI.yml) usa permissão
`contents: read`, concorrência por ref e cancelamento de runs anteriores. PRs
executam jobs por filtros de caminhos; pushes em `main` **e `dev`** executam todos.
Uma mudança no próprio workflow ativa todas as áreas. Alterações de
`deploy.yml` ou `security-and-quality.yml` também ativam o job de backend para
as guardas estáticas de workflows.

| Job / workflow | Comando e escopo | O que a configuração permite concluir |
| --- | --- | --- |
| `qualidade-python` | Python 3.11; Black 25.11.0 e Flake8 7.3.0; `black --check .`, `flake8 .` | Formatação/lint da raiz, com ignores/excludes de `setup.cfg`; não é teste funcional. |
| `testes-python` | Instala Tesseract, idioma português, Poppler e requirements; `python -m pytest` em `DBA/tests` | `DBA/tests/pytest.ini` mede `expressao_parser` e `DBA.parse_pdf.pdf_parser_final`, com fail-under 45. Não executa automaticamente unittest de rollout ou toda a suíte do MCP agent. |
| `testes-backend` | Node 20, `npm ci`, `npm run lint` (ESLint; só erros reprovam, avisos ficam no log) e `npm test` em `backend` | Lint com `.eslintrc.js` + `tsconfig.eslint.json` cobrindo `src/` e `tests-ts/` (#248). Jest/ts-jest encontra `tests-ts/**/*.test.ts` e `src/**/__tests__/**/*.test.ts` conforme `backend/package.json`. |
| `testes-frontend` | Node 20, `npm ci`, `npx vitest run --passWithNoTests` em `frontend` | Injeta `PUBLIC_*` sintéticos para importação do client Supabase; não executa build, `svelte-check` ou suíte Playwright geral. |
| `Security and Code Quality` | Backend `npm audit --audit-level=moderate --omit=dev` e `tsc` com opções estritas | Runs em PR/push de `main`/`dev`; frontend audit high tem `continue-on-error: true` com TODO(R56). Não faz parte do gate de Deploy. |
| Relatórios semanais do mesmo workflow | Safety, Bandit, ESLint, Flake8, Black, isort, mypy e dependências desatualizadas | Muitos comandos têm `|| true`; são informativos. Bandit e lint Python desses relatórios miram `DBA/tests/`. Cron `0 2 * * 0` é UTC. |
| [a11y.yml](../../../.github/workflows/a11y.yml) | `npm run test:a11y`, Chromium, `npm run test:e2e:a11y` | Job `continue-on-error: true`, acionado por frontend em PR/main; relatório Playwright retido sete dias. Não é suíte E2E geral bloqueante. |
| [ci.yml](../../../.github/workflows/ci.yml) / `Docs (mkdocs)` | Instala MkDocs Material; `mkdocs gh-deploy --force` em push de main | Publica o site definido em `mkdocs.yml` na raiz e `documentacao/`; não publica automaticamente a KB interna de `docs/`. |
| [security_scan.yml](../../../.github/workflows/security_scan.yml) | Gitleaks 8.30.1, histórico completo, `.gitleaks.toml`, baseline | Push de main, diário `0 6 * * *` UTC ou manual; achados novos reprovam. Registra resumo/fingerprints no Supabase `security_scans`, sem valores de segredos no payload. É workflow com escrita externa. |

Os comentários da baseline dizem que achados históricos pertencem ao incidente
de 2026-09-04 e tiveram chaves rotacionadas. A revisão confirmou a referência e
o mecanismo, não a rotação efetiva de credenciais. Branch protection e resultados
recentes de CI também permanecem não verificados.

Comandos locais definidos nas fontes: `npm run test:unit`/`test:coverage` para
Vitest, `npm run test:integration` para Playwright e `npm run check` para
`svelte-check` no frontend; `npm test`, `npm run type-check`, `npm run build`
no backend; `python -m pytest` em `DBA/tests`; Black/Flake8 na raiz.
`frontend/playwright.config.ts` usa Chromium, um worker, sem retries,
`http://localhost:5173` e web server `npm run dev`, reutilizando server existente.
Um `globalSetup` (`tests-e2e/aquecer-servidor.ts`) abre `/` e espera `networkidle`
(até 120 s) antes da suíte: com o Vite frio no CI o primeiro acesso levava ~29 s e
estourava os 30 s do primeiro teste axe (issue #406).
Isto não é configuração de teste E2E contra produção.

`backend/tests-ts/ci-workflows.test.ts` verifica condições do gate, SHA de
checkout, ausência de nome concorrente com `CI` e audit do frontend/backend.
`scripts/deploy/test_verificar_rollout.py` tem sete testes com `commit_no_ar`
substituído; passou nesta revisão com
`python3 -m unittest discover -s scripts/deploy -p test_verificar_rollout.py`.
Essa evidência é local, sem rede, e não comprova publicação real. Não foram
executadas as demais suítes nem builds de imagem nesta revisão documental.

## Atualização agendada de dados acadêmicos

Os workflows abaixo escrevem dados no Supabase e podem também commitar dados
coletados; são automações existentes, não comandos executados nesta revisão.
Usam Python 3.9 e `DBA/scraping/requirements.txt`:

| Workflow | Gatilho | Cadeia implementada |
| --- | --- | --- |
| [scrape_calendario.yml](../../../.github/workflows/scrape_calendario.yml) | Manual ou segunda `0 2 * * 1` UTC | `scraping_calendario_academico.py` → `05_insert_calendario_academico.py`; sem commit de JSON; concorrência serializada. |
| [scrape_ementa.yml](../../../.github/workflows/scrape_ementa.yml) | Manual ou dia 1 do mês, `0 0 1 * *` UTC | `scraping_ementa.py` → `01_insert_cursos_matrizes_materias.py` → tentativa de auto-commit de `DBA/dados/estruturas-curriculares/**/*.json`. |
| [scrape_equivalencias.yml](../../../.github/workflows/scrape_equivalencias.yml) | Manual ou conclusão bem-sucedida de `Scrape Ementa` | `scraping_equivalencias.py` → `02_insert_pre_requisitos_equivalencias.py` → tentativa de auto-commit de `DBA/dados/materias/**/*.json`. |
| [scrape_turmas_lite.yml](../../../.github/workflows/scrape_turmas_lite.yml) / `Fast Sync Turmas` | Manual, conclusão de `Scrape Equivalencias` ou cron `*/30 * * * *` UTC | `jobDecisao` consulta RPC `scraping_turmas_decisao`; se habilitado, scrape → `03_insert_turmas.py` → `04_reconciliar_turmas.py --ano-periodo`. |

Para turmas, disparo manual ignora cadência; encadeamento mensal exige conclusão
`success` e ignora cadência, inclusive modo off. Cron `rapida` passa sempre;
`diaria` passa quando a hora UTC é `03`, permitindo nominalmente as rodadas de
03:00 **e 03:30**, não uma única execução diária. Outras cadências não passam.
Falha da RPC cai para cadência diária e período estimado por mês, com warning.
`run_started_at` precede a coleta e é transmitido à reconciliação. Concorrência
`cancel-in-progress: false` impede simultaneidade deste workflow. A existência
de regras seguras no reconciliador deve ser consultada na documentação de dados;
a tabela aqui descreve apenas a orquestração. Logs de banco que usam service role
são excluídos dos artifacts; só os logs de scraping são publicados.

[dependabot.yml](../../../.github/dependabot.yml) configura npm de backend
semanalmente e GitHub Actions mensalmente, com grupos de segurança/produção/dev.
Frontend está excluído por usar npm lockfile no CI e pnpm lockfile no build da
imagem. `@openai/agents` fica fora do grupo `producao-minor-patch` (SDK 0.x quebra
API em "minor"; #251) e vem em PR próprio. Os dois devem permanecer coerentes; a configuração não comprova que
isso ocorre hoje ou que alertas atuais foram resolvidos.

## Bootstrap e limites dos runbooks

`scripts/setup_env.py` é o bootstrap chamado pelo `package.json` da raiz:
`setup`, `setup:python` e `setup:node`. `get_venv_dir` prefere `venv` existente,
depois `.venv`, ou cria `venv`. `ensure_virtualenv` atualiza pip; `main` instala
requirements consolidados por padrão ou os alvos `--dba`, `--scraping`,
`--agent`. `--node` instala backend e frontend, preferindo pnpm se disponível.
Não cria segredos nem comprova serviços locais prontos. O workspace
`pnpm-workspace.yaml` lista frontend, backend e DBA; CI usa npm separadamente.

Os guias de entrada [CONTRIBUTING.md](../../../CONTRIBUTING.md) e
[DOCKER_README.md](../../../DOCKER_README.md) descrevem agora setup local
rastreado, os três artefatos de produção e a ausência de Compose de
desenvolvimento rastreado. São superfícies acompanhadas por este dossier e
possuídas por `SUB-project`.

`kubernetes_docs/` conserva o helper genérico `deploy_client`, templates de
Docker/workflow/dashboards e guias de digest, registry e observabilidade.
Os READMEs separam esses exemplos do cliente específico em `scripts/deploy/`;
o cliente genérico não carrega `.env` automaticamente nem verifica o commit
público depois do pedido. A configuração do servidor da Deploy API é externa.
Não há
manifests atuais de cluster suficientes para certificar topologia, retenção,
serviços, réplicas reais, endpoints de métricas ou dashboard sincronizado do
NoFluxo. `_deploy_payload` do produto não envia bloco `metrics`.

## Consolidação documental e limites conhecidos

- `AGENTS.md` e os guias de entrada agora descrevem CI elegível, SHA aprovado,
  Buildx/digest e confirmação de versão pública. Referências a caminhos
  ausentes de setup/API e garantias de instalação/retenção/DNS/dashboard foram
  removidas dos guias de infraestrutura.
- Os dois antigos guias em `kubernetes_docs/migration_docs/` foram retirados
  por orientar alvos e fluxo já substituídos. Sua revisão de origem, hash,
  justificativa e destino estão no
  [manifesto de retirada](../_provenance/document-retirement.csv). Esse registro
  preserva rastreabilidade sem promover seus checklists a comprovação de
  migração ou decommissionamento realizado.
- Guias de tooling agora usam `PYTHONPATH=kubernetes_docs`, distinguem os
  parsers genérico/específico e explicam que cache de digest precede confirmação
  de deploy. Os JSONs de dashboard continuam sendo artefatos versionados;
  não há afirmação de importação ou coleta atual.
- Ementa/equivalências mantêm passos de auto-commit de JSON, mas `.gitignore`
  ignora `DBA/dados/**`, exceto `cursos-de-graduacao.json`. O workflow configura
  a tentativa; não prova que arquivos novos desses padrões sejam adicionados.
- `documentacao/testes/pipeline-ci.md` foi alinhado aos filtros de PR e aos
  comandos reais. Configuração local de workflow não comprova resultado de um run
  recente. Branch protection da `main` (configurada no GitHub em 08/10/2026, #163;
  lida pela API, não pelos arquivos do repo): exige Jest, Vitest, Pytest,
  Black + Flake8, Security Scan e Code Quality; sem `enforce_admins` e sem `strict`;
  force-push e exclusão bloqueados.
- `GIT_SHA` é opcional no CLI/config e obrigatório por convenção do workflow.
  Um deploy manual local pode gerar versão sem commit e falhar na confirmação.
- Configuração de audit frontend e a11y continua informativa; o gate automático
  não aguarda os workflows adicionais de segurança. Nenhuma conclusão sobre
  vulnerabilidades atuais foi inferida de comentários antigos.

Atualizações de operação devem começar pelas fontes específicas do produto
(`APPS`, CLI, Dockerfiles e workflows) e registrar separadamente testes locais,
execução de publicação, confirmação de versão pública e aceitação funcional.


## Auditoria operacional e planejamento posterior

As leituras externas de 07–08/10 são registradas separadamente em
auditoria de capacidade (documento local, fora do Git) e
inventário de monitoramento (documento local, fora do Git).
Não alteram o status de revisão de fonte das seções acima. O
plano de monitoramento (documento local, fora do Git)
propõe reutilizar a stack observada, acrescentar métricas/atividade e persistir
histórico isolado. DEC-CAP-001 e DEC-CAP-002 têm implementação `not-implemented`;
SQLite/PVC, R2, dashboards, alertas e testes de carga são contratos propostos,
com gates de identidade, privacidade, infraestrutura e recuperação. Nenhum deploy,
SQL, alteração de cluster ou carga de produção foi realizado para esse plano.


## Monitoramento v1.1 e custos de expansão — 08/10/2026

Alinhamento operacional (documento local, fora do Git)
incorpora os PDFs de agosto/setembro como fontes datadas. Picos de matrícula 5×/10×,
fila, autoscaling, novas IES e SLA cloud são perfis/propostas, não recursos observados.
Vercel/RAGFlow na planilha não substituem o inventário K3s da auditoria.

A hipótese de armazenamento agora inclui 40 sinais/dia, estado de ator de 320 bytes
e coortes de 35 dias (192 bytes por novo cadastro). Teto de séries é global. 10 mil
DAU excedem os 16 GiB úteis da provisão inicial de 20 GiB e pedem novo orçamento;
custo R2 isolado não é custo do monitoramento completo. Nenhum PVC/tier foi mudado.


### Rechecagem documental da base herdada em 12/10/2026

Reconciliação do delta herdado desde o snapshot: workflows atualizam referências de checkout/setup-node/setup-python/cache/artifacts e ações de Buildx/QEMU/retry/paths-filter/auto-commit. Esses diffs alteram versões de ações, sem alterar os gatilhos/gates/argumentos descritos acima. `backend/package.json` também atualiza dependências e Jest. Revisão documental de fonte; resolução das ações, execução CI e compatibilidade dos pacotes não foram verificadas nesta etapa.


### Contratos confirmados do app em 12/10/2026

DEC-STUDY-002 prioriza simuladores/emuladores locais para os testes Android/iOS. Integrações de métricas de lojas serão automatizadas: Apple Analytics Reports API e exports Google Play em Cloud Storage, com desenvolvimento por fixtures e contas não acessadas nesta etapa. Não há Flutter, job novo, deployment ou credenciais configuradas.


### Arquitetura de conteúdo/MCP criticada em 12/10/2026

Ensaios locais propostos cobrem clock/locks, histórico temporal versus release, bytes de tabelas/índices, query latency, outboxlag e timeout/cobrança incerta do provider. Não há alteração de deploy/runtime, chamadas pagas, acesso ao remoto ou capacidade comprovada. Ver [especificação](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md) e [ledger de crítica](../../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md).

Refinamento documental 0.2: taxonomia global independente dos currículos para inventário por área (Matemática/Álgebra Linear), classificação de topic revisions, scope library/adopted e profundidade variável. Casos de 300+ disciplinas/milhares de concursos exigem ensaio próprio; nenhuma capacidade runtime foi medida. Contratos/impactos revisados nesta documentação, sem alteração de código ou SQL.

DEC-STUDY-003 / previsão de volume em 12/10/2026: Contagem CGU orienta cenários futuros2M/10M questões e bytes por componente; payload vetorial não equivale a total DB, nem a capacidade instalada. Ver [previsão CGU](../../nofluxo-dos-estudos/PREVISAO-CGU.md). Sem implementação.


## Fundação editorial implementada localmente — 12/10/2026

Bootstrap Python/CLI cria instância Docker dedicada, portas 58421/58422 e chain study separada da pasta legada. Duas migrations e reruns verificados;71 checks com rollback e clock concorrente passaram. Benchmark até 30k em schema separado. Fonte/scripts não foram publicados/committed/pushed/deployed; stack hosted e outros projetos locais não alterados. Ver [registro e evidências](../../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md).


## Ensaio editorial de retrieval executado — 12/10/2026

Benchmark editorial local e hosted executado em runtime Python 3.12 isolado sobre 110 documentos/400 consultas; sem deploy, SQL hosted ou integração do produto. O ensaio Nano exigiu Transformers 4.57.1, Sentence Transformers 5.1.2 e Torch 2.14.1: a combinação inicial com Transformers 5.19.0 apresentou incompatibilidade. O lock de `scripts/studies/requirements-retrieval.txt` documenta esse ambiente; não é mudança do runtime de produção/Darcy. Chamadas hosted pertencem somente ao ensaio autorizado, com recibos privados e teto por ledger, sem retry.

Ver [método e revisão dos rótulos](../../nofluxo-dos-estudos/RETRIEVAL-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json).


## Rodada Gemini de retrieval executada — 12/10/2026

Rodada Gemini executada no runtime isolado local existente: mesmo corpus 110/gold 400, baseline FTS PostgreSQL temporário READ ONLY e ranking cosine exato, sem HNSW ou deploy. Modelos/providers anteriores só foram reavaliados por caches; os requests novos são Gemini. O runner conserva cap compartilhado, pacing e fence de entrega desconhecida, com retomadas manuais auditadas e sem retry automático. Não houve novas migrations, acesso SQL hosted ou integração do produto; latência HTTP de embedding não é SLO de app.

Ver [método e limites da rodada Gemini](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md) e [resultados estruturados](../../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json).


## Voyage e busca estruturada no plano — 13/10/2026

DEC-STUDY-004 aceita Voyage e incorpora a abordagem de busca. Provider escolhido no plano não implanta índice nem modifica configuração/deployment. Novo ensaio de rerank/lexical/índice reduzido continua planejado; storage/ANN/escala precisam de prova local. Sem novas chamadas pagas ou migrations.

SQL mantém árvore/inventário/contagens; IDs/aliases precedem descoberta semântica. OR-RRF equal-weight não é default após perda de ranking medida. Comparação com lexical/BM25 aprimorado, rerank limitado e índice por tópico/teoria é proposta, sem novos resultados. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Refinamento dinâmico, CGU e validação aceitos — 13/10/2026

DEC-STUDY-005 confirma aprofundar tópicos a partir de questões com split/parenting/remap MCP; CGU primeiro; estados de estudo separados e prerequisites orientativos; Claude atéUS$50/mês; erros30/agregados180; correções invalidam evidência afetada preservando tentativas. Teto Claude US$50/mês requer ledger compartilhado/reservas/usage e janela explícita; não foi configurado no provider nem executado. Cron/retention/worker/deploy não alterados; nenhuma chamada paga nesta rodada.

Fluxos de remap, budget, aprendizagem/offline e dados individuais continuam planejamento, sem nova implementação ou ensaio pago. Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md).


## Trilha CGU, cobertura e simulado aceitos — 13/10/2026

DEC-STUDY-006 escolhe Infraestrutura de TI primeiro, child deficit20 publicado/usável e alertas Telegram futuros, dominado por acurácia, simulado objetivo agora/discursiva depois e provas passadas de referência com IA para variações/gaps. Integração Telegram é requisito posterior, sem credenciais/jobs/envios configurados. Continuidade independe do canal; retry/dedup propostos. Nenhum runtime/deploy ou API paga alterado.

Ver [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Estas mudanças são documentais; implementação/ensaios das novas superfícies permanecem pendentes.


## Domínio fechado e prontidão revisada — 13/10/2026

DEC-STUDY-007: dominado≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Aceite por estágio: local editorial primeiro, depois piloto sintético/alunos e escala. Claude fake local é teste, não gate real; $50 ledger/credencial/runtime necessários para chamada real. Sem DB/provedor/deploy nesta review.

Ver [parecer de prontidão](../../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md), [plano](../../nofluxo-dos-estudos/PLANO.md) e [arquitetura](../../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md). Parecer/intenção não equivalem a novas superfícies implementadas.


## Editorial/MCP local implementado e DEC-STUDY-008 — 13/10/2026

Serviço `backend/src/services/studies/` e adapter `backend/src/studies-mcp.ts` implementados; migrations study003/004 aplicadas só no projeto local isolado. Chaves hashed/escopos, reads library/adopted, manifests/source excerpts, receipts, publish/recover, provenance e ledger global US$50. Fake é teste; avaliação Claude real depende de credencial. Sem endpoint remoto, admin/app, índice Voyage ou envio Telegram. Destinatários de aluno continuam fora do MCP editorial.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8, deadline contínuo e reset Estudos separado de excluir conta global; Na primeira fatia editorial, aluno ainda não estava implementado; o fechamento DEC-STUDY-009 registra a implementação/verificação local atual. Policy de comentários/atribuição/retenção continua separada. Ver [guia implementado](../../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md) e [plano](../../nofluxo-dos-estudos/PLANO.md); testes/limites atuais no guia e registro de execução.

## CGU Infra: primeira população staged — 13/10/2026

98 tópicos terminais dos conhecimentos específicos/98 teorias/1.960 questões originais (20/tópico),33 drafts com revisão independente `gpt-6.1-sol` vinculada aos hashes finais e preview rollback no PostgreSQL local. Head publicado/21 itens legados inalterados; zero provider/publish. Claude API permanece pendente por instrução do usuário. Cada draft parte do mesmo head; merge/rebase e bootstrap semântico legado são gates futuros. Ver [índice de conteúdo/evidência executada](../../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md). Dados/assembler/driver pertencem ao subsistema data; nenhum cliente/app/admin/analytics ou runtime de produção alterado.

## CGU: dataset de desenvolvimento e quatro etapas —13/10/2026

Ingestão cumulativa33 batches, isolamento das21fixtures originais com fingerprint inalterado, medição física/query e split/remap real de20 questões para4 filhos concluídos localmente. Migration study005 aplicada na stack local; `local_review` exige capability/context/enrollment e artefatos Sol aprovados por hash, sem API/semântica. Chave privada específica0600/ignorada.49 testes/4suítes e type-check passaram. [Execução/limites](../../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md). Full-release adoption snapshots amplificam histórico e permanecem gate de escala; aluno/admin/analytics/FSRS/Voyage/hosted fora desta implementação. Dossiers acompanham contratos; dados/scripts pertencem a SUB-data, serviço/MCP a SUB-backend e guard/config a SUB-security.


## Etapas storage e aluno e infraestrutura de regressão —13/10/2026

DEC-STUDY-009 autoriza storage→learner→Flutter→revisão independente. Stack local usa58421/58422 e servidor específico58430;007–009 aplicadas através de guards, semHosted/Edge/Realtime/disparo de deploy. CLI2.116.0 e Flutter3.41.4 são versões do ensaio local.

pipelineCI.yml mantém nomeCI/trigger/permissões/gates do deploy. Acrescenta jobs path-filtered estudos (PostgreSQL/Auth, fixtures, enrollment,40bootstrap/capture tests, rehearsal rollback001–012, todas study suites e type-check) eFlutter(analyze/unit/widget/publicenvfixture). Nenhum secret/API pago, dbpush/reset/link/artefato de credencial.11guards de workflow CI/deploy passaram;127testes study/11suítes sem skips passaram no gate canônico; execução GitHub ainda não realizada, simuladores são gate local separado. [Registro](../../nofluxo-dos-estudos/JORNADA-LOCAL.md). BackendtestesDB padrão semSTUDY_INTEGRATION seguem skipped no job unit; o job dedicado impõe1.

## Fechamento da revisão Estudos —13/10/2026

Configuração CI acrescenta jobs Studies/Flutter,40bootstrap/capture tests e chain001–012, semprovider/Secrets/dbpush/reset/link.11guards CI/deploy e127testes study passaram localmente. GitHub CI/deploy não executados. Simuladores e retenção local são evidências separadas; não há worker hosted. As jornadas iOS/Android completas foram aprovadas e revisadas; o Android main normal preservou auth/cache/evento após force-stop sob indisponibilidade real da API, seguido de ACK/histórico/server exatamente uma vez. Builds normais foram instalados sem defines QA; as quatro senhas sintéticas foram rotacionadas. [Registro atual](../../nofluxo-dos-estudos/JORNADA-LOCAL.md) e [ledger estruturado](../../nofluxo-dos-estudos/JORNADA-VERIFICACAO.json) substituem status pendentes anteriores desta fatia; não promovem fonte/configuração a produção.


## Estudos — revisão da fonte em14/10/2026

Somente localSupabase58421/58422, API58430 e Vite58432 exercitados.18migrations + rehearsalDDLrollback e source/tests não provam hosted. BudgetVoyageUS$0,50/mês eClaudeUS$50/mês separados; lista de tokens/custo não é fatura. Instalaçõeslojas/Telegram/RPGfase2 pendentes; nenhum push/merge/deploy. Ver [roteiro e limites](../../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md) e [gates](../../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json).


## Estudos — ativação local autorizada em14/10/2026

Autorização explícita do mantenedor resolveu o gate anterior.25batches rebased e aprovados por revisão Sol fresh foram publicados somente no Supabase enrolled local:3900questões/196teorias,4096adoções,284nós/196contratos,195folhas com20/1. Taxonomia28 conserva17anteriores; chave temporária exclusiva/shared_write revogada imediatamente, chave regular inalterada. Auditoria READ ONLY preservou fingerprint original e verificou25receipts/jobs local_review/API0. Preset CGU170/5h real passou smoke de Auth/seleção/CAS/clear/score/aprendizagem final. Claude API e vetores incrementais do novo material permanecem pendentes. Registro atual: [ativação e limites](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md); artefatos em `supabase/study-content/cgu-activation-20261014/`. Status bloqueados anteriores são história datada. Sem hosted/push/merge/deploy.


Verificação complementar desta ativação:198regressões backend/20suítes e30capture regressions passaram; iOS/Android executaram o preset normal170/5h com offline/revision/clear/ACK/finish/result, aprovados por crítico de stills/motion sem bloqueios. O captor Android agora confere starttime de PID e trata somente zombie correspondente como encerrado sem sinal. Builds main normais sem defines QA restaurados, bytes privados conhecidos ausentes. Artefatos/limites e runs rejeitados em [registro de ativação](../../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md).


### Estudos: indexação scoped, label e polish —14/10/2026

[Registro da execução e design](../../nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md): indexSubject autoriza chave/subject/head e preserva cache/budget;2.132novos vetores/cobertura4.292, metadata-only root title sem invalidar conteúdos, pesquisa Appllama real e UI Flutter com tokens web.202regressões backend passaram; gates nativos do polish no registro. Sem Claude real ou estado hosted. Owner/consumidores desta área revisados junto da mudança.


### Guia ilustrado dos fluxos Estudos —14/10/2026

[PDF e fonte LaTeX](../../nofluxo-dos-estudos/guia-fluxos/README.md) documentam acesso, estudo, revisão, offline, simulado, comentários, autoria/admin/MCP, manutenção da árvore e telemetria. Capturas reais locais com dados sintéticos, origem e recortes registrados; telas históricas qualificadas e recursos pendentes separados. Documento de apresentação da implementação, sem mudança de runtime nem promoção a produção. Fonte e consumidores desta área conferidos no guia.


### Estudos: segunda revisão visual e movimento — 14/10/2026

[Relatório e evidências](../../nofluxo-dos-estudos/DESIGN-MOVIMENTO-20261014.md) registram a pesquisa Appllama e o polish Flutter: títulos sem duplicação, composição por tokens web, feedback semântico e transições nativas. 77 testes Flutter, 34 regressões do captor e seis jornadas locais aprovadas; builds normais reinstalados com auditoria de bytes privados. Esta atualização do owner/consumidores trata apresentação e testes; contratos de dados, Auth, telemetria, aprendizado e provedores permanecem os documentados. Não comprova deploy ou performance física.


### Estudos: logo do website e guia LaTeX revisado —14/10/2026

[Guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md): PDF de 28 páginas, capturas da segunda revisão e quadros/vídeos de navegação. Wordmark do frontend aplicado a Login/Conta com fonte local e cores dos tokens;79 testes Flutter e 36 regressões de captura aprovados. Corrida ps/proc ao encerrar o recorder Android corrigida com rechecagem limitada e proteção contra PID reutilizado. Builds normais reinstalados. Mudança de marca/apresentação e documentação, sem alteração dos contratos de aprendizado, Auth, editorial ou telemetria. Owner/consumidores revisados nesta superfície.


Refinamento de marca no [guia edição 2](../../nofluxo-dos-estudos/guia-fluxos/README.md),14/10/2026: NOFLX sem UNB; acesso com “dos Estudos”, sem repetir NoFluxo. Sete testes afetados/analyzer e jornadas motion-r11 nas duas plataformas aprovados; PDF e capturas atualizados. Owner/consumidores conferidos; mudança de apresentação local, sem novos contratos de dados ou estado hosted.


[Crítica visual independente dos Estudos](../../nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md),14/10/2026: três subagentes, pesquisa live Appllama e confronto com fonte/capturas. Hierarquia, estados e identidade ainda precisam refinamento; direção proposta, sem alteração de runtime ou contrato. Owner/consumidores revisados; testes técnicos anteriores não encerram aceitação estética.

[Recompensas, caminho e roxo evidente nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md),15/10/2026 (DEC-STUDY-013): Flutter ganha `StudyPalette`, botões 3D, painel de feedback pós-ACK, conclusão com XP/estrelas, caminho em nós sem bloqueios, ofensiva/meta diária e chave "Recompensas"; backend ganha `GET /studies/activity` (`xp-v1`, somente leitura, sem migration) e porta local alternativa 58433. Flutter 127/127, analyzer limpo, `studies-learner` 30/30 com integração local, backend 884 testes; iOS/Android verificados em simulador. Jornadas de integração ajustadas, não executadas. Owner/consumidores revisados nesta mudança.

Atualização 15/10/2026 (tarde), [identidade NoFluxo nos Estudos](../../nofluxo-dos-estudos/DESIGN-GAMIFICACAO-20261015.md): caminho em fluxo com cartões de matéria e conectores ortogonais do site, marcas próprias (ofensiva animada, XP, nível), botões em pílula e respostas com faixa de status. Somente Flutter; backend e contratos inalterados. Flutter 133/133, analyzer limpo, simulador iOS claro/escuro. Owner/consumidores revisados.


### Estudos: CI e runbook de produção, etapa 1 — 16/10/2026

DEC-STUDY-014, [Runbook CGU em produção](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). `.github/workflows/pipelineCI.yml` (job de estudos): o filtro `studies` inclui `supabase/prod-apply/**` e `scripts/studies/ci/**`; novos passos `python -m unittest discover -s scripts/studies -p 'test_build_prod_apply.py'`, `python scripts/studies/build_prod_apply.py --check` (o bundle versionado precisa ser igual à regeneração) e `bash scripts/studies/ci/scratch_checks.sh` (bancos `study_scratch_ci_*` com fixture prod-like, bundle, reaplicação, recusas, `test_content_import.sql` e bundles sintéticos). Mecanismo previsto, não estado servido; execuções no CI não registradas por esta nota. Ensaio local PG 15.8: `scripts/studies/rehearse_pg15.sh` (contêiner só em 127.0.0.1) e `rehearse_prod_import.sh` (URL loopback `study_scratch_*`). Aplicação em produção é manual, via `psql -X` em conexão direta/sessão 5432 (nunca 6543, nunca `supabase db push`); sequência, saídas esperadas, rollback e itens não feitos em [Runbook CGU em produção](../../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md). Nenhum deploy, push ou SQL remoto foi feito. Owner/consumidores revisados nesta mudança.


### Estudos: piloto de Cálculo 1 — 17/10/2026

[Relatório do piloto](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md): leitura produtiva
restrita à ementa MAT0025; seis teorias e exatamente 30 questões do primeiro tópico
em `supabase/study-content/calculo1-unidade1-20261017/`. Verificações offline e revisão
independente executadas. Revisão 2 refez os mesmos 30 itens pelas quatro listas,
quatro imagens do teste e duas fotos da P1; guia geral v3.0 encaminha ao perfil
universitário, com prática deliberada, dificuldade matemática e adaptação ABCDE
explicitadas. Revisão 1 permanece histórica e não é retroaprovada. Sem escrita
em banco, indexação, API paga ou publicação. Scripts/pacote pertencem a data; consumidores
conferidos para parser/learner, leitor Flutter, fonte, segurança e operação.
Snapshot renovado só para os caminhos deste piloto; drift de trabalhos simultâneos
não é promovido a revisão ou aceitação.


### Estudos: unidade 1 de Cálculo 1 concluída — 18/10/2026

Atualiza o escopo do piloto acima: seis teorias e 180 questões (30 por tópico),
180 resoluções destinadas ao aluno e 720 refutações. [Relatório atual](../../nofluxo-dos-estudos/CALCULO1-PILOTO.md).
Guias geral v3.1 e universitário exigem explicações completas. Revisão cega inicial
por tópico e releitura integral após correções têm hashes em `reviews/unit1/` do
pacote. Dois lotes offline encadeados respeitam o limite de 100 conteúdos (96+90).
Parser/learner/ACK e ausência de spoilers foram testados; leitor Flutter/MathJax
renderizado a 320/390 px, com contenção de fórmulas largas. Ementa deriva da consulta
readonly anterior. Sem nova consulta produtiva, SQL, importação, indexação, API paga
ou publicação. Data é dono; consumidores de parser, aluno, leitor, fonte, segurança
e operação foram conferidos. Snapshot só deste escopo; drift simultâneo permanece separado.


### Estudos: composição orientada ao estudo —14/10/2026

[Terceira revisão visual](../../nofluxo-dos-estudos/DESIGN-COMPOSICAO-20261014.md): arte original por tokens web, currículo antes de utilidades, teoria→prática→correção, progresso por IDs canônicos/release compatível, estados vazios e loading reconhecíveis. Owner/consumidores revisados; contratos de dados/Auth/ACK/domínio/analytics continuam os existentes. Evidência de simuladores e source/testes separada de publicação/produção; anterior406df2d21 publicada, revisão atual local. Gates e limites específicos no relatório/ledger.

### Estudos: guia visual edição 3 — 14/10/2026

[Guia PDF e LaTeX atuais](../../nofluxo-dos-estudos/guia-fluxos/README.md): somente a composição atual do Flutter, capturas nativas e quadros de navegação; administração/MCP por esquemas identificados. 28 páginas renderizadas e revisadas, fontes incorporadas e referências resolvidas. Owner e consumidores conferidos quanto à apresentação dos fluxos; esta edição não altera código, contratos, banco, permissões ou estado hosted. Evidências e limites em verification.json; checks do app reutilizados do ledger da composição atual.

### Estudos: provas anteriores e candidato editorial staged —14/10/2026

[Registro e pacote para revisão](../../nofluxo-dos-estudos/CGU-PROVAS-ANTERIORES-STAGED.md):35referências oficiais/gabaritos finais,57propostas (14revisões/43novas) em31tópicos, solves Sol e correções de redação/rating/família. Uma triagem heurística percorreu3.900questões; não se confunde com revisão semântica de todo o banco. Stage/preview/MCP local, chave restrita read/stage/official_import; estado publicado e budget preservados, Claude/API pendente. Owner e consumidores conferidos quanto aos contratos de fonte/família/objetivo, publicação, learning evidence e apresentação; nenhuma mudança runtime do app/backend ou hosted.


### Estudos: benchmark histórico e revisão integral staged — 14/10/2026

[Revisão integral e limites](../../nofluxo-dos-estudos/CGU-BENCHMARK-BANCO-STAGED.md): 46 âncoras oficiais verificadas, 3.900 decisões individuais com revisão final Sol, 3.763 propostas em 39 lotes staged/preview locais e 137 itens mantidos. 2.267 itens mudam enunciado ou alternativas; 94 propostas mudam só proveniência e preservam payload/evidência de aprendizagem. Rubrica por dimensão, objetivos e versões exatos; revisões conscientes das versões anteriores e histórico de rejeições explícitos. O painel intencional não demonstra frequência, holdout, calibração empírica ou fidelidade de prova completa. Banco publicado, budgets, receipts e heads preservados por auditoria READ ONLY; Claude/API pendente, sem hosted/push/deploy. O candidato anterior de 57 propostas permanece separado, com 14 sobreposições documentadas.

Consumidor conferido: staging no projeto enrolled local e preservação do estado publicado/budget. Suite offline usa mocks; proofs reais de banco são distintos. Sem deploy, CI produtivo, push ou alteração hosted.

### Estudos: aceitação focada CGU e guards locais — 15/10/2026

[Registro de aceitação focada](../../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md): o consumidor SUB-ops conferiu a cadeia de compilação, prepare, preview, revisão e publicação local. Os 38 lotes foram publicados no release final `846d5609-2aa8-56a9-aec5-36db88d0fcdd`. A API ficou isolada durante as mutações e foi restaurada depois; o driver não para nem reinicia a API automaticamente. A comparação global das oito tabelas ocorreu antes e depois da cadeia, e a do subject antes e depois de cada lote. O primeiro prepare falhou em leitura, antes de qualquer publicação; recuperação e inspeção posterior permanecem registradas, sem retry cego de publicação.

O helper incremental fixa a campanha e o release, recusa sobrescrever evidências e interrompe o envio se o head ou o conteúdo mudar. Voyage concluiu 4.292 de 4.292 documentos, com 2.788 hashes novos e zero jobs atuais pendentes, em execução ou desconhecidos; incremento do ledger US$ 0,014255 e mensal US$ 0,039345, dentro do teto US$ 0,50. Os before/after de aprendizagem, três sessões dos modos e duas sessões de simulado via API passaram. O prazo de cinco horas foi conferido como configuração; o smoke não aguardou seu vencimento nem respondeu todos os 170 itens.

Aprendizagem nativa r2 passou no Android em 110,156 s e no iOS em 108,465 s, com driver e captura concluídos; os simulados Android e iOS passaram em 79,009 s e 77,731 s. Os pareceres visuais independentes não encontraram bloqueios no escopo observado. A continuação fria Android passou com checkpoint e container preservados, após encerrar os PIDs anteriores; a continuação iOS r3 passou mantendo o checkpoint após timeout de descoberta de VM. O driver de prepare ficou indisponível e o processo original foi observado ausente, sem término explícito pelo host. A restauração normal passou em Android e iOS, sem defines QA nem driver; a revisão independente combinada concluiu 109 checks pass e zero bloqueios. A correção de cache teve 114 testes Flutter, 12 focados e analyzer sem issues. Os helpers duráveis de prova, continuação e restauração têm 29 testes host registrados; a suíte Flutter posterior passou em 125 testes. O scanner de build normal examina bytes completos com marcadores de caso exato em UTF-8/UTF-16 e preserva os IDs distintos de pacote Android/iOS; a prova final agora registra build, instalação preservadora e lançamento de `lib/main.dart` sem defines QA nem driver. Foram zero matches contra 13 valores conhecidos e zero marcadores QA; isso não cobre segredos desconhecidos. Esses resultados são locais; não declaram deploy hospedado. Claude permanece pendente; o fechamento da KB cabe ao root, com inventário, check e snapshot.

A restauração normal iniciou Android PID 7281 e iOS PID 59568. O Android reteve diretório/inode e o iOS reteve inode/bytes SQLite e sidecars, apesar de UUID de caminho distinto; não se exige igualdade textual do caminho quando a preservação de dados é comprovada. As homes renderizadas foram vistas, sem alegar nova execução completa das jornadas.


### Consolidação Estudos — 18/10/2026

Consolidação no repositório privado preserva workflows de validação e a pausa da automação produtiva. Nenhum deploy, SQL, importação ou build de loja foi executado. Ver [registro e limites](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Evidência desta tarefa é integração de fonte e regressão local; os resultados históricos acima mantêm sua data e seu escopo.

### Estudos: runtime produtivo e Cálculo 1 — 18/10/2026

DEC-STUDY-016 e [registro de execução](../../nofluxo-dos-estudos/CALCULO1-PRODUCAO.md):
24 migrations ensaiadas em PG15.8 e aplicadas por bundle com verify_chain full/ok,
role study_learner sem privilégios editoriais, RLS por usuário autenticado e
exclusão de dados de aluno no ciclo Auth. Runtime separado na porta3326, target
explícito studies-api e hostname autorizado; all mantém os três alvos anteriores.
Publicação universitária distingue revisão independente de campanha CGU e sela
seis tópicos/180 questões/seis teorias; guias exigem resoluções para o aluno.
33 verificações de serviço/banco isolado (60 respostas), seis negativas, sete HTTP
com mocks e 1.122 regressões backend passaram. Owner/consumidores revisados para
fonte, SQL, Auth, leitor/app e operação. Os186 conteúdos estão publicados; HTTPS público serve commit4f4f486d1,
27 checks reais de API/60 respostas e uma jornada iOS passaram. Exclusão dos dois
usuários sintéticos preservou o conteúdo. Build normal sem QA instalado/iniciado;
recibos e limites (comunidade/simulados ausentes, sem publicação em lojas) no registro.
Aceitação limitada ao core de estudo; fonte, ensaio e produção têm provas separadas. Drift simultâneo
fora deste escopo permanece preservado.


### Estudos: contexto e proposta na abertura do guia — 18/10/2026

DEC-STUDY-017: o [guia de fluxos](../../nofluxo-dos-estudos/guia-fluxos/README.md)
passa a explicar a reunião relatada pelo mantenedor com a diretora do Centro de
Tecnologia da UFRN, a continuidade do uso durante o semestre e a união com o app
CGU de Otavio. Duas páginas de abertura apresentam prática, explicações,
repetição espaçada e gamificação, além de gratuidade universitária e proposta
futura de R$ 5 por matéria/R$ 15 por concurso. Valores sem periodicidade definida;
sem cobrança implementada. A diretriz de marca registra essa proposta específica,
sem mudar a gratuidade do planejamento acadêmico. Estado final do guia passa a
reconhecer Cálculo 1/API em produção e preserva a origem local das capturas.
Revisão documental dos owners/consumidores; nenhum runtime, pagamento ou deploy
é alterado. Compilação, PDF renderizado e fontes editáveis no recibo da edição.


Reorganização do [guia de fluxos, edição 5](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026: Parte I reúne jornada, design, navegação e movimento do estudante;
Parte II fica ao final, com três páginas que explicam criação de percursos,
referências e guias de IA antes das operações administrativas A01–A07.
Edital oficial/retificações delimitam concursos, com provas identificadas para
calibrar a forma de cobrar; ementa e materiais fornecidos pelos estudantes
orientam cursos universitários. A explicação foi conferida nos guias geral e de
matemática: perfis distintos, resoluções/distratores, revisão cega e publicação
vinculada à versão. Documentação de processo, sem novo upload no app, geração
autônoma, autorização editorial ou runtime implementado. Owner/consumidores
conferidos; capturas e evidências de aplicação conservam seus escopos anteriores.


Expansão do [guia de fluxos, edição 6](../../nofluxo-dos-estudos/guia-fluxos/README.md),
18/10/2026 (DEC-STUDY-018): divulgação nas salas de Cálculo 1 apresenta o app e
o planejamento no site; gratuidade para parceiros, UnB como início pretendido,
pilotos em outros campi e negociação institucional após uso demonstrável.
A proposta de histórico acadêmico explica conferência de instituição/vínculo e
reaproveitamento dos dados na mesma conta do site, com revisão pelo estudante.
Importação existente não comprova autenticidade ou matrícula ativa; elegibilidade
integrada e contratos permanecem propostas. Owner/consumidores revisados: nenhuma
mudança de autenticação, upload, pagamento, runtime ou produção nesta edição.


Transferência complementar para `Documents/GitHub/NoFluxo`, 19/10/2026:
[registro](../../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md). Integrados
runtime/API produtiva e configuração do app dos commits originais 4f4f486d1/7613a2b46,
registro/evidências de Cálculo 1 e guia edição 6, incluindo DEC-STUDY-016–018.
As melhorias já presentes na branch privada e as histórias anteriores foram
preservadas. Owner/consumidores revistos para merge de fonte e documentação;
nenhuma credencial, banco, migration remota ou novo deploy nesta transferência.

## Segurança de comentários do Estudos — 19/10/2026

**CI (derived-code; workflow, não execução).** `.github/workflows/pipelineCI.yml`: o filtro `flutter` inclui `backend/src/services/studies/comment-filter*` e `scripts/studies/generate_comment_filter_dart.py`; o passo `python scripts/studies/generate_comment_filter_dart.py --check` roda nos jobs `testes-studies` e `testes-flutter` (paridade do Dart gerado com o léxico/vetores); `scratch_checks.sh` executa `test_comment_safety.sql` em banco scratch. `deploy_config.py`/`deploy_local.py` tratam `STUDY_COMMENTS_ENABLED` e `TELEGRAM_*` como chaves opcionais, com mascaramento no dry-run, e o frontend recebe `PUBLIC_STUDIES_API_URL` como build arg (`k8s.frontend-svelte.Dockerfile`). Egress para `api.telegram.org` deve ser conferido no primeiro deploy (mensagem de teste).

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **SQL** (migration escrita e exercitada só em bancos locais/scratch), **deploy** (nada publicado), **produção** (nada observado; nada aplicado). Pendências não verificadas: o bundle `supabase/prod-apply/` **não foi regenerado** (aguarda OK do mantenedor; o arquivo presente hoje é `study_chain_4fda74fbaabd.psql`, gerado fora deste trabalho sem 0027/0029 — **não aplicar**; o anterior `study_chain_5e2d19c6c4b2.psql` foi removido sem OK; ver a seção de exclusão de conta); a 0027 **não foi aplicada em produção**; a verificação visual no simulador iOS está pendente; as chaves `TELEGRAM_BOT_TOKEN`/`TELEGRAM_CHAT_IDS` (lista separada por vírgula) estão pendentes (sem elas a flag recusa ligar). Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. Planos: `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md` (desenho, com nota de implementação), `plans/2026-10-19_estudos-comentarios-adendo-producao.md` (v2, vence o plano-base) e `plans/2026-10-19_contrato-funcoes-0027.md` (contrato SQL/TS).
**Ordem de rollout planejada:** (1) implantar o código com `STUDY_COMMENTS_ENABLED` desligado (comportamento atual preservado); (2) o mantenedor aplica manualmente o bundle regenerado no SQL Editor/psql; (3) só então ligar a flag e reiniciar o pod; rollback = desligar a flag (não voltar a imagem para build anterior à allowlist da 0027 depois de aplicada).

## Publicação isolada do curso universitário — 19/10/2026

DEC-STUDY-019 autoriza publicar a expansão após revisão; não autoriza push/merge Git. O checkout isolado da entrega parte de `53743970` e inclui somente curso/preparação e a migration 0028. A cadeia de comentários 0027 e mudanças concorrentes de suporte/comunidade ficam fora desta entrega. O builder e o bundle `study_chain_4fda74fbaabd.psql` devem concordar; nenhuma migration avulsa deve ser aplicada remotamente.

O procedimento de `docs/nofluxo-dos-estudos/CALCULO1-CURSO-PUBLICACAO.md` exige gate editorial estrito, ensaio PG15.8, fotografia real de mapeamento e revisão, dry-run, publicação atômica e comprovação de runtime. `check_calculo1_course_runtime.cjs` é helper de scratch permitido, não um comando autorizado para apontar arbitrariamente a produção. A implantação da API de estudos deve usar commit identificado e o alvo específico `studies-api` no deploy_local; bundle aplicado, rollout e comportamento autenticado são fatos separados. Os recibos locais anteriores usam Auth/HTTP sintéticos. A aplicação/deploy e a jornada produtiva posteriores estão documentados na seção de aceitação abaixo.


Builds locais normais da entrega passaram em 19/10/2026 no checkout isolado revisado: iOS Simulator debug, Android debug APK e TypeScript emitido. O recibo `evidence/build-verification.json` do pacote conserva hashes dos logs/fontes e declara o estado anterior ao commit. Não é comprovação de publicação em loja nem execução do teste nativo contra produção. `check:boundaries` está ausente no frontend desta branch; nenhuma fonte Svelte é alterada no curso. A ausência foi registrada, sem criar script alheio à tarefa.


### Ensaio final do pacote real em scratch — 19/10/2026

O pacote completo passou pelo gate independente de conteúdo e pela revisão dos 28 pacotes de mapeamento, com 31 itens por tópico. Em PostgreSQL 15.8 isolado, `prepare` reverteu a transação, o dry-run completo reverteu preservando os 186 itens originais e a tentativa anterior, a publicação local foi concluída e a repetição retornou `already_published`. Os recibos ficam em `supabase/study-content/calculo1-curso-20261019/production/scratch-*.json`; não são recibos de produção.

O runtime real do serviço do aluno, usando a role `study_learner` nesse scratch, passou 144 verificações: 34 tópicos com 30 questões e uma teoria; 340 respostas aceitas com explicação exata e reenvio idempotente; quatro diagnósticos com 40 respostas; sessão/histórico anteriores preservados; isolamento entre contas; exclusão verificada dos dois usuários de teste e preservação dos 1.054 conteúdos. O ensaio levou 265,557 s localmente; não é medição de latência/capacidade produtiva. O ensaio scratch antecedeu a verificação HTTP/Auth e nativa produtiva registrada na seção seguinte. Fonte, builds, ensaio do banco e disponibilidade pública continuam evidências separadas.

### Aceitação em produção — 19/10/2026

Release `e2118501-0e6e-5f98-9954-4181e812170f` publicada e verificada com API/fonte `5b2ae91`. Recibos sanitizados: `supabase/study-content/calculo1-curso-20261019/production/live-acceptance/`. `deployment-initial-health-pending.json` conserva a primeira falha de comprovação do rollout; `deployment-receipt.json` registra posteriormente o commit correto e a imagem servida. `normal-build-verification.json` confirma builds normais iOS/Android de `lib/main.dart`, sem defines QA; não houve distribuição em loja ou aparelho pessoal.

## Exclusão de conta autoatendimento — 19/10/2026

**Operação.** Nada desta mudança foi implantado ou aplicado. Mecanismos previstos (fonte, não estado servido): a flag `ACCOUNT_DELETION_ENABLED` (padrão `false` em `backend/.env.example`, com `EXCLUSAO_MAX_LOTES` e `EXCLUSAO_JWT_EXPIRY_S`); o job de reconciliação que roda no processo do backend e a passada manual `backend/scripts/reconciliar_exclusoes.ts` (lease de 5 min evita corrida entre pods e o script); o expurgo de `auth.audit_log_entries` por `pg_cron`, cujo `cron.schedule` o mantenedor executa no SQL Editor (script no runbook, não na migração); a ordem de rollout abaixo; rollback = desligar a flag (as funções SQL e a 0029 ficam; não há down migration em produção). O gate local do GoTrue (`backend/scripts/gotrue_gate_local.mjs`) só fala com `127.0.0.1:58421`, tira as chaves do kong local por `docker exec` e nunca lê arquivos de produção. A exclusão pelo Dashboard de um aluno pesado roda o trigger sob `supabase_auth_admin`, sem timeout: operação do mantenedor em janela de baixo tráfego.

Estados distintos (não confundir): **fonte/testes** (existem no checkout; testes presentes, não executados por esta revisão de KB), **ensaio SQL** (renderizações da 0029 em PG 15.8 descartável, registradas no adendo; sem artefato versionado de resultado), **gate local do GoTrue** (`backend/scripts/gotrue_gate_local.mjs`, só `127.0.0.1:58421`; resultado não registrado em artefato versionado), **deploy** (nada publicado) e **produção** (**nada aplicado, nada implantado, nenhuma flag ligada**; o único fato de produção é o conjunto [prod-RO] de 19/10/2026 citado no adendo §0, somente leitura, não repetido por esta revisão). Fatos conhecidos (decisão do mantenedor / Management API somente leitura, 2026-10-19; não verificados por esta revisão): `JWT_EXPIRY` de produção = 3600 s (`EXCLUSAO_JWT_EXPIRY_S=3600`); plano Supabase Pro com backups diários retidos por 7 dias e sem PITR (confirmar a troca de plano no Dashboard antes de ligar a exclusão); provedores de IA só no site: Gemini pago (sem uso para melhoria, logs até 55 dias) e Maritaca (conteúdo descartado após a resposta, logs de erro até 30 dias, logs técnicos 18 meses). Fatos pendentes (só o mantenedor obtém): SMTP próprio/OTP/template "Magic Link" só com `{{ .Token }}` (não legíveis por SQL), conta-sentinela editorial (endereço escolhido: `editorial@crianex.com`; criação pelo mantenedor no Dashboard). Resolvidos em 19/10/2026: payload do `mcp_agent` (lido no código: só termos de busca, texto digitado e dados de catálogo; nenhum id/e-mail/sessão) e preflight de colunas [prod-RO] (achou `ml_risco_scores`, `grade_montador`, `chat_conversas`; cobertas na migração `public` v2.2). **Bundle.** Regenerado com OK do mantenedor em 19/10/2026: `supabase/prod-apply/study_chain_f41da1264b9d.psql` (0001-0021, 0024-0029; `--check` ok). O avulso `study_chain_4fda74fbaabd.psql` foi removido; o `5e2d19c6c4b2` (aplicado em produção) foi removido antes, sem OK, e só existe no histórico git. Nenhum `DEC-*` novo: a intenção só vira decisão após aceitação do mantenedor. **Ordem de produção planejada (adendo v2, linha 4):** API de estudos com a allowlist da 0027 -> migração `public` `20261018_exclusao_conta.sql` no SQL Editor -> backend principal com `ACCOUNT_DELETION_ENABLED=false` -> bundle `study` 0027-0029 -> smoke -> flags. Runbook completo (preflight, sentinela, `pg_cron`, contas demo): `docs/nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md` §11.

Planos: `plans/2026-10-18_exclusao-de-conta-autoatendimento.md` (v3.1, com nota de implementação) e `plans/2026-10-19_exclusao-conta-adendo-producao.md` (v2.1, vence o plano-base).

### Explicações por alternativa e prévia em gaveta — 19/10/2026

[Visualizador de explicações](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): esta fatia acrescenta projeção pós-ACK no serviço e um visualizador Flutter em gaveta inferior. Não requer migration nem nova publicação do curso. O mantenedor aprovou a prévia apresentada e autorizou o novo deploy após os checks; a implantação permanece pendente do recibo operacional, e os recibos produtivos anteriores de Cálculo 1 não provam esta versão. Parser14/14/analyzer0 são evidência local limitada; resultados de backend, renderização e jornadas nativas devem manter seus artefatos e escopos separados. A autorização de deploy não autoriza push Git nem promove fixture sintética a aceitação produtiva; registrar implantação e comportamento público separadamente.

O `.dockerignore` exclui `/nofluxo_estudos/` do contexto dos containers; nenhum alvo Docker consome o app Flutter. A exclusão evita enviar builds/cache nativos ao construir o backend e não altera os binários Flutter nem a projeção de respostas. A fonte foi revisada nesta fatia antes do build/deploy.

### Explicações: projeção API em produção — 19/10/2026

[Recibos produtivos e limites do visualizador](../../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): deploy via `deploy_local`, health observado às 11h25 e smoke concluído às 11h29 de 19/10/2026 (Brasília). A imagem `sha256:6f3482961566623141db3ac65de29d447921a9d1b56d5e865018cb65022e843f` conserva exatamente as nove camadas da base `sha256:6d1c053bebd94a0e24475061ce393db11cdc0aae64532e999e5de5591b0c8066` e adiciona só o `learner.js` compilado de `7acfca6`; configurações idênticas salvo `GIT_COMMIT`. O Dockerfile/plano e a comparação da base estão versionados. O health identifica a revisão dessa funcionalidade e não um backend integralmente reconstruído do checkout. Smoke autenticado e limpeza passaram; builds debug nativos são evidência local separada e não publicação em lojas.

### Cálculo 1: piloto local de soluções corretas por etapas — 19/10/2026

[Piloto local de 30 soluções corretas](../../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): pacote local com gate de revisão antes de ampliar o formato, sem novo deploy, conteúdo publicado ou migration. O recibo de renderização cobre 224 blocos/766 SVGs em dois perfis; testes e checks finais ficam vinculados ao candidato congelado. Não promover a disponibilidade do visualizador anterior a publicação dessas novas soluções. Logs brutos ignorados permanecem fora do versionamento; não há atualização do PDF de fluxos nesta fatia.


### Cálculo 1: curso completo com resoluções corretas por etapas — 19/10/2026

DEC-STUDY-022 autoriza publicar depois dos checks e push para `nofluxo-dos-estudos` no novo NoFluxo. O publicador `publish_calculo1_steps.cjs` distingue prepare/dry-run com rollback, publicação e repetição idempotente, guarda cabeça esperada e exige todos os recibos. A revisão dos 34 documentos SQL reais passou; a otimização em lote conservou bytes idênticos dos pacotes. Migration/publicador/builder e seu bundle final têm hashes nos recibos.

A ordem operacional é implantar a ponte API com allowlist superset e esperar imagem única pronta; depois aplicar 0030, publicar conteúdo e executar smoke autenticado. Não retornar a uma imagem sem o helper/allowlist depois da migration/publicação. Ensaios locais passaram 28 checks SQL, 48 testes de builder, cadeia vazia/replay e curso real; lock local18,721s, gate antigo467ms/novo1.238ms. Esses tempos não são capacidade produtiva. O adaptador privado fez quatro testes offline e dry-run produtivo somente leitura, sem build/push de imagem nem alteração de configuração até o recibo atual. Deploy, publicação e aceitação produtiva continuam pendentes.

[Registro, recibos e limites](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).

A raiz `.dockerignore` passa a excluir `.env*` e `**/.env*` de todo contexto Docker, incluindo arquivos de produção em qualquer profundidade. A alteração não copia nem exporta credenciais.


#### Execução produtiva das resoluções corretas — 19/10/2026

A atualização posterior à fonte local foi implantada pela imagem imutável
`sha256:d9e8b3894a97c8a5278f570812b3a608f29c868627435405209514a8ddfde46d`,
fonte `855a221cc19deaf76ecb5b73af2eb253da7c4549`, preservando configuração fora da
imagem e comentários/moderação. Migration 0030, prepare/dry-run com rollback,
revisão operacional, publicação da release `1bcb8345-4c45-5b65-8845-67f2f37d3e87`,
repetição idempotente e releitura têm recibos separados. O dry-run teve lock de 42,253 s
e a publicação 42,489 s; não há garantia de interrupção zero ou de duração máxima.
Os dez fingerprints produtivos eram de tabelas vazias; a preservação com histórico
não vazio foi exercitada separadamente no scratch.

O smoke autenticado passou 34 tópicos/1.020 questões públicas sem spoilers e 68 respostas
(34 corretas/34 erradas), cada uma com a resolução e quatro refutações exatas, além
de replay, recuperação, histórico e isolamento. A consulta usou `limit=100` para 68 registros, sem
travessia de múltiplas páginas nesta execução. Duas contas sintéticas
foram excluídas e a limpeza foi verificada. A amostra de feedback é de dois itens
por tópico; revisão matemática/mapeamento dos 1.020 e renderização estática integral
continuam evidências próprias. Nenhuma publicação em loja ou nova jornada nativa
autenticada produtiva foi realizada. DEC-STUDY-022 está `verified-production` para
API e conteúdo; os estados pendentes na seção anterior descrevem o checkpoint
de fonte anterior à execução.

[Recibos e limites finais](../../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md).


### Cálculo 1: carregamento e hashes canônicos em lote — 20/10/2026

Fonte `f01c415054b56a1d51febaa108b3c50c62df6534`, imagem `sha256:1612fd5d4cbb2986bdffb50378f8921ad0985ec34f468b478c45fed1d0ce9434`: 90 arquivos compilados exatos em ambas as plataformas; só learner.js difere da imagem anterior. Rollout confirmou réplica atualizada/pronta, health e configuração fora da imagem preservados. Migration 0031 aplicada em 2.304 ms. Três pares HTTP concorrentes por etapa, mesma conta, mediana 6.947,738→2.085,242 ms; redução 69,99%, incluindo primeiro par posterior 4.100,055 ms. É amostra pequena sem SLA/capacidade. Smoke funcional e limpeza passaram; sondagem JIT não causou mudança de configuração.

[Registro focado e recibos](../../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md).


## Revisão de primeiro acesso e prévia CGU — 2026-11-01

Trabalho isolado em `codex/estudos-first-login`, base `c05b0ea20`, repo ativo `Crianex-Org/NoFluxo`. Commit `ca682a27a` recupera fonte móvel distribuída 1.0.2 antes do novo onboarding; não reconcilia automaticamente todo o backend social com main. Prévia CGU tem aplicação aditiva de 0032, staging/lotes, selo igual ao ensaio e rollback por desabilitação, preservando progresso. Nenhum novo EXECUTE learner, portanto a migração é compatível com a imagem anterior. Deploy previsto somente do Studies API, após PR/checks, sem merge; nenhuma mudança do frontend, backend geral, lojas ou retenção global. Antes produtivo: 29 migrations com hashes iguais, Cálculo 1/head/hash congelados no recibo.

Detalhes e limites: [primeiro acesso](../../nofluxo-dos-estudos/PRIMEIRO-ACESSO.md) e [prévia CGU](../../nofluxo-dos-estudos/CGU-PREVIA-PRODUCAO.md). Esta nota revisa apenas os caminhos desta entrega; não renova evidência de áreas alheias.


## Verificação local de carregamento/retomada Flutter — 02/11/2026

A mudança de sessão e reutilização de leituras está no cliente `nofluxo_estudos`; não exige endpoint ou migration novo. Os testes nativos usam somente contas, transporte HTTP e banco sintéticos, com transições de lifecycle pelo binding. Build debug/simulador, testes e capturas não comprovam latência ou FPS de release, publicação em loja nem funcionamento da versão instalada pelo usuário. Nenhum push, merge ou envio de binário faz parte desta fatia. [Recibos e limitações](../_provenance/LOADING_RECOVERY_20261102.md).


## Superfícies das respostas e rolagem da explicação — 02/11/2026

Verificação local de superfícies MathJax e fim da explicação usa builds debug e fixtures sem conta/rede produtivas. As capturas verificam claro/escuro e escala 2×; não medem FPS de release em aparelho físico. A entrega é commit local, sem push, merge, implantação ou envio às lojas.

[Revisão delimitada e evidência](../_provenance/READER_SURFACES_20261102.md).

Pós-voo da prévia CGU, 02/11/2026: publicação e rollout verificados após CI, com o mesmo selo do snapshot. Catálogo autenticado retorna CGU (validação pendente) e Cálculo 1; o curso anterior, sua taxonomia e os dados de estudo foram preservados. Namespace separado para as taxonomias locais evita sobrescrever dependências publicadas. Somente o Studies API recebeu nova imagem; UI de primeiro acesso ainda é fonte local e não houve submissão de loja ou merge. [Recibo delimitado](../../nofluxo-dos-estudos/evidence/cgu-production-20261102.json).


Preparação da entrega Estudos 1.0.3/build24 (02/11/2026): integra as correções de
carregamento/sessão e leitor/explicações com a base de primeiro acesso. Push e
submissão às lojas autorizados pelo mantenedor. Evidência de fonte/testes,
artefatos assinados e estados de loja são distintos; ver
[recibo delimitado](../_provenance/STORE_RELEASE_1_0_3_20261102.md).

Pós-voo 1.0.3/build24: Apple `WAITING_FOR_REVIEW` com liberação automática após
aprovação e Google production24/commit aceito, hash do bundle conferido.
Disponibilidade pública depende das lojas; [recibo](../../nofluxo-dos-estudos/store/release-receipt-20261102-1.0.3.json).


## Transcrição de provas — revisão delimitada de 02/11/2026

Piloto local de transcrição: 30 testes offline, Black e Flake8 nos dois arquivos novos; oito chamadas reais dentro do teto US$20. Sem deploy, migration ou publicação de conteúdo. O ledger SQLite é local; integração com limite mensal editorial, cancelamento/distribuição e operação hospedada não foram aceitos por este ensaio. Ver [desenho e limites](../../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md) e [recibos do piloto](../../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json). A data desta nota não renova a revisão integral do dossier.


## Fluxo completo de transcrição — revisão delimitada de 02/11/2026

Consumidor conferido para a distinção entre ferramenta local, testes e runtime publicado. A extensão gera arquivos revisáveis e mantém o orçamento cumulativo anterior; não modifica workflow/container, não faz push/deploy, não importa banco nem submete lojas. Verificações de KB têm falhas de inventário/links já existentes neste checkout, registradas separadamente. Ver [implementação, comandos e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). A nota não renova a revisão integral do dossier.


## Questões de perícia — revisão delimitada de 03/11/2026

Publicação das 182 questões usa cadeia SQL com ledger (0033), preflight de hashes/clock/alvo, ensaio isolado e pós-voo separado. Flutter 1.0.4/build25 incorpora o leitor de figuras; envio às lojas e disponibilidade pública exigem recibos distintos.

[Contrato, fontes e limites](../../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md). Esta nota não renova a revisão integral do dossier.


## Concursos e estatísticas — revisão pontual 04/11/2026

A imagem produtiva observada omite os módulos de prévia CGU. O guard de rollout de Studies API passa a exigir maintainer_preview além do SHA. Imagem nova construída apenas localmente; transferência ao build host recusada pela revisão automática. Rollout API antes da migration 0035, depois backfill e smoke; nenhuma loja submetida. Esta revisão não renova o restante do dossier. [Contrato e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Complemento de gráficos (04/11/2026): O complemento de gráficos foi validado localmente e não dispara transferência, publicação de imagem ou submissão de loja. O pedido de rollout anterior continua separado; não houve nova tentativa da ação recusada. [Contrato](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md).


Pós-voo Estudos 1.0.5 (04/11/2026): deploy-local específico `studies-api`,
0035 e backfill 3 provas/182 questões/253 vínculos verificados; catálogo CGU
restaurado, conteúdo/heads/nós preservados e smoke autenticado limpo. Apple
substituiu a revisão 1.0.4 por 1.0.5/build26 (`WAITING_FOR_REVIEW`, liberação
após aprovação); Google aceitou a submissão produtiva build26. Fonte, API/SQL,
loja pública e merge são evidências distintas; esta nota não renova outras áreas.
[Recibo e limites](../../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md#pós-voo-produtivo--04112026).


## Project Agave — alteração pontual de identidade (04/11/2026)

DEC-STUDY-031 renomeia somente o app de estudos e suas referências visíveis,
preservando design tokens, fontes, ícone, navegação e identidade de instalação.
Nome em Android/iOS, wordmark, consentimento, suporte/regras/privacidade e
materiais das lojas foram alinhados na fonte. IDs OAuth, banco local, chaves de
autenticação e a conta compartilhada não mudam. A seleção de IPA valida um único
artefato independentemente do nome do arquivo, mantendo os guards existentes.
[Escopo, testes e limites](../../nofluxo-dos-estudos/PROJECT-AGAVE.md). Versão
1.0.6/build27 preparada localmente; nenhuma nova submissão/implantação nesta fatia.
Esta revisão não renova o restante do dossier.
