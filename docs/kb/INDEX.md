# Base de conhecimento do NoFluxoUNB

Mapa canônico interno do checkout. Comece pela pergunta, abra o dossier e confira
os símbolos citados. Revisão inicial em **2026-10-07**, branch `feat/new-docs`,
HEAD `c57fb02cc1b2ea3dd920a2566d01b66c6ef7f7a7`, com limpeza/revisão adicional em
**2026-10-08**. Fonte revisada não comprova
deploy, disponibilidade de provedores, migrations aplicadas ou aceitação do produto.

| Pergunta ou mudança | Dossier principal | Contratos relacionados |
|---|---|---|
| Visão geral, camadas, navegação da documentação, manutenção KB | [Projeto e documentação](./subsystems/project-and-documentation.md) | Todos |
| Telas Svelte, sessão, fluxograma, conexões, PDF, exportação, PWA | [Frontend e planejamento acadêmico](./subsystems/frontend-and-academic-planning.md) | API, dados, segurança |
| Endpoints Express, Motor 2, geração de plano, matching, proxy de chat | [Backend e Motor 2](./subsystems/backend-api-and-motor2.md) | Frontend, IA, dados, segurança |
| Darcy, FastAPI, orquestrador, embeddings, Maritaca, grade e RAG | [Orquestração de IA](./subsystems/darcy-ai-orchestration.md) | API, dados |
| SIGAA, currículos, scraping, expressões, parser Python, migrations/schema | [Dados e schema](./subsystems/data-ingestion-and-schema.md) | API, frontend, IA |
| CI, testes, Docker, K3s, bootstrap, probes, verificação de rollout | [Deploy e operações](./subsystems/deployment-ci-and-operations.md) | Segurança, todas as camadas |
| JWT, anonimato, administração, RLS, service role, uploads, privacidade | [Autenticação e segurança](./subsystems/auth-security-and-privacy.md) | Todos |

## Nofluxo dos Estudos — plano e fundação local

[Autoria de aulas em português](../../scripts/studies/theory_lessons.py) e
[publicação guardada](../../scripts/studies/prepare_theory_publication.py): uma
aula original por tópico, dois ou mais exemplos, referências/edições e revisão
Claude separada, com cap compartilhado de US$20. Migration0034 guarda evidência
privada de revisão; o leitor e os downloads existentes entregam a teoria junto
às questões alinhadas, sem alterar suas revisões. Autoria, ensaio, publicação e
observação nativa são evidências distintas, registradas nos recibos da campanha.

[Transcrição completa de provas — 02/11/2026](../nofluxo-dos-estudos/TRANSCRICAO-FLUXO-COMPLETO.md):
extensão local com reconciliação de gabarito, Voyage/top60/Jev, resolução separada,
revisão e exportação. Inclui os ensaios nativos de fluxo completo e comparação de
provedores, com retenções editoriais explícitas e sem publicação. Após os ensaios,
Claude permanece adotado para os passos LLM ([DEC-STUDY-027](../../PROJECT_WIDE_DECISIONS.md));
Voyage/top60/Jev permanecem nos passos de recuperação e identificação de conteúdo.

