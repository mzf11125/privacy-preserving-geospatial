#!/usr/bin/env python3
"""One-column colour map of the 67 corpus plots at their real Riau locations.

Adapted from permissioned_palm_oil_lot_tokenization/paper/figures/make-geomap.py:
same matplotlib, rasterio and shapely stack, TeX Gyre TermesX fonts, and the
colour blind safe marker scheme. Verdicts use the Okabe Ito palette and also
differ by marker shape, so Pass, Review and Fail remain distinct in grayscale.
A thin ring marks plots that fit the ZK window; the other plots use the oracle
path. Only data already in the thesis repo or the local Hansen tiles is read.

Run with the same environment as the palm figure script, no new installs:
    /tmp/opencode/geomap-venv/bin/python paper/figures/make-geomap.py
"""

from __future__ import annotations

import json
import math
import os
import subprocess
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
from matplotlib import font_manager
import matplotlib.pyplot as plt
import matplotlib.gridspec as gridspec
from matplotlib.collections import PatchCollection
from matplotlib.lines import Line2D
from matplotlib.patches import Polygon as MplPolygon, Patch
import numpy as np
import rasterio
from rasterio.windows import bounds as win_bounds, from_bounds
from shapely.geometry import box, shape

ROOT = Path(__file__).resolve().parent.parent.parent
FIG = ROOT / "paper/figures/fig-geomap.pdf"
PREVIEW = Path.home() / ".cache/tawf-lead/thesis-map-shots/fig-geomap.png"
TILES = Path(os.environ.get("EUDR_TILES_DIR", Path.home() / ".cache/tawf-lead/geo-tiles"))
CORPUS = ROOT / "prototype/data/corpus/corpus.geojson"
RQ1 = ROOT / "prototype/results/hansen2025/rq1-2025.json"
AGREE = ROOT / "prototype/eval/zk/out/agree-corpus.json"
LAYERS = ROOT / "prototype/data/layers"

OV = (99.95, -1.35, 104.15, 2.85)

for _f in (
    "/usr/share/fonts/texlive-newtx/TeXGyreTermesX-Regular.otf",
    "/usr/share/fonts/texlive-newtx/TeXGyreTermesX-Bold.otf",
):
    if Path(_f).exists():
        font_manager.fontManager.addfont(_f)
font_manager.fontManager.ttflist = [
    f for f in font_manager.fontManager.ttflist
    if not (f.name == "TeX Gyre TermesX" and "Slanted" in f.fname)
]

plt.rcParams.update({
    "text.usetex": False,
    "pdf.fonttype": 42,
    "ps.fonttype": 42,
    "font.family": "TeX Gyre TermesX",
    "font.size": 7.0,
    "axes.titlesize": 7.5,
    "axes.labelsize": 7.0,
    "xtick.labelsize": 7.0,
    "ytick.labelsize": 7.0,
    "legend.fontsize": 7.0,
    "hatch.linewidth": 0.4,
    "axes.linewidth": 0.55,
})

# Okabe Ito colours. Markers also separate the three classes in grayscale.
STYLE = {
    "Pass": {"colour": "#009E73", "marker": "o", "size": 5.0},
    "Review": {"colour": "#E69F00", "marker": "s", "size": 4.7},
    "Fail": {"colour": "#D55E00", "marker": "^", "size": 5.2},
}
COL_LAND = "#F4F4F0"
COL_EDGE = "#7A7A72"
COL_FOREST = "#C6DFCE"
COL_LOSS = "#B83A2D"
COL_PROT = "#4F6B5E"
HANSEN = [
    ("Hansen_GFC-2025-v1.13_lossyear_00N_100E.tif", (100.0, -10.0, 110.0, 0.0)),
    ("Hansen_GFC-2025-v1.13_lossyear_10N_100E.tif", (100.0, 0.0, 110.0, 10.0)),
]


def patches(geoms, **kw):
    out = []
    for g in geoms:
        if g.is_empty:
            continue
        polys = [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))
        for p in polys:
            if p.geom_type == "Polygon" and not p.is_empty:
                out.append(MplPolygon(list(p.exterior.coords), closed=True))
    return PatchCollection(out, **kw)


def load(path, clip):
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    out = []
    for f in data.get("features", []):
        if not f.get("geometry"):
            continue
        g = shape(f["geometry"])
        if g.intersects(clip):
            sub = g.intersection(clip)
            if not sub.is_empty:
                out.append(sub)
    return out


