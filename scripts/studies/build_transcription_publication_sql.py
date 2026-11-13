#!/usr/bin/env python3
"""Generate a target/pin guarded publication transaction; does not connect."""
import argparse
import json
from pathlib import Path
from prepare_transcription_publication import uid, sha, EXAMS


def lit(value):
    return "'" + str(value).replace("'", "''") + "'"


def sql(package, pins, commit=False, expected_seq=None):
    p = json.loads(Path(package).read_text())
    bindings = json.loads(Path(pins).read_text())
    assert len(p["rows"]) == 182 and set(bindings) == {
        r["draft_revision_id"] for r in p["rows"]
    }
    for row in p["rows"]:
        row["draft_review_hash"] = bindings[row["draft_revision_id"]]
        row["placements"] = [
            {
                "node_id": uid("node:" + row["exam_id"] + ":" + ref["revision_id"]),
                "purpose": purpose,
            }
            for ref in row["refs"]
            for purpose in ["guided", "general", "review", "diagnostic"]
        ]
    p["expected_catalog_seq"] = expected_seq
    categories = {t["category_id"]: t["path"].split(" > ")[1] for t in p["topics"]}
    p["categories"] = [
        {"id": k, "title": v, "slug": "perito-category-" + k}
        for k, v in sorted(categories.items())
    ]
    p["nodes"] = []
    labels = ["PCPE 2016 · Física", "PCPE 2016 · Química", "PF 2025 · Física"]
    for i, exam in enumerate(EXAMS):
        parent = uid("exam:" + exam)
        p["nodes"].append(
            {
                "id": parent,
                "parent_id": None,
                "title": labels[i],
                "position": i,
                "topic_revision_id": None,
            }
        )
        ids = {
            ref["revision_id"]
            for row in p["rows"]
            if row["exam_id"] == exam
            for ref in row["refs"]
        }
        for j, t in enumerate(t for t in p["topics"] if t["revision_id"] in ids):
            p["nodes"].append(
                {
                    "id": uid("node:" + exam + ":" + t["revision_id"]),
                    "parent_id": parent,
                    "title": t["title"],
                    "position": j,
                    "topic_revision_id": t["revision_id"],
                }
            )
    data = json.dumps(p, ensure_ascii=False, separators=(",", ":"))
    header = (
        """\\set ON_ERROR_STOP on
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
SET LOCAL standard_conforming_strings=on;
CREATE TEMP TABLE transcription_package(doc jsonb NOT NULL) ON COMMIT DROP;
INSERT INTO transcription_package VALUES("""
        + lit(data)
        + "::jsonb);\n"
    )
    body = r"""
DO $publish$
DECLARE p jsonb;t jsonb;q jsonb;ref jsonb;n jsonb;v uuid;rid uuid;bid uuid;sid uuid;tax uuid;
 er uuid;dep text;seq bigint;draft study.content_revisions%ROWTYPE;old_head uuid;category jsonb;
BEGIN
 SELECT doc INTO p FROM transcription_package;
 rid:=(p->>'release_id')::uuid;bid:=(p->>'batch_id')::uuid;sid:=(p->>'subject_id')::uuid;tax:=(p->>'taxonomy_release_id')::uuid;
 IF current_user<>'postgres' OR NOT(current_database()='postgres' AND EXISTS(SELECT 1 FROM study.production_runtime WHERE singleton AND enabled AND project_ref='lijmhbstgdinsukovyfl'))
 THEN
  IF current_database() NOT LIKE 'study_scratch_%' OR EXISTS(SELECT 1 FROM study.production_runtime WHERE enabled)
  THEN RAISE EXCEPTION 'TRANSCRIPTION_EXACT_TARGET_REQUIRED';END IF;
 END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 IF current_database()='postgres' AND (p->>'expected_catalog_seq' IS NULL OR (SELECT committed_seq FROM study.catalog_clock WHERE singleton)<>(p->>'expected_catalog_seq')::bigint)
 THEN RAISE EXCEPTION 'TRANSCRIPTION_CATALOG_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM study.subjects WHERE id=sid OR slug='perito-criminal-fisica-quimica-provas')
 OR EXISTS(SELECT 1 FROM study.editorial_batches WHERE id=bid)
 THEN RAISE EXCEPTION 'TRANSCRIPTION_ALREADY_PRESENT_INSPECT_RECEIPT';END IF;
 IF jsonb_array_length(p->'rows')<>182 THEN RAISE EXCEPTION 'TRANSCRIPTION_EXPECTED_182';END IF;
 -- Lock and validate every original before any publication. No changed draft is accepted.
 FOR q IN SELECT value FROM jsonb_array_elements(p->'rows') LOOP
  SELECT * INTO STRICT draft FROM study.content_revisions WHERE id=(q->>'draft_revision_id')::uuid FOR SHARE;
  IF study.content_review_hash(draft.id)<>q->>'draft_review_hash'
   OR draft.item_id<>(q->>'item_id')::uuid OR draft.status<>'draft'
   OR draft.generation_metadata#>>'{workflow,status}' IS DISTINCT FROM 'ready_for_editorial_review'
   OR draft.generation_metadata#>'{workflow,holds}' IS DISTINCT FROM '[]'::jsonb
   OR EXISTS(SELECT 1 FROM study.library_bindings WHERE item_id=draft.item_id AND valid_to_seq IS NULL)
  THEN RAISE EXCEPTION 'TRANSCRIPTION_DRAFT_CHANGED';END IF;
 END LOOP;
 INSERT INTO study.subjects(id,slug,title,kind,context) VALUES(sid,'perito-criminal-fisica-quimica-provas',p->>'title','concurso',
 jsonb_build_object('display_title',p->>'title','published_scope','reviewed-past-exam-questions','provenance_notice','Provas anteriores da PCPE e PF; resoluções didáticas revisadas. Não é um simulado completo nem material oficial da PCDF.','source_exams',jsonb_build_array('pcpe-2016-fisica','pcpe-2016-quimica','pf-2025-fisica'),'reviewed_questions',182,'figure_reader_minimum_build',25));
 INSERT INTO study.editorial_keys(id,secret_hash,label,subject_ids,capabilities,expires_at,revoked_at)
 VALUES((p->>'key_id')::uuid,encode(sha256(convert_to(p->>'batch_id','UTF8')),'hex'),'Revoked, offline transcription publication record',ARRAY[sid],'{}',now(),now());
 INSERT INTO study.editorial_batches(id,key_id,subject_id,idempotency_key,manifest,manifest_hash)
 VALUES(bid,(p->>'key_id')::uuid,sid,'transcription-publication-182-20261103',p,study.hash_json(p));
 INSERT INTO study.editorial_receipts(batch_id,batch_version,packet_hash,provider,model,policy_version,mode,decision,results,expires_at)
 VALUES(bid,1,study.hash_json(p),'sealed-transcription-review-replay','existing-claude-and-direct-independent-reviews','transcription-review-replay-v1','semantic','pass',
 jsonb_build_object('fresh_provider_calls',0,'review_origin','Existing hash-bound source, key, solution and topic reviews; not a fresh API validation','approved_questions',182,'input_sha256',p->'input_sha256'),now()+interval '24 hours') RETURNING id INTO er;
 UPDATE study.editorial_batches SET receipt_id=er,status='validated' WHERE id=bid;
 INSERT INTO study.taxonomy_releases(id,revision_no,title) VALUES(tax,1900000001,'Perícia Criminal — tópicos das provas anteriores revisadas');
 FOR category IN SELECT value FROM jsonb_array_elements(p->'categories') LOOP
  INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES(tax,(category->>'id')::uuid,NULL,category->>'slug',category->>'title',0);
 END LOOP;
 PERFORM study.publish_taxonomy_release(tax);
 FOR t IN SELECT value FROM jsonb_array_elements(p->'topics') LOOP
  INSERT INTO study.topics(id,slug) VALUES((t->>'topic_id')::uuid,'perito-'||(t->>'topic_id'));
  INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context)
  VALUES((t->>'revision_id')::uuid,(t->>'topic_id')::uuid,1,t->>'title',(SELECT string_agg(x,E'\n') FROM jsonb_array_elements_text(t->'scope') x),
   (SELECT jsonb_agg(jsonb_build_object('key',x,'description',t->>'title')) FROM jsonb_array_elements_text(t->'objective_keys') x),'[]','concurso: provas anteriores','[]');
  PERFORM study.publish_topic_revision((t->>'revision_id')::uuid);
  PERFORM study.classify_topic(tax,(t->>'category_id')::uuid,(t->>'revision_id')::uuid,'Mapeamento preservado de classificação nativa Jev ou curadoria direta independente, conforme evidência por questão');
 END LOOP;
 INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES(rid,sid,1,p->>'title');
 FOR n IN SELECT value FROM jsonb_array_elements(p->'nodes') LOOP
  INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
  VALUES(rid,(n->>'id')::uuid,(n->>'parent_id')::uuid,n->>'title',(n->>'position')::int,(n->>'topic_revision_id')::uuid);
 END LOOP;
 PERFORM study.publish_curriculum_release(rid);
 -- Publish only the three existing source revisions referenced by selected questions.
 FOR v IN SELECT DISTINCT cs.source_revision_id FROM study.content_sources cs JOIN jsonb_array_elements(p->'rows') source_row(value) ON cs.content_revision_id=(source_row.value->>'draft_revision_id')::uuid LOOP
  PERFORM study.publish_source_revision(v);
 END LOOP;
 FOR q IN SELECT value FROM jsonb_array_elements(p->'rows') LOOP
  SELECT * INTO STRICT draft FROM study.content_revisions WHERE id=(q->>'draft_revision_id')::uuid;
  INSERT INTO study.question_families(id,label,rationale) VALUES((q->>'family_id')::uuid,q->>'exam_id'||' · questão '||(q->>'number'),'Ocorrência oficial original; família individual, sem variações geradas');
  INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES(draft.item_id,sid);
  INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
  SELECT (q->>'revision_id')::uuid,draft.item_id,'question',max(revision_no)+1,q->'payload',(q->>'family_id')::uuid,'Transcrição oficial com resolução didática revisada',
   jsonb_build_object('transcription_draft_revision_id',draft.id,'provenance',draft.generation_metadata,'learner_projection','transcription-learner-publication-v1','fresh_provider_calls',0)
   FROM study.content_revisions WHERE item_id=draft.item_id;
  FOR ref IN SELECT value FROM jsonb_array_elements(q->'refs') LOOP
   INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
   VALUES((q->>'revision_id')::uuid,(ref->>'revision_id')::uuid,'assesses',ARRAY(SELECT jsonb_array_elements_text(ref->'objective_keys')));
  END LOOP;
  INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
  VALUES((q->>'revision_id')::uuid,(q#>>'{refs,0,revision_id}')::uuid,'primary','{}');
  INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator)
   SELECT (q->>'revision_id')::uuid,source_revision_id,locator FROM study.content_sources WHERE content_revision_id=draft.id;
  INSERT INTO study.transcription_reviews(revision_id,draft_revision_id,batch_id,draft_review_hash,projection_sha256,evidence)
   VALUES((q->>'revision_id')::uuid,draft.id,bid,q->>'draft_review_hash',study.hash_json(q->'payload'),q->'evidence');
  v:=study.record_transcription_validation((q->>'revision_id')::uuid);
  PERFORM study.publish_content_revision((q->>'revision_id')::uuid,v,NULL,'transcription-app:'||(q->>'revision_id'));
  INSERT INTO study.editorial_publication_modes(revision_id,batch_id,mode,receipt_id) VALUES((q->>'revision_id')::uuid,bid,'semantic',er);
  PERFORM study.adopt_content(rid,(q->>'revision_id')::uuid,q->'placements','Questão de prova anterior revisada e com proveniência preservada',NULL);
 END LOOP;
 INSERT INTO study.subject_heads(subject_id,release_id) VALUES(sid,rid);
 PERFORM study.seed_adoption_epoch(rid);
 PERFORM study.finalize_adoption_release(rid);
 IF (SELECT count(*) FROM study.resolve_adoptions(rid))<>182 OR EXISTS(SELECT 1 FROM study.resolve_adoptions(rid) a JOIN study.content_revisions r ON r.id=a.revision_id WHERE r.status<>'published') THEN RAISE EXCEPTION 'TRANSCRIPTION_PUBLICATION_COUNT';END IF;
 seq:=study._advance_clock('transcription.reviewed.publish',rid);
 UPDATE study.editorial_batches SET status='published',result=jsonb_build_object('subject_id',sid,'release_id',rid,'questions',182,'catalog_seq',seq,'fresh_provider_calls',0) WHERE id=bid;
END $publish$;
SELECT jsonb_build_object('status','published_transaction','subject_id',doc->>'subject_id','release_id',doc->>'release_id','questions',182,'catalog_seq',(SELECT committed_seq FROM study.catalog_clock)) FROM transcription_package;
"""
    return header + body + ("COMMIT;\n" if commit else "ROLLBACK;\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--package", required=True)
    p.add_argument("--bindings", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--commit", action="store_true")
    p.add_argument("--expected-seq", type=int)
    a = p.parse_args()
    body = sql(a.package, a.bindings, a.commit, a.expected_seq)
    Path(a.out).write_text(body)
    print(
        json.dumps(
            {
                "bytes": len(body.encode()),
                "sha256": sha(body.encode()),
                "commit": a.commit,
            }
        )
    )