[Rascunho do app Flutter](../nofluxo-dos-estudos/PLANO.md): árvore didática,
repetição espaçada, MathJax, MCP de autoria, admin web, observabilidade e RPG na fase 2.
Escopo aceito em DEC-STUDY-001–011; Voyage4/512, Claude atéUS$50/mês; CGU Infraestrutura de TI primeiro, simulado objetivo agora, Cálculo/discursiva depois. Split/deficit20 não bloqueante com Telegram posterior; dominado≥80% nas últimas10 tentativas incluindo repetição. Status dos contratos N01–N15 em OPEN-STUDY-001.
[Conexão Appllama](../nofluxo-dos-estudos/CONEXAO-APPLLAMA.md): servidor OAuth verificado com ferramentas reais em14/10; [pesquisa e polish Flutter](../nofluxo-dos-estudos/DESIGN-APPLLAMA-20261014.md).
[Arquitetura de conteúdo e MCP](../nofluxo-dos-estudos/ARQUITETURA-CONTEUDO-MCP.md): modelo relacional, taxonomia global por área e currículos de profundidade variável, adoções versionadas, inventários exatos, autoria com validação e busca estruturada/semântica com Voyage escolhido e benchmark editorial limitado; rerank/lexical/BM25/índice reduzido ainda são ensaios planejados. [Revisão adversarial](../nofluxo-dos-estudos/REVISAO-ARQUITETURA-CONTEUDO.md): três rodadas e correções; fundação relacional e benchmark físico locais agora executados; MCP/índice Voyage integrado localmente; escala completa pendente.
[Previsão CGU](../nofluxo-dos-estudos/PREVISAO-CGU.md): contagem de 473 folhas de edital, regra de vinte questões e cenários de granularidade/reuse; [dados](../nofluxo-dos-estudos/CGU-CONTAGEM.json).
[Implementação local](../nofluxo-dos-estudos/IMPLEMENTACAO-LOCAL.md): duas migrations, cinco tópicos/100 questões/5 teorias, 71 checks e medição física até 30k cópias. [Retrieval executado](../nofluxo-dos-estudos/RETRIEVAL-TESTES.md):110 documentos/400 consultas, hosted/locais, Qwen, thresholds dev-only e limites; [resultados](../nofluxo-dos-estudos/RETRIEVAL-RESULTADOS.json). Dono SQL/helpers: dados; dono documental: projeto. Consumidores: frontend, backend, IA, segurança e operações.

[Comparação Gemini executada](../nofluxo-dos-estudos/RETRIEVAL-GEMINI-TESTES.md): cinco perfis, mesmo gold congelado, cap compartilhado de US$0,50 e revisão independente; [dados](../nofluxo-dos-estudos/RETRIEVAL-GEMINI-RESULTADOS.json). Resultados históricos de benchmark; DEC-STUDY-004 escolheu Voyage depois. Índice/runtime Voyage implementado localmente; sem deploy produtivo.

[Revisão de prontidão](../nofluxo-dos-estudos/REVISAO-PRONTIDAO.md): quatro subagentes; recomenda começar serviço editorial/MCP local, com matriz de aceite, lacunas de fonte/receipt/capabilities/adopted inventory/refinamento e gates de aluno/escala separados. Parecer técnico; novas superfícies não implementadas.

[Cinco etapas e simulado CGU integral](../nofluxo-dos-estudos/ROTEIRO-CINCO-ETAPAS.md): admin superadmin, tokens web→Flutter, Voyage incremental, comentários e respostas de prova editáveis/limpáveis até finish/deadline. Novos24patches e refinamento publicados após autorização/fresh reviews Sol;3900questões/196teorias locais, simulado170/5h verificado pela API. Claude API pendente; os novos vetores foram indexados na etapa de design, com cobertura atual4.292/4.292. Ver [ativação local](../nofluxo-dos-estudos/ATIVACAO-CGU-LOCAL.md). [Evidências consolidadas](../nofluxo-dos-estudos/VERIFICACAO-CINCO-ETAPAS.json). Não confundir fixtures locais com banco publicado, capacidade de produção ou aprovação oficial.

[Guia ilustrado dos fluxos implementados](../nofluxo-dos-estudos/guia-fluxos/README.md): PDF e LaTeX em português, capturas atuais do app e esquemas editoriais, jornadas do aluno e autoria MCP, regras de domínio/simulado/offline e limites pendentes.

[Runbook CGU em produção](../nofluxo-dos-estudos/PRODUCAO-CONTEUDO.md): DEC-STUDY-014, etapa 1 local (migrations 0014/0019–0021, bundle psql com ledger, importador, exportador, CI); preflight, aplicação, importação futura, rollback e adopt local. Nada aplicado em produção; validação por subagentes não executada.

## Marca, skills e monitoramento

