#!/usr/bin/env python3
"""Adversary and leakage boundary diagram for the thesis paper.

The four adversaries and the hidden and exposed fields are taken from the
confidentiality boundary in paper/main.tex. The SVG is written with plain Python
and converted to PDF with the cairosvg already installed for /usr/bin/python3.
No package is installed by this script. Colors are black and gray.

Run:
  /usr/bin/python3 paper/figures/adversary_boundary.py
"""
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
SVG = HERE / "fig-adversary-boundary.svg"
PDF = HERE / "fig-adversary-boundary.pdf"

WIDTH = 504
HEIGHT = 145

ADVERSARIES = [
    (
        "Chain observer",
        "honest but curious",
        ["public C, R, epoch, aClass, binding", "nullifier N, proof, timing"],
        ["vertices, n, salt, window origin", "cell mask, tile keys, Merkle paths"],
        ["two bit area class", "linkability if C or wallet repeats"],
    ),
    (
        "Curious verifier",
        "honest but curious",
        ["public inputs and proof"],
        ["vertices, n, salt, window", "tiles and Merkle paths"],
        ["area class, R, epoch", "registration link"],
    ),
    (
        "Counterparty",
        "honest but curious",
        ["public inputs, pass verdict", "escrow terms"],
        ["exact coordinates and shape", "salt and window origin"],
        ["area class", "external registration correlation"],
    ),
    (
        "Tile server",
        "adversarial",
        ["k chunk keys or exact window", "query time and repeats"],
        ["vertices, salt, C, inside mask", "which of k chunks is real"],
        ["region to one of k chunks", "timing and repeat queries"],
    ),
]


def text(x: float, y: float, value: str, size: float = 8.0, weight: str = "normal", fill: str = "#000000") -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="Helvetica,Arial,sans-serif" '
        f'font-size="{size:.1f}" font-weight="{weight}" fill="{fill}">{escape(value)}</text>'
    )


def rect(x: float, y: float, w: float, h: float, stroke: str = "#000000", fill: str = "#ffffff", dash: str = "") -> str:
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
        f'fill="{fill}" stroke="{stroke}" stroke-width="1.0"{d}/>'
    )


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}pt" height="{HEIGHT}pt" '
        f'viewBox="0 0 {WIDTH} {HEIGHT}">',
        rect(0.5, 0.5, WIDTH - 1, HEIGHT - 1, "#444444"),
        text(10, 12, "Adversary model and confidentiality boundary", 10, "normal"),
        text(10, 20, "Claim holds only for window plots, against honest but curious observers", 7.5, "normal", "#333333"),
        text(10, 28, "Adversary and role", 8, "normal"),
        text(136, 28, "Hidden by the proof", 8, "normal"),
        text(294, 28, "Exposed outside the proof", 8, "normal"),
    ]
    for i, (name, role, seen, hidden, exposed) in enumerate(ADVERSARIES):
        y = 32 + i * 24
        parts.append(rect(8, y, 118, 23, "#555555"))
        parts.append(text(12, y + 8, name, 8, "normal"))
        for j, line in enumerate(seen):
            parts.append(text(12, y + 15 + j * 7, line, 7, "normal", "#333333"))
        parts.append(rect(132, y, 154, 23, "#777777", dash="3 2"))
        parts.append(text(136, y + 8, hidden[0], 7.2))
        parts.append(text(136, y + 18, hidden[1], 7.2))
        parts.append(rect(292, y, 204, 23, "#777777", dash="3 2"))
        parts.append(text(296, y + 8, exposed[0], 7.2))
        parts.append(text(296, y + 18, exposed[1], 7.2))
    foot = 32 + 4 * 24 + 2
    parts.append(rect(8, foot, 488, 12, "#000000"))
    parts.append(text(12, foot + 6, "Outside the claim: registrar and oracle operator, trusted for correctness not privacy. Tile server is not private information retrieval.", 7, "normal"))
    parts.append("</svg>")
    return "\n".join(parts)


def main() -> None:
    SVG.write_text(build_svg(), encoding="utf-8")
    import subprocess

    subprocess.run(
        [
            "/usr/bin/python3",
            "-c",
            "import cairosvg,sys; cairosvg.svg2pdf(url=sys.argv[1], write_to=sys.argv[2])",
            str(SVG),
            str(PDF),
        ],
        check=True,
    )
    print(f"wrote {SVG.name} ({SVG.stat().st_size} B) and {PDF.name} ({PDF.stat().st_size} B)")


if __name__ == "__main__":
    main()
