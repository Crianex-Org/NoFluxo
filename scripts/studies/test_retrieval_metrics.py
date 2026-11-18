#!/usr/bin/env python3
"""Independent known-result tests; no Docker, database or provider calls."""
import sys
from pathlib import Path
import math
import json
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
from retrieval_benchmark import (
    validate,
    ranking_metrics,
    cosine_rank,
    rrf_rank,
    calibrate,
    decisions,
    vector_profile,
    input_text_sha256,
    random_chance_metrics,
)


def document(identity, kind="question", subject="calculo1"):
    return {
        "id": identity,
        "kind": kind,
        "topic_key": "limites",
        "subject_keys": [subject],
        "text": "Texto de teste",
        "revision_id": "revision-" + identity,
        "projection_hash": "hash-" + identity,
    }


def query(identity="q1", split="dev", family="f1", expected=None):
    return {
        "id": identity,
        "family_key": family,
        "split": split,
        "stratum": "paraphrase",
        "search_kind": "questions",
        "query": "Consulta " + identity,
        "expected_doc_ids": expected or [],
        "forbidden_doc_ids": [],
        "subject_keys": ["calculo1"],
        "rationale": "Ground truth fixture",
    }


class RetrievalTests(unittest.TestCase):
    def test_recall_is_fraction_and_hit_is_presence(self):
        metrics = ranking_metrics(["wrong", "a", "b"], ["a", "b"])
        self.assertEqual(metrics["recall@1"], 0)
        self.assertEqual(metrics["recall@5"], 1)
        self.assertEqual(metrics["hit@5"], 1)
        self.assertEqual(metrics["mrr@50"], 0.5)
        expected = (1 / math.log2(3) + 1 / math.log2(4)) / (1 + 1 / math.log2(3))
        self.assertAlmostEqual(metrics["ndcg@5"], expected)
        self.assertEqual(ranking_metrics(["a"], ["a", "b"])["recall@1"], 0.5)

    def test_uniform_chance_and_saturated_cutoffs(self):
        chance = random_chance_metrics(5, 2)
        self.assertAlmostEqual(chance["hit@1"], 0.4)
        self.assertAlmostEqual(chance["recall@1"], 0.2)
        self.assertEqual(chance["recall@20"], 1)
        self.assertEqual(chance["hit@20"], 1)
        self.assertIsNone(random_chance_metrics(0, 0))

    def test_negatives_are_not_zero_recall_positives(self):
        self.assertIsNone(ranking_metrics(["a"], []))
        with self.assertRaises(ValueError):
            ranking_metrics(["a", "a"], ["a"])

    def test_scope_and_ties(self):
        docs = [
            document("z"),
            document("a"),
            document("other", "question", "cgu"),
            document("topic", "topic"),
        ]
        q = query(expected=["a"])
        q["kinds"] = ["question"]
        scores = cosine_rank(docs, q, {d["id"]: [1, 0] for d in docs}, [1, 0])
        self.assertEqual([x["id"] for x in scores], ["a", "z"])

    def test_rrf_unions_branches_and_ties_deterministically(self):
        ranks = rrf_rank([{"id": "a"}, {"id": "b"}], [{"id": "b"}, {"id": "c"}])
        self.assertEqual([x["id"] for x in ranks], ["b", "a", "c"])
        self.assertAlmostEqual(ranks[0]["score"], 1 / 61 + 1 / 62)

    def test_calibration_uses_dev_only_then_freezes(self):
        dev = [
            {"positive": True, "score": 0.9},
            {"positive": True, "score": 0.8},
            {"positive": False, "score": 0.3},
            {"positive": False, "score": None},
        ]
        fitted = calibrate(dev)
        self.assertAlmostEqual(fitted["threshold"], 0.55)
        self.assertEqual(fitted["dev"]["balanced_accuracy"], 1)
        test = decisions(
            [{"positive": False, "score": 0.7}, {"positive": True, "score": 0.4}],
            fitted["threshold"],
        )
        self.assertEqual(test["false_accept"], 1)
        self.assertEqual(test["false_abstain"], 1)
        self.assertEqual(
            calibrate([{"positive": True, "score": 0.8}])["status"],
            "insufficient_dev_classes",
        )

    def test_family_split_leak_rejected(self):
        corpus = {"documents": [document("a")]}
        with self.assertRaisesRegex(ValueError, "Family leaked"):
            validate(corpus, [query(expected=["a"]), query("q2", "test", "f1", ["a"])])

    def test_unresolved_and_out_of_scope_expected_rejected(self):
        corpus = {"documents": [document("a"), document("outside", "question", "cgu")]}
        with self.assertRaisesRegex(ValueError, "unresolved"):
            validate(corpus, [query(expected=["missing"])])
        with self.assertRaisesRegex(ValueError, "outside"):
            validate(corpus, [query(expected=["outside"])])

    def test_embedding_fence_rejects_changed_query_or_document(self):
        docs = [document("a")]
        queries = [query(expected=["a"])]
        profile = {
            "profile": {
                "dimensions": 2,
                "document_inputs_sha256": input_text_sha256(docs, "text"),
                "query_inputs_sha256": input_text_sha256(queries, "query"),
            },
            "documents": {"a": [1, 0]},
            "queries": {"q1": [1, 0]},
        }
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "profile.json"
            path.write_text(json.dumps(profile))
            self.assertEqual(vector_profile(path, docs, queries)["dimension"], 2)
            changed_queries = [
                dict(queries[0], query="Same ID with changed semantic intent")
            ]
            with self.assertRaisesRegex(ValueError, "Query embedding inputs changed"):
                vector_profile(path, docs, changed_queries)
            changed_docs = [
                dict(
                    docs[0], text="Updated projection text", projection_hash="new-hash"
                )
            ]
            with self.assertRaisesRegex(
                ValueError, "Document embedding inputs changed"
            ):
                vector_profile(path, changed_docs, queries)
            profile["profile"]["dimensions"] = 1024
            path.write_text(json.dumps(profile))
            with self.assertRaisesRegex(ValueError, "Declared profile dimensions"):
                vector_profile(path, docs, queries)

    def test_input_hash_is_canonical_not_record_order(self):
        docs = [document("z"), document("a")]
        self.assertEqual(
            input_text_sha256(docs, "text"),
            input_text_sha256(list(reversed(docs)), "text"),
        )

    def test_query_normalization_duplicates_rejected(self):
        first = query(expected=["a"])
        second = query("q2", "test", "f2", ["a"])
        second["query"] = "  CONSULTA    Q1 "
        with self.assertRaisesRegex(ValueError, "normalized"):
            validate({"documents": [document("a")]}, [first, second])


if __name__ == "__main__":
    unittest.main()
