# Arquitetura da biblioteca didática e do MCP de autoria

Data: 2026-10-13. Versão: 1.1. Branch: `feat/nofluxo-dos-estudos`.
Estado: especificação ampla após revisão adversarial; fundação relacional e benchmark físico local executados. [Implementação local](IMPLEMENTACAO-LOCAL.md) registra os contratos efetivamente instalados e os limites. Embeddings reais hosted/locais foram ensaiados em 110 documentos/400 consultas: [retrieval](RETRIEVAL-TESTES.md). MCP stdio/serviço editorial local agora implementados: [guia](MCP-EDITORIAL-LOCAL.md). API HTTP, persistência do índice semântico, avaliação Claude real e escala completa continuam pendentes.
Escopo aceito: DEC-STUDY-001–008. DEC-STUDY-004 escolhe Voyage e a busca estruturada; perfil técnico inicial `voyage-4` 512. Esta especificação desenvolve o [plano](PLANO.md); opções não aceitas e capacidade não medida permanecem propostas. A [revisão](REVISAO-ARQUITETURA-CONTEUDO.md) registra objeções e mudanças reais.

## Recomendação e alternativas

Usar PostgreSQL/Supabase como fonte de verdade para identidades, relações, revisões, permissões e inventários. Acrescentar busca lexical e semântica como projeções reconstruíveis. O MCP fornece contexto compacto, navegação determinística e autoria por lotes tipados; admin web e MCP usam os mesmos serviços do backend.

| Alternativa | Avaliação |
|---|---|
| JSON gigante por assunto | Útil como export/download; inadequado como única fonte para integridade, reutilização, concorrência e contagens. |
| Embeddings como catálogo | Rejeitada: vizinhos não são inventário exaustivo, identidade nem equivalência. |
| Banco de grafos separado | Adiado: relações previstas cabem no PostgreSQL; duplicaria consistência/operação sem necessidade demonstrada. |
| Relacional + busca lexical | Fundação obrigatória e fallback; pode perder paráfrases e conceitos com títulos diferentes. |
| Relacional + lexical + embeddings | Recomendado para descoberta e classificação assistida. Reutilização/publicação continuam explícitas e validadas. |
| Reranker em toda operação | Rejeitado como padrão; usar apenas se melhorar casos editoriais difíceis no benchmark. IDs, árvores e contagens dispensam modelo. |
| Ontologia universal de microcompetências | Adiada: tópicos bem delimitados e objetivos locais versionados bastam inicialmente. |

A navegação global por área do conhecimento tem taxonomia própria, descrita abaixo, separada de cada currículo.

Separar cinco identidades: objetivo de estudo, tópico canônico, posição na árvore, material e revisão. Separar também versões de currículo, catálogo publicado e índice de busca. Essa distinção evita duplicar teoria compartilhada, tornar cada questão uma nova árvore e alterar silenciosamente o progresso.

```mermaid
flowchart LR
  AI[Claude / Codex] --> MCP[MCP: contexto e operações tipadas]
  WEB[Admin Svelte superadmin] --> SVC[Serviço editorial no backend]
  MCP --> SVC
  SVC --> DB[(PostgreSQL: contratos e catálogo)]
  SVC --> V[Fila de validação: API substituível]
  DB --> O[Outbox transacional]
  DB --> LEX[FTS de summaries na transação de publicação]
  LEX --> SVC
  O --> IDX[Embeddings / chunks opcionais]
  IDX --> SVC
  APP[Flutter autenticado] --> SVC
  DB --> PKG[Manifesto offline com revisões exatas]
  PKG --> APP
```

Sem novas Edge Functions ou Realtime no cliente. A biblioteca didática é um domínio novo; `mcp_agent/` atual é serviço Darcy/FastAPI, não o MCP de autoria. Não reutilizar seus vetores Gemini como espaço Voyage. O destino futuro é o mesmo projeto Supabase; provas de implementação são exclusivamente locais antes de qualquer ação remota autorizada.

## Estruturas de dados

Nomes ilustrativos, sob prefixo/namespace de estudos a definir na migration. UUIDs opacos são identidade; slugs/aliases servem à navegação e podem ter redirects. IDs não codificam a posição do tópico na árvore. Relações necessárias para autorização, cobertura e integridade são tabelas/FKs; corpos editoriais podem usar JSONB sob schemas discriminados e versionados.

| Entidade | Campos/contrato principal |
|---|---|
| `study_subject` | ID, tipo, título, edição/cargo/especialidade, referências, release ativo. Cálculo 1 é objetivo; CGU precisa do contexto do edital. |
| `topic` | ID canônico, slug/aliases, estado e referência editorial corrente. |
| `identity_redirect` | Alias/identidade histórica, revisão de origem e relação replacement/split/merge; resolução não transfere equivalência/progresso. |
| `topic_revision` | ID, topic ID, número/hash, língua, título, escopo, inclusões/exclusões, profundidade, objetivos avaliáveis, conhecimento prévio e contexto normativo/temporal. Imutável após selagem. |
| `topic_objective` | Chave local e descrição avaliável sob revisão exata do tópico; não confundir com `study_subject`. |
| `knowledge_taxonomy` / `taxonomy_release` | Esquema comum de áreas e versão imutável de sua hierarquia; não é um objetivo de estudo. |
| `taxonomy_node` | Categoria/posição com ID estável, parent no mesmo release e ordem/aliases; níveis variáveis. |
| `topic_category_binding_version` | Classificação explícita de revisão exata de tópico em categorias do esquema/release, intervalos de seq e justificativa; conjunto de memberships selado por binding. |
| `curriculum_release` | Subject ID, revisão/hash, predecessor, estado e fonte do currículo/edital. Release publicado imutável. |
| `curriculum_node` | `(release_id, placement_id)`, parent no mesmo release, ordem, tipo agrupamento/tópico, revisão canônica exata, propósito local. |
| `curriculum_requirement` | Origem/destino no mesmo release, conhecimento pressuposto/recomendado e política. Dependências pedagógicas sem ciclos, orientativas; não bloqueiam progressão (DEC-STUDY-005). |
| `content_item` | ID estável, kind `question/theory` e identidade de origem realmente imutável. Cabeça da biblioteca não é adoção automática. Lifecycle/family mutáveis não filtram snapshots. |
| `content_revision` | ID/item, predecessor, schema, payload/hash, autor/emissor, dificuldade inicial e justificativa, family/derivação e classificação de origem pinadas, classe de compatibilidade, fontes e recibo. Bytes selados imutáveis. |
| `content_topic_alignment` | Revisão de material → revisão de tópico/objetivo; relações `teaches`, `assesses`, `requires`, `supports`; atributo primary separado. |
| `source_document_revision` | Identidade da fonte/edição, checksum, locator, data/validade, status, metadados de extração e referência ao documento/extrato. |
| `catalog_binding_version` | Subject/release/item → uma revisão exata; intervalo de geração e justificativa de adoção. |
| `catalog_binding_placement` | Binding → posições, propósitos `theory/guided/general/review/diagnostic`, aplicabilidade. Conjunto selado por versão do binding. |
| `library_binding_version` | Revisão publicada da biblioteca por item e intervalo; permite snapshot global distinto das adoções de cada assunto. |
| `catalog_publication` / `catalog_clock` | Registro de mudanças e contador transacional de publicações confirmadas; não é uma sequence SQL comum. |
| `authoring_batch` / operações | Emissor, ambiente/escopo, base, revisões esperadas, manifest/hash, idempotência e estado. |
| `validation_job` / `validation_receipt` | Tentativas, dependências/hash, políticas/provider/modelo, resultados e orçamento reservado; recibo selado. |
| `search_document` / `embedding_profile` / `search_embedding` | Projeções derivadas, visibilidade, entity/revision/hash, configuração e geração do índice. |
| `editorial_outbox` | Evento durável para indexação/export, chave de dedup, tentativa/lease e watermark. |
| `offline_manifest` | Release + geração + itens/revisões/hashes/arquivos + schema/política de segurança. |
| `learner_attempt` | Item/revisão mostrada, resposta/gabarito observado, contexto subject/release/placement, modo e política. |

