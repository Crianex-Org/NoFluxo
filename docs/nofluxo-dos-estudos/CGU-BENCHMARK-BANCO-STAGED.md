# CGU — benchmark histórico e revisão integral staged

Campanha de 14/10/2026, concluída em 2026-10-15T01:16:23.650706+00:00. Revisão autorizada de todas as **3.900 questões originais**, sem nova publicação. O pacote seleciona **3.763 revisões em 39 lotes locais staged**, preserva 137 payloads e deixa Claude/API pendente. Os números são derivados de igualdade exata dos IDs e hashes finais; não são extrapolações de uma amostra.

[Índice dos 39 lotes](../../supabase/study-content/cgu-benchmark-20261014/REVIEW-INDEX.md), [pacote para revisão](../../supabase/study-content/cgu-benchmark-20261014/README.md), [resumo derivado](../../supabase/study-content/cgu-benchmark-20261014/EXPORT-SUMMARY.json), [decisões por item](../../supabase/study-content/cgu-benchmark-20261014/assembly/decision-ledger.json) e [staging local conferido](../../supabase/study-content/cgu-benchmark-20261014/STAGING-VERIFICATION.json). Cada REVIEW-cgu-benchmark-*.md compara o texto anterior com o candidato, alternativas, gabarito, explicação, tópico/objetivos, fontes, scores e impacto. RETAINED.md apresenta os itens mantidos.

## Referência oficial e limites

46 âncoras históricas verificadas individualmente: 40 FGV/2022 e seis ESAF/2012, quatro cadernos e duas aplicações. Questões anuladas foram excluídas; numeração, página, tipo e gabarito definitivo foram conferidos. Os documentos contêm sinopses autorais, localizadores e links, sem copiar integralmente as questões oficiais. A seleção é intencional para desenvolvimento, sem holdout, estimativa de frequência, representatividade ou endosso oficial. Há mapeamento temático para 31 dos 195 tópicos com questões; isso não prova cobertura dos objetivos completos.

