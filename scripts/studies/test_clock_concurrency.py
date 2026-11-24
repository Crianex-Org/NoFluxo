#!/usr/bin/env python3
"""Verify the transactional publication clock on the exact local DB; rollback only."""
import json
import os
import select
import subprocess
import time
import uuid

from load_fixtures import CONTAINER, guard_container

COMMAND = [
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
]


def sql(statement):
    result = subprocess.run(
        COMMAND, input=statement, text=True, capture_output=True, timeout=10, check=True
    )
    return result.stdout.strip()


def line(proc):
    if not select.select([proc.stdout], [], [], 10)[0]:
        raise TimeoutError("Local clock session did not return its handshake.")
    value = proc.stdout.readline().strip()
    if not value:
        raise RuntimeError("Local clock session returned no clock value.")
    return int(value)


def session(name, entity):
    proc = subprocess.Popen(
        COMMAND,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
    )
    proc.stdin.write(
        "SET statement_timeout='8s'; SET idle_in_transaction_session_timeout='8s'; "
        f"SET application_name='{name}'; BEGIN; "
        f"SELECT study._advance_clock('test.concurrent.rollback','{entity}'::uuid);\n"
    )
    proc.stdin.flush()
    return proc


def main():
    if os.environ.get("DOCKER_HOST", "").startswith(
        ("tcp:", "ssh:", "http:", "https:")
    ):
        raise RuntimeError("Remote Docker hosts are forbidden.")
    endpoint = subprocess.run(
        ["docker", "context", "inspect", "--format", "{{json .Endpoints.docker.Host}}"],
        text=True,
        capture_output=True,
        check=True,
        timeout=10,
    ).stdout
    if not json.loads(endpoint).startswith("unix://"):
        raise RuntimeError("A local Unix-socket Docker context is required.")
    guard_container()
    baseline = int(
        sql("SELECT committed_seq FROM study.catalog_clock WHERE singleton;")
    )
    entity = str(uuid.uuid4())
    name = "study_clock_test_" + uuid.uuid4().hex
    a = b = None
    try:
        a = session(name + "_a", entity)
        a_value = line(a)
        assert a_value == baseline + 1, "A did not increment the provisional clock."
        visibility = sql(
            f"SELECT committed_seq,(SELECT count(*) FROM study.catalog_publications "
            f"WHERE entity_id='{entity}'::uuid) FROM study.catalog_clock WHERE singleton;"
        )
        assert (
            visibility == f"{baseline}|0"
        ), "Uncommitted clock or publication became visible."
        b = session(name + "_b", entity)
        deadline = time.monotonic() + 5
        while (
            sql(
                f"SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE application_name='{name}_b' "
                "AND wait_event_type='Lock');"
            )
            != "t"
        ):
            if time.monotonic() >= deadline:
                raise TimeoutError("B was not observed waiting for the clock lock.")
        assert not select.select([b.stdout], [], [], 0)[
            0
        ], "B advanced before A released its lock."
        a.stdin.write("SELECT pg_sleep(2); ROLLBACK;\n")
        a.stdin.flush()
        a.communicate(timeout=10)
        assert a.returncode == 0, "Session A failed."
        b_value = line(b)
        assert b_value == baseline + 1, "Rolled-back sequence was not reused by B."
        b.stdin.write("ROLLBACK;\n")
        b.stdin.flush()
        b.communicate(timeout=10)
        assert b.returncode == 0, "Session B failed."
        final = sql(
            f"SELECT committed_seq,(SELECT count(*) FROM study.catalog_publications "
            f"WHERE entity_id='{entity}'::uuid) FROM study.catalog_clock WHERE singleton;"
        )
        assert (
            final == f"{baseline}|0"
        ), "Rollback did not restore clock/publication state."
        print(
            json.dumps(
                {
                    "test": "catalog_clock_concurrency",
                    "passed": True,
                    "baseline": baseline,
                    "a_provisional": a_value,
                    "b_provisional": b_value,
                    "uncommitted_invisible": True,
                    "b_lock_wait_observed": True,
                    "final_clock": baseline,
                    "test_publications_remaining": 0,
                }
            )
        )
    finally:
        for proc in (a, b):
            if proc is not None and proc.poll() is None:
                try:
                    proc.communicate(input="ROLLBACK;\n", timeout=10)
                except (subprocess.TimeoutExpired, BrokenPipeError, ValueError):
                    proc.terminate()
                    try:
                        proc.communicate(timeout=2)
                    except subprocess.TimeoutExpired:
                        proc.kill()
                        proc.communicate()


if __name__ == "__main__":
    main()
