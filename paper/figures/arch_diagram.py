#!/usr/bin/env python3
"""Architecture diagram for the EUDR palm oil compliance system.

Grayscale, 7.10 in wide (511.2 pt) by 2.50 in tall (180 pt), designed for
full text width in a two-column IEEE paper with minimum 8.0 pt text.
Uses plain Python to build an SVG and converts it to fig-arch.pdf with
cairosvg (fonts embedded).

Run:
  /usr/bin/python3 paper/figures/arch_diagram.py
"""
from pathlib import Path
from xml.sax.saxutils import escape

HERE = Path(__file__).resolve().parent
PDF = HERE / "fig-arch.pdf"

W = 511.2  # 7.10 in at 72 pt/in
H = 180.0  # 2.50 in at 72 pt/in


def txt(
    x: float,
    y: float,
    value: str,
    size: float = 8.0,
    weight: str = "normal",
    fill: str = "#111111",
    anchor: str = "start",
    style: str = "normal",
) -> str:
    return (
        f'<text x="{x:.1f}" y="{y:.1f}" font-family="Helvetica,Arial,sans-serif" '
        f'font-size="{size:.1f}" font-weight="{weight}" font-style="{style}" '
        f'text-anchor="{anchor}" fill="{fill}">{escape(value)}</text>'
    )


def rect(
    x: float,
    y: float,
    w: float,
    h: float,
    fill: str = "#ffffff",
    stroke: str = "#222222",
    sw: float = 1.0,
    rx: float = 3.0,
    dash: str = "",
) -> str:
    d = f' stroke-dasharray="{dash}"' if dash else ""
    return (
        f'<rect x="{x:.1f}" y="{y:.1f}" width="{w:.1f}" height="{h:.1f}" '
        f'rx="{rx:.1f}" fill="{fill}" stroke="{stroke}" stroke-width="{sw:.1f}"{d}/>'
    )


def arrow(x1: float, y1: float, x2: float, y2: float, color: str = "#222222") -> str:
    import math

    angle = math.atan2(y2 - y1, x2 - x1)
    head = 5.0
    p1x = x2 - head * math.cos(angle - 0.45)
    p1y = y2 - head * math.sin(angle - 0.45)
    p2x = x2 - head * math.cos(angle + 0.45)
    p2y = y2 - head * math.sin(angle + 0.45)
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="{color}" stroke-width="1.1"/>'
        f'<polygon points="{x2:.1f},{y2:.1f} {p1x:.1f},{p1y:.1f} {p2x:.1f},{p2y:.1f}" fill="{color}"/>'
    )


def lock_icon(x: float, y: float) -> str:
    """Small crisp grayscale padlock icon at (x, y)."""
    return (
        f'<path d="M {x+1.8:.1f},{y+4.2:.1f} V {y+2.6:.1f} '
        f'A 2.2 2.2 0 0 1 {x+6.2:.1f},{y+2.6:.1f} V {y+4.2:.1f}" '
        f'fill="none" stroke="#111111" stroke-width="1.1"/>'
        f'<rect x="{x+0.8:.1f}" y="{y+4.2:.1f}" width="6.4" height="4.8" '
        f'rx="0.8" fill="#333333" stroke="#111111" stroke-width="0.6"/>'
    )


