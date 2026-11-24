#!/usr/bin/env python3
"""Offline, item-specific mathematical checks for Cálculo 1 revision 2.

The formula data below are manually transcribed from the authored exercises.
Fingerprints bind those data to the actual stems/options. This is not a general
natural-language solver, an independent editorial review, or a publishing tool.
"""
import argparse
import hashlib
import json
import re
from collections import Counter
from pathlib import Path

import sympy as sp
from sympy.calculus.util import continuous_domain, function_range

X = sp.Symbol("x", real=True)
R = sp.S.Reals


def scalar(text):
    if text == r"\infty":
        return sp.oo
    if text == r"-\infty":
        return -sp.oo
    fraction = re.fullmatch(r"(-?)\\frac\{(-?\d+)\}\{(\d+)\}", text)
    if fraction:
        return (-1 if fraction[1] else 1) * sp.Rational(fraction[2], fraction[3])
    radical = re.fullmatch(r"(-?\d*)\\sqrt\{(\d+)\}", text)
    if radical:
        coefficient = {"": 1, "-": -1}.get(radical[1])
        if coefficient is None:
            coefficient = int(radical[1])
        return coefficient * sp.sqrt(int(radical[2]))
    if re.fullmatch(r"-?\d+(?:/\d+)?", text):
        return sp.Rational(text)
    raise ValueError(f"Unrecognized mathematical scalar: {text}")


def latex_value(text):
    """Strictly parse all displayed options, including pairs and set differences."""
    value = text.strip().strip("$").replace(" ", "")
    if r";\quad" in value:
        return tuple(latex_value(part) for part in value.split(r";\quad"))
    if r"\setminus" in value:
        base, removed = value.split(r"\setminus", 1)
        return latex_value(base) - latex_value(removed)
    if r"\cup" in value:
        return sp.Union(*(latex_value(part) for part in value.split(r"\cup")))
    if value == r"\mathbbR":
        return R
    if value == r"\varnothing":
        return sp.S.EmptySet
    if value in (r"\text{sim}", r"\text{não}"):
        return value == r"\text{sim}"
    if value.startswith(r"\{") and value.endswith(r"\}"):
        return sp.FiniteSet(*(scalar(part) for part in value[2:-2].split(",")))
    if value.startswith(("(", "[")) and value.endswith((")", "]")):
        a, b = value[1:-1].split(",")
        return sp.Interval(
            scalar(a), scalar(b), left_open=value[0] == "(", right_open=value[-1] == ")"
        )
    parameter = re.fullmatch(r"a(=|\\geq|\\leq|\\gt|\\lt)(-?\d+)", value)
    if parameter:
        n = sp.Rational(parameter[2])
        return {
            "=": n,
            r"\geq": sp.Interval(n, sp.oo),
            r"\leq": sp.Interval(-sp.oo, n),
            r"\gt": sp.Interval.open(n, sp.oo),
            r"\lt": sp.Interval.open(-sp.oo, n),
        }[parameter[1]]
    return scalar(value)


def image(expr, domain):
    if isinstance(domain, sp.Union):
        return sp.Union(*(image(expr, part) for part in domain.args))
    return function_range(expr, X, domain)


