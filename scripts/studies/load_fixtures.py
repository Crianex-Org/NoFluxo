#!/usr/bin/env python3
"""Stage and publish original fixture content ONLY in the guarded local study DB.

No external Python packages, credentials, remote connection options or paid calls.
The SQL uses local structural receipts; semantic/API validation has NOT run.
"""
import argparse
import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CONTAINER = "supabase_db_nofluxo-studies-local-20261012"
PROJECT = "nofluxo-studies-local-20261012"
PORT = "58422"
NAMESPACE = uuid.UUID("d3358e5e-2f0f-5ec7-bdbf-e1371bd1ba62")
BANK_KEY = "studies-original-starter-v1"
SUBJECTS = {
    "calculo1": ("Cálculo 1", "university"),
    "matematica-discreta-demo": (
        "Matemática Discreta — demonstração local",
        "university",
    ),
    "cgu-dados": ("CGU — Ciência de Dados — amostra local", "concurso"),
    "cgu-infra": ("CGU — Infraestrutura de TI — amostra local", "concurso"),
}


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def ident(kind, key):
    return str(uuid.uuid5(NAMESPACE, kind + ":" + key))


def sql(value):
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def jsql(value):
    return sql(canonical(value)) + "::jsonb"


def arr(values):
    return "ARRAY[" + ",".join(sql(v) for v in values) + "]::text[]"


def slug(text):
    value = (
        unicodedata.normalize("NFKD", text).encode("ascii", "ignore").decode().lower()
    )
    return re.sub(r"[^a-z0-9]+", "-", value).strip("-")


def read_bank():
    files = sorted((ROOT / "supabase/fixtures/studies").glob("*.json"))
    if len(files) != 5:
        raise ValueError("The starter bank requires exactly five JSON fixtures.")
    bank = [json.loads(p.read_text(encoding="utf-8")) for p in files]
    datasets = set()
    topics = set()
    for data in bank:
        if data.get("schema_version") != 1 or data["dataset_key"] in datasets:
            raise ValueError("Unsupported schema version or duplicate dataset key.")
        datasets.add(data["dataset_key"])
        refs = {r["key"] for r in data["source_refs"]}
        if len(refs) != len(data["source_refs"]):
            raise ValueError("Duplicate source key in a fixture.")
        for topic in data["topics"]:
            if topic["key"] in topics or not topic["taxonomy_path"]:
                raise ValueError("Duplicate topic or missing taxonomy path.")
            topics.add(topic["key"])
            if not set(topic["subject_keys"]) <= SUBJECTS.keys():
                raise ValueError("Unknown subject key.")
            objectives = {o["key"] for o in topic["objectives"]}
            if len(objectives) != len(topic["objectives"]):
                raise ValueError("Duplicate topic objective.")
            qs = topic["questions"]
            if len(qs) != 20 or len({q["key"] for q in qs}) != 20:
                raise ValueError(
                    "Each starter topic must have exactly twenty distinct questions."
                )
            if not set(topic["theory"]["source_keys"]) <= refs:
                raise ValueError("Unknown theory source.")
            for q in qs:
                if (
                    not set(q["objective_keys"]) <= objectives
                    or not set(q["source_keys"]) <= refs
                ):
                    raise ValueError(
                        "Question has unresolved objective or source references."
                    )
                if q["format"] == "CE":
                    if (
                        not isinstance(q.get("correct_boolean"), bool)
                        or q.get("options") != []
                        or "correct_option_id" in q
                    ):
                        raise ValueError("Malformed CE question.")
                elif q["format"] in ("ABCD", "ABCDE"):
                    count = {"ABCD": 4, "ABCDE": 5}[q["format"]]
                    ids = {o["id"] for o in q["options"]}
                    if (
                        len(q["options"]) != count
                        or len(ids) != count
                        or q["correct_option_id"] not in ids
                    ):
                        raise ValueError("Malformed multiple-choice question.")
                    if set(q["distractor_explanations"]) != ids - {
                        q["correct_option_id"]
                    }:
                        raise ValueError(
                            "Missing or extraneous distractor explanations."
                        )
                else:
                    raise ValueError("Unsupported question format.")
                if isinstance(q["initial_difficulty"], bool) or q[
                    "initial_difficulty"
                ] not in range(1, 6):
                    raise ValueError("Difficulty must be an integer from one to five.")
    if len(topics) != 5:
        raise ValueError("The starter bank requires five topics.")
    digest = hashlib.sha256(
        canonical({"loader_contract": 1, "bank": bank}).encode()
    ).hexdigest()
    return bank, digest


