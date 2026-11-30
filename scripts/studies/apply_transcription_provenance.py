#!/usr/bin/env python3
"""Guarded PostgreSQL draft provenance import with independent read-only proof.

Default: read-only preflight. --apply executes the exact reviewed load.psql once.
Credentials stay in subprocess environment; no DSN/password appears in arguments,
receipts or ordinary errors. Never publishes content or applies schema changes.
"""
from __future__ import annotations

import argparse
from concurrent.futures import ThreadPoolExecutor
import base64
from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
import subprocess
from urllib.parse import unquote, urlsplit
import uuid

import transcription_enrichment as flow
import transcription_provenance as provenance

REF = "lijmhbstgdinsukovyfl"
HOST = "aws-0-sa-east-1.pooler.supabase.com"
DATABASE = "postgres"
TABLE_FIELDS = {
    "sources": ["id", "source_key", "title", "url", "kind"],
    "source_revisions": [
        "id",
        "source_id",
        "revision_no",
        "checksum",
        "checksum_kind",
        "locator",
        "reference_date",
        "excerpt",
        "rights_notes",
    ],
    "content_items": ["id", "kind", "origin", "source_identity"],
    "content_revisions": [
        "id",
        "item_id",
        "kind",
        "payload",
        "family_id",
        "author_label",
        "generation_metadata",
    ],
    "content_sources": ["content_revision_id", "source_revision_id", "locator"],
}


def literal_env(path):
    result = {}
    for line in Path(path).read_text().splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        name, sep, value = line.partition("=")
        if not sep:
            continue
        name, value = name.removeprefix("export ").strip(), value.strip()
        if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        result[name] = value
    return result


def connection_env(env_path, ca_path):
    source = literal_env(env_path)
    url = urlsplit(source["PROD_DIRECT_URL"])
    if (
        url.scheme not in {"postgres", "postgresql"}
        or url.hostname != HOST
        or url.port != 5432
        or url.path != "/" + DATABASE
        or unquote(url.username or "") != "postgres." + REF
        or not url.password
        or url.query
        or url.fragment
        or source.get("SUPABASE_URL") != "https://" + REF + ".supabase.co"
    ):
        raise ValueError("PROVENANCE_EXACT_PRODUCTION_TARGET_REQUIRED")
    ca_path = Path(ca_path).resolve(strict=True)
    env = {
        k: v
        for k, v in os.environ.items()
        if not k.startswith("PG") and k != "DATABASE_URL"
    }
    env.update(
        PGHOST=HOST,
        PGPORT="5432",
        PGDATABASE=DATABASE,
        PGUSER="postgres." + REF,
        PGPASSWORD=unquote(url.password),
        PGSSLMODE="verify-full",
        PGSSLROOTCERT=str(ca_path),
        PGCONNECT_TIMEOUT="15",
        PGAPPNAME="nofluxo-transcription-provenance-guarded-import",
    )
    return env, {
        "host": HOST,
        "port": 5432,
        "database": DATABASE,
        "project_ref": REF,
        "tls": "verify-full",
        "ca_sha256": flow.p.file_hash(ca_path),
    }


def encoded_json(value):
    encoded = base64.b64encode(
        json.dumps(
            value, ensure_ascii=False, separators=(",", ":"), allow_nan=False
        ).encode()
    ).decode()
    return "convert_from(decode('" + encoded + "','base64'),'UTF8')::jsonb"


def table_projection(table, alias="d"):
    return (
        "jsonb_build_object("
        + ",".join(
            "'" + field + "'," + alias + "." + field for field in TABLE_FIELDS[table]
        )
        + ")"
    )


def expected_row_hash_sql(bundle):
    """A local read-only PostgreSQL query; use its native JSONB canonical form."""
    tables = []
    for table in TABLE_FIELDS:
        names = ["id"] if table != "content_sources" else TABLE_FIELDS[table]
        fields = ",".join("'" + name + "',x.doc->'" + name + "'" for name in names)
        tables.append(
            "'"
            + table
            + "',(SELECT coalesce(jsonb_agg(jsonb_build_object("
            + fields
            + ",'row_sha256',encode(sha256(convert_to(x.doc::text,'UTF8')),'hex'))),'[]'::jsonb) FROM jsonb_array_elements(b.doc->'"
            + table
            + "') x(doc))"
        )
    return (
        "BEGIN READ ONLY; SET LOCAL statement_timeout='45s'; SET LOCAL search_path=pg_catalog; SELECT jsonb_build_object('format','postgres-jsonb-text-sha256-v1','bundle_sha256','"
        + flow.digest(bundle)
        + "','postgres_version',current_setting('server_version_num'),'tables',jsonb_build_object("
        + ",".join(tables)
        + ")) FROM (SELECT "
        + encoded_json(bundle)
        + " doc) b; ROLLBACK;"
    )