Fontes: [FGV — CGU](https://conhecimento.fgv.br/concursos/concursocgu21), [gabarito definitivo retificado](https://conhecimento.fgv.br/sites/default/files/concursos/cgu2021_gabarito_definitivo_retificado_20.04.2022.pdf), [CGU — concursos anteriores](https://www.gov.br/cgu/pt-br/acesso-a-informacao/institucional/concursos/anos-anteriores) e [ENAP — material ESAF](https://repositorio.enap.gov.br/items/5f0e5f25-66f6-44f6-b62f-6372d3a7af30). Respostas históricas não estabelecem automaticamente a legislação ou o comportamento atual de um produto. Fontes primárias atuais foram verificadas seletivamente e por item; os relatórios preservam seus limites.

| Relação com o painel | Questões finais | Significado |
|---|---:|---|
| Conceito direto | 8 | Mesmo conceito e tópico mapeado, com limite explícito. |
| Transferência de raciocínio | 564 | Operação delimitada em comum; não implica mesma temática, formato ou dificuldade. |
| Lacuna histórica | 3328 | Sem âncora adequada no painel; não recebe vínculo genérico. |

Todos os exemplos históricos são ABCDE. O banco conserva os formatos originais CE/ABCD/ABCDE. Transferências para CE ou ABCD não demonstram fidelidade aos distratores ABCDE.

## Revisão do banco

Nove coortes cobrem 195 tópicos com 20 questões originais por tópico: 680 básicas, 1.200 complementares e 2.020 específicas. Autores deram uma decisão por ID e justificaram as mudanças. Revisores Sol resolveram enunciados/alternativas em checkpoints antes da revelação atual; verificaram depois gabarito, unicidade, explicação, dificuldade, objetivos e pertinência das referências. Os rechecks declaram exposição às versões anteriores; não são apresentados como novas primeiras leituras cegas. Falhas de protocolo, rechecks rejeitados e correções históricas ficam registradas. Algumas vinculações foram auditadas após a revisão; isso fixa bytes e não recria cronologia.

A rubrica exige pelo menos 2 em toda dimensão aplicável, sem média compensatória: redação, condições, fidelidade do raciocínio, distratores, lógica CE, explicação, justificativa de dificuldade e proveniência/mapeamento. Dimensões não aplicáveis ficam null. Todas as 3.900 decisões finais têm parecer pass vinculado ao registro exato. O pass Sol é revisão editorial; não substitui validação Claude, especialistas ou medidas com estudantes.

2.267 itens tiveram mudança de enunciado ou alternativas; 2.645 tiveram explicação alterada e 2.254 tiveram rating editorial alterado. Essas contagens se sobrepõem. Duas chaves de resposta foram alteradas e resolvidas novamente pelos revisores.

Correções concretas incluem condições cumulativas para recuperação isolada PostgreSQL e acesso emergencial, alternativas gramaticalmente paralelas, distratores com erros distintos, justificativas de dificuldade específicas e remoção de relações históricas amplas. Ratings são estimativas editoriais.

| Demanda final | Itens |
|---|---:|
| R0 — reconhecimento | 329 |
| R1 — uma distinção/inferência | 2992 |
| R2 — combinação de condições/passos | 579 |
| R3 — integração extensa | 0 |

O banco segue majoritariamente fundamental. A melhoria de redação e raciocínio não certifica equivalência à dificuldade de uma prova completa. Maior cobertura histórica e calibração empírica continuam pendentes.

## Banco, aprendizado e revisão humana

3.669 propostas alteram payload; 94 alteram somente proveniência, com payload igual ao original e learning_impact=none. As 137 decisões retain também preservam payload. IDs estáveis, famílias, formatos, placements, alignments, contratos e fontes originais permanecem. Não houve reset ou alteração de tentativas. Em publicação futura, mudanças de payload podem invalidar evidência afetada segundo o contrato atual, preservando o histórico; mudanças exclusivamente de metadados não mudam o hash de evidência.

Stage/replace/preview/recover foram executados pelo MCP no projeto enrolled local nofluxo-studies-local-20261012. A chave restrita permite leitura/stage/importação oficial e não validação ou publicação. O driver confere manifest recuperado, IDs únicos, payloads do preview e checksums das fontes contra o material revisado. Os lotes continuam staged, sem receipts de validação ou jobs novos. Custos de API desta campanha: US$ 0. Sem Claude, embeddings, hosted, push ou merge.

A auditoria READ ONLY compara release/head, 4.096 adoções, digest de memberships/payloads, tabelas de conteúdo/fontes/adoptions, relógio do catálogo, budgets, receipts/jobs/outbox e todos os heads contra o baseline anterior. Publicado local continua 3.900 questões / 196 teorias; os manifests staged não entraram na biblioteca publicada. Cada patch parte do mesmo head; futura ativação requer integração/rebase e revisão do conjunto, não publicação sequencial cega.

O [candidato anterior de 57 propostas](CGU-PROVAS-ANTERIORES-STAGED.md) foi preservado. [OVERLAP-14](../../supabase/study-content/cgu-benchmark-20261014/OVERLAP-14.md) compara os 14 originais sobrepostos. As 43 questões novas anteriores estão fora do denominador desta campanha. Nenhum lote foi cancelado; a preferência entre propostas conflitantes permanece explícita para revisão humana.

## Evidências e ferramentas

Pacotes, checkpoints, provas, autores selecionados e pareceres são copiados byte a byte. PORTABLE-PATH-MAP.json resolve caminhos privados históricos sem reescrever os arquivos e quebrar hashes. EXPORT-FILES.json fixa as cópias originais do export; anexos posteriores têm ADDITIONAL-EVIDENCE-FILES.json. A exportação documental não é prova de operação de banco; use os registros de staging e auditoria separados.

Ferramentas em scripts/studies: build_cgu_benchmark_review.py, reveal_cgu_benchmark_review.py, assemble_cgu_benchmark_batches.py, stage_past_exam_review.cjs e export_cgu_benchmark_review.py. Guards: coorte exata, solve antes do reveal atual, pins de payload+registro+arquivo, checks tipados, recusa de relatórios antigos, IDs de preview exatos, bodies recuperados idênticos, resume/replace, exclusão de dados privados e export consistente. Os testes utilizam SDK/filesystem mocks; o staging real tem provas separadas.

Verificações executadas nesta campanha: 39 regressões de benchmark/staging e 12 testes existentes de auditoria editorial; suíte do export e KB final no LOCAL-CHECKS.json. Black 25.11.0, Flake8 7.3.0 e sintaxe Node aprovados. O comando obrigatório npm --prefix frontend run check:boundaries foi tentado, mas essa branch não possui o script; não há mudanças de cliente nesta campanha. Não foi contornado ou acrescentado um guard sem relação com o conteúdo.

Dono da fonte/artefatos: SUB-data; documentação: SUB-project. Consumidores frontend/backend/IA/segurança/operações revisados nesta atualização. Mantém as decisões aceitas; não cria nova decisão de produto, deploy ou certificação de banca.
