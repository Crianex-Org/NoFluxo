#!/usr/bin/env bash
# Scratch-database checks of the generated apply bundle, the content importer, the comment-safety and the account-erasure tests (CI and local).
#
#   bash scripts/studies/ci/scratch_checks.sh [--no-ts]
#
# Creates and drops ONLY databases named study_scratch_ci_* on a loopback cluster
# (default postgresql://postgres:postgres@127.0.0.1:58422). Never touches the `postgres` database, the shared
# study data or any remote host. --no-ts skips the TypeScript synthetic bundles (needs backend/node_modules).
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../../.." && pwd)
BASE=${STUDY_SCRATCH_BASE_URL:-postgresql://postgres:postgres@127.0.0.1:58422}
case "$BASE" in
  postgresql://*@127.0.0.1:[0-9]*|postgresql://*@localhost:[0-9]*) ;;
  *) echo "refusing a non-loopback base URL" >&2; exit 2 ;;
esac
RUN_TS=1
[ "${1:-}" = "--no-ts" ] && RUN_TS=0
export PGPASSWORD=${PGPASSWORD:-postgres}
TMP=${RUNNER_TEMP:-$(mktemp -d)}
BUNDLE=$(ls "$ROOT"/supabase/prod-apply/study_chain_*.psql)
[ "$(echo "$BUNDLE" | wc -l)" -eq 1 ] || { echo "expected exactly one generated bundle" >&2; exit 1; }
# one ledger row per migration source (the bundle is checked against the sources by --check below)
NMIG=$(ls "$ROOT"/supabase/migrations/20261012*_study*.sql | wc -l | tr -d ' ')

url() { echo "$BASE/$1"; }
sql() { local db=$1; shift; psql -X -q -v ON_ERROR_STOP=1 "$(url "$db")" "$@"; }
scalar() { local db=$1; shift; psql -X -At -v ON_ERROR_STOP=1 "$(url "$db")" "$@"; }
DBS=()
cleanup() { for d in "${DBS[@]:-}"; do [ -n "$d" ] && psql -X -q "$(url postgres)" -c "DROP DATABASE IF EXISTS $d" >/dev/null 2>&1 || true; done; }
trap cleanup EXIT
newdb() { # newdb <name> [template]
  case "$1" in study_scratch_ci_*) ;; *) echo "bad scratch name $1" >&2; exit 2 ;; esac
  DBS+=("$1")
  sql postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1 || true
  if [ -z "${2:-}" ]; then sql postgres -c "CREATE DATABASE $1 OWNER postgres"; return; fi
  # CREATE DATABASE ... TEMPLATE needs the template idle; background workers may hold a session for a moment.
  local attempt
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    if sql postgres -c "CREATE DATABASE $1 TEMPLATE $2 OWNER postgres" 2>/dev/null; then return; fi
    sleep 3
  done
  sql postgres -c "CREATE DATABASE $1 TEMPLATE $2 OWNER postgres"
}
# The marker is inert (and its creation refused here) outside a database named study_scratch_*.
MARK_GUARD="DO \$g\$ BEGIN IF current_database() NOT LIKE 'study\\_scratch\\_%' THEN RAISE EXCEPTION 'STUDY_SCRATCH_MARK_REFUSED (%)', current_database(); END IF; END \$g\$;"
MARK_TABLE="CREATE TABLE study_ops.scratch_marker(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton)); INSERT INTO study_ops.scratch_marker VALUES(true); ALTER TABLE study_ops.scratch_marker ENABLE ROW LEVEL SECURITY; REVOKE ALL ON study_ops.scratch_marker FROM PUBLIC, anon, authenticated, service_role;"
mark() { sql "$1" -c "$MARK_GUARD $MARK_TABLE"; }
newdb_plain() { # newdb_plain <name> <template>: a database whose name is NOT study_scratch_* (to prove the marker is inert there)
  case "$1" in study_ci_plain_*) ;; *) echo "bad plain name $1" >&2; exit 2 ;; esac
  DBS+=("$1")
  sql postgres -c "DROP DATABASE IF EXISTS $1" >/dev/null 2>&1 || true
  local attempt
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    if sql postgres -c "CREATE DATABASE $1 TEMPLATE $2 OWNER postgres" 2>/dev/null; then return; fi
    sleep 3
  done
  sql postgres -c "CREATE DATABASE $1 TEMPLATE $2 OWNER postgres"
}
expect_fail() { # expect_fail <pattern> <command...>
  local pattern=$1; shift
  local out rc=0
  out=$("$@" 2>&1) || rc=$?
  if [ "$rc" -eq 0 ]; then echo "FAIL: expected a non-zero exit [$pattern]" >&2; echo "$out" | tail -5 >&2; exit 1; fi
  if ! grep -q -- "$pattern" <<<"$out"; then echo "FAIL: [$pattern] not in output" >&2; echo "$out" | tail -8 >&2; exit 1; fi
  echo "PASS refusal: $pattern"
}
ok() { echo "PASS: $1"; }
assert_eq() { # assert_eq <expected> <actual> <label>
  if [ "$1" = "$2" ]; then ok "$3"; else echo "FAIL: $3 (expected [$1] got [$2])" >&2; exit 1; fi
}

