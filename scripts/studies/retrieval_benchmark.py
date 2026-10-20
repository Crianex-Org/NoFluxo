#!/usr/bin/env python3
"""Local, exact retrieval evaluation; consumes embeddings, never calls providers."""
import argparse
import hashlib
import json
import math
import os
import statistics
import subprocess
import time
import unicodedata
from pathlib import Path

KS = (1, 5, 10, 20)
KINDS = {
    "topic": ["topic"],
    "topics": ["topic"],
    "question": ["question"],
    "questions": ["question"],
    "theory": ["theory"],
    "all": ["topic", "question", "theory"],
}


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key: " + key)
        result[key] = value
    return result


def load_json(path):
    return json.loads(
        Path(path).read_text(encoding="utf-8"), object_pairs_hook=strict_object
    )


def norm_query(text):
    return " ".join(unicodedata.normalize("NFKC", text).casefold().split())


def eligible(document, query):
    return document["kind"] in query["kinds"] and (
        not query["subject_keys"]
        or bool(set(document["subject_keys"]) & set(query["subject_keys"]))
    )


def validate(corpus, gold):
    docs = corpus["documents"]
    if not docs:
        raise ValueError("Empty corpus")
    by_id = {}
    known_subjects = set()
    for doc in docs:
        if doc["id"] in by_id or doc["kind"] not in KINDS["all"]:
            raise ValueError("Duplicate document ID or unknown kind")
        if not all(
            isinstance(doc.get(k), str) and doc[k]
            for k in ("id", "text", "topic_key", "revision_id", "projection_hash")
        ):
            raise ValueError("Invalid required document metadata")
        if not isinstance(doc.get("subject_keys"), list) or not all(
            isinstance(s, str) for s in doc["subject_keys"]
        ):
            raise ValueError("Invalid document subjects")
        known_subjects.update(doc["subject_keys"])
        by_id[doc["id"]] = doc
    ids, seen_queries, families = set(), set(), {}
    for query in gold:
        if query["id"] in ids:
            raise ValueError("Duplicate query ID: " + query["id"])
        ids.add(query["id"])
        if query["split"] not in ("dev", "test") or query["search_kind"] not in KINDS:
            raise ValueError("Unknown split/search_kind")
        if not all(
            isinstance(query.get(k), str) and query[k].strip()
            for k in ("id", "family_key", "stratum", "query", "rationale")
        ):
            raise ValueError("Missing gold metadata")
        for field in ("expected_doc_ids", "forbidden_doc_ids", "subject_keys"):
            if not isinstance(query.get(field), list) or not all(
                isinstance(x, str) for x in query[field]
            ):
                raise ValueError("Invalid gold list: " + field)
            if len(set(query[field])) != len(query[field]):
                raise ValueError("Duplicate gold labels: " + field)
        if not set(query["subject_keys"]) <= known_subjects:
            raise ValueError("Gold uses unknown subject")
        query["kinds"] = KINDS[query["search_kind"]]
        identity = (
            norm_query(query["query"]),
            tuple(query["kinds"]),
            tuple(sorted(query["subject_keys"])),
        )
        if identity in seen_queries:
            raise ValueError("Repeated normalized query in the same scope")
        seen_queries.add(identity)
        family = query["family_key"]
        if family in families and families[family] != query["split"]:
            raise ValueError("Family leaked between dev and test: " + family)
        families[family] = query["split"]
        expected, forbidden = set(query["expected_doc_ids"]), set(
            query["forbidden_doc_ids"]
        )
        if expected & forbidden or not (expected | forbidden) <= by_id.keys():
            raise ValueError("Overlapping labels or unresolved document IDs")
        if any(not eligible(by_id[doc_id], query) for doc_id in expected):
            raise ValueError("Expected document outside gold kind/subject scope")
    if not gold:
        raise ValueError("Empty gold set")
    return by_id


