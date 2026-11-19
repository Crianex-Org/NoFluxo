#!/usr/bin/env python3
"""Store screenshots for Project Agave.

Composes real simulator captures (status bar overridden to 9:41) into
marketing screenshots: purple brand gradient, a two-line headline with one
gold accent word, a short subline and the screen inside a phone frame.
Renders HTML with headless Chrome at the exact store sizes.

Usage: generate.py <captures_dir> <out_dir>
"""

from __future__ import annotations

import base64
import html
import subprocess
import sys
from pathlib import Path

CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
HERE = Path(__file__).resolve().parent
MARKER = HERE.parent.parent / "assets" / "brand" / "PermanentMarker-Regular.ttf"

# (capture file, headline with *accent*, subline)
SHOTS = [
    (
        "unit-path.png",
        "Estude no *fluxo* do edital",
        "Cartões ligados por setas mostram a ordem de cada disciplina.",
    ),
    (
        "practice-feedback.png",
        "Erre, entenda e *avance*",
        "A correção e a explicação aparecem logo depois da resposta.",
    ),
    (
        "exam-folded.png",
        "Simulado CGU com o *relógio* no topo",
        "170 itens, 5 horas contínuas e o índice a um toque.",
    ),
    (
        "stats-top.png",
        "Veja sua *evolução*",
        "XP por dia, acertos e conteúdos em gráficos animados.",
    ),
    (
        "completion.png",
        "Ganhe *XP* a cada sessão",
        "Estrelas, níveis, meta diária e ofensiva para manter o ritmo.",
    ),
    (
        "reviews.png",
        "Revise na *hora certa*",
        "Repetição espaçada traz de volta o que está sendo esquecido.",
    ),
]

SIZES = {
    "ios-6.9": (1320, 2868),
    "play-phone": (1080, 1920),
}


def data_uri(path: Path, mime: str) -> str:
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


def headline_html(text: str) -> str:
    parts = text.split("*")
    return "".join(
        f'<span class="accent">{html.escape(p)}</span>' if i % 2 else html.escape(p)
        for i, p in enumerate(parts)
    )


def page(w: int, h: int, capture: Path, head: str, sub: str) -> str:
    u = w / 1320  # every measure scales from the 6.9" design
    phone_w = w * (0.74 if h / w > 2 else 0.6)
    bezel = 22 * u
    screen_h = phone_w * 2622 / 1206
    shot = data_uri(capture, "image/png")
    marker = data_uri(MARKER, "font/ttf")
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Marker; src: url({marker}); }}
html, body {{ margin: 0; width: {w}px; height: {h}px; overflow: hidden; }}
body {{
  font-family: -apple-system, "SF Pro Display", "Helvetica Neue", sans-serif;
  background:
    radial-gradient(circle at 18% 12%, rgba(255,255,255,.18), transparent 42%),
    radial-gradient(circle at 92% 70%, rgba(255,196,0,.16), transparent 38%),
    linear-gradient(165deg, hsl(262,86%,62%) 0%, hsl(258,77%,48%) 48%, hsl(256,72%,26%) 100%);
  color: white; position: relative;
}}
.deco {{ position: absolute; inset: 0; opacity: .16; }}
.top {{ position: absolute; left: {96*u}px; right: {96*u}px; top: {150*u}px; }}
.brand {{ font-family: Marker; font-size: {44*u}px; letter-spacing: {1*u}px; opacity: .92; }}
.brand small {{ font-family: inherit; }}
.brand span {{ font-family: -apple-system, sans-serif; font-weight: 700; font-size: {30*u}px;
  letter-spacing: 0; margin-left: {12*u}px; opacity: .85; }}
h1 {{ margin: {34*u}px 0 0; font-size: {112*u}px; line-height: 1.02; font-weight: 800;
  letter-spacing: {-3*u}px; }}
.accent {{ color: hsl(45,100%,56%); }}
p {{ margin: {30*u}px 0 0; font-size: {46*u}px; line-height: 1.3; font-weight: 500;
  color: rgba(255,255,255,.84); max-width: {1050*u}px; }}
