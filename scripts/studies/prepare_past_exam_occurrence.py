"""Build a source-backed corpus from published transcriptions. No API calls.

Emits a ROLLBACK rehearsal by default; --commit changes only the final SQL word.
Execution/production authorization is separate. Repeated imports reuse immutable
identities. Corpus membership is release-specific and relationship is explicit.
"""

import argparse
from pathlib import Path
import uuid


def sql(
    subject, release, expected_questions, relation="related_concurso", commit=False
):
    subject, release = str(uuid.UUID(subject)), str(uuid.UUID(release))
    if relation not in {"same_concurso", "related_concurso"}:
        raise ValueError("EXPLICIT_CONCURSO_RELATION_REQUIRED")
    if type(expected_questions) is not int or expected_questions < 1:
        raise ValueError("EXACT_EXPECTED_QUESTION_COUNT_REQUIRED")
    return f"""BEGIN;
SET LOCAL statement_timeout='30s';SET LOCAL lock_timeout='3s';
SELECT committed_seq FROM study.catalog_clock WHERE singleton FOR UPDATE;
DO $$ BEGIN IF NOT EXISTS(SELECT 1 FROM study.subject_heads WHERE subject_id='{subject}' AND release_id='{release}')
 THEN RAISE EXCEPTION 'PAST_EXAM_HEAD_CHANGED'; END IF; END $$;
CREATE TEMP TABLE historical_intake ON COMMIT DROP AS
 SELECT r.id revision_id,r.item_id,r.payload_hash,
  r.generation_metadata#>'{{provenance,occurrence}}' occurrence,
  sr.id source_revision_id,cs.locator,s.title,
  md5('past-exam-paper-v1:'||(r.generation_metadata#>>'{{provenance,occurrence,exam_id}}'))::uuid paper_id,
  md5('past-exam-question-v1:'||r.item_id::text)::uuid question_id
 FROM study.resolve_adoptions('{release}') a JOIN study.content_revisions r ON r.id=a.revision_id
 JOIN study.content_sources cs ON cs.content_revision_id=r.id JOIN study.source_revisions sr ON sr.id=cs.source_revision_id
 JOIN study.sources s ON s.id=sr.source_id AND s.kind='official_exam'
 WHERE r.kind='question' AND r.status='published' AND r.generation_metadata->>'transcription_draft_revision_id' IS NOT NULL;
DO $$ BEGIN IF (SELECT count(*) FROM historical_intake)<>{expected_questions}
 OR EXISTS(SELECT 1 FROM historical_intake WHERE occurrence->>'exam_id' IS NULL OR occurrence->>'question_id' IS NULL
  OR (occurrence->>'printed_number')::int<1 OR occurrence#>>'{{identity,edition}}' !~ '^\\d{{4}}$')
 THEN RAISE EXCEPTION 'PAST_EXAM_SOURCE_INVENTORY_CHANGED'; END IF; END $$;
INSERT INTO study.past_exam_papers(id,exam_key,title,organization,specialty,year,board,source_revision_id)
 SELECT DISTINCT paper_id,occurrence->>'exam_id',title,occurrence#>>'{{identity,institution}}',
 occurrence#>>'{{identity,area}}',(occurrence#>>'{{identity,edition}}')::int,occurrence#>>'{{identity,board}}',source_revision_id
 FROM historical_intake ON CONFLICT DO NOTHING;
INSERT INTO study.past_exam_questions(id,paper_id,question_key,printed_number,content_item_id,source_revision_id,locator)
 SELECT question_id,paper_id,occurrence->>'question_id',(occurrence->>'printed_number')::int,item_id,source_revision_id,locator
 FROM historical_intake ON CONFLICT DO NOTHING;
INSERT INTO study.past_exam_topic_mappings(question_id,topic_revision_id,content_revision_id,evidence_sha256)
 SELECT i.question_id,a.topic_revision_id,i.revision_id,study.hash_json(jsonb_build_object('revision_id',i.revision_id,'payload_hash',i.payload_hash,'topic_revision_id',a.topic_revision_id))
 FROM historical_intake i JOIN study.content_alignments a ON a.content_revision_id=i.revision_id AND a.role='assesses'
 ON CONFLICT DO NOTHING;
INSERT INTO study.concurso_exam_corpora(release_id,paper_id,relation,coverage,coverage_note)
 SELECT DISTINCT '{release}'::uuid,paper_id,'{relation}','partial',
 'Amostra de questões específicas transcritas e revisadas; cobertura parcial da prova. Somente as questões mapeadas entram nos percentuais.'
 FROM historical_intake ON CONFLICT DO NOTHING;
DO $$ BEGIN IF (SELECT count(DISTINCT q.id) FROM study.past_exam_questions q JOIN historical_intake i ON i.question_id=q.id
 JOIN study.past_exam_topic_mappings m ON m.question_id=q.id)<>{expected_questions}
 OR EXISTS(SELECT 1 FROM historical_intake i JOIN study.concurso_exam_corpora co ON co.release_id='{release}' AND co.paper_id=i.paper_id WHERE co.relation<>'{relation}')
 OR EXISTS(SELECT 1 FROM historical_intake i LEFT JOIN study.past_exam_papers p ON p.id=i.paper_id
  LEFT JOIN study.past_exam_questions q ON q.id=i.question_id
  WHERE p.id IS NULL OR p.exam_key IS DISTINCT FROM i.occurrence->>'exam_id' OR p.source_revision_id IS DISTINCT FROM i.source_revision_id
  OR q.id IS NULL OR q.paper_id IS DISTINCT FROM i.paper_id OR q.content_item_id IS DISTINCT FROM i.item_id
  OR q.printed_number IS DISTINCT FROM (i.occurrence->>'printed_number')::int OR q.locator IS DISTINCT FROM i.locator
  OR q.source_revision_id IS DISTINCT FROM i.source_revision_id OR q.annulled)
 OR EXISTS(SELECT 1 FROM historical_intake i JOIN study.content_alignments a ON a.content_revision_id=i.revision_id AND a.role='assesses'
  WHERE NOT EXISTS(SELECT 1 FROM study.past_exam_topic_mappings m WHERE m.question_id=i.question_id AND m.topic_revision_id=a.topic_revision_id
   AND m.content_revision_id=i.revision_id AND m.evidence_sha256=study.hash_json(jsonb_build_object('revision_id',i.revision_id,'payload_hash',i.payload_hash,'topic_revision_id',a.topic_revision_id))))
 THEN RAISE EXCEPTION 'PAST_EXAM_IMPORT_BINDING_MISMATCH'; END IF; END $$;
SELECT jsonb_build_object('questions',(SELECT count(*) FROM historical_intake),
 'papers',(SELECT count(DISTINCT paper_id) FROM historical_intake),'release_id','{release}','relation','{relation}');
{'COMMIT' if commit else 'ROLLBACK'};
"""


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--subject", required=True)
    p.add_argument("--release", required=True)
    p.add_argument("--expected-questions", type=int, required=True)
    p.add_argument(
        "--relation", choices=["same_concurso", "related_concurso"], required=True
    )
    p.add_argument("--output", type=Path, required=True)
    p.add_argument("--commit", action="store_true")
    a = p.parse_args()
    a.output.write_text(
        sql(a.subject, a.release, a.expected_questions, a.relation, a.commit)
    )
