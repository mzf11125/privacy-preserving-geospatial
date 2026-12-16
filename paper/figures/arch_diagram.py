#!/usr/bin/env python3
"""Architecture diagram for the EUDR palm oil compliance system.

Grayscale, 7.10 in wide (511.2 pt) by 2.69 in tall (194 pt), designed for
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
H = 194.0  # 2.69 in at 72 pt/in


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
    head = 4.5
    p1x = x2 - head * math.cos(angle - 0.45)
    p1y = y2 - head * math.sin(angle - 0.45)
    p2x = x2 - head * math.cos(angle + 0.45)
    p2y = y2 - head * math.sin(angle + 0.45)
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="{color}" stroke-width="1.1"/>'
        f'<polygon points="{x2:.1f},{y2:.1f} {p1x:.1f},{p1y:.1f} {p2x:.1f},{p2y:.1f}" fill="{color}"/>'
    )


def line(x1: float, y1: float, x2: float, y2: float, color: str = "#222222", sw: float = 1.1) -> str:
    return (
        f'<line x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}" '
        f'stroke="{color}" stroke-width="{sw:.1f}"/>'
    )


def badge(cx: float, cy: float, num: str) -> str:
    return (
        f'<circle cx="{cx:.1f}" cy="{cy:.1f}" r="6.0" fill="#ffffff" stroke="#111111" stroke-width="1.0"/>'
        + txt(cx, cy + 2.8, num, 8.0, "bold", anchor="middle")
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
        '<line x1="167" y1="4" x2="167" y2="190" stroke="#888888" stroke-width="1.0" stroke-dasharray="3 3"/>'
    )
    parts.append(
        '<line x1="351" y1="4" x2="351" y2="190" stroke="#888888" stroke-width="1.0" stroke-dasharray="3 3"/>'
    )

    # --- COLUMN 1: LAYER 1: PRIVATE DATA ---
    lx, lw = 4.0, 156.0
    parts.append(rect(lx, 4, lw, 15, fill="#e6e6e6", stroke="#222222", sw=1.1))
    parts.append(txt(lx + lw / 2, 14.5, "Layer 1: private data", 8.5, "bold", anchor="middle"))

    parts.append(rect(lx, 22, lw, 114, fill="#ffffff", stroke="#222222", sw=1.1))
    parts.append(txt(lx + 6, 32, "Shipment dossier (per shipment)", 8.0, "bold"))

    # Encrypted sub-box
    parts.append(rect(lx + 5, 36, lw - 10, 77, fill="#f2f2f2", stroke="#444444", sw=0.9))
    parts.append(lock_icon(lx + 9, 39))
    parts.append(txt(lx + 20, 47, "Envelope encrypted to", 8.0, "bold"))
    parts.append(txt(lx + 9, 56, "registered auditors:", 8.0, "bold"))
    parts.append(txt(lx + 9, 65, "(for example a third party", 8.0))
    parts.append(txt(lx + 9, 74, "auditor, competent authority)", 8.0))
    parts.append(txt(lx + 9, 85, "• Plot coordinates, salt", 8.0))
    parts.append(txt(lx + 9, 95, "• Harvest records, quantities", 8.0))
    parts.append(txt(lx + 9, 105, "• Evidence, shipment ID", 8.0))

    # Plain in dossier
    parts.append(txt(lx + 6, 123, "Plain: plot IDs, hashes,", 8.0))
    parts.append(txt(lx + 6, 132, "plot verdicts", 8.0))

    # Role: Auditor (bottom left)
    parts.append(rect(lx, 148, lw, 42, fill="#f7f7f7", stroke="#222222", sw=1.0))
    parts.append(rect(lx, 148, lw, 14, fill="#dddddd", stroke="#222222", sw=1.0))
    parts.append(txt(lx + lw / 2, 158, "Auditor (in PlotRegistry)", 8.0, "bold", anchor="middle"))
    parts.append(txt(lx + 6, 173, "Decrypts dossier fields", 8.0))
    parts.append(txt(lx + 6, 184, "Checks hashes vs. chain", 8.0))

    # --- COLUMN 2: LAYER 2: CHECKING AND APPROVAL ---
    mx, mw = 174.0, 170.0
    parts.append(rect(mx, 4, mw, 15, fill="#e6e6e6", stroke="#222222", sw=1.1))
    parts.append(txt(mx + mw / 2, 14.5, "Layer 2: checking and approval", 8.5, "bold", anchor="middle"))

    # Oracle path
    parts.append(rect(mx, 22, mw, 46, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 22, mw, 14, fill="#eeeeee", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 32, "Oracle path", 8.0, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 46, "Checks rules, signs verdict", 8.0))
    parts.append(rect(mx + 5, 50, mw - 10, 14, fill="#eeeeee", stroke="#999999", sw=0.6, rx=2))
    parts.append(txt(mx + mw / 2, 60, "Oracle sees coordinates", 8.0, "bold", anchor="middle"))

    # ZK path
    parts.append(rect(mx, 72, mw, 46, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 72, mw, 14, fill="#eeeeee", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 82, "ZK path: window plots (small plots)", 8.0, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 97, "Proves no forest loss", 8.0))
    parts.append(txt(mx + 6, 108, "without showing the plot", 8.0))

    # Approval and anchoring
    parts.append(rect(mx, 122, mw, 68, fill="#ffffff", stroke="#222222", sw=1.0))
    parts.append(rect(mx, 122, mw, 14, fill="#eeeeee", stroke="#222222", sw=1.0))
    parts.append(txt(mx + mw / 2, 132, "Approval and anchoring", 8.0, "bold", anchor="middle"))
    parts.append(txt(mx + 6, 147, "Compliance officer:", 8.0, "bold"))
    parts.append(txt(mx + 86, 147, "approves", 8.0))
    parts.append(txt(mx + 6, 158, "Attestor (signs the anchor):", 8.0, "bold"))
    parts.append(txt(mx + 6, 168, "anchors dossier hash", 8.0))
    parts.append(txt(mx + 6, 181, "Chain checks the approver list", 8.0, "bold"))

    # --- COLUMN 3: LAYER 3: PUBLIC CHAIN ---
    rx, rw = 358.0, 149.0
    parts.append(rect(rx, 4, rw, 15, fill="#d9d9d9", stroke="#222222", sw=1.2))
    parts.append(txt(rx + rw / 2, 14.5, "Layer 3: public chain", 8.5, "bold", anchor="middle"))

    parts.append(rect(rx, 22, rw, 118, fill="#ffffff", stroke="#222222", sw=1.2))
    parts.append(txt(rx + 6, 32, "AttestationLedger, PlotRegistry", 8.0, "bold"))
    parts.append(txt(rx + 6, 43, "• Commitment, nullifier", 8.0))
    parts.append(txt(rx + 6, 53, "• Proof, verdict", 8.0))
    parts.append(txt(rx + 6, 63, "• Dossier hash, shipment ID hash", 8.0))
    parts.append(txt(rx + 6, 73, "• Block time", 8.0))

    # Honest label strip
    parts.append(rect(rx + 5, 78, rw - 10, 14, fill="#eeeeee", stroke="#888888", sw=0.6, rx=2))
    parts.append(txt(rx + rw / 2, 88, "Area class and timing are public", 8.0, "bold", anchor="middle"))

    # PolicyWallet + escrow inside Layer 3
    parts.append(line(rx + 5, 96, rx + rw - 5, 96, color="#888888", sw=0.7))
    parts.append(txt(rx + 6, 106, "PolicyWallet with escrow", 8.0, "bold"))
    parts.append(txt(rx + 6, 117, "Releases payment only after", 8.0))
    parts.append(txt(rx + 6, 127, "a valid verdict or proof", 8.0))

    # Role: Buyer (bottom right)
    parts.append(rect(rx, 152, rw, 38, fill="#f7f7f7", stroke="#222222", sw=1.0))
    parts.append(rect(rx, 152, rw, 14, fill="#dddddd", stroke="#222222", sw=1.0))
    parts.append(txt(rx + rw / 2, 162, "Buyer", 8.0, "bold", anchor="middle"))
    parts.append(txt(rx + 6, 177, "Checks verdict, proof on chain", 8.0))

    # --- NUMBERED ARROWS 1 TO 5 ---
    # 1: Layer 1 -> Layer 2 checking (Oracle + ZK)
    parts.append(line(lx + lw, 70, 167, 70))
    parts.append(line(167, 45, 167, 95))
    parts.append(arrow(167, 45, mx - 1, 45))
    parts.append(arrow(167, 95, mx - 1, 95))
    parts.append(badge(167, 70, "1"))

    # 2: Layer 1 -> Layer 2 approval
    parts.append(arrow(lx + lw, 130, mx - 1, 150))
    parts.append(badge(167, 140, "2"))

    # 3: Layer 2 -> Layer 3 public chain
    parts.append(line(mx + mw, 45, 349, 45))
    parts.append(line(mx + mw, 95, 349, 95))
    parts.append(line(mx + mw, 156, 349, 156))
    parts.append(line(349, 45, 349, 156))
    parts.append(arrow(349, 80, rx - 1, 80))
    parts.append(badge(349, 80, "3"))

    # 4: Layer 3 PolicyWallet -> Buyer
    parts.append(arrow(rx + rw / 2, 140, rx + rw / 2, 151))
    parts.append(badge(rx + rw / 2 + 13, 145.5, "4"))

    # 5: Layer 1 dossier -> Auditor
    parts.append(arrow(lx + lw / 2, 136, lx + lw / 2, 147))
    parts.append(badge(lx + lw / 2 + 13, 141.5, "5"))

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
