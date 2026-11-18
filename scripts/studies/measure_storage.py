#!/usr/bin/env python3
"""Physical storage measurements on the dedicated local studies database only.

Inventory is read-only. --benchmark creates a NEW study_benchmark schema and
never changes study. Synthetic questions repeat fixture templates: this measures
representation/index overhead, not content diversity, semantic quality or SLA.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

PROJECT = "nofluxo-studies-local-20261012"
CONTAINER = "supabase_db_" + PROJECT
BENCH = "study_benchmark"
TABLES = [
    "content_items",
    "content_revisions",
    "question_families",
    "content_alignments",
    "content_sources",
    "library_bindings",
    "validation_receipts",
    "catalog_publications",
    "editorial_outbox",
    "adoptions",
    "adoption_placements",
]


def command(args, data=None):
    result = subprocess.run(args, input=data, text=True, capture_output=True)
    if result.returncode:
        raise RuntimeError(result.stderr.strip() or "Command failed")
    return result.stdout.strip()


def guard():
    allowed_sockets = (
        "unix:///Users/otaviomaya/.docker/run/docker.sock",
        "unix:///var/run/docker.sock",
    )
    host_override = os.environ.get("DOCKER_HOST", "")
    if host_override and host_override not in allowed_sockets:
        raise RuntimeError(
            "Refusing DOCKER_HOST outside the allowlisted local Unix sockets"
        )
    context = command(["docker", "context", "show"])
    endpoint = json.loads(command(["docker", "context", "inspect", context]))[0][
        "Endpoints"
    ]["docker"]["Host"]
    if endpoint not in allowed_sockets:
        raise RuntimeError(
            "Refusing Docker endpoint outside the allowlisted local Unix sockets"
        )
    data = json.loads(command(["docker", "inspect", CONTAINER]))[0]
    labels = data["Config"].get("Labels") or {}
    if data["Name"] != "/" + CONTAINER or not data["State"]["Running"]:
        raise RuntimeError("Refusing unexpected or stopped container")
    if (
        labels.get("com.supabase.cli.project") != PROJECT
        or labels.get("com.docker.compose.project") != PROJECT
    ):
        raise RuntimeError(
            "Refusing container without both dedicated local project labels"
        )
    if labels.get("com.supabase.cli.workdir") != "/private/tmp/" + PROJECT:
        raise RuntimeError("Refusing unexpected Supabase working directory")
    ports = data["NetworkSettings"]["Ports"].get("5432/tcp") or []
    if not ports or any(port["HostPort"] != "58422" for port in ports):
        raise RuntimeError("Refusing container with unexpected mapped PostgreSQL port")
    return {
        "container": CONTAINER,
        "project": PROJECT,
        "docker_context": context,
        "docker_endpoint": endpoint,
        "container_id": data["Id"],
    }


def sql(query):
    return command(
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
        query,
    )


def scalar_json(query):
    return json.loads(sql(query))


def sizes(schema):
    # Relation names are obtained by PostgreSQL, not interpolated from users.
    rows = scalar_json(
        """