def hansen_grid(bounds, cell_deg=0.04, low=0.25, high=0.40):
    """Share of Hansen lossyear 21..25 pixels per coarse cell, two alpha levels."""
    ox0, oy0, ox1, oy1 = bounds
    nx = int(math.ceil((ox1 - ox0) / cell_deg))
    ny = int(math.ceil((oy1 - oy0) / cell_deg))
    loss = np.zeros((ny, nx), dtype=np.float64)
    total = np.zeros((ny, nx), dtype=np.float64)
    for name, (tx0, ty0, tx1, ty1) in HANSEN:
        x0, x1 = max(ox0, tx0), min(ox1, tx1)
        y0, y1 = max(oy0, ty0), min(oy1, ty1)
        if x0 >= x1 or y0 >= y1:
            continue
        with rasterio.open(TILES / name) as ds:
            y = y1
            while y > y0:
                yb = max(y0, y - cell_deg)
                win = from_bounds(x0, yb, x1, y, ds.transform).round_offsets().round_lengths()
                arr = ds.read(1, window=win)
                if arr.size:
                    wl, wb, wr, wt = win_bounds(win, ds.transform)
                    row = max(0, min(ny - 1, int(math.floor((oy1 - 0.5 * (wb + wt)) / cell_deg))))
                    mask = (arr >= 21) & (arr <= 25)
                    w = arr.shape[1]
                    px = (wr - wl) / w
                    for c in range(nx):
                        cx0 = ox0 + c * cell_deg
                        j0 = max(0, int(math.floor((cx0 - wl) / px)))
                        j1 = min(w, int(math.ceil((cx0 + cell_deg - wl) / px)))
                        if j1 > j0:
                            sub = mask[:, j0:j1]
                            loss[row, c] += float(sub.sum())
                            total[row, c] += float(sub.size)
                y = yb
    share = np.divide(loss, total, out=np.zeros_like(loss), where=total > 0)
    rgba = np.zeros((ny, nx, 4), dtype=np.uint8)
    mid = (share >= low) & (share < high)
    high_cells = share >= high
    if np.any(mid):
        rgba[mid] = (184, 58, 45, int(round(0.35 * 255)))
    if np.any(high_cells):
        rgba[high_cells] = (184, 58, 45, int(round(0.65 * 255)))
    extent = (ox0, ox0 + nx * cell_deg, oy1 - ny * cell_deg, oy1)
    print(f"loss grid {nx}x{ny}, active {int((share >= low).sum())}, max share {share.max():.0%}")
    return rgba, extent


def load_rows():
    corpus = json.loads(CORPUS.read_text(encoding="utf-8"))["features"]
    rq = json.loads(RQ1.read_text(encoding="utf-8"))
    agree = json.loads(AGREE.read_text(encoding="utf-8"))
    override = {r["id"]: r["engine"] for r in rq["A_corpus_default"]["disagreements"]}
    zk = {r["id"]: (r.get("raster") is not None) for r in agree}
    rows = []
    for f in corpus:
        p = f["properties"]
        g = shape(f["geometry"])
        c = g.centroid
        if not (99 <= c.x <= 105 and -3 <= c.y <= 4):
            print(f"skip {p['id']}: coordinates outside Riau")
            continue
        rows.append({
            "id": p["id"],
            "verdict": override.get(p["id"], p["expected_verdict"]),
            "zk": zk[p["id"]],
            "geometry": g,
            "x": c.x,
            "y": c.y,
        })
    return rows


def locator(ax):
    sb = (94.8, -6.2, 106.5, 6.2)
    geoms = load(LAYERS / "layer_supported_region_idn.geojson", box(*sb))
    sub = ax.inset_axes([0.10, 0.06, 0.24, 0.24])
    sub.set_facecolor("#FFFFFF")
    sub.add_collection(patches(geoms, facecolor="#DCDCD6", edgecolor="#777777", linewidths=0.3, zorder=1))
    r = MplPolygon(
        [(OV[0], OV[1]), (OV[2], OV[1]), (OV[2], OV[3]), (OV[0], OV[3])],
        closed=True, facecolor="none", edgecolor="#111111", linewidth=0.7, zorder=3,
    )
    sub.add_patch(r)
    sub.set_xlim(sb[0], sb[2])
    sub.set_ylim(sb[1], sb[3])
    sub.set_aspect("equal", adjustable="box")
    sub.set_xticks([])
    sub.set_yticks([])
    for sp in sub.spines.values():
        sp.set_linewidth(0.4)
        sp.set_color("#666666")
    sub.text(0.5, 0.04, "Sumatra", transform=sub.transAxes, ha="center", va="bottom", fontsize=7.0)
    sub.text(0.5, 1.03, "Riau", transform=sub.transAxes, ha="center", va="bottom", fontsize=7.0)