- [Marca e posicionamento](../marca-e-posicionamento.md): NoFluxo/by Crianex, apoio ao estudante, evidência e linguagem.
- Conciliação com os três PDFs (documento local, fora do Git): premissas comerciais versus fonte/observação; anexo financeiro local.
- Skills Motor 2 compartilhadas: `.claude/skills/motor2-*/SKILL.md`; catálogo e política em `CONTRIBUTING.md`.

## Auditoria e plano de capacidade

- Auditoria de recursos de 07/10 (documento local, fora do Git): fotografia de produção e estimativas condicionais, sem ensaio de capacidade.
- Plano de monitoramento de 08/10 (documento local, fora do Git): demanda, histórico, custo e critérios de implementação; propostas ainda não implementadas.

## Consulta e manutenção

```bash
npm run kb:query -- "como o Darcy gera uma grade?"
npm run kb:query -- "upload PDF equivalências"
npm run kb:check
npm run kb:graph
npm run kb:drift
```

[Protocolo](./_PROTOCOL.md), [template](./_TEMPLATE.md),
[schema](./_GRAPH_SCHEMA.json), [relações](./_RELATIONSHIPS.md) e
[tooling](../../scripts/docs-kb/README.md) explicam autoria e validação.
[Decisões transversais](../../PROJECT_WIDE_DECISIONS.md) registram a autoridade
humana; [escolhas em aberto](./OPEN_DECISIONS.md) contêm propostas sem aceitação.

## História, documentação existente e revisão

- [Inventário de documentos](./_provenance/document-inventory.csv) e [auditoria](./_provenance/DOCUMENTATION_AUDIT.md).
- [Ledger de planos: 29 retirados e README atual](./_provenance/plan-disposition.csv) e [auditoria histórica](./_provenance/PLAN_AUDIT.md).
- [Limpeza autorizada](./_provenance/CLEANUP_AUDIT.md), [manifesto de retirada](./_provenance/document-retirement.csv) e [segunda revisão independente](./_provenance/reviews/SECOND_REVIEW.md).
- [Proveniência e limites](./_provenance/README.md).
- [Revisão independente e verificações finais](./_provenance/reviews/FINAL_REVIEW.md).

`documentacao/` continua sendo o site acadêmico MkDocs. Guias atuais e entradas técnicas
foram alinhados ao código. Planos e guias obsoletos foram retirados da árvore ativa com
proveniência Git; atas, estudos e evidências datadas são identificados como história.


[Serviço e MCP editorial local](../nofluxo-dos-estudos/MCP-EDITORIAL-LOCAL.md): scopes, árvores/inventários, manifests/source excerpts, receipts/publish/recover e ledger US$50; [config stdio](../nofluxo-dos-estudos/MCP-STDIO.example.json) e [manifest sintético](../nofluxo-dos-estudos/MCP-BATCH-EXEMPLO.json). Implementado somente local; sem validação Claude real/hosted; admin e Flutter locais descritos no roteiro atual. DEC-STUDY-008 fecha prática/diagnóstico, deadline e reset separado.

[Primeira população CGU Infra staged](../nofluxo-dos-estudos/CGU-INFRA-CONTEUDO-STAGED.md):98 tópicos,98 teorias e1.960 questões,33 drafts com revisão Sol e preview local. Claude API pendente; head publicado inalterado.

[CGU: ingestão cumulativa, medição e refinamento executados](../nofluxo-dos-estudos/CGU-INGESTAO-MEDICAO-REFINAMENTO.md): dataset local com Sol replay separado de semantic, custo físico/query medidos, split/remap e recovery, original preservado.


[Jornada local storage→aluno→Flutter](../nofluxo-dos-estudos/JORNADA-LOCAL.md): DEC-STUDY-009, memberships compartilhadas e API do aluno com Auth local/FSRS/telemetria, infraestrutura de regressão e gates nativos/revisão separados.


Revisão visual Estudos de 14/10/2026: [hierarquia, movimento e evidências nativas](../nofluxo-dos-estudos/DESIGN-MOVIMENTO-20261014.md). O [guia LaTeX edição3](../nofluxo-dos-estudos/guia-fluxos/README.md) usa somente a composição atual, capturas móveis e esquemas editoriais, com navegação e quadros de animação.

