#!/usr/bin/env bash
# Adopt rehearsal of the generated apply bundle (-v local_mode=adopt) on SCRATCH databases.
#
#   STUDY_ADOPT_BASE=postgresql://postgres:postgres@127.0.0.1:58422 bash scripts/studies/ci/adopt_rehearsal.sh
#   STUDY_ADOPT_BASE=postgresql://postgres:postgres@127.0.0.1:58441 STUDY_ADOPT_CONTAINER=study_pg15_rehearsal \
#       bash scripts/studies/ci/adopt_rehearsal.sh
#
# The local modes of the bundle only run from host 127.0.0.1 AND port 58422 (LOCAL_GUARD). On the loopback study cluster
# (host port 58422) psql runs on the host. A throwaway PostgreSQL container (rehearse_pg15.sh) listens on 58422 INSIDE its
# own network namespace, and the adopt step runs there with `docker exec psql -h 127.0.0.1 -p 58422` (STUDY_ADOPT_CONTAINER).
# Anywhere else the script skips. It creates and drops ONLY databases named study_scratch_ci_adopt_*.
#
# Each scenario builds the state the Supabase CLI leaves behind: the raw migration files 0001..k applied one by one,
# supabase_migrations.schema_migrations filled, no study_ops ledger, and the editorial_runtime row of the local project.
# The bundle must then adopt exactly that prefix, apply the rest, and end with one ledger row per source and
# verify_chain('full') ok; a second run in ledgered mode must be a no-op.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
BASE=${STUDY_ADOPT_BASE:-postgresql://postgres:postgres@127.0.0.1:58422}
CONTAINER=${STUDY_ADOPT_CONTAINER:-}
case "$BASE" in
  postgresql://*@127.0.0.1:[0-9]*|postgresql://*@localhost:[0-9]*) ;;
  *) echo "refusing a non-loopback base URL" >&2; exit 2 ;;
esac
if [ -z "$CONTAINER" ]; then
  case "$BASE" in
    *:58422) ;;
    *) echo "SKIP: adopt rehearsal needs the loopback study cluster on port 58422 (or STUDY_ADOPT_CONTAINER)"; exit 0 ;;
  esac
else
  case "$CONTAINER" in study_pg15_*) ;; *) echo "container name must start with study_pg15_" >&2; exit 2 ;; esac
fi
export PGPASSWORD=${PGPASSWORD:-postgres}
BUNDLE=${STUDY_ADOPT_BUNDLE:-$(ls "$ROOT"/supabase/prod-apply/study_chain_*.psql)}
[ "$(echo "$BUNDLE" | wc -l)" -eq 1 ] || { echo "expected exactly one generated bundle" >&2; exit 1; }
TMP=${RUNNER_TEMP:-$(mktemp -d)}

url() { echo "$BASE/$1"; }
sql() { local db=$1; shift; psql -X -q -v ON_ERROR_STOP=1 "$(url "$db")" "$@"; }
scalar() { local db=$1; shift; psql -X -At -v ON_ERROR_STOP=1 "$(url "$db")" "$@"; }
DBS=()
cleanup() { for d in "${DBS[@]:-}"; do [ -n "$d" ] && psql -X -q "$(url postgres)" -c "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1 || true; done; }
trap cleanup EXIT
ok() { echo "PASS: $1"; }
assert_eq() { if [ "$1" = "$2" ]; then ok "$3"; else echo "FAIL: $3 (expected [$1] got [$2])" >&2; exit 1; fi; }
# the bundle in a local mode: host psql, or psql inside the container (HOST 127.0.0.1, PORT 58422 there)
local_run() { # local_run <db> <mode>
  if [ -n "$CONTAINER" ]; then
    docker exec -i -e PGPASSWORD="$PGPASSWORD" "$CONTAINER" psql -X -q -v ON_ERROR_STOP=1 -h 127.0.0.1 -p 58422 -U postgres -d "$1" -v "local_mode=$2" -f - <"$BUNDLE"
  else
    psql -X -q -v ON_ERROR_STOP=1 "$(url "$1")" -v "local_mode=$2" -f "$BUNDLE"
  fi
}
expect_fail() { # expect_fail <pattern> <command...>
  local pattern=$1; shift
  local out rc=0
  out=$("$@" 2>&1) || rc=$?
  if [ "$rc" -eq 0 ]; then echo "FAIL: expected a non-zero exit [$pattern]" >&2; exit 1; fi
  if ! grep -q -- "$pattern" <<<"$out"; then echo "FAIL: [$pattern] not in output" >&2; echo "$out" | tail -8 >&2; exit 1; fi
  echo "PASS refusal: $pattern"
}
SOURCES=$(ls "$ROOT"/supabase/migrations/20261012*_study*.sql)
N=$(echo "$SOURCES" | wc -l | tr -d ' ')

# cli_state <db> <k>: the first k raw sources applied like the Supabase CLI does (no study_ops, history in schema_migrations)
cli_state() {
  local db=$1 k=$2 f v name
  case "$db" in study_scratch_ci_adopt_*) ;; *) echo "bad scratch name $db" >&2; exit 2 ;; esac
  DBS+=("$db")
  sql postgres -c "DROP DATABASE IF EXISTS $db" >/dev/null 2>&1 || true
  sql postgres -c "CREATE DATABASE $db OWNER postgres"
  sql "$db" -f "$HERE/prodlike_fixture.sql" >/dev/null
  sql "$db" -c "CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations(version text PRIMARY KEY, statements text[], name text)"
  for f in $(echo "$SOURCES" | head -n "$k"); do
    sql "$db" -f "$f" >/dev/null
    v=$(basename "$f" | cut -d_ -f1); name=$(basename "$f" .sql | cut -d_ -f2-)
    sql "$db" -c "INSERT INTO supabase_migrations.schema_migrations(version, name, statements) VALUES ('$v', '$name', ARRAY['cli'])"
  done
  sql "$db" -c "INSERT INTO study.editorial_runtime(singleton, environment, project_id) VALUES (true, 'local', 'nofluxo-studies-local-20261012')"
}
adopted_ok() { # adopted_ok <db> <label>
  assert_eq "$N" "$(scalar "$1" -c 'SELECT count(*) FROM study_ops.migration_ledger')" "$2: ledger has $N rows"
  assert_eq "$N" "$(scalar "$1" -c 'SELECT count(*) FROM supabase_migrations.schema_migrations')" "$2: schema_migrations has $N rows"
  assert_eq "ok" "$(scalar "$1" -c "SELECT (study_ops.verify_chain('full')->>'status')")" "$2: verify_chain(full)"
  local again
  again=$(local_run "$1" ledgered 2>&1)
  if grep -q "applying" <<<"$again"; then echo "FAIL: $2: ledgered re-run applied something" >&2; exit 1; fi
  ok "$2: ledgered re-run is a no-op"
}

