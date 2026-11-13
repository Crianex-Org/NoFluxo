import copy
import unittest

import transcription_classification as c


def profile(dimensions=3):
    return {
        "document_model": "voyage-4-large",
        "query_model": "voyage-4-lite",
        "dimensions": dimensions,
    }


def taxonomy(count=65, status="approved"):
    return {
        "release_id": "pcdf-draft-1",
        "status": status,
        "embedding_profile": profile(),
        "topics": [
            {
                "topic_id": f"topic-{i:03}",
                "revision_id": "revision-1",
                "category_id": "physics",
                "title": "Dynamics",
                "path": f"PCDF > Física > Dinâmica {i}",
                "scope": ["physics"],
                "objective_keys": ["edital-1.2"],
                "embedding": [1, 0, 0],
            }
            for i in reversed(range(count))
        ],
    }


def context():
    return {
        "question_id": "pcdf:2016:physics:A:specific:44",
        "printed_number": 44,
        "kind": "multiple_choice",
        "stem_markdown": "Calcule a força em N.",
        "options": {"A": "1", "B": "2", "C": "3", "D": "4", "E": "5"},
        "shared_context": [],
        "source": {
            "sha256": "a" * 64,
            "pages": [11],
            "regions": [{"page": 11, "bbox": [0, 0, 1, 1]}],
        },
    }


def envelope(count=3, status="approved"):
    return c.jev_request(
        context(), c.nearest_sixty(taxonomy(count, status), [1, 0, 0], profile())
    )


def response(packet, chosen="DIRECT"):
    return {
        "model": c.MODEL,
        "usage": {"input_tokens": 123, "output_tokens": 0},
        "answers": {
            row["head"]: {
                "type": "choice",
                "choice": chosen,
                "confidence": 0.8,
                "probabilities": {
                    "DIRECT": 0.7,
                    "RELATED": 0.1,
                    "NO": 0.1,
                    "INSUFFICIENT": 0.1,
                },
            }
            for row in packet["headmap"]
        },
    }


class RetrievalTests(unittest.TestCase):
    def test_top60_deterministic_ids_and_pinned_references(self):
        snapshot = taxonomy()
        original = copy.deepcopy(snapshot)
        rows = c.nearest_sixty(snapshot, [2, 0, 0], profile())
        self.assertEqual(len(rows), 60)
        self.assertEqual(
            [r["ref"]["topic_id"] for r in rows], [f"topic-{i:03}" for i in range(60)]
        )
        self.assertEqual([r["rank"] for r in rows], list(range(1, 61)))
        self.assertTrue(all(r["cosine"] == 1 for r in rows))
        self.assertEqual(
            rows[0]["ref"],
            {
                "topic_id": "topic-000",
                "revision_id": "revision-1",
                "category_id": "physics",
                "taxonomy_release_id": "pcdf-draft-1",
                "objective_keys": ["edital-1.2"],
            },
        )
        self.assertEqual(snapshot, original)

    def test_empty_and_smaller_scope(self):
        self.assertEqual(c.nearest_sixty(taxonomy(0), [1, 0, 0], profile()), [])
        self.assertEqual(len(c.nearest_sixty(taxonomy(2), [1, 0, 0], profile())), 2)

    def test_cosine_normalization_and_negative_scores(self):
        snapshot = taxonomy(3)
        snapshot["topics"][0]["embedding"] = [-3, 0, 0]
        snapshot["topics"][1]["embedding"] = [0, 2, 0]
        snapshot["topics"][2]["embedding"] = [9, 0, 0]
        rows = c.nearest_sixty(snapshot, [3, 0, 0], profile())
        self.assertEqual([r["cosine"] for r in rows], [1, 0, -1])

    def test_bad_vectors_reject(self):
        for value in (
            [0, 0, 0],
            [1, 0],
            [float("nan"), 0, 0],
            [float("inf"), 0, 0],
            [True, 0, 0],
        ):
            with self.subTest(value=value), self.assertRaises(
                (c.ClassificationError, ValueError)
            ):
                c.nearest_sixty(taxonomy(1), value, profile())

    def test_document_bad_vector_and_duplicate_id(self):
        snapshot = taxonomy(2)
        snapshot["topics"][0]["embedding"] = [0, 0, 0]
        with self.assertRaises(c.ClassificationError):
            c.nearest_sixty(snapshot, [1, 0, 0], profile())
        snapshot = taxonomy(2)
        snapshot["topics"][0]["topic_id"] = snapshot["topics"][1]["topic_id"]
        with self.assertRaisesRegex(c.ClassificationError, "DUPLICATE"):
            c.nearest_sixty(snapshot, [1, 0, 0], profile())

    def test_mixed_profile_and_unapproved_status_reject(self):
        for change in ({"dimensions": 1024}, {"query_model": "voyage-4-large"}):
            other = dict(profile(), **change)
            with self.assertRaises(c.ClassificationError):
                c.nearest_sixty(taxonomy(1), [1, 0, 0], other)
        with self.assertRaises(c.ClassificationError):
            c.nearest_sixty(taxonomy(1, "published-ish"), [1, 0, 0], profile())

    def test_same_name_keeps_distinct_ids(self):
        rows = c.nearest_sixty(taxonomy(2), [1, 0, 0], profile())
        self.assertNotEqual(rows[0]["ref"], rows[1]["ref"])


