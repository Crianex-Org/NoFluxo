BEGIN;
-- 1. comments
ALTER TABLE study.comments
  DROP CONSTRAINT comments_status_check,
  ADD CONSTRAINT comments_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN filter_version text CHECK (filter_version IS NULL OR length(filter_version) BETWEEN 1 AND 40),
  ADD CONSTRAINT comments_deleted_consistent CHECK ((status='deleted_by_author') = (deleted_at IS NOT NULL));
-- 2. moderations: origem explícita; default só para preencher as linhas antigas
ALTER TABLE study.comment_moderations
  DROP CONSTRAINT comment_moderations_status_check,
  ADD CONSTRAINT comment_moderations_status_check CHECK (status IN ('visible','held','hidden','deleted_by_author')),
  ADD COLUMN source text NOT NULL DEFAULT 'moderator',
  ADD CONSTRAINT comment_moderations_source_check CHECK (source IN ('moderator','auto_reports','author','suspension')),
  ALTER COLUMN actor_id DROP NOT NULL,
  ADD CONSTRAINT comment_moderations_actor CHECK ((source='auto_reports') = (actor_id IS NULL));
ALTER TABLE study.comment_moderations ALTER COLUMN source DROP DEFAULT;
-- 3. bloqueios
CREATE TABLE study.comment_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  blocker_id uuid NOT NULL REFERENCES auth.users(id),
  blocked_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT comment_blocks_pair UNIQUE (blocker_id, blocked_id),
  CONSTRAINT comment_blocks_not_self CHECK (blocker_id <> blocked_id));
CREATE INDEX study_comment_blocks_blocked ON study.comment_blocks(blocked_id);
CREATE INDEX study_comment_blocks_source ON study.comment_blocks(source_comment_id, created_at)
  WHERE source_comment_id IS NOT NULL;
CREATE TABLE study.comment_block_actions (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  day date NOT NULL,
  actions int NOT NULL CHECK (actions BETWEEN 1 AND 20),
  PRIMARY KEY (user_id, day));
-- 4. suspensões
CREATE TABLE study.comment_suspensions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  actor_id uuid NOT NULL REFERENCES auth.users(id),
  source_comment_id uuid REFERENCES study.comments(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lifted_at timestamptz, lifted_by uuid REFERENCES auth.users(id),
  CONSTRAINT comment_suspensions_lift CHECK ((lifted_at IS NULL) = (lifted_by IS NULL)));
CREATE UNIQUE INDEX study_comment_suspensions_active ON study.comment_suspensions(user_id) WHERE lifted_at IS NULL;
-- 5. aceite das regras
CREATE TABLE study.community_terms_acceptances (
  user_id uuid NOT NULL REFERENCES auth.users(id),
  version text NOT NULL CHECK (length(version) BETWEEN 1 AND 40),
  accepted_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (user_id, version));
-- 6. índices da fila (a 0023 NÃO recria índice em comment_moderations(comment_id))
CREATE INDEX study_comment_reports_comment_created ON study.comment_reports(comment_id, created_at);
CREATE INDEX study_comment_moderations_comment ON study.comment_moderations(comment_id, created_at DESC);
-- 7. guarda (SECURITY DEFINER para a 0023 poder ler erasure_grants)
CREATE FUNCTION study._comment_update_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.user_id IS DISTINCT FROM OLD.user_id
     OR NEW.subject_id IS DISTINCT FROM OLD.subject_id OR NEW.item_id IS DISTINCT FROM OLD.item_id
     OR NEW.revision_id IS DISTINCT FROM OLD.revision_id OR NEW.parent_id IS DISTINCT FROM OLD.parent_id
     OR NEW.spoiler IS DISTINCT FROM OLD.spoiler OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.filter_version IS DISTINCT FROM OLD.filter_version
     OR OLD.status = 'deleted_by_author' THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  IF NEW.status = 'deleted_by_author' THEN
    IF NEW.body <> '[removido pelo autor]' OR NEW.request_hash <> 'deleted' OR NEW.deleted_at IS NULL THEN
      RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.body IS DISTINCT FROM OLD.body OR NEW.request_hash IS DISTINCT FROM OLD.request_hash
        OR NEW.deleted_at IS DISTINCT FROM OLD.deleted_at THEN
    RAISE EXCEPTION 'IMMUTABLE: %', TG_TABLE_NAME USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$fn$;
ALTER FUNCTION study._comment_update_guard() OWNER TO postgres;
CREATE TRIGGER study_comments_guard BEFORE UPDATE OR DELETE ON study.comments
  FOR EACH ROW EXECUTE FUNCTION study._comment_update_guard();
-- 8. RLS e grants: padrão 0015 até existir a role de BLOCKER-PROD-STUDY-02 (explícito, tabela por tabela)
ALTER TABLE study.comment_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_block_actions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.comment_suspensions ENABLE ROW LEVEL SECURITY;
ALTER TABLE study.community_terms_acceptances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON study.comment_blocks, study.comment_block_actions, study.comment_suspensions,
  study.community_terms_acceptances FROM PUBLIC, anon, authenticated;
GRANT ALL ON study.comment_blocks, study.comment_block_actions, study.comment_suspensions,
  study.community_terms_acceptances TO service_role;
-- Last statement: no client-visible function may exist in schema study.
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA study FROM PUBLIC, anon, authenticated;
COMMIT;