Comentários pertencem ao item estável, podendo registrar a revisão a que se referem; denúncia de gabarito identifica revisão. Estatísticas, erro declarado e difficulty recalibrada são projeções separadas dos bytes do autor. Progresso/scheduler e analytics têm seus próprios eventos/políticas, sem avançar o relógio editorial.

### Contrato de tópico e granularidade

Um tópico é uma unidade ensinável/avaliável delimitada. “Cálculo 1” é raiz; “Derivadas” pode ser agrupamento; “Aplicar a regra do produto a funções reais diferenciáveis” é candidato a tópico ou objetivo dentro de um tópico. Evitar tanto um tópico por símbolo quanto um tópico que cobre todo o curso. Antes de liberar, exigir escopo, exclusões, objetivos observáveis e exemplos representativos; validar primeiro em CGU; Cálculo fica para etapa posterior. DEC-STUDY-005 aceita refinamento incremental guiado pelas questões e split/remap via MCP, em vez de exigir toda granularidade antecipadamente.

Exemplo ilustrativo, não conteúdo/currículo aprovado:

```json
{
  "topic_id": "uuid-topic",
  "revision_id": "uuid-topic-rev",
  "slug": "limites-laterais-funcoes-reais",
  "language": "pt-BR",
  "title": "Limites laterais",
  "scope": "Interpretar limites pela esquerda e direita em funções reais de uma variável",
  "objectives": [
    {"key": "interpretar_grafico", "description": "Determinar limites laterais a partir de gráfico"},
    {"key": "decidir_existencia", "description": "Relacionar limites laterais à existência do limite bilateral"}
  ],
  "exclusions": ["Provas epsilon-delta", "Funções de várias variáveis"],
  "depth": "introdutorio-universitario",
  "prior_knowledge": ["funcoes-reais", "leitura-de-graficos"],
  "normative_context": [],
  "contract_hash": "sha256:..."
}
```

Referências reais usam IDs/revisões existentes; aliases no exemplo são apenas legibilidade. Conhecimento prévio conceitual não é ordem curricular: dois assuntos podem preparar a mesma competência por caminhos diferentes. Não impor DAG global de todas as bibliotecas; relações orientativas de prerequisites vivem no release e não impedem estudar adiante (DEC-STUDY-005). Um agrupamento não finge ser competência aprendida.

Reutilização exige comparação de objetivos, profundidade, inclusões/exclusões, conhecimento pressuposto, domínio e contexto normativo/edição. `equivalent`, `related`, `different`, `insufficient_evidence` são disposições distintas com justificativa e revisões. Nome igual, pontuação vetorial ou resposta confiante não bastam. Diferença substancial exige novo contrato/tópico; mudança de organização local não impede reutilização realmente equivalente.

### Contrato de questões e teoria

Envelope question discriminado: `ABCD` exatamente quatro opções, `ABCDE` cinco, `CE` proposição e chave booleana. Opções possuem IDs estáveis; ordem de exibição pode variar sem alterar gabarito por letra. Payload contém enunciado, alternativas, solução, razões de distratores, dificuldade inicial justificada e formato/schema. Teoria contém resumo, objetivos cobertos, blocos/heading IDs, exemplos, fórmulas e referências. MathJax/mhchem e sanitização precisam do mesmo contrato no app e preview web.

Uma questão tem um primary estatístico que também aparece em `assesses`. Papéis não são exclusivos: pode avaliar e exigir a mesma competência. `supports` registra apoio; `requires` define conhecimento pressuposto para orientar recomendações, sem bloquear a progressão. Filtros de prática geral por conteúdo aprendido são política de seleção distinta da liberdade de escolher um tópico. Questão multitemática não comprova isoladamente todos os tópicos por acerto nem identifica o tópico que falhou por erro. Eventual atribuição múltipla exige política versionada; o padrão proposto atribui estatística ao primary e mantém os demais vínculos explícitos.

Questões semelhantes com constantes alteradas mantêm IDs individuais e family comum. Questão oficial usa identidade de origem (prova/edição/caderno/item ou identificador canônico da banca); importação duplicada resolve para o mesmo item, adoção por outro assunto não duplica a questão. Diferentes cadernos/ordens podem ser aliases de origem após reconciliação. Adaptação registra `derived_from_source_item` e transformação, não se faz passar pelo item oficial. Family significa variantes de avaliação correlacionadas; mesmo texto-fonte/passagem ou grupo de itens oficiais é relação separada. Correção ou anulação cria registro/revisão, sem colidir com a origem nem apagar histórico. Hash normalizado serve a candidatos de duplicação; não é constraint universal que proíbe qualquer texto igual em contextos diferentes.

## Árvores, adoções e versões publicadas