# --- 0. the committed bundle is the regeneration of the migrations --------------------------------------------
python3 "$HERE/../build_prod_apply.py" --check >/dev/null && ok "build_prod_apply.py --check"

# --- 1. prod-like scratch database: fixture, bundle, idempotent re-application ----------------------------------
newdb study_scratch_ci_chain
sql study_scratch_ci_chain -f "$HERE/prodlike_fixture.sql"
psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$BUNDLE" >"$TMP/bundle-first.log"
assert_eq "$NMIG" "$(scalar study_scratch_ci_chain -c 'SELECT count(*) FROM study_ops.migration_ledger')" "ledger has $NMIG rows after the bundle"
assert_eq "ok" "$(scalar study_scratch_ci_chain -c "SELECT (study_ops.verify_chain('full')->>'status')")" "verify_chain(full)"
assert_eq "vector(512)" "$(scalar study_scratch_ci_chain -c "SELECT format_type(atttypid,atttypmod) FROM pg_attribute WHERE attrelid='study.search_vectors'::regclass AND attname='embedding'")" "embedding column uses public.vector (vector stays in public)"
psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$BUNDLE" >"$TMP/bundle-second.log"
if grep -q "applying" "$TMP/bundle-second.log"; then echo "FAIL: second application applied something" >&2; exit 1; fi
ok "re-running the bundle is a no-op"

# --- 2. refusals (nothing is created or altered) ----------------------------------------------------------------------
expect_fail "STUDY_INVALID_LOCAL_MODE" psql -X -q -v ON_ERROR_STOP=1 -v local_mode=nonsense "$(url study_scratch_ci_chain)" -f "$BUNDLE"
# local modes only exist for the local study cluster (127.0.0.1:58422 with an editorial_runtime row)
case "$BASE" in
  *:58422) LOCAL_REFUSAL=STUDY_LOCAL_RUNTIME_REQUIRED ;;
  *) LOCAL_REFUSAL=STUDY_LOCAL_HOST_REQUIRED ;;
esac
expect_fail "$LOCAL_REFUSAL" psql -X -q -v ON_ERROR_STOP=1 -v local_mode=adopt "$(url study_scratch_ci_chain)" -f "$BUNDLE"
expect_fail "$LOCAL_REFUSAL" psql -X -q -v ON_ERROR_STOP=1 -v local_mode=ledgered "$(url study_scratch_ci_chain)" -f "$BUNDLE"
assert_eq "$NMIG" "$(scalar study_scratch_ci_chain -c 'SELECT count(*) FROM study_ops.migration_ledger')" "refusals left the ledger untouched"
newdb study_scratch_ci_tamper study_scratch_ci_chain
sql study_scratch_ci_tamper -c "UPDATE study_ops.migration_ledger SET source_sha256=repeat('0',64) WHERE version='202610120007'"
expect_fail "STUDY_MIGRATION_SHA_MISMATCH" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_tamper)" -f "$BUNDLE"
newdb study_scratch_ci_noledger study_scratch_ci_chain
sql study_scratch_ci_noledger -c "DELETE FROM study_ops.migration_ledger"
expect_fail "STUDY_SCHEMA_WITHOUT_LEDGER" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_noledger)" -f "$BUNDLE"
newdb study_scratch_ci_raw study_scratch_ci_chain
psql -X -q "$(url study_scratch_ci_raw)" -1 -f "$ROOT/supabase/migrations/202610120002_study_adoption_scope.sql" >/dev/null 2>&1 || true
expect_fail "STUDY_VERIFY_CHAIN_FAILED" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_raw)" -c "SELECT study_ops.verify_chain('full')"

