#!/usr/bin/env python3
"""Read-only fingerprints of the original bank and development replay state locally."""
import json
import sys

from local_database import Bootstrap, DEFAULT_WORKDIR, REPO_ROOT
from setup_cgu_development import original_snapshot
from setup_editorial import literal


def main():
    folder = REPO_ROOT / "supabase/study-content/cgu-infra-development-20261013"
    plan = json.loads((folder / "plan.json").read_text())
    db = Bootstrap(DEFAULT_WORKDIR)
    db.docker_preflight()
    db.inspect_database(required=True)
    original = original_snapshot(db, plan["original_subject_id"])
    baseline = json.loads((folder / "original-before.json").read_text())
    if original["sha256"] != baseline["sha256"]:
        raise RuntimeError("Original bank fingerprint changed.")
    sid = literal(plan["subject_id"])
    state = json.loads(
        db.sql(
            "SELECT jsonb_build_object('head',(SELECT release_id FROM study.subject_heads WHERE subject_id="
            + sid
            + "),'releases',(SELECT count(*) FROM study.curriculum_releases WHERE subject_id="
            + sid
            + "),'adoptions',(SELECT count(*) FROM study.adoptions WHERE subject_id="
            + sid
            + "),'content_revisions',(SELECT count(*) FROM study.content_revisions WHERE item_id IN (SELECT item_id FROM study.editorial_item_owners WHERE subject_id="
            + sid
            + ")),'bindings',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.item_id,b.valid_from_seq) FROM study.library_bindings b WHERE b.item_id IN (SELECT item_id FROM study.editorial_item_owners WHERE subject_id="
            + sid
            + ")),'jobs',(SELECT jsonb_agg(to_jsonb(j) ORDER BY j.id) FROM study.validation_jobs j JOIN study.editorial_batches b ON b.id=j.batch_id WHERE b.subject_id="
            + sid
            + "),'receipts',(SELECT count(*) FROM study.editorial_receipts r JOIN study.editorial_batches b ON b.id=r.batch_id WHERE b.subject_id="
            + sid
            + "));"
        )
    )
    if sys.argv[1] == "before-replay":
        (folder / "replay-before.json").write_text(json.dumps(state, indent=2) + "\n")
        print(json.dumps({"original_unchanged": True, "replay_baseline_saved": True}))
    else:
        prior = json.loads((folder / "replay-before.json").read_text())
        if state != prior:
            raise RuntimeError("Idempotent replay changed database state.")
        jobs = state["jobs"]
        if len(jobs) != 34 or any(
            j["provider"] != "offline-agent-artifact"
            or j["status"] != "settled"
            or j["actual_microusd"] != 0
            for j in jobs
        ):
            raise RuntimeError("Unexpected development validation jobs/costs.")
        migrations = db.sql(
            "SELECT version FROM supabase_migrations.schema_migrations ORDER BY version;"
        ).splitlines()
        report = {
            "environment": "local",
            "original_subject_id": plan["original_subject_id"],
            "original_sha256_before": baseline["sha256"],
            "original_sha256_after": original["sha256"],
            "original_data_unchanged": True,
            "development_subject_id": plan["subject_id"],
            "active_development_release": state["head"],
            "development_releases": state["releases"],
            "content_revisions": state["content_revisions"],
            "idempotent_replay_after_truncated_checkpoint": True,
            "replay_did_not_change_heads_bindings_jobs_or_counts": True,
            "development_receipts": state["receipts"],
            "offline_artifact_jobs": len(jobs),
            "development_validation_cost_microusd": 0,
            "real_provider_api_calls": 0,
            "claude_api_validation": "pending",
            "applied_study_migrations": migrations,
            "fingerprint_scope": "Original subject/releases/nodes/adoptions/placements/items/librarybindings/contentrevisions/alignments/topicrevisions/sourcerevisions/source_links; global catalog clock and unrelated datasets excluded.",
        }
        (folder / "RUNTIME-VERIFICATION.json").write_text(
            json.dumps(report, indent=2) + "\n"
        )
        print(json.dumps(report))


if __name__ == "__main__":
    main()