def build_sql(bank, digest):
    statements = []
    checks = []
    taxonomy_id = ident("taxonomy", BANK_KEY)
    nodes = {}
    sources = {}
    content_count = 0
    question_count = 0
    topic_count = 0
    used_subjects = set()
    insert = statements.append
    for data in bank:
        dataset = data["dataset_key"]
        for ref in data["source_refs"]:
            key = dataset + ":" + ref["key"]
            source_id, revision_id = ident("source", key), ident(
                "source-revision", key + ":1"
            )
            sources[(dataset, ref["key"])] = (revision_id, ref["locator"])
            checksum = hashlib.sha256(canonical(ref).encode()).hexdigest()
            insert(
                f"INSERT INTO study.sources(id,source_key,title,url,kind) VALUES({sql(source_id)},{sql(key)},{sql(ref['title'])},{sql(ref['url'])},'author_reference');"
            )
            insert(
                f"INSERT INTO study.source_revisions(id,source_id,revision_no,checksum,locator,rights_notes) VALUES({sql(revision_id)},{sql(source_id)},1,{sql('reference-metadata-sha256:' + checksum)},{sql(ref['locator'])},'Original AI-authored fixture; checksum covers reference metadata, not fetched source bytes. No claim to official-exam provenance.');"
            )
            insert(f"PERFORM study.publish_source_revision({sql(revision_id)});")
        for topic in data["topics"]:
            topic_count += 1
            key = topic["key"]
            tid, tr = ident("topic", key), ident("topic-revision", key + ":1")
            objectives = [
                {"key": o["key"], "description": o.get("text", o.get("description"))}
                for o in topic["objectives"]
            ]
            context = [
                {
                    "type": "unresolved_prior_knowledge_keys",
                    "keys": topic.get("prior_knowledge_keys", []),
                    "note": "Unresolved external starter references; no prerequisite FK inferred.",
                }
            ]
            insert(
                f'INSERT INTO study.topics(id,slug,aliases) VALUES({sql(tid)},{sql(key)},{arr(topic.get("aliases", []))});'
            )
            insert(
                f"INSERT INTO study.topic_revisions(id,topic_id,revision_no,title,scope,objectives,exclusions,depth,normative_context) VALUES({sql(tr)},{sql(tid)},1,{sql(topic['title'])},{sql(topic['scope'])},{jsql(objectives)},{jsql(topic['exclusions'])},'introductory-university-or-concurso',{jsql(context)});"
            )
            insert(f"PERFORM study.publish_topic_revision({sql(tr)});")
            for depth in range(1, len(topic["taxonomy_path"]) + 1):
                path = tuple(topic["taxonomy_path"][:depth])
                nodes[path] = ident("taxonomy-node", "/".join(path))
            used_subjects.update(topic["subject_keys"])
    insert(
        f"INSERT INTO study.taxonomy_releases(id,revision_no,title) VALUES({sql(taxonomy_id)},1,'Taxonomia inicial local — estudos');"
    )
    for position, path in enumerate(sorted(nodes, key=lambda p: (len(p), p))):
        parent = nodes.get(path[:-1])
        full_slug = (
            slug(path[-1])
            + "-"
            + hashlib.sha256("/".join(path).encode()).hexdigest()[:12]
        )
        insert(
            f"INSERT INTO study.taxonomy_nodes(release_id,id,parent_id,slug,title,position) VALUES({sql(taxonomy_id)},{sql(nodes[path])},{sql(parent)},{sql(full_slug)},{sql(path[-1])},{position});"
        )
    insert(f"PERFORM study.publish_taxonomy_release({sql(taxonomy_id)});")
    for data in bank:
        for topic in data["topics"]:
            tr = ident("topic-revision", topic["key"] + ":1")
            node = nodes[tuple(topic["taxonomy_path"])]
            insert(
                f"PERFORM study.classify_topic({sql(taxonomy_id)},{sql(node)},{sql(tr)},'Classificação explícita revisada para a amostra original local.');"
            )
    for subject in sorted(used_subjects):
        title, kind = SUBJECTS[subject]
        sid, release, root = (
            ident("subject", subject),
            ident("curriculum", subject + ":1"),
            ident("curriculum-root", subject),
        )
        insert(
            f'INSERT INTO study.subjects(id,slug,title,kind,context) VALUES({sql(sid)},{sql(subject)},{sql(title)},{sql(kind)},{jsql({"fixture_bank": BANK_KEY, "scope": "starter_sample_not_full_syllabus"})});'
        )
        insert(
            f'INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES({sql(release)},{sql(sid)},1,{sql(title + " — currículo amostral")});'
        )
        insert(
            f"INSERT INTO study.curriculum_nodes(release_id,id,title) VALUES({sql(release)},{sql(root)},{sql(title)});"
        )
        for data in bank:
            for topic in data["topics"]:
                if subject not in topic["subject_keys"]:
                    continue
                node = ident("curriculum-leaf", subject + ":" + topic["key"])
                tr = ident("topic-revision", topic["key"] + ":1")
                insert(
                    f'INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,topic_revision_id) VALUES({sql(release)},{sql(node)},{sql(root)},{sql(topic["title"])},{sql(tr)});'
                )
        insert(f"PERFORM study.publish_curriculum_release({sql(release)});")
    for data in bank:
        dataset = data["dataset_key"]
        for topic in data["topics"]:
            tr = ident("topic-revision", topic["key"] + ":1")
            items = [("theory", "theory", topic["theory"])] + [
                ("question", q["key"], q) for q in topic["questions"]
            ]
            for kind, key, original in items:
                content_count += 1
                question_count += kind == "question"
                identity = dataset + ":" + topic["key"] + ":" + key
                item_id, revision_id = ident("content", identity), ident(
                    "content-revision", identity + ":1"
                )
                payload = {
                    k: v
                    for k, v in original.items()
                    if k
                    not in (
                        "key",
                        "source_keys",
                        "objective_keys",
                        "family_key",
                        "initial_difficulty",
                    )
                }
                if kind == "question":
                    payload["difficulty"] = original["initial_difficulty"]
                    family = ident("family", dataset + ":" + original["family_key"])
                    insert(
                        f'INSERT INTO study.question_families(id,label,rationale) VALUES({sql(family)},{sql(original["family_key"])},\'Explicit authored assessment family; not inferred from embedding similarity.\') ON CONFLICT(id) DO NOTHING;'
                    )
                    roles = ["primary", "assesses"]
                    objective_keys = original["objective_keys"]
                else:
                    family = None
                    roles = ["teaches"]
                    objective_keys = [o["key"] for o in topic["objectives"]]
                metadata = {
                    "fixture_bank": BANK_KEY,
                    "dataset_key": dataset,
                    "fixture_key": key,
                    "origin": "ai_original",
                    "semantic_status": "not_run",
                    "prior_knowledge_keys_unresolved": topic.get(
                        "prior_knowledge_keys", []
                    ),
                }
                insert(
                    f"INSERT INTO study.content_items(id,kind,origin,source_identity) VALUES({sql(item_id)},{sql(kind)},'ai_generated',{sql(identity)});"
                )
                insert(
                    f"INSERT INTO study.content_revisions(id,item_id,kind,revision_no,payload,family_id,author_label,generation_metadata) VALUES({sql(revision_id)},{sql(item_id)},{sql(kind)},1,{jsql(payload)},{sql(family)},'Codex original fixture author; independent editorial review pending or recorded externally',{jsql(metadata)});"
                )
                for role in roles:
                    insert(
                        f"INSERT INTO study.content_alignments(content_revision_id,topic_revision_id,role,objective_keys) VALUES({sql(revision_id)},{sql(tr)},{sql(role)},{arr(objective_keys)});"
                    )
                for source_key in original["source_keys"]:
                    sr, locator = sources[(dataset, source_key)]
                    insert(
                        f"INSERT INTO study.content_sources(content_revision_id,source_revision_id,locator) VALUES({sql(revision_id)},{sql(sr)},{sql(locator)});"
                    )
                insert(f"receipt := study.record_local_validation({sql(revision_id)});")
                insert(
                    f'PERFORM study.publish_content_revision({sql(revision_id)},receipt,NULL,{sql(BANK_KEY + ":" + identity)});'
                )
                for subject in topic["subject_keys"]:
                    release = ident("curriculum", subject + ":1")
                    node = ident("curriculum-leaf", subject + ":" + topic["key"])
                    purposes = (
                        ["theory"]
                        if kind == "theory"
                        else ["guided", "general", "review", "diagnostic"]
                    )
                    placements = [
                        {"node_id": node, "purpose": purpose} for purpose in purposes
                    ]
                    insert(
                        f"PERFORM study.adopt_content({sql(release)},{sql(revision_id)},{jsql(placements)},'Explicit original starter adoption; not a complete edital bank.',NULL);"
                    )
                checks.append(
                    f"IF NOT EXISTS(SELECT 1 FROM study.content_revisions r WHERE r.id={sql(revision_id)} AND r.status='published' AND r.payload={jsql(payload)} AND r.generation_metadata={jsql(metadata)} AND EXISTS(SELECT 1 FROM study.validation_receipts v WHERE v.content_revision_id=r.id AND v.dependency_hash=study.hash_json(study.content_manifest(r.id)))) THEN RAISE EXCEPTION 'FIXTURE_PAYLOAD_OR_MANIFEST_MISMATCH'; END IF;"
                )
    marker_id = ident("fixture-bank", BANK_KEY)
    lines = [
        "BEGIN;",
        "SET LOCAL study.environment = 'local';",
        "SET LOCAL standard_conforming_strings = on;",
        "DO $fixture_load$",
        "DECLARE prior_hash text; receipt uuid;",
        "BEGIN",
        "PERFORM 1 FROM study.catalog_clock WHERE singleton FOR UPDATE;",
        f"SELECT request_hash INTO prior_hash FROM study.catalog_publications WHERE idempotency_key={sql(BANK_KEY)};",
        "IF FOUND THEN",
        f"IF prior_hash IS DISTINCT FROM {sql(digest)} THEN RAISE EXCEPTION 'FIXTURE_BANK_VERSION_MISMATCH: use a new authored revision instead of rewriting published fixtures'; END IF;",
        *checks,
        "RAISE NOTICE 'Identical published fixture bank already present; skipped.';",
        "RETURN;",
        "END IF;",
        *statements,
        f"PERFORM study._advance_clock('fixture.seed',{sql(marker_id)},{sql(BANK_KEY)},{sql(digest)});",
        "END $fixture_load$;",
        "COMMIT;",
    ]
    return "\n".join(lines) + "\n", {
        "topics": topic_count,
        "questions": question_count,
        "theories": content_count - question_count,
        "subjects": len(used_subjects),
        "taxonomy_nodes": len(nodes),
        "fixture_bank_sha256": digest,
        "semantic_status": "not_run",
    }