# --- 2b. prod-mode prelude: it refuses a database that does not look like hosted NoFluxo, BEFORE any DDL -------------------------
# (a) public.admins without RLS: refused in prod mode; a scratch-only bare rehearsal (-v allow_bare=1) lets 0019 enable RLS
newdb study_scratch_ci_admins
sql study_scratch_ci_admins -f "$HERE/prodlike_fixture.sql" >/dev/null 2>&1
sql study_scratch_ci_admins -c "ALTER TABLE public.admins DISABLE ROW LEVEL SECURITY; GRANT ALL ON public.admins TO anon, authenticated;"
expect_fail "STUDY_PRELUDE_ADMINS_WITHOUT_RLS" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_admins)" -f "$BUNDLE"
assert_eq "t" "$(scalar study_scratch_ci_admins -c "SELECT to_regnamespace('study_ops') IS NULL AND to_regnamespace('study') IS NULL")" "prod-mode refusal created nothing (no study_ops, no study)"
psql -X -q -v ON_ERROR_STOP=1 -v allow_bare=1 "$(url study_scratch_ci_admins)" -f "$BUNDLE" >/dev/null
assert_eq "t" "$(scalar study_scratch_ci_admins -c "SELECT relrowsecurity FROM pg_class WHERE oid='public.admins'::regclass")" "0019 enabled RLS on public.admins (allow_bare scratch path)"
assert_eq "t" "$(scalar study_scratch_ci_admins -c "SELECT NOT has_table_privilege('anon','public.admins','SELECT') AND NOT has_table_privilege('authenticated','public.admins','SELECT')")" "0019 revoked anon/authenticated on public.admins"
# (b) hosted-like admins (RLS already on, client grants untouched): 0019 is a no-op there
assert_eq "t" "$(scalar study_scratch_ci_chain -c "SELECT relrowsecurity FROM pg_class WHERE oid='public.admins'::regclass")" "RLS stays enabled on the prod-like public.admins"
# (c) pgvector not in public: moved to extensions, or not installed at all
newdb study_scratch_ci_vecmoved
sql study_scratch_ci_vecmoved -f "$HERE/prodlike_fixture.sql" >/dev/null 2>&1
sql study_scratch_ci_vecmoved -c "ALTER EXTENSION vector SET SCHEMA extensions"
expect_fail "STUDY_PRELUDE_VECTOR_NOT_IN_PUBLIC (extensions)" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_vecmoved)" -f "$BUNDLE"
newdb study_scratch_ci_novec
sql study_scratch_ci_novec -f "$HERE/prodlike_fixture.sql" >/dev/null 2>&1
sql study_scratch_ci_novec -c "DROP EXTENSION vector"
expect_fail "STUDY_PRELUDE_VECTOR_NOT_IN_PUBLIC (not installed)" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_novec)" -f "$BUNDLE"
# (d) bare database: no pgvector, no public.admins, only auth.users + pgcrypto in extensions
newdb study_scratch_ci_bare
sql study_scratch_ci_bare -c "CREATE SCHEMA extensions; GRANT USAGE ON SCHEMA extensions TO anon, authenticated, service_role; CREATE EXTENSION pgcrypto WITH SCHEMA extensions; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY)"
expect_fail "STUDY_PRELUDE_ADMINS_MISSING" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_bare)" -f "$BUNDLE"
psql -X -q -v ON_ERROR_STOP=1 -v allow_bare=1 "$(url study_scratch_ci_bare)" -f "$BUNDLE" >/dev/null
assert_eq "extensions" "$(scalar study_scratch_ci_bare -c "SELECT extnamespace::regnamespace FROM pg_extension WHERE extname='vector'")" "bare database: vector created in extensions"
assert_eq "extensions" "$(scalar study_scratch_ci_bare -c "SELECT vector_schema FROM study_ops.baseline")" "bare database: baseline updated inside the 0014 transaction"
assert_eq "t" "$(scalar study_scratch_ci_bare -c "SELECT relrowsecurity FROM pg_class WHERE oid='public.admins'::regclass")" "bare database: 0013 created public.admins and 0019 enabled RLS"
assert_eq "ok" "$(scalar study_scratch_ci_bare -c "SELECT (study_ops.verify_chain('full')->>'status')")" "bare database: verify_chain(full)"
# (e) allow_bare is honoured only in a study_scratch_* database
newdb_plain study_ci_plain_bare study_scratch_ci_novec
expect_fail "STUDY_PRELUDE_ALLOW_BARE_REQUIRES_SCRATCH_DATABASE" psql -X -q -v ON_ERROR_STOP=1 -v allow_bare=1 "$(url study_ci_plain_bare)" -f "$BUNDLE"
# (f) a ledger that knows a version the bundle does not (an older bundle must not downgrade study_ops)
newdb study_scratch_ci_newer study_scratch_ci_chain
sql study_scratch_ci_newer -c "INSERT INTO study_ops.migration_ledger(version, source_sha256) VALUES ('202610129999', repeat('a',64))"
BEFORE_FN=$(scalar study_scratch_ci_newer -c "SELECT md5(prosrc) FROM pg_proc WHERE oid='study_ops.verify_chain(text)'::regprocedure")
expect_fail "STUDY_PRELUDE_LEDGER_NEWER_THAN_BUNDLE (202610129999)" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_newer)" -f "$BUNDLE"
assert_eq "$BEFORE_FN" "$(scalar study_scratch_ci_newer -c "SELECT md5(prosrc) FROM pg_proc WHERE oid='study_ops.verify_chain(text)'::regprocedure")" "refused ledger-newer bundle left verify_chain untouched"
# (g) the scratch marker in prod mode (it would switch off the CGU constants and admit dry/synthetic bundles)
newdb study_scratch_ci_marked study_scratch_ci_chain
mark study_scratch_ci_marked
expect_fail "STUDY_PRELUDE_SCRATCH_MARKER_PRESENT" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_marked)" -f "$BUNDLE"
# (h) the marker is inert outside study_scratch_*: refused at creation, ignored by verify_chain when created by hand
newdb_plain study_ci_plain_chain study_scratch_ci_chain
expect_fail "STUDY_SCRATCH_MARK_REFUSED" mark study_ci_plain_chain
sql study_ci_plain_chain -c "$MARK_TABLE"
assert_eq "false" "$(scalar study_ci_plain_chain -c "SELECT (study_ops.verify_chain('full')->>'scratch')")" "a hand-made marker in a non-scratch database is ignored by verify_chain"
sql study_ci_plain_chain -c "CREATE OR REPLACE FUNCTION study._cgu_subject_id() RETURNS uuid LANGUAGE sql IMMUTABLE SET search_path='' AS \$\$ SELECT '11111111-1111-1111-1111-111111111111'::uuid \$\$"
expect_fail "cgu_subject_id" psql -X -q -v ON_ERROR_STOP=1 "$(url study_ci_plain_chain)" -c "SELECT study_ops.verify_chain('full')"

