# Revisão de prontidão para implementação — Nofluxo dos Estudos

Data: 2026-10-13. Branch: `feat/nofluxo-dos-estudos`. Evidência: revisão independente de plano/fonte local; não implementação de novas superfícies.

## Parecer consolidado

**Começar a implementação local do serviço editorial/MCP.** O desenho e as decisões de produto são suficientes para esse estágio. Há trabalho de engenharia obrigatório, mas nenhuma nova resposta de produto é necessária para iniciar. O piloto de alunos exige contratos/implementação adicionais; aceite amplo de fase 1 e capacidade de centenas de disciplinas/milhares de concursos são estágios posteriores.

Quatro subagentes independentes fizeram revisão somente de leitura após KB query/protocolo/dossiers: `learning_readiness_audit` (aprendizagem), `editorial_readiness_audit` (SQL/MCP/publicação), `offline_privacy_readiness_audit` (sync/dados/comentários) e `scope_readiness_audit` (escopo/ordem). O dono reconciliou os achados com a resposta posterior do mantenedor: **últimas 10 tentativas respondidas, incluindo repetição**. As recomendações iniciais por itens distintos não foram aceitas e não podem sobrescrever DEC-STUDY-007.

Os revisores convergem em iniciar trabalho local. O revisor de escopo prefere provar logo uma jornada de aluno; o revisor editorial mostra que a camada de autorização/publicação ainda não existe. Sequência recomendada: primeiro o contrato editorial exato/seguro com refinamento atômico; depois conectar uma jornada Flutter de aluno à mesma camada, com entrega sem spoiler, tentativas, domínio/revisão e sync. Isso não reduz o escopo aceito de comentários/admin/analytics/offline/simulados.

## Regra de domínio fechada

DEC-STUDY-007: `dominado` quando acurácia ≥80% nas **últimas 10 tentativas respondidas daquele conteúdo**, incluindo respostas repetidas à mesma questão. Uma tentativa nova tem identidade própria; replay/retry do mesmo evento não é resposta nova. Não substituir por 10 itens distintos, 10 famílias ou somente primeiras tentativas.

Tratamento técnico proposto para operacionalizar a regra: dez evidências objetivas válidas/finalizadas formam a janela, com ao menos 8 corretas; menos de 10 indica evidência insuficiente. A projeção atual pode cair quando a janela perde o limiar, sem apagar atividades históricas concluídas. Correções/adjudicações/splits preservam eventos e recalculam somente evidência compatível. Atribuição inicial de questão multitemática usa primary que também assesses, conforme o desenho existente, mantendo vínculos secundários; não criar dez créditos por dez relacionamentos. Ordenação determinística e policy versionada devem ser verificadas nos testes.

Exemplos de aceite: 7/10 não dominado; 8/10 dominado; 9/10 e 10/10 dominado; menos de 10 insuficiente; 10 tentativas novas de uma única questão podem preencher a janela por decisão explícita; reenvio da mesma tentativa não aumenta janela. Novo erro pode retirar o estado atual, sem retirar conclusão histórica. Nenhuma redução do alvo 20 de banco ou alteração do scheduler é inferida desses números.

## Lacunas verificadas na fundação atual

| Achado | Evidência de fonte | Trabalho necessário |
|---|---|---|
| Split/remap não tem manifest persistido/receipt completo/ativação atômica por lote | Migration001: `_draft_dependency_guard`, `_tree_guard`, `publish_content_revision`, `publish_curriculum_release`; migration002: `adopt_content` | Compor filhos, relações, revisões, placements e adoções sob manifest/expected revisions e commit coerente, sem publicar metade do refinamento |
| Receipt disponível é somente local estrutural | `study.validation_receipts`, `record_local_validation`, `content_manifest`; [registro local](IMPLEMENTACAO-LOCAL.md) | Jobs/adapter Claude, fontes/contratos/patch selados, provider/model/policy/validade, ledger mensal compartilhado; fake de teste identificado e gate real fechado |
| Runtime service_role é biblioteca privilegiada; emissor/escopo MCP ainda ausente | Grants finais migration001; backend ainda sem serviço de estudos | Capabilities por chave/emissor/ambiente, leitura por ID/cursor/recover e reautorização no commit; chave editorial nunca é service role do cliente |
| Fontes da fixture são referências, sem extratos reproduzíveis | `scripts/studies/load_fixtures.py` usa `reference-metadata-sha256`; `source_revisions` | Extratos/locators/checksums tipados de bytes e fontes versionadas/vigência, origem de prova e derivação; não promover fixture a questão oficial/grounded |
| Inventário/coverage atual é library, não catálogo adopted autorizado | `list_topic_content`, `list_category_content`, `current_topic_coverage` consultam `library_bindings` | Implementar escopo library/adopted por subject/release/purpose/permission, validade e dedup; alerta 20 explicita população contada |

