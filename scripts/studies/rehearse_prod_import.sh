#!/usr/bin/env bash
# Rehearsal of the production import of a content bundle in a SCRATCH database (plan 2026-10-15, 8.3).
#
#   bash scripts/studies/rehearse_prod_import.sh --url postgresql://postgres:PW@127.0.0.1:58422/study_scratch_x \
#        --bundle-dir supabase/study-content/cgu-prod-bundle-20261015 [--chain-fixture] [--mark] [--lock-check] [--report rehearsal.json]
#
# The URL must be loopback and name a database study_scratch_*. It never connects anywhere else.
#   --chain-fixture  create the prod-like fixture (ci/prodlike_fixture.sql) and apply the generated chain bundle first
#   --mark           create study_ops.scratch_marker (required for UNVALIDATED_DRY / synthetic_ci bundles; refused by the database unless
#                    current_database() is study_scratch_*)
#   --lock-check     also run the import in a transaction that is inspected for locks on auth.users and rolled back
# Sequence: dry_run (exit != 0 with STUDY_IMPORT_DRY_RUN_COMPLETE, zero rows) -> apply -> verify_content_import
#           -> re-import (already_imported). Timings are recorded in the optional JSON report.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
URL="" DIR="" FIXTURE=0 MARK=0 LOCK=0 REPORT=""
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL=$2; shift 2 ;;
    --bundle-dir) DIR=$2; shift 2 ;;
    --chain-fixture) FIXTURE=1; shift ;;
    --mark) MARK=1; shift ;;
    --lock-check) LOCK=1; shift ;;
    --report) REPORT=$2; shift 2 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
