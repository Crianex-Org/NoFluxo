# NoFluxoUNB — Backend

API Express 4 em TypeScript, com Supabase e integração HTTP com
[`mcp_agent/`](../mcp_agent/README.md). A imagem declarada em
[`k8s.backend.Dockerfile`](../k8s.backend.Dockerfile) usa Node 20.
Este README descreve o código; domínio, revisão publicada, provedores disponíveis
e migrations aplicadas exigem verificação no ambiente.

A referência canônica é o [dossier Backend e Motor 2](../docs/kb/subsystems/backend-api-and-motor2.md),
com inventário completo de rotas, contratos, fontes e limitações. Consulte também
os dossiers de [IA](../docs/kb/subsystems/darcy-ai-orchestration.md),
[segurança](../docs/kb/subsystems/auth-security-and-privacy.md) e
[dados/schema](../docs/kb/subsystems/data-ingestion-and-schema.md).
Na raiz, use `npm run kb:query -- "<pergunta>"` antes de explorar outra área.

## Desenvolvimento local

Execute os comandos nesta pasta:

```bash
npm ci
cp .env.example .env   # apenas na configuração inicial; preserve um .env existente
# Preencha a configuração local antes de iniciar.
npm run dev
```

[`src/index.ts`](src/index.ts) carrega `backend/.env` antes dos serviços.
[`SupabaseWrapper.init`](src/supabase_wrapper.ts) exige `SUPABASE_URL` e
`SUPABASE_SERVICE_ROLE_KEY`. Guarde credenciais em `.env` fora do Git.
`PORT` determina a porta Node: o exemplo usa 3325; o fallback do código é 3000.

`npm run dev:full` inicia Node e Python por [`scripts/dev-full.sh`](scripts/dev-full.sh),
compartilhando o ambiente local. O script usa `uvicorn api_producao:app` na porta
**8000**; requer dependências Python instaladas conforme o README do `mcp_agent`.
`SabiaService` usa `SABIA_API_URL`, com fallback `http://localhost:8000`.

Para compilar e executar a saída TypeScript:

```bash
npm run build
npm start
```

## Rotas e fontes

O router registra caminhos `/{controller.name}/{route_name}`, sem prefixo `/api`
no Express. Um proxy pode mudar o caminho externo.

| Área | Fonte / exemplos |
|---|---|
| Catálogo | [`cursos_controller.ts`](src/controllers/cursos_controller.ts), [`materias_controller.ts`](src/controllers/materias_controller.ts): cursos e consulta de matérias |
| Perfil | [`users_controller.ts`](src/controllers/users_controller.ts): criação ligada ao token e consulta do próprio email |
| Fluxograma | [`fluxograma_controller.ts`](src/controllers/fluxograma_controller.ts): consulta pública, casamento de JSON extraído, integralização, gravação e remoção de dados |
| Planejamento | [`PlanejamentoController.ts`](src/controllers/PlanejamentoController.ts): `gerar-plano`, `chat`, `modulo-livre-sugestoes` e três rotas `preferencias-grade-*` |
| Análise/assistente | [`assistente_controller.ts`](src/controllers/assistente_controller.ts): analyze RAGFlow, analyze Sabiá normal/SSE, chat, cota, health e consulta de turmas/pré-requisitos |
| Chat persistido | [`chat_controller.ts`](src/controllers/chat_controller.ts): `POST /chat/send` |
| Probes | `GET /health`: processo e commit; `GET /ready`: Supabase com prazo de 2s e estado de desligamento |

O fluxo frontend de histórico faz parsing local de PDF e usa a RPC Supabase
`casar_disciplinas`. Também permanece registrado `POST /fluxograma/casar_disciplinas`
no Node: recebe **JSON já extraído**, sem parsing de PDF. Upload de fluxograma
recebe JSON e faz insert em `dados_users`; delete remove a linha do aluno.

## Autorização, planejamento e IA

O cliente Supabase do backend usa service role. Rotas pessoais precisam validar
identidade no handler: [`Utils`](src/utils.ts) verifica o token e, quando exigido,
o par token/`User-ID`. As rotas de perfil derivam email/`auth_id` do token.
Não presuma autenticação em todo endpoint: catálogo e algumas consultas são públicas.
Helmet, CORS, limites de corpo e rate limits ficam em `src/config/` e no bootstrap.

`POST /planejamento/gerar-plano` monta dados persistidos (`dados_users`, matriz,
matérias, requisitos, equivalências e oferta) e chama
[`gerarPlanoCompletov2`](src/services/plano_formatura.service.ts).
O histórico efetivo vem de `fluxograma_atual`: APR/CUMP e a projeção de MATR,
com slots genéricos de CH optativa/complementar. Embora o parser de entrada aceite
`completedCodes` e `materiasFaltantes`, esses campos não substituem o lookup/histórico
no caminho v2 atual. O resultado é uma estimativa heurística; há fallbacks de
alocação, incluindo escolha solo quando o grupo de co-requisitos não cabe.
Não há garantia universal de satisfação de todos os limites/co-requisitos.

