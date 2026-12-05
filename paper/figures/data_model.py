#!/usr/bin/env python3
"""Data model diagram for the thesis paper.

The dataclasses below mirror artifacts in the prototype and the paper. Fields
come from data/corpus/corpus.geojson, data/zk/manifest.json,
contracts/src/PolicyWallet.sol and contracts/src/EUDRVerdictVerifier.sol.

Run with the installed diagram virtual environment:
  PATH=/home/linuxbrew/.linuxbrew/bin:$PATH \
    /tmp/opencode/diagram-venv/bin/python paper/figures/data_model.py

erdantic writes fig-data-model.svg. The cairosvg already installed for
/usr/bin/python3 converts it to fig-data-model.pdf. No package is installed.
Node font is 9 pt and edge font is 7 pt. The drawing is kept below 650 pt wide
so it stays at or above 7 pt when included at 504 pt width. Colors are print
safe black and gray.
"""
from __future__ import annotations

import os
import subprocess
from dataclasses import dataclass, field
from pathlib import Path

import erdantic as er

HERE = Path(__file__).resolve().parent
SVG = HERE / "fig-data-model.svg"
PDF = HERE / "fig-data-model.pdf"


@dataclass
class Epoch:
    epoch_id: int
    root: bytes


@dataclass
class Tile:
    morton_key: int
    epoch: Epoch


@dataclass
class Plot:
    plot_id: str
    wkt: str


@dataclass
class Verdict:
    status: str
    plot: Plot


@dataclass
class Ruleset:
    ruleset_id: str
    ruleset_hash: bytes
    legal: bool


@dataclass
class Attestation:
    payload_hash: bytes
    verdict: Verdict
    ruleset: Ruleset


@dataclass
class ZKProof:
    commitment: bytes
    root: bytes
    area_class: int
    plot: Plot


@dataclass
class PolicyWalletState:
    owner: str
    ruleset_version: bytes
    attestations: list[Attestation]


def main() -> None:
    os.environ["PATH"] = "/home/linuxbrew/.linuxbrew/bin:" + os.environ.get("PATH", "")
    er.draw(
        Epoch,
        Tile,
        Plot,
        Verdict,
        Ruleset,
        Attestation,
        ZKProof,
        PolicyWalletState,
        out=str(SVG),
        graph_attr={
            "rankdir": "LR",
            "fontname": "Helvetica",
            "fontsize": "9.5",
            "nodesep": "0.07",
            "ranksep": "0.07",
            "margin": "0.04",
        },
        node_attr={
            "shape": "box",
            "style": "filled",
            "fillcolor": "white",
            "color": "black",
            "fontcolor": "black",
            "fontname": "Helvetica",
            "fontsize": "9.5",
        },
        edge_attr={
            "color": "#555555",
            "fontcolor": "#333333",
            "fontname": "Helvetica",
            "fontsize": "7",
        },
    )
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
