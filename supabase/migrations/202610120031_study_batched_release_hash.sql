-- Preserve every canonical review document and seal hash while batching dependency reads.
BEGIN;
DO $guard$
DECLARE x record;
BEGIN
 IF session_user<>'postgres' OR current_user<>'postgres' THEN RAISE EXCEPTION 'RELEASE_HASH_BATCH_MAINTAINER_REQUIRED'; END IF;
 FOR x IN SELECT * FROM (VALUES
  ('study.university_release_hash(uuid)','b02f9d907c99740b998b334f08dad6ea'),
  ('study.university_release_hash_with_context(uuid,jsonb)','1b6ce4630eac2340d3db05446da30f17'),
  ('study.content_review_doc(jsonb,text,uuid,text,text,text,jsonb,jsonb,jsonb)','d2bf04090cc03cf00366645d46e61baf'),
  ('study.content_review_manifest(uuid)','33fef836b7914a36f8f7f22ba56a1cfb'),
  ('study.content_review_hash(uuid)','5a85bc6c075239a7c8cca9c66bcd2f27'),
  ('study.resolve_adoptions(uuid,bigint)','cb145f54d9e5114f3ebea989dc426800'),
  ('study.university_release_is_reviewed(uuid)','55d2295091f1aa263597e4747e62fb61')
 ) AS expected(signature,body_md5) LOOP
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure(x.signature)) IS DISTINCT FROM x.body_md5
  THEN RAISE EXCEPTION 'RELEASE_HASH_BATCH_UNEXPECTED_BODY: %',x.signature; END IF;
 END LOOP;
END $guard$;
CREATE OR REPLACE FUNCTION study.university_release_hash_with_context(p_release uuid,p_context jsonb) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
WITH adopted AS MATERIALIZED(SELECT * FROM study.resolve_adoptions(p_release)),
 revisions AS MATERIALIZED(SELECT r.id,r.payload,r.kind,r.family_id,r.author_label,r.generation_metadata,i.origin,i.source_identity FROM study.content_revisions r JOIN study.content_items i ON i.id=r.item_id WHERE r.id IN(SELECT revision_id FROM adopted)),
 alignment_docs AS MATERIALIZED(SELECT x.content_revision_id,jsonb_agg(jsonb_build_object('topic_revision_id',x.topic_revision_id,'contract_hash',t.contract_hash,'role',x.role,'objective_keys',to_jsonb(x.objective_keys))) doc FROM study.content_alignments x JOIN revisions r ON r.id=x.content_revision_id JOIN study.topic_revisions t ON t.id=x.topic_revision_id GROUP BY x.content_revision_id),
 source_docs AS MATERIALIZED(SELECT x.content_revision_id,jsonb_agg(jsonb_build_object('source_revision_id',x.source_revision_id,'checksum',s.checksum,'locator',x.locator)) doc FROM study.content_sources x JOIN revisions r ON r.id=x.content_revision_id JOIN study.source_revisions s ON s.id=x.source_revision_id GROUP BY x.content_revision_id),
 proofs AS MATERIALIZED(SELECT r.id,study.hash_json(study.content_review_doc(r.payload,r.kind,r.family_id,r.origin,r.source_identity,r.author_label,r.generation_metadata,coalesce(a.doc,'[]'::jsonb),coalesce(s.doc,'[]'::jsonb))) review_hash FROM revisions r LEFT JOIN alignment_docs a ON a.content_revision_id=r.id LEFT JOIN source_docs s ON s.content_revision_id=r.id)

 SELECT study.hash_json(jsonb_build_object('subject',jsonb_build_object('id',s.id,'slug',s.slug,'title',s.title,'kind',s.kind,'context',p_context),
 'release',jsonb_build_object('id',r.id,'title',r.title,'subject_id',r.subject_id),
 'nodes',coalesce((SELECT jsonb_agg(jsonb_build_object('id',n.id,'parent_id',n.parent_id,'title',n.title,'position',n.position,'topic_revision_id',n.topic_revision_id) ORDER BY n.id) FROM study.curriculum_nodes n WHERE n.release_id=r.id),'[]'::jsonb),
 'prerequisites',coalesce((SELECT jsonb_agg(jsonb_build_object('node_id',p.node_id,'required_node_id',p.required_node_id,'rationale',p.rationale) ORDER BY p.node_id,p.required_node_id) FROM study.curriculum_prerequisites p WHERE p.release_id=r.id),'[]'::jsonb),
 'adoptions',coalesce((SELECT jsonb_agg(jsonb_build_object('item_id',a.item_id,'revision_id',a.revision_id,'placements',a.placements,'review_hash',h.review_hash) ORDER BY a.item_id) FROM adopted a LEFT JOIN proofs h ON h.id=a.revision_id),'[]'::jsonb)))
 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id WHERE r.id=p_release

$$;
CREATE OR REPLACE FUNCTION study.university_release_hash(p_release uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT study.university_release_hash_with_context(r.id,s.context)
 FROM study.curriculum_releases r JOIN study.subjects s ON s.id=r.subject_id WHERE r.id=p_release
$$;
-- CREATE OR REPLACE preserves the existing postgres owner and revoked runtime ACLs.
COMMIT;