Os caminhos de IA coexistem:

- `assistente/analyze` usa RAGFlow; `analyze-sabia` e `analyze-sabia-stream` usam
  [`SabiaService`](src/services/sabia.service.ts) como ponte para o Python.
- `assistente/chat` e `planejamento/chat` usam
  [`PlanejadorAgenteService`](src/services/planejador_agente.service.ts) e Tool Registry,
  com até 5 iterações e 20 mensagens do histórico enviado pelo cliente.
- `chat/send` usa o SDK `@openai/agents`, orquestrador/atuadores e
  [`SupabaseSession`](src/services/chat/supabase_session.ts); o histórico é persistido
  em `chat_sessions`/`chat_items`, com sessão derivada do usuário do token.

### Provedor de IA e custo

Desde 13/11/2026 o modelo de `assistente/chat`, `planejamento/chat`, `chat/send` e da
classificação de dificuldade é a **Claude (Anthropic)**, pelo SDK oficial. As rotas
`analyze-sabia*` continuam na Maritaca, via serviço Python.

- **Configuração:** `ANTHROPIC_API_KEY` no `.env` (secret de mesmo nome no deploy).
  Modelos em [`config/claude.ts`](src/config/claude.ts): padrão `claude-haiku-5-5`
  para agente e classificação, trocáveis por `CLAUDE_MODEL_AGENTE` e
  `CLAUDE_MODEL_CLASSIFICACAO`. Sem a chave, as rotas de chat respondem 503.
- **Filtro de escopo:** nos três chats (`/chat/send`, `/assistente/chat`,
  `/planejamento/chat`), depois da cota e antes do agente, a Claude
  (`CLAUDE_MODELS.FILTRO_ESCOPO`, Haiku com esforço baixo; `CLAUDE_MODEL_FILTRO_ESCOPO`
  troca) responde só `0` (acadêmico) ou `1` (fora). Precisa de `ANTHROPIC_API_KEY`. Fora do escopo a
  rota devolve a recusa padrão com `foraDeEscopo: true`, sem montar contexto nem
  chamar o agente; a pergunta conta na cota. Falha do filtro deixa seguir
  (fail-open). `DARCY_FILTRO_ESCOPO=false` desliga.
- **Memória do chat:** a consolidação de `chat_sessions.memoria`
  ([`chat/memoria_aluno.ts`](src/services/chat/memoria_aluno.ts), rota `chat-memoria`
  no log) também usa a Claude (`CLAUDE_MODELS.CLASSIFICACAO`) desde 19/11/2026.
- **Código:** [`llm/claude_chat.ts`](src/services/llm/claude_chat.ts) (planejador e
  classificação) e [`chat/claude_agents_model.ts`](src/services/chat/claude_agents_model.ts)
  (adaptador para o SDK `@openai/agents`).
- **Cache de prompt:** três pontos por chamada (fim das tools, fim das instruções,
  fim da conversa). Gravação custa 1,25× e leitura 0,1× do preço de entrada.
- **Rastreamento:** cada chamada grava uma linha em `ai_usage_log`. `prompt_tokens`
  é a entrada **equivalente a preço cheio** (cache já ponderado, em
  [`llm/claude_usage.ts`](src/services/llm/claude_usage.ts)), `total_tokens` são os
  tokens reais, e `cache_read_tokens`/`cache_creation_tokens` guardam o detalhe.
  O custo do dashboard admin é `ai_usage_log × ai_pricing`, em dólar. As ferramentas
  chamadas pelo planejador vão para `ai_tool_calls` (nome, duração, tamanho do
  resultado, vazio/erro; sem argumentos nem conteúdo).
- **Perguntas mais feitas:** um job
  ([`perguntas_temas_job.ts`](src/services/perguntas_temas_job.ts), a cada 6 h, fora
  do caminho da resposta) classifica por tema o trecho já gravado em
  `ai_usage_log.request_excerpt` e grava só o tema em `ai_pergunta_temas`. Textos de
  botão do site e respostas curtas são resolvidos sem modelo; o resto vai em lotes de
  40 para o modelo de classificação (rota `perguntas-temas` no log). Trecho com dado
  pessoal tem o texto apagado do log. O dashboard admin lê `get_ai_perguntas_metrics`.
- **Migrations:** `20261113_ia_claude_precos_saldo.sql` (preços, moeda e saldo),
  `20261113b_ia_observabilidade.sql` (colunas de cache e `ai_tool_calls`) e
  `20261116_ia_perguntas_temas.sql` (temas das perguntas).
- **Modelo novo:** precisa de linha em `ai_pricing`, senão entra como custo zero e
  aparece no alerta "sem preço" do dashboard.
