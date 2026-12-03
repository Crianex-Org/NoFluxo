# Plano: busca de disciplinas ranqueada, com optativas priorizadas

**Data:** 24/11/2026 · **Branch:** `correcao_darcyAI` (ou uma nova, sem upstream em `origin/main`)
**Origem:** bateria manual da Darcy de 24/11 e a discussão sobre a busca de optativas.
**Estado:** executado em 29/11/2026, versão **sem migration** (commits locais; deploy do `mcp_agent` e do backend com o mantenedor). Resultado na seção 8.

## 1. Problema

"Me sugere optativas de inteligência artificial" no Montador recomenda só a CIC0190. A
CIC0287 (Redes Neurais Artificiais e Aprendizagem Profunda) é optativa da matriz 1856/3,
tem turma em 2026.2 e não aparece.

Como a busca funciona hoje:
- **Expansão:** o modelo gera até 4 termos (`MAX_TERMOS_BUSCA`). Nas três rodadas medidas:
  "inteligência artificial", "IA", "aprendizado de máquina" e "sistemas inteligentes".
- **Busca por termo:** o serviço Python (`mcp_agent/api_producao.py`,
  `ferramenta_buscar_materias_unb`) chama `match_materias` uma vez por termo. Cada chamada
  traz as 20 mais parecidas das 26.145 matérias de `materias_vetorizadas`.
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
2. **Tipo do pedido:** `optativas`, `modulo_livre` ou `ambos`. Ele decide quais listas são
   montadas e o tamanho das cotas.
3. **Uma nota por disciplina**, que combina todos os termos:
   `nota = maior semelhança entre os termos + bônus por termo adicional em que ela aparece`.
   O bônus é pequeno (ponto de partida: 0,01 por termo, até 0,03) e é calibrado na fase 0.
4. **Duas listas, ranqueadas pela nota, da maior para a menor:**
   - **Optativas da matriz:** os vetores dos termos são comparados **só** com os vetores das
     optativas pendentes do aluno (133 na matriz 1856/3). A conta é feita no backend. Matérias
     de outros cursos não disputam essas vagas.
   - **Módulo livre:** a busca do catálogo no banco (`match_materias`, como hoje), com mais
     candidatas por termo; as da matriz e as genéricas saem.
5. **Filtros antes do corte, no backend:** já cursadas, equivalências, oferta (no
   Montador) e genéricas (só módulo livre). O pré-requisito pendente é marcado, não
   filtrado.
6. **Cortes separados:**

   | Tipo do pedido | Optativas | Módulo livre |
   |---|---|---|
   | `ambos` (padrão de "me sugere optativas de X") | acima da nota mínima, até 8 | de 3 a 5 |
   | `optativas` | acima da nota mínima, até 8 | nenhum |
   | `modulo_livre` | nenhuma (sem leitura dos vetores das optativas) | até 8 |

7. **Resposta:** as optativas primeiro e identificadas como tal, depois os módulos livres,
   também identificados. A distinção vem da estrutura (duas listas), não da ordenação.

### Por que sem migration

A versão anterior deste plano criava no banco a função `match_materias_em_codigos`. Ela
não é necessária:
- **Precedente:** o `grade_actuator.ts` (por volta da linha 150) teve o mesmo bug. Ele pedia
  as 100 mais parecidas do catálogo e procurava as candidatas lá dentro, o que "quase sempre
  dava 0". A correção foi ler de `materias_vetorizadas` os vetores só das candidatas e
  calcular o cosseno em TypeScript. As optativas seguem o mesmo padrão.
- **Ganhos:** nenhum passo manual no banco de produção; nenhuma função nova exposta à chave
  anon; nenhum baseline para atualizar; a regra de ranking inteira fica testável no Jest.
- **Quando uma migration voltaria a valer a pena:**
  - excluir a matriz já no banco (`codigo_materia <> ALL(codigos)`), se mesmo com 60
    candidatas por termo sobrar pouco módulo livre;
  - um índice vetorial (HNSW), se o catálogo ou o uso crescerem muito. Com índice
    aproximado, filtrar depois volta a perder resultados, então a mudança pede um desenho
    próprio.

  Nenhum dos dois é necessário hoje.

