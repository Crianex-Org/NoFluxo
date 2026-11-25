# Plano: busca de disciplinas ranqueada, com optativas priorizadas

**Data:** 24/11/2026 · **Branch:** `correcao_darcyAI` (ou uma nova, sem upstream em `origin/main`)
**Origem:** bateria manual da Darcy de 24/11 e a discussão sobre a busca de optativas.
**Estado:** proposta. Nada implementado.

## 1. Problema

"Me sugere optativas de inteligência artificial" no Montador recomenda só a CIC0190. A
CIC0287 (Redes Neurais Artificiais e Aprendizagem Profunda) é optativa da matriz 1856/3,
tem turma em 2026.2 e não aparece.

Como a busca funciona hoje:
- **Expansão:** o modelo gera até 4 termos (`MAX_TERMOS_BUSCA`). Nas três rodadas medidas:
  "inteligência artificial", "IA", "aprendizado de máquina" e "sistemas inteligentes".
- **Busca por termo:** o serviço Python (`mcp_agent/api_producao.py`,
  `ferramenta_buscar_materias_unb`) chama `match_materias` uma vez por termo. Cada chamada
  traz as 20 mais parecidas das cerca de 26 mil matérias de `materias_vetorizadas`.
- **Junção:** guarda a maior semelhança de cada matéria, ordena e corta nas **25** primeiras.
- **Só depois do corte:** o backend filtra por matriz, já cursadas, oferta e pré-requisito.

Medido com os dados reais:

| Termo | Posição da CIC0287 | Optativas da matriz entre as 20 |
|---|---|---|
| inteligência artificial | fora das 20 | DPG0685, CIC0193, CIC0288 |
| IA | fora das 20 | nenhuma |
| aprendizado de máquina | 15ª (0,79) | CIC0286, CIC0287, CIC0288, CIC0193 |
| sistemas inteligentes | fora das 20 | CIC0193, DPG0781 |
| redes neurais (o modelo não usou) | 3ª (0,81) | CIC0287, CIC0193, CIC0235 |

Os quatro termos juntam 68 candidatas. A CIC0287 fica fora das 25 tanto na junção atual
quanto numa junção por fusão de posições (RRF). As vagas vão para matérias de outros
cursos que são pertinentes ao tema (ICE0006 Formação em IA, 0,83). Nove das 25 são
genéricas:
- Práticas de extensão em IA: ICE0013, ICE0014, ICE0015;
- Monitoria em…: CIC0519, CIC0403, FGA0442;
- Projeto integrador em IA: ICE0008, ICE0009, ICE0010.

**Causa:** o corte acontece antes do filtro pela matriz. As optativas do aluno disputam
as mesmas vagas com o catálogo inteiro. Melhorar só a ordem não resolve: o que já foi
cortado não volta.

Paliativos já feitos (`1cb22f9c`, `91215ee5`): complemento pelo nome da optativa,
equivalências e pré-requisito. Eles não cobrem este caso, porque o nome "Redes Neurais
Artificiais…" não contém "inteligência artificial".

## 2. Desenho

