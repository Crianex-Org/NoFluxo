"""Lossless repair of an exclusive passage incorrectly used as an empty stem.

No words, symbols, figures or uncertainty are authored or discarded. Shared
passages cannot be folded. Native bytes stay in the transport journal; callers
must record the named revalidation policy for a previously rejected response.
"""

import copy


def fold_exclusive_empty_stems(candidate):
    result = copy.deepcopy(candidate)
    questions = result["questions"]
    passages = result["passages"]
    uses = {}
    for question in questions:
        for ident in question["passage_ids"]:
            uses[ident] = uses.get(ident, 0) + 1
    lookup = {p["id"]: p for p in passages}
    removed = set()
    for question in questions:
        if question["stem_markdown"] != "":
            continue
        refs = question["passage_ids"]
        if len(refs) != 1 or uses.get(refs[0]) != 1 or refs[0] not in lookup:
            raise ValueError("EMPTY_STEM_REQUIRES_EXCLUSIVE_PASSAGE")
        passage = lookup[refs[0]]
        if not passage["body_markdown"].strip():
            raise ValueError("EMPTY_EXCLUSIVE_PASSAGE")
        question["stem_markdown"] = passage["body_markdown"]
        question["visual_regions"] = (
            passage["visual_regions"] + question["visual_regions"]
        )
        question["uncertainties"] = passage["uncertainties"] + question["uncertainties"]
        question["passage_ids"] = []
        removed.add(passage["id"])
    result["passages"] = [p for p in passages if p["id"] not in removed]
    return result


def validate_graphical_options(packet, candidate, validator):
    """Permit a truly graphical option only with one distinct labelled region.

    A temporary validation sentinel satisfies a legacy nonempty-text check; it is
    never returned/stored as source text. Full page/crop fidelity review remains
    required and can reject a missing printed text or incorrect figure mapping.
    """
    import re

    checked = copy.deepcopy(candidate)
    for question in checked["questions"]:
        empty = [
            option for option in question["options"] if option["body_markdown"] == ""
        ]
        if not empty:
            continue
        regions = question["visual_regions"]
        used = set()
        for option in empty:
            label = option["label"]
            matches = [
                region
                for region in regions
                if re.search(
                    r"\b(?:alternativa|opção)\s+" + re.escape(label) + r"\b",
                    region["description"],
                    re.I,
                )
            ]
            if len(matches) != 1:
                raise ValueError("EMPTY_OPTION_REQUIRES_LABELLED_FIGURE")
            region = matches[0]
            identity = (region["page"], tuple(region["bbox"]))
            if identity in used:
                raise ValueError("GRAPHICAL_OPTIONS_REQUIRE_DISTINCT_FIGURES")
            used.add(identity)
            option["body_markdown"] = "Figura original (sentinela apenas da validação)"
    validator(packet, checked)
    return candidate


def source_review_can_accept(review):
    """A source-text pass cannot approve an explicitly missing shared context."""
    if review["fidelity"] != "pass":
        return False
    return not any(
        "passage_ids" in finding["field"]
        and any(
            word in finding["reason"].lower()
            for word in ["não", "fora", "ausente", "missing"]
        )
        for finding in review["findings"]
    )