SELECT coalesce(jsonb_agg(x ORDER BY x->>'relation'),'[]'::jsonb) FROM (
 SELECT jsonb_build_object(
  'relation',n.nspname||'.'||c.relname,
  'heap_bytes',pg_relation_size(c.oid),
  'table_bytes_including_toast_fsm_vm',pg_table_size(c.oid),
  'toast_bytes_including_its_indexes',CASE WHEN c.reltoastrelid=0 THEN 0 ELSE pg_total_relation_size(c.reltoastrelid) END,
  'index_bytes',pg_indexes_size(c.oid),
  'total_bytes',pg_total_relation_size(c.oid),
  'estimated_rows',c.reltuples::bigint,
  'indexes',coalesce((SELECT jsonb_agg(jsonb_build_object('name',ci.relname,'bytes',pg_relation_size(ci.oid)) ORDER BY ci.relname)
    FROM pg_index i JOIN pg_class ci ON ci.oid=i.indexrelid WHERE i.indrelid=c.oid),'[]'::jsonb)
 ) x FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='%s' AND c.relkind='r'
) q;
"""
        % schema
    )
    return {
        "relations": rows,
        "schema_total_bytes": sum(r["total_bytes"] for r in rows),
    }


def fixtures(directory):
    records = []
    inputs = []
    for path in sorted(directory.glob("*.json")):
        raw = path.read_bytes()
        data = json.loads(raw)
        inputs.append(
            {
                "file": path.name,
                "sha256": hashlib.sha256(raw).hexdigest(),
                "bytes": len(raw),
            }
        )
        for topic in data["topics"]:
            for q in topic["questions"]:
                records.append(
                    {
                        "topic_slug": topic["key"],
                        "dataset_key": data["dataset_key"],
                        "fixture_key": q["key"],
                    }
                )
    if not records:
        raise RuntimeError("No question fixtures found")
    return records, inputs


def setup(records):
    raw = json.dumps(records, ensure_ascii=False)
    tag = "$seed_" + hashlib.sha256(raw.encode()).hexdigest() + "$"
    if tag in raw:
        raise RuntimeError("Unexpected fixture delimiter collision")
    clones = "\n".join(
        "CREATE TABLE study_benchmark.%s (LIKE study.%s INCLUDING ALL);" % (t, t)
        for t in TABLES
    )
    sql(
        """
BEGIN;
CREATE SCHEMA study_benchmark;
REVOKE ALL ON SCHEMA study_benchmark FROM PUBLIC,anon,authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA study_benchmark REVOKE ALL ON TABLES FROM PUBLIC,anon,authenticated;
%s
CREATE TABLE study_benchmark.seed_templates (
 template_no integer PRIMARY KEY, topic_revision_id uuid NOT NULL,
 original_revision_id uuid NOT NULL,payload jsonb NOT NULL,family_key text NOT NULL,
 source_identity text NOT NULL, author_label text NOT NULL,generation_metadata jsonb NOT NULL,
 family_rationale text NOT NULL,publication_key text NOT NULL
);
INSERT INTO study_benchmark.seed_templates
 SELECT a.ordinality::integer, tr.id,r.id,r.payload,f.label,i.source_identity,r.author_label,r.generation_metadata,f.rationale,p.idempotency_key
 FROM jsonb_array_elements(%s%s%s::jsonb) WITH ORDINALITY a(value,ordinality)
 JOIN study.topics t ON t.slug=a.value->>'topic_slug'
 JOIN LATERAL (SELECT id FROM study.topic_revisions WHERE topic_id=t.id AND status='published' ORDER BY revision_no DESC LIMIT 1) tr ON true
 JOIN study.content_revisions r ON r.kind='question' AND r.status='published'
  AND r.generation_metadata->>'dataset_key'=a.value->>'dataset_key'
  AND r.generation_metadata->>'fixture_key'=a.value->>'fixture_key'
 JOIN study.content_items i ON i.id=r.item_id
 JOIN study.question_families f ON f.id=r.family_id
 JOIN study.catalog_publications p ON p.seq=r.published_seq
 JOIN study.content_alignments al ON al.content_revision_id=r.id AND al.topic_revision_id=tr.id AND al.role='primary';
DO $check$ BEGIN IF (SELECT count(*) FROM study_benchmark.seed_templates)<>%d THEN
 RAISE EXCEPTION 'All fixtures require matching published question revisions before benchmark'; END IF;
 IF EXISTS(SELECT 1 FROM study_benchmark.seed_templates s WHERE
 (SELECT count(*) FROM study.adoptions a WHERE a.revision_id=s.original_revision_id AND a.valid_to_seq IS NULL)<>1) THEN
 RAISE EXCEPTION 'This benchmark models exactly one real seeded adoption per question'; END IF; END $check$;
CREATE TABLE study_benchmark.rows (row_no integer PRIMARY KEY, item_id uuid NOT NULL,
 revision_id uuid NOT NULL, family_id uuid NOT NULL, template_no integer NOT NULL);