São lacunas de implementação planejada, não vulnerabilidades remotas observadas. Não existe endpoint MCP/estudo exposto cuja segurança tenha sido auditada em produção. As duas migrations locais e 71 checks SQL anteriores continuam evidência da fundação; esses checks não foram reexecutados nesta revisão. Fonte/fixture e semântica de inventário foram conferidas pelo dono além das leituras dos subagentes.

## Primeira fatia recomendada

Usar a amostra CGU Infraestrutura de TI de modelos de serviço de nuvem para provar `inspect → stage → preview → validate → publish → recover` via serviço compartilhado e adapter MCP stdio local. Refinar um tópico em contratos filhos e remapear um lote explícito mantendo IDs, famílias, consumidor compartilhado na revisão antiga e filhos usáveis mesmo abaixo 20.

1. Serviço backend editorial com credenciais de teste locais, capabilities e alvo local conferido; nenhum ingresso libera SQL arbitrário ou service role ao caller.
2. Inventários SQL exatos library/adopted, árvore/taxonomia/contratos, contagens/coverage e paginação consistente autorizada.
3. Lotes persistidos, map por item/revisão, diffs, fonte/extrato e expected revisions; operações tipadas de tópico/parenting/remap/adoption.
4. Validação fora da transação e receipt completo por hash; adapter fake determinístico explicitamente de teste, sem passar como aprovação semântica real.
5. Publicação curta/atômica, reautorização, idempotência, resultado recuperável, freshness/outbox e deficit informativo; depois adapter Claude real avaliado dentro do teto US$50 com credencial runtime.
6. MCP local consome os mesmos contratos; fase seguinte conecta admin e jornada Flutter segura. Perfil Voyage e busca derivada entram sem mudar identidades/contagens; rerank/BM25/ANN não bloqueiam o serviço exato.

API key Claude e preços/modelo verificados são requisitos para validação real; não bloqueiam testes fake locais. CLI/Docker/ambiente e cadeia de migrations novas precisam continuar restritos ao projeto local isolado. Esta revisão não executou chamadas pagas nem autorizou acesso ao Supabase hosted.

## Matriz de aceite da primeira fatia

| Contrato | Evidência necessária antes de declarar a fatia entregue |
|---|---|
| Autorização | Chave CGU limita seus recursos; shared-head/adoção alheia, leitura por ID/cursor/recover e chave revogada são negados corretamente |
| Inventário | Lista completa e contagem coincidem no snapshot; library e adopted divergem corretamente quando consumidor mantém revisão anterior |
| Refinamento | Filhos/parenting/map explícito, item/family preservados, outro consumidor inalterado; nenhum progresso herdado por similaridade |
| Atomicidade | Falha injetada no lote não publica estado parcial; sucesso ativa release/remaps/adoções coerentes |
| Receipt | Alterar bytes/contrato/fonte/mapping/adoption depois de validar gera stale; receipt de outro lote/policy não publica |
| Validação | Questão/theory têm contratos próprios; fail/uncertain/timeout/malformado não viram pass; fixture sem grounding não é tratada como grounded |
| Concorrência | Dois writers na mesma cabeça produzem sucesso/conflict; alteração independente não invalida lote por seq global sem motivo |
| Recuperação | Resposta perdida pós-commit retorna resultado original; idempotency key com outros bytes falha |
| Budget | Ledger US$50 global considera testes/retries/inflight/unknown; exaustão deixa job pendente; receipt fake local não passa gate real |
| Disponibilidade | Filhos abaixo 20 continuam acessíveis; falha do futuro Telegram não bloqueia publish/estudo; invalidade de conteúdo é gate separado |

## Questões humanas e defaults técnicos por estágio