def ranking_metrics(ranked_ids, expected):
    if len(set(ranked_ids)) != len(ranked_ids):
        raise ValueError("Duplicate result IDs")
    relevant = set(expected)
    if not relevant:
        return None
    result = {}
    for k in KS:
        found = sum(doc_id in relevant for doc_id in ranked_ids[:k])
        result["recall@" + str(k)] = found / len(relevant)
        result["hit@" + str(k)] = float(found > 0)
        dcg = sum(
            1 / math.log2(i + 2)
            for i, doc_id in enumerate(ranked_ids[:k])
            if doc_id in relevant
        )
        ideal = sum(1 / math.log2(i + 2) for i in range(min(k, len(relevant))))
        result["ndcg@" + str(k)] = dcg / ideal
    result["mrr@50"] = next(
        (1 / (i + 1) for i, doc_id in enumerate(ranked_ids[:50]) if doc_id in relevant),
        0.0,
    )
    return result


def cosine_rank(docs, query, document_vectors, query_vector, limit=50):
    qnorm = math.sqrt(sum(x * x for x in query_vector))
    if not qnorm:
        raise ValueError("Zero query vector")
    scores = []
    for doc in docs:
        if not eligible(doc, query):
            continue
        vector = document_vectors[doc["id"]]
        dnorm = math.sqrt(sum(x * x for x in vector))
        if not dnorm:
            raise ValueError("Zero document vector")
        score = sum(x * y for x, y in zip(vector, query_vector)) / (dnorm * qnorm)
        scores.append({"id": doc["id"], "score": max(-1.0, min(1.0, score))})
    return sorted(scores, key=lambda x: (-x["score"], x["id"]))[:limit]


def rrf_rank(lexical, semantic, k=60, limit=50):
    scores = {}
    for branch in (lexical, semantic):
        for index, result in enumerate(branch):
            scores[result["id"]] = scores.get(result["id"], 0.0) + 1 / (k + index + 1)
    return [
        {"id": doc_id, "score": score}
        for doc_id, score in sorted(scores.items(), key=lambda x: (-x[1], x[0]))[:limit]
    ]


def decisions(rows, threshold):
    tp = tn = fp = fn = 0
    for row in rows:
        truth = row["positive"]
        accepted = row["score"] is not None and row["score"] >= threshold
        if truth and accepted:
            tp += 1
        elif truth:
            fn += 1
        elif accepted:
            fp += 1
        else:
            tn += 1
    tpr = tp / (tp + fn) if tp + fn else None
    tnr = tn / (tn + fp) if tn + fp else None
    return {
        "true_accept": tp,
        "true_abstain": tn,
        "false_accept": fp,
        "false_abstain": fn,
        "positive_count": tp + fn,
        "negative_count": tn + fp,
        "precision": tp / (tp + fp) if tp + fp else 0.0,
        "recall": tpr,
        "specificity": tnr,
        "balanced_accuracy": (
            (tpr + tnr) / 2 if tpr is not None and tnr is not None else None
        ),
    }


def calibrate(dev_rows):
    if not any(r["positive"] for r in dev_rows) or not any(
        not r["positive"] for r in dev_rows
    ):
        return {"status": "insufficient_dev_classes", "threshold": None}
    scores = sorted(set(r["score"] for r in dev_rows if r["score"] is not None))
    if not scores:
        return {"status": "no_dev_candidates", "threshold": None}
    # Values just above the maximum allow reject-all; all cut points use DEV only.
    thresholds = (
        [scores[0]]
        + [(a + b) / 2 for a, b in zip(scores, scores[1:])]
        + [math.nextafter(scores[-1], math.inf)]
    )
    candidates = [
        (decisions(dev_rows, threshold), threshold) for threshold in thresholds
    ]
    metrics, threshold = max(
        candidates,
        key=lambda x: (
            x[0]["balanced_accuracy"],
            x[0]["precision"],
            x[0]["recall"],
            x[1],
        ),
    )
    return {
        "status": "dev_frozen",
        "threshold": threshold,
        "target": "query_has_relevant_document_not_top1_correctness",
        "objective": "maximum_dev_balanced_accuracy_then_precision_then_recall_then_larger_threshold",
        "dev": metrics,
        "candidate_thresholds": len(thresholds),
    }