def main():
    rows = load_rows()
    clip = box(*OV)
    land = load(LAYERS / "layer_supported_region_idn.geojson", clip)
    forest = load(LAYERS / "layer_forest_baseline.geojson", clip)
    prot = load(LAYERS / "layer_protected.geojson", clip)

    fig = plt.figure(figsize=(3.3, 4.9))
    gs = gridspec.GridSpec(
        3, 1, figure=fig, height_ratios=[1.0, 0.13, 0.09], hspace=0.06,
        left=0.055, right=0.985, top=0.975, bottom=0.035,
    )
    ax = fig.add_subplot(gs[0])
    leg = fig.add_subplot(gs[1])
    note = fig.add_subplot(gs[2])

    ax.set_facecolor("#FFFFFF")
    ax.add_collection(patches(land, facecolor=COL_LAND, edgecolor=COL_EDGE, linewidths=0.4, zorder=1))
    ax.add_collection(patches(forest, facecolor=COL_FOREST, edgecolor="none", alpha=0.9, zorder=2))
    rgba, extent = hansen_grid(OV)
    ax.imshow(rgba, origin="upper", extent=extent, interpolation="none", rasterized=True, zorder=3)
    ax.add_collection(patches(prot, facecolor="none", edgecolor=COL_PROT, hatch="////", linewidths=0.4, zorder=4))

    for r in rows:
        st = STYLE[r["verdict"]]
        if r["zk"]:
            ax.plot(r["x"], r["y"], marker="o", markersize=st["size"] + 2.2,
                    markerfacecolor="none", markeredgecolor="#111111", markeredgewidth=0.45, zorder=5)
        ax.plot(r["x"], r["y"], marker=st["marker"], markersize=st["size"],
                markerfacecolor=st["colour"], markeredgecolor="#FFFFFF", markeredgewidth=0.5, zorder=6)

    ax.set_xlim(OV[0], OV[2])
    ax.set_ylim(OV[1], OV[3])
    ax.set_aspect("equal", adjustable="box")
    ax.set_title("Riau, Indonesia: 64 corpus plots", pad=3)
    ax.set_xticks([100, 101, 102, 103, 104])
    ax.set_xticklabels(["100 E", "101 E", "102 E", "103 E", "104 E"])
    ax.set_yticks([-1, 0, 1, 2])
    ax.set_yticklabels(["1 S", "0", "1 N", "2 N"])
    ax.tick_params(width=0.4, length=2.2, colors="#444444", labelsize=7.0)
    ax.spines["top"].set_visible(False)
    ax.spines["right"].set_visible(False)
    for sp in ("left", "bottom"):
        ax.spines[sp].set_linewidth(0.45)
        ax.spines[sp].set_color("#666666")
    ax.annotate(
        "N", xy=(0.94, 0.94), xytext=(0.94, 0.83), xycoords="axes fraction",
        textcoords="axes fraction", ha="center", va="center", fontsize=7.0,
        arrowprops=dict(arrowstyle="-|>", lw=0.7, color="#333333"), zorder=8,
    )
    sx, sy = 100.12, -1.22
    ax.plot([sx, sx + 0.45], [sy, sy], color="#222222", lw=1.2, zorder=8)
    ax.text(sx + 0.225, sy + 0.04, "50 km", ha="center", va="bottom", fontsize=7.0, zorder=8)
    locator(ax)

    handles = [
        Patch(facecolor=COL_FOREST, edgecolor="none", label="2020 forest"),
        Patch(facecolor=COL_LOSS, edgecolor="none", alpha=0.65, label="Loss 2021 to 2025"),
        Patch(facecolor="none", edgecolor=COL_PROT, hatch="////", label="Protected"),
        Line2D([0], [0], marker="o", ls="none", mfc=STYLE["Pass"]["colour"], mec="#FFFFFF", ms=5, label="Pass (21)"),
        Line2D([0], [0], marker="s", ls="none", mfc=STYLE["Review"]["colour"], mec="#FFFFFF", ms=5, label="Review (18)"),
        Line2D([0], [0], marker="^", ls="none", mfc=STYLE["Fail"]["colour"], mec="#FFFFFF", ms=5, label="Fail (25)"),
        Line2D([0], [0], marker="o", ls="none", mfc="none", mec="#111111", ms=6, mew=0.45, label="ZK window (60)"),
    ]
    leg.axis("off")
    leg.legend(handles=handles, loc="center", frameon=False, ncol=2, fontsize=7.0,
               handlelength=1.0, columnspacing=0.7, labelspacing=0.3, borderpad=0.0)
    note.axis("off")
    note.text(
        0.5, 0.90,
        "Three invalid plots lie outside Riau and are not placed.\n"
        "Sources: Hansen GFC 2025, JRC GFC2020, OSM,\n"
        "corpus labels with 2025 engine overrides.",
        transform=note.transAxes, ha="center", va="top", fontsize=7.0,
    )

    FIG.parent.mkdir(parents=True, exist_ok=True)
    PREVIEW.parent.mkdir(parents=True, exist_ok=True)
    fig.savefig(FIG, bbox_inches="tight", pad_inches=0.02)
    plt.close(fig)
    subprocess.run(["pdftoppm", "-png", "-r", "300", "-singlefile", str(FIG), str(PREVIEW.with_suffix(""))], check=True)
    print(f"wrote {FIG} and {PREVIEW}")


if __name__ == "__main__":
    main()
