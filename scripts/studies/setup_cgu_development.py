#!/usr/bin/env python3
"""Create an empty isolated development subject and scoped private MCP config locally.

Requires a separately Sol-approved cumulative plan. Preserves original subject data.
Applies only the explicit study migration chain to the enrolled local stack.

Chain application goes through local_database.Bootstrap.bootstrap(), which NEVER calls the
Supabase CLI on a database that already has the study schema. On such a database it refuses with
  * STUDY_USE_ADOPT_BUNDLE  (study schema without ledger: run the generated bundle with
                              psql -v local_mode=adopt, see supabase/prod-apply/), or
  * STUDY_USE_BUNDLE        (ledger with pending versions: psql -v local_mode=ledgered),
and only reports `ready` when the ledger matches the sources. Rerun this script afterwards.
"""
import hashlib
import json
import os
import secrets

from local_database import Bootstrap, DEFAULT_WORKDIR, REPO_ROOT
from setup_editorial import literal, read_env


ORIGINAL_SQL = """
SELECT jsonb_build_object(
 'subject',(SELECT to_jsonb(s) FROM study.subjects s WHERE s.id='{subject}'),
 'head',(SELECT to_jsonb(h) FROM study.subject_heads h WHERE h.subject_id='{subject}'),
 'releases',(SELECT jsonb_agg(to_jsonb(r) ORDER BY r.id) FROM study.curriculum_releases r WHERE r.subject_id='{subject}'),
 'nodes',(SELECT jsonb_agg(to_jsonb(n) ORDER BY n.release_id,n.id) FROM study.curriculum_nodes n JOIN study.curriculum_releases r ON r.id=n.release_id WHERE r.subject_id='{subject}'),
 'adoptions',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM study.adoptions a WHERE a.subject_id='{subject}'),
 'placements',(SELECT jsonb_agg(to_jsonb(p) ORDER BY p.adoption_id,p.node_id,p.purpose) FROM study.adoption_placements p JOIN study.adoptions a ON a.id=p.adoption_id WHERE a.subject_id='{subject}'),
 'items',(SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM study.content_items i WHERE i.id IN (SELECT item_id FROM study.adoptions WHERE subject_id='{subject}')),
 'bindings',(SELECT jsonb_agg(to_jsonb(b) ORDER BY b.id) FROM study.library_bindings b WHERE b.item_id IN (SELECT item_id FROM study.adoptions WHERE subject_id='{subject}')),
 'revisions',(SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM study.content_revisions c WHERE c.item_id IN (SELECT item_id FROM study.adoptions WHERE subject_id='{subject}')),
 'alignments',(SELECT jsonb_agg(to_jsonb(a) ORDER BY a.content_revision_id,a.topic_revision_id,a.role) FROM study.content_alignments a WHERE a.content_revision_id IN (SELECT revision_id FROM study.adoptions WHERE subject_id='{subject}')),
 'topics',(SELECT jsonb_agg(to_jsonb(t) ORDER BY t.id) FROM study.topic_revisions t WHERE t.id IN (SELECT topic_revision_id FROM study.content_alignments a WHERE a.content_revision_id IN (SELECT revision_id FROM study.adoptions WHERE subject_id='{subject}'))),
 'sources',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM study.source_revisions s WHERE s.id IN (SELECT source_revision_id FROM study.content_sources WHERE content_revision_id IN (SELECT revision_id FROM study.adoptions WHERE subject_id='{subject}'))),
 'source_links',(SELECT jsonb_agg(to_jsonb(s) ORDER BY s.content_revision_id,s.source_revision_id,s.locator) FROM study.content_sources s WHERE s.content_revision_id IN (SELECT revision_id FROM study.adoptions WHERE subject_id='{subject}'))
);
"""


def original_snapshot(db, subject):
    raw = json.loads(db.sql(ORIGINAL_SQL.format(subject=subject)))
    stable = json.dumps(raw, sort_keys=True, ensure_ascii=False, separators=(",", ":"))
    return {"sha256": hashlib.sha256(stable.encode()).hexdigest(), "data": raw}