### Medições que sustentam o desenho (24/11, dados reais, matriz 1856/3)

| O que | Resultado |
|---|---|
| Optativas da matriz com vetor salvo | 131 de 133. Sem vetor: CIC0306 e CIC0307 (para elas vale o complemento pelo nome) |
| Ler os vetores das 133 optativas | ~220 ms com a conexão aquecida (423 KB); 4,9 s na primeira chamada, com a conexão fria. Com cache, uma vez por matriz por intervalo |
| `match_materias` com 20, 60 e 150 candidatas | ~100, 103 e 121 ms. A tabela não tem índice vetorial, então o banco já calcula a distância para todas as 26.145 linhas; pedir mais quase não custa |
| Rendimento para módulo livre (vetor da CIC0135 como pergunta) | 20 candidatas → 9 da matriz, **4** módulos livres com turma; 60 → **10**; 150 → **35** |

### Onde fica cada regra

| Regra | Onde | Por quê |
|---|---|---|
| Embedding dos termos | Python (Gemini) | Já é onde é gerado e registrado no `ai_usage_log` |
| Semelhança com o catálogo (módulo livre) | Banco (`match_materias`, sem mudança) | 26 mil vetores; o banco já faz essa conta |
| Semelhança com as optativas da matriz | Backend (cosseno em TS) | São cerca de 130; mesmo padrão do `grade_actuator` |
| Nota combinada, filtros, cortes, tipo do pedido | Backend | Regras de negócio que já existem e têm testes; o Python não conhece o aluno |

## 3. Fases

### Fase 0: medição antes de mudar (sem deploy)

- **Script:** `backend/scripts/darcy_busca.ts` (`npm run ia:busca`), modo processo e dados
  reais. Para um conjunto fixo de pedidos, mede:
  - **recall** das optativas esperadas: quantas aparecem entre as 8 primeiras;
  - quantos módulos livres sobram com turma;
  - quantas genéricas há entre os módulos livres;
  - a nota de cada candidata e a latência.
- **Casos iniciais** (aluno da matriz 1856/3; os esperados são confirmados no banco antes):

  | Pedido | Tipo | Optativas esperadas | Não pode vir como optativa |
  |---|---|---|---|
  | inteligência artificial | ambos | CIC0287, CIC0193, CIC0286, CIC0288 | ICE0006 (outro curso) |
  | redes neurais | ambos | CIC0287 | CIC0235 (Teleinformática e Redes 1; 0,77 em "redes neurais") |
  | cálculo | ambos | MAT0027, MAT0075 | MAT0025, MAT0026 (obrigatórias) |
  | banco de dados | ambos | nenhuma (só obrigatórias: CIC0097, CIC0101) | — |
  | inteligência artificial | modulo_livre | — | nenhuma da matriz, nenhuma genérica |
  | um tema de outra área, a escolher (ex.: economia) | ambos | a medir | — |

- **Calibração a partir das notas medidas:**
  - o bônus por termo;
  - a **nota mínima** das optativas. O exemplo da CIC0235 (0,77, sem relação com redes
    neurais) mostra que o limiar absoluto atual (0,6) é baixo demais. Avaliar um limiar
    relativo, como "até 0,04 abaixo da melhor optativa";
  - o número de candidatas por termo para o módulo livre (ponto de partida: 60).
- **Saída:** um relatório em `backend/scripts/out/` (fora do Git) e os números registrados
  neste plano.

### Fase 1: serviço Python (`mcp_agent`), mudança pequena e sem banco

- `BuscaMaterias` ganha dois campos opcionais:
  - `detalhado: bool = False`;
  - `candidatas_por_termo: int | None`, entre 20 e 100 (padrão 20).
