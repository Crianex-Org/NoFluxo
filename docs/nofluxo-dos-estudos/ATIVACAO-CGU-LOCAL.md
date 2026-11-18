# CGU: ativação local e primeiro simulado integral

Verificado em14/10/2026, branch `feat/nofluxo-dos-estudos`. O mantenedor autorizou explicitamente a ativação local nesta conversa (`yes i authorize`); escopo preservado em `supabase/study-content/cgu-activation-20261014/AUTHORIZATION.json`. Somente a stack enrolled `nofluxo-studies-local-20261012`, Auth/API58421/58430 e PostgreSQL58422. Claude API permanece pendente. Nenhum push, merge, deploy ou banco hosted.

## Banco efetivamente publicado

| Medida SQL do release atual | Resultado |
|---|---:|
| Questões originais CE/ABCD/ABCDE | 3900 |
| Seções teóricas | 196 |
| Adoções publicadas | 4096 |
| Nós da árvore de currículo | 284 |
| Contratos de conteúdo presentes | 196 |
| Conteúdos terminais com20questões e1teoria cada | 195 |
| Categorias da taxonomia global local | 28 |

Release publicado `a2e7cbbf-f9c0-5907-b055-28a09b24093a`. Formatos:2783CE,759ABCD e358ABCDE. São195folhas específicas e um contrato de pai preservado após o refinamento; por isso contratos e teorias somam196. Básicos/complementares adicionaram94folhas,1880questões e94teorias. O refinamento anterior acrescentou60questões e4teorias. As questões são material original de prática por IA com referências; não são cópias verificadas de provas anteriores. Vinte itens por conteúdo não implica vinte famílias independentes.

Os25batches foram publicados sequencialmente pelo serviço editorial real, com CAS de head, preview em rollback, rebase da árvore acumulada e revisão Sol independente vinculada a cada novo manifest/packet. Conteúdo, objetivos, gabaritos, famílias e extratos anteriormente revisados ficaram idênticos; mudanças de contexto/release e bindings de placeholders foram novamente examinadas. Os receipts são `offline-agent-artifact/gpt-6.1-sol/local_review`, sem promoção a validação semântica Claude. `database-audit.json` confere o estado instalado em transação READ ONLY, incluindo todos25receipts/jobs settled e custo de API zero.

A extensão da taxonomia foi usada somente no primeiro batch de expansão:17categorias antigas preservadas e11acrescentadas, sem reclassificar contratos anteriores. Uma chave temporária exclusiva deste subject, TTL de1hora, recebeu shared_write para essa extensão; foi revogada imediatamente após a publicação e seu uso autenticado foi recusado. A chave regular de desenvolvimento permaneceu com suas capacidades originais, sem shared_write. Dados e fingerprint do subject original protegido permanecem iguais: `e6f6e05ac75955e5147868bc75ad9dc14b73b9d8c2b221f246e026d6662084f6`.

## Simulado normal verificado na API real

`full-exam-api-smoke.json` usa Auth local real e conta QA sintética. O preset padrão emite170CE,40básicos/40complementares/90específicos,170famílias distintas e deadline de5horas. Pesos1/1/2, máximos260, mínimos8/12/54 e78total foram comparados com valores independentes. Não há gabaritos, correção ou explicação antes do encerramento.

A prova de transporte executou resposta correta→alteração errada→clear, rejeição409de predecessor antigo e fechamento. Prova toda em branco resulta0/260 e não dá crédito de aprendizagem a respostas intermediárias. Outra prova com três escolhas finais correta/errada/correta resulta+1−1+2=2; somente essas escolhas finais entram no histórico dos respectivos conteúdos, sem concluir prática ou diagnóstico. A sessão de Auth do smoke é encerrada localmente. Não equivale a aprovação oficial nem implementa discursiva.

## Índice e limites