def mathematical_answer(number):
    """Derive exact results without reading authored keys or selected options."""
    if number == 1:
        domain = {-2, 0, 3}
        return sp.FiniteSet(*(x * x for x in domain)), sp.FiniteSet(
            *(x for x in domain if x * x == 1)
        )
    if number == 2:
        a = sp.Symbol("a", real=True)
        parameter = sp.solve(sp.Eq(a + 1, 5), a)[0]
        return parameter, sp.FiniteSet(parameter + 1, 3, parameter - 1)
    if number == 3:
        expr = sp.sqrt(X + 2)
        domain = continuous_domain(expr, X, R).intersect(sp.Interval(-2, 7))
        return domain, image(expr, domain)
    if number == 4:
        y = sp.Symbol("y", real=True)
        outputs = sp.solveset(sp.Eq(1 + y * y, 9), y, domain=R)
        # x=1 has two outputs: a counterexample to the function criterion.
        return outputs, len(outputs) == 1
    if number == 5:
        expr = sp.Piecewise((X * X + 1, X < 1), (2 * X - 3, True))
        return expr.subs(X, -2), expr.subs(X, 1)
    if number == 6:
        expr = X * X - 4 * X
        domain = sp.Interval(0, 5)
        return (
            sp.solveset(sp.Eq(expr, expr.subs(X, 1)), X, domain=domain),
            sp.solveset(sp.Eq(expr, 5), X, domain=domain),
        )
    if number == 7:
        domain = {-2, -1, 0, 2, 4}
        return sp.FiniteSet(*(abs(x - 1) for x in domain)), sp.FiniteSet(
            *(x for x in domain if abs(x - 1) == 3)
        )
    if number == 8:
        expr = (X + 2) / (X * X - 5 * X + 6)
        return continuous_domain(expr, X, R), expr.subs(X, -1)
    if number == 9:
        domain = R - sp.solveset(X - 2, X, domain=R)
        simplified = sp.cancel((X * X - 4) / (X - 2))
        return domain, sp.solveset(sp.Eq(simplified, 4), X, domain=domain)
    if number == 10:
        return continuous_domain(sp.sqrt(12 - 3 * X), X, R)
    if number == 11:
        return continuous_domain(1 / sp.sqrt(X * X - 5 * X + 6), X, R)
    if number == 12:
        return continuous_domain(sp.sqrt(X + 2) / (X * X - 1), X, R)
    if number == 13:
        return continuous_domain(sp.sqrt((X - 2) / (X + 3)), X, R)
    if number == 14:
        # The real cube-root is defined for every real argument; only the
        # internal rational expression restricts the domain. No finite sampling
        # is presented as proof of this universal real-root property.
        return R - sp.solveset(X * X - 4, X, domain=R)
    if number == 15:
        return continuous_domain(sp.sqrt(5 - sp.sqrt(2 * X + 1)), X, R)
    if number == 16:
        left = continuous_domain(sp.sqrt(-X - 1), X, R).intersect(
            sp.Interval.open(-sp.oo, 0)
        )
        right = continuous_domain(1 / sp.sqrt(X - 2), X, R).intersect(
            sp.Interval(0, sp.oo)
        )
        return sp.Union(left, right)
    if number == 17:
        return continuous_domain(sp.sqrt(X * X - 4) / (X - 3), X, R)
    if number == 18:
        return image((X - 2) ** 2 + 1, sp.Interval(-1, 4))
    if number == 19:
        return image(X * X, sp.Interval.Ropen(-2, 3))
    if number == 20:
        expr = sp.sqrt(8 - 2 * X) - 3
        return image(expr, continuous_domain(expr, X, R))
    if number == 21:
        expr = 2 + 3 / (X + 1)
        return image(expr, continuous_domain(expr, X, R))
    if number == 22:
        return image(2 / (X * X + 1), R)
    if number == 23:
        denominator = X * X - 2 * X - 3
        domain = R - sp.solveset(denominator, X, domain=R)
        simplified = sp.cancel((X * X - 9) / denominator)
        return domain, image(simplified, domain)
    if number == 24:
        left_domain = sp.Interval.Ropen(-2, 0)
        right_domain = sp.Interval(0, 3)
        left = X + 2
        right = 4 - X * X
        attained = sp.Union(image(left, left_domain), image(right, right_domain))
        roots = sp.Union(
            sp.solveset(sp.Eq(left, 1), X, domain=left_domain),
            sp.solveset(sp.Eq(right, 1), X, domain=right_domain),
        )
        return attained, roots
    if number == 25:
        return image(
            sp.Abs(X + 1), sp.Union(sp.Interval.Ropen(-5, -2), sp.Interval.Lopen(1, 4))
        )
    if number == 26:
        a = sp.Symbol("a", real=True)
        minimum = (X * X - 4 * X + a).subs(X, 2)
        return sp.solve_univariate_inequality(minimum >= 0, a, relational=False)
    if number == 27:
        domain = sp.Intersection(
            sp.solve_univariate_inequality(X > 0, X, relational=False),
            sp.solve_univariate_inequality(12 - X > 0, X, relational=False),
        )
        return domain, image(X * (12 - X), domain)
    if number == 28:
        dimensions = [X, 12 - 2 * X, 8 - 2 * X]
        domain = sp.Intersection(
            *(
                sp.solve_univariate_inequality(d > 0, X, relational=False)
                for d in dimensions
            )
        )
        return domain, sp.prod(dimensions).subs(X, 1)
    if number == 29:
        domain = sp.Interval(-3, 3) - sp.FiniteSet(2)
        return image(X * X, domain), sp.solveset(sp.Eq(X * X, 4), X, domain=domain)
    if number == 30:
        expr = sp.sqrt(X + 1) / (X - 1)
        domain = continuous_domain(expr, X, R)
        return domain, sp.solveset(sp.Eq(expr, 1), X, domain=domain)
    raise ValueError(f"Unknown exercise: {number}")


def question_fingerprint(q):
    material = {k: q["payload"].get(k) for k in ["format", "stem", "options"]}
    return hashlib.sha256(
        json.dumps(material, ensure_ascii=False, sort_keys=True).encode()
    ).hexdigest()