- **E2E com chamadas reais:** `npm run ia:e2e` roda perguntas de aluno pelo
  planejador, confere ferramenta chamada, recusa de fora de escopo e se os tokens
  registrados batem com os cobrados; gasta crédito (centavos de dólar) e escreve o
  relatório em `e2e-relatorios/` (fora do git). A busca por nome ou tema depende do
  `mcp_agent` no ar.
- **Busca de disciplinas com dados reais:** `npm run ia:busca` mede a busca da
  Darcy (optativas esperadas, módulos livres com turma, genéricas e latência) com o
  aluno de `IA_E2E_ALUNO_EMAIL`; `-- --bruto` imprime também o ranking por vetor.
  Só leitura: chama o `mcp_agent` (`/buscar-materias`) e o banco do `.env`, gasta
  embeddings do Gemini (centavos), não chama a Claude. O relatório vai para
  `scripts/out/` (fora do git).

Perguntas pagas dessas rotas exigem login, verificam teto de custo e reservam cota
via [`ia_acesso.ts`](src/utils/ia_acesso.ts); falha tenta estornar. `/turmas COD` nos
chats legados consulta o banco sem LLM/cota. A cota de perguntas **não cobre todo
gasto de IA**: gerar plano pode avaliar dificuldade, chamar LLM e escrever no
catálogo; `modulo-livre-sugestoes` pode gerar embeddings sem reserva diária, sem
verificação do teto global e sem o limiter adicional das rotas de pergunta.
Limites, falhas de contabilização e revisão dos atuadores estão detalhados na KB.

## Verificação local e schema

Comandos declarados em [`package.json`](package.json):

```bash
npm test                 # Jest/ts-jest: tests-ts/ e src/**/__tests__/
npm run test:coverage
npm run test:orquestrador # sessões, fase 2 e revisão fase 3
npm run type-check       # tsc --noEmit
npm run lint
```

A existência dos testes não confirma resultado atual ou comportamento publicado.
Specs em `../docs/` são referências de intenção; use a KB para a implementação.

- `src/index.ts` — entrada; `src/controllers/` — rotas por domínio
  (`fluxograma_controller.ts`, `PlanejamentoController.ts`, `assistente_controller.ts`,
  `chat_controller.ts`, `cursos/materias/users`).
- `src/services/` — regras de negócio: `plano_formatura.service.ts` (Motor 2),
  `sabia.service.ts` (ponte com o mcp_agent), `services/chat/`, `services/agente/`.
  Specs do Motor 2 e do orquestrador de chat em `docs/` na raiz do repo.
- `docs/` (desta pasta) — dumps do schema Supabase (`database_schema.json`,
  `database_functions.sql`, RLS, triggers), gerados com `npm run export-schema`;
  o baseline de migration gerado vai para `supabase/migrations/` na raiz do repo.

### Analytics de uso (#353)

`POST /analytics/acesso` (`controllers/analytics_controller.ts`,
`services/analytics/acessos.ts`) recebe `{ rota }` a cada tela aberta no
frontend e responde `204` antes de gravar. A rota é o padrão do SvelteKit
(`/meu-fluxograma/:courseName`), nunca a URL. Com Bearer válido, o usuário entra
no DAU como `HMAC-SHA256(ANALYTICS_HASH_SECRET, "dia:id")`, que muda a cada dia.
Tem limite por IP próprio (`RATE_LIMIT_ANALYTICS_PER_MIN`, padrão 120), fora do
global. Os contadores ficam em `analytics_acessos_dia` / `analytics_usuarios_dia`
(migration `supabase/migrations/20261117000000_analytics_acessos.sql`), e o
dashboard admin lê pela RPC `get_analytics_acessos`.

- `ANALYTICS_HASH_SECRET` (≥ 32 caracteres) precisa estar no secret do GitHub e
  chega ao pod pelo `deploy.yml`. Sem ela, os acessos contam por rota, mas o DAU
  fica em 0.
- Sem a migration, o backend avisa uma vez no log e descarta os acessos.

O parse de histórico em PDF **não passa pelo backend**: é client-side no frontend
(`pdfjs-dist`) seguido da RPC `casar_disciplinas` no Supabase. O antigo serviço
Python `parse-pdf/` e a UI manual `testes-web/` foram removidos na reorganização
(fase 3); o histórico está no git.

`npm run export-schema` executa [`scripts/export_schema.ts`](scripts/export_schema.ts):
consulta o Supabase configurado e sobrescreve os snapshots em `backend/docs/`
e o baseline `supabase/migrations/latest_init_from_export.sql`.
Não roda no startup e não aplica SQL no banco. A geração do baseline atualmente
ocorre independentemente de flag. Execute apenas para uma atualização intencional
dos artefatos; export existente não comprova schema/migrations de produção.
