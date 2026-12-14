#!/usr/bin/env python3
"""Palm oil process flow and verification boundary diagram.

The ten stages run from plantation harvest through retirement or export. Codes
mark the verification claim described in paper/main.tex. The SVG is written with
plain Python and converted to PDF with the cairosvg already installed for
/usr/bin/python3. No package is installed by this script. Colors are black and
gray, and all text is at least 7 pt at the 504 pt paper width.

Run:
  /usr/bin/python3 paper/figures/process_flow.py
"""
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
SVG = HERE / "fig-process-flow.svg"
PDF = HERE / "fig-process-flow.pdf"

W = 504
H = 128

STAGES = [
    ("Plantation", "harvest of", "fresh fruit bunches", "O", "white", "dash"),
    ("Collection ramp", "aggregation", "", "O", "white", "dash"),
    ("Mill extraction", "to crude palm oil", "", "O", "white", "dash"),
    ("Lot mint with", "origin hash", "", "E", "#bbbbbb", "solid"),
    ("Bulking and", "storage", "", "O", "white", "dash"),
    ("Custody", "transfer", "", "V Z", "#dddddd", "solid"),
    ("Split into", "child lots", "", "V Z", "#dddddd", "solid"),
    ("Merge into", "certified blend", "", "V Z", "#dddddd", "solid"),
    ("Administrative", "freeze and", "suspension", "O", "white", "dash"),
    ("Retirement", "or export", "", "V O", "white", "solid"),
]


def txt(x: float, y: float, value: str, size: float = 7.0, weight: str = "normal", fill: str = "#000000") -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="Helvetica,Arial,sans-serif" '
        f'font-size="{size:.1f}" font-weight="{weight}" fill="{fill}">{escape(value)}</text>'
    )


def box(x: float, y: float, w: float, h: float, fill: str, stroke: str, dash: bool) -> str:
    d = ' stroke-dasharray="3 2"' if dash else ""
    return (
        f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
        f'fill="{fill}" stroke="{stroke}" stroke-width="1.0"{d}/>'
    )


def arrow(x1: float, y1: float, x2: float, y2: float) -> str:
    bx = x2 - 4 if x2 >= x1 else x2 + 4
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="#555555" stroke-width="1.0"/>'
        f'<polygon points="{x2:.1f},{y2:.1f} {bx:.1f},{y2 - 3:.1f} {bx:.1f},{y2 + 3:.1f}" fill="#555555"/>'
    )


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}pt" height="{H}pt" viewBox="0 0 {W} {H}">',
        box(0.5, 0.5, W - 1, H - 1, "white", "#444444", False),
        txt(8, 9, "Palm oil process flow and verification boundary", 9, "normal"),
        txt(8, 15, "Stages 1 to 10 run in order from field to export. Codes mark what the verification layer covers.", 7),
    ]
    bw, gap, top = 94, 8, 18
    for idx, (a, b, c, codes, fill, stroke_kind) in enumerate(STAGES):
        row, col = divmod(idx, 5)
        x = 2 + col * (bw + gap) if row == 0 else 2 + (4 - col) * (bw + gap)
        y = top + row * 36
        parts.append(box(x, y, bw, 34, fill, "black" if stroke_kind == "solid" else "#666666", stroke_kind == "dash"))
        parts.append(txt(x + 4, y + 6, f"{idx + 1}.", 7.5, "normal"))
        parts.append(txt(x + 4, y + 12, a, 7.2, "normal"))
        parts.append(txt(x + 4, y + 19, b, 7))
        if c:
            parts.append(txt(x + 4, y + 25, c, 7))
        parts.append(txt(x + 4, y + 31, codes, 7, "normal", "#333333"))
        if col < 4:
            if row == 0:
                parts.append(arrow(x + bw, y + 17, x + bw + gap - 1, y + 17))
            else:
                parts.append(arrow(x, y + 17, x - (gap - 1), y + 17))
    wrap_x = 2 + 4 * (bw + gap) + bw / 2
    parts.append(arrow(wrap_x, top + 34, wrap_x, top + 36))
    ly = 96
    parts.append(txt(8, ly, "O outside claim   V signed oracle verdict   Z plot witness hidden by ZK proof   E exposed through oracle path or registration", 7.2, "normal"))
    parts.append(txt(8, ly + 9, "Claim: spatial no loss for plots inside the 32 by 32 window, against chain observers and counterparties.", 7))
    parts.append(txt(8, ly + 18, "Registrar and oracle path are outside the claim. Area class, tile queries and registration stay exposed.", 7))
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