def sealed_row_hashes(path, expected_sha256, bundle):
    if flow.p.file_hash(path) != expected_sha256:
        raise ValueError("PROVENANCE_NATIVE_HASH_MANIFEST_CHANGED")
    hashes = flow.read(path)
    if (
        hashes.get("format") != "postgres-jsonb-text-sha256-v1"
        or hashes.get("bundle_sha256") != flow.digest(bundle)
        or set(hashes.get("tables", {})) != set(TABLE_FIELDS)
    ):
        raise ValueError("PROVENANCE_NATIVE_HASH_MANIFEST_CONTRACT")
    for table in TABLE_FIELDS:
        names = ["id"] if table != "content_sources" else TABLE_FIELDS[table]
        expected = sorted(tuple(row[name] for name in names) for row in bundle[table])
        actual = sorted(
            tuple(row[name] for name in names) for row in hashes["tables"][table]
        )
        if expected != actual or any(
            set(row) != set(names) | {"row_sha256"}
            or not provenance.SHA.fullmatch(row["row_sha256"])
            for row in hashes["tables"][table]
        ):
            raise ValueError("PROVENANCE_NATIVE_HASH_SCOPE_MISMATCH: " + table)
    return hashes


def manifest_query(hashes):
    """Prove all transported JSON fields with native per-row SHA-256 equality."""
    rows = []
    for table in TABLE_FIELDS:
        condition = "d.id=(x.doc->>'id')::uuid"
        if table == "content_sources":
            condition = "d.content_revision_id=(x.doc->>'content_revision_id')::uuid AND d.source_revision_id=(x.doc->>'source_revision_id')::uuid AND d.locator=x.doc->>'locator'"
        draft = "false"
        if table in {"source_revisions", "content_revisions"}:
            draft = "d.status<>'draft' OR d.published_seq IS NOT NULL"
        digest = (
            "encode(sha256(convert_to("
            + table_projection(table)
            + "::text,'UTF8')),'hex')"
        )
        rows.append(
            "'"
            + table
            + "',(SELECT jsonb_build_object('expected',count(*),'found',count(d.*),'matching',count(*) FILTER(WHERE "
            + digest
            + "=x.doc->>'row_sha256'),'non_draft',count(*) FILTER(WHERE "
            + draft
            + ")) FROM jsonb_array_elements(b.doc->'"
            + table
            + "') x(doc) LEFT JOIN study."
            + table
            + " d ON "
            + condition
            + ")"
        )
    return (
        "(SELECT jsonb_build_object("
        + ",".join(rows)
        + ") FROM (SELECT "
        + encoded_json(hashes["tables"])
        + " doc) b)"
    )


def row_fingerprint(sql, ordering):
    return (
        "(SELECT encode(sha256(convert_to(coalesce(string_agg(encode(sha256(convert_to(to_jsonb(x)::text,'UTF8')),'hex'),'' ORDER BY "
        + ordering
        + "),''),'UTF8')),'hex') FROM ("
        + sql
        + ") x)"
    )