Refinamento visual final do [guia Estudos](../nofluxo-dos-estudos/guia-fluxos/README.md): marca NOFLX sem qualificador e acesso com “dos Estudos”; evidências finais de navegação e builds normais nos dois simuladores.

[Crítica visual Estudos](../nofluxo-dos-estudos/DESIGN-CRITICA-20261014.md): revisão independente por três subagentes, achados priorizados e proposta de composição, sem redesign aplicado nesta rodada.

[Piloto Cálculo 1](../nofluxo-dos-estudos/CALCULO1-PILOTO.md): seis teorias e 180 questões (30 por tópico), 180 resoluções e 720 refutações; guias v3.1/perfil universitário, revisão independente e dois lotes offline; sem publicação.


[Terceira composição visual dos Estudos](../nofluxo-dos-estudos/DESIGN-COMPOSICAO-20261014.md): direção da crítica implementada no Flutter, hierarquia de estudo, arte original, capítulos por ID/release e filtros verdadeiros; provas, revisores e limites no ledger. Iteração anterior publicada406df2d21; redesign atual local, sem deploy.

[CGU: referências históricas e candidato staged](../nofluxo-dos-estudos/CGU-PROVAS-ANTERIORES-STAGED.md):57propostas com rastreabilidade, triagem integral e revisão Sol, sem publicar ou executar Claude/API.


[Benchmark CGU e revisão integral staged](../nofluxo-dos-estudos/CGU-BENCHMARK-BANCO-STAGED.md): 3.900 decisões finais Sol; 3.763 propostas/39 lotes locais, 137 mantidas e Claude pendente. Painel oficial de 46 âncoras com limites explícitos; pacote before/after, 14 sobreposições e prova de preservação do publicado.


[CGU: aceitação focada e candidato local de 15/10/2026](../nofluxo-dos-estudos/ACEITACAO-CGU-20261015.md):140questões/50teorias rechecadas por Sol,14sobreposições reconciliadas e38lotes/3.769substituições congelados. Preserva identidades, famílias, contratos e adoções; não promove a amostra a revisão de todo o banco. Aprovação final e38/38publicações locais verificadas; before/after de60eventos/2leituras, smoke de2simulados170 e Voyage4.292/4.292 documentados. Diagnóstico/geral/revisão pela API também verificados (3sessões/30eventos, vencimento FSRS separado de reset de evidência); provas nativas e snapshot com marcadores PENDING; Claude pendente. Fonte e guards locais documentados; snapshot final reservado à revisão consolidada.


[Transferência para o repositório privado — complemento de 19/10/2026](../nofluxo-dos-estudos/CONSOLIDACAO-BRANCH-20261018.md):
runtime produtivo/Cálculo 1 e guia edição 6 trazidos do trabalho posterior ao
snapshot inicial, preservando os refinamentos já consolidados. O checkout de
continuidade é `Documents/GitHub/NoFluxo`, branch `nofluxo-dos-estudos`;
resultados de produção anteriores permanecem históricos, sem novo deploy.


[Expansão de Cálculo 1 e pré-cálculo opcional](../nofluxo-dos-estudos/CALCULO1-CURSO-PUBLICACAO.md): DEC-STUDY-019 autoriza concluir e publicar após revisão, usando fontes universitárias e até US$50 na Anthropic. Curso pretendido: 34 tópicos, 1.020 questões e 34 teorias, com 186 itens de Funções herdados. [Referências e limites](../nofluxo-dos-estudos/CALCULO1-REFERENCIAS-20261019.md); [fluxo opcional e evidência nativa sintética](../nofluxo-dos-estudos/PRECALCULO-JORNADA-20261019.md). O gate independente dos 28 tópicos/840 questões novas passou em 19/10/2026, com os 180 itens objetivos herdados inalterados. Os 28 mapeamentos e o ensaio do pacote real em scratch passaram, incluindo 340 respostas com explicações e preservação do histórico. A execução produtiva continua pendente nesta atualização; o runbook não é recibo de publicação.

