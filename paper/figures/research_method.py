#!/usr/bin/env python3
"""Design Science Research method diagram for the thesis paper.

Three columns follow the Vaishnavi and Kuechler process: knowledge flows on the
left, the five process steps in the middle, and the outputs of this study on the
right. Arrows return from development and evaluation (circumscription) and from
the conclusion to the knowledge contribution. The SVG is written with plain
Python and converted to PDF with the cairosvg already installed for
/usr/bin/python3. No package is installed by this script. Colors are black and
gray and all text is at least 7 pt at the 504 pt paper width.

Run:
  /usr/bin/python3 paper/figures/research_method.py
"""
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
SVG = HERE / "fig-research-method.svg"
PDF = HERE / "fig-research-method.pdf"

W = 504
H = 116

STEPS = [
    ("Awareness of problem", "EUDR disclosure, four gaps, RQ1 to RQ4",
     "Proposal", "Problem, prior work, questions"),
    ("Suggestion", "Two checking paths, three layers",
     "Tentative design", "Oracle and ZK paths, dossier"),
    ("Development", "GIS oracle, Noir circuit, contracts, dossier",
     "Artifact", "Code, circuit, contracts"),
    ("Evaluation", "67 corpus and 1,500 stress plots, gas, mutants",
     "Performance measures", "Agreement, gas, time, leakage"),
    ("Conclusion", "Results, scope, and limits",
     "Results", "Answers to RQ1 to RQ4"),
]


def txt(x: float, y: float, value: str, size: float = 7.0,
        weight: str = "normal", fill: str = "#000000",
        anchor: str = "start") -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="Times,\'Times New Roman\',serif" '
        f'font-size="{size:.1f}" font-weight="{weight}" fill="{fill}" '
        f'text-anchor="{anchor}">{escape(value)}</text>'
    )


def box(x: float, y: float, w: float, h: float, fill: str,
        stroke: str, dash: bool) -> str:
    d = ' stroke-dasharray="3 2"' if dash else ""
    return (
        f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
        f'fill="{fill}" stroke="{stroke}" stroke-width="1.0"{d}/>'
    )


def arrow(x1: float, y1: float, x2: float, y2: float) -> str:
    """Straight arrow in one direction, horizontal or vertical."""
    if abs(x2 - x1) >= abs(y2 - y1):
        bx = x2 - 4 if x2 >= x1 else x2 + 4
        head = f"{bx:.1f},{y2 - 3:.1f} {bx:.1f},{y2 + 3:.1f}"
    else:
        by = y2 - 4 if y2 >= y1 else y2 + 4
        head = f"{x2 - 3:.1f},{by:.1f} {x2 + 3:.1f},{by:.1f}"
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="#555555" stroke-width="1.0"/>'
        f'<polygon points="{x2:.1f},{y2:.1f} {head}" fill="#555555"/>'
    )


def line(x1: float, y1: float, x2: float, y2: float) -> str:
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="#555555" stroke-width="1.0"/>'
    )


def build_svg() -> str:
    p = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}pt" height="{H}pt" viewBox="0 0 {W} {H}">',
        box(0.5, 0.5, W - 1, H - 1, "white", "#444444", False),
        txt(8, 7, "Knowledge Flows", 7.5, "bold"),
        txt(142, 7, "Process Steps", 7.5, "bold"),
        txt(344, 7, "Outputs", 7.5, "bold"),
        line(4, 10, 500, 10),
    ]

    # Knowledge contribution oval and labels in the left column.
    p.append(
        '<ellipse cx="56" cy="48" rx="48" ry="13" fill="#e6e6e6" '
        'stroke="#444444" stroke-width="1.0"/>'
    )
    p.append(txt(56, 46, "Knowledge", 7.5, "bold", anchor="middle"))
    p.append(txt(56, 54, "Contribution", 7.5, "bold", anchor="middle"))
    p.append(txt(8, 80, "Circumscription", 7, "bold"))
    p.append(txt(8, 88, "tests send us back", 7, "normal", "#333333"))
    p.append(txt(8, 105, "Operation and goal", 7, "normal", "#333333"))
    p.append(txt(8, 113, "knowledge", 7, "normal", "#333333"))

    bx, bw, bh, top, gap = 142, 184, 18, 14, 3
    step_ys = [top + i * (bh + gap) for i in range(5)]

    # Knowledge flow arrows in dedicated corridors left of the step boxes.
    p.append(line(56, 35, 56, 23))
    p.append(arrow(56, 23, 140, 23))
    # Circumscription from development and evaluation back to the oval.
    p.append(line(130, 48, 130, step_ys[3] + 9))
    p.append(arrow(130, 48, 104, 48))
    p.append(arrow(bx, step_ys[2] + 9, 130, step_ys[2] + 9))
    p.append(arrow(bx, step_ys[3] + 9, 130, step_ys[3] + 9))
    # Conclusion route up to the oval, in a separate corridor at x = 120.
    p.append(line(120, 67, 120, step_ys[4] + 9))
    p.append(arrow(bx, step_ys[4] + 9, 120, step_ys[4] + 9))
    p.append(line(120, 67, 56, 67))
    p.append(arrow(56, 67, 56, 62))

    for idx, (name, did, out, note) in enumerate(STEPS):
        y = step_ys[idx]
        p.append(box(bx, y, bw, bh, "#e6e6e6" if idx % 2 == 0 else "#f2f2f2",
                     "black", False))
        p.append(txt(bx + 5, y + 6.8, name, 7.5, "bold"))
        p.append(txt(bx + 5, y + 15.5, did, 7, "normal", "#222222"))
        p.append(txt(344, y + 7, out, 7.5, "bold"))
        p.append(txt(344, y + 15.5, note, 7, "normal", "#333333"))
        p.append(arrow(bx + bw, y + 9, 340, y + 9))
        if idx < 4:
            p.append(arrow(bx + bw / 2, y + bh, bx + bw / 2, step_ys[idx + 1]))

    p.append("</svg>")
    return "\n".join(p)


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
