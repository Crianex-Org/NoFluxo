"""Generate Flutter brand colors from authoritative website tokens; no network."""

from pathlib import Path
import argparse
import hashlib
import json
import math
import re

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "frontend/src/app.css"
TARGET = ROOT / "nofluxo_estudos/lib/ui/web_tokens.g.dart"
ROLES = (
    "background",
    "foreground",
    "card",
    "primary",
    "primary-foreground",
    "secondary",
    "muted-foreground",
    "border",
    "border-strong",
    "destructive",
    "status-success",
    "status-warning",
    "status-danger",
    "status-info",
    "ai",
    "ai-soft",
    "accent",
    "accent-foreground",
    "ring",
    "input",
)


def extract(css):
    result = {}
    for theme, selector in (("light", r":root"), ("dark", r"\.dark")):
        blocks = re.findall(selector + r"\s*\{([^{}]*)\}", css, re.S)
        if len(blocks) != 1:
            raise ValueError("Expected exactly one authoritative theme block")
        values = {}
        for role in ROLES:
            matches = re.findall(r"--" + re.escape(role) + r":\s*([^;]+);", blocks[0])
            if len(matches) != 1:
                raise ValueError("Missing or ambiguous token: " + theme + "/" + role)
            match = re.fullmatch(
                r"([\d.]+)\s+([\d.]+)%\s+([\d.]+)%", matches[0].strip()
            )
            if not match:
                raise ValueError("Expected literal HSL token: " + role)
            value = [float(x) for x in match.groups()]
            if (
                not all(math.isfinite(x) for x in value)
                or not 0 <= value[0] <= 360
                or not all(0 <= x <= 100 for x in value[1:])
            ):
                raise ValueError("Out of range HSL token: " + role)
            values[role] = value
        result[theme] = values
    return result


def render(tokens):
    digest = hashlib.sha256(json.dumps(tokens, sort_keys=True).encode()).hexdigest()
    lines = [
        "// GENERATED: python3 scripts/design/generate_flutter_tokens.py",
        "// Website tokens are authoritative; mobile overrides live in theme.dart.",
        "// Token SHA256: " + digest,
        "import 'package:flutter/material.dart';",
        "",
        "abstract final class NoFluxoWebTokens {",
    ]
    for theme in ("light", "dark"):
        lines.append("  static const " + theme + " = <String, List<double>>{")
        for role, value in tokens[theme].items():
            lines.append(
                "    '" + role + "': [" + ", ".join(str(x) for x in value) + "],"
            )
        lines.append("  };")
    lines += [
        "",
        "  static Color color(String role, Brightness brightness) {",
        "    final values = brightness == Brightness.dark ? dark : light;",
        "    final hsl = values[role];",
        "    if (hsl == null) throw ArgumentError.value(role, 'role');",
        "    return HSLColor.fromAHSL(1, hsl[0], hsl[1] / 100, hsl[2] / 100)",
        "        .toColor();",
        "  }",
        "}",
        "",
    ]
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    expected = render(extract(SOURCE.read_text()))
    if args.check:
        if not TARGET.is_file() or TARGET.read_text() != expected:
            raise SystemExit("Flutter tokens differ from website; run design:generate.")
        print("Website/Flutter token parity verified (20 roles, both themes).")
    else:
        TARGET.write_text(expected)
        print("Generated Flutter tokens from website (20 roles, both themes).")


if __name__ == "__main__":
    main()