Adjacency list + CTE recursiva inicialmente. FKs compostas mantêm parent e requisitos no mesmo release; validação verifica raiz, órfãos, profundidade/limites, ciclos e integridade. Ordem pedagógica, hierarquia e requisitos são relações diferentes. Closure table/materialized path só entram após medição justificar manutenção extra. [PostgreSQL: CTEs recursivas](https://www.postgresql.org/docs/current/queries-with.html).

Placement ID sobrevive a puro movimento/renomeação quando seu significado permanece. Split/merge/substituição têm mapa explícito de migração de evidência e requisitos restantes. Não transferir aprendido para escopos ampliados automaticamente.

Um tópico canônico compartilhado não adota todo material em todos os consumidores. Conteúdo pode ser correto globalmente e inadequado para uma profundidade/cargo. Cada subject/release adota material exato com propósito e aplicabilidade. A nova cabeça da biblioteca não altera a revisão adotada por outro assunto. Carry-forward para novo release é operação validada: puro movimento compatível pode conservar adoção; novo escopo/contrato precisa revalidação.

### Snapshot de catálogo sem copiar tudo por questão

Proposta inicial: versões temporais de bindings, com `valid_from_seq` inclusivo e `valid_to_seq` exclusivo, nulo enquanto aberto. Revisão, placements e aplicabilidade do binding são selados; apenas fechamento do intervalo é mutação controlada. Uma mudança fecha o binding anterior e insere o seguinte na mesma transação. Status editorial publicado/retirado pertence ao binding temporal ou a evento temporal equivalente, não a `content_item.lifecycle` corrente; family e classificação de origem vêm da revisão/binding pinados. Reconciliação de family gera nova versão, sem mudar inventário antigo. Draft inventory usa manifest/revisão de lote selado separado, fora da garantia de snapshot publicado. Safety state atual é exceção explícita de invalidação. Um snapshot referencia `(curriculum_release_id, catalog_seq)`.

**Invariante:** para `(subject, release, content_item, seq)`, existe no máximo uma revisão de material visível, associada a várias posições se necessário. Associações não escolhem revisões independentes. Enforce nonoverlap dos intervalos e unicidade do binding aberto no banco, sob writer controlado/locks; não depender exclusivamente da validação do MCP.

Publicação precisa de prefixo confirmado de mudanças. `nextval` fornece ordem de alocação, não de commit: writer A reserva 100, B confirma 101, leitor fixa 101, A confirma depois e muda retrospectivamente o snapshot. Usar row lock no contador editorial, incrementar dentro de transação curta e manter lock até commit/rollback. Todas as mudanças que afetam inventário passam por esse contrato: cabeça da biblioteca, adoções, status editorial, ativação de release e sua adoção inicial. Tentativas, comentários, telemetry e chamadas de modelo não usam esse lock. Resposta ao publisher só sai após commit.

Contador global simplifica snapshot entre assuntos e biblioteca, mas serializa publicações editoriais. Medir espera/throughput por lote; não alegar escala ilimitada. Se virar gargalo, separar relógios por escopo e snapshots com conjunto de heads; essa complexidade fica adiada. Leitura atual resolve head/release e consulta sob snapshot de leitura consistente, sem obter um head entre duas visões conflitantes.

Alternativa válida: releases imutáveis de catálogo separados da árvore, com manifests/deltas. Evita relógio temporal global, mas cópia integral aumenta bytes e deltas precisam resolver cadeia/compactação. Benchmark deve comparar ambos para alto churn; temporal é proposta inicial pela frequência de novas questões, não requisito de produto. Histórico imutável de conteúdo e manifestos offline continua em ambos.

Aceitar somente seq já confirmado (≤ committed watermark), compatível com publicação/ativação do release e dentro da janela suportada. Nunca aceitar seq futuro indicado pelo caller; contexto/snapshot emitido pelo serviço é assinado e validado.

Não manter transação de banco aberta entre páginas MCP. Cursor assinado usa seq/release, digest dos filtros, ordem determinística/keyset, principal/escopo e validade. Janela de histórico consultável excede validade de cursores; GC tem watermark e preserva revisões referidas por tentativa/download. Contagens por difficulty usam difficulty inicial/revisão fixada; filtros por score recalibrado exigem versão própria do agregado, sem fingir que são congelados pelo seq editorial.

Autorização atual e revogações de segurança são rechecadas em cada página. Cursor vincula permission epoch/scope digest; todas as leituras, resources e recuperação de operação reautorizam acesso, inclusive por ID direto. Revogação de chave/escopo/versão segura retorna erro tipado `SNAPSHOT_INVALIDATED` ou `FORBIDDEN`, não muda silenciosamente o total. Publicação comum preserva consulta do snapshot antigo. Expiração retorna `SNAPSHOT_EXPIRED`; cliente reinicia explicitamente. Flags atuais que afetam seleção não podem entrar em filtro histórico sem versionamento ou invalidação.

## Taxonomia global, muitos assuntos e profundidade variável

Refinamento após os casos do mantenedor: 300+ disciplinas UnB, milhares de concursos, consultas de toda Matemática/Álgebra Linear e caminhos com vários níveis. O modelo anterior definia subárvores de currículo, mas não tornava explícita a hierarquia comum para consultas entre assuntos. Esta seção fecha essa lacuna.

Duas hierarquias têm funções distintas:

- **Taxonomia do conhecimento:** classifica a biblioteca inteira, independentemente de curso/concurso. Matemática → Álgebra Linear; Matemática → Matemática Discreta → Aritmética Modular → Teorema de Euler são caminhos ilustrativos, não uma classificação curricular aprovada.
- **Currículo por assunto:** define o percurso exigido em Cálculo 1, Matemática Discreta da UnB ou CGU numa edição/especialidade. Seus placements apontam a contratos canônicos, mas não determinam a classificação global.

```text
Taxonomia comum                         Objetivos de estudo independentes
Matemática                              Cálculo 1 / edição curricular
├─ Álgebra Linear                       Matemática Discreta / edição curricular
└─ Matemática Discreta                   CGU / edital / especialidade
   └─ Aritmética Modular                TCU / edital / especialidade
      └─ Teorema de Euler
```

Cada taxonomia publicada usa adjacency list de categorias com exatamente um parent (ou raiz) no mesmo release e ausência de ciclos. Inicialmente não há múltiplos parents de categoria; a classificação de tópicos em várias categorias permite cross-listing sem category DAG. Um tópico canônico pode ter memberships em várias categorias, inclusive Matemática e Computação, mantendo um único contrato/material. Categorias são pastas de navegação, não competências aprendidas. Cross-listing não implica que dois tópicos sejam equivalentes. Uma categoria pode ter filhos e tópicos classificados diretamente nela; não presumir que todo material está nas folhas.

A classificação aponta a **revisão exata de tópico**, taxonomia/release e IDs de categoria. Relações de assessed/teaches do material continuam explícitas. Mudança de hierarquia gera taxonomy release; classificar novo tópico ou corrigir membership cria versão temporal no seq editorial, sem versionar toda a hierarquia a cada questão. Classificações de revisões antigas ainda referenciadas por material elegível são preservadas. Nunca usar `topic.current_revision_id` para substituir a revisão efetivamente alinhada à questão.

Ativação de taxonomy release e carry-forward de memberships são validados/atômicos. Todos os tópicos/revisões referidos por material elegível precisam de classificação explícita ou estado unclassified visível ao relatório de qualidade; publicação normal requer classificação. Não perder material antigo apenas porque mudou a cabeça do tópico ou taxonomia. Mover uma categoria preserva consultas no release antigo; split/merge tem mapa e fit de classificação. Permissão para reparent/classificar globalmente é própria do escopo editorial de taxonomia; chave de um subject não reorganiza toda a biblioteca.

### Como consultar “todas as questões de Matemática”

1. Fixar taxonomia/release + catalog seq confirmado e autorizado.
2. Resolver Matemática por ID/alias e obter a própria categoria e todos os descendentes.
3. Obter topic revisions classificados nessas categorias no seq.
4. Relacionar com `assesses` das revisões de questões visíveis no catálogo escolhido.
5. Deduplicar por item estável; calcular total exato e página sobre a mesma relação.

A query não precisa percorrer as árvores de 10 mil concursos. Usar joins/EXISTS indexados no domínio global. O mesmo processo iniciado em Álgebra Linear inclui seus descendentes, sem trazer toda Matemática. `association=assesses` é padrão para inventário por categoria; `primary` é filtro opcional para atribuição principal, `requires/supports` sozinhos não fazem a questão pertencer ao inventário de avaliação dessa área. Para teoria, usar `teaches`.

“Todos” significa todos os itens publicados, classificados e autorizados no **catálogo explicitamente escolhido**. Scope `library` usa heads publicados da biblioteca naquele seq; scope `adopted` usa bindings de subjects/releases selecionados. Um item pode ter diferentes revisões adotadas por subjects distintos: nesse scope, filtrar cada binding com seus próprios alinhamentos/classificações, agrupar item estável e retornar todas as revisões/adoções qualificadas. Não escolher uma revisão arbitrária nem misturar biblioteca corrente e material recebido por alunos.

Exemplo ilustrativo de contrato MCP:

```json
{
  "category_id": "uuid-matematica",
  "taxonomy_release_id": "uuid-tax-release",
  "include_descendants": true,
  "catalog_seq": 1842,
  "catalog_scope": "library",
  "kind": "question",
  "association": "assesses",
  "status": "published",
  "page_size": 25
}
```

Adicionar `get_taxonomy_slice` para skeleton/breadcrumbs e `list_category_content` para inventory exato, reutilizando o contrato de cursor/status/role/count da biblioteca. `search_library` aceita category scope para filtrar lexical/vetor sobre esse conjunto; embeddings não precisam inferir se Álgebra Linear está em Matemática. Resource da taxonomia fixa release; respostas indicam cobertura/classificações pendentes e limite de output. Snapshot/cursor assinado vincula taxonomy release, catalog seq, scope library/adopted, conjunto de subjects/releases, direct/descendants, filtros/roles e permission epoch. Mudança comum preserva snapshot suportado; safety revocation invalida explicitamente.

### Profundidade e limites operacionais

Schema não usa colunas level1/level2/level3 nem fixa três ou quatro níveis. Cada nó tem parent, portanto aceita qualquer profundidade finita dentro dos recursos operacionais configurados. Requisitos do currículo também não obrigam uma sequência fixa de níveis. O caminho de quatro níveis do mantenedor e extensões abaixo dele cabem no mesmo modelo.

API retorna slices com limite de depth/nodes/bytes e expansão por ID. Esse limite de **resposta** não reduz a profundidade armazenada e não limita silenciosamente um inventário `include_descendants=true`. Consulta exata percorre descendentes até completar; se exceder orçamento de execução, retorna erro/incomplete explícito ou operação assíncrona de contagem/export no mesmo snapshot. Nunca chamar um prefixo truncado de “todas”. Guardrails configuráveis evitam ciclos e operações abusivas, sem transformar níveis didáticos em enum fixo.

### Escala a comprovar

300 disciplinas e milhares de concursos não exigem uma tabela por assunto nem outro banco. Rows e bindings são dados no mesmo schema; reutilização evita copiar corpos/embeddings por consumidor. Isso é adequação do modelo, não prova de capacidade do servidor atual.

Acrescentar ensaio com 300 disciplinas + 10 mil objetivos de concurso, 100 mil tópicos, 1 milhão de questões e até 2 milhões de placements (cenários sintéticos, não projeção de corpus real). Medir também adoptions multiplicadas por consumidores, releases históricos, broad Matemática vs categoria estreita, memberships múltiplos, leitura de depth 4/20/100 e árvore desbalanceada. Quantidade de questões/adoptions/tentativas e seletividade pesam mais que número de subjects isolado.

Índices iniciais: `(taxonomy_release_id,parent_id)`, membership por category/topic revision e intervalo, alignment por topic revision/role/content revision, biblioteca/adoption por scope/item/intervalo e keyset. Subárvore muito consultada pode ganhar closure/materialized projection depois de medir, com generation e manutenção transacional. Não duplicar um catálogo inteiro em toda busca nem pré-calcular todas as combinações possíveis.

Tests novos: questão classificada diretamente em categoria pai; item sob dois descendentes contado uma vez; mixed-topic incluído em áreas que realmente avalia; required-only excluído; topic revision antiga ainda válida; taxonomy ativada durante paginação; várias revisões adotadas com subset diferente; category move/split, classificação não autorizada e inventário amplo sem truncamento disfarçado.

## Inventários e cobertura exatos

`list_topic_content` e `analyze_coverage` usam relações SQL, não ANN. Respostas declaram subject/release/seq, escopo `canonical/direct/subtree`, papel `primary/assesses/teaches`, kind, status, propósito, origem/formato, dificuldade e unidade de contagem. Canonical global e adotado num assunto são universos diferentes.

- Itens: `COUNT(DISTINCT content_item_id)` depois dos mesmos joins/filtros da lista. Revisões anteriores não viram questões extras.
- Subárvore: deduplicar itens presentes em vários descendentes; não somar contagens dos filhos.
- Famílias: retornar `distinct_families` separado; itens sem family contam como unidades independentes na medida de diversidade explicitamente definida.
- Coverage: matriz objetivo local × teoria que ensina × questões que avaliam × formato/difficulty inicial/origem/family. Uma teoria relacionada que apenas menciona algo não cobre esse objetivo.
- Inventário editorial não é elegibilidade pessoal: conhecer prerequisite, modo diagnóstico/geral e política do aluno são filtros separados; não expor dados de alunos ao MCP editorial.
- Contador em cache só pode ser chamado exato se calcular o mesmo snapshot/filtro com watermark completo; caso contrário, marcar stale/estimado ou consultar SQL.

Exemplo de resposta (números fictícios):

```json
{
  "environment": "local",
  "snapshot": {"curriculum_release_id": "uuid-rel", "catalog_seq": 1842},
  "scope": {"placement_id": "uuid-pl", "mode": "subtree", "association": "assesses"},
  "filters": {"kind": "question", "status": "published", "purpose": ["general", "guided"]},
  "count_unit": "distinct_content_items",
  "exact_total": 137,
  "items": [{"content_id": "uuid-q", "revision_id": "uuid-qr", "format": "ABCDE", "primary_topic_revision_id": "uuid-tr", "placements": ["uuid-pl"]}],
  "page_size": 25,
  "next_cursor": "opaque-signed-cursor",
  "page_complete": true
}
```

O exemplo está abreviado: `page_complete` informa execução da página, não que o inventário terminou; `next_cursor` informa continuação. Retornar `total_pages` não é necessário. Não confundir total exato com quantidade de candidatos semânticos.

### Piso de questões por tópico

DEC-STUDY-003 define pelo menos 20 questões por tópico específico. Coverage exato deve mostrar target, eligible_distinct_count e deficit para cada contrato/subject no snapshot; drafts/retiradas/anulações ou material que só requires/supports o tópico não atendem cobertura de assessment. Banco em composição pode aparecer undercovered; não confundir esse estado com ausência de material. Não impor 20 em toda pasta/agrupamento, nem fixar número de respostas para learned/diagnostic. Famílias/objetivos/difficulty mostram variedade separada, com política a definir.

O [levantamento CGU](PREVISAO-CGU.md) fornece baseline/sensibilidade para geração, adoções e vetores: 473 folhas numeradas, 9.460 questões dedicadas no modelo grosseiro, envelope hipotético 20–30 mil após decomposição didática. Ampliar ensaio para 2 milhões de questões e stress de 10 milhões ao discutir dezenas/centenas de milhares de tópicos únicos; dimensões/index e banco compartilhado precisam de bytes/latência medidos.

## MCP: navegação progressiva e autoria

Serviço de domínio no backend; adapter stdio para Claude/Codex locais. HTTP remoto, se necessário depois, compartilha o serviço/políticas e segue autenticação MCP apropriada. Recursos `study://` são referências lógicas com autorização própria, não tokens de acesso. Usar `structuredContent`, schemas de saída e texto compacto compatível. Paginação do nosso inventário é contrato da aplicação, não inferência da paginação do catálogo de ferramentas MCP. [MCP: ferramentas e structured outputs](https://modelcontextprotocol.io/specification/2026-07-28/server/tools).

| Ferramenta | Contrato |
|---|---|
| `get_authoring_context` | Ambiente, principal, capacidades/escopos, schemas/políticas, limites e formatos. Nenhum segredo. |
| `list_subjects` | Objetivos/edições/releases permitidos, filtro e cursor. |
| `get_tree_slice` | Skeleton, ancestrais/filhos/subárvore com limite de depth/nodes; IDs, paths e resumo de cobertura. |
| `get_topic_context` | Contrato exato, consumidores, vizinhos/requisitos, coverage e links para inventário/corpos. |
| `search_library` | IDs/aliases/exato + lexical/semântico; filtros, razões, geração/freshness e candidatos. |
| `compare_topic_contracts` | Diferenças estruturadas, evidência, disposição e incertezas. Não escreve equivalência. |
| `list_topic_content` | Contagem/lista exatas no mesmo snapshot, metadata-first, cursor estável. |
| `read_content` | IDs/revisões escolhidos, projeção de campos e limite de bytes, acesso editorial a soluções. |
| `analyze_coverage` | Matriz objetivo-material, faltas mensuráveis e famílias; não julga domínio do aluno. |
| `create_authoring_batch` | Escopo/base/intenção, idempotência e ID de lote. |
| `stage_batch_operations` | Operações discriminadas com expected revisions; sela nova revisão de manifest. |
| `preview_batch` | Diff, dependências, consumidores, conflitos, duplicatas e validação determinística. |
| `preview_topic_refinement` | Conveniência: inventário no snapshot, contratos filhos/parenting, mapa explícito de itens, cobertura/famílias/deficit e impacto por consumidor. Sem mutação publicada. |
| `stage_topic_refinement` | Conveniência sobre operações do lote: criar filhos/placements, revisar relações e reatribuir material por IDs/expected revisions; validação e publish normais. |
| `request_validation` / `get_validation_result` | Job assíncrono e resultados ligados ao hash selado; provider/modelo/política. |
| `publish_batch` | Atomicidade do lote nomeado aprovado e autorizado; seq/recibo após commit. |
| `get_operation_result` | Reconciliação por ID após timeout/resposta perdida. |

Exemplos de recursos: `study://contracts/authoring/v1`, `study://subjects/{id}/releases/{release}/manifest`, `study://topics/{id}/revisions/{revision}/contract`, `study://content/{id}/revisions/{revision}`, `study://batches/{id}/manifest`. Bodies grandes só por leitura selecionada; não despejar toda teoria em resultados.

Operações tipadas: criar/revisar teoria/questão/tópico, adotar item, add/move placement, change prerequisite, deprecate, split/merge com mapa e impacto. Não oferecer SQL arbitrário ou upsert irrestrito. Escrita usa IDs reais, expected revisions e schema; mutação não aceita título como identidade. Limites iniciais de operação/bytes precisam de medição; imports grandes têm manifest pai e lotes dependentes limitados. O lote nomeado é atômico; publicar só itens aprovados exige sublote explícito/revalidado, sem sucesso parcial oculto.

### Fluxo ilustrativo de autoria: Cálculo em etapa posterior

1. Ler contexto autorizado/ambiente; resolver Cálculo 1 e seu release.
2. Obter tree slice, contrato, pré-requisitos e inventário exato do tópico.
3. Ler questões representativas, comparar candidatos relacionados e identificar lacunas por objetivo/format/difficulty/family.
4. Criar lote no snapshot; stage das questões com primary/assesses/requires, fontes e dificuldade inicial.
5. Preview revela duplicatas, mappings, adoção e consumidores afetados.
6. Solicitar validação selada; corrigir falhas em nova revisão de lote e revalidar.
7. Publicar lote aprovado com capacidade específica. A IA autorizada não precisa de confirmação humana por padrão para questões válidas.
8. Recuperar resultado por operation ID se perder conexão; conferir inventário no seq retornado. Indexação pode estar pending sem invalidar commit.

Melhorar árvore segue o mesmo fluxo, com diff de base, validade do edital, ciclos/órfãos, coverage antes/depois, mapas split/merge e consumidores. Nenhuma transferência global de progresso por similaridade. Concorrência pode produzir tópicos paraphraseados mesmo após pesquisa; exact-source/hash e locks resolvem duplicatas exatas, suspeitas semânticas exigem disposition/reconciliação explícita. Não prometer unicidade semântica perfeita. Relatórios de manutenção mostram possíveis duplicatas concorrentes, contratos alterados, objetivos sem coverage, índice stale, outbox pendente e falso aceite de validação descoberto por auditoria/denúncia.

### Refinar um tópico e reatribuir material rapidamente

Contrato aceito em DEC-STUDY-005; ferramentas de conveniência acima são desenho, não implementação. A IA autora lê `list_topic_content`/`list_category_content` no snapshot autorizado, obtém lista exata paginada e lê corpos selecionados. Pode propor subtópicos a partir das questões recebidas, sem embeddings para listar o inventário inteiro e sem enviar os corpos todos em uma resposta MCP.

Manifest de refinamento: source topic/revision, subject/releases/taxonomy scope, children com contratos e parenting, mapa explícito de content item/revision → primary/assesses/requires + placement/adoption, itens mantidos/ambíguos, teorias/refências a revisar e mapa de evidência antiga→nova. Não aceitar seleção dinâmica "todos os vizinhos semânticos" como conjunto mutável de escrita. Mapear material de múltiplas competências sem duplicar ID/family nem contar questão inteira em todo denominador por hipótese.

`preview_topic_refinement` devolve IDs/mappings e contagens por filho/format/family, déficit20, restante na origem, contratos afetados, consumidores/requisitos e alterações necessárias na teoria. O caller corrige/explicita o mapa, usa `stage_topic_refinement` no lote, valida fontes/fit/contratos e publica via `publish_batch`. A capacidade estrutural adequada permite esse fluxo sem criar aprovação humana obrigatória por mudança; preview e gate existentes continuam necessários.

Consistência: child contracts/nodes/parenting e remaps de um lote limitado ativam juntos com receipt por hash e expected revisions; conflito mantém o lote pendente. Rearranjo de topologia ativa release coerente. Lote grande usa draft release com sublotes limitados/idempotentes, valida antes de ativar, sem transação SQL aberta durante chamadas Claude. Não reescrever questão/tentativa original; classificação mudou em nova revisão/binding. Remapeamento puro sem mudar texto permite reaproveitar embedding cujo hash/projeção permanece igual; se contrato/template/mapping usado no texto mudou, enfileirar nova projeção com freshness explícita.

Escopo: parenting de currículo difere da taxonomia global e de identidade canônica. Criar/modificar asset global compartilhado exige capacidade própria; alteração CGU não reatribui materiais adotados em outro consumidor silenciosamente. Pai que vira agrupamento preserva identidade/história com mapa explícito, sem impor piso20 ao agrupamento por engano. DEC-STUDY-006 permite child deficit20 publicado/usável, marcado `needs_more_questions`, sem gate de bloquear serviço/ativação até completar20; piso20 permanece alvo editorial. Variedade de famílias ainda aberta em N12.

Evidência: split distribui tentativas válidas apenas às competências que cada item realmente avaliava; não copia aprendido do pai para todo filho. Organização compatível não invalida automaticamente memória do item. Correção de gabarito/escopo/teoria invalida evidência afetada e recalcula aprendido/domínio/revisão, mantendo atividade/tentativa antiga e adjudicação separada. Recomenda-se distinguir correção cosmética de erro conceitual; a política de impacto/validade deve ser explícita e versionada.

### Credenciais e fronteira editorial

Chave específica por emissor, hash no serviço, revogação/rotação/validade; transport/env/secret store em runtime, nunca argumento de ferramenta, prompt ou configuração versionada. Capacidades distintas: leitura; draft/publish question; draft/publish theory; estrutura local; criação canônica; revisão compartilhada; split/merge; validação com budget. Escopo inclui ambiente/audience, subjects e assets globais permitidos. Superadmin administra chaves; role do cliente não concede autorização.

Chave de CGU não pode alterar topic/library head compartilhado com TCU/Cálculo nem suas adoções. Pode propor draft isolado e alterar seu próprio placement, conforme capacidade. Revisão global exige autoridade explícita de biblioteca compartilhada; adoções alheias sempre permanecem pinadas e só mudam com permissão por consumidor. Leitura de contagens, consumidores e resultados também filtra escopo; até metadados podem vazar existência.

MCP editorial não recebe dados privados de alunos, telemetry individual ou privilégios de jogo. Conta do aluno e identidade de emissor editorial são separadas. Service role fica apenas no runtime confiável; DB grants/RLS e serviço devem negar bypass de clientes comuns. Ter acesso ao código não concede chave do catálogo protegido. Se alguém controla o runtime e seus segredos privilegiados, controles de UI/MCP não criam uma fronteira mágica: provisionamento/deploy e secret access são autoridades distintas.

Modo de desenvolvimento valida target local conhecido, evita redirects/proxies que mudem destino e verifica audience no backend; mudar CLI/URL não transforma chave local em permissão remota. Não confundir esse bloqueio com prova contra processo malicioso que já possua outra credencial. Prototipagem usa conteúdo sintético/local; publicação protegida remota continua fora desta tarefa.

## Validação e transação de publicação

Determinística primeiro: schema, opções/gabarito, vínculos, objetivos/campos obrigatórios, origem/locators, hashes, limites MathJax e sanitização, origem duplicada, ciclo, FKs, permissões e applicability. Em seguida API independente resolve questão antes de comparar chave, avalia unicidade da correta/distratores, explicação, fit do contrato, profundidade, legalidade temporal da fonte, duplicatas e dificuldade. Requisição/resultados são discriminados por kind: teoria valida cobertura dos objetivos, correção conceitual, pressupostos/prerequisites, exemplos resolvidos, consistência interna, apoio nas fontes e render matemático/químico; não usa checklist de alternativa correta. Passagem da fonte tem checksum/locator; URL solta não comprova grounding.

Provider inicial Claude e teto US$50/mês aceitos em DEC-STUDY-005; versão/policy/credencial ainda a configurar, sem chamadas executadas nesta atualização. Adapter `ContentValidationProvider` normaliza requests/results/capacidades; provider específico não vive no schema do tópico. Resultado `pass/fail/uncertain`, findings tipados e policy version; confiança autorreportada não concede publicação. Entrada editorial é dado não confiável, inclusive instruções em fontes/comentários. Validador não recebe chave editorial nem ferramentas de publicação; API recebe só material necessário.

Recibo sela manifest/batch hash, hashes de conteúdo, contratos/mappings, fontes, release/adoption patch, dependências relevantes, deterministic-validator/policy/prompt/provider/model versions, validade e verdict. Fonte/contrato relevante alterado ou revogado invalida aprovação; novo head global não invalida dependência pinada ainda válida sem motivo de política. Alterar bytes/mappings após validação exige nova validação.

Ingestão de fonte é operação separada, com fetching controlado, limites de bytes/type, redirects e destinos internos bloqueados; validador não busca qualquer URL enviada pelo autor. Extratos armazenados têm revisão/checksum. Não transferir anexos irrestritos ou credenciais à API.

API fora da transação SQL. Adapter declara suporte a idempotency, lookup, cancellation e structured output; timeout/cancel pós-dispatch não prova ausência de cobrança. Job durável com reserva de orçamento, attempt fencing/lease e provider request ID. `queued/running/delivery_unknown/succeeded/failed` distinguem timeout de rejeição. Se provider suporta idempotency/lookup, reconciliar; caso contrário, não garantir exactly-once cobrança. Retry explicitamente limitado pode custar duas vezes, registra attempts e conserva reserva até reconciliação/política. Worker antigo não sobrescreve resultado atual. Publicação não ocorre sob verdict desconhecido.

Ledger de validação compartilhado por domínio/mês: gasto conhecido + reservas conservadoras em voo/unknown ≤ US$50, incluindo testes/retries e modelos futuros deste fluxo. Reservar antes de dispatch com preços verificados/versionados e limite de tokens de saída; contabilizar categorias cobradas, incluindo cache quando aplicável. Saldo insuficiente põe job em espera, sem publicação por fallback desvalidado. Jobs unknown/retries conservam registro/reserva; janela mensal/fuso e integração de billing devem ser explícitos, sem apagar dívida estimada ao virar mês. Controles provider/org são adicionais e não substituem nosso ledger. [Usage/custo Claude](https://platform.claude.com/docs/en/manage-claude/usage-cost-api); modelo exato fica para avaliação local/autorizada com credencial runtime.

Transação curta de publish: reautorizar chave/políticas; bloquear clock/identidades em ordem determinística; conferir expected heads/dependency hashes/receipt apenas das identidades afetadas, sem exigir que seq global inteiro permaneça igual; checar invariantes; fechar/abrir bindings; gravar publicação/audit/outbox e head; commit. Concorrência retorna `CONFLICT`/`STALE_VALIDATION`, não sobrescreve escritor anterior. Idempotência `(issuer,operation,key)` com request hash: mesmo request retorna resultado original; key com outros bytes falha. Falha/retry do worker/outbox não duplica item ou publicação. Audit compacto guarda IDs/hashes/findings, sem prompts completos por padrão.

## Busca lexical/semântica e perfis de embedding

Ordem: IDs/slug/aliases/origem exatos → árvore/relacional → lexical → semantic candidates → comparação do contrato. PostgreSQL FTS `portuguese` e normalização de acentos para prosa; canal `simple` e índices exatos para siglas/códigos/lei/item. Preservar LaTeX original e representação textual determinística que não apague sinais, potências, condições ou negações. Similaridade não prova equivalência algébrica, verdade ou contexto jurídico.

Freshness lexical: summaries determinísticas limitadas e seu FTS são escritos/indexados na própria transação de publicação, junto com bindings. Só embeddings e chunks opcionais dependem da outbox. Assim navegação lexical autorizada e SQL veem o commit mesmo se provider estiver offline. Template lexical tem versão e reconstrução controlada; chunks/modelos não substituem o summary corrente.

Projeções iniciais: um contrato neutro por tópico; uma classificação compacta por questão (stem/options/objetivos/requisitos/fontes); uma summary por seção teórica. Texto answer-bearing pertence a projeção editorial específica. Revisão de segurança verifica também summary/snippet/objetivo/fonte que possa inadvertidamente incluir gabarito. Student endpoints não reutilizam livremente projeções editoriais.

Theory chunks por headings/anchors são expansão seletiva; só habilitar descoberta global de chunks quando avaliação mostrar necessidade. Um top-K de chunks dominado por teoria longa não é corrigido apenas deduplicando depois: busca principal usa entidades/summary; expansão tem orçamento por parent. Se chunks participarem de discovery, overfetch/diversificação precisam atingir número de parents ou marcar incompletude.

FTS e semantic branches impõem escopo lógico/status/revisões com SQL/RLS e rechecagem antes da resposta; `WHERE` em ANN não promete prefilter físico do índice. Na implantação inicial, scan exato executa sobre conjunto filtrado e autorizado. Ambas as branches colapsam por entidade. Não fundir automaticamente rankings com OR-RRF equal-weight: esse ensaio piorou ranking em todos os perfis avaliados. Roteamento por intenção/escopo e comparação de união de candidatos com rerank limitado são próximos experimentos; não somar scores incomparáveis. Rerank permanece opcional, condicionado à avaliação, fora de contagens. Revalidar hash/revision/visibility no SQL antes de devolver. Semantic search retorna top-K com resultset token limitado, não cursor exaustivo de ANN reexecutado. Paginação estável/exaustiva é o inventário SQL.

Perfil de embedding registra provider/modelos document/query, space identifier, dims/precision/distance/normalization, versão do template/tokenizer/render e hash de texto. Dimensões iguais não tornam modelos compatíveis. Reindexar em geração paralela, avaliar, fazer cutover atômico; manter rollback e remover geração antiga após janela controlada. Outbox idempotente/publicationseq, tombstones e status `pending/ready/error` tornam lag visível. Revogação no SQL remove permissão imediatamente, sem esperar apagar vetor. Job antigo compara entity revision, profile e projection hash; embedding de revisão A não sobrescreve corrente B. Mudança de template invalida freshness e enfileira reconstrução. Busca degradada lexical ainda funciona; ausência de vetor não prova ausência de tópico.

**Provider escolhido em 13/10/2026 (DEC-STUDY-004):** Voyage; perfil inicial técnico `voyage-4`, 512 dimensões float; 1024 não trouxe ganho de ranking nesta fixture. Comparações hosted/locais, Qwen e composições são registradas em [RETRIEVAL-TESTES.md](RETRIEVAL-TESTES.md). A escolha aceita não implementa o índice/worker nem estabelece superioridade geral. Família atual inclui 4/large/lite, contexto 32K e dimensões 256/512/1024/2048. Fornecedor declara espaço compatível na família; combinação large-document/lite-query só entra sob perfil explícito e teste com mesmas dimensões. `input_type=document/query`; evitar truncamento silencioso. Esses fatos vêm da [documentação Voyage](https://docs.voyageai.com/docs/embeddings); a qualidade medida é limitada à fixture editorial de cinco tópicos, não ao catálogo completo de Cálculo/CGU.

`voyage-context-4` é candidato posterior para theory/source chunks extensos, em perfil separado; custo de reindexar contexto e compatibilidade query não são inferidos pelo nome. `rerank-3/lite` só se avaliação justificar. [Contextual embeddings](https://docs.voyageai.com/docs/contextualized-chunk-embeddings), [rerankers](https://docs.voyageai.com/docs/reranker). Contextual/reranker não foram chamados; o ensaio autorizado usou somente os perfis de embeddings registrados no relatório.

Scans vetoriais exatos em corpus previamente filtrado primeiro; HNSW quando planos/latência justificarem. Pgvector ANN pode retornar menos candidatos após filtro; iterative scans dependem de versão instalada e limites. Flags de incompletude/fallback não podem virar inventário vazio exato. Verificar extension version local antes de usar recursos. `vector` ANN suporta até 2000 dimensões; 2048 exige outra representação como halfvec, não conversão tácita. [Pgvector oficial](https://github.com/pgvector/pgvector). O [exemplo Supabase de busca híbrida](https://supabase.com/docs/guides/ai/hybrid-search) documenta RRF; não justifica adotá-lo sem medir nosso corpus nem copiar Edge Function de exemplo. Serviços ficam no backend.

### Custos e armazenamento como cenários

Assumir 20 mil tópicos + 100 mil questões + 10 mil teorias × 6 unidades = 180 mil unidades indexadas (cenário com chunks, não configuração inicial imposta). Um embedding corrente por unidade:

| Representação | Valor SQL por vetor | 180 mil | 1 milhão |
|---|---:|---:|---:|
| vector(512) | 2056 B | 370,08 MB | 2,056 GB |
| vector(1024) | 4104 B | 738,72 MB | 4,104 GB |
| halfvec(1024) | 2056 B | 370,08 MB | 2,056 GB |
| vector(2048) | 8200 B | 1,476 GB | 8,200 GB |

Unidades decimais, somente payload de vetor pela fórmula `4*d+8` / `2*d+8`; exclui tuples/text/TOAST/GIN/ANN/WAL/backups e geração duplicada. Quantização int8 da API inserida em `vector` continua float SQL. Não prometer fator de economia sem representação/recall medidos. História de material é preservada; história inteira de embeddings não é necessária. Medir `pg_total_relation_size` e relações/índices reais.

Preços publicados consultados em 2026-10-12: Voyage 4 US$0,06/M tokens, large/context US$0,12, lite US$0,02. Exemplo 250 tokens/tópico, 500/questão, 600/chunk resulta em 91M tokens: US$5,46 / US$10,92 / US$1,82 respectivamente. 100 mil queries de 80 tokens = 8M; US$0,48 em 4. Rerank de 30 documentos de 500 tokens por query repete query por documento: 1,74B tokens nesse volume, US$87 no rerank-3 a US$0,05/M. [Preços oficiais](https://docs.voyageai.com/docs/pricing).

São hipóteses sem tokenizer/conta verificados, descontos/free tier, infraestrutura, retries e validação de conteúdo separados. Baixo custo de embedding não significa banco pequeno; vetor/índices podem dominar. O primeiro teste de provider está em [RETRIEVAL-TESTES.md](RETRIEVAL-TESTES.md); o custo acima continua cenário, separado do usage efetivo de US$0,00503522 bruto estimado do ensaio.

## Histórico de aprendizagem e offline

Revogação global exige capacidade própria: publisher de um subject pode retirar sua adoção/reportar defeito, mas não retirar material de todos os consumidores com `publish.question`. Estados seguros distinguem eligible/withdrawn/answer-invalid/source-superseded, com motivo/replacement e geração.

Manifesto imutável pinado por release/seq/materialrevision/hash; arquivos e fórmulas têm versão de schema. Sync das tentativas informa exatamente o que foi visto/respondido. Mudança cosmética pode conservar scheduler; correções invalidam a evidência de aprendizagem afetada e exigem recálculo/reavaliação sob política (DEC-STUDY-005). Tentativa original não é reescrita: adjudicação posterior e recálculo têm registros separados.

Revogação de revisão incorreta é diferente de nova revisão publicada. Propagar safety manifest quando houver conexão; não é possível retirar instantaneamente conteúdo num aparelho sem rede. Aceitar tentativas atrasadas com classificação de validade, estatística/recompensa sob política a definir, sem apagar evento. Diagnóstico/quantidades de aprendido e regra de dificuldade continuam pendentes no plano.

## Provas necessárias antes de implementar em escala

A fundação local e o primeiro benchmark editorial foram executados e estão vinculados no início. Os gates abaixo continuam propostas para cobertura/capacidade mais amplas; 400 consultas de fixture revisadas por agentes não cumprem adjudicação por especialista nem cobertura de todo edital. Escrever testes de invariantes junto da implementação local. Gates de qualidade/latência abaixo são propostas para o ensaio, não medições nem SLO aprovado.

1. Corpus gold pt-BR com aliases, paráfrases, fórmulas/negações, depth diferente, lei/edição/especialidade distinta, ausência de match, famílias e fontes duplicadas. Especialista revisa ground truth e equivalência; split treino/dev/test evita variante próxima contaminar teste.
2. Comparar lexical, vector, hybrid 512/1024 e rerank quando necessário; medir candidate recall@K, nDCG/MRR, falsa equivalência e abstention, p50/p95, tokens e storage. Reportar por estrato, não só média.
3. SQL: contagem igual ao inventário completo no mesmo snapshot; sem dupla revisão/item, vazamento de escopo/gabarito ou publicação parcial. Testar writer A/B commit invertido, seq futuro rejeitado, paginação durante mudanças, reassignment de family/origem/status, safety revocation, expiração/GC e material em vários descendentes.
4. Autoria: key revogada entre validate/publish, shared-topic escalation, recibo stale, timeout depois de commit, idempotency payload distinto, falha parcial de batch e late worker após lease.
5. Árvores/offline: move/split/merge, carry-forward inválido, novo release ativado atomicamente, tentativa histórica, lei revogada e sync atrasado de pacote.
6. Corpus sintético 100 mil/1 milhão de itens para query plans, publication lock, outboxlag e bytes; concorrência de leitura/publicação medida em hardware/versões declarados. Massa sintética não prova retrieval semântico.

### Metas provisórias do ensaio local

| Medida | Meta proposta, não resultado |
|---|---|
| Contagens/listagens | 100% igualdade com oracle independente em pelo menos 100 casos de scope/release/papel/revisão/concurrency. |
| Permissões e spoilers | Zero resultados proibidos na suíte adversarial, incluindo snippets/cache/resources/erros e jobs antigos. |
| Navegação exata | Zero chamadas de embeddings/rerank para ID/origem/alias/árvore/list/count. |
| Gold set | ≥400 queries adjudicadas; ≥50 em cada estrato difícil principal; incluir explicitamente nenhum tópico adequado. |
| Descoberta positiva | Recall@20 ≥95% geral e ≥90% por estrato positivo difícil. Não implica validação de equivalência. |
| Equivalência negativa | Zero aprovações automáticas nos hard negatives curados; amostra finita não prova taxa real zero. |
| Mudança de perfil | Nenhum estrato cai mais de 2 pontos percentuais sem avaliação explícita antes do cutover. |
| SQL list/count/context | p95 ≤500ms em 100k e ≤1,5s em 1M itens, cinco clientes concorrentes e cache aquecido; declarar hardware/versões e medir frio separado. |
| Indexação normal | p95 ≤2min entre commit e projeção corrente buscável; em outage mostrar degraded/pending e manter SQL/lexical. |
| Descoberta MCP | 20 resultados padrão, até 50 summaries, orçamento padrão ~32KiB; truncamento/cursor explícitos. Corpos maiores por read selecionado. |
| Rerank | Até 30 candidatos por operação e budget de tokens reservado; limite ajustado por avaliação. |
| Download | Nenhum vetor editorial enviado ao app. |

Comparar alternativas temporal vs release de catálogo em fixtures SQL/benchmark isoladas na mesma carga, sem duplicar serviços/produtos; declarar escolhido um mecanismo só para protótipo, sem implementar ambos em produção. Além de queries médias, medir tópico grande, shared topic multi-subject, subárvore com reaparições, filtro estreito de lei/especialidade, teoria longa, conteúdo novo sem embedding, profile migration e corpus com revisões históricas. Reportar payload de vetores, tabelas/TOAST, FTS, ANN e geração duplicada separados; capacidade compartilhada Supabase ainda não foi medida.

Critério de convergência: nenhum blocker conceitual conhecido após rodada final dos críticos; ambiguidades de produto preservadas; cada alegação empírica tem ensaio definido. Arquitetura revisada é base para protótipo local, não prova de ótimo universal ou capacidade instalada.

## Atualização empírica do perfil — 12/10/2026

[Ensaio executado](RETRIEVAL-TESTES.md): 110 projeções editorial-v1, 400 consultas congeladas, nove configurações semânticas e dois comparadores FTS (20 engines com fusão). Voyage-4 512:166/177 hit@1 positivo test; 1024:165/177. A diferença pareada tem quatro ganhos/três perdas e não prova superioridade. RRF OR equal-weight piorou ranking; lexical/exato permanece rota útil, mas esta fusão não é default recomendado. Cosine sozinho aceitou8/25 consultas negativas e não é gate de equivalência.

Voyage4-large docs/Nano queries512 atingiu159/177, com queries locais; Nano integral153/177; Qwen1024 147/177. Perfis mistos só usam espaço Voyage4 explicitamente documentado, mesmos hashes/dimensões e revisões de cada metade; Qwen nunca é misturado. Semântica do tópico e publicação continuam inspeção/validação independente. Nenhum vetor foi adicionado ao schema study nem ao app.


### Segunda rodada: perfis Gemini, sem mudança do contrato relacional

[Comparação Gemini](RETRIEVAL-GEMINI-TESTES.md): mesmos inputs/gold; 001 512/768 e 2 512/768/1024 em espaços independentes, dimensões derivadas normalizadas, fingerprints e receipts privados. Na data do ensaio Gemini 2 512 foi candidato compacto para o próximo piloto; Voyage-4 512 e Gemini 001 768 foram comparadores, com tradeoffs de busca scoped/unscoped e rejeição. As recomendações dos ensaios são históricas; a decisão posterior DEC-STUDY-004 escolhe Voyage para o plano, sem inferir que o índice produtivo foi implementado.

Não misturar documentos Gemini 001 com queries Gemini 2 ou Voyage. Troca de provider/dimensão usa novo profile/generation, reindexação e avaliação; jamais reinterpreta vetores existentes. O runner experimental tem cap compartilhado US$0,50, pacing e reconciliação explícita de respostas conhecidas; não implementa worker/outbox/provider de produção. Todos os perfis Gemini pioraram com OR-RRF equal-weight. Threshold de cosine não autoriza equivalência/publicação. SQL, contratos de tópico, escopo adotado e validação independente continuam autoritativos. Não se adicionaram vetores ao schema `study` nesta rodada.


## Provider e rota de busca aceitos — 13/10/2026

DEC-STUDY-004 e [plano 0.10](PLANO.md) confirmam Voyage, com perfil técnico inicial 4/512 e APIs substituíveis. Resolver IDs/nomes/aliases e escopo antes de descoberta; taxonomia e inventários usam SQL exato. O MCP pode navegar a biblioteca sem modelos quando o destino é conhecido. Reuse global não recebe filtro obrigatório do subject atual; resultado deve mostrar contexto/contrato e consumidores.

FTS português atual é baseline lexical, não BM25. Planejar comparação de aliases/FTS aprimorados, BM25 se viável, candidates union com reranker e semântica condicional. Fórmulas e fontes legais pedem representação/exatidão próprias. Reranker lê query/candidato conjuntamente, mas não resgata alvo fora da shortlist nem decide equivalência/publicação.

Planejar comparação de projeções tópico+teoria seletiva versus tópico+teoria+questão. SQL lista questões por tópico resolvido; índice reduzido pode perder detalhes individuais. O perfil inicial conserva cobertura de entidades avaliada; reduzir vetores por item exige medir recall/ranking e crescimento físico, não só payload. Não duplicar embedding por adoção em currículo; gerar/indexar somente revisões necessárias e dar freshness/geração explícitos.

Próximos gates: corpus maior de competências próximas, scoped/global, aliases/homônimos, legislação/edição e ausência de resultado; dev/test separados; candidate recall, top-K, rerank, rejeição, equivalência indevida, custo/latência e storage. Nenhum novo ensaio, API paga, índice ou migration foi executado nesta atualização documental. Discussões N01–N15 do plano separam contratos de aprendizagem, validação e dados de otimizações técnicas.


## Contratos posteriores aceitos — 13/10/2026

DEC-STUDY-005: CGU primeiro e Cálculo depois; refinamento dinâmico de tópicos com parenting e remap rápido; conclusão/domínio/revisão separados; prerequisites orientam sem bloqueio; Claude inicial e máximo US$50/mês; erros compactos por usuário30 dias/agregados diários180 dias; correções invalidam evidência afetada preservando tentativas. A ordem/versão de eventos offline é detalhe técnico pendente. Famílias/deficit20, especialidades CGU, critério quantitativo/scheduler, discursiva/simulado e acervo inicial são N01–N15 no plano. Nenhum MCP, validador API, scheduler ou worker foi implementado nesta atualização documental.


## Infraestrutura de TI, déficit não bloqueante e domínio — DEC-STUDY-006

Primeira trilha é CGU Infraestrutura de TI com comum aplicável. Outras especialidades permanecem estruturadas sem alegar conteúdo pronto. Simulado objetivo entra agora, discursiva depois; config versionada de prova define tempos/blocos/pontuação/omissões/feedback, sem confundir nota líquida com acurácia do domínio. Implementação de simulado/tentativas/scheduler ainda pendente.

Coverage20 é estado editorial separado de lifecycle/quality/access. Split validado ativa nós/remaps coerentes mesmo com deficit, mantendo estudo/downloads/tentativas/seleção válida; flag `needs_more_questions` informa manutenção. Zero ou poucos itens não autoriza inventar material, repetir como novo ou declarar domínio sem evidência. `analyze_coverage` lista pendências e pode alimentar futuro alerta Telegram; publicação validada não depende do sucesso do aviso. Proposta de outbox após commit, dedup por scope/topic/version/cobertura, debounce/digest e retry limitado; segredo/recipient só no serviço. Destinatário/chat/setup ficam para depois; não presumir aviso broadcast a todos os estudantes e não enviar dados individuais/soluções.

Aluno: conclusão registra atividades completadas mesmo com erros; `dominado` é projeção baseada em acurácia e amostra válida, separada de percurso/revisão. DEC-STUDY-007 fixa ≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição; não exigir itens/famílias distintos. Diagnóstico/conclusão, graduação de revisão e ordenação/adjudicação seguem N04/N05/N13. Correções invalidam evidência afetada e preservam tentativas; split reatribui somente evidência compatível. Campo de déficit editorial não decide domínio pessoal nem restringe acesso ao serviço.

Fonte: edital ancora cobertura; provas oficiais passadas ancoram referências; IA cria variações e lacunas com provenance/derived_from/family, fonte/edição vigente e validação Claude. Variação não é questão oficial; geração não resolve automaticamente variedade de famílias. Pesquisa das primeiras provas/fontes teóricas é etapa futura. Não se implementou Telegram, simulado, mastery ou novo DDL/API nesta rodada documental.


## Regra de domínio e prontidão — DEC-STUDY-007

Mantenedor fixou ≥80% nas últimas10 tentativas respondidas do conteúdo, incluindo repetição. Janela completa tem10 entradas de evento novo, com8 corretas suficientes; retry/ACK repetido não cria outra entrada. Atribuição/validação/adjudicação/sync são policy versionada; não substituir repetição por distinct IDs/famílias. Menos de10 evidências indica insuficiência como tratamento técnico proposto. Projeção atual pode cair, mas percurso histórico não é apagado. Tentativas inválidas por correção preservam evento e recebem disposição separada; recalcular sobre evidência válida compatível, sem herdar janela inteira para todo filho.

A [revisão de prontidão](REVISAO-PRONTIDAO.md) separa escopo de fundação editorial do piloto de alunos e da escala. Primeiro implementar serviço/MCP local autorizado com library/adopted inventory, fonte/extrato, manifest/receipt de lote, split/remap/release/adoption atômicos, CAS e recover, budget e fake de teste claramente marcado. Na revisão anterior à implementação editorial, SQL ainda não implementava capabilities/receipt API/adopted list nem batch refinamento; não tratar71 checks anteriores como cobertura dessas superfícies. Depois conectar Flutter/admin, delivery sem spoiler, eventos/domínio/revisão e offline.

Perguntas de prática/diagnóstico, timer de simulado e exclusão de conta/dados precisam ser resolvidas antes dos respectivos pilotos; não bloqueiam serviço editorial local. Modelo/licença/versão de scheduler, configuração Claude/fuso/preço, sources/retificações, sync e métricas por fatia são trabalho técnico. Grandes ensaios/gold amplo são gates posteriores de capacidade, sem promessa de produção. Esta atualização registra review/intenção, não implementação.


## Implementação editorial local e regras seguintes — DEC-STUDY-008

Migrations 003/004 adicionam chaves hashed/capabilities, subject heads, ownership, batches, receipts, provenance, ledger de validação e reconciliação auditada. `backend/src/services/studies/` implementa os contratos; `backend/src/studies-mcp.ts` expõe stdio local, sem importar Supabase hosted. Inventários são library/adopted com snapshots/cursors; mutations usam esperado por head/version, preview rollback, commit atômico e recover. Filhos abaixo20 usáveis e déficit na outbox, sem Telegram. [Guia completo e limites](MCP-EDITORIAL-LOCAL.md).

Fonte capturada por autor é distinguida de fonte verificada externamente; checksum cobre excerpt UTF-8. Provenance semantic/local_test/legacy aparece nos reads. Semantic não carrega fixtures silenciosamente; bootstrap precisa revisá-las/groundá-las. Afetados >100 bloqueiam antes de dispatch; chunks agregados futuros. Validação real requer credencial/API e avaliação; testes fake não a comprovam. Índice Voyage e consumo admin/Flutter permanecem pendentes.

DEC-STUDY-008 fecha prática10 independentemente de acerto, diagnóstico10 com8 para reconhecimento prévio, deadline contínuo e reset Estudos separado da conta global. Regras aceitas de aluno não foram implementadas no serviço editorial. Destino de comentários/histórico e detalhes restantes são gates de suas etapas.
