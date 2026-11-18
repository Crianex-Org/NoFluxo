# Cinco etapas aceitas — implementação local e revisão

Atualizado em 14/10/2026. Branch `feat/nofluxo-dos-estudos`. DEC-STUDY-010/011 registram a autorização humana. Banco, Auth e migrations somente na stack local enrolled `nofluxo-studies-local-20261012` (API58421/PG58422). Claude API continua pendente; Sol é revisão independente offline com evidência própria. Nenhuma prova local equivale a deploy, migração hosted ou aprovação oficial.

## Estado das cinco etapas

| Etapa | Implementação e evidência | Limite atual |
|---|---|---|
| 1. Identidade web e Flutter | Gerador exporta20papéis semânticos light/dark de `frontend/src/app.css`; parity checks, tipografia/controles adaptativos e MathJax/mhchem bundled. Currency BRL é preservada sem consumir `$V=IR$`. | Pesquisa Appllama executada no follow-up de14/10, com94referências e overrides dark documentados. Avaliação de performance física/competitiva permanece separada. |
| 2. Administração web | Workspace `/admin/estudos`, Auth real + superadmin consultado no banco, árvore/cobertura, formulário teoria/CE/ABCD/ABCDE, fontes, preview matemático isolado, stage/recover/preview/validação/publicação, métricas e moderação. Idempotência do stage persiste no mesmo draft. | Novo contrato canônico complexo usa manifesto/MCP. Downloads das lojas e ranking exibem estados pendentes, sem números inventados. |
| 3. Voyage e MCP | Perfil `voyage-4-512-v1`, vetores512/HNSW, FTS português, indexação incremental, jobs e teto mensal próprio US$0,50. Busca MCP combina candidatos estruturados/lexicais/vetoriais com autorização; inventários SQL dão contagens exatas. | Escala ANN em milhões não medida. Retenção de cache de consultas ainda exige política. |
| 4. Conteúdo e revisão | Refinamento anterior64revisões (60questões+4teorias) e expansão94folhas (1880questõesCE+94teorias), autores e críticos separados, fontes e packet hashes. Todos24novos batches passaram preview PostgreSQL com rollback e validação Sol local. | Ativação autorizada e executada:25batches sequenciais,3900questões/196teorias,195folhas com20/1; fresh review/receipts Sol. Chave temporária de taxonomia revogada; regular sem shared_write. Claude API pendente. |
| 5. Comunidade, simulado e lifecycle | Comentários/respostas/likes/spoilers/reporting/moderação; prova objetiva completa CGU170itens/5h; deadline servidor; respostas editáveis/limpáveis por eventos imutáveis; mastery usa escolhas finais. Devices/telemetria compacta e escala100k tentativas exercitados localmente. | Preset normal170/5h agora disponível e verificado pela API real. Evidência nativa inicial de20itens continua histórica; a nova verificação integral está no registro de ativação. RPG/discursiva/Telegram ficam posteriores. |

## Primeiro simulado CGU e respostas editáveis

O mantenedor escolheu o formato objetivo integral do edital:40itens básicos,40complementares,90específicos, Certo/Errado,5horas; pesos1/1/2, erro desconta o peso e branco vale zero, máximo260. Mínimos objetivos8/12/54 e78total são relatados como cortes objetivos, sem equivalência à aprovação oficial, que inclui ranking e etapa discursiva. Fontes e limites estão em `supabase/study-content/cgu-full-objective-20261013/source-verification.json` e no blueprint versionado do backend. Não foram inventadas quotas oficiais por disciplina; seleção rotaciona tópicos e evita famílias repetidas.

Até encerrar ou expirar, cada alteração/clear acrescenta evento imutável com predecessor esperado. READ COMMITTED e lock por usuário serializam confirmação/finish; duas revisões do mesmo predecessor resultam em uma aceita e um conflito explícito. Replays do mesmo evento mantêm ACK mesmo depois do deadline; eventos novos tardios são recusados. Nenhum gabarito/correção aparece antes do fim. Clear é branco, não erro nem evidência de domínio. Somente escolha final não branca do item fechado entra no histórico de aprendizagem; repetir em novas sessões continua contando nas últimas10tentativas. FSRS permanece ligado à prática/revisão/diagnóstico, sem alimentar agendamento com simulados nesta etapa.

SQLite2 migra preservando operações, ACKs, cache por conta, device e watermark. A fila ordena revisões offline e preserva o predecessor em retry; cache conserva escolhas servidor, overlay otimista é reconstruído e erros de rejeição não viram escolhas aceitas. Feedback só aparece salvo após ACK. Epoch/owner impedem o resultado de uma conta de entrar na outra.

## Conteúdo CGU preparado

O novo catálogo cobre94folhas numeradas de conhecimentos básicos/complementares do edital:34básicas e60complementares. Cada folha tem20questões originais e1teoria;1880questões/94teorias,896famílias declaradas. Vinte questões não significam vinte famílias independentes. As novas questões são originais por IA com fontes de referência, sem alegação de serem cópias oficiais ou variações verificadas de questões anteriores. Fontes que só permitiram indexação/rota JS estão explicitamente limitadas nos relatórios.

A árvore candidata tem284nós, carrega128nós anteriores e adiciona156;94novos contratos. A extensão global conserva17categorias existentes e acrescenta11, incluindo áreas humanas/gestão pública. Não altera classificações anteriores. Contratos novos são separados após revisão de escopo; reaproveitar só quando equivalentes. Sol aprovou fonte94/94, material, contratos, classificações, bindings e packets exatos; isso é revisão por agente local, **não receipt de validação Claude API**.