class NativeJevTests(unittest.TestCase):
    def test_wire_contract_exact_heads_paths_and_no_network(self):
        packet = envelope(60)
        request = packet["request"]
        self.assertEqual(request["model"], "jev-1.14.0")
        self.assertEqual(len(request["questions"]), 60)
        self.assertEqual(
            request["questions"]["q0_fit60"]["instructions"],
            {"target": "state.targets.q0", "candidate": "state.candidates.c59"},
        )
        self.assertEqual(
            set(request["questions"]["q0_fit1"]["criteria"]), set(c.LABELS)
        )
        descriptor = c.http_request(packet)
        self.assertEqual(descriptor["url"], c.ENDPOINT)
        self.assertFalse(descriptor["redirects"])
        self.assertEqual(descriptor["retries"], 0)
        self.assertNotIn("Authorization", descriptor["headers"])
        self.assertEqual(descriptor["body"], c.canonical(request).encode())

    def test_bound_headmap_refs_and_hashes_reject_mutation(self):
        for change in ("head", "ref", "order", "request", "metadata"):
            packet = envelope()
            raw = response(packet)
            if change == "head":
                packet["headmap"][0]["head"] = "other"
            elif change == "ref":
                packet["headmap"][0]["ref"]["topic_id"] = "alien"
            elif change == "order":
                packet["candidates"].reverse()
            elif change == "request":
                packet["request"]["state"]["candidates"]["c0"] = "wrong path"
            else:
                packet["taxonomy_status"] = "proposed"
            with self.subTest(change=change), self.assertRaises(c.ClassificationError):
                c.parse_jev(packet, raw)

    def test_reordered_ranked_ids_reject_even_with_new_rank_numbers(self):
        rows = c.nearest_sixty(taxonomy(3), [1, 0, 0], profile())
        rows.reverse()
        for i, row in enumerate(rows, 1):
            row["rank"] = i
        with self.assertRaisesRegex(c.ClassificationError, "ORDER"):
            c.jev_request(context(), rows)

    def test_exact_response_headset_and_model(self):
        for mutation in ("missing", "extra", "wrong", "model"):
            packet = envelope()
            raw = response(packet)
            if mutation == "missing":
                raw["answers"].pop("q0_fit1")
            elif mutation == "extra":
                raw["answers"]["alien"] = raw["answers"]["q0_fit1"]
            elif mutation == "wrong":
                raw["answers"]["alien"] = raw["answers"].pop("q0_fit1")
            else:
                raw["model"] = "jev-latest"
            with self.subTest(mutation=mutation), self.assertRaises(
                c.ClassificationError
            ):
                c.parse_jev(packet, raw)

    def test_normalized_mass_order_not_raw_probability(self):
        packet = envelope(3)
        raw = response(packet)
        raw["answers"]["q0_fit1"]["probabilities"] = {
            "DIRECT": 0.5,
            "RELATED": 0.5,
            "NO": 0.02,
            "INSUFFICIENT": 0,
        }
        raw["answers"]["q0_fit2"]["probabilities"] = {
            "DIRECT": 0.49,
            "RELATED": 0.49,
            "NO": 0,
            "INSUFFICIENT": 0,
        }
        raw["answers"]["q0_fit3"]["probabilities"] = {
            "DIRECT": 0.25,
            "RELATED": 0.25,
            "NO": 0.5,
            "INSUFFICIENT": 0,
        }
        result = c.parse_jev(packet, raw)
        self.assertEqual(
            [s["ref"]["topic_id"] for s in result["suggestions"]],
            ["topic-001", "topic-000", "topic-002"],
        )

    def test_top5_ties_by_retrieval_rank_and_full_grade_evidence(self):
        packet = envelope(60)
        result = c.parse_jev(packet, response(packet))
        self.assertEqual(len(result["suggestions"]), 5)
        self.assertEqual(len(result["decisions"]), 60)
        self.assertEqual(
            [s["retrieval_rank"] for s in result["suggestions"]], [1, 2, 3, 4, 5]
        )
        self.assertEqual(result["status"], "mapped")
        self.assertFalse(result["ready"])

    def test_native_no_never_repaired_by_high_direct_mass(self):
        packet = envelope()
        for chosen in ("NO", "RELATED", "INSUFFICIENT"):
            with self.subTest(chosen=chosen):
                result = c.parse_jev(packet, response(packet, chosen))
                self.assertEqual(result["status"], "abstained")
                self.assertEqual(result["reason"], "no_suitable_topic")
                self.assertEqual(result["suggestions"], [])
                self.assertTrue(all(d["chosen"] == chosen for d in result["decisions"]))

    def test_zero_direct_mass_does_not_pad_suggestions(self):
        packet = envelope(3)
        raw = response(packet)
        raw["answers"]["q0_fit2"]["choice"] = "NO"
        raw["answers"]["q0_fit3"]["probabilities"] = {
            "DIRECT": 0,
            "RELATED": 1,
            "NO": 0,
            "INSUFFICIENT": 0,
        }
        self.assertEqual(len(c.parse_jev(packet, raw)["suggestions"]), 1)

    def test_probability_schema_and_sum_finite(self):
        for probabilities in (
            {"DIRECT": 0.8, "RELATED": 0.8, "NO": 0.8, "INSUFFICIENT": 0.8},
            {"DIRECT": 0.8, "RELATED": 0.2, "NO": 0},
            {"DIRECT": 1, "RELATED": 0, "NO": 0, "INSUFFICIENT": 0, "extra": 0},
            {"DIRECT": float("nan"), "RELATED": 0.2, "NO": 0, "INSUFFICIENT": 0},
            {"DIRECT": True, "RELATED": 0, "NO": 0, "INSUFFICIENT": 0},
            {"DIRECT": -0.01, "RELATED": 1, "NO": 0.01, "INSUFFICIENT": 0},
        ):
            packet = envelope(1)
            raw = response(packet)
            raw["answers"]["q0_fit1"]["probabilities"] = probabilities
            with self.subTest(probabilities=probabilities), self.assertRaises(
                c.ClassificationError
            ):
                c.parse_jev(packet, raw)

    def test_exact_decimal_sum_tolerance_boundaries(self):
        packet = envelope(1)
        for total, accepted in (
            (0.97, True),
            (1.03, True),
            (0.9699, False),
            (1.0301, False),
        ):
            raw = response(packet)
            raw["answers"]["q0_fit1"]["probabilities"] = {
                "DIRECT": 0.5,
                "RELATED": total - 0.5,
                "NO": 0,
                "INSUFFICIENT": 0,
            }
            if accepted:
                self.assertEqual(c.parse_jev(packet, raw)["status"], "mapped")
            else:
                with self.assertRaises(c.ClassificationError):
                    c.parse_jev(packet, raw)

    def test_proposed_taxonomy_remains_provisional_never_ready(self):
        packet = envelope(1, "proposed")
        result = c.parse_jev(packet, response(packet))
        self.assertTrue(result["provisional"])
        self.assertFalse(result["ready"])
        self.assertEqual(result["evidence"]["taxonomy_status"], "proposed")

    def test_answer_key_and_solution_context_leaks_reject(self):
        rows = c.nearest_sixty(taxonomy(1), [1, 0, 0], profile())
        for key in ("gabarito", "answer_key", "solution", "explanation_steps"):
            item = context()
            item["source"][key] = "C"
            with self.subTest(key=key), self.assertRaisesRegex(
                c.ClassificationError, "LEAK"
            ):
                c.jev_request(item, rows)
        item = context()
        item["answer"] = "C"
        with self.assertRaises(c.ClassificationError):
            c.jev_request(item, rows)

    def test_large_context_abstains_by_error_without_truncation(self):
        rows = c.nearest_sixty(taxonomy(1), [1, 0, 0], profile())
        item = context()
        item["stem_markdown"] = "x" * 24500
        with self.assertRaisesRegex(c.ClassificationError, "CONTEXT_EXCEEDS"):
            c.jev_request(item, rows)

    def test_unknown_usage_is_not_fabricated_zero(self):
        packet = envelope(1)
        raw = response(packet)
        raw.pop("usage")
        result = c.parse_jev(packet, raw)
        self.assertEqual(result["evidence"]["usage_status"], "unknown")
        self.assertNotIn("usage", result)

    def test_object_order_does_not_change_evidence(self):
        packet = envelope(1)
        raw = response(packet)
        swapped = dict(reversed(list(raw.items())))
        swapped["answers"] = dict(reversed(list(raw["answers"].items())))
        self.assertEqual(c.parse_jev(packet, raw), c.parse_jev(packet, swapped))


if __name__ == "__main__":
    unittest.main()
