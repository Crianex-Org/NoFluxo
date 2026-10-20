#!/usr/bin/env python3
"""Generate the Dart tables of the comment filter from the server lexicon; no network.

Source of truth: backend/src/services/studies/comment-filter.pt-BR.json (+ comment-filter.vectors.json).
Writes nofluxo_estudos/lib/data/comment_filter.g.dart (normalized lists, NFKC/NFKD tables from Python
unicodedata for the ranges below, header with the lexicon SHA256 and unidata_version) and
nofluxo_estudos/test/comment_filter_vectors.g.json (the golden vectors with the same lexicon SHA).
`--check` exits non-zero when either file diverges. Plan: plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md (3.1, 3.2).
The normalization below mirrors comment-filter.ts steps 2-4 and 8 (confusables, NFKD without Mn, ASCII lowercase, collapse).
"""

from pathlib import Path
import argparse
import hashlib
import json
import re
import sys
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
LEXICON = ROOT / "backend/src/services/studies/comment-filter.pt-BR.json"
VECTORS = ROOT / "backend/src/services/studies/comment-filter.vectors.json"
TARGET = ROOT / "nofluxo_estudos/lib/data/comment_filter.g.dart"
VECTORS_COPY = ROOT / "nofluxo_estudos/test/comment_filter_vectors.g.json"
# Ranges covered by the NFKC/NFKD tables (plan 3.1; the extra compatibility blocks only add hits).
RANGES = (
    (0x0080, 0x00FF),  # Latin-1 Supplement
    (0x0100, 0x017F),  # Latin Extended-A
    (0x0180, 0x024F),  # Latin Extended-B
    (0x02B0, 0x02FF),  # Spacing modifier letters (superscript letters)
    (0x1D00, 0x1DBF),  # Phonetic extensions (superscript/subscript letters)
    (0x1E00, 0x1EFF),  # Latin Extended Additional
    (0x2070, 0x209F),  # Superscripts and subscripts
    (0x2100, 0x214F),  # Letterlike symbols
    (0x2460, 0x24FF),  # Enclosed alphanumerics
    (0xFB00, 0xFB06),  # Latin ligatures
    (0xFF00, 0xFFEF),  # Fullwidth and halfwidth forms
    (0x1D400, 0x1D7FF),  # Mathematical alphanumeric symbols
)
CODE_POINTS = [cp for lo, hi in RANGES for cp in range(lo, hi + 1)]


def ascii_lower(text):
    return "".join(chr(ord(c) + 32) if "A" <= c <= "Z" else c for c in text)


def plain(text, confusables):
    """Steps 2-4: confusables, NFKD, drop Mn, lowercase (ASCII only)."""
    mapped = "".join(confusables.get(c, c) for c in text)
    decomposed = unicodedata.normalize("NFKD", mapped)
    return ascii_lower(
        "".join(c for c in decomposed if unicodedata.category(c) != "Mn")
    )


def words(text):
    return [w for w in re.split(r"[^a-z0-9]+", text) if w]


def collapse(text):
    return re.sub(r"([a-z])\1+", r"\1", text)


def normalize_entry(entry, confusables):
    return " ".join(collapse(w) for w in words(plain(entry, confusables)))


def context_entry(entry, confusables):
    return " ".join(words(plain(entry, confusables)))


def normalize_lists(lex):
    conf = lex["confusables"]
    block = [normalize_entry(e, conf) for e in lex["block"]]
    phrases = [normalize_entry(e, conf) for e in lex["block_phrases"]]
    substrings = [
        normalize_entry(e, conf).replace(" ", "") for e in lex["block_substring"]
    ]
    allow = [normalize_entry(e, conf) for e in lex["allow"]]
    return {
        "block": block,
        "phrases": phrases,
        "substrings": substrings,
        "allow": allow,
        "phone_context": [context_entry(e, conf) for e in lex["phone_context"]],
        "social_context": [context_entry(e, conf) for e in lex["social_context"]],
    }