| Tema | Classificação/tratamento | Quando precisa estar fechado |
|---|---|---|
| 80%/últimas 10 e repetição | **Resolvido** pelo mantenedor; sem requisito adicional de distinct/family | Antes do motor de domínio |
| Quantidade da prática inicial e efeito do diagnóstico sobre dispensa de teoria/prática | Decisão de experiência ainda aberta. Proposta para avaliar: prática de 10 respostas conclui atividade independentemente do acerto; diagnóstico de 10 com 8 acertos pode reconhecer conhecimento prévio. Não aceita nesta revisão | Antes de disponibilizar conclusão/diagnóstico no piloto; não bloqueia editorial |
| Pausa/retomada de simulado | Escolha de experiência. Proposta: timer contínuo/deadline preservado para simulação de prova; modo estudo continua flexível. Valores oficiais são pesquisa do edital | Antes do piloto com simulado |
| Exclusão de conta compartilhada versus reset de estudos | Decisão de produto/dados; distinguir sair, apagar Estudos e excluir NoFluxo global. Destino de comentários/atribuição/histórico precisa de policy | Antes de contas reais |
| Scheduler | Implementação/default reversível: selecionar biblioteca/licença/versão, mapear erro/sucesso explicitamente, fixtures Dart/servidor. Botões extras de confiança são UX opcional, não requisito imposto | Antes do piloto de revisões |
| Sync/aparelhos/clock | Engenharia: IDs/seq locais, observado/recebido, tie-break/replay determinístico, adjudicação por revisão; mudança de crédito semântico pede decisão | Antes do piloto offline |
| Spoilers/comentários | Engenharia: autorização de sessão também em cache/snippet/deeplink; comentários aceitos. Notificações/envio offline podem esperar decisão; proposta inicial escrita online | Antes do piloto com comentários |
| Analytics | Resumos compactos sem raw por default proposto; limites/expurgo medidos. Retenção individual adicional e exclusão/histórico funcional ainda requerem policy | Antes do piloto instrumentado |
| Superadmin/admin | Já aceito; corrigir guard/fallback dashboard e autorizar no servidor. Não pedir novamente role | Antes de expor admin de estudos |
| Tema/gratuidade | Configuração visual por padrões existentes é reversível; monetização não foi autorizada. Confirmar política de acesso antes de lançamento público | Não bloqueia fundação local |
| Claude versão/budget fuso/source ingestion | Engenharia/pesquisa e credencial operacional; provider/teto já fechados | Antes de aprovação Claude real |
| Telegram/RPG/Cálculo/discursiva | Setup/etapas posteriores aceitos; não implementar envio/automação ou novos formatos nesta revisão | Conforme sua etapa |

## Volume da primeira trilha e limites do parecer

Conferência de [CGU-CONTAGEM.json](CGU-CONTAGEM.json): comuns basic/complementary 94 folhas + Infra 98 =192 entradas terminais. Baseline mecânico192×20 =3.840 questões; sensibilidade2–3 tópicos por folha =7.680–11.520. Proxy semicolon205+99=304 unidades →6.080 questões, não contratos curados. Envelope 20–30k do [levantamento](PREVISAO-CGU.md) pertence às quatro especialidades, não à primeira trilha.

Esses são cenários de curadoria, não banco pronto. Só uma amostra de nuvem foi implementada para Infra; mapa edital→conteúdo comum/específico e fontes oficiais atuais/retificações precisam de pesquisa/captura antes de alegar preparação completa. Nenhuma retificação ou ausência dela foi verificada nesta revisão.

## Gates sem bloquear o início

Segurança/idempotência/consistência e medição básica entram na primeira implementação. Metas de p50/p95, startup, filas e bytes são definidas/medidas por fatia; não exigir benchmark de 1M itens ou corpus completo antes de escrever o serviço. Gold ampliado/adjudicação e cargas 100k/1M/2M/10M são gates de qualidade/escala posteriores. Piloto local com dados sintéticos não é aceite de fase 1 nem lançamento. Aplicação remota, deploy/push/merge continuam fora desta revisão.

## Evidência da revisão

Todos os revisores leram plano/arquitetura/KB e fontes citadas; revisores editorial/escopo conferiram SQL/fixtures e previsão. Os revisores executaram os 26 testes da KB antes da consolidação; o dono repetiu `npm run kb:check` sobre os documentos consolidados, com 26 testes aprovados e inventários completos. A revisão final independente confirmou a regra e identificou duas ambiguidades de texto no plano, corrigidas sem mudar produto. O snapshot deve ser renovado após essa revisão; `check --strict`, `kb:drift` e `git diff --check` verificam o fechamento. Nenhum teste de novos serviços, SQL, provider, bot ou app foi executado. [Implementação local](IMPLEMENTACAO-LOCAL.md) e relatórios de retrieval/storage anteriores continuam históricos com seus próprios limites.


## Disposição posterior — DEC-STUDY-008

O mantenedor aceitou prática10/diagnóstico10 com8, deadline contínuo e reset Estudos separado da conta global, e autorizou implementação. O parecer acima preserva o estado da revisão antes dessas respostas. A fatia editorial/MCP foi implementada localmente conforme [guia](MCP-EDITORIAL-LOCAL.md); policy de destino de comentários/histórico e pilotagem de aluno continuam suas próprias etapas. Review e execução têm evidências distintas.