COMMIT;
"""
        % (clones, tag, raw, tag, len(records))
    )


def grow(previous, target):
    # LIKE copies generated columns, CHECKs, defaults and indexes, but NOT FKs,
    # triggers/RLS/grants. This isolated physical analogue is not publication.
    sql(
        """
BEGIN;
INSERT INTO study_benchmark.rows
 SELECT i,md5('bench:item:'||i)::uuid,md5('bench:revision:'||i)::uuid,
 md5('bench:family:'||((i-1)/n.cnt)||':'||s.family_key)::uuid, s.template_no
 FROM generate_series(%d,%d) i
 CROSS JOIN (SELECT count(*)::integer cnt FROM study_benchmark.seed_templates) n
 JOIN study_benchmark.seed_templates s ON s.template_no=((i-1)%%n.cnt)+1;
CREATE TEMP TABLE stage ON COMMIT DROP AS SELECT r.*,s.topic_revision_id,s.original_revision_id,s.payload,s.source_identity,s.author_label,s.generation_metadata,s.family_key,s.family_rationale,s.publication_key
 FROM study_benchmark.rows r JOIN study_benchmark.seed_templates s USING(template_no)
 WHERE row_no BETWEEN %d AND %d;
INSERT INTO study_benchmark.question_families(id,label,rationale)
 SELECT DISTINCT family_id,family_key,family_rationale FROM stage ON CONFLICT DO NOTHING;
INSERT INTO study_benchmark.content_items(id,kind,origin,source_identity)
 SELECT item_id,'question','ai_generated','benchmark:'||row_no||':'||source_identity FROM stage;
INSERT INTO study_benchmark.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata,status,published_seq)
 SELECT revision_id,item_id,'question',1,payload,family_id,author_label,
 generation_metadata||jsonb_build_object('benchmark_instance',row_no),'published',row_no*2-1 FROM stage;
INSERT INTO study_benchmark.content_alignments
 SELECT s.revision_id,a.topic_revision_id,a.role,
 a.objective_keys FROM stage s JOIN study.content_alignments a ON a.content_revision_id=s.original_revision_id;
INSERT INTO study_benchmark.content_sources
 SELECT s.revision_id,x.source_revision_id,x.locator FROM stage s JOIN study.content_sources x ON x.content_revision_id=s.original_revision_id;
INSERT INTO study_benchmark.library_bindings(item_id,revision_id,valid_from_seq) SELECT item_id,revision_id,row_no*2-1 FROM stage;
INSERT INTO study_benchmark.validation_receipts(content_revision_id,dependency_hash,validation_mode,structural_status,semantic_status,results)
 SELECT revision_id,repeat('a',64),'local_structural','passed','not_run',
 (SELECT results FROM study.validation_receipts v WHERE v.content_revision_id=s.original_revision_id ORDER BY created_at DESC LIMIT 1) FROM stage s;
INSERT INTO study_benchmark.catalog_publications(seq,operation,entity_id,idempotency_key,request_hash)
 SELECT row_no*2-1,'content.publish',revision_id,'benchmark:'||row_no||':'||publication_key,repeat('b',64) FROM stage;
INSERT INTO study_benchmark.catalog_publications(seq,operation,entity_id)
 SELECT row_no*2,'content.adopt',revision_id FROM stage;
INSERT INTO study_benchmark.adoptions(id,subject_id,curriculum_release_id,item_id,revision_id,rationale,valid_from_seq)
 SELECT md5('bench:adoption:'||s.row_no)::uuid,a.subject_id,a.curriculum_release_id,s.item_id,s.revision_id,a.rationale,s.row_no*2
 FROM stage s JOIN study.adoptions a ON a.revision_id=s.original_revision_id AND a.valid_to_seq IS NULL;
