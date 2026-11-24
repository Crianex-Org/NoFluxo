# Cálculo 1 — primeira unidade em produção

Registro de execução de 18/10/2026, autorizado pelo mantenedor nesta conversa:
commit do conteúdo, disponibilização em produção, hostname
`no-fluxo-api-estudos.crianex.com`, conexão `PROD_DIRECT_URL` e uso de
`scripts/deploy/deploy_local.py`. Não autoriza push Git nem merge.

## Conteúdo e revisão

O percurso Universidade → Cálculo 1 contém somente a unidade 1, Funções:
seis tópicos, seis textos de teoria e 180 questões originais (30 por tópico).
Cada questão tem resolução destinada ao aluno e quatro refutações de alternativas.
A ementa MAT0025 consultada readonly e os materiais enviados pelo mantenedor
orientaram o escopo e o perfil universitário. As listas de integrais também
orientam redação/estrutura/dificuldade; não foram transplantadas para Funções.
O [relatório de autoria](CALCULO1-PILOTO.md) registra fontes e revisões anteriores.

As revisões cegas e finais por tópico estão em
`supabase/study-content/calculo1-unidade1-20261017/reviews/unit1/`.
Uma releitura independente dos seis pacotes finais de produção conferiu 31 itens
por tópico, incluindo teoria, resoluções, refutações, fontes e mapeamento.
Os documentos integrais e seus SHA256 ficam em `production/review-packets/`.

A publicação usa `university_review`, com `semantic_status='not_run'`:
não declara campanha CGU, Claude API, embeddings ou revisão humana que não ocorreu.
O importador CGU de DEC-STUDY-014 continua com seu contrato próprio.
O publicador universitário valida os documentos originais, hashes dos conteúdos,
180 resoluções, correspondência com as revisões e placements; sela exatamente
a release de seis tópicos. Mudança posterior do mapeamento invalida sua visibilidade.
A segunda execução só aceita a mesma release/head/manifest e os mesmos relatórios.

## Banco e API

As migrations `202610120024`, `025` e `026` acrescentam, respectivamente:
role `study_learner` com RLS e helpers mínimos; evidências/seal universitário;
e exclusão de dados do aluno no ciclo de exclusão do Auth.
O bundle gerado `supabase/prod-apply/study_chain_5e2d19c6c4b2.psql`
contém 24 migrations, ledger, hashes e `verify_chain('full')`.
Foi ensaiado integralmente em PostgreSQL 15.8 isolado, incluindo reaplicação,
recusas e lock timeout. Aplicação produtiva via sessão pooler 5432, `psql -X`,
TLS com CA oficial e verificação de hostname; a checagem final retornou
`{"stage":"full","status":"ok","scratch":false}`.

O runtime usa uma credencial própria, sem BYPASSRLS, memberships, ownership,
escrita editorial ou poder de criar validações. O arquivo privado
`.env.study-production` é ignorado e tem modo 0600. A conexão postgres não entra
na imagem nem no deployment. O startup verifica projeto, role, RLS e grants,
recusando permissões inesperadas. O usuário vem de `auth.getUser` em cada
requisição; o contexto RLS vive somente na transação. A CA pública está em
`backend/certs/`; segredos ficam apenas em arquivos ignorados/runtime.

A imagem dedicada `k8s.studies-api.Dockerfile` executa como usuário sem privilégios
na porta 3326. Seu dockerignore permite somente fonte/pacotes/certificado do
backend. O target explícito `studies-api` publica somente esse serviço;
`deploy_local.py all` e `verificar_rollout.py all` conservam os três alvos antigos.
`GET /health` retorna o commit e verifica o alvo de banco. Ingresso/TLS e o caminho
Auth/aluno precisam de observação ao vivo, separada de build/HTTP200.

Escopo inicial servido: estudo e telemetria. Comunidade, simulados, autoria e
administração não são montados nesta API. A admissão externa é 600/min por IP
(compartilhado pelo proxy); a quota de 120/min é por identidade autenticada,
sem confiar em X-Forwarded-For. Health não consome essas quotas.

A exclusão do Auth limpa os registros de estudo do aluno sem apagar conteúdo
publicado nem relaxar os ledgers imutáveis. O marcador de exclusão é privado à
transação, não um GUC falsificável. Autores editoriais exigem tratamento do
mantenedor; esta publicação não cria autores em `auth.users` nem expõe autoria.
Não equivale ao futuro fluxo self-service de exclusão.

## Evidências reproduzíveis e estado