- Com `detalhado: true`, `ferramenta_buscar_materias_unb`:
  - **embeddings:** gera uma vez por termo, como hoje. O custo no Gemini não muda;
  - **catálogo:** chama `match_materias` por termo com `match_count = candidatas_por_termo`;
  - **resposta nova:** `{ vetores_termos: number[][], candidatas: [{ codigo, nome, semelhancas: number[] }] }`.
    - `semelhancas` traz a semelhança da matéria em cada termo (0 onde ela não apareceu);
    - **sem o corte em 25**: o backend corta.
- **Sem `detalhado`:** resposta e corte em 25 de hoje, intactos. O `/recomendar` e os
  clientes antigos não mudam.
- O registro no `ai_usage_log` (`_log_ai_usage_embeddings`) segue igual: as embeddings
  continuam uma por termo.
- **Tamanho da resposta:** os vetores dos termos são 4 × 256 números (cerca de 10 KB). A
  rede é interna: backend e Python, com `MCP_AGENT_API_KEY`.
- **Testes** em `mcp_agent/test_sabia_utils.py` (ou num arquivo novo): formato detalhado,
  `semelhancas` alinhadas aos termos, limites de `candidatas_por_termo` e compatibilidade
  sem o campo. Rodar com `cd mcp_agent && python -m pytest`. Esses testes não estão no CI
  (`pipelineCI.yml` cobre `DBA/tests`); registrar isso no PR.
- **Lint:** `black --check` e `flake8` na raiz, com as versões do CI. Atualizar o
  `mcp_agent/README.md`, que documenta threshold 0.6 e `match_count=20`.

### Fase 2: backend

- **`utils/vetores.ts` (novo):** move `parseEmbeddingVector` e `cosineSimilarity` do
  `grade_actuator.ts` para cá, sem mudar o comportamento. O `grade_actuator` passa a importar
  daqui.
- **`sabia.service.ts`:**
  - `buscarMateriasDetalhado(termos, { candidatasPorTermo })` devolve
    `{ vetoresTermos, candidatas } | null`;
  - `null` quando o Python é antigo (resposta sem `vetores_termos`) ou falha;
  - o `buscarMaterias` de hoje continua igual.
- **`services/agente/busca_ranqueada.ts` (novo):**
  - **`vetoresDasOptativas(idMatriz, codigos)`:** lê `materias_vetorizadas` por código, com
    cache em memória por matriz (1 hora, por instância do backend). Nunca lança: em falha,
    devolve vazio;
  - **`notaCombinada(semelhancas)`:** maior semelhança + bônus por termo adicional acima do
    limiar. Função pura;
  - **`ranquearOptativas(vetoresTermos, vetoresOptativas)`:** cosseno de cada optativa com
    cada termo e a nota combinada. Função pura;
  - **`montarListas({ tipo, optativasRanqueadas, candidatasCatalogo, matriz, apenasComOferta })`:**
    devolve `{ optativas, moduloLivre, obrigatoriasDoTema }`, já filtradas, marcadas e
    cortadas pelas cotas da seção 2;
    - **optativas:** sem já cursadas e em curso (direto e por equivalência); `equivale_a`
      nas substitutas; filtro de oferta (no Montador) ou marca `tem_turma_no_periodo`;
      `pre_requisito_pendente`; nota mínima;
    - **módulo livre:** sem as matérias da matriz, sem as genéricas, sem já cursadas;
      filtro de oferta no Montador;
    - **`obrigatoriasDoTema`:** obrigatórias da matriz que a busca achou, para o aviso que
      já existe.
  - **`ehDisciplinaGenerica(nome)`:** padrão de nome, sem acento e caixa. Lista inicial
    curta: `MONITORIA`, `PRATICAS DE EXTENSAO`, `ESTAGIO`, `TRABALHO DE CONCLUSAO`.
    `PROJETO INTEGRADOR` fica pendente da decisão da seção 5. Vale só para módulo livre.
