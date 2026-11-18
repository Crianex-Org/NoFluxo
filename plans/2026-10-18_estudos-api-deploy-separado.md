# API de estudos em produção: imagem e domínio próprios

Data: 2026-10-18. Decisão do mantenedor: a API de estudos (`backend/src/studies-http.ts`) vai para
produção como **imagem Docker separada** e **domínio separado** do backend principal, para poder ser
publicada sem a outra (e vice-versa).

Estado: **rascunho de plano — não implementado nem revisado**. Depende do schema `study` em produção
(`plans/2026-10-15_estudos-conteudo-para-producao.md`), que este plano não aplica.

## Ponto de partida (lido no código)

- `studies-http.ts` escuta só em `127.0.0.1`, portas 58430/58433; `database.ts` exige banco local
  (`localhost:58422`); `learner-router.ts` exige Auth local (`127.0.0.1:58421`).
- Não aparece em `k8s.backend.Dockerfile` nem em `deploy.yml`.
- Agenda própria: `telemetry.prune()` diário (retenção 30/180 dias prometida na política do app).

## Mudanças propostas

1. **Configuração por ambiente** sem perder os padrões locais: `STUDY_HTTP_HOST/PORT`,
   `STUDY_DATABASE_URL` (produção: role dedicada com acesso só ao schema `study`), `STUDY_SUPABASE_URL`
   (https em produção). Em produção recusar http e hosts locais; manter as travas atuais em dev.
2. **Imagem própria**: `k8s.studies-api.Dockerfile` (build só do que `studies-http` usa), comando
   `node dist/studies-http.js`, usuário não root, healthcheck.
3. **Deploy independente**: job próprio em `.github/workflows/deploy.yml` (gatilho por mudanças em
   `backend/src/studies*`/`backend/src/services/studies/**` + `workflow_dispatch`), manifests k8s
   (Deployment, Service, Ingress com TLS) em `kubernetes_docs/`.
4. **Domínio separado**: `<host-a-definir>` (sugestão `estudos-api.crianex.com`), DNS + certificado;
   CORS restrito (o app não usa CORS; o painel web, se usar, entra na allowlist).
5. **App**: `.env` de produção com `API_BASE_URL=https://<host>` (o app já aceita https em
   produção desde a preparação para as lojas).
6. **Operação**: o job diário de retenção roda numa única réplica (ou CronJob k8s) para não
   duplicar; logs de acesso com IP guardados 6 meses (Marco Civil — prometido na política).

## Verificação prevista

Testes do backend (`npm test`, suíte de estudos com integração local), build da imagem, smoke em
staging com Auth e banco de teste, teste do app contra o host https.

## Revisão

Pendente (subagentes adversariais antes de implementar).