[ -n "$URL" ] && [ -n "$DIR" ] || { echo "--url and --bundle-dir are required" >&2; exit 2; }
if ! [[ "$URL" =~ ^postgres(ql)?://[^@/]*@(127\.0\.0\.1|localhost):[0-9]+/study_scratch_[a-z0-9_]+$ ]]; then
  echo "refusing: the URL must be loopback and name a study_scratch_* database" >&2; exit 2
fi
for f in load.psql manifest.json staging.csv bundle.sha256; do [ -f "$DIR/$f" ] || { echo "missing $DIR/$f" >&2; exit 2; }; done
SHA=$(tr -d ' \n' <"$DIR/bundle.sha256")
BUNDLE=$(ls "$ROOT"/supabase/prod-apply/study_chain_*.psql)
P() { psql -X -q -v ON_ERROR_STOP=1 "$URL" "$@"; }
now() { python3 -c 'import time;print(time.time())'; }
elapsed() { python3 -c "print(round($2-$1,1))"; }

if [ "$FIXTURE" = 1 ]; then
  P -f "$ROOT/scripts/studies/ci/prodlike_fixture.sql" >/dev/null
  t0=$(now); P -f "$BUNDLE" >/dev/null; CHAIN_S=$(elapsed "$t0" "$(now)")
else
  CHAIN_S=null
fi
[ "$(psql -X -At "$URL" -c "SELECT (study_ops.verify_chain('full')->>'status')" 2>/dev/null || true)" = "ok" ] || { echo "verify_chain(full) failed: apply the chain bundle first (--chain-fixture)" >&2; exit 1; }
if [ "$MARK" = 1 ]; then
  P -c "DO \$g\$ BEGIN IF current_database() NOT LIKE 'study\\_scratch\\_%' THEN RAISE EXCEPTION 'STUDY_SCRATCH_MARK_REFUSED (%)', current_database(); END IF; END \$g\$; CREATE TABLE IF NOT EXISTS study_ops.scratch_marker(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton)); INSERT INTO study_ops.scratch_marker VALUES(true) ON CONFLICT DO NOTHING; ALTER TABLE study_ops.scratch_marker ENABLE ROW LEVEL SECURITY; REVOKE ALL ON study_ops.scratch_marker FROM PUBLIC, anon, authenticated, service_role;"
fi
[ -f "$DIR/scratch_constants.sql" ] && P -f "$DIR/scratch_constants.sql"
BASELINE_ROWS=$(psql -X -At "$URL" -c "SELECT (SELECT count(*) FROM study.content_imports)+(SELECT count(*) FROM study.content_revisions)")

# --- dry run ---------------------------------------------------------------------------------------------------------------
t0=$(now); set +e
OUT=$(psql -X -q -v ON_ERROR_STOP=1 -v mode=dry_run "$URL" -f "$DIR/load.psql" 2>&1); RC=$?
set -e; DRY_S=$(elapsed "$t0" "$(now)")
[ "$RC" -ne 0 ] || { echo "FAIL: dry run exited 0" >&2; exit 1; }
grep -q STUDY_IMPORT_DRY_RUN_COMPLETE <<<"$OUT" || { echo "FAIL: dry run did not end with STUDY_IMPORT_DRY_RUN_COMPLETE" >&2; echo "$OUT" | tail -5 >&2; exit 1; }
AFTER_ROWS=$(psql -X -At "$URL" -c "SELECT (SELECT count(*) FROM study.content_imports)+(SELECT count(*) FROM study.content_revisions)")
[ "$AFTER_ROWS" = "$BASELINE_ROWS" ] || { echo "FAIL: dry run left rows" >&2; exit 1; }
echo "PASS: dry run (exit $RC, STUDY_IMPORT_DRY_RUN_COMPLETE, zero rows) in ${DRY_S}s"

# --- optional lock inspection (apply inside a transaction that is rolled back) ----------------------------------------
LOCKS=null
if [ "$LOCK" = 1 ]; then
  TMPS=$(mktemp)
  sed 's/^COMMIT;$/SELECT '"'"'auth_users_locks='"'"'||count(*) FROM pg_locks l WHERE l.pid=pg_backend_pid() AND l.locktype='"'"'relation'"'"' AND l.relation='"'"'auth.users'"'"'::regclass;\nROLLBACK;/' "$DIR/load.psql" >"$TMPS"
  LOCKS=$(psql -X -At -v ON_ERROR_STOP=1 -v mode=apply "$URL" -f "$TMPS" | grep -o 'auth_users_locks=[0-9]*' | cut -d= -f2)
  rm -f "$TMPS"
  echo "INFO: locks held on auth.users by the importing session at the end of the import: $LOCKS"
fi

# --- apply, verify, re-import -------------------------------------------------------------------------------------------------
t0=$(now)
psql -X -q -At -v ON_ERROR_STOP=1 -v mode=apply "$URL" -f "$DIR/load.psql" >/tmp/rehearse_apply.$$.out
APPLY_S=$(elapsed "$t0" "$(now)")
grep -q '"status": "imported"' /tmp/rehearse_apply.$$.out || { echo "FAIL: apply did not report imported" >&2; exit 1; }
rm -f /tmp/rehearse_apply.$$.out
t0=$(now)
VERIFY=$(psql -X -At -v ON_ERROR_STOP=1 "$URL" -c "SELECT study.verify_content_import('$SHA')")
VERIFY_S=$(elapsed "$t0" "$(now)")
grep -q '"status": "ok"' <<<"$VERIFY" || { echo "FAIL: verify_content_import: $VERIFY" >&2; exit 1; }
AGAIN=$(psql -X -At -v ON_ERROR_STOP=1 -v mode=apply "$URL" -f "$DIR/load.psql")
grep -q already_imported <<<"$AGAIN" || { echo "FAIL: re-import was not already_imported" >&2; exit 1; }
echo "PASS: apply ${APPLY_S}s, verify ${VERIFY_S}s, re-import already_imported"
COUNTS=$(psql -X -At "$URL" -c "SELECT json_build_object('content_revisions',(SELECT count(*) FROM study.content_revisions),'adoptions',(SELECT count(*) FROM study.resolve_adoptions((SELECT release_id FROM study.content_imports WHERE bundle_sha256='$SHA'))),'vectors',(SELECT count(*) FROM study.search_vectors),'committed_seq',(SELECT committed_seq FROM study.catalog_clock))")
SERVER=$(psql -X -At "$URL" -c "SHOW server_version")
if [ -n "$REPORT" ]; then
  cat >"$REPORT" <<JSON
{"bundle_sha256":"$SHA","server_version":"$SERVER","chain_apply_seconds":$CHAIN_S,"dry_run_seconds":$DRY_S,"apply_seconds":$APPLY_S,"verify_seconds":$VERIFY_S,"auth_users_locks_during_import":$LOCKS,"counts":$COUNTS,"dry_run_exit_code":$RC}
JSON
  echo "report: $REPORT"
fi
echo "rehearse_prod_import.sh: ALL PASSED"