- **Quem usa o helper:**

  | Tool | Tipo | Antes | Depois |
  |---|---|---|---|
  | `buscar_materias_unb` (planejador) | parâmetro novo `tipo`, padrão `ambos` | `optativas_do_curso` e `outras_disciplinas_modulo_livre` da lista cortada em 25 | as duas listas vêm do helper |
  | `buscar_optativas` (Montador, `optativas_actuator.ts`) | `ambos` | só optativas | `materias` (optativas) e `modulo_livre` |
  | `buscar_modulo_livre` (Montador, `modulo_livre_actuator.ts`) | `modulo_livre` | catálogo com 20 por termo, filtro da matriz | helper, com 60 por termo e sem genéricas |

  Se `buscarMateriasDetalhado` devolver `null`, as três seguem o caminho de hoje, incluindo
  o complemento pelo nome.
- **Prompts:**
  - descrição de `termos_busca` nas três tools: "subtemas e sinônimos; evite sigla solta
    (ex.: 'IA')";
  - atuador de optativas e regras do planejador: optativas primeiro, depois até 2 ou 3
    módulos livres identificados como tal;
  - instrução de ignorar disciplinas genéricas de módulo livre, como reforço do filtro;
  - descrição de `tipo` em `buscar_materias_unb`: `modulo_livre` quando o aluno pedir só
    módulo livre.
- **Testes** (arquivo novo do helper e `optativas-matriz.test.ts`):
  - optativa com nota menor que um módulo livre continua na lista de optativas;
  - CIC0287 entra com termos que só o catálogo não traria (vetores de teste pequenos);
  - genérica sai só do módulo livre;
  - cotas por tipo;
  - `modulo_livre` não lê vetores de optativas;
  - cache por matriz;
  - fallback com `null`;
  - `grade_actuator` sem mudança de comportamento depois da extração de `utils/vetores.ts`.

### Fase 3: verificação

- `npm run ia:busca`: os casos da fase 0 com as metas da seção 4.
- `npm run ia:conversas` e a bateria manual (`docs/darcy-bateria-testes-manuais.md`,
  seções 5 e 8) sem regressão.
- `npm test` e `npm run build` no backend.
- Backend novo com o Python antigo: as respostas devem ser iguais às de hoje.

### Fase 4: documentação (na mesma mudança de cada fase)

- **Dossier de IA** (`docs/kb/subsystems/darcy-ai-orchestration.md`): o fluxo de busca
  novo, o tipo do pedido e a tabela "Onde fica cada regra".
- **Dossier do backend:** o helper, as regras e o cache.
- **`docs/chatbot-orquestrador.md`** e **`mcp_agent/README.md`.**
- **Este plano,** com os números medidos.
- **KB:** registrar este plano nos inventários (`document-inventory.csv` e
  `plan-disposition.csv`) e rodar `npm run kb:check`. O `kb:snapshot` precisa de um
  checkout LF.

## 4. Aceite

- **Inteligência artificial (`ambos`):** CIC0287, CIC0193 e CIC0286 entre as optativas.
  Nenhuma genérica nos módulos livres.
- **Redes neurais:** CIC0287 como 1ª optativa. CIC0235 fora das optativas, ou abaixo da
  nota mínima.
- **Cálculo:** MAT0027 e MAT0075 entre as optativas; MAT0025 e MAT0026 só no aviso de
  obrigatórias.
- **Só módulo livre (Montador):** pelo menos 5 módulos livres com turma, nenhum da matriz,
  nenhum genérico.
- **Os dois chats:** em toda busca por tema com optativa pertinente, as optativas aparecem
  primeiro e identificadas, e os módulos livres (quando houver) depois.
- **Com o Python antigo:** comportamento igual ao de hoje.
- **Custo:**
  - o mesmo número de embeddings por busca;
  - nenhuma consulta nova ao banco por termo;
  - a leitura dos vetores das optativas só quando o cache falhar.
- **Latência** medida no `ia:busca`: no máximo +300 ms com o cache preenchido.

## 5. Decisões em aberto

- **Projeto integrador** entra na lista de genéricas? Costuma ser exclusivo do curso que
  o oferece. Confirmar com um caso real antes.
- **Cotas e candidatas por termo:** 8 / de 3 a 5 / 8 e 60 por termo são o ponto de partida;
  ajustar depois da fase 0.
