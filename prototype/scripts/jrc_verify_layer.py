#!/usr/bin/env python3
"""Spot check: random points, polygon membership of the vectorised layer vs the forest fraction of the surrounding 9x9 raw 10 m block.
Run: python -I jrc_verify_layer.py <layer.geojson> <tiles_dir> [n]"""
import json, random, sys, pathlib
import numpy as np, rasterio
from rasterio.windows import Window
from shapely.geometry import shape, Point
from shapely.strtree import STRtree
layer, tdir = sys.argv[1], pathlib.Path(sys.argv[2]); n = int(sys.argv[3]) if len(sys.argv) > 3 else 20000
feats = json.load(open(layer))['features']
geoms = [shape(f['geometry']) for f in feats]
print('features', len(geoms), 'invalid', sum(1 for g in geoms if not g.is_valid))
b = [min(g.bounds[0] for g in geoms), min(g.bounds[1] for g in geoms), max(g.bounds[2] for g in geoms), max(g.bounds[3] for g in geoms)]
print('layer bbox', b)
tree = STRtree(geoms)
rnd = random.Random(20261202)
tiles = {'N10': rasterio.open(tdir / 'JRC_GFC2020_V4_N10_E100.tif'), 'N0': rasterio.open(tdir / 'JRC_GFC2020_V4_N0_E100.tif')}
tp = tn = fp = fn = 0
for _ in range(n):
    x, y = rnd.uniform(100.0, 103.88), rnd.uniform(-1.19, 2.59)
    ds = tiles['N10'] if y >= 0 else tiles['N0']
    c = int((x - ds.bounds.left) / ds.transform.a); r = int((ds.bounds.top - y) / -ds.transform.e)
    px = int(ds.read(1, window=Window(c, r, 1, 1))[0, 0])
    inside = len(tree.query(Point(x, y), predicate='intersects')) > 0
    raw = px == 1
    tp += inside and raw; tn += (not inside) and (not raw); fp += inside and (not raw); fn += (not inside) and raw
print(dict(n=n, both_forest=tp, both_nonforest=tn, layer_forest_raw_nonforest=fp, layer_nonforest_raw_forest=fn, agreement=round((tp + tn) / n, 4)))