def guard_container():
    host = os.environ.get("DOCKER_HOST", "")
    if host and not host.startswith("unix://"):
        raise ValueError("Only a local Unix-socket DOCKER_HOST is permitted.")
    context = subprocess.run(
        ["docker", "context", "show"],
        check=True,
        text=True,
        capture_output=True,
        timeout=15,
    ).stdout.strip()
    if not context:
        raise ValueError("Docker did not identify the active context.")
    context_info = subprocess.run(
        ["docker", "context", "inspect", context],
        check=True,
        text=True,
        capture_output=True,
        timeout=15,
    )
    contexts = json.loads(context_info.stdout)
    if not isinstance(contexts, list) or len(contexts) != 1:
        raise ValueError("Docker context metadata is not verifiable.")
    endpoint = contexts[0].get("Endpoints", {}).get("docker", {}).get("Host")
    if not isinstance(endpoint, str) or not endpoint.startswith("unix://"):
        raise ValueError("Only a local Unix-socket Docker context is permitted.")
    proc = subprocess.run(
        ["docker", "inspect", CONTAINER], check=True, text=True, capture_output=True
    )
    info = json.loads(proc.stdout)[0]
    image = info.get("Config", {}).get("Image", "")
    ports = info.get("NetworkSettings", {}).get("Ports", {}).get("5432/tcp") or []
    labels = info.get("Config", {}).get("Labels") or {}
    if info.get("Name") != "/" + CONTAINER or not info.get("State", {}).get("Running"):
        raise ValueError("The exact isolated local study container must be running.")
    if not re.search(r"(?:^|/)supabase/postgres(?::|@)", image):
        raise ValueError("Local target must use the Supabase postgres image.")
    if not ports or any(
        p.get("HostPort") != PORT
        or p.get("HostIp") not in ("127.0.0.1", "::1", "0.0.0.0", "::")
        for p in ports
    ):
        raise ValueError(
            "Local target must expose PostgreSQL on the isolated project port 58422."
        )
    if labels.get("com.supabase.cli.project") != PROJECT:
        raise ValueError(
            "Supabase project label does not match the isolated study project."
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--sql-only",
        action="store_true",
        help="Emit SQL without inspecting or mutating any database.",
    )
    args = parser.parse_args()
    bank, digest = read_bank()
    statement, stats = build_sql(bank, digest)
    if args.sql_only:
        sys.stdout.write(statement)
        return
    guard_container()
    # No host/URL override exists. ON_ERROR_STOP and one transaction prevent partial loads.
    subprocess.run(
        [
            "docker",
            "exec",
            "-i",
            CONTAINER,
            "psql",
            "-X",
            "-q",
            "-v",
            "ON_ERROR_STOP=1",
            "-U",
            "postgres",
            "-d",
            "postgres",
        ],
        input=statement,
        text=True,
        check=True,
        stdout=subprocess.DEVNULL,
    )
    print(json.dumps(stats, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    try:
        main()
    except (
        ValueError,
        KeyError,
        TypeError,
        json.JSONDecodeError,
        OSError,
        subprocess.CalledProcessError,
    ) as exc:
        print("Fixture load refused or failed: " + str(exc), file=sys.stderr)
        sys.exit(1)
