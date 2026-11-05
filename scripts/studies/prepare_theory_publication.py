#!/usr/bin/env python3
"""Seal reviewed lessons and emit exact-target SQL. No connection or API calls."""
import argparse
import hashlib
import json
from pathlib import Path
import sqlite3
import uuid
import re

import theory_lessons as theory
import transcription_pilot as p

NAMESPACE = uuid.UUID("dca54119-48f2-53c4-9c8d-0d4b9c68374d")


def uid(key):
    return str(uuid.uuid5(NAMESPACE, key))


def lit(value):
    return "'" + str(value).replace("'", "''") + "'"


def learner_payload(lesson, packet):
    """Keep editorial audit detail in provenance and normative dates in law.

    The scientific text, formulas and worked examples are unchanged. Removing a
    nonlegal editorial note is a deterministic presentation projection, not a
    different AI-authored or silently corrected scientific lesson.
    """
    body = lesson["payload"]["body_markdown"]
    note = lesson["lesson"]["normative_note"]
    if packet["domain"] != "Legislação" and note.strip():
        block = "\n\n## Recorte e data de referência\n\n" + note
        assert body.count(block) == 1
        body = body.replace(block, "", 1)
    suffix = "Os exemplos são didáticos; as referências não tornam esta aula material oficial da PCDF."
    assert body.endswith(suffix + "\n")
    body = body[: -len(suffix + "\n")].rstrip() + "\n"

    # Spell comparisons as TeX operators, preserving mathematical meaning while
    # avoiding HTML-like `<R/2 ... >` across prose in downstream markup guards.
    def math(match):
        return match.group(0).replace("<", r" \lt ").replace(">", r" \gt ")

    body = re.sub(r"\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]", math, body)
    # Keep separate chemical symbols as separate TeX atoms. MathJax's bundled
    # parser rejects the two generic stoichiometric subscripts in one \mathrm.
    body = body.replace(r"\mathrm{M_mX_n}", r"\mathrm{M}_{m}\mathrm{X}_{n}")
    return {"summary": lesson["payload"]["summary"], "body_markdown": body}