# --- 3. importer tests (marker present = scratch) ----------------------------------------------------------------------------
newdb study_scratch_ci_import study_scratch_ci_chain
mark study_scratch_ci_import
psql -X -v ON_ERROR_STOP=1 "$(url study_scratch_ci_import)" -f "$ROOT/scripts/studies/test_content_import.sql" >"$TMP/test-content-import.log" 2>&1 \
  || { echo "FAIL: test_content_import.sql exited non-zero" >&2; tail -20 "$TMP/test-content-import.log" >&2; exit 1; }
grep -q "ALL PASSED" "$TMP/test-content-import.log" || { echo "FAIL: test_content_import.sql" >&2; tail -20 "$TMP/test-content-import.log" >&2; exit 1; }
ok "test_content_import.sql ($(grep -c 'PASS' "$TMP/test-content-import.log") checks)"
expect_fail "TEST_REQUIRES_SCRATCH_MARKER" psql -X -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$ROOT/scripts/studies/test_content_import.sql"
expect_fail "TEST_REQUIRES_SCRATCH_MARKER" psql -X -v ON_ERROR_STOP=1 "$(url study_ci_plain_chain)" -f "$ROOT/scripts/studies/test_content_import.sql"

# --- 3b. comment-safety tests (0027): guard, report/queue/suspension functions, Auth erasure, study_learner policies ------------------
# One transaction, rolled back: it runs in the chain database itself. It refuses outside study_scratch_* databases.
psql -X -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$ROOT/scripts/studies/test_comment_safety.sql" >"$TMP/test-comment-safety.log" 2>&1 \
  || { echo "FAIL: test_comment_safety.sql exited non-zero" >&2; tail -20 "$TMP/test-comment-safety.log" >&2; exit 1; }
