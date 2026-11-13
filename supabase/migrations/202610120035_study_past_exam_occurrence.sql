-- Historical occurrence is source evidence, independent of practice attempts,
-- generated questions and the number of times an item is placed in a tree.
BEGIN;
CREATE TABLE study.past_exam_papers (
 id uuid PRIMARY KEY,
 exam_key text NOT NULL UNIQUE CHECK(length(exam_key) BETWEEN 1 AND 160),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 300),
 organization text NOT NULL,
 specialty text NOT NULL,
 year integer NOT NULL CHECK(year BETWEEN 1900 AND 2200),
 board text NOT NULL,
 source_revision_id uuid NOT NULL REFERENCES study.source_revisions(id),
 UNIQUE(id,source_revision_id)
);
CREATE TABLE study.past_exam_questions (
 id uuid PRIMARY KEY,
 paper_id uuid NOT NULL REFERENCES study.past_exam_papers(id),
 question_key text NOT NULL CHECK(length(question_key) BETWEEN 1 AND 160),
 printed_number integer NOT NULL CHECK(printed_number>0),
 content_item_id uuid NOT NULL REFERENCES study.content_items(id),
 source_revision_id uuid NOT NULL REFERENCES study.source_revisions(id),
 locator text NOT NULL CHECK(length(locator)>0),
 annulled boolean NOT NULL DEFAULT false,
 UNIQUE(paper_id,question_key),
 UNIQUE(paper_id,printed_number),
 UNIQUE(paper_id,content_item_id),
 FOREIGN KEY(paper_id,source_revision_id) REFERENCES study.past_exam_papers(id,source_revision_id)
);
-- A corpus is pinned to an exact curriculum release. A future topic remap
-- requires a new corpus; old statistics cannot silently follow a new contract.
CREATE TABLE study.concurso_exam_corpora (
 release_id uuid NOT NULL REFERENCES study.curriculum_releases(id),
 paper_id uuid NOT NULL REFERENCES study.past_exam_papers(id),
 relation text NOT NULL CHECK(relation IN('same_concurso','related_concurso')),
 coverage text NOT NULL CHECK(coverage IN('partial','complete')),
 expected_questions integer CHECK(expected_questions>0),
 coverage_note text NOT NULL CHECK(length(coverage_note)>0),
 PRIMARY KEY(release_id,paper_id)
);
CREATE TABLE study.past_exam_topic_mappings (
 question_id uuid NOT NULL REFERENCES study.past_exam_questions(id),
 topic_revision_id uuid NOT NULL REFERENCES study.topic_revisions(id),
 content_revision_id uuid NOT NULL REFERENCES study.content_revisions(id),
 evidence_sha256 text NOT NULL CHECK(evidence_sha256 ~ '^[0-9a-f]{64}$'),
 PRIMARY KEY(question_id,topic_revision_id,content_revision_id)
);
CREATE INDEX past_exam_topic_lookup ON study.past_exam_topic_mappings(topic_revision_id,question_id);
CREATE INDEX concurso_exam_paper_lookup ON study.concurso_exam_corpora(paper_id,release_id);
CREATE FUNCTION study._past_exam_evidence_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_TABLE_NAME='past_exam_papers' THEN
  IF NOT EXISTS(SELECT 1 FROM study.source_revisions r JOIN study.sources s ON s.id=r.source_id
   WHERE r.id=NEW.source_revision_id AND r.status='published' AND s.kind='official_exam')
  THEN RAISE EXCEPTION 'PAST_EXAM_OFFICIAL_SOURCE_REQUIRED'; END IF;
 ELSIF TG_TABLE_NAME='past_exam_questions' THEN
  IF NOT EXISTS(SELECT 1 FROM study.content_items WHERE id=NEW.content_item_id AND kind='question' AND origin='official')
  THEN RAISE EXCEPTION 'PAST_EXAM_TRANSCRIBED_ITEM_REQUIRED'; END IF;
 ELSIF TG_TABLE_NAME='concurso_exam_corpora' THEN
  IF NOT EXISTS(SELECT 1 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id
   WHERE r.id=NEW.release_id AND r.status='published' AND s.kind='concurso')
  THEN RAISE EXCEPTION 'PAST_EXAM_CONCURSO_RELEASE_REQUIRED'; END IF;
  IF NEW.coverage='complete' AND (NEW.expected_questions IS NULL OR NEW.expected_questions<>(SELECT count(*) FROM study.past_exam_questions WHERE paper_id=NEW.paper_id)
   OR EXISTS(SELECT 1 FROM study.past_exam_questions q WHERE q.paper_id=NEW.paper_id AND NOT q.annulled
    AND NOT EXISTS(SELECT 1 FROM study.past_exam_topic_mappings m JOIN study.resolve_adoptions(NEW.release_id) a ON a.revision_id=m.content_revision_id WHERE m.question_id=q.id)))
  THEN RAISE EXCEPTION 'PAST_EXAM_COMPLETE_COVERAGE_UNPROVEN'; END IF;
 ELSE
  IF NOT EXISTS(SELECT 1 FROM study.past_exam_questions q JOIN study.content_revisions r ON r.item_id=q.content_item_id
   JOIN study.content_sources s ON s.content_revision_id=r.id AND s.source_revision_id=q.source_revision_id
   JOIN study.content_alignments a ON a.content_revision_id=r.id AND a.topic_revision_id=NEW.topic_revision_id AND a.role='assesses'
   WHERE q.id=NEW.question_id AND r.id=NEW.content_revision_id AND r.status='published'
   AND r.generation_metadata->>'transcription_draft_revision_id' IS NOT NULL
   AND NEW.evidence_sha256=study.hash_json(jsonb_build_object('revision_id',r.id,'payload_hash',r.payload_hash,'topic_revision_id',NEW.topic_revision_id)))
  THEN RAISE EXCEPTION 'PAST_EXAM_PUBLISHED_MAPPING_REQUIRED'; END IF;
 END IF;
 RETURN NEW;
