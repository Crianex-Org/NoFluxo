# Revisão adversarial da arquitetura de conteúdo e MCP

Data: 2026-10-12. Estado: três rodadas concluídas, com revisão complementar de taxonomia/escala; correções finais incorporadas à [especificação](ARQUITETURA-CONTEUDO-MCP.md). Nenhuma implementação, migration, teste de retrieval ou chamada paga executada.

## Método e responsabilidades

O mantenedor pediu explicitamente iteração com subagentes críticos. Quatro revisores independentes receberam tarefas read-only: `content_model_critic` (relações/revisões/progresso), `mcp_workflow_critic` (autoria/permissões/publicação), `retrieval_critic` (busca/Voyage/escala) e `independent_alternative` (alternativa mais simples/complexidade). Agente principal escreveu a síntese. Não existe votação que substitua evidência: achados concretos geram contrato ou gate de teste.

Rodada 1 avaliou o plano 0.3 e alternativas. Rodada 2 atacou uma síntese concreta enviada aos quatro, incluindo snapshots temporais, batch validation e busca. Rodada 3 leu o arquivo salvo e identificou inconsistências residuais. Os quatro consideraram a estrutura base pronta para protótipo local, com as clarificações abaixo; readiness é condicional aos gates empíricos, não aprovação do mantenedor nem prova de ótimo universal.

## Rodada 1: separações necessárias

| Achado | Revisores | Disposição incorporada |
|---|---|---|
| Similaridade não prova identidade, equivalência ou inventário. | Todos | Relacional autoritativo; lexical/embedding candidatos; contrato comparado explicitamente. |
| Tópico, placement e assunto são identidades diferentes. | Conteúdo, alternativa, MCP | IDs/revisões canônicos e posições locais pinadas. |
| Nova questão não deve criar novo currículo. | Conteúdo | Separar tree release, catalog generation e manifest offline. |
| Compartilhar tópico não adota toda questão em todo assunto. | Conteúdo, MCP | Adoção explícita, revisão exata e applicability/purpose. |
| Multi-topic não prova todas as competências por uma resposta. | Conteúdo, alternativa | Primary estatístico separado de assessed/required/supports. |
| Chave scoped pode afetar consumidores globais indevidamente. | MCP | Capacidades globais distintas; adoções de consumidores pinadas. |
| “Perguntas de um tópico” não define um denominador. | Todos | Scope/roles/status/format/items/families/snapshot explícitos; SQL distinct. |
| DAG global confunde conhecimento com ordem local. | Alternativa, conteúdo | Conhecimento canônico e requisitos por release separados. |
| Graph DB/ontologia universal/closure/chunks excessivos aumentam custo. | Alternativa | Adjacency/CTE e contratos limitados primeiro; otimizar por medição. |
| Voyage/dimensões não garantem qualidade matemática/jurídica pt-BR. | Retrieval | Configuração candidata e avaliação curada; fornecedor substituível. |
| 2048-dimensional float tem restrição de ANN pgvector. | Retrieval | 512/1024 como candidatos; representação/limites declarados. |

## Rodada 2: falhas adversariais e correções

| Falha reproduzível no desenho | Disposição |
|---|---|
| `nextval` 100/101 pode confirmar em ordem inversa e mudar snapshot 101 depois. | Clock editorial transacional serializado até commit; nenhuma chamada externa sob lock. |
| Várias adoções do mesmo item podem expor revisões diferentes por placement. | Um binding header por item/subject/release/seq, children de placement e nonoverlap. |
| CAS em seq global conflita por mudança não relacionada. | CAS só dependências relevantes; clock ordena commits. |
| Timeout provider não prova não cobrança; worker antigo pode retornar depois. | `delivery_unknown`, reservation, capacidades de lookup/idempotency, retry limitado e fencing. |
| Stdio não protege chave de código arbitrário com os mesmos privilégios. | Fronteira de runtime/segredos declarada; audience no backend, nenhuma chave em args/prompt. |
| Origem oficial + item número genérico não identifica todas as provas/cadernos. | Identidade específica da fonte, aliases reconciliados, revisões/adaptações separadas. |
| Publicar revisão corrigida não revoga antiga já adotada. | Safety revocation global com capacidade própria, notices/invalidação; tentativa preservada. |
| Novo release copia adoções incompatíveis automaticamente. | Carry-forward explícito com fit de contrato e progress migration. |
| Chunks de uma teoria longa tomam top-K antes do dedup. | Entity summaries primeiro, expansão por parent com orçamento/diversificação. |
| ANN page 2 reexecutado muda rank/duplicatas. | Descoberta top-K/resultset token; inventário SQL keyset para exaustividade. |
| Projeção “sem solução” ainda pode conter gabarito no resumo/fonte. | Purpose/schema/auth de saída e suíte de vazamento, não esconder fields só na UI. |
| Job embedding de A termina após B e sobrescreve corrente. | Completion CAS de revisão/profile/hash; gerações isoladas. |
| URL de fonte pode buscar destino interno/instruções arbitrárias. | Ingestão controlada separada, limites e source extraction revision. |
| History GC por cursor expirado apaga conteúdo de offline/tentativa. | Retenção por referências/manifesto separada da janela de paginação. |