def build_svg() -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}pt" height="{H}pt" viewBox="0 0 {W} {H}">',
        rect(0, 0, W, H, fill="#ffffff", stroke="none", sw=0, rx=0),
    ]

    # Vertical dashed trust/chain boundaries
    parts.append(
        '<line x1="169" y1="4" x2="169" y2="176" stroke="#888888" stroke-width="1.0" stroke-dasharray="3 3"/>'
    )
    parts.append(
        '<line x1="351" y1="4" x2="351" y2="176" stroke="#888888" stroke-width="1.0" stroke-dasharray="3 3"/>'
    )

    # --- LEFT COLUMN: OFF-CHAIN PRIVATE SIDE ---
    lx, lw = 4.0, 160.0
    parts.append(rect(lx, 4, lw, 118, fill="#ffffff", stroke="#222222", sw=1.1))
    parts.append(rect(lx, 4, lw, 16, fill="#e6e6e6", stroke="#222222", sw=1.1))
    parts.append(txt(lx + lw / 2, 15, "Off-chain private side", 9.0, "bold", anchor="middle"))
    parts.append(txt(lx + 6, 29, "Shipment dossier (per shipment)", 8.0, "bold"))

    # Encrypted sub-box
    parts.append(rect(lx + 5, 33, lw - 10, 72, fill="#f2f2f2", stroke="#444444", sw=0.9))
    parts.append(lock_icon(lx + 9, 36))
    parts.append(txt(lx + 20, 44, "Envelope encrypted to", 8.0, "bold"))
    parts.append(txt(lx + 9, 53, "registered auditors:", 8.0, "bold"))
    parts.append(txt(lx + 9, 62, "(for example a third party", 8.0))
    parts.append(txt(lx + 9, 71, "auditor and competent authority)", 8.0))
    parts.append(txt(lx + 9, 81, "• Plot coordinates", 8.0))
    parts.append(txt(lx + 9, 91, "• Harvest records, quantities", 8.0))
    parts.append(txt(lx + 9, 101, "• Evidence and shipment ID", 8.0))

    # Plain in dossier line
    parts.append(txt(lx + 6, 116, "Plain: plot IDs, hashes, verdicts", 8.0))

    # Role: Auditor (bottom left)
    parts.append(rect(lx, 132, lw, 44, fill="#f7f7f7", stroke="#222222", sw=1.0))
    parts.append(rect(lx, 132, lw, 15, fill="#dddddd", stroke="#222222", sw=1.0))
    parts.append(txt(lx + lw / 2, 142.5, "Auditor (registered in PlotRegistry)", 8.0, "bold", anchor="middle"))
    parts.append(txt(lx + 6, 158, "Decrypts dossier fields", 8.0))
    parts.append(txt(lx + 6, 169, "Checks hashes vs. chain", 8.0))

    # Arrow: Dossier -> Auditor
    parts.append(arrow(lx + lw / 2, 122, lx + lw / 2, 131))

    # --- MIDDLE COLUMN: CHECKING & APPROVAL ---
    mx, mw = 174.0, 172.0

    # Oracle path
    parts.append(rect(mx, 4, mw, 48, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 4, mw, 15, fill="#e6e6e6", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 14.5, "Oracle path", 8.5, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 29, "Checks rules, signs verdict", 8.0))
    parts.append(rect(mx + 5, 34, mw - 10, 14, fill="#eeeeee", stroke="#999999", sw=0.6, rx=2))
    parts.append(txt(mx + mw / 2, 44, "Oracle sees coordinates", 8.0, "bold", anchor="middle"))

    # ZK path
    parts.append(rect(mx, 58, mw, 48, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 58, mw, 15, fill="#e6e6e6", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 68.5, "ZK path (small window plots)", 8.5, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 83, "Proves no forest loss", 8.0))
    parts.append(txt(mx + 6, 94, "without showing the plot", 8.0))

    # Approval & Anchoring
    parts.append(rect(mx, 112, mw, 64, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 112, mw, 15, fill="#e6e6e6", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 122.5, "Approval and anchoring", 8.5, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 138, "Compliance officer:", 8.0, "bold"))
    parts.append(txt(mx + 86, 138, "approves dossier", 8.0))
    parts.append(txt(mx + 6, 151, "Attestor:", 8.0, "bold"))
    parts.append(txt(mx + 44, 151, "anchors dossier hash", 8.0))
    parts.append(txt(mx + 6, 165, "Chain checks the approver list", 8.0, "bold"))

    # --- RIGHT COLUMN: PUBLIC CHAIN & BUYER ---
    rx, rw = 356.0, 151.0
    parts.append(rect(rx, 4, rw, 114, fill="#ffffff", stroke="#222222", sw=1.2))
    parts.append(rect(rx, 4, rw, 16, fill="#d9d9d9", stroke="#222222", sw=1.2))
    parts.append(txt(rx + rw / 2, 15, "Public chain", 9.0, "bold", anchor="middle"))

    parts.append(txt(rx + 8, 32, "• Commitment", 8.0))
    parts.append(txt(rx + 8, 44, "• Proof", 8.0))
    parts.append(txt(rx + 8, 56, "• Verdict", 8.0))
    parts.append(txt(rx + 8, 68, "• Dossier hash", 8.0))
    parts.append(txt(rx + 8, 80, "• Shipment ID hash", 8.0))
    parts.append(txt(rx + 8, 92, "• Block time", 8.0))

    # Honest label strip
    parts.append(rect(rx + 5, 98, rw - 10, 16, fill="#eeeeee", stroke="#888888", sw=0.6, rx=2))
    parts.append(txt(rx + rw / 2, 109, "Area class and timing are public", 8.0, "bold", anchor="middle"))

    # Role: Buyer (bottom right)
    parts.append(rect(rx, 132, rw, 44, fill="#f7f7f7", stroke="#222222", sw=1.0))
    parts.append(rect(rx, 132, rw, 15, fill="#dddddd", stroke="#222222", sw=1.0))
    parts.append(txt(rx + rw / 2, 142.5, "Buyer", 8.5, "bold", anchor="middle"))
    parts.append(txt(rx + 8, 158, "Checks verdict and proof", 8.0))
    parts.append(txt(rx + 8, 169, "on chain", 8.0))

    # Arrow: Public chain -> Buyer
    parts.append(arrow(rx + rw / 2, 118, rx + rw / 2, 131))

    # --- CROSS-COLUMN ARROWS ---
    # Left -> Oracle
    parts.append(arrow(lx + lw, 28, mx - 1, 28))
    # Left -> ZK
    parts.append(arrow(lx + lw, 80, mx - 1, 80))
    # Left -> Approval
    parts.append(arrow(lx + lw, 112, mx - 1, 140))

    # Oracle -> Public chain
    parts.append(arrow(mx + mw, 28, rx - 1, 28))
    # ZK -> Public chain
    parts.append(arrow(mx + mw, 80, rx - 1, 52))
    # Approval -> Public chain
    parts.append(arrow(mx + mw, 144, rx - 1, 76))

    parts.append("</svg>")
    return "\n".join(parts)


def main() -> None:
    import subprocess

    svg_bytes = build_svg().encode("utf-8")
    subprocess.run(
        [
            "/usr/bin/python3",
            "-c",
            "import cairosvg, sys; cairosvg.svg2pdf(bytestring=sys.stdin.buffer.read(), write_to=sys.argv[1])",
            str(PDF),
        ],
        input=svg_bytes,
        check=True,
    )
    print(f"wrote {PDF.name} ({PDF.stat().st_size} B)")


if __name__ == "__main__":
    main()
