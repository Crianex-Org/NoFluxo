# Contrato das funções SQL da 0027 (implementação do adendo v2.1)

Fonte de verdade compartilhada entre a migração `202610120027_study_comment_safety.sql` e
`backend/src/services/studies/community.ts`. Todas: `SECURITY DEFINER`, dono `postgres`, `SET search_path=''`,
`VOLATILE`, nomes qualificados, todo DELETE/UPDATE com `WHERE`; `REVOKE EXECUTE … FROM PUBLIC, anon,
authenticated, service_role`; `GRANT EXECUTE … TO study_learner` (exceto a privada). Usuário =
`nullif(current_setting('app.study_user',true),'')::uuid`; NULL → `RAISE EXCEPTION 'LOGIN_REQUIRED'`
(exceto housekeeping). Erros: `RAISE EXCEPTION '<CODIGO>'` (a mensagem é exatamente o código; ERRCODE P0001).

| Assinatura | Retorno (jsonb) | Erros |
|---|---|---|
| `study.comment_report(p_comment uuid, p_subject uuid, p_item uuid, p_reason text)` | `{"held_now":bool,"alert":bool,"pending":int,"held":int}` — `alert` = entrou em `held` agora, ou é a 1ª `abuse` válida desde a última decisão num comentário já `held`/`hidden` (na prática `alert` equivale a `held_now`: só comentários `visible` podem ser denunciados — base §5.2 —, então o caso "1ª `abuse` num comentário já `held`/`hidden`" é inalcançável por desenho); denunciante suspenso → grava, `alert=false`, não conta | `LOGIN_REQUIRED`, `INVALID_REQUEST` (motivo fora do enum), `NOT_FOUND` (inexistente, outro item, não `visible`), `INVALID_OWN_COMMENT_TARGET` |
| `study.comment_delete_own(p_comment uuid)` | `{"accepted":true,"replayed":bool}` | `LOGIN_REQUIRED`, `NOT_FOUND` |
| `study.comment_moderation_queue(p_state text)` (`pending`\|`all`) | `{"items":[{"id","body","status","subject_id","item_id","created_at","reasons":{"spoiler":n,"factual":n,"abuse":n,"spam":n,"other":n},"blocks":n,"reporters_suspended":n,"oldest_pending_at","age_hours"}],"pending":int,"held":int}` (até 100 itens; `held` primeiro, depois `oldest_pending_at` asc) | `SUPERADMIN_REQUIRED`, `INVALID_REQUEST` |
| `study.comment_moderate(p_comment uuid, p_status text)` (`visible`\|`hidden`) | `{"accepted":true}` | `SUPERADMIN_REQUIRED`, `INVALID_REQUEST`, `NOT_FOUND`, `COMMENT_ALREADY_DELETED` |
| `study.comment_suspend_author(p_comment uuid, p_reason text)` (1–500) | `{"accepted":true,"id":uuid,"hidden":int}` | `SUPERADMIN_REQUIRED`, `INVALID_REQUEST`, `NOT_FOUND`, `SUSPENSION_ALREADY_ACTIVE` |
| `study.comment_active_suspensions()` | `{"items":[{"id","created_at","reason","source_comment_id"}]}` | `SUPERADMIN_REQUIRED` |
| `study.comment_lift_suspension(p_id uuid)` | `{"accepted":true}` | `SUPERADMIN_REQUIRED`, `NOT_FOUND` |
| `study.comment_moderation_housekeeping()` (não lê usuário) | `{"ran":bool,"purged":int,"pending_over_12h":int,"oldest_hours":numeric\|null}` | — |
| `study._comment_moderator()` (privada; EXECUTE revogado de todos) | `uuid` | `LOGIN_REQUIRED`, `SUPERADMIN_REQUIRED` |

Travas: `comment_report` toma `FOR UPDATE` na linha do comentário (o advisory do chamador já foi tomado pelo
`run()`); `comment_suspend_author` toma `pg_advisory_xact_lock(hashtextextended(<alvo>::text,812041))` antes do
INSERT; `comment_delete_own`/`comment_moderate` usam `FOR UPDATE` / `UPDATE … WHERE status<>'deleted_by_author'
RETURNING`. Housekeeping usa `pg_try_advisory_xact_lock(hashtextextended('moderation-housekeeping',812041))`;
sem a trava → `{"ran":false,…}`.

Nota de revisão (achado m4): `comment_report` calcula os totais da fila (`pending`/`held`) com varredura completa sob o lock da linha; adiado para uma migration posterior, pois a 0027 já está aplicada no banco local.

Policies `study_learner` (nomes `production_comment_*`, por comando), ver adendo §3.1 + SQL11:
`comments` SELECT `status='visible' OR user_id=app_user`, INSERT `user_id=app_user AND status='visible'`;
`comment_likes` SELECT `user_id=app_user OR EXISTS(SELECT 1 FROM study.comments m WHERE m.id=comment_id)`,
INSERT/DELETE `user_id=app_user`; `comment_reports` SELECT `user_id=app_user`; `comment_blocks`
SELECT/INSERT/DELETE `blocker_id=app_user`; `comment_block_actions` SELECT/INSERT/UPDATE/DELETE
`user_id=app_user`; `community_terms_acceptances` SELECT/INSERT `user_id=app_user` (o TS usa `ON CONFLICT DO
NOTHING`); `comment_suspensions` SELECT `user_id=app_user`. Sem grants a `service_role` nas tabelas novas.
