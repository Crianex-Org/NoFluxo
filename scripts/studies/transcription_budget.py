"""Explicit single supplemental authorization; never inferred from a new path.

Original campaign cap and attempts stay intact. The supplemental cap applies only
on attempts absent from the sealed baseline; unused original funds cannot enlarge
it. No network or authorization occurs on import or a normal ledger reopen.
"""

import hashlib
import json
import time


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def _rows(db):
    return db.execute(
        "SELECT id,request_hash,packet_hash,reserved,created FROM attempts ORDER BY id"
    ).fetchall()


def limits(db):
    original = db.execute("SELECT cap FROM campaign WHERE id=1").fetchone()[0]
    tables = {
        r[0] for r in db.execute("SELECT name FROM sqlite_master WHERE type='table'")
    }
    plain = {"original_cap_microusd": original, "effective_cap_microusd": original}
    if "campaign_budget_extensions" not in tables:
        return plain
    events = db.execute(
        "SELECT id,amount,baseline_json,baseline_sha,authority_json,authority_sha FROM campaign_budget_extensions"
    ).fetchall()
    if not events:
        return plain
    if len(events) != 1:
        raise ValueError("MULTIPLE_BUDGET_EXTENSIONS_UNSUPPORTED")
    ident, amount, baseline_json, baseline_sha, authority_json, authority_sha = events[
        0
    ]
    baseline, authority = json.loads(baseline_json), json.loads(authority_json)
    if (
        digest(baseline) != baseline_sha
        or digest(authority) != authority_sha
        or authority.get("kind") != "user_explicit_budget_extension"
        or authority.get("limit_microusd") != amount
        or type(amount) is not int
        or not 0 < amount <= 15_000_000
    ):
        raise ValueError("INVALID_BUDGET_AUTHORIZATION")
    current = {r[0]: list(r) for r in _rows(db)}
    if any(current.get(row[0]) != row for row in baseline):
        raise ValueError("BUDGET_BASELINE_IDENTITY_CHANGED")
    ids = {row[0] for row in baseline}
    if len(ids) != len(baseline):
        raise ValueError("DUPLICATE_BUDGET_BASELINE")
    records = db.execute("SELECT id,coalesce(actual,reserved) FROM attempts").fetchall()
    prior = sum(cost for aid, cost in records if aid in ids)
    new = sum(cost for aid, cost in records if aid not in ids)
    return {
        **plain,
        "effective_cap_microusd": prior + amount,
        "extension_id": ident,
        "additional_cap_microusd": amount,
        "baseline_attempt_count": len(ids),
        "incremental_accounted_microusd": new,
        "incremental_remaining_microusd": amount - new,
    }


def authorize(db, ident, amount, authority):
    """Coordinator-only explicit action. Ordinary consumers call limits, not this."""
    if (
        not isinstance(ident, str)
        or not ident
        or type(amount) is not int
        or not 0 < amount <= 15_000_000
        or not isinstance(authority, dict)
        or set(authority) != {"kind", "limit_microusd", "request", "scope"}
        or authority["kind"] != "user_explicit_budget_extension"
        or authority["limit_microusd"] != amount
        or not all(
            isinstance(authority[k], str) and authority[k].strip()
            for k in ["request", "scope"]
        )
    ):
        raise ValueError("EXPLICIT_BUDGET_AUTHORITY_REQUIRED")
    db.execute("BEGIN IMMEDIATE")
    try:
        db.execute(
            """CREATE TABLE IF NOT EXISTS campaign_budget_extensions(
          id TEXT PRIMARY KEY,amount INTEGER NOT NULL,baseline_json TEXT NOT NULL,
          baseline_sha TEXT NOT NULL,authority_json TEXT NOT NULL,
          authority_sha TEXT NOT NULL,created REAL NOT NULL)"""
        )
        existing = db.execute(
            "SELECT id,amount,authority_json FROM campaign_budget_extensions"
        ).fetchall()
        if existing:
            if existing != [(ident, amount, canonical(authority))]:
                raise ValueError("BUDGET_EXTENSION_IMMUTABLE")
        else:
            if db.execute("SELECT halted FROM campaign").fetchone()[0]:
                raise ValueError("BUDGET_EXTENSION_CANNOT_CLEAR_HALT")
            baseline = [list(r) for r in _rows(db)]
            db.execute(
                "INSERT INTO campaign_budget_extensions VALUES(?,?,?,?,?,?,?)",
                (
                    ident,
                    amount,
                    canonical(baseline),
                    digest(baseline),
                    canonical(authority),
                    digest(authority),
                    time.time(),
                ),
            )
        result = limits(db)
        db.execute("COMMIT")
        return result
    except BaseException:
        db.execute("ROLLBACK")
        raise
