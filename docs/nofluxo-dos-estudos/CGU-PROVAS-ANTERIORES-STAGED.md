# CGU — melhoria editorial referenciada em provas anteriores

14/10/2026. Pedido do mantenedor: pesquisar com subagentes, revisar redação/dificuldade, gerar variações e stage para revisão. [Pacote editorial completo](../../supabase/study-content/cgu-past-exams-20261014/README.md) e [57propostas legíveis](../../supabase/study-content/cgu-past-exams-20261014/REVIEW.md).

35referências oficiais CGU foram identificadas e seus gabaritos definitivos conferidos (FGV2021/prova2022 e ESAF2012). Candidato único com14revisões e43novasquestões em31tópicos;32referências conceituais diretas,17transferências explícitas e8lacunas honestamente qualificadas. Inclui revisão das dez questões mostradas na conversa. Não são reproduções de enunciados oficiais; formato e classificação histórica ficam separados dos novos itens.

Os autores e três revisores Sol iteraram sobre distratores, pressupostos e rating; todas57respostas finais coincidem com os solves registrados. Rating editorial majoritariamente1–2, um3; sem calibração empírica ou recibo Claude. A triagem de todas3.900questões produz uma fila heurística, não validação semântica de todo o banco. [Relatório detalhado](../../supabase/study-content/cgu-past-exams-20261014/quality-audit.json).

MCP stage/replace/preview/recover real na stack local, batchc7f9e2c9-5488-40ab-bb9f-598198e0ba6b. Fontes `official_exam` exigem capability própria; chave específica read/stage/official_import, subject único, privada0600 e TTL7dias, sem validate/publish. Fonte técnica não é falsamente renomeada como prova. Manifesto e revisões independentes vinculados por hash; APIClaude continua pendente.

Antes/depois READ ONLY confirma conteúdo/publicações/clock/head/budget iguais. Nenhum aluno recebe as propostas antes da publicação futura autorizada; não houve SQL de schema, hosted, Voyage, Claude, commit ou push. Mudanças futuras de payload podem invalidar evidência dos itens afetados preservando histórico; stage não causa essa invalidação.