def snapshot_sql(hashes):
    immutable = {
        "published_content_revisions": (
            "SELECT * FROM study.content_revisions WHERE status='published'",
            "x.id",
        ),
        "published_content_items": (
            "SELECT * FROM study.content_items WHERE id IN (SELECT item_id FROM study.content_revisions WHERE status='published')",
            "x.id",
        ),
        "published_source_revisions": (
            "SELECT * FROM study.source_revisions WHERE status='published'",
            "x.id",
        ),
        "published_sources": (
            "SELECT * FROM study.sources WHERE id IN (SELECT source_id FROM study.source_revisions WHERE status='published')",
            "x.id",
        ),
        "catalogue_publications": ("SELECT * FROM study.catalog_publications", "x.seq"),
        "subject_heads": ("SELECT * FROM study.subject_heads", "x.subject_id"),
        "library_bindings": ("SELECT * FROM study.library_bindings", "x.id"),
        "adoptions": ("SELECT * FROM study.adoptions", "x.id"),
    }
    fingerprints = ",".join(
        "'" + name + "'," + row_fingerprint(sql, order)
        for name, (sql, order) in immutable.items()
    )
    counts = ",".join(
        "('" + table + "',(SELECT count(*) FROM study." + table + "))"
        for table in TABLE_FIELDS
    )
    return (
        "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;\nSET LOCAL statement_timeout='45s'; SET LOCAL lock_timeout='2s'; SET LOCAL TIME ZONE 'UTC'; SET LOCAL search_path=pg_catalog;\n"
        "SELECT jsonb_build_object('database',current_database(),'role',current_user,'read_only',current_setting('transaction_read_only'),"
        "'runtime',(SELECT to_jsonb(r) FROM study.production_runtime r WHERE singleton),'catalogue_clock',(SELECT committed_seq FROM study.catalog_clock WHERE singleton),"
        "'published_revisions',(SELECT count(*) FROM study.content_revisions WHERE status='published'),"
        "'counts',(SELECT jsonb_object_agg(name,n) FROM (VALUES "
        + counts
        + ") v(name,n)),"
        "'fingerprints',jsonb_build_object(" + fingerprints + "),"
        "'manifest'," + manifest_query(hashes) + ");\nROLLBACK;\n"
    )


def verify_snapshot(snapshot, bundle, complete=False):
    if (
        snapshot["database"] != DATABASE
        or snapshot["role"] != "postgres"
        or snapshot["read_only"] != "on"
        or snapshot["runtime"]["project_ref"] != REF
    ):
        raise ValueError("PROVENANCE_OBSERVED_TARGET_MISMATCH")
    for table in TABLE_FIELDS:
        observed = snapshot["manifest"][table]
        if (
            observed["expected"] != len(bundle[table])
            or observed["matching"] != observed["found"]
            or observed["non_draft"]
        ):
            raise ValueError("PROVENANCE_EXISTING_ROWS_DIFFER: " + table)
        if complete and observed["found"] != observed["expected"]:
            raise ValueError("PROVENANCE_POSTFLIGHT_ROWS_MISSING: " + table)


def verify_postflight(before, after, bundle):
    verify_snapshot(after, bundle, complete=True)
    if (
        before["fingerprints"] != after["fingerprints"]
        or before["catalogue_clock"] != after["catalogue_clock"]
        or before["published_revisions"] != after["published_revisions"]
    ):
        raise ValueError("PROVENANCE_PUBLISHED_CATALOGUE_CHANGED")
    for table in TABLE_FIELDS:
        expected_new = len(bundle[table]) - before["manifest"][table]["found"]
        if after["counts"][table] != before["counts"][table] + expected_new:
            raise ValueError("PROVENANCE_UNEXPECTED_TABLE_DELTA: " + table)