[Explicações por alternativa e por etapas](../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md): DEC-STUDY-020, visualizador local em gaveta inferior pós-ACK, indicador superior, setas, escrita animada e conceitos-chave. Parser compatível com legado; API preserva a revisão da tentativa e acesso por conta. Prévia apresentada e design aprovado; deploy autorizado após os checks, ainda pendente de recibo operacional. Evidências produtivas anteriores não são recibos desta mudança.

[Explicações: implantação e smoke produtivos](../nofluxo-dos-estudos/EXPLICACOES-VISUALIZADOR-20261019.md#implantação-e-verificação-produtiva): projeção pós-ACK implantada, duas respostas com quatro refutações exatas cada, 1.020 questões sem spoilers, replay/histórico/isolamento por conta e limpeza verificados. Imagem preserva a base anterior e substitui somente `learner.js` da fonte `7acfca6`; builds/jornadas nativas locais e recibos HTTP produtivos são evidências separadas.

[Piloto de 30 soluções corretas por etapas](../../supabase/study-content/calculo1-step-solutions-pilot-20261019/README.md): DEC-STUDY-021, 30 resoluções corretas com etapas/conceitos, 120 refutações inalteradas, revisão independente congelada e renderização integral. Seleção entre tópicos para avaliar métodos antes de ampliar o curso; pacote local, sem publicação nem alteração de histórico.

[Curso completo: resoluções corretas por etapas](../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md): DEC-STUDY-022, 1.020 questões/34 tópicos/2.063 etapas/1.020 conceitos, 4.080 refutações e os 30 textos do piloto preservados. Revisão cruzada de todos os itens, renderização estática integral e ensaios reais SQL/API locais aprovados; implantação/publicação e smoke produtivo ainda pendentes. Zero gasto de API nesta rodada.

[Resoluções corretas: publicação e aceitação produtivas](../nofluxo-dos-estudos/CALCULO1-RESOLUCOES-ETAPAS-PRODUCAO.md): DEC-STUDY-022, fonte 855a e imagem imutável, migration 0030/release 1bcb publicadas após revisão. HTTP autenticado conferiu 1.020 questões públicas/34 tópicos sem spoilers e 68 respostas com feedback/replay/recuperação/histórico/isolamento exatos (histórico com limite 100 e 68 registros, uma página); duas contas sintéticas excluídas e limpeza verificada. Evidência nativa/loja permanece fora desta rodada.

[Carregamento de Cálculo 1](../nofluxo-dos-estudos/CALCULO1-CARREGAMENTO-20261020.md): migration 0031 e projeções leves implantadas; par HTTP concorrente mediano 6.947,738→2.085,242 ms (69,99% menor em três amostras). Hashes/contratos/conteúdo preservados, revisão/testes e smoke autenticado/limpeza aprovados; sem alegação de percentil ou capacidade.


[Transcrição de provas por Claude API ou agentes diretos](../nofluxo-dos-estudos/TRANSCRICAO-PROVAS.md): desenho baseado no Avali v1/v2 e piloto local com crítica cega, 30 testes e oito chamadas (US$0,119656). Fonte fiel, gabarito, mídia, árvore e publicação têm gates separados; sem ingestão produtiva. [Recibos](../nofluxo-dos-estudos/TRANSCRICAO-PILOTO-20261102.json).


[Concursos e estatísticas](../nofluxo-dos-estudos/CONCURSOS-ESTATISTICAS.md): DEC-STUDY-030, origem versionada, No app/Nas provas, filtro por prova, ordenação e gaveta unidade/questão. API/schema/backfill verificados em produção; 1.0.5/build26 enviado às lojas, revisão e merge com estados separados.


[Project Agave](../nofluxo-dos-estudos/PROJECT-AGAVE.md): DEC-STUDY-031 renomeia
o app de estudos preservando o design system, IDs e progresso. Código e prévias
locais em 1.0.6/build27; envio/revisão 1.0.5 permanecem fatos separados.