def check_collisions(lex, lists):
    """Returns (warnings, errors) per plan 3.2 'Checagem de colisao'."""
    warnings, errors = [], []
    for name, source in (
        ("block", lex["block"]),
        ("block_phrases", lex["block_phrases"]),
    ):
        seen = {}
        normalized = lists["block" if name == "block" else "phrases"]
        for raw, norm in zip(source, normalized):
            if not norm:
                errors.append("%s entry normalizes to empty: %r" % (name, raw))
            elif norm in seen:
                warnings.append(
                    "%s entries %r and %r collapse to %r"
                    % (name, seen[norm], raw, norm)
                )
            else:
                seen[norm] = raw
    allow = set(lists["allow"])
    for raw, norm in zip(lex["block"], lists["block"]):
        if norm in allow:
            errors.append("block entry %r equals an allow entry" % raw)
    for raw, norm in zip(lex["block_phrases"], lists["phrases"]):
        if norm in allow:
            errors.append("block_phrases entry %r equals an allow entry" % raw)
    for raw, norm in zip(lex["block_substring"], lists["substrings"]):
        if len(norm) < 7:
            errors.append(
                "block_substring entry %r has fewer than 7 normalized characters" % raw
            )
    for raw, norm in zip(lex["allow"], lists["allow"]):
        if not norm:
            errors.append("allow entry normalizes to empty: %r" % raw)
    return warnings, errors


def unicode_tables(confusables):
    nfkc, nfkd, compose = {}, {}, {}
    keys = sorted(set(CODE_POINTS) | {ord(c) for c in confusables})
    for cp in keys:
        char = chr(cp)
        if unicodedata.normalize("NFKC", char) != char:
            nfkc[cp] = unicodedata.normalize("NFKC", char)
        if unicodedata.normalize("NFKD", char) != char:
            nfkd[cp] = unicodedata.normalize("NFKD", char)
        decomposition = unicodedata.decomposition(char)
        parts = decomposition.split()
        if parts and not parts[0].startswith("<") and len(parts) == 2:
            base, mark = int(parts[0], 16), int(parts[1], 16)
            if unicodedata.normalize("NFC", chr(base) + chr(mark)) == char:
                compose[(base << 21) | mark] = cp
    return nfkc, nfkd, compose


def dart_string(text):
    out = []
    for c in text:
        if " " <= c < "\x7f" and c not in "'\\$":
            out.append(c)
        else:
            out.append("\\u{%X}" % ord(c))
    return "'" + "".join(out) + "'"


def dart_set(name, doc, values, kind="String"):
    items = sorted(set(values))
    literal = (lambda v: dart_string(v)) if kind == "String" else (lambda v: "0x%X" % v)
    lines = ["/// " + doc, "const Set<%s> %s = {" % (kind, name)]
    lines += ["  %s," % literal(v) for v in items]
    return lines + ["};", ""]


def dart_map(name, doc, mapping, key_hex=True, value="String"):
    lines = ["/// " + doc, "const Map<int, %s> %s = {" % (value, name)]
    for key in sorted(mapping):
        v = mapping[key]
        lines.append(
            "  0x%X: %s," % (key, dart_string(v) if value == "String" else "0x%X" % v)
        )
    return lines + ["};", ""]