def validate_bundle_rows(bundle):
    """The counted scope is distinct and closed under every transported FK."""
    indexes = {}
    for table, fields in TABLE_FIELDS.items():
        names = ["id"] if table != "content_sources" else fields
        rows = bundle[table]
        if not isinstance(rows, list) or any(
            not isinstance(row, dict) or set(row) != set(fields) for row in rows
        ):
            raise ValueError("PROVENANCE_ROW_FIELDS: " + table)
        for row in rows:
            for name in fields:
                if name == "id" or name in {
                    "source_id",
                    "item_id",
                    "content_revision_id",
                    "source_revision_id",
                    "family_id",
                }:
                    value = row[name]
                    if value is None and name == "family_id":
                        continue
                    try:
                        canonical = str(uuid.UUID(value))
                    except (ValueError, TypeError, AttributeError) as error:
                        raise ValueError(
                            "PROVENANCE_CANONICAL_UUID_REQUIRED"
                        ) from error
                    if canonical != value:
                        raise ValueError("PROVENANCE_CANONICAL_UUID_REQUIRED")
        identities = [tuple(row[name] for name in names) for row in rows]
        if len(set(identities)) != len(identities):
            raise ValueError("PROVENANCE_DUPLICATE_PRIMARY_KEY: " + table)
        indexes[table] = {row["id"]: row for row in rows} if names == ["id"] else {}
    sources, source_revisions = indexes["sources"], indexes["source_revisions"]
    items, revisions = indexes["content_items"], indexes["content_revisions"]
    if len(source_revisions) != len(sources) or len(bundle["content_sources"]) != len(
        revisions
    ):
        raise ValueError("PROVENANCE_COUNTS_CONTRACT")
    if {r["source_id"] for r in source_revisions.values()} != set(sources) or {
        r["item_id"] for r in revisions.values()
    } != set(items):
        raise ValueError("PROVENANCE_REFERENTIAL_COVERAGE")
    if {r["content_revision_id"] for r in bundle["content_sources"]} != set(
        revisions
    ) or {r["source_revision_id"] for r in bundle["content_sources"]} != set(
        source_revisions
    ):
        raise ValueError("PROVENANCE_SOURCE_LINK_COVERAGE")
    for row in sources.values():
        if row["kind"] != "official_exam" or not row["source_key"].startswith(
            "transcribed-exam:"
        ):
            raise ValueError("PROVENANCE_SOURCE_SCOPE")
    for row in items.values():
        if (
            row["kind"] != "question"
            or row["origin"] != "official"
            or not row["source_identity"].startswith("transcribed-question:")
        ):
            raise ValueError("PROVENANCE_ITEM_SCOPE")
    for row in revisions.values():
        meta = row["generation_metadata"]
        if (
            row["kind"] != "question"
            or row["payload"].get("format") != "transcription_draft_v1"
            or meta.get("format") != provenance.FORMAT
            or meta.get("publication_authorized") is not False
        ):
            raise ValueError("PROVENANCE_DRAFT_SCOPE")
    for link in bundle["content_sources"]:
        revision = revisions[link["content_revision_id"]]
        source = source_revisions[link["source_revision_id"]]
        if (
            revision["generation_metadata"]["occurrence"]["source_pdf_sha256"]
            != source["checksum"]
        ):
            raise ValueError("PROVENANCE_SOURCE_HASH_COVERAGE")