.phone {{
  position: absolute; left: {(w - phone_w) / 2}px; width: {phone_w}px;
  top: {h * (0.335 if h / w > 2 else 0.375)}px; height: {screen_h + 2 * bezel}px;
  background: #0d0a17; border-radius: {phone_w * 0.135}px; padding: {bezel}px;
  box-sizing: border-box;
  box-shadow: 0 {40*u}px {120*u}px rgba(15,4,48,.55), 0 0 0 {3*u}px rgba(255,255,255,.12);
}}
.phone img {{ width: 100%; height: 100%; display: block; object-fit: cover;
  border-radius: {phone_w * 0.112}px; }}
</style></head><body>
<svg class="deco" viewBox="0 0 {w} {h}" preserveAspectRatio="none">
  <g fill="none" stroke="white" stroke-width="{6*u}" stroke-linecap="round" stroke-linejoin="round">
    <rect x="{w-250*u}" y="{h*0.30}" width="{300*u}" height="{150*u}" rx="{36*u}"/>
    <path d="M{w-120*u} {h*0.30+150*u} V{h*0.30+270*u} H{w-60*u}"/>
    <rect x="{-60*u}" y="{h*0.55}" width="{230*u}" height="{130*u}" rx="{32*u}"/>
    <path d="M{90*u} {h*0.55+130*u} V{h*0.55+250*u} H{30*u}"/>
  </g>
</svg>
<div class="top">
  <div class="brand">PROJECT AGAVE<span>Estudos</span></div>
  <h1>{headline_html(head)}</h1>
  <p>{html.escape(sub)}</p>
</div>
<div class="phone"><img src="{shot}"></div>
</body></html>"""


def feature_graphic(capture: Path) -> str:
    marker = data_uri(MARKER, "font/ttf")
    shot = data_uri(capture, "image/png")
    return f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face {{ font-family: Marker; src: url({marker}); }}
html, body {{ margin:0; width:1024px; height:500px; overflow:hidden; }}
body {{ font-family: -apple-system, sans-serif; color:white; position:relative;
  background: radial-gradient(circle at 15% 20%, rgba(255,255,255,.18), transparent 45%),
  linear-gradient(120deg, hsl(262,86%,60%), hsl(258,77%,46%) 55%, hsl(256,72%,26%)); }}
.t {{ position:absolute; left:64px; top:104px; width:520px; }}
.b {{ font-family: Marker; font-size:30px; opacity:.92; }}
h1 {{ margin:14px 0 0; font-size:58px; line-height:1.02; font-weight:800; letter-spacing:-1.5px; }}
h1 span {{ color: hsl(45,100%,56%); }}
p {{ margin:18px 0 0; font-size:22px; line-height:1.35; color: rgba(255,255,255,.85); }}
.ph {{ position:absolute; right:84px; top:56px; width:290px; height:640px; background:#0d0a17;
  border-radius:40px; padding:8px; box-sizing:border-box; transform: rotate(-6deg);
  box-shadow: 0 30px 80px rgba(15,4,48,.6); }}
.ph img {{ width:100%; height:100%; object-fit:cover; object-position: top; border-radius:33px; display:block; }}
</style></head><body>
<div class="t"><div class="b">PROJECT AGAVE</div><h1>Seu próximo <span>passo nos estudos</span></h1>
<p>Teoria, questões, revisões e simulados no fluxo do edital.</p></div>
<div class="ph"><img src="{shot}"></div>
</body></html>"""


def render(html_text: str, out: Path, w: int, h: int) -> None:
    src = out.with_suffix(".html")
    src.write_text(html_text, encoding="utf-8")
    subprocess.run(
        [
            CHROME,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=1",
            f"--window-size={w},{h}",
            f"--screenshot={out}",
            src.as_uri(),
        ],
        check=True,
        capture_output=True,
    )
    src.unlink()


def main() -> None:
    captures, out = Path(sys.argv[1]), Path(sys.argv[2])
    for store, (w, h) in SIZES.items():
        folder = out / store
        folder.mkdir(parents=True, exist_ok=True)
        for i, (name, head, sub) in enumerate(SHOTS, 1):
            render(
                page(w, h, captures / name, head, sub), folder / f"{i:02d}.png", w, h
            )
    render(
        feature_graphic(captures / "unit-path.png"),
        out / "play-feature-graphic.png",
        1024,
        500,
    )
    print("ok", out)


if __name__ == "__main__":
    main()