def package(root, allow_partial=False):
    packets = json.loads((root / "topic-packets.json").read_text())
    preflight = json.loads(
        (
            root
            / (
                "preflight-extended.json"
                if (root / "preflight-extended.json").exists()
                else "preflight.json"
            )
        ).read_text()
    )
    publication = json.loads(
        (root.parent / "perito-publication-20261103/publication.json").read_text()
    )
    lessons = []
    sources = {}
    with sqlite3.connect(root / "budget.sqlite") as db:
        for packet in packets:
            file = root / "lessons" / (packet["topic_revision_id"] + ".json")
            if not file.exists():
                if allow_partial:
                    continue
                raise ValueError("ALL_60_REVIEWED_LESSONS_REQUIRED")
            lesson = json.loads(file.read_text())
            assert lesson["packet_sha256"] == p.digest(packet)
            theory.validate_lesson(lesson["lesson"], packet)
            final = lesson["versions"][-1]
            theory.validate_audit(final["audit"], packet)
            assert final["audit"]["decision"] == "pass"
            assert final["lesson_sha256"] == p.digest(lesson["lesson"])
            assert len(final["audit"]["independent_example_answers"]) == len(
                lesson["lesson"]["worked_examples"]
            )
            assert lesson["payload"] == {
                "summary": lesson["lesson"]["summary"],
                "body_markdown": theory.render(lesson["lesson"], packet),
            }
            payload = learner_payload(lesson, packet)
            receipt = lesson["final_review"]
            attempt = receipt["attempt_id"]
            row = db.execute(
                "SELECT a.state,a.request_hash,a.response_sha,r.raw,c.result_json,c.output_sha,c.policy_json FROM attempts a JOIN responses r ON r.attempt_id=a.id JOIN enrichment_cost_policies c ON c.attempt_id=a.id WHERE a.id=?",
                (attempt,),
            ).fetchone()
            assert row and row[0] == "valid_candidate"
            assert (
                row[1] == receipt["request_sha256"]
                and row[2] == receipt["response_sha256"]
            )
            assert hashlib.sha256(row[3]).hexdigest() == row[2]
            assert json.loads(row[4]) == final["audit"] and row[5] == p.digest(
                final["audit"]
            )
            task = json.loads((root / "tasks" / (attempt + ".packet.json")).read_text())
            assert (
                task["topic_packet"] == packet
                and task["input"]["lesson"] == lesson["lesson"]
            )
            assert (
                p.digest({k: v for k, v in task.items() if k != "packet_sha256"})
                == task["packet_sha256"]
                == receipt["packet_sha256"]
            )
            assert json.loads(row[6])["model"] == "claude-sonnet-5-5"
            # Confirm audited content directly against the saved provider bytes.
            native = json.loads(row[3])
            native_value = theory.flow.decode_model_envelope(
                theory.flow.native_text(native, "claude")
            )
            assert native_value == final["audit"]
            selected = []
            by_id = {s["id"]: s for s in packet["sources"]}
            for key in lesson["lesson"]["source_ids"]:
                source = by_id[key]
                record = {
                    "title": source["title"],
                    "url": source["url"],
                    "locator": source["locator"],
                    "editorial_factual_notes": source["editorial_factual_notes"],
                    "evidence_boundary": source["evidence_boundary"],
                }
                digest = p.digest(record)
                source_id = uid("source:" + key)
                revision_id = uid("source-revision:" + key + ":" + digest)
                sources[revision_id] = {
                    "id": source_id,
                    "revision_id": revision_id,
                    "key": "perito-theory-" + key,
                    "title": source["title"],
                    "url": source["url"],
                    "kind": (
                        "law"
                        if key
                        in [
                            "hediondos",
                            "hediondos2017",
                            "drogas",
                            "tortura",
                            "pce",
                            "sinabdecree",
                            "disarmcompiled",
                            "disarm",
                            "stj",
                            "stfregime",
                            "stfprivileged",
                        ]
                        else "author_reference"
                    ),
                    "excerpt": "Registro bibliográfico e notas editoriais. Não é transcrição integral do livro.\n"
                    + json.dumps(record, ensure_ascii=False, sort_keys=True),
                    "locator": source["locator"],
                    "reference_date": packet["reference_date"],
                    "rights_notes": source["rights_or_reuse_status"],
                }
                selected.append(
                    {"source_revision_id": revision_id, "locator": source["locator"]}
                )
            item = uid("theory-item:" + packet["topic_revision_id"])
            revision = uid(
                "theory-revision:"
                + packet["topic_revision_id"]
                + ":"
                + p.digest(payload)
            )
            placements = [
                {"node_id": n["id"], "purpose": "theory"}
                for n in preflight["nodes"]
                if n["topic_revision_id"] == packet["topic_revision_id"]
            ]
            assert placements
            lessons.append(
                {
                    "item_id": item,
                    "revision_id": revision,
                    "payload": payload,
                    "topic_revision_id": packet["topic_revision_id"],
                    "objective_keys": packet["objective_keys"],
                    "title": packet["title"],
                    "sources": selected,
                    "placements": placements,
                    "packet_sha256": lesson["packet_sha256"],
                    "review": final["audit"],
                    "final_review": receipt,
                    "requirement_ids": [r["id"] for r in packet["requirements"]],
                    "generation_metadata": {
                        "workflow": "original-portuguese-theory-v1",
                        "model": receipt["model"],
                        "topic_packet_sha256": lesson["packet_sha256"],
                        "linked_questions": packet["question_links"],
                        "lesson_sha256": p.digest(lesson["lesson"]),
                        "draft_and_review_history": lesson["versions"],
                        "source_strategy": "Original explanations and examples; bibliographic references and curated factual briefs; no OpenStax ingestion.",
                        "reference_date": packet["reference_date"],
                        "ai_generated": True,
                        "presentation_projection": "perito-theory-reader-v3: nonlegal editorial notes retained in provenance; comparison/stoichiometric TeX normalized; science/examples unchanged",
                        "original_render_payload_sha256": p.digest(lesson["payload"]),
                    },
                }
            )
    if not allow_partial:
        assert len(lessons) == 60
        assert {
            q["published_revision_id"]
            for x in lessons
            for q in x["generation_metadata"]["linked_questions"]
        } == {q["revision_id"] for q in publication["rows"]}
    return {
        "format": "perito-reviewed-theory-publication-v1",
        "subject_id": publication["subject_id"],
        "expected_release_id": preflight["head"],
        "release_id": uid("release:perito-theory-20261104"),
        "batch_id": uid("batch:perito-theory-20261104"),
        "key_id": uid("revoked-key:perito-theory-20261104"),
        "expected_catalog_seq": preflight["seq"],
        "expected_nodes": preflight["nodes"],
        "expected_adoptions": preflight["adoptions"],
        "lessons": lessons,
        "sources": list(sources.values()),
        "authority": json.loads((root / "authority.json").read_text()),
        "partial_rehearsal_only": allow_partial,
    }