END $$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['past_exam_papers','past_exam_questions','concurso_exam_corpora','past_exam_topic_mappings'] LOOP
  EXECUTE format('ALTER TABLE study.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('REVOKE ALL ON study.%I FROM PUBLIC,anon,authenticated,service_role,study_learner',t);
  EXECUTE format('GRANT SELECT ON study.%I TO study_learner',t);
  EXECUTE format('CREATE POLICY learner_read ON study.%I FOR SELECT TO study_learner USING(true)',t);
  EXECUTE format('CREATE TRIGGER past_exam_insert_guard BEFORE INSERT ON study.%I FOR EACH ROW EXECUTE FUNCTION study._past_exam_evidence_guard()',t);
  EXECUTE format('CREATE TRIGGER past_exam_immutable BEFORE UPDATE OR DELETE ON study.%I FOR EACH ROW EXECUTE FUNCTION study._deny_mutation()',t);
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION study._past_exam_evidence_guard() FROM PUBLIC,anon,authenticated,service_role,study_learner;
-- Broad-user statistics cross learner RLS only inside this fixed, anonymous
-- projection. Never grant the runtime broad SELECT on private learner rows.
CREATE FUNCTION study.topic_usage_statistics(p_subject uuid,p_release uuid,p_topics uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=p_subject AND release_id=p_release)
 OR cardinality(p_topics)>1000 OR EXISTS(SELECT 1 FROM unnest(p_topics) t WHERE NOT EXISTS(
  SELECT 1 FROM study.curriculum_nodes n WHERE n.release_id=p_release AND n.topic_revision_id=t))
 THEN RAISE EXCEPTION 'STATISTICS_CURRENT_SCOPE_REQUIRED'; END IF;
 WITH current AS MATERIALIZED(SELECT r.id FROM study.resolve_adoptions(p_release) a
  JOIN study.content_revisions r ON r.id=a.revision_id WHERE r.kind='question' AND r.status='published'
  AND EXISTS(SELECT 1 FROM study.content_alignments x WHERE x.content_revision_id=r.id AND x.role='assesses' AND x.topic_revision_id=ANY(p_topics))),
 valid AS MATERIALIZED(SELECT a.user_id,a.correct,l.revision_id FROM study.learner_attempts a
  JOIN study.learner_slots l ON l.id=a.slot_id JOIN study.learner_sessions s ON s.id=a.session_id JOIN current q ON q.id=l.revision_id
  WHERE s.subject_id=p_subject AND NOT a.stale_at_accept AND a.accepted_at>=now()-interval '90 days'),
 expanded AS(SELECT v.user_id,v.correct,t.topic_revision_id topic FROM valid v JOIN study.content_alignments t ON t.content_revision_id=v.revision_id
  WHERE t.role='assesses' AND t.topic_revision_id=ANY(p_topics)),
 grouped AS(SELECT NULL::uuid topic,count(*) answers,count(DISTINCT user_id) learners,count(*) FILTER(WHERE correct) correct FROM valid
  UNION ALL SELECT topic,count(*),count(DISTINCT user_id),count(*) FILTER(WHERE correct) FROM expanded GROUP BY topic),
 safe AS(SELECT topic,CASE WHEN learners>=5 AND answers>=20 THEN 'available' ELSE 'insufficient_sample' END status,
  CASE WHEN learners>=5 AND answers>=20 THEN answers::int END answers,
  CASE WHEN learners>=5 AND answers>=20 THEN round(correct*100.0/answers,1)::float END correct_percent FROM grouped)
 SELECT jsonb_agg(to_jsonb(safe)) INTO result FROM safe;
 RETURN result;
END $$;
REVOKE ALL ON FUNCTION study.topic_usage_statistics(uuid,uuid,uuid[]) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION study.topic_usage_statistics(uuid,uuid,uuid[]) TO study_learner;
CREATE INDEX learner_attempts_recent_statistics ON study.learner_attempts(accepted_at,slot_id);
COMMIT;