Antes desta autorização, o banco publicado tinha1960questões+98teorias e2058adoções. Após os25batches sequenciais, possui3900questões+196teorias e4096adoções, head `a2e7cbbf-f9c0-5907-b055-28a09b24093a`. O subject original protegido manteve SHA256 `e6f6e05ac75955e5147868bc75ad9dc14b73b9d8c2b221f246e026d6662084f6`. Auditoria independente READ ONLY confirmou195folhas com20questões/1teoria e284nós; ver [ativação local](ATIVACAO-CGU-LOCAL.md).

## Busca e custos observados

O índice do subject atual tem2160/2160documentos vetorizados (1960questões+98teorias+102contratos). O lote inicial mediu215784tokens e12992microusd, aproximadamenteUS$0,012992 à tarifa de lista usada; não é conciliação de fatura nem prova de free tier. O follow-up de14/10 enviou os2.132documentos novos; cobertura atual4.292/4.292 e custo incremental estimadoUS$0,011959. O número2.160acima descreve a rodada inicial. Validação Sol offline custa0no ledger de API; Claude atéUS$50/mês permanece pendente. Toda credencial fica em arquivos privados `.env*` fora do Git.

## Revisão, testes e evidências

As migrations001–018 foram aplicadas somente localmente e toda a cadeia passou rehearsal em schema privado com rollback confirmado e sem grants de SELECT para anon/authenticated.195testes backend passaram com `STUDY_INTEGRATION=1`, incluindo28novos casos de taxonomy/pins e8casos de revisões/concorrência. Flutter68testes/analyzer0 passaram, incluindo terminal-R, SQLite2, cache final, visibilidade da nota e labels/resultados MCQ.27regressões de captura e3de tokens passaram; Black/Flake8 limpos. BrowserAuth/autoria CE+ABCD/stage/preview e preview MathJax real passaram, com5unit tests. Jornadas iOS23s/Android37s passaram com alteração e clear offline; o preset integral segue bloqueado por cobertura publicada, e a fixture de teste não ativa o novo banco.

Os revisores encontraram e motivaram correções para snapshot antigo na concorrência CAS, IDs duplicados na extensão global, aprovação legada sem pins da taxonomia, cache otimista após rejeição e feedback sem ACK. Relatórios e logs sanitizados são vinculados em `VERIFICACAO-CINCO-ETAPAS.json`. A medição100k é uma fixture local de histórico, não teste de capacidade de produção.

Limitações de checkout: `frontend check:boundaries` não existe nesta branch antiga; o comando requerido foi tentado e falhou como script ausente. Código novo de estudos não introduz Realtime/Edge Functions; nenhum guard foi contornado. Svelte check tem4erros/4avisos preexistentes em arquivos acadêmicos. Estatísticas por questão atualmente agregam prática comum; sessões de simulado são contadas separadamente e sua acurácia detalhada ainda não entra nesse agregado do admin. Instalações/downloads e ranking estão explicitamente pendentes. Nenhum push, merge, deploy ou chamada Claude foi feito. A publicação de conteúdo somente local foi depois autorizada e executada, conforme o registro de ativação.


Aceite visual final: nota/omissões visíveis em iOS e Android; comentários, relógio, índice de prova e devices legíveis. Crítico inspecionou stills e amostras a cada2s dos vídeos delimitados19,2s/30,435s, somente NoFluxo. Um vídeo anterior que continuou após o teste foi rejeitado/removido; captura agora para no checkpoint final e em finally de falha, com processos/PIDs próprios. Não se alegam FPS/desempenho físico. Labels MCQ e texto da alternativa correta foram a última correção textual, cobertos por widget independente; os vídeos precedem esse polish. MathJax/mhchem/currency real passou iOS4s eAndroid8s. Builds normais main sem defines de QA reinstalados nos dois devices; scanner de bytes não encontrou chaves privadas nem credenciais QA nos artefatos gerados.


## Ativação autorizada subsequente

[Ativação CGU local](ATIVACAO-CGU-LOCAL.md) registra a autorização do mantenedor,25batches rebased e reviewed/publicados, revogação da chave taxonômica e auditoria do banco real. O primeiro preset normal170/5h foi exercitado com Auth real; as provas nativas anteriores de20itens permanecem evidência datada, sem serem renomeadas como170.


Atualização de aceite integral: banco local ativado e preset normal170/5h passou na API, iOS25s e Android44s; crítica independente de stills/motion sem bloqueios.198backend/20suítes,68Flutter/analyzer0 e30regressões de captura passaram. Gravador Android confere nascimento do PID e aceita somente zombie correspondente como encerrado; não sinaliza PID reutilizado. Builds main normais restaurados e auditados. Ver o registro de ativação para runs rejeitados e limitações de performance/Claude/Voyage.


## Follow-up executado —14/10/2026

O follow-up [incremental/label/design](DESIGN-APPLLAMA-20261014.md) substitui o estado pendente de vetores e copy acima:4.292/4.292documentos atuais prontos,2.132novos,US$0,011959 estimado; raizCGU — Infraestrutura de TI no novo head56bdce06-d265-4b2a-a81d-24a9ca666e97. A cadeia de25publicações e seus relatórios continuam congelados. Appllama OAuth/pesquisa verificados; redesign e sua evidência têm registro separado.