- **Nota mínima:** absoluta ou relativa à melhor optativa. Decidir com os números da fase 0.
- **Cache:** 1 hora por matriz é o ponto de partida. Os vetores só mudam quando os jobs de
  `mcp_agent/jobs/` recarregam a tabela.
- **Ordem de deploy:** Python primeiro, depois backend. Cada um funciona sem o outro (o
  backend cai no caminho de hoje), mas o ganho só aparece com os dois no ar.

## 6. Riscos

- **Limiar mal calibrado:** pode trazer optativa sem relação (como a CIC0235) ou cortar
  uma pertinente. A fase 0 existe para isso.
- **Genérica legítima:** um padrão de nome pode esconder um módulo livre válido. Por isso
  a lista é curta e vale só para módulo livre.
- **Optativa sem vetor** (2 de 133 na matriz medida): não recebe nota por semelhança. Ela
  continua alcançável pelo complemento pelo nome, e o `ia:busca` lista as que estão sem
  vetor.
- **Primeira busca de cada matriz:** a leitura dos vetores com a conexão fria levou 4,9 s.
  Com o cache, isso acontece uma vez por matriz por hora em cada instância. Se pesar, o
  cache pode ser aquecido de forma assíncrona.
- **Contrato entre Python e backend:** um bug de formato cai no fallback, sem erro para o
  aluno. Registrar um aviso no log para não passar despercebido.
- **Produção:** o deploy do `mcp_agent` e do backend é publicação e fica com o mantenedor
  (CLAUDE.md: sem push nem deploy sem autorização). Nesta versão não há SQL para aplicar.

## 7. Fora do escopo: item separado

- **`match_materias` provavelmente aberta para a chave anon.** Nenhum `REVOKE` dela foi
  achado no repositório. Por padrão, uma função no schema `public` é executável por
  qualquer um, e o Supabase a expõe em `/rest/v1/rpc/match_materias`. Não há vazamento de
  dados: a tabela já tem leitura pública e são dados do catálogo. Mas qualquer um com a
  chave anon (que vai no frontend) pode gerar carga no banco de produção.
  - **Verificar no banco:** `SELECT has_function_privilege('anon', 'public.match_materias(vector, double precision, integer)', 'EXECUTE');`.
  - **Se der `true`:** uma migration com `REVOKE ... FROM PUBLIC, anon, authenticated` e
    `GRANT ... TO service_role`, no padrão de `20260929_darcy_cota.sql`. Decisão e
    aplicação do mantenedor, à parte deste plano.

## 8. Execução (29/11/2026)

### O que foi feito

| Fase | O que mudou |
|---|---|
| 1. Python | `/buscar-materias` com `detalhado` e `candidatas_por_termo`; `combinar_candidatas_por_termo` e `limitar_candidatas_por_termo` em `sabia_utils.py`; 4 testes novos (35 no total); `black` e `flake8` com as versões do CI |
| 0. Medição | `npm run ia:busca` (`backend/scripts/darcy_busca.ts`), com `--bruto` para o ranking por vetor |
| 2. Backend | `busca_ranqueada.ts` (nota, limiares, genéricas, cache de vetores, `buscarRanqueado`); `utils/vetores.ts` (extraído do `grade_actuator`, sem mudar o comportamento); `buscarMateriasDetalhado` e `lerBuscaDetalhada` em `sabia.service.ts`; `matrizPorCurriculo` e `jaCumpridasPorEquivalencia` em `matriz_optativas.ts`; as três tools ligadas, com fallback; prompts |
| 3. Verificação | ver abaixo |
| 4. Documentação | dossiers de IA e do backend, `docs/chatbot-orquestrador.md`, `mcp_agent/README.md` e este plano |

A fase 1 foi feita antes da 0: sem os vetores dos termos que ela devolve, a fase 0 só
mediria a busca de hoje, não a calibração da nova.

### Calibração (dados reais, matriz 1856/3)