INSERT INTO study_benchmark.adoption_placements(adoption_id,release_id,node_id,purpose)
 SELECT md5('bench:adoption:'||s.row_no)::uuid,p.release_id,p.node_id,p.purpose
 FROM stage s JOIN study.adoptions a ON a.revision_id=s.original_revision_id AND a.valid_to_seq IS NULL
 JOIN study.adoption_placements p ON p.adoption_id=a.id;
INSERT INTO study_benchmark.editorial_outbox(catalog_seq,event_kind,entity_id,payload)
 SELECT s.row_no*2-1,'content.index',s.revision_id,jsonb_build_object('payload_hash',r.payload_hash)
 FROM stage s JOIN study_benchmark.content_revisions r ON r.id=s.revision_id;
COMMIT;
"""
        % (previous + 1, target, previous + 1, target)
    )
    for table in TABLES:
        sql("VACUUM (ANALYZE) study_benchmark.%s;" % table)
    result = sizes(BENCH)
    result["questions"] = target
    result["all_benchmark_tables_bytes_per_question"] = (
        result["schema_total_bytes"] / target
    )
    domain_total = sum(
        r["total_bytes"]
        for r in result["relations"]
        if r["relation"].split(".")[1] in TABLES
    )
    result["question_domain_total_bytes"] = domain_total
    result["question_domain_bytes_per_question"] = domain_total / target
    result["payload_distribution"] = scalar_json(
        """
SELECT jsonb_build_object('jsonb_avg_bytes',avg(pg_column_size(payload)),
 'jsonb_min_bytes',min(pg_column_size(payload)),'jsonb_max_bytes',max(pg_column_size(payload)),
 'fts_avg_bytes',avg(pg_column_size(search_fts)),
 'search_text_avg_utf8_bytes',avg(octet_length(search_text))) FROM study_benchmark.content_revisions;
"""
    )
    result["join_plan"] = json.loads(
        sql(
            """
EXPLAIN (ANALYZE,BUFFERS,FORMAT JSON)
SELECT count(DISTINCT b.item_id) FROM study_benchmark.library_bindings b
 JOIN study_benchmark.content_revisions r ON r.id=b.revision_id
 WHERE b.valid_from_seq<=%d AND (b.valid_to_seq IS NULL OR b.valid_to_seq>%d)
 AND EXISTS (SELECT 1 FROM study_benchmark.content_alignments a
 JOIN study.topic_classifications c ON c.topic_revision_id=a.topic_revision_id
 WHERE a.content_revision_id=r.id AND a.role='assesses'
 AND c.valid_to_seq IS NULL);
"""
            % (target * 2, target * 2)
        )
    )
    return result


def vectors(count):
    namespace = sql(
        "SELECT quote_ident(n.nspname) FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='vector';"
    )
    if not namespace:
        raise RuntimeError(
            "--vectors requires the locally installed pgvector extension; none is created automatically"
        )
    profiles = []
    for dim in (512, 1024):
        table = "vector_%d" % dim
        sql(
            """
CREATE TABLE study_benchmark.%s (id bigint PRIMARY KEY,embedding %s.vector(%d) NOT NULL);
INSERT INTO study_benchmark.%s SELECT i,
 ARRAY(SELECT (sin(i*0.173+d*0.117)*0.01)::real FROM generate_series(1,%d) d)::%s.vector(%d)
 FROM generate_series(1,%d) i;