Em `supabase/study-content/calculo1-unidade1-20261017/production/`:
`sql-review.json`, `security-review.json`, `runtime-test-result.json`,
`negative-test-result.json` e `security-http-smoke-result.json` distinguem
revisão de fonte, PostgreSQL real isolado e HTTP com dependências simuladas.
Reprodução local, após build e publicação no scratch fixo 127.0.0.1:58443:

```bash
bash scripts/studies/rehearse_pg15.sh
node scripts/studies/check_production_runtime_db.cjs
node scripts/studies/check_university_publication_guards.cjs
node scripts/studies/check_production_runtime_http.cjs
```

A prova real de role/RLS tem 33 verificações e 60 respostas com resoluções exatas;
a prova negativa tem seis verificações; HTTP isolado tem sete.
Backend: 1.122 testes passaram, 147 ignorados em sete suítes que dependem de ambiente;
33 testes Python do gerador e oito testes de rollout passaram.
Revisões independentes finais não encontraram bloqueios no escopo inspecionado.

Estado observado em produção: cadeia completa aplicada, login restrito validado,
186 conteúdos publicados atomicamente e seal válido. A reaplicação do publicador
retornou `already_published`. `production/publication-receipt.json` registra
release/hash iguais ao ensaio. O deployment por `deploy_local.py studies-api`
publicou a imagem multiarch (amd64/arm64) com digest
`sha256:ae4990170b45cdb7a70362080ce8c6c8013797285e8ef3e33afeee2edaa781c4`.
O endpoint [health produtivo](https://no-fluxo-api-estudos.crianex.com/health)
retornou HTTP200, TLS confiável Let's Encrypt e commit
`4f4f486d1633d3cb930443b9083c4e82c0522031`; o checker de rollout confirmou o SHA.
Recibo: `production/deployment-receipt.json`.

A jornada HTTP pública, com dois usuários sintéticos de Auth real, passou27
verificações: todos os seis tópicos, teoria exata, ausência de spoilers,
60 respostas (30 corretas/30 erradas) com resolução exata, idempotência,
histórico e isolamento A/B. `production/live-api-test.json`.
Não houve envio de e-mail. Os dois usuários temporários foram excluídos via Auth;
uma consulta readonly confirmou zero dados de aluno desses usuários e preservou
180 questões, seis teorias, 180 resoluções e seal válido.
`production/cleanup-receipt.json`.

O teste opt-in `nofluxo_estudos/integration_test/calculo_production_test.dart`
passou no iPhone17/iOS Simulator, usando Auth/API reais e SQLite separado em
memória: login na UI, filtro Universidade, Cálculo1, teoria com MathJax,
prática, ACK e resolução exibida idêntica ao histórico. Capturas inspecionadas em
`production/native/`, recibo `production/native-test-result.json`.
34 testes Flutter de configuração/renderização passaram. O teste requer
`CALCULO_PRODUCTION_TEST=authorized` e credenciais sintéticas por arquivo privado
de Dart defines; nunca se executa por padrão nem usa contas reais do mantenedor.

Depois do teste, o build normal de `lib/main.dart`, sem defines QA, foi instalado
e iniciado no simulador. O `.env` ignorado do app contém somente o endpoint Auth,
a chave publishable pública e a URL da nova API; a configuração local anterior
foi preservada em backup privado. A varredura de97 arquivos do app não encontrou
bytes conhecidos de credenciais de servidor ou do usuário QA.
`production/native-normal-build.json`. Não houve envio às lojas; instalação em
aparelho físico/Android, publicação TestFlight/Play e push/merge Git não foram feitos.
O build local inclui o trabalho simultâneo de UI já existente no checkout;
o commit desta entrega seleciona apenas AppConfig e seus testes, além da jornada.

A aceitação é do core de estudo descrito acima. Botões de comentários do app
atual ainda podem levar a endpoints404, pois comunidade não está montada nesta
API. Não representa aceitação global da UI nem disponibilidade de simulados.
O arquivo privado que se chamava `SUPABASE_SERVICE_ROLE_KEY` continha uma chave
publishable; o teste Auth usou uma chave de servidor já existente recuperada
somente em memória pela Management API. Nenhuma chave foi criada/rotacionada
ou incluída no app/deployment; esta API usa somente a credencial PostgreSQL restrita.

Rollback operacional: retirar o deployment/ingresso desta API ou desabilitar
`study.production_runtime.enabled` para falhar fechado. Preservar schema, conteúdo
e histórico; não executar down migration ou exclusão de dados em produção.