1. **Expansão de termos** como hoje, com a instrução de preferir subtemas (ex.: "redes
   neurais", "visão computacional") a sigla solta ("IA").
2. **Uma nota por disciplina**, que combina todos os termos:
   `nota = maior semelhança entre os termos + bônus por termo adicional em que ela aparece`.
   O bônus é pequeno (ponto de partida: 0,01 por termo, até 0,03) e é calibrado na fase 0.
3. **Duas listas, ranqueadas pela nota, da maior para a menor:**
   - **Optativas da matriz:** os vetores dos termos são comparados **só** com as optativas
     pendentes do aluno (cerca de 130). Matérias de outros cursos não disputam essas vagas.
   - **Módulo livre:** catálogo fora da matriz, sem as disciplinas genéricas, como antes.
4. **Filtros antes do corte, no backend:** já cursadas, equivalências, oferta (no
   Montador) e genéricas (só módulo livre). O pré-requisito pendente é marcado, não
   filtrado.
5. **Cortes separados:**
   - optativas acima da nota mínima, até 8;
   - de 3 a 5 módulos livres.
6. **Resposta:** as optativas primeiro e identificadas como tal, depois os módulos livres,
   também identificados. A distinção vem da estrutura (duas listas), não da ordenação.

### Onde fica cada regra

| Regra | Onde | Por quê |
|---|---|---|
| Semelhança vetorial | Banco (`pgvector`) | Os vetores estão lá |
| Embedding dos termos | Python (Gemini) | Já é onde é gerado e registrado no `ai_usage_log` |
| Nota combinada e ranking | Python | Ele tem as semelhanças por termo; devolve as listas já ranqueadas |
| Matriz, já cursadas, equivalência, oferta, genéricas, pré-requisito, cortes | Backend | Regras de negócio que já existem e têm testes em TS; o Python não conhece o aluno |

O Python devolve **mais** candidatas que o corte final, e quem corta é o backend:
- optativas: todas as que passam do limiar, até o tamanho da lista;
- catálogo: até 40.

Assim nenhum filtro do backend age sobre uma lista já cortada.

## 3. Fases

### Fase 0: medição antes de mudar (sem deploy)

- **Script:** `backend/scripts/darcy_busca.ts` (`npm run ia:busca`), modo processo e dados
  reais. Para um conjunto fixo de pedidos, mede:
  - **recall** das optativas esperadas: quantas aparecem entre as 8 primeiras;
  - quantas genéricas há entre os módulos livres;
  - a nota de cada candidata.
- **Casos iniciais** (aluno da matriz 1856/3; os esperados são confirmados no banco antes):

  | Pedido | Optativas esperadas | Não pode vir como optativa |
  |---|---|---|
  | inteligência artificial | CIC0287, CIC0193, CIC0286, CIC0288 | ICE0006 (outro curso) |
  | redes neurais | CIC0287 | CIC0235 (Teleinformática e Redes 1; 0,77 em "redes neurais") |
  | cálculo | MAT0027, MAT0075 | MAT0025, MAT0026 (obrigatórias) |
  | banco de dados | nenhuma (só obrigatórias: CIC0097, CIC0101) | — |
  | um tema de outra área, a escolher (ex.: economia) | a medir | — |

- **Calibração a partir das notas medidas:** o bônus por termo e a **nota mínima** das
  optativas. O exemplo da CIC0235 (0,77, sem relação com redes neurais) mostra que o
  limiar absoluto atual (0,6) é baixo demais. Avaliar um limiar relativo, como "até 0,04
  abaixo da melhor optativa".
- **Saída:** um relatório em `backend/scripts/out/` (fora do Git) e os números registrados
  neste plano.

### Fase 1: banco (migration; o mantenedor aplica à mão)

- `supabase/migrations/2026112X_match_materias_em_codigos.sql`:
  `match_materias_em_codigos(query_embedding vector, codigos text[], match_threshold float, match_count int)`.
  - Mesmo corpo de `match_materias`, com `WHERE codigo_materia = ANY(codigos)`.
  - Com cerca de 130 códigos, varredura sem índice vetorial basta. A tabela já não tem
    índice vetorial hoje.
  - `STABLE`, `SECURITY INVOKER` e o mesmo `GRANT` de `match_materias`. Conferir a policy
    de `materias_vetorizadas` (`20261014_rls_vetorizadas_preferencias.sql`) para o papel
    que o Python usa.
- `match_materias` não muda.
- Depois de aplicar: `npm run export-schema` atualiza `backend/docs/` e o baseline.
- **Aceite:** chamada manual no SQL Editor com um vetor de teste e os códigos da matriz
  1856/3 devolve só esses códigos, ordenados por semelhança.

### Fase 2: serviço Python (`mcp_agent`)

- `BuscaMaterias` ganha `codigos_prioritarios: list[str] | None` (até 300, normalizados).
- `ferramenta_buscar_materias_unb`:
  - **Embeddings:** gera uma vez por termo, como hoje. O custo no Gemini não muda.
  - **Catálogo:** `match_materias` por termo (até 20), como hoje.
  - **Optativas:** com `codigos_prioritarios`, também `match_materias_em_codigos` por
    termo, com a mesma embedding.
  - **Nota:** combinada por matéria, conforme a seção 2, item 2.
  - **Resposta nova:** `{ optativas: [...], catalogo: [...] }`.
    - cada item: `{ codigo, nome, nota, termos: n }`;
    - `catalogo` sem os `codigos_prioritarios`, até 40;
    - ranqueadas pela nota.
  - **Sem `codigos_prioritarios`:** resposta e corte em 25 de hoje, intactos. Os clientes
    antigos não mudam.
  - **Se a RPC nova não existir** (migration não aplicada): registra um aviso, devolve
    `optativas: null` e segue com o catálogo.
- O registro no `ai_usage_log` (`_log_ai_usage_embeddings`) segue igual: as embeddings
  continuam uma por termo.
- **Testes** em `mcp_agent/test_sabia_utils.py` (ou num arquivo novo): nota combinada,
  bônus, exclusão dos prioritários do catálogo, compatibilidade sem o campo e falha da
  RPC. Rodar com `cd mcp_agent && python -m pytest`. Esses testes não estão no CI
  (`pipelineCI.yml` cobre `DBA/tests`); registrar isso no PR.
- **Lint:** `black --check` e `flake8` na raiz, com as versões do CI.

### Fase 3: backend

- **`sabia.service.ts`:** `buscarMaterias(termos, { codigosPrioritarios? })` devolve
  `{ optativas: Item[] | null, catalogo: Item[] }`. Sem a opção, o formato de hoje continua
  (adaptador fino), para não mexer em quem não precisa.
- **Helper compartilhado** em `services/agente/busca_ranqueada.ts`, função pura onde
  possível. Recebe as duas listas e a matriz do aluno (`MatrizDoAluno`), e devolve
  `{ optativas, moduloLivre }`, já filtradas, marcadas e cortadas:
  - **optativas:** sem já cursadas e em curso (direto e por equivalência); `equivale_a`
    nas substitutas; filtro de oferta (no Montador) ou marca `tem_turma_no_periodo`;
    `pre_requisito_pendente`; nota mínima; até 8;
  - **módulo livre:** sem as genéricas; sem obrigatórias e optativas da matriz; sem já
    cursadas; filtro de oferta no Montador; de 3 a 5;
  - **`obrigatorias_do_tema`:** obrigatórias da matriz que a busca achou, para o aviso
    que já existe.
- **Genéricas:** `ehDisciplinaGenerica(nome)` por padrão de nome, sem acento e caixa. Lista
  inicial curta:
  - `MONITORIA`, `PRATICAS DE EXTENSAO`, `ESTAGIO`, `TRABALHO DE CONCLUSAO`;
  - `PROJETO INTEGRADOR` fica pendente da decisão da seção 5.

  Vale só para módulo livre. A monitoria que é optativa da matriz continua aparecendo.
- **Quem usa o helper:**
  - `buscar_materias_unb` (planejador): `optativas_do_curso` e
    `outras_disciplinas_modulo_livre` passam a vir do helper. O complemento pelo nome
    continua só quando `optativas` vier `null` (Python antigo ou RPC ausente);
  - `buscar_optativas` (Montador, `optativas_actuator.ts`): a mesma coisa. A resposta passa
    a ter `materias` (optativas) e `modulo_livre`;
  - `buscar_modulo_livre` (`modulo_livre_actuator.ts`): aplica o filtro de genéricas.
- **Prompts:**
  - descrição de `termos_busca` nas três tools: "subtemas e sinônimos; evite sigla solta
    (ex.: 'IA')";
  - atuador de optativas e regras do planejador: optativas primeiro, depois até 2 ou 3
    módulos livres identificados como tal;
  - instrução de ignorar disciplinas genéricas de módulo livre, como reforço do filtro.
- **Testes** em `optativas-matriz.test.ts` e num arquivo novo do helper:
  - optativa com nota menor que um módulo livre continua na lista de optativas;
  - genérica sai só do módulo livre;
  - cotas;
  - compatibilidade com `optativas: null`;
  - CIC0287 entra com termos que só o catálogo não traria.

### Fase 4: verificação

- `npm run ia:busca`: os casos da fase 0 com as metas abaixo.
- `npm run ia:conversas` e a bateria manual (`docs/darcy-bateria-testes-manuais.md`,
  seções 5 e 8) sem regressão.
- `npm test` e `npm run build` no backend.
- Antes de aplicar a migration, testar com o fallback (RPC ausente): as respostas devem
  ser iguais às de hoje.

### Fase 5: documentação (na mesma mudança de cada fase)

- **Dossier de IA** (`docs/kb/subsystems/darcy-ai-orchestration.md`): o fluxo de busca
  novo e a tabela de responsabilidades da seção 2.
- **Dossier do backend:** o helper e as regras.
- **`docs/chatbot-orquestrador.md`.**
- **Este plano,** com os números medidos.
- **KB:** registrar este plano nos inventários (`document-inventory.csv` e
  `plan-disposition.csv`) e rodar `npm run kb:check`. O `kb:snapshot` precisa de um
  checkout LF.

## 4. Aceite

- **Inteligência artificial:** CIC0287, CIC0193 e CIC0286 entre as optativas. Nenhuma
  genérica nos módulos livres.
- **Redes neurais:** CIC0287 como 1ª optativa. CIC0235 fora das optativas, ou abaixo da
  nota mínima.
- **Cálculo:** MAT0027 e MAT0075 entre as optativas; MAT0025 e MAT0026 só no aviso de
  obrigatórias.
- **Os dois chats:** em toda busca por tema com optativa pertinente, as optativas aparecem
  primeiro e identificadas, e os módulos livres (quando houver) depois, até 5.
- **Sem migration ou com Python antigo:** comportamento igual ao de hoje.
- **Custo:** mesmo número de embeddings por busca. Uma consulta a mais no banco por
  termo. Latência medida no `ia:busca` (meta: no máximo +300 ms por busca).

## 5. Decisões em aberto

- **Projeto integrador** entra na lista de genéricas? Costuma ser exclusivo do curso que
  o oferece. Confirmar com um caso real antes.
- **Cotas:** até 8 optativas e de 3 a 5 módulos livres são o ponto de partida; ajustar
  depois da fase 0.
- **Nota mínima:** absoluta ou relativa à melhor optativa. Decidir com os números da fase 0.
- **Ordem de deploy:**
  1. migration, aplicada pelo mantenedor;
  2. Python;
  3. backend.

  Cada passo funciona sem o seguinte, então a ordem não quebra nada, mas o ganho só
  aparece com os três no ar.

## 6. Riscos

- **Limiar mal calibrado:** pode trazer optativa sem relação (como a CIC0235) ou cortar
  uma pertinente. A fase 0 existe para isso.
- **Genérica legítima:** um padrão de nome pode esconder um módulo livre válido. Por isso
  a lista é curta e vale só para módulo livre.
- **Três serviços:** um bug de contrato entre Python e backend cai no fallback, sem
  erro para o aluno. Registrar um aviso no log para não passar despercebido.
- **Produção:** a migration e o deploy do `mcp_agent` são publicação. Ficam com o
  mantenedor (CLAUDE.md: sem push nem aplicação no banco sem autorização).