"""
            % (table, namespace, dim, table, dim, namespace, dim, count)
        )
        sql("VACUUM (ANALYZE) study_benchmark.%s;" % table)
        before = [
            r for r in sizes(BENCH)["relations"] if r["relation"].endswith("." + table)
        ][0]
        sql(
            "CREATE INDEX %s_hnsw ON study_benchmark.%s USING hnsw (embedding %s.vector_cosine_ops);"
            % (table, table, namespace)
        )
        after = [
            r for r in sizes(BENCH)["relations"] if r["relation"].endswith("." + table)
        ][0]
        profiles.append(
            {
                "dimensions": dim,
                "rows": count,
                "dtype": "float32",
                "before_hnsw": before,
                "after_hnsw": after,
                "bytes_per_row_including_pk_hnsw": after["total_bytes"] / count,
                "quality": "not_evaluated_synthetic_vectors",
            }
        )
    return profiles


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--inventory",
        action="store_true",
        help="Read-only size inventory of study (default)",
    )
    parser.add_argument(
        "--benchmark",
        action="store_true",
        help="Create a NEW isolated study_benchmark schema; refuses rerun",
    )
    parser.add_argument(
        "--sizes",
        default="1000,10000,20000,30000",
        help="Increasing synthetic question counts; max 30000",
    )
    parser.add_argument(
        "--vectors",
        action="store_true",
        help="Add synthetic 512/1024 vector+HNSW storage measurements",
    )
    parser.add_argument("--vector-rows", type=int, default=5000)
    parser.add_argument(
        "--fixtures",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "supabase/fixtures/studies",
    )
    args = parser.parse_args()
    if args.vectors and not args.benchmark:
        parser.error("--vectors requires --benchmark")
    levels = [int(x) for x in args.sizes.split(",")]
    if (
        not levels
        or levels != sorted(set(levels))
        or min(levels) < 1
        or max(levels) > 30000
    ):
        parser.error("--sizes requires unique increasing values between 1 and 30000")
    if not 1 <= args.vector_rows <= 30000:
        parser.error("--vector-rows must be between 1 and 30000")
    report = {
        "target": guard(),
        "methodology": "physical-local-storage-v1",
        "limitations": [
            "synthetic repeated fixture templates, not new authored questions",
            "LIKE copies layout/indexes, not triggers/FKs/RLS; not a publication benchmark",
            "one revision, library head and actual seeded adoption per item; no attempts/comments/analytics",
            "indexes/page overhead measured; WAL/backups/dead-history/cloud plans excluded",
            "vector comparison uses synthetic data, no provider or retrieval quality test",
        ],
    }
    report["database"] = scalar_json(
        "SELECT jsonb_build_object('version',version(),'database',current_database(),'block_size',current_setting('block_size'),'measured_at',clock_timestamp(),'pgvector_version',(SELECT extversion FROM pg_extension WHERE extname='vector'));"
    )
    report["study_inventory"] = sizes("study")
    report["actual_content_counts"] = scalar_json(
        "SELECT jsonb_build_object('question_items',(SELECT count(*) FROM study.content_items WHERE kind='question'),'theory_items',(SELECT count(*) FROM study.content_items WHERE kind='theory'),'question_revisions',(SELECT count(*) FROM study.content_revisions WHERE kind='question'),'theory_revisions',(SELECT count(*) FROM study.content_revisions WHERE kind='theory')); "
    )
    if args.vectors and not report["database"]["pgvector_version"]:
        raise RuntimeError(
            "--vectors requires pgvector installed before creating the benchmark"
        )
    if args.benchmark:
        if sql("SELECT to_regnamespace('study_benchmark') IS NOT NULL;") == "t":
            raise RuntimeError(
                "study_benchmark already exists: refusing to overwrite/drop prior measurements"
            )
        records, report["fixture_inputs"] = fixtures(args.fixtures)
        report["fixture_question_templates"] = len(records)
        setup(records)
        report["benchmark_levels"] = []
        previous = 0
        previous_domain_bytes = None
        for target in levels:
            print(
                "Measuring %d synthetic questions" % target, file=sys.stderr, flush=True
            )
            measurement = grow(previous, target)
            if previous_domain_bytes is not None:
                measurement["marginal_domain_bytes_per_added_question"] = (
                    measurement["question_domain_total_bytes"] - previous_domain_bytes
                ) / (target - previous)
            report["benchmark_levels"].append(measurement)
            previous_domain_bytes = measurement["question_domain_total_bytes"]
            previous = target
        if args.vectors:
            report["vector_storage"] = vectors(args.vector_rows)
    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (RuntimeError, subprocess.SubprocessError, ValueError, KeyError) as exc:
        print("Measurement stopped: " + str(exc), file=sys.stderr)
        sys.exit(1)