def render(lex, lex_sha, lists):
    nfkc, nfkd, compose = unicode_tables(lex["confusables"])
    tlds = sorted(lex["link_tlds"], key=lambda t: (-len(t), t))
    lines = [
        "// GENERATED: python3 scripts/studies/generate_comment_filter_dart.py",
        "// Source: backend/src/services/studies/comment-filter.pt-BR.json (the server decides; this is only a pre-check).",
        "// Lexicon SHA256: " + lex_sha,
        "// Unicode data: " + unicodedata.unidata_version,
        "// ignore_for_file: lines_longer_than_80_chars",
        "",
        "const String kCommentFilterVersion = %s;" % dart_string(lex["version"]),
        "const String kCommentFilterSha256 = %s;" % dart_string(lex_sha),
        "const String kCommentFilterUnicodeVersion = %s;"
        % dart_string(unicodedata.unidata_version),
        "",
    ]
    lines += dart_set("kBlock", "Single normalized tokens.", lists["block"])
    lines += dart_set(
        "kBlockPhrases",
        "Normalized expressions of 2-4 tokens joined by one space.",
        lists["phrases"],
    )
    lines += [
        "/// Long normalized terms matched inside the concatenation of tokens.",
        "const List<String> kBlockSubstring = [",
    ]
    lines += ["  %s," % dart_string(v) for v in sorted(set(lists["substrings"]))] + [
        "];",
        "",
    ]
    lines += dart_set(
        "kAllow",
        "Allowed tokens and expressions (take precedence over the hit they cover).",
        lists["allow"],
    )
    lines += ["const List<String> kAllowedLinkDomains = ["]
    lines += ["  %s," % dart_string(v) for v in lex["allowed_link_domains"]] + [
        "];",
        "",
    ]
    lines += ["/// Longest first, as in the server."]
    lines += (
        ["const List<String> kLinkTlds = ["]
        + ["  %s," % dart_string(v) for v in tlds]
        + ["];", ""]
    )
    lines += dart_set(
        "kBareHosts", "Exact bare hosts (shorteners, contact links).", lex["bare_hosts"]
    )
    lines += dart_set("kDdd", "Official Brazilian area codes.", lex["ddd"])
    lines += dart_set(
        "kPhoneContext",
        "Words that make a digit sequence a phone number.",
        lists["phone_context"],
    )
    lines += dart_set(
        "kSocialContext",
        "Words that make an @handle a contact.",
        lists["social_context"],
    )
    lines += dart_set(
        "kInvisibleFillers",
        "Non-Cf invisible fillers removed in stage A.",
        [ord(c) for c in lex["invisible_fillers"]],
        "int",
    )
    lines += dart_map(
        "kConfusables",
        "Look-alike letters (step 2).",
        {ord(k): v for k, v in lex["confusables"].items()},
    )
    lines += dart_map("kNfkc", "NFKC of single characters that change (stage A).", nfkc)
    lines += dart_map(
        "kNfkd",
        "NFKD of single characters that change (step 3; Mn removed by the caller).",
        nfkd,
    )
    lines += dart_map(
        "kCompose",
        "Canonical composition pairs, key = (base << 21) | mark.",
        compose,
        value="int",
    )
    return "\n".join(lines)


def render_vectors_copy(lex, lex_sha, vectors_bytes):
    payload = {
        "lexicon_sha256": lex_sha,
        "lexicon_version": lex["version"],
        "vectors_sha256": hashlib.sha256(vectors_bytes).hexdigest(),
        "vectors": json.loads(vectors_bytes.decode("utf-8")),
    }
    return json.dumps(payload, ensure_ascii=True, indent=1) + "\n"


def build(lexicon_path=LEXICON, vectors_path=VECTORS):
    raw = lexicon_path.read_bytes()
    lex = json.loads(raw.decode("utf-8"))
    lex_sha = hashlib.sha256(raw).hexdigest()
    lists = normalize_lists(lex)
    warnings, errors = check_collisions(lex, lists)
    if errors:
        raise ValueError("Comment filter lexicon errors:\n" + "\n".join(errors))
    return (
        render(lex, lex_sha, lists),
        render_vectors_copy(lex, lex_sha, vectors_path.read_bytes()),
        warnings,
    )


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args(argv)
    dart, vectors, warnings = build()
    for warning in warnings:
        print("WARN " + warning, file=sys.stderr)
    if args.check:
        for path, expected in ((TARGET, dart), (VECTORS_COPY, vectors)):
            if not path.is_file() or path.read_text(encoding="utf-8") != expected:
                raise SystemExit(
                    "%s differs from the lexicon/vectors; run %s"
                    % (path.relative_to(ROOT), Path(__file__).name)
                )
        print(
            "Comment filter Dart tables and vectors verified (lexicon %s)."
            % json.loads(LEXICON.read_text())["version"]
        )
    else:
        TARGET.write_text(dart, encoding="utf-8")
        VECTORS_COPY.write_text(vectors, encoding="utf-8")
        print(
            "Generated comment filter Dart tables and vectors (Unicode %s)."
            % unicodedata.unidata_version
        )


if __name__ == "__main__":
    main()