def lexical_rank(corpus, gold, mode="and"):
    if mode not in ("and", "or"):
        raise ValueError("Unsupported lexical mode")
    host = os.environ.get("DOCKER_HOST", "")
    if host and host not in (
        "unix:///Users/otaviomaya/.docker/run/docker.sock",
        "unix:///var/run/docker.sock",
    ):
        raise ValueError("Refusing non-allowlisted DOCKER_HOST")
    from load_fixtures import guard_container, CONTAINER

    guard_container()

    def literal(value):
        raw = json.dumps(value, ensure_ascii=False)
        tag = "$input_" + hashlib.sha256(raw.encode()).hexdigest() + "$"
        if tag in raw:
            raise ValueError("JSON delimiter collision")
        return tag + raw + tag + "::jsonb"

    statement = """
BEGIN;
SET LOCAL statement_timeout='120s';
CREATE TEMP TABLE retrieval_docs(id text PRIMARY KEY,kind text,subjects text[],fts tsvector);
INSERT INTO retrieval_docs SELECT d->>'id',d->>'kind',ARRAY(SELECT jsonb_array_elements_text(d->'subject_keys')),
 to_tsvector('pg_catalog.portuguese',d->>'text') FROM jsonb_array_elements(%s) d;
CREATE INDEX ON retrieval_docs USING gin(fts);
ANALYZE retrieval_docs;
CREATE TEMP TABLE retrieval_queries(id text PRIMARY KEY,query text,kinds text[],subjects text[]);
INSERT INTO retrieval_queries SELECT q->>'id',q->>'query',ARRAY(SELECT jsonb_array_elements_text(q->'kinds')),
 ARRAY(SELECT jsonb_array_elements_text(q->'subject_keys')) FROM jsonb_array_elements(%s) q;
CREATE TEMP TABLE retrieval_results(query_id text,ranked jsonb,elapsed_ms numeric);
DO $evaluate$ DECLARE q record; started timestamptz; ranked jsonb; parsed tsquery; BEGIN
 FOR q IN SELECT * FROM retrieval_queries ORDER BY id LOOP
  started:=clock_timestamp();
  IF '%s'='and' THEN parsed:=plainto_tsquery('pg_catalog.portuguese',q.query);
  ELSE
   SELECT CASE WHEN terms IS NULL THEN ''::tsquery ELSE to_tsquery('pg_catalog.portuguese',terms) END INTO parsed
   FROM (SELECT string_agg(quote_literal(word),' | ') terms
    FROM unnest(tsvector_to_array(to_tsvector('pg_catalog.portuguese',q.query))) word) tokens;
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'score',score) ORDER BY score DESC,id),'[]'::jsonb) INTO ranked
  FROM (SELECT id,ts_rank_cd(fts,parsed) score
   FROM retrieval_docs WHERE kind=ANY(q.kinds) AND (cardinality(q.subjects)=0 OR subjects && q.subjects)
   AND numnode(parsed)>0 AND fts @@ parsed
   AND ts_rank_cd(fts,parsed)>0
   ORDER BY score DESC,id LIMIT 50) candidates;
  INSERT INTO retrieval_results VALUES(q.id,ranked,extract(epoch FROM clock_timestamp()-started)*1000);
 END LOOP; END $evaluate$;
SELECT jsonb_object_agg(query_id,jsonb_build_object('ranked',ranked,'elapsed_ms',elapsed_ms)) FROM retrieval_results;
ROLLBACK;
""" % (
        literal(corpus["documents"]),
        literal(gold),
        mode,
    )
    start = time.perf_counter()
    result = subprocess.run(
        [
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
        ],
        input=statement,
        text=True,
        capture_output=True,
        timeout=180,
    )
    if result.returncode:
        raise ValueError("Local FTS failed: " + result.stderr.strip())
    return json.loads(result.stdout), (time.perf_counter() - start) * 1000