Alternativa concorrente mantida: release imutável de catálogo separado da árvore. Pode ser mais simples inicialmente; copiar/delta custa armazenamento/resolução. Modelo temporal é proposta para protótipo, comparação em fixtures locais antes de consolidar; não implementar dois mecanismos de produção.

## Rodada 3: inspeção do arquivo salvo

| Clarificação final identificada | Revisor | Correção no documento final |
|---|---|---|
| Status em `content_item.lifecycle` atual não congela ao só avançar seq. Draft também não é catálogo publicado. | Conteúdo | Status temporal no binding/evento; safety gate atual; draft snapshot por manifest próprio. |
| Family/origem mutable invalida contagens históricas mesmo com revision pinned. | Alternativa | Family/classificação pinadas em revision/binding; family reassignment no oracle. |
| Outbox lexical pode não ver novo commit apesar de prometer fallback atual. | Retrieval, MCP | FTS de summaries limitado e síncrono na publicação; outbox só embeddings/chunks opcionais/export. Diagrama corrigido. |
| Validação descrevia solver de questão sem enumerar checks específicos de teoria. | MCP | Contrato discriminado com coverage, conceitos, prerequisites, exemplos resolvidos, consistência/fontes/render de teoria. |
| Caller pode pedir seq futuro e criar moving snapshot. | MCP | Validar watermark confirmado, compatibilidade de release e janela; snapshots/cursors assinados. |

Os quatro pareceres finais não apontaram necessidade de outra arquitetura; indicaram as clarificações acima antes de traduzir em DDL. Agente principal conferiu sua incorporação; os quatro revisores releram os trechos corrigidos e confirmaram o fechamento dos respectivos achados, sem blocker conceitual remanescente identificado. Resultados de testes de código ou benchmark não são inferidos desses pareceres.

## Critério de parada e perguntas empíricas

A iteração encerra a arquitetura conceitual quando contratos removem os blockers apontados e cada alegação de escala/qualidade tem gate. A especificação define gold set pt-BR e negativos de equivalência, oracle SQL, adversarial concurrency/keys/receipts, comparação temporal/release, medidas de bytes/latência/lock/outbox e perfis Voyage 512/1024. Metas numéricas são provisórias.

Ainda dependem de implementação local/medição: granularidade em conteúdo real, qualidade dos modelos/validação, custo de legal grounding, recall por estrato, capacidade instalada, volume de histórico e se temporal vence releases imutáveis. As decisões quantitativas de diagnóstico/aprendido e orçamento/provider permanecem no plano e OPEN-STUDY-001. Não repetir revisão abstrata para fingir que essas evidências já existem.


## Refinamento complementar: áreas globais e escala

Após a pergunta do mantenedor sobre 300+ disciplinas, milhares de concursos, toda Matemática/Álgebra Linear e profundidade variável, identificou-se lacuna no documento: subárvores por currículo estavam explícitas, hierarquia global da biblioteca não. Não tratar o desenho anterior como prova de uma query global que ainda não estava especificada.

Os críticos de conteúdo e retrieval revisaram a adição: taxonomia global versionada, independente de assunto, com parent único por categoria e memberships múltiplos de topic revision. Ambos consideraram a adição mínima/coerente sob os seguintes contratos, incorporados na arquitetura 0.2:

- Scope library versus adopted, caller autorizado e dedup stable item explícitos.
- Classificação pinada em taxonomy release e topic revision realmente alinhada ao material; versões antigas válidas não desaparecem por mudança de head.
- Ativação/carry-forward de taxonomia inclui classificações referenciadas por material ainda elegível.
- Assesses para questões, teaches para teoria; requires/supports sozinhos não estabelecem pertencimento de avaliação.
- Multi-subject adopted inventory devolve revisões/bindings qualificados em vez de escolher uma revisão arbitrária.
- Snapshot/cursor inclui taxonomia, seq, subjects/releases/filtros e autorização; classification coverage/unclassified aparece explicitamente.
- Slice depth limit não limita uma consulta exaustiva; erro/budget nunca disfarçado como total exato.

Query global segue categorias descendentes → topic revisions classificados → alinhamentos → biblioteca/adoption autorizados, com EXISTS/joins indexados. Não percorre 10 mil árvores. Ensaio adicional de 300 disciplinas/10 mil objetivos/1M questões/2M placements e árvores profundas é proposta, não resultado. Esta revisão não aplicou schema nem benchmark.

Fechamento: os dois revisores releram a seção salva e confirmaram todos os contratos acima incorporados, sem blocker conceitual remanescente identificado nesse refinamento.


## Implementação local e revisão adicional — 12/10/2026

O mantenedor pediu iniciar migrations, geração por subagentes e medição concreta. [Implementação local](IMPLEMENTACAO-LOCAL.md) descreve duas migrations aplicadas, cinco tópicos/100 questões/5 teorias, 71 checks SQL e concorrência do clock; hashes/resultados em LOCAL-VERIFICACAO.json. Crítico de schema encontrou forward-reference cycle e adoção alheia no grouping root; ambos corrigidos/testados. Dois críticos de conteúdo revisaram todos os gabaritos e as cinco teorias; ajustes editoriais retornaram aos autores. Benchmark isolado mediu 1k/10k/20k/30k cópias sintéticas e vetores 512/1024, sem qualidade semântica ou throughput de produção. Provider/API validator, MCP keys/transport, renderização de MathJax e critérios do aluno continuam futuros.
