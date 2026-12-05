#!/usr/bin/env python3
"""Check what a 0.5 ha minimum forest blob would do to the committed JRC layer.

Reads only data already in the repository. Needs shapely and pyproj, already
installed in prototype/eval/.venv. Run from the repository root:
  prototype/eval/.venv/bin/python -I prototype/eval/finer-threshold-check.py
"""
import json
from pathlib import Path

from pyproj import Geod
from shapely.geometry import shape

ROOT = Path(__file__).resolve().parents[1]
LAYER = ROOT / "data" / "layers" / "layer_forest_baseline.geojson"
CORPUS = ROOT / "data" / "corpus" / "corpus.geojson"


def main() -> None:
    layer = json.loads(LAYER.read_text())
    corpus = json.loads(CORPUS.read_text())
    geod = Geod(ellps="WGS84")
    areas = []
    for feature in layer["features"]:
        area, _ = geod.geometry_area_perimeter(shape(feature["geometry"]))
        areas.append(abs(area) / 10000.0)
    areas.sort()
    below_05 = sum(1 for a in areas if a < 0.5)
    below_15 = sum(1 for a in areas if a < 15.0)
    out = {
        "layer": str(LAYER.relative_to(ROOT)),
        "corpus": str(CORPUS.relative_to(ROOT)),
        "corpus_plots": len(corpus["features"]),
        "features": len(areas),
        "min_ha": areas[0],
        "median_ha": areas[len(areas) // 2],
        "features_below_0_5_ha": below_05,
        "features_below_15_ha": below_15,
        "total_ha": sum(areas),
    }
    print(json.dumps(out, indent=2))


if __name__ == "__main__":
    main()