def native_verifier_chunks(bundle, max_bytes=512000, max_rows=200):
    chunks = []
    for table in TABLE_FIELDS:
        rows = []
        estimated_bytes = 8192

        def partial(items):
            return {name: items if name == table else [] for name in TABLE_FIELDS}

        for row in bundle[table]:
            row_bytes = len(
                json.dumps(
                    row, ensure_ascii=False, separators=(",", ":"), allow_nan=False
                ).encode()
            )
            encoded_bytes = 4 * ((row_bytes + 2) // 3) + 4
            if rows and (
                estimated_bytes + encoded_bytes > max_bytes or len(rows) >= max_rows
            ):
                chunks.append(partial(rows))
                rows = []
                estimated_bytes = 8192
            if estimated_bytes + encoded_bytes > max_bytes:
                raise ValueError("PROVENANCE_NATIVE_VERIFIER_SINGLE_ROW_TOO_LARGE")
            rows.append(row)
            estimated_bytes += encoded_bytes
        if rows:
            chunks.append(partial(rows))
    return chunks


def verify_native_manifest(psql, env, bundle, claimed, receipts):
    """Recompute every field hash on the verified destination before any write."""
    chunks = native_verifier_chunks(bundle)
    observed_tables = {table: [] for table in TABLE_FIELDS}
    versions, proofs = set(), []

    def verify_one(index_chunk):
        index, chunk = index_chunk
        sql = expected_row_hash_sql(chunk)
        if len(sql.encode()) > 512000:
            raise ValueError("PROVENANCE_NATIVE_VERIFIER_QUERY_TOO_LARGE")
        label = "native-hash-verifier-" + str(index).zfill(3)
        transport, raw = run_psql(psql, env, sql, receipts, label)
        save(receipts / (label + "-transport.json"), transport)
        if transport["returncode"] != 0:
            raise ValueError("PROVENANCE_NATIVE_RECOMPUTE_QUERY_FAILED")
        values = [json.loads(line) for line in raw.splitlines() if line.startswith("{")]
        if (
            len(values) != 1
            or values[0].get("format") != "postgres-jsonb-text-sha256-v1"
            or values[0].get("bundle_sha256") != flow.digest(chunk)
        ):
            raise ValueError("PROVENANCE_NATIVE_RECOMPUTE_RESPONSE_INVALID")
        return values[0], {
            "query_sha256": hashlib.sha256(sql.encode()).hexdigest(),
            "query_bytes": len(sql.encode()),
            "native_response_sha256": hashlib.sha256(raw.encode()).hexdigest(),
        }

    # These queries hash constants only, in READ ONLY transactions. Four bounded
    # connections avoid a multi-megabyte SQL request without prolonging a write.
    with ThreadPoolExecutor(max_workers=4) as pool:
        for observed, proof in pool.map(verify_one, enumerate(chunks)):
            versions.add(observed["postgres_version"])
            proofs.append(proof)
            for table in TABLE_FIELDS:
                observed_tables[table].extend(observed["tables"][table])
    matched = observed_tables == claimed["tables"]
    save(
        receipts / "native-hash-verification.json",
        {
            "status": "passed" if matched else "failed",
            "bundle_sha256": flow.digest(bundle),
            "source_postgres_version": claimed.get("postgres_version"),
            "destination_postgres_versions": sorted(versions),
            "queries": proofs,
            "query_count": len(proofs),
            "all_native_fields_match": matched,
            "native_tables_sha256": flow.digest(observed_tables),
            "database_mutations": 0,
        },
    )
    if not matched:
        raise ValueError("PROVENANCE_NATIVE_HASHES_DIFFER_FROM_EXACT_BUNDLE")


def sealed_bundle(
    directory, expected_bundle, expected_sql, expected_questions, expected_exams
):
    directory = Path(directory).resolve(strict=True)
    bundle = flow.read(directory / "provenance-drafts.json")
    sql = (directory / "load.psql").read_text()
    if (
        flow.digest(bundle) != expected_bundle
        or hashlib.sha256(sql.encode()).hexdigest() != expected_sql
    ):
        raise ValueError("PROVENANCE_REVIEWED_BUNDLE_CHANGED")
    if sql != provenance.import_sql(bundle):
        raise ValueError("PROVENANCE_COMPILED_SQL_DIFFERS")
    if (
        bundle["format"] != provenance.FORMAT
        or bundle["publication_authorized"] is not False
    ):
        raise ValueError("PROVENANCE_BUNDLE_CONTRACT")
    if (
        len(bundle["content_items"]) != expected_questions
        or len(bundle["sources"]) != expected_exams
    ):
        raise ValueError("PROVENANCE_EXPECTED_SCOPE_MISMATCH")
    validate_bundle_rows(bundle)
    provenance.validate_metadata_urls(bundle)
    return bundle, sql


def save(path, value):
    flow.write_once(path, value)
    Path(path).chmod(0o600)


def run_psql(psql, env, sql, receipt_dir, label, apply=False):
    argv = [psql, "-X", "-A", "-t", "-q", "-v", "ON_ERROR_STOP=1"]
    if apply:
        argv += [
            "-v",
            "expected_database=" + DATABASE,
            "-v",
            "expected_project_ref=" + REF,
        ]
    timed_out = False
    try:
        proc = subprocess.run(
            argv,
            env=env,
            input=sql,
            text=True,
            capture_output=True,
            timeout=120 if apply else 75,
            check=False,
        )
        code, stdout, stderr = proc.returncode, proc.stdout, proc.stderr
    except subprocess.TimeoutExpired as error:
        code, timed_out = None, True
        stdout = error.stdout or b""
        stderr = error.stderr or b""
        stdout = (
            stdout.decode(errors="replace") if isinstance(stdout, bytes) else stdout
        )
        stderr = (
            stderr.decode(errors="replace") if isinstance(stderr, bytes) else stderr
        )
    for kind, content in (("stdout", stdout), ("stderr", stderr)):
        path = receipt_dir / (label + "." + kind + ".log")
        with path.open("x") as output:
            output.write(content)
        path.chmod(0o600)
    return {"returncode": code, "timed_out": timed_out}, stdout


def read_snapshot(psql, env, hashes, receipts, label):
    transport, raw = run_psql(psql, env, snapshot_sql(hashes), receipts, label)
    save(receipts / (label + "-transport.json"), transport)
    if transport["returncode"] != 0:
        raise ValueError("PROVENANCE_READONLY_QUERY_FAILED; see private receipt logs")
    values = [json.loads(line) for line in raw.splitlines() if line.startswith("{")]
    if len(values) != 1:
        raise ValueError("PROVENANCE_READONLY_QUERY_RECEIPT_INVALID")
    save(receipts / (label + ".json"), values[0])
    return values[0]


def guarded_sql(sql, before):
    clock = before["catalogue_clock"]
    if type(clock) is not int or clock < 0:
        raise ValueError("PROVENANCE_INVALID_BASELINE_CLOCK")
    guard = (
        "SET LOCAL search_path=pg_catalog; DO $baseline$ BEGIN PERFORM 1 FROM study.catalog_clock WHERE singleton FOR SHARE; "
        "IF (SELECT committed_seq FROM study.catalog_clock WHERE singleton) IS DISTINCT FROM "
        + str(clock)
        + " THEN RAISE EXCEPTION 'PROVENANCE_CATALOG_CHANGED_SINCE_PREFLIGHT'; END IF; END $baseline$;\n"
    )
    if sql.count("DO $provenance$") != 1:
        raise ValueError("PROVENANCE_SQL_BOUNDARY_CHANGED")
    return sql.replace("DO $provenance$", guard + "DO $provenance$", 1)


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for name in (
        "env-file",
        "ca-file",
        "bundle-dir",
        "expected-bundle-sha256",
        "expected-load-sha256",
        "row-hashes-file",
        "expected-row-hashes-sha256",
        "receipt-dir",
    ):
        cli.add_argument("--" + name, required=True)
    cli.add_argument("--expected-questions", type=int, required=True)
    cli.add_argument("--expected-exams", type=int, required=True)
    cli.add_argument("--psql", default="psql")
    cli.add_argument("--apply", action="store_true")
    args = cli.parse_args()
    bundle, sql = sealed_bundle(
        args.bundle_dir,
        args.expected_bundle_sha256,
        args.expected_load_sha256,
        args.expected_questions,
        args.expected_exams,
    )
    hashes = sealed_row_hashes(
        args.row_hashes_file, args.expected_row_hashes_sha256, bundle
    )
    env, target = connection_env(args.env_file, args.ca_file)
    receipts = Path(args.receipt_dir)
    receipts.mkdir(mode=0o700, parents=True, exist_ok=False)
    plan = {
        "target": target,
        "bundle_sha256": args.expected_bundle_sha256,
        "load_sql_sha256": args.expected_load_sha256,
        "row_hashes_sha256": args.expected_row_hashes_sha256,
        "expected_questions": args.expected_questions,
        "expected_exams": args.expected_exams,
        "requested_apply": args.apply,
        "started_at_utc": datetime.now(timezone.utc).isoformat(),
    }
    save(receipts / "plan.json", plan)
    before = read_snapshot(args.psql, env, hashes, receipts, "preflight")
    verify_snapshot(before, bundle)
    verify_native_manifest(args.psql, env, bundle, hashes, receipts)
    if not args.apply:
        save(
            receipts / "result.json",
            {"status": "preflight_only", "database_mutations": 0, "publication": False},
        )
        print(
            json.dumps(
                {
                    "status": "preflight_only",
                    "receipt_dir": str(receipts),
                    "database_mutations": 0,
                }
            )
        )
        return
    effective = guarded_sql(sql, before)
    save(
        receipts / "execution-intent.json",
        {
            **plan,
            "effective_sql_sha256": hashlib.sha256(effective.encode()).hexdigest(),
            "automatic_retries": 0,
        },
    )
    transport, _ = run_psql(args.psql, env, effective, receipts, "apply", apply=True)
    save(receipts / "apply-transport.json", transport)
    try:
        # A fresh psql process/connection observes committed state independently,
        # even when transport failed after the original transaction committed.
        after = read_snapshot(args.psql, env, hashes, receipts, "postflight")
        verify_postflight(before, after, bundle)
    except (ValueError, KeyError) as error:
        save(
            receipts / "result.json",
            {
                "status": "postflight_failed_or_unknown",
                "automatic_retry": False,
                "apply_transport": transport,
                "error_code": str(error),
                "publication": False,
            },
        )
        raise ValueError(
            "PROVENANCE_APPLY_REQUIRES_REVIEW; no automatic retry; inspect receipt directory"
        ) from error
    result = {
        "status": "applied_and_independently_verified",
        "apply_transport": transport,
        "draft_questions": len(bundle["content_items"]),
        "exam_sources": len(bundle["sources"]),
        "all_transported_fields_match": True,
        "published_catalogue_fingerprints_unchanged": True,
        "publication": False,
        "receipt_dir": str(receipts),
    }
    save(receipts / "result.json", result)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