- **Cobertura:** 126 optativas pendentes, 2 sem vetor (CIC0306 e CIC0307).
- **Notas achatadas:** qualquer optativa tira de 0,70 a 0,85. Sem relação com o tema:
  - Computação Gráfica: 0,760 em "banco de dados";
  - Atividade de Extensão: 0,763 em "economia";
  - CIC0235: 0,786 em "redes neurais".

  As pertinentes tiraram 0,80 ou mais.
- **Optativas:** `nota ≥ máx(0,79; melhor − 0,04)`. Nos casos medidos:
  - IA: só disciplinas de IA;
  - redes neurais: a CIC0235 fica de fora;
  - cálculo: MAT0027 e MAT0075;
  - banco de dados e economia: nenhuma, que é o correto.
- **Módulo livre:** `nota ≥ máx(0,75; melhor − 0,10)`.
  - Com margem de 0,06, sobravam só 2 com turma em IA.
  - Com 0,10, sobram 5 pertinentes (ICE0006, DPG0508, DPG0268, EST0161, ENE0154), e a
    EST0042 (Delineamento de Experimentos, 0,782) fica de fora.
- **Bônus por termo:** 0,01 por termo adicional acima de 0,70, até 3.

### Resultados

| Medição | Antes | Depois |
|---|---|---|
| `ia:busca` | 3 de 7 casos | **7 de 7** |
| IA, termos do modelo, Plano de Formatura | CIC0287 fora das 8 | CIC0286, CIC0193, CIC0136, DPG0685, CIC0288, CIC0287… + módulo livre à parte |
| IA no Montador | sem CIC0287 | CIC0287 (com "falta CIC0286") + módulo livre ICE0006, DPG0508 |
| Redes neurais no Montador | CIC0235 como optativa | só CIC0287 |
| Só módulo livre de IA no Montador | 2 com turma | 5 ou mais, sem genéricas |
| Latência das tools (`ia:busca`) | 1,1 a 2,1 s | 1,2 a 1,8 s |
| `buscarRanqueado` contra a chamada antiga ao Python | — | ~+190 ms (as três consultas do aluno em paralelo; em série eram ~+500 ms) |
| `ia:conversas` | 23 de 23, 4.029 caracteres, 57 s | 23 de 23, 4.570 caracteres, 85 s |
| Bateria manual, seções 5 e 8 | — | as 12 mensagens do Montador responderam; banco de dados avisa a obrigatória CIC0097 e traz módulo livre; cálculo traz MAT0027 e MAT0075 e módulo livre |

O `ia:conversas` ficou maior e mais lento. Os caracteres crescem por causa da linha de
módulo livre, que agora vem de propósito. O tempo das respostas de optativas passou de
3–4 s para 5–6 s por turno, porque as respostas são mais longas (mais tokens de saída).

### Desvios em relação ao plano

- **Genéricas:** a lista ganhou "ATIVIDADE DE EXTENSÃO" e "ATIVIDADE COMPLEMENTAR", que
  apareceram na calibração. "PROJETO INTEGRADOR" continua fora, pendente da decisão da
  seção 5.
- **Sinal de "já cursada" por lista:** a primeira versão tinha um sinal só. No Montador,
  "banco de dados" respondia "as optativas desse tema você já cursou", porque um módulo
  livre tinha saído por equivalência. Virou `optativasJaCursadas` e
  `moduloLivreJaCursado`.
- **Descrição de `tipo`:** com a descrição inicial, o modelo escolhia `optativas` sempre
  que o pedido dizia "optativas", e os módulos livres não vinham. A descrição agora diz
  que `ambos` vale para qualquer pedido de optativas por tema.
- **Substitutas no ranking por vetor:** o conjunto comparado inclui as substitutas das
  optativas (64 nesta matriz). A original e a substituta não aparecem juntas: fica a que
  tem turma.

### Pendências

- **Deploy:** Python primeiro, depois backend. Cada um funciona sem o outro.
- **Decisão:** "Projeto integrador" na lista de genéricas.
- **Item da seção 7:** permissão da `match_materias` para a chave anon.
- **IRA no Montador:** continua fora do escopo do orquestrador (achado da bateria de 24/11).