# --- adoptable states: 0001-0018 (case A, the shared local database before this migration), 0001-0021 (case B), 0001-0024 (a middle prefix),
# 0001-0026 (k=24), 0001-0027 (k=25), 0001-0028 (k=26) and the whole chain (body fingerprints are compared from 0027 on) ---
for k in 18 21 22 24 25 26 "$N"; do
  last=$(echo "$SOURCES" | sed -n "${k}p" | xargs basename | cut -d_ -f1)
  db="study_scratch_ci_adopt_$k"
  cli_state "$db" "$k"
  assert_eq "t" "$(scalar "$db" -c "SELECT to_regnamespace('study_ops') IS NULL")" "prefix $k (through ${last: -4}): CLI state has no ledger"
  local_run "$db" adopt >"$TMP/adopt-$k.log" 2>&1 || { tail -15 "$TMP/adopt-$k.log" >&2; echo "FAIL: adopt of prefix $k" >&2; exit 1; }
  adopted_ok "$db" "adopt of prefix $k (through ${last: -4})"
done

# --- refusals ---------------------------------------------------------------------------------------------------------------
cli_state study_scratch_ci_adopt_old 20
expect_fail "STUDY_UNSUPPORTED_LOCAL_HISTORY" local_run study_scratch_ci_adopt_old adopt
# a draft of the last migration applied by hand and recorded in the history: the bodies differ from the sources
cli_state study_scratch_ci_adopt_draft "$N"
sql study_scratch_ci_adopt_draft -c "DO \$d\$ BEGIN EXECUTE replace(pg_get_functiondef('study._comment_update_guard()'::regprocedure), 'BEGIN', 'BEGIN /* draft */'); END \$d\$"
expect_fail "STUDY_ADOPT_FINGERPRINT_MISMATCH" local_run study_scratch_ci_adopt_draft adopt
assert_eq "t" "$(scalar study_scratch_ci_adopt_draft -c "SELECT NOT EXISTS (SELECT 1 FROM study_ops.migration_ledger)")" "fingerprint mismatch left the ledger empty"
cli_state study_scratch_ci_adopt_draft2 "$N"
sql study_scratch_ci_adopt_draft2 -c "DO \$d\$ BEGIN EXECUTE replace(pg_get_functiondef('study.erase_learner_on_auth_delete()'::regprocedure), 'BEGIN', 'BEGIN /* draft */'); END \$d\$"
expect_fail "STUDY_ADOPT_FINGERPRINT_MISMATCH" local_run study_scratch_ci_adopt_draft2 adopt
# history says 0026 but its trigger is missing (only the probe sees it; 0024-0026 prefixes have no body fingerprint): FIXED prefix k=24 = through 0026
cli_state study_scratch_ci_adopt_probe 24
sql study_scratch_ci_adopt_probe -c "DROP TRIGGER study_erase_learner_before_auth_delete ON auth.users"
expect_fail "STUDY_ADOPT_PROBE_FAILED (0026 objects missing)" local_run study_scratch_ci_adopt_probe adopt
echo "adopt_rehearsal.sh: ALL PASSED"