def main():
    folder = REPO_ROOT / "supabase/study-content/cgu-infra-development-20261013"
    plan = json.loads((folder / "plan.json").read_text())
    approval = json.loads((folder / "review-approval.json").read_text())
    if approval.get("overall") != "pass" or approval.get("model") != "gpt-6.1-sol":
        raise RuntimeError("Separate Sol approval required before development setup.")
    db = Bootstrap(DEFAULT_WORKDIR)
    db.bootstrap(False)
    before = original_snapshot(db, plan["original_subject_id"])
    snapshot_path = folder / "original-before.json"
    if snapshot_path.exists():
        if json.loads(snapshot_path.read_text())["sha256"] != before["sha256"]:
            raise RuntimeError("Original dataset changed since the first setup.")
    else:
        snapshot_path.write_text(
            json.dumps(before, ensure_ascii=False, indent=2) + "\n"
        )
    sid = literal(plan["subject_id"])
    rel = literal(plan["baseline_release_id"])
    exists = db.sql("SELECT count(*) FROM study.subjects WHERE id=" + sid + ";")
    if exists.strip() == "0":
        node = plan["baseline_node"]
        context = json.dumps(
            {
                "local_development_dataset": True,
                "display_title": "CGU · Infraestrutura de TI",
                "source_subject_id": plan["original_subject_id"],
                "claude_api_validation": "pending",
                "provenance": "offline_sol_artifact_replay",
            }
        )
        db.sql(
            "BEGIN; SET LOCAL study.environment='local'; INSERT INTO study.subjects(id,slug,title,kind,context) VALUES("
            + sid
            + ","
            + literal(plan["slug"])
            + ",'CGU Infra — development measurement','concurso',"
            + literal(context)
            + "::jsonb); INSERT INTO study.curriculum_releases(id,subject_id,revision_no,title) VALUES("
            + rel
            + ","
            + sid
            + ",1,'Empty isolated development baseline'); INSERT INTO study.curriculum_nodes(release_id,id,parent_id,title,position,topic_revision_id) VALUES("
            + rel
            + ","
            + literal(node["id"])
            + ",NULL,"
            + literal(node["title"])
            + ","
            + str(node["position"])
            + ",NULL); SELECT study.publish_curriculum_release("
            + rel
            + "); INSERT INTO study.subject_heads(subject_id,release_id) VALUES("
            + sid
            + ","
            + rel
            + "); COMMIT;"
        )
    env = REPO_ROOT / ".env.study-development"
    prior = read_env(env)
    if not prior.get("STUDY_EDITORIAL_KEY"):
        token = "study_dev_" + secrets.token_urlsafe(32)
        db.sql(
            "INSERT INTO study.editorial_keys(secret_hash,label,subject_ids,capabilities,expires_at) VALUES("
            + literal(hashlib.sha256(token.encode()).hexdigest())
            + ",'cgu-development-20261013',ARRAY["
            + sid
            + "::uuid],ARRAY['read','stage','validate','publish','load_development'],now()+interval '90 days');"
        )
    else:
        token = prior["STUDY_EDITORIAL_KEY"]
    base = read_env(REPO_ROOT / ".env.local")
    config = {
        "STUDY_DATABASE_URL": base["STUDY_DATABASE_URL"],
        "STUDY_CURSOR_SECRET": prior.get("STUDY_CURSOR_SECRET")
        or secrets.token_urlsafe(48),
        "STUDY_EDITORIAL_KEY": token,
        "STUDY_VALIDATOR": "local_review",
        "STUDY_ALLOW_LOCAL_REVIEW": "true",
        "STUDY_AUTHOR_ROOT": str(
            REPO_ROOT / "supabase/study-content/cgu-infra-20261013"
        ),
        "STUDY_REVIEW_APPROVAL": str(folder / "review-approval.json"),
    }
    if env.exists() and env.is_symlink():
        raise RuntimeError("Refusing symlink private configuration.")
    fd = os.open(env, os.O_WRONLY | os.O_CREAT | os.O_TRUNC | os.O_NOFOLLOW, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("\n".join(k + "=" + json.dumps(v) for k, v in config.items()) + "\n")
    env.chmod(0o600)
    after = original_snapshot(db, plan["original_subject_id"])
    if after["sha256"] != before["sha256"]:
        raise RuntimeError("Original dataset changed during setup.")
    (folder / "SETUP-RESULTS.json").write_text(
        json.dumps(
            {
                "local_only": True,
                "development_subject_id": plan["subject_id"],
                "original_fingerprint_unchanged": True,
                "original_sha256": before["sha256"],
                "baseline_empty": True,
                "private_configuration": ".env.study-development",
                "secrets_printed": False,
            },
            indent=2,
        )
        + "\n"
    )
    print(
        json.dumps(
            {
                "development_subject": plan["subject_id"],
                "private_configuration_written": True,
                "original_unchanged": True,
            }
        )
    )


if __name__ == "__main__":
    main()
