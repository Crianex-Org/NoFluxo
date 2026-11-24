#!/usr/bin/env python3
"""Export editorial retrieval inputs from the exact guarded local study database.

READ ONLY. This corpus contains question explanations/answers and is for editorial
benchmarks only. It is not a student delivery API or a spoiler-safe export.
No provider, remote database, schema override or source-URL enrichment is supported.
"""
import argparse
import hashlib
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

from load_fixtures import BANK_KEY, CONTAINER, guard_container

PROJECTION_VERSION = "editorial-v1"
DEFAULT_OUTPUT = Path("/private/tmp/nofluxo-retrieval/corpus.json")
QUERY = r"""
BEGIN READ ONLY;
SET LOCAL statement_timeout = '30s';
WITH RECURSIVE
clock AS (SELECT committed_seq AS seq FROM study.catalog_clock WHERE singleton),
paths AS (
 SELECT n.release_id,n.id,ARRAY[n.title]::text[] AS path FROM study.taxonomy_nodes n
 JOIN study.taxonomy_releases tr ON tr.id=n.release_id
 WHERE tr.status='published' AND n.parent_id IS NULL
 UNION ALL
 SELECT n.release_id,n.id,p.path||n.title FROM study.taxonomy_nodes n
 JOIN paths p ON n.release_id=p.release_id AND n.parent_id=p.id
),
heads AS (
 SELECT r.*,i.origin FROM study.library_bindings b
 JOIN study.content_revisions r ON r.id=b.revision_id
 JOIN study.content_items i ON i.id=r.item_id
 WHERE b.valid_to_seq IS NULL AND r.status='published'
),
topics AS (
 SELECT DISTINCT ON (r.topic_id) r.*,t.slug,t.aliases
 FROM study.topic_revisions r JOIN study.topics t ON t.id=r.topic_id
 WHERE r.status='published' ORDER BY r.topic_id,r.revision_no DESC
)
SELECT jsonb_build_object(
 'schema_version',1,'catalog_seq',(SELECT seq FROM clock),
 'scope','study','current_question_count',(SELECT count(*) FROM heads WHERE kind='question'),
 'current_theory_count',(SELECT count(*) FROM heads WHERE kind='theory'),
 'published_topic_count',(SELECT count(*) FROM topics),
 'invalid_current_binding',EXISTS(SELECT 1 FROM study.library_bindings b JOIN study.content_revisions r ON r.id=b.revision_id WHERE b.valid_to_seq IS NULL AND r.status<>'published'),
 'topics',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'topic_key',t.slug,'revision_id',t.id,'status',t.status,'title',t.title,'aliases',t.aliases,
   'scope',t.scope,'objectives',t.objectives,'exclusions',t.exclusions,
   'taxonomy_paths',coalesce((SELECT jsonb_agg(x.path ORDER BY x.path) FROM (
     SELECT DISTINCT p.path FROM study.topic_classifications c JOIN paths p ON p.release_id=c.taxonomy_release_id AND p.id=c.category_id
     WHERE c.topic_revision_id=t.id AND c.valid_to_seq IS NULL) x),'[]'::jsonb),
   'subject_keys',coalesce((SELECT jsonb_agg(x.slug ORDER BY x.slug) FROM (
     SELECT DISTINCT s.slug FROM study.curriculum_nodes n JOIN study.curriculum_releases cr ON cr.id=n.release_id
     JOIN study.subjects s ON s.id=cr.subject_id WHERE n.topic_revision_id=t.id AND cr.status='published') x),'[]'::jsonb)
 ) ORDER BY t.slug) FROM topics t),'[]'::jsonb),
 'contents',coalesce((SELECT jsonb_agg(jsonb_build_object(
   'revision_id',h.id,'item_id',h.item_id,'status',h.status,'kind',h.kind,
   'fixture_bank',h.generation_metadata->>'fixture_bank','fixture_key',h.generation_metadata->>'fixture_key',
   'topic_key',t.slug,'topic_revision_id',t.id,
   'title',h.payload->>'title','stem',h.payload->>'stem','summary',h.payload->>'summary','explanation',h.payload->>'explanation',
   'objectives',coalesce((SELECT jsonb_agg(e->>'description' ORDER BY e->>'key') FROM jsonb_array_elements(t.objectives) e WHERE e->>'key'=ANY(a.objective_keys)),'[]'::jsonb),
   'subject_keys',coalesce((SELECT jsonb_agg(x.slug ORDER BY x.slug) FROM (
     SELECT DISTINCT s.slug FROM study.adoptions ad JOIN study.subjects s ON s.id=ad.subject_id
     JOIN study.curriculum_releases cr ON cr.id=ad.curriculum_release_id
     WHERE ad.revision_id=h.id AND ad.valid_to_seq IS NULL AND cr.status='published') x),'[]'::jsonb)
 ) ORDER BY t.slug,h.kind,h.generation_metadata->>'fixture_key') FROM heads h
 JOIN study.content_alignments a ON a.content_revision_id=h.id AND a.role=CASE WHEN h.kind='question' THEN 'primary' ELSE 'teaches' END
 JOIN topics t ON t.id=a.topic_revision_id AND t.status='published'),'[]'::jsonb)
);
ROLLBACK;
"""


def read_rows():
    guard_container()
    result = subprocess.run(
        [
            "docker",
            "exec",
            "-i",
            CONTAINER,
            "psql",
            "-X",
            "-qAt",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            "postgres",
            "-d",
            "postgres",
        ],
        input=QUERY,
        text=True,
        capture_output=True,
        timeout=45,
        check=True,
    )
    return json.loads(result.stdout)