def has_control(value):
    if isinstance(value, str):
        return bool(re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", value))
    if isinstance(value, dict):
        return any(has_control(v) for v in value.values())
    if isinstance(value, list):
        return any(has_control(v) for v in value)
    return False


def verify(root):
    root = Path(root)
    unit = json.loads((root / "unit-01.json").read_text())
    bank = json.loads((root / "topic-01.questions.json").read_text())
    questions = bank["questions"]
    if len(questions) != 30:
        raise ValueError("Expected exactly 30 questions")
    if len(unit["topics"]) != 6:
        raise ValueError("Expected six first-unit theory topics")
    if (
        len({q["id"] for q in questions}) != 30
        or len({q["payload"]["stem"] for q in questions}) != 30
    ):
        raise ValueError("Duplicate question or statement")
    first = unit["topics"][0]
    objectives = {o["key"] for o in first["objectives"]}
    fingerprints = json.loads((root / "statement-fingerprints.json").read_text())
    calibration_sha = hashlib.sha256(
        (root / "style-calibration.json").read_bytes()
    ).hexdigest()
    checks = []
    keys = Counter()
    difficulties = Counter()
    for number, q in enumerate(questions, 1):
        p = q["payload"]
        if q["key"] != f"funcoes-{number:02d}":
            raise ValueError("Question order mismatch")
        if fingerprints[q["key"]] != question_fingerprint(q):
            raise ValueError(
                "Mathematical inputs must be rechecked after changing a statement or option"
            )
        if (
            q["topic_node_id"] != first["node_id"]
            or q["topic_revision_id"] != first["revision_id"]
        ):
            raise ValueError("Question outside first topic")
        if not q["objective_keys"] or not set(q["objective_keys"]) <= objectives:
            raise ValueError("Unknown objective")
        if not q["source_locators"]:
            raise ValueError("Missing sources")
        if has_control(p):
            raise ValueError("Control character in math text")
        if type(p["difficulty"]) is not int or p["difficulty"] not in range(1, 6):
            raise ValueError("Invalid difficulty")
        difficulties[p["difficulty"]] += 1
        if not all(
            p.get(k, "").strip()
            for k in ["stem", "explanation", "difficulty_rationale"]
        ):
            raise ValueError("Empty envelope")
        if p["format"] != "ABCDE" or "correct_boolean" in p:
            raise ValueError("Expected the reference-calibrated ABCDE adapter")
        options = p["options"]
        ids = [o["id"] for o in options]
        if ids != list("ABCDE") or len({o["text"] for o in options}) != 5:
            raise ValueError("Invalid options")
        key = p["correct_option_id"]
        if key not in ids:
            raise ValueError("Unknown key")
        keys[key] += 1
        if set(p["distractor_explanations"]) != set(ids) - {key} or not all(
            p["distractor_explanations"].values()
        ):
            raise ValueError("Missing distractor explanations")
        authoring = q["university_authoring"]
        if authoring["reference_style_evidence_sha256"] != calibration_sha:
            raise ValueError("Stale reference calibration")
        if not authoring["reference_locator"] or not authoring["expected_written_work"]:
            raise ValueError("Missing reference or expected work")
        alternatives = authoring["alternative_designs"]
        if len(alternatives) != 2 or any(
            not a["approach"] or not a["rejected_because"] for a in alternatives
        ):
            raise ValueError("Missing university design alternatives")
        answer = mathematical_answer(number)
        # Every option is parsed; unknown strings fail closed, including distractors.
        parsed = [latex_value(o["text"]) for o in options]
        if len(set(parsed)) != 5:
            raise ValueError("Mathematically equivalent options")
        matches = [o["id"] for o, value in zip(options, parsed) if value == answer]
        if len(matches) != 1:
            raise ValueError(
                f'{q["key"]}: expected exactly one mathematical answer, got {matches}'
            )
        computed = matches[0]
        if computed != key:
            raise ValueError(f'{q["key"]}: computed {computed}, supplied {key}')
        checks.append(
            {
                "question": q["key"],
                "derived_answer": computed,
                "mathematical_result": str(answer),
                "matches_supplied_key": True,
            }
        )
    if keys != dict.fromkeys("ABCDE", 6):
        raise ValueError("Unbalanced keys")
    for topic in unit["topics"]:
        body = topic["theory"]["payload"]["body_markdown"]
        if len(body.split()) < 300 or body.count("$") % 2:
            raise ValueError("Invalid theory text or TeX delimiters")
    return {
        "schema_version": 1,
        "revision": 2,
        "authoring_profile": "universidade-matematica-v1",
        "questions": 30,
        "theory_topics": 6,
        "question_topic": first["key"],
        "formats": {"ABCDE": 30},
        "mc_keys": dict(keys),
        "difficulty_distribution": dict(difficulties),
        "structural_and_mathematical_checks": "passed",
        "sympy_version": sp.__version__,
        "checks": checks,
        "independent_editorial_review": "not_performed_by_this_script",
        "empirical_difficulty": "not_measured",
        "production_writes": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    result = verify(args.root)
    if args.report:
        args.report.write_text(json.dumps(result, ensure_ascii=False, indent=2) + "\n")
    print(
        json.dumps(
            {k: v for k, v in result.items() if k != "checks"},
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