def sql(package, commit=False):
    if commit and (package["partial_rehearsal_only"] or len(package["lessons"]) != 60):
        raise ValueError("PARTIAL_THEORY_PUBLICATION_FORBIDDEN")
    text = json.dumps(package, ensure_ascii=False, separators=(",", ":"))
    return (
        "\\set ON_ERROR_STOP on\nBEGIN;\nSET LOCAL lock_timeout='3s';\nSET LOCAL statement_timeout='120s';\nSET LOCAL standard_conforming_strings=on;\nCREATE TEMP TABLE theory_package(doc jsonb NOT NULL) ON COMMIT DROP;\nINSERT INTO theory_package VALUES("
        + lit(text)
        + "::jsonb);\n"
        + r"""
DO $publish$
DECLARE p jsonb;s jsonb;l jsonb;x jsonb;v uuid;er uuid;sid uuid;rid uuid;old uuid;bid uuid;seq bigint;n int;
BEGIN
 SELECT doc INTO p FROM theory_package;
 sid:=(p->>'subject_id')::uuid;rid:=(p->>'release_id')::uuid;old:=(p->>'expected_release_id')::uuid;bid:=(p->>'batch_id')::uuid;
 IF current_user<>'postgres' OR NOT(current_database()='postgres' AND EXISTS(SELECT 1 FROM study.production_runtime WHERE singleton AND enabled AND project_ref='lijmhbstgdinsukovyfl')) THEN
  IF current_database() NOT LIKE 'study_scratch_%' OR EXISTS(SELECT 1 FROM study.production_runtime WHERE enabled) THEN RAISE EXCEPTION 'THEORY_EXACT_TARGET_REQUIRED';END IF;
 END IF;
 IF current_database()='postgres' AND ((p->>'partial_rehearsal_only')::boolean OR jsonb_array_length(p->'lessons')<>60) THEN RAISE EXCEPTION 'THEORY_FULL_PUBLICATION_REQUIRED';END IF;
 PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;
 IF current_database()='postgres' AND (SELECT committed_seq FROM study.catalog_clock)<>(p->>'expected_catalog_seq')::bigint THEN RAISE EXCEPTION 'THEORY_CATALOG_CHANGED';END IF;
 IF NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id=sid AND release_id=old) THEN RAISE EXCEPTION 'THEORY_SUBJECT_HEAD_CHANGED';END IF;
 IF EXISTS(SELECT 1 FROM study.curriculum_releases WHERE id=rid) OR EXISTS(SELECT 1 FROM study.editorial_batches WHERE id=bid) THEN RAISE EXCEPTION 'THEORY_ALREADY_PRESENT_INSPECT_RECEIPT';END IF;
 IF (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.position,c.id) FROM study.curriculum_nodes c WHERE release_id=old) IS DISTINCT FROM p->'expected_nodes' THEN RAISE EXCEPTION 'THEORY_CURRICULUM_CHANGED';END IF;
 IF (SELECT jsonb_agg(jsonb_build_object('item_id',a.item_id,'revision_id',a.revision_id,'payload_hash',r.payload_hash,'kind',r.kind) ORDER BY a.item_id) FROM study.resolve_adoptions(old) a JOIN study.content_revisions r ON r.id=a.revision_id) IS DISTINCT FROM p->'expected_adoptions' THEN RAISE EXCEPTION 'THEORY_QUESTION_INVENTORY_CHANGED';END IF;
 INSERT INTO study.editorial_keys(id,secret_hash,label,subject_ids,capabilities,expires_at,revoked_at)
 VALUES((p->>'key_id')::uuid,encode(sha256(convert_to(p->>'batch_id','UTF8')),'hex'),'Revoked offline Portuguese theory publication record',ARRAY[sid],'{}',now(),now());
 INSERT INTO study.editorial_batches(id,key_id,subject_id,idempotency_key,manifest,manifest_hash)
 VALUES(bid,(p->>'key_id')::uuid,sid,'perito-theory-60-20261104',p,study.hash_json(p));
 INSERT INTO study.editorial_receipts(batch_id,batch_version,packet_hash,provider,model,policy_version,mode,decision,results,expires_at)
 VALUES(bid,1,study.hash_json(p),'anthropic-theory-review-replay','claude-sonnet-5-5','portuguese-theory-review-v1','semantic','pass',
 jsonb_build_object('reviewed_lessons',jsonb_array_length(p->'lessons'),'review_origin','Separate Claude API calls; native responses and hashes sealed in campaign journal','review_response_hashes',(SELECT jsonb_agg(q#>>'{final_review,response_sha256}') FROM jsonb_array_elements(p->'lessons') q)),now()+interval '24 hours') RETURNING id INTO er;
 UPDATE study.editorial_batches SET receipt_id=er,status='validated' WHERE id=bid;
 FOR s IN SELECT value FROM jsonb_array_elements(p->'sources') LOOP
  IF NOT EXISTS(SELECT 1 FROM study.sources WHERE id=(s->>'id')::uuid) THEN
   INSERT INTO study.sources(id,source_key,title,url,kind) VALUES((s->>'id')::uuid,s->>'key',s->>'title',s->>'url',s->>'kind');
  ELSIF NOT EXISTS(SELECT 1 FROM study.sources WHERE id=(s->>'id')::uuid AND source_key=s->>'key' AND title=s->>'title' AND url=s->>'url' AND kind=s->>'kind') THEN RAISE EXCEPTION 'THEORY_SOURCE_IDENTITY_CONFLICT';END IF;
  INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,checksum_kind,locator,reference_date,excerpt,rights_notes)
  SELECT (s->>'revision_id')::uuid,(s->>'id')::uuid,coalesce(max(revision_no),0)+1,encode(sha256(convert_to(s->>'excerpt','UTF8')),'hex'),'excerpt_utf8_sha256',s->>'locator',(s->>'reference_date')::date,s->>'excerpt',s->>'rights_notes' FROM study.source_revisions WHERE source_id=(s->>'id')::uuid;
  PERFORM study.publish_source_revision((s->>'revision_id')::uuid);
 END LOOP;
 INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title,source_revision_id)
 SELECT rid,sid,revision_no+1,title,source_revision_id FROM study.curriculum_releases WHERE id=old;
 INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id)
 SELECT rid,id,parent_id,title,position,topic_revision_id FROM study.curriculum_nodes WHERE release_id=old;
 INSERT INTO study.curriculum_prerequisites(release_id,node_id,required_node_id,rationale)
 SELECT rid,node_id,required_node_id,rationale FROM study.curriculum_prerequisites WHERE release_id=old;
 PERFORM study.publish_curriculum_release(rid);
 PERFORM study.initialize_adoption_release(rid,old);
 FOR l IN SELECT value FROM jsonb_array_elements(p->'lessons') LOOP
  INSERT INTO study.content_items(id,kind,origin,source_identity) VALUES((l->>'item_id')::uuid,'theory','ai_generated','perito-original-portuguese-theory:'||(l->>'topic_revision_id'));
  INSERT INTO study.editorial_item_owners(item_id,subject_id) VALUES((l->>'item_id')::uuid,sid);
  INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata)
  VALUES((l->>'revision_id')::uuid,(l->>'item_id')::uuid,'theory',1,l->'payload',NULL,'NoFluxo · aula original em português revisada por Claude',l->'generation_metadata');
  INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys)
  VALUES((l->>'revision_id')::uuid,(l->>'topic_revision_id')::uuid,'teaches',ARRAY(SELECT jsonb_array_elements_text(l->'objective_keys')));
  FOR x IN SELECT value FROM jsonb_array_elements(l->'sources') LOOP
   INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES((l->>'revision_id')::uuid,(x->>'source_revision_id')::uuid,x->>'locator');
  END LOOP;
  INSERT INTO study.theory_reviews(revision_id,batch_id,topic_revision_id,payload_sha256,packet_sha256,native_response_sha256,native_request_sha256,model,review,provenance)
  VALUES((l->>'revision_id')::uuid,bid,(l->>'topic_revision_id')::uuid,study.hash_json(l->'payload'),l->>'packet_sha256',l#>>'{final_review,response_sha256}',l#>>'{final_review,request_sha256}',l#>>'{final_review,model}',l->'review',jsonb_build_object('final_review',l->'final_review','requirement_ids',l->'requirement_ids'));
  v:=study.record_theory_validation((l->>'revision_id')::uuid);
  PERFORM study.publish_content_revision((l->>'revision_id')::uuid,v,NULL,'perito-theory:'||(l->>'revision_id'));
  INSERT INTO study.editorial_publication_modes(revision_id,batch_id,mode,receipt_id) VALUES((l->>'revision_id')::uuid,bid,'semantic',er);
  PERFORM study.adopt_content(rid,(l->>'revision_id')::uuid,l->'placements','Aula original em português com exemplos, fontes e revisão independente por Claude',NULL);
 END LOOP;
 PERFORM study.finalize_adoption_release(rid);
 SELECT count(*) INTO n FROM study.resolve_adoptions(rid) a JOIN study.content_revisions c ON c.id=a.revision_id WHERE c.kind='theory';
 IF n<>jsonb_array_length(p->'lessons') OR (SELECT count(*) FROM study.resolve_adoptions(rid))<>182+n THEN RAISE EXCEPTION 'THEORY_ADOPTION_COUNT';END IF;
 IF EXISTS(SELECT 1 FROM study.resolve_adoptions(old) a FULL JOIN study.resolve_adoptions(rid) b USING(item_id) JOIN study.content_revisions c ON c.id=coalesce(a.revision_id,b.revision_id) WHERE c.kind='question' AND (a.revision_id IS DISTINCT FROM b.revision_id OR a.placements IS DISTINCT FROM b.placements)) THEN RAISE EXCEPTION 'THEORY_QUESTIONS_CHANGED';END IF;
 UPDATE study.subject_heads SET release_id=rid WHERE subject_id=sid AND release_id=old;
 IF NOT FOUND THEN RAISE EXCEPTION 'THEORY_HEAD_CAS_FAILED';END IF;
 seq:=study._advance_clock('theory.reviewed.publish',rid);
 UPDATE study.editorial_batches SET status='published',result=jsonb_build_object('subject_id',sid,'release_id',rid,'theories',n,'questions',182,'catalog_seq',seq) WHERE id=bid;
END $publish$;
SELECT jsonb_build_object('status','theory_publication_transaction','subject_id',doc->>'subject_id','release_id',doc->>'release_id','theories',jsonb_array_length(doc->'lessons'),'questions',182,'catalog_seq',(SELECT committed_seq FROM study.catalog_clock)) FROM theory_package;
"""
        + ("COMMIT;\n" if commit else "ROLLBACK;\n")
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", required=True, type=Path)
    parser.add_argument("--allow-partial-rehearsal", action="store_true")
    args = parser.parse_args()
    bundle = package(args.root, args.allow_partial_rehearsal)
    label = "partial-rehearsal" if args.allow_partial_rehearsal else "publication"
    (args.root / (label + ".json")).write_text(
        json.dumps(bundle, ensure_ascii=False, indent=2) + "\n"
    )
    (args.root / (label + ".psql")).write_text(sql(bundle, False))
    if not args.allow_partial_rehearsal:
        (args.root / "publish.psql").write_text(sql(bundle, True))
    print(
        json.dumps(
            {
                "lessons": len(bundle["lessons"]),
                "source_revisions": len(bundle["sources"]),
                "bundle_sha256": p.digest(bundle),
            }
        )
    )