def require_text(value, label):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Missing or invalid " + label)
    return value.strip()


def strings(values, label):
    if not isinstance(values, list) or any(
        not isinstance(v, str) or not v.strip() for v in values
    ):
        raise ValueError("Invalid " + label)
    return values


def document(doc_id, kind, topic_key, subjects, text, revision_id):
    return {
        "id": doc_id,
        "kind": kind,
        "topic_key": topic_key,
        "subject_keys": sorted(set(strings(subjects, "subject keys"))),
        "text": require_text(text, "projection text"),
        "revision_id": require_text(revision_id, "revision ID"),
        "projection_hash": hashlib.sha256(text.encode("utf-8")).hexdigest(),
    }


def project(rows):
    if rows.get("schema_version") != 1 or rows.get("scope") != "study":
        raise ValueError(
            "Only the fixed study schema and expected query contract are supported"
        )
    if rows.get("invalid_current_binding"):
        raise ValueError("Unpublished revision present in a current binding")
    expected = {
        "current_question_count": 100,
        "current_theory_count": 5,
        "published_topic_count": 5,
    }
    if any(rows.get(k) != n for k, n in expected.items()):
        raise ValueError(
            "Exporter requires exactly the five-topic, 100-question, five-theory published starter bank"
        )
    seq = rows.get("catalog_seq")
    if isinstance(seq, bool) or not isinstance(seq, int) or seq < 1:
        raise ValueError("Invalid committed catalogue sequence")
    docs = []
    topic_revisions = {}
    for t in rows["topics"]:
        if t.get("status") != "published":
            raise ValueError("Unpublished topic refused")
        key = require_text(t["topic_key"], "topic key")
        revision = require_text(t["revision_id"], "topic revision")
        if key in topic_revisions:
            raise ValueError("Duplicate canonical topic projection")
        topic_revisions[key] = revision
        objectives = [
            require_text(o["description"], "objective") for o in t["objectives"]
        ]
        paths = [" > ".join(strings(p, "taxonomy path")) for p in t["taxonomy_paths"]]
        text = "\n".join(
            [
                "Tópico: " + require_text(t["title"], "topic title"),
                "Aliases: " + "; ".join(strings(t["aliases"], "topic aliases")),
                "Escopo: " + require_text(t["scope"], "topic scope"),
                "Objetivos: " + "; ".join(objectives),
                "Exclusões: " + "; ".join(strings(t["exclusions"], "topic exclusions")),
                "Árvore: " + " | ".join(paths),
            ]
        )
        docs.append(
            document("topic:" + key, "topic", key, t["subject_keys"], text, revision)
        )
    for c in rows["contents"]:
        if c.get("status") != "published" or c.get("fixture_bank") != BANK_KEY:
            raise ValueError("Unpublished or foreign-bank content refused")
        key = require_text(c["topic_key"], "aligned topic key")
        if topic_revisions.get(key) != c["topic_revision_id"]:
            raise ValueError(
                "Content alignment does not resolve to the exported exact published topic revision"
            )
        objective_text = "; ".join(strings(c["objectives"], "aligned objectives"))
        if not objective_text:
            raise ValueError("Empty objective projection refused")
        if c["kind"] == "question":
            fixture_key = require_text(c["fixture_key"], "question fixture key")
            doc_id = "question:" + key + ":" + fixture_key
            text = "\n".join(
                [
                    "Questão: " + require_text(c["stem"], "question stem"),
                    "Objetivo: " + objective_text,
                    "Solução: "
                    + require_text(c["explanation"], "editorial explanation"),
                ]
            )
        elif c["kind"] == "theory":
            doc_id = "theory:" + key
            text = "\n".join(
                [
                    "Teoria: " + require_text(c["title"], "theory title"),
                    "Resumo: " + require_text(c["summary"], "theory summary"),
                    "Objetivos: " + objective_text,
                ]
            )
        else:
            raise ValueError("Unsupported content kind")
        docs.append(
            document(doc_id, c["kind"], key, c["subject_keys"], text, c["revision_id"])
        )
    counts = Counter(d["kind"] for d in docs)
    if (
        counts != {"topic": 5, "theory": 5, "question": 100}
        or len({d["id"] for d in docs}) != 110
    ):
        raise ValueError(
            "Projected documents are duplicated, missing or outside the expected starter corpus"
        )
    docs.sort(key=lambda d: d["id"])
    return {
        "schema_version": 1,
        "projection_version": PROJECTION_VERSION,
        "catalog_seq": seq,
        "documents": docs,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="Output JSON file; '-' emits the corpus to stdout",
    )
    args = parser.parse_args()
    corpus = project(read_rows())
    serialized = json.dumps(corpus, ensure_ascii=False, indent=2) + "\n"
    if str(args.output) == "-":
        sys.stdout.write(serialized)
    else:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(serialized, encoding="utf-8")
        print(
            json.dumps(
                {
                    "output": str(args.output),
                    "documents": len(corpus["documents"]),
                    "catalog_seq": corpus["catalog_seq"],
                    "projection_version": PROJECTION_VERSION,
                    "contains_editorial_answers": True,
                },
                ensure_ascii=False,
            )
        )


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        KeyError,
        TypeError,
        OSError,
        subprocess.SubprocessError,
    ) as exc:
        print("Retrieval export refused or failed: " + str(exc), file=sys.stderr)
        sys.exit(1)
