#!/usr/bin/env python3
"""Effect of the ~90 m aggregation on verdicts. For each plot: does ANY 10 m JRC forest pixel (value 1, pixel centre inside the plot) fall in the plot,
versus does the vectorised layer polygon hit the plot (engine semantic). Statuses use the engine run without the baseline (nobase) upgraded to review on a baseline hit.
Usage: python -I jrc_raw_check.py <tiles_dir> <plots.geojson> <nobase.json> <compare.json set key or none> <out.json> [compare.json path]
The compare.json path is the optional 6th argument, else env JRC_COMPARE, else results/eval/jrc/compare.json next to this repo's prototype folder."""
import json, os, sys, pathlib, collections
import numpy as np, rasterio
from rasterio.features import geometry_mask
from rasterio.windows import Window, from_bounds
from shapely.geometry import shape
tdir, plots, nobase, ckey, out = pathlib.Path(sys.argv[1]), sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
feats = json.load(open(plots))['features']; nb = {r['id']: r for r in json.load(open(nobase))}
CMP_PATH = sys.argv[6] if len(sys.argv) > 6 else os.environ.get('JRC_COMPARE', str(pathlib.Path(__file__).resolve().parent.parent / 'results/eval/jrc/compare.json'))
cmp_ = json.load(open(CMP_PATH))['sets'][ckey] if ckey != 'none' else None
layer = {r['id']: r for r in cmp_['perPlot']['jrc']} if cmp_ else None
tiles = [rasterio.open(tdir / 'JRC_GFC2020_V4_N10_E100.tif'), rasterio.open(tdir / 'JRC_GFC2020_V4_N0_E100.tif')]
def raw_forest(g):
    s = shape(g); w, so, e, n = s.bounds; px = 0
    for ds in tiles:
        b = ds.bounds
        lo, hi = max(so, b.bottom), min(n, b.top)
        if hi <= lo or e < b.left or w > b.right: continue
        win = from_bounds(w, lo, e, hi, ds.transform).round_offsets().round_lengths()
        win = Window(win.col_off, win.row_off, max(1, win.width), max(1, win.height))
        a = ds.read(1, window=win)
        m = geometry_mask([s], out_shape=a.shape, transform=ds.window_transform(win), invert=True)
        px += int(((a == 1) & m).sum())
    return px
res = []
for f in feats:
    r = nb[f['id']]
    if r['status'] in ('rejected',) and any(x in ('missing_geometry','invalid_geometry','coordinate_out_of_range','swapped_lat_lng','too_few_vertices') for x in r['rules']): rawpx = None
    else:
        try: rawpx = raw_forest(f['geometry'])
        except Exception: rawpx = None
    res.append((f['id'], r['status'], rawpx))
rows = []
for i, st, px in res:
    L = layer[i] if layer else None
    lay_hit = None if L is None else ('protected_area_intersection' in L['rules'] and 'protected_area_intersection' not in nb[i]['rules'])
    lay_status = None if L is None else L['status']
    raw_status = st if (px in (None, 0) or st != 'compliant') else 'review'
    rows.append({'id': i, 'nobase': st, 'raw10mPixels': px, 'layerStatus': lay_status, 'rawStatus': raw_status})
c = collections.Counter((r['layerStatus'], r['rawStatus']) for r in rows)
summary = {'n': len(rows), 'rawStatusCounts': dict(collections.Counter(r['rawStatus'] for r in rows)), 'layerStatusCounts': dict(collections.Counter(r['layerStatus'] for r in rows)),
  'layer_vs_raw': {f'{a}->{b}': v for (a, b), v in sorted(c.items(), key=str)}, 'skippedGeometry': sum(r['raw10mPixels'] is None for r in rows)}
json.dump({'summary': summary, 'rows': rows}, open(out, 'w')); print(json.dumps(summary, indent=1))