grep -q "ALL PASSED" "$TMP/test-comment-safety.log" || { echo "FAIL: test_comment_safety.sql" >&2; tail -20 "$TMP/test-comment-safety.log" >&2; exit 1; }
ok "test_comment_safety.sql ($(grep -c 'PASS' "$TMP/test-comment-safety.log") checks)"
expect_fail "TEST_REQUIRES_SCRATCH_DATABASE" psql -X -v ON_ERROR_STOP=1 "$(url study_ci_plain_chain)" -f "$ROOT/scripts/studies/test_comment_safety.sql"

# --- 3c. account-erasure tests (0029): refusals, immutability, counts, batches, authorship transfer, Auth DELETE ------------------------
# One transaction, rolled back, in the chain database itself. It refuses outside study_scratch_* databases.
psql -X -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$ROOT/scripts/studies/test_account_erasure.sql" >"$TMP/test-account-erasure.log" 2>&1 \
  || { echo "FAIL: test_account_erasure.sql exited non-zero" >&2; tail -20 "$TMP/test-account-erasure.log" >&2; exit 1; }
grep -q "ALL PASSED" "$TMP/test-account-erasure.log" || { echo "FAIL: test_account_erasure.sql" >&2; tail -20 "$TMP/test-account-erasure.log" >&2; exit 1; }
ok "test_account_erasure.sql ($(grep -c 'PASS' "$TMP/test-account-erasure.log") checks)"
expect_fail "TEST_REQUIRES_SCRATCH_DATABASE" psql -X -v ON_ERROR_STOP=1 "$(url study_ci_plain_chain)" -f "$ROOT/scripts/studies/test_account_erasure.sql"
# two connections (plan 8.2): B likes a comment of A while the erasure of A holds the FOR UPDATE on A's comments; B waits, fails with 23503
# after the commit, and the erasure itself does not fail. The data is committed, so it runs in a database of its own.
newdb study_scratch_ci_conc study_scratch_ci_chain
sql study_scratch_ci_conc <<'SQL' >/dev/null
INSERT INTO auth.users(id, email) VALUES ('c1000000-0000-4000-8000-00000000000a', 'ca@x'), ('c1000000-0000-4000-8000-00000000000b', 'cb@x');
INSERT INTO study.subjects(id, slug, title, kind) VALUES ('c5000000-0000-4000-8000-000000000001', 'conc-test', 'conc', 'university');
INSERT INTO study.content_items(id, kind, origin) VALUES ('c3000000-0000-4000-8000-000000000001', 'theory', 'human_authored');
INSERT INTO study.content_revisions(id, item_id, kind, revision_no, payload, author_label)
  VALUES ('c2000000-0000-4000-8000-000000000001', 'c3000000-0000-4000-8000-000000000001', 'theory', 1, '{}', 'test');
INSERT INTO study.comments(id, user_id, subject_id, item_id, revision_id, body, status, request_hash)
  VALUES ('c4000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000a', 'c5000000-0000-4000-8000-000000000001',
          'c3000000-0000-4000-8000-000000000001', 'c2000000-0000-4000-8000-000000000001', 'body', 'visible', 'h1');
SQL
( sql study_scratch_ci_conc >"$TMP/conc-erase.log" 2>&1 <<'SQL'
BEGIN;
SELECT (study.apagar_dados_da_conta('c1000000-0000-4000-8000-00000000000a')->>'comments')::int AS comments_erased;
SELECT pg_sleep(4);
COMMIT;
SQL
) &
ERASE_PID=$!
sleep 1.5
LIKE_START=$(date +%s)
LIKE_OUT=$(psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_conc)" -c "INSERT INTO study.comment_likes(comment_id, user_id) VALUES ('c4000000-0000-4000-8000-0000000000a1', 'c1000000-0000-4000-8000-00000000000b')" 2>&1 || true)
LIKE_SECS=$(( $(date +%s) - LIKE_START ))
wait "$ERASE_PID" || { echo "FAIL: the erasure of A failed while B liked" >&2; cat "$TMP/conc-erase.log" >&2; exit 1; }
grep -q "violates foreign key constraint" <<<"$LIKE_OUT" && [ "$LIKE_SECS" -ge 1 ] \
  || { echo "FAIL: the like of B should wait for the erasure and fail with 23503 (waited ${LIKE_SECS}s): $LIKE_OUT" >&2; exit 1; }