def input_text_sha256(records, text_field):
    mapping = {record["id"]: record[text_field] for record in records}
    canonical = json.dumps(
        mapping, ensure_ascii=False, sort_keys=True, separators=(",", ":")
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def vector_profile(path, documents, queries):
    data = load_json(path)
    corpus_ids = {doc["id"] for doc in documents}
    query_ids = {query["id"] for query in queries}
    profile = data["profile"]
    if profile.get("document_inputs_sha256") != input_text_sha256(documents, "text"):
        raise ValueError("Document embedding inputs changed or hash missing")
    if profile.get("query_inputs_sha256") != input_text_sha256(queries, "query"):
        raise ValueError("Query embedding inputs changed or hash missing")
    if set(data["documents"]) != corpus_ids or set(data["queries"]) != query_ids:
        raise ValueError("Embedding IDs do not exactly match corpus/gold: " + str(path))
    dimensions = set()
    for vector in list(data["documents"].values()) + list(data["queries"].values()):
        if (
            not isinstance(vector, list)
            or not vector
            or not all(
                isinstance(x, (int, float))
                and not isinstance(x, bool)
                and math.isfinite(x)
                for x in vector
            )
        ):
            raise ValueError("Invalid embedding vector")
        dimensions.add(len(vector))
        if not any(x != 0 for x in vector):
            raise ValueError("Zero embedding vector")
    if len(dimensions) != 1:
        raise ValueError("Inconsistent embedding dimensions")
    data["dimension"] = next(iter(dimensions))
    declared = profile.get("dimensions")
    if (
        not isinstance(declared, int)
        or isinstance(declared, bool)
        or declared != data["dimension"]
    ):
        raise ValueError("Declared profile dimensions do not match actual vectors")
    return data


def percentile(values, fraction):
    if not values:
        return None
    values = sorted(values)
    index = (len(values) - 1) * fraction
    low = math.floor(index)
    high = math.ceil(index)
    return values[low] + (values[high] - values[low]) * (index - low)


def random_chance_metrics(eligible_count, relevant_count):
    if not 0 <= relevant_count <= eligible_count:
        raise ValueError("Invalid chance denominator")
    if not eligible_count:
        return None
    result = {}
    for k in KS:
        draws = min(k, eligible_count)
        result["recall@" + str(k)] = draws / eligible_count
        misses = (
            math.comb(eligible_count - relevant_count, draws)
            if draws <= eligible_count - relevant_count
            else 0
        )
        result["hit@" + str(k)] = 1 - misses / math.comb(eligible_count, draws)
    return result


def summarize(rows):
    positives = [r for r in rows if r["metrics"] is not None]
    keys = positives[0]["metrics"].keys() if positives else []
    return {
        "queries": len(rows),
        "positive_queries": len(positives),
        "negative_queries": len(rows) - len(positives),
        "macro_positive_metrics": {
            key: statistics.mean(r["metrics"][key] for r in positives) for key in keys
        },
        "positive_saturated_cutoff_counts": {
            str(k): sum(r["eligible_document_count"] <= k for r in positives)
            for k in KS
        },
        "macro_uniform_random_chance": {
            key: statistics.mean(r["chance_metrics"][key] for r in positives)
            for key in (positives[0]["chance_metrics"].keys() if positives else [])
        },
        "candidate_query_ms_p50": percentile([r["elapsed_ms"] for r in rows], 0.5),
        "candidate_query_ms_p95": percentile([r["elapsed_ms"] for r in rows], 0.95),
    }


def report_engine(name, rankings, gold, by_id):
    rows = []
    for q in gold:
        result = rankings[q["id"]]
        ranked = result["ranked"]
        if any(not eligible(by_id[x["id"]], q) for x in ranked):
            raise ValueError("Engine leaked out-of-scope result")
        ids = [x["id"] for x in ranked]
        eligible_count = sum(eligible(d, q) for d in by_id.values())
        rows.append(
            {
                "query_id": q["id"],
                "split": q["split"],
                "stratum": q["stratum"],
                "search_kind": q["search_kind"],
                "positive": bool(q["expected_doc_ids"]),
                "score": ranked[0]["score"] if ranked else None,
                "metrics": ranking_metrics(ids, q["expected_doc_ids"]),
                "forbidden_top5": sorted(set(ids[:5]) & set(q["forbidden_doc_ids"])),
                "forbidden_top20": sorted(set(ids[:20]) & set(q["forbidden_doc_ids"])),
                "expected_doc_ids": q["expected_doc_ids"],
                "eligible_document_count": eligible_count,
                "subject_keys": q["subject_keys"],
                "chance_metrics": random_chance_metrics(
                    eligible_count, len(q["expected_doc_ids"])
                ),
                "saturated_cutoffs": [k for k in KS if eligible_count <= k],
                "returned_candidate_count": len(ranked),
                "raw_top5": ranked[:5],
                "elapsed_ms": result["elapsed_ms"],
            }
        )
    calibration = calibrate([r for r in rows if r["split"] == "dev"])
    if "hybrid" in name:
        calibration["warning"] = (
            "RRF score is ranking fusion, not confidence: lexical-empty top1 is 1/61 regardless of cosine. This candidate gate is experimental, not a production equivalence threshold."
        )
    groups = {"all": summarize(rows)}
    groups["unscoped_positive_questions"] = summarize(
        [
            r
            for r in rows
            if r["positive"]
            and r["search_kind"] in ("question", "questions")
            and not r["subject_keys"]
        ]
    )
    for field in ("split", "stratum", "search_kind"):
        groups[field] = {
            value: summarize([r for r in rows if r[field] == value])
            for value in sorted(set(r[field] for r in rows))
        }
    frozen = {}
    if calibration["threshold"] is not None:
        for split in ("dev", "test"):
            selected = [r for r in rows if r["split"] == split]
            frozen[split] = decisions(selected, calibration["threshold"])
        for r in rows:
            r["candidate_accepted"] = (
                r["score"] is not None and r["score"] >= calibration["threshold"]
            )
            r["accepted_wrong_top1"] = bool(
                r["candidate_accepted"]
                and r["positive"]
                and (
                    not r["raw_top5"]
                    or r["raw_top5"][0]["id"] not in r["expected_doc_ids"]
                )
            )
            r["accepted_forbidden_top5"] = (
                r["forbidden_top5"] if r["candidate_accepted"] else []
            )
        for split in ("dev", "test"):
            selected = [r for r in rows if r["split"] == split]
            frozen[split]["accepted_wrong_top1_positive_queries"] = sum(
                r["accepted_wrong_top1"] for r in selected
            )
            frozen[split]["accepted_forbidden_top5_queries"] = sum(
                bool(r["accepted_forbidden_top5"]) for r in selected
            )
    return {
        "engine": name,
        "summaries": groups,
        "abstention_calibration": calibration,
        "frozen_candidate_acceptance": frozen,
        "per_query": rows,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, required=True)
    parser.add_argument("--gold", type=Path, required=True)
    parser.add_argument("--embeddings", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    corpus = load_json(args.corpus)
    files = sorted(args.gold.glob("*.json"))
    gold = [q for path in files for q in load_json(path)["queries"]]
    by_id = validate(corpus, gold)
    lexical_and, and_transport_ms = lexical_rank(corpus, gold, "and")
    lexical, or_transport_ms = lexical_rank(corpus, gold, "or")
    dev_targets = {
        doc_id for q in gold if q["split"] == "dev" for doc_id in q["expected_doc_ids"]
    }
    test_targets = {
        doc_id for q in gold if q["split"] == "test" for doc_id in q["expected_doc_ids"]
    }
    output = {
        "methodology": "study-retrieval-local-v1",
        "split_diagnostics": {
            "dev_unique_target_documents": len(dev_targets),
            "test_unique_target_documents": len(test_targets),
            "shared_target_document_count": len(dev_targets & test_targets),
            "shared_target_document_ids": sorted(dev_targets & test_targets),
        },
        "corpus_documents": len(by_id),
        "gold_queries": len(gold),
        "topic_count": len(set(d["topic_key"] for d in by_id.values())),
        "inputs": {
            "corpus_sha256": hashlib.sha256(args.corpus.read_bytes()).hexdigest(),
            "gold_files": [
                {"file": p.name, "sha256": hashlib.sha256(p.read_bytes()).hexdigest()}
                for p in files
            ],
        },
        "lexical_algorithms": {
            "AND": "PostgreSQL portuguese FTS, plainto_tsquery, positive ts_rank_cd",
            "OR": "PostgreSQL portuguese normalized lexemes joined with OR, positive ts_rank_cd",
            "hybrid_lexical_branch": "OR",
        },
        "lexical_session_transport_setup_total_ms": {
            "and": and_transport_ms,
            "or": or_transport_ms,
        },
        "limitations": [
            "Small authored fixture corpus; not full Cálculo/CGU or expert adjudicated acceptance corpus",
            "Retrieval ranking and candidate abstention only; no automated equivalence or correctness decision",
            "Exact cosine in Python; not PostgreSQL ANN or high-scale latency",
            "Provider/embedding creation latency is reported separately from query scoring",
            "Threshold calibrated on dev only and frozen for test; small samples remain uncertain",
            "Only five topic candidates make topic recall@20 a trivial upper-bound metric; use top1/MRR/abstention",
            "Dev/test intent families are disjoint, but target documents and topics can overlap",
            "Relevance metrics reflect supplied judged target sets, which may omit other relevant material",
            "Recall@K saturates trivially when eligible corpus size is at most K; saturated counts and uniform-random chance reported",
            "RRF rank fusion score is not semantic confidence; frozen RRF abstention is an experiment, not production policy",
        ],
        "engines": [
            report_engine("lexical-portuguese-and", lexical_and, gold, by_id),
            report_engine("lexical-portuguese-or", lexical, gold, by_id),
        ],
    }
    if args.embeddings:
        for path in sorted(args.embeddings.glob("*.json")):
            data = vector_profile(path, corpus["documents"], gold)
            name = data["profile"].get("name", path.stem)
            semantic, hybrid = {}, {}
            for query in gold:
                start = time.perf_counter()
                ranks = cosine_rank(
                    corpus["documents"],
                    query,
                    data["documents"],
                    data["queries"][query["id"]],
                )
                semantic[query["id"]] = {
                    "ranked": ranks,
                    "elapsed_ms": (time.perf_counter() - start) * 1000,
                }
                start = time.perf_counter()
                ranks = rrf_rank(lexical[query["id"]]["ranked"], ranks)
                hybrid[query["id"]] = {
                    "ranked": ranks,
                    "elapsed_ms": lexical[query["id"]]["elapsed_ms"]
                    + semantic[query["id"]]["elapsed_ms"]
                    + (time.perf_counter() - start) * 1000,
                }
            for suffix, rankings in (("cosine", semantic), ("hybrid-or-rrf60", hybrid)):
                result = report_engine(name + ":" + suffix, rankings, gold, by_id)
                result["embedding_profile"] = data["profile"]
                result["dimensions"] = data["dimension"]
                result["embedding_measurements"] = data.get("measurements", {})
                result["embedding_file_sha256"] = hashlib.sha256(
                    path.read_bytes()
                ).hexdigest()
                output["engines"].append(result)
    args.output.write_text(
        json.dumps(output, ensure_ascii=False, indent=2, allow_nan=False) + "\n",
        encoding="utf-8",
    )
    print(
        json.dumps(
            {
                "output": str(args.output),
                "documents": len(by_id),
                "queries": len(gold),
                "engines": len(output["engines"]),
            }
        )
    )


if __name__ == "__main__":
    try:
        main()
    except (ValueError, KeyError, OSError, subprocess.SubprocessError) as exc:
        raise SystemExit("Retrieval benchmark refused or failed: " + str(exc))
