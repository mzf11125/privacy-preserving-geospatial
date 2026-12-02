#!/usr/bin/env python3
"""How much JRC v4 forest does the committed layer drop because of the 15 ha minimum blob rule (EUDR forest definition says more than 0.5 ha)?
Re-aggregates the raw 10 m tiles (windowed strips, same grid and rule as jrc_forest2020.py, but keeps the count of forest pixels per 9x9 cell),
labels 8-connected forest cells, and separates three losses: (1) cells in forest blobs under MIN_CELLS (the min blob rule),
(2) raw forest pixels in cells that are under the 0.5 fraction (aggregation), (3) holes filled by the sieve.
Then, for the ORIGINAL plots, classifies why a plot with raw 10 m forest is missed by the layer.
Usage: python -I jrc_blob_analysis.py <tiles_dir> <plots.geojson> <nobase.json> <compare.json set key> <out.json> [compare.json path]
The compare.json path is the optional 6th argument, else env JRC_COMPARE, else results/eval/jrc/compare.json next to this repo's prototype folder."""
import json, math, os, sys, pathlib, resource
import numpy as np, rasterio
from rasterio.features import geometry_mask, sieve
from rasterio.windows import Window
from scipy import ndimage
from shapely.geometry import shape
tdir = pathlib.Path(sys.argv[1]); plots, nobase, ckey, out = sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
BLOCK, MIN_CELLS = 9, 22
W, S, E, N = 100.0, -1.2, 103.9, 2.6
names = ['JRC_GFC2020_V4_N10_E100.tif', 'JRC_GFC2020_V4_N0_E100.tif']
dss = [rasterio.open(tdir / n) for n in names]
px = dss[0].transform.a
col0 = int(math.ceil((W - 100.0) / px - 1e-9)); ncols = ((int(math.floor((E - 100.0) / px)) - col0) // BLOCK) * BLOCK
r0 = int(math.ceil((10.0 - N) / px - 1e-9))
rows_north = int(round(10.0 / px)) - r0          # rows available in the north tile from r0 down to lat 0
r1_south = int(math.floor((0.0 - S) / px))
buf, cnts = None, []
def feed(ds, ra, rb):
    global buf
    for r in range(ra, rb, 450):
        a = ds.read(1, window=Window(col0, r, ncols, min(450, rb - r)))
        buf = a if buf is None else np.vstack([buf, a])
        use = (buf.shape[0] // BLOCK) * BLOCK
        if use:
            cnts.append((buf[:use] == 1).reshape(use // BLOCK, BLOCK, -1, BLOCK).sum(axis=(1, 3)).astype(np.uint8)); buf = buf[use:]
feed(dss[0], r0, r0 + rows_north); feed(dss[1], 0, r1_south)
cnt = np.vstack(cnts); del cnts
cell = px * BLOCK; top = 10.0 - r0 * px; ox = 100.0 + col0 * px
mask = cnt >= 41                                    # 41/81 >= 0.5, same as mean >= 0.5 for 81 pixels
lab, nl = ndimage.label(mask, structure=np.ones((3, 3)))
sizes = np.bincount(lab.ravel())[1:]
small_ids = np.flatnonzero(sizes < MIN_CELLS) + 1
small_cell = np.isin(lab, small_ids)
cell_ha = (cell * 111320 * math.cos(math.radians(top - cnt.shape[0] * cell / 2))) * (cell * 110574) / 10000
tot_px = int(cnt.sum(dtype=np.int64)); mask_px = int(cnt[mask].sum(dtype=np.int64))
kept = sieve(mask.astype(np.uint8), MIN_CELLS, connectivity=8).astype(bool)
hist = {}
for lo, hi in [(1, 1), (2, 4), (5, 9), (10, 21)]:
    sel = (sizes >= lo) & (sizes <= hi); hist[f'{lo}-{hi} cells'] = {'blobs': int(sel.sum()), 'cells': int(sizes[sel].sum()), 'ha': round(float(sizes[sel].sum() * cell_ha))}
res = {'cellHaApprox': round(cell_ha, 3), 'minCells': MIN_CELLS, 'minHaApprox': round(MIN_CELLS * cell_ha, 1),
  'rawForestPixels10m': tot_px, 'rawForestHa10mApprox': round(tot_px * 0.01), 'forestCells': int(mask.sum()), 'forestBlobs': int(nl),
  'blobsUnderMin': {'blobs': int(len(small_ids)), 'cells': int(small_cell.sum()), 'ha_cells': round(float(small_cell.sum() * cell_ha)), 'rawForestPixels': int(cnt[small_cell].sum(dtype=np.int64)), 'rawForestHa': round(int(cnt[small_cell].sum(dtype=np.int64)) * 0.01),
     'shareOfRawForestPixels': round(int(cnt[small_cell].sum(dtype=np.int64)) / tot_px, 5), 'bySize': hist},
  'rawPixelsInCellsBelowHalf': {'pixels': tot_px - mask_px, 'ha': round((tot_px - mask_px) * 0.01), 'share': round((tot_px - mask_px) / tot_px, 5)},
  'sieveFilledHoleCells': int((kept & ~mask).sum()), 'sieveRemovedCells': int((mask & ~kept).sum())}
print(json.dumps(res, indent=1), flush=True)
# ---- plots
feats = json.load(open(plots))['features']; nb = {r['id']: r for r in json.load(open(nobase))}
CMP_PATH = sys.argv[6] if len(sys.argv) > 6 else os.environ.get('JRC_COMPARE', str(pathlib.Path(__file__).resolve().parent.parent / 'results/eval/jrc/compare.json'))
cmp_ = json.load(open(CMP_PATH))['sets'][ckey]
lay = {r['id']: r for r in cmp_['perPlot']['jrc']}
GEOM_BLOCK = {'missing_geometry', 'invalid_geometry', 'coordinate_out_of_range', 'swapped_lat_lng', 'too_few_vertices'}
rows = []
for f in feats:
    r = nb[f['id']]
    if GEOM_BLOCK & set(r['rules']): rows.append({'id': f['id'], 'skipped': True}); continue
    s = shape(f['geometry']); w, so, e, n = s.bounds
    # cell window and 10 m pixels via the cell grid (exact: 10 m pixel centre inside plot, per cell)
    ca, cb = int(math.floor((w - ox) / cell)), int(math.floor((e - ox) / cell))
    ra, rb = int(math.floor((top - n) / cell)), int(math.floor((top - so) / cell))
    ca, ra = max(ca, 0), max(ra, 0); cb, rb = min(cb, cnt.shape[1] - 1), min(rb, cnt.shape[0] - 1)
    if cb < ca or rb < ra: rows.append({'id': f['id'], 'raw': 0, 'inBlob': 0, 'sub': 0, 'inLayerCells': 0}); continue
    x0, y0 = ox + ca * cell, top - ra * cell
    H, Wd = (rb - ra + 1) * BLOCK, (cb - ca + 1) * BLOCK
    pixels = np.zeros((H, Wd), np.uint8)
    for ds, (lat_hi, lat_lo, rowbase) in zip(dss, [(10.0, 0.0, 0), (0.0, -10.0, 0)]):
        a_hi, a_lo = min(y0, lat_hi), max(y0 - H * px, lat_lo)
        if a_hi <= a_lo: continue
        rr = int(round((lat_hi - a_hi) / px)); hh = int(round((a_hi - a_lo) / px)); cc = int(round((x0 - 100.0) / px))
        blk = ds.read(1, window=Window(cc, rr, Wd, hh)); off = int(round((y0 - a_hi) / px)); pixels[off:off + hh] = blk
    from rasterio.transform import from_origin
    m = geometry_mask([s], out_shape=(H, Wd), transform=from_origin(x0, y0, px, px), invert=True) & (pixels == 1)
    cellmap = np.kron(np.arange((rb - ra + 1) * (cb - ca + 1)).reshape(rb - ra + 1, cb - ca + 1), np.ones((BLOCK, BLOCK), int))
    ci = np.unique(cellmap[m]); rr_, cc_ = np.divmod(ci, cb - ca + 1); gr, gc = rr_ + ra, cc_ + ca
    inblob = int(small_cell[gr, gc].sum()) if ci.size else 0
    sub = int((~mask[gr, gc]).sum()) if ci.size else 0
    inlayer = int(kept[gr, gc].sum()) if ci.size else 0
    rows.append({'id': f['id'], 'raw': int(m.sum()), 'inBlobCells': inblob, 'inSubHalfCells': sub, 'inLayerCells': inlayer, 'layerStatus': lay[f['id']]['status'], 'nobase': r['status']})
def cls(r):
    if r.get('skipped') or r['raw'] == 0: return None
    return r
miss = [r for r in rows if cls(r) and r['nobase'] == 'compliant' and r['layerStatus'] == 'compliant']   # raw forest in plot, no other flag, layer says compliant
out_plots = {'plotsWithRawForestPixel': sum(1 for r in rows if cls(r)), 'layerMissesPlot(compliantOnLayerButRawForest)': len(miss),
  'ofThose_anyPixelInBlobUnderMinCells': sum(1 for r in miss if r['inBlobCells'] > 0), 'ofThose_anyPixelInSubHalfCell': sum(1 for r in miss if r['inSubHalfCells'] > 0),
  'ofThose_onlyBlobRule(blob cells present, no sub half cells)': sum(1 for r in miss if r['inBlobCells'] > 0 and r['inSubHalfCells'] == 0),
  'ofThose_onlySubHalf(no blob cells)': sum(1 for r in miss if r['inBlobCells'] == 0 and r['inSubHalfCells'] > 0),
  'ofThose_inLayerCellsButPolygonMissed(simplification)': sum(1 for r in miss if r['inLayerCells'] > 0),
  'missRows': miss}
print(json.dumps({k: v for k, v in out_plots.items() if k != 'missRows'}, indent=1))
json.dump({'grid': res, 'plots': out_plots, 'rows': rows}, open(out, 'w'))
print('rss MB', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024)