ok "concurrency: the like of B waited ${LIKE_SECS}s for the erasure of A and failed with a foreign-key violation; the erasure committed"
assert_eq "0" "$(scalar study_scratch_ci_conc -c "SELECT count(*) FROM study.comments WHERE user_id='c1000000-0000-4000-8000-00000000000a'")" "concurrency: the comment of A is gone"
assert_eq "0" "$(scalar study_scratch_ci_conc -c "SELECT count(*) FROM study.comment_likes")" "concurrency: no like of B survived"

# --- 4. synthetic bundles exported by the TypeScript builder (both variants) ----------------------------------------------------
if [ "$RUN_TS" = "1" ]; then
  for variant in plain lineage; do
    out="$TMP/synthetic-$variant"
    (cd "$ROOT/backend" && npx tsx ../scripts/studies/ci/build_synthetic_bundle.ts --out "$out" --variant "$variant" >/dev/null)
    sha=$(tr -d ' \n' <"$out/bundle.sha256")
    # refused in a database without the scratch marker, whatever its other state
    expect_fail "STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED" psql -X -q -v ON_ERROR_STOP=1 -v mode=dry_run "$(url study_scratch_ci_chain)" -f "$out/load.psql"
    # ... and in a database NOT named study_scratch_*, even with a hand-made marker, and the constants file refuses there too
    expect_fail "STUDY_IMPORT_UNVALIDATED_BUNDLE_REFUSED" psql -X -q -v ON_ERROR_STOP=1 -v mode=dry_run "$(url study_ci_plain_chain)" -f "$out/load.psql"
    expect_fail "STUDY_SCRATCH_CONSTANTS_REFUSED" psql -X -q -v ON_ERROR_STOP=1 "$(url study_ci_plain_chain)" -f "$out/scratch_constants.sql"
    expect_fail "STUDY_SCRATCH_CONSTANTS_REFUSED" psql -X -q -v ON_ERROR_STOP=1 "$(url study_scratch_ci_chain)" -f "$out/scratch_constants.sql"
    db="study_scratch_ci_syn_$variant"
    newdb "$db" study_scratch_ci_chain
    mark "$db"
    sql "$db" -f "$out/scratch_constants.sql"
    expect_fail "STUDY_IMPORT_DRY_RUN_COMPLETE" psql -X -q -v ON_ERROR_STOP=1 -v mode=dry_run "$(url "$db")" -f "$out/load.psql"
    assert_eq "0" "$(scalar "$db" -c 'SELECT count(*) FROM study.content_imports')" "$variant: dry run leaves no rows"
    psql -X -q -v ON_ERROR_STOP=1 -v mode=apply "$(url "$db")" -f "$out/load.psql" >/dev/null
    assert_eq "ok" "$(scalar "$db" -c "SELECT (study.verify_content_import('$sha')->>'status')")" "$variant: apply + verify_content_import"
    again=$(psql -X -At -v ON_ERROR_STOP=1 -v mode=apply "$(url "$db")" -f "$out/load.psql")
    grep -q already_imported <<<"$again" || { echo "FAIL: $variant second apply: $again" >&2; exit 1; }
    ok "$variant: second apply is already_imported"
    again=$(psql -X -At -v ON_ERROR_STOP=1 -v mode=dry_run "$(url "$db")" -f "$out/load.psql")
    grep -q already_imported <<<"$again" || { echo "FAIL: $variant dry_run of an imported bundle: $again" >&2; exit 1; }
    ok "$variant: dry_run of an already imported bundle returns already_imported with exit 0"
  done
else
  echo "SKIP: TypeScript synthetic bundles (--no-ts)"
fi
# --- 5. adopt of CLI-applied prefixes by the final bundle (local modes accept only 127.0.0.1:58422; skipped elsewhere) -----------------
STUDY_ADOPT_BASE="$BASE" bash "$HERE/adopt_rehearsal.sh"
echo "scratch_checks.sh: ALL PASSED"