O índice Voyage prévio permanece histórico:2160documentos vetorizados,215784tokens/US$0,012992 de custo estimado à tarifa utilizada. Esta ativação não chamou Voyage nem Claude. Na ativação inicial, novas revisões/contratos ainda aguardavam indexação. O follow-up autorizado descrito abaixo completou4.292/4.292documentos; árvores, inventários e seleção da prova continuam SQL autoritativo. O ledger de validação dos25batches registra0API.

Fontes, autoria e revisões originais ficaram congeladas nas pastas `cgu-infra-completion-20261013` e `cgu-full-objective-20261013`. Novos manifests/revisões/receipts/estado e auditoria ficam em `supabase/study-content/cgu-activation-20261014/`. Full packets completos de cada preview ficam no runtime privado de teste, com hashes e resumos duráveis no repositório; não contêm credenciais. Essa evidência local não demonstra qualidade editorial perfeita, capacidade de milhões, cobrança reconciliada ou runtime produtivo.


## Regressão de transporte encontrada no smoke

O primeiro smoke fechou uma prova sintética em branco e detectou que o middleware retornava503 para `FEEDBACK_REQUIRES_MISTAKE`. A rejeição estava correta, mas503 sugeria retry de uma precondição de usuário. `community-router.ts` agora mapeia essa condição e `EXAM_NOT_FINISHED` para409. Três regressões com Express real verificam os dois409, Cache-Control privado/no-store e erro inesperado503 sem texto interno. Suíte completa:198testes em20suítes, com integração local habilitada. A tentativa sintética anterior foi preservada, sem crédito de aprendizagem.


## Jornada nativa integral e limpeza

iOS passou25s e Android44s, ambos no preset normal170/5h, sem a fixture20. Confirmaram grupos40/40/90, perguntasCE, respostas offline em sequência, alteração, clear, ACK, encerramento, cache da nota e comentário/devices. As gravações ficam delimitadas às telas de estudo; duração de clip e duração do teste são medidas distintas. Critic e hashes estão em `supabase/study-content/cgu-activation-20261014/native-review.json` e [evidências](evidence-ativacao-cgu/evidence.json).

O harness agora aguarda preparação assíncrona de prática/relógio antes de procurar ações, e conserva a falha primária nos diagnósticos de cleanup. O gravador Android registra starttime do processo: somente zombie com o mesmo nascimento e nome é considerado encerrado sem sinal; PID reutilizado/metadata inválida/permissão negada falham fechados.30regressões Python passaram. Reinícios de recuperação preservaram os dados do mesmo AVD; não houve wipe. iOSr1/Androidr2/r3 são runs rejeitados/incompletos, retidos nos logs com escopo explícito. Clips aceitos são iOSr2/Androidr4. Não há alegação de60fps nem desempenho físico.

O follow-up de copy foi concluído depois da ativação: a raiz agora dizCGU — Infraestrutura de TI, incluindo básicos/complementares sem o qualificador antigo. Release metadata-only e preservação dos bindings documentados no registro de14/10 abaixo.


Crítica nativa independente:0bloqueios, clips iOS21,275s/Android36,176289s amostrados a cada2s. Builds main normais sem defines QA foram reinstalados nos dois simuladores; scanner dos bytes das chaves privadas/credenciais conhecidas passou em ambos. [Auditoria normal](../../supabase/study-content/cgu-activation-20261014/normal-build-audit.json) registra os hashes/limites, sem valores secretos.


## Follow-up executado —14/10/2026

O follow-up [incremental/label/design](DESIGN-APPLLAMA-20261014.md) substitui o estado pendente de vetores e copy acima:4.292/4.292documentos atuais prontos,2.132novos,US$0,011959 estimado; raizCGU — Infraestrutura de TI no novo head56bdce06-d265-4b2a-a81d-24a9ca666e97. A cadeia de25publicações e seus relatórios continuam congelados. Appllama OAuth/pesquisa verificados; redesign e sua evidência têm registro separado.
