#!/usr/bin/env bash
# PostgreSQL 15.8 rehearsal (hosted NoFluxo runs PG 15.8 with pgvector in `public`).
#
#   bash scripts/studies/rehearse_pg15.sh [--pull] [--keep] [--no-ts] [--bundle-dir DIR]
#
# Starts a throwaway Supabase Postgres 15.8 container bound to 127.0.0.1 ONLY, runs the whole scratch suite
# (scripts/studies/ci/scratch_checks.sh: fixture, generated chain bundle, idempotent re-run, refusals,
# test_content_import.sql, test_comment_safety.sql, test_account_erasure.sql + the two-connection race of the erasure, synthetic bundles), the adopt rehearsal (ci/adopt_rehearsal.sh), the lock_timeout check, and optionally rehearses a real exported
# bundle (--bundle-dir, see rehearse_prod_import.sh). The container is removed afterwards unless --keep.
# --pull allows `docker pull` of the image (otherwise it must already exist locally).
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
IMAGE=${STUDY_PG15_IMAGE:-public.ecr.aws/supabase/postgres:15.8.1.135}
NAME=${STUDY_PG15_NAME:-study_pg15_rehearsal}
PORT=${STUDY_PG15_PORT:-58441}
PULL=0 KEEP=0 TSARG="" BUNDLE_DIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --pull) PULL=1; shift ;;
    --keep) KEEP=1; shift ;;
    --no-ts) TSARG="--no-ts"; shift ;;
    --bundle-dir) BUNDLE_DIR=$2; shift 2 ;;
    *) echo "unknown argument $1" >&2; exit 2 ;;
  esac
done
case "$NAME" in study_pg15_*) ;; *) echo "container name must start with study_pg15_" >&2; exit 2 ;; esac
if ! docker image inspect "$IMAGE" >/dev/null 2>&1; then
  if [ "$PULL" = 1 ]; then docker pull "$IMAGE"; else echo "image $IMAGE is not present locally; rerun with --pull" >&2; exit 1; fi
fi
if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then echo "container $NAME already exists; remove it first" >&2; exit 1; fi
export PGPASSWORD=postgres
cleanup() { if [ "$KEEP" = 0 ]; then docker rm -f "$NAME" >/dev/null 2>&1 || true; fi; }
trap cleanup EXIT
# The server listens on 58422 INSIDE the container (published on 127.0.0.1:$PORT only): the local modes of the bundle accept only
# host 127.0.0.1 and port 58422, which ci/adopt_rehearsal.sh reaches with `docker exec psql -h 127.0.0.1 -p 58422`.
docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres -p "127.0.0.1:$PORT:58422" "$IMAGE" postgres -D /etc/postgresql -c port=58422 >/dev/null
for i in $(seq 1 60); do
  if psql -X -At "postgresql://supabase_admin:postgres@127.0.0.1:$PORT/postgres" -c 'select 1' >/dev/null 2>&1; then break; fi
  sleep 2
done
VERSION=$(psql -X -At "postgresql://supabase_admin:postgres@127.0.0.1:$PORT/postgres" -c 'show server_version')
case "$VERSION" in 15.8*) echo "PASS: PostgreSQL $VERSION on 127.0.0.1:$PORT" ;; *) echo "FAIL: expected 15.8, got $VERSION" >&2; exit 1 ;; esac
BASE="postgresql://postgres:postgres@127.0.0.1:$PORT"
export STUDY_SCRATCH_BASE_URL=$BASE

bash "$HERE/ci/scratch_checks.sh" $TSARG

# --- adopt: scratch states 0001-0018 / 0001-0021 / ... / the whole chain without ledger are adopted by the FINAL bundle ---------------
STUDY_ADOPT_BASE=$BASE STUDY_ADOPT_CONTAINER=$NAME bash "$HERE/ci/adopt_rehearsal.sh"

# --- lock_timeout: a ROW EXCLUSIVE lock on auth.users makes 0001 fail after ~3 s, without leaving a ledger ---------------
psql -X -q "$BASE/postgres" -c "DROP DATABASE IF EXISTS study_scratch_ci_lock" -c "CREATE DATABASE study_scratch_ci_lock OWNER postgres" >/dev/null 2>&1
psql -X -q -v ON_ERROR_STOP=1 "$BASE/study_scratch_ci_lock" -f "$HERE/ci/prodlike_fixture.sql" >/dev/null 2>&1
BUNDLE=$(ls "$ROOT"/supabase/prod-apply/study_chain_*.psql)
(psql -X -q "$BASE/study_scratch_ci_lock" -c "BEGIN; LOCK TABLE auth.users IN ROW EXCLUSIVE MODE; SELECT pg_sleep(15); ROLLBACK;" >/dev/null 2>&1 &)
sleep 2
start=$(date +%s)
set +e; OUT=$(psql -X -q -v ON_ERROR_STOP=1 "$BASE/study_scratch_ci_lock" -f "$BUNDLE" 2>&1); RC=$?; set -e
secs=$(( $(date +%s) - start ))
if [ "$RC" -ne 0 ] && grep -q "lock timeout" <<<"$OUT" && [ "$secs" -le 8 ]; then echo "PASS: lock_timeout aborted 0001 after ${secs}s"; else echo "FAIL: lock_timeout (rc=$RC, ${secs}s)" >&2; echo "$OUT" | tail -3 >&2; exit 1; fi
[ "$(psql -X -At "$BASE/study_scratch_ci_lock" -c 'select count(*) from study_ops.migration_ledger')" = "0" ] && [ "$(psql -X -At "$BASE/study_scratch_ci_lock" -c "select to_regnamespace('study') is null")" = "t" ] && echo "PASS: nothing applied, ledger empty"
sleep 14
psql -X -q "$BASE/postgres" -c "DROP DATABASE IF EXISTS study_scratch_ci_lock" >/dev/null 2>&1 || true

if [ -n "$BUNDLE_DIR" ]; then
  psql -X -q "$BASE/postgres" -c "DROP DATABASE IF EXISTS study_scratch_ci_real" -c "CREATE DATABASE study_scratch_ci_real OWNER postgres" >/dev/null 2>&1
  bash "$HERE/rehearse_prod_import.sh" --url "$BASE/study_scratch_ci_real" --bundle-dir "$BUNDLE_DIR" --chain-fixture --mark --lock-check --report "${BUNDLE_DIR%/}/rehearsal-pg15.json"
fi
echo "rehearse_pg15.sh: ALL PASSED (PostgreSQL $VERSION)"
