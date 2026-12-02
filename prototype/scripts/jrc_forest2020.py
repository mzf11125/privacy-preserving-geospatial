#!/usr/bin/env python3
"""Build the forest baseline layer from the REAL JRC Global Forest Cover 2020 v4 (DOI 10.2905/JRC.3KATEH8).

Reads the two 10 x 10 degree tiles that cover Riau in row strips (windowed, never a whole tile in memory), crops to
the Riau bbox, aggregates 9 x 9 pixels (10 m -> about 90 m, forest where the forest fraction of the block is >= 0.5),
removes blobs smaller than MIN_HA, polygonises, simplifies and writes layer_forest_baseline.geojson.

Pixel meaning (JRC symbology file JRC_GFC2020_V4.qml): 0 = Non-forest, 1 = Forest. Any other value is counted and
reported, and is treated as NOT forest in the mask (the count is written to the stats file).

Run (inputs untrusted: only data is read from them):
  nice -n 10 /home/zidan/Documents/Github/_raw-data/jrc-venv/bin/python -I prototype/scripts/jrc_forest2020.py \
      --tiles-dir /home/zidan/Documents/Github/_raw-data/downloads/jrc-gfc2020-v4 --out prototype/data/layers/layer_forest_baseline.geojson
"""
import argparse, hashlib, json, math, pathlib, resource, sys
import numpy as np
import rasterio
from rasterio.features import shapes, sieve
from rasterio.transform import Affine
from shapely.geometry import shape, mapping, MultiPolygon, Polygon
from shapely.ops import unary_union
from pyproj import Geod

BBOX = dict(west=100.0, south=-1.2, east=103.9, north=2.6)  # same single source of truth as provenance.json
TILES = ['JRC_GFC2020_V4_N10_E100.tif', 'JRC_GFC2020_V4_N0_E100.tif']  # north tile first (lat 10..0, then 0..-10)
BLOCK = 9
FRACTION = 0.5
MIN_HA = 15.0
SIMPLIFY_DEG = 0.0008
SNAP = 1e-5
GEOD = Geod(ellps='WGS84')


def sha256(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for b in iter(lambda: f.read(1 << 20), b''):
            h.update(b)
    return h.hexdigest()


def strips(tiles_dir, rows_per_strip, BBOX=BBOX, TILES=TILES):
    """Yield (uint8 array of 10 m rows, cols already cropped, counts of values) from north to south across both tiles."""
    first = True
    for name in TILES:
        with rasterio.open(tiles_dir / name) as ds:
            assert ds.crs.to_epsg() == 4326, ds.crs
            px, py = ds.transform.a, -ds.transform.e
            ox, oy = ds.transform.c, ds.transform.f
            if first:
                col0 = int(math.ceil((BBOX['west'] - ox) / px - 1e-9))
                ncols = int(math.floor((BBOX['east'] - ox) / px)) - col0
                ncols = (ncols // BLOCK) * BLOCK
                ref = dict(px=px, py=py, col0=col0, ncols=ncols, ox=ox + col0 * px)
                first = False
            else:
                assert abs(px - ref['px']) < 1e-12 and abs(py - ref['py']) < 1e-12 and abs(ox + col0 * px - ref['ox']) < 1e-9, 'tile grids differ'
            top, bottom = oy, oy - ds.height * py
            lat_hi = min(BBOX['north'], top)
            lat_lo = max(BBOX['south'], bottom)
            if lat_hi <= lat_lo:
                continue
            r0 = int(round((top - lat_hi) / py)) if name != TILES[0] else int(math.ceil((top - BBOX['north']) / py - 1e-9))
            r1 = int(round((top - lat_lo) / py)) if name != TILES[-1] else int(math.floor((top - BBOX['south']) / py))
            yield ('meta', name, ds.width, ds.height, px, py, ds.nodata, ds.dtypes[0], r0, r1, ref, oy - r0 * py)
            for r in range(r0, r1, rows_per_strip):
                h = min(rows_per_strip, r1 - r)
                a = ds.read(1, window=rasterio.windows.Window(col0, r, ref['ncols'], h))
                yield ('rows', a)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tiles-dir', required=True)
    ap.add_argument('--out', required=True)
    ap.add_argument('--stats', default=None)
    ap.add_argument('--min-ha', type=float, default=MIN_HA)
    ap.add_argument('--bbox', default=None, help='west,south,east,north (tests only, default is the Riau bbox)')
    ap.add_argument('--tiles', default=None, help='comma separated tile file names, north to south (tests only)')
    a = ap.parse_args()
    tdir = pathlib.Path(a.tiles_dir)
    min_ha = a.min_ha
    bbox = BBOX if not a.bbox else dict(zip(('west', 'south', 'east', 'north'), map(float, a.bbox.split(','))))
    tiles = TILES if not a.tiles else a.tiles.split(',')
    for t in tiles:  # fail closed: a missing tile must never produce a partial layer
        if not (tdir / t).is_file():
            sys.exit(f'FAIL CLOSED: tile not found {tdir / t}')

    buf = None
    blocks = []
    counts = {}
    top_lat = None
    meta = None
    rows_total = 0
    for item in strips(tdir, BLOCK * 50, bbox, tiles):
        if item[0] == 'meta':
            meta = item
            print('tile', item[1:10], flush=True)
            if top_lat is None:
                top_lat = item[11]
            continue
        arr = item[1]
        rows_total += arr.shape[0]
        vals, c = np.unique(arr, return_counts=True)
        for v, n in zip(vals.tolist(), c.tolist()):
            counts[v] = counts.get(v, 0) + n
        bad = {v: n for v, n in counts.items() if v not in (0, 1)}
        if bad:  # fail closed: JRC v4 defines only 0 and 1, anything else (nodata, a changed legend) stops the build
            sys.exit(f'FAIL CLOSED: unexpected pixel values {bad}')
        buf = arr if buf is None else np.vstack([buf, arr])
        use = (buf.shape[0] // BLOCK) * BLOCK
        if use:
            f = (buf[:use] == 1).reshape(use // BLOCK, BLOCK, -1, BLOCK).mean(axis=(1, 3))
            blocks.append(f >= FRACTION)
            buf = buf[use:]
    dropped_rows = 0 if buf is None else buf.shape[0]
    mask = np.vstack(blocks)
    ref = meta[10]
    cell_x, cell_y = ref['px'] * BLOCK, ref['py'] * BLOCK
    transform = Affine(cell_x, 0, ref['ox'], 0, -cell_y, top_lat)
    print('aggregated grid', mask.shape, 'forest cells', int(mask.sum()), 'rss MB', resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024, flush=True)

    # minimum blob area in cells (cell about 90 m, area varies a little with latitude, use the mean latitude)
    lat_mid = top_lat - mask.shape[0] * cell_y / 2
    cell_ha = (cell_x * 111320 * math.cos(math.radians(lat_mid))) * (cell_y * 110574) / 10000
    min_cells = max(1, int(round(min_ha / cell_ha)))
    m8 = sieve(mask.astype(np.uint8), min_cells, connectivity=8)
    print('min cells', min_cells, 'cell ha', round(cell_ha, 3), 'after sieve forest cells', int(m8.sum()), flush=True)

    polys = []
    for geom, v in shapes(m8, mask=m8.astype(bool), transform=transform, connectivity=8):
        polys.append(shape(geom))
    print('raw polygons', len(polys), flush=True)

    feats = []
    for i, p in enumerate(polys):
        s = p.simplify(SIMPLIFY_DEG, preserve_topology=True)
        if s.is_empty:
            continue
        if not s.is_valid:
            s = s.buffer(0)
        if s.is_empty:
            continue
        g = mapping(s)

        def snap(c):
            return [round(round(x / SNAP) * SNAP, 5) for x in c]

        def walk(o):
            return snap(o) if isinstance(o[0], float) else [walk(x) for x in o]

        geom = {'type': g['type'], 'coordinates': walk(g['coordinates'])}
        sh = shape(geom)
        if not sh.is_valid:
            sh = sh.buffer(0)
            if sh.is_empty:
                continue
            geom = mapping(sh)
            geom = {'type': geom['type'], 'coordinates': json.loads(json.dumps(geom['coordinates']))}
        area = abs(GEOD.geometry_area_perimeter(sh)[0]) / 10000
        if geom['type'] == 'Polygon':
            geom = {'type': 'MultiPolygon', 'coordinates': [geom['coordinates']]}
        feats.append({'type': 'Feature', 'id': len(feats), 'properties': {'area_ha': round(area, 1), 'name': 'JRC GFC2020 v4 forest (Riau)'}, 'geometry': geom})

    out = pathlib.Path(a.out)
    out.write_text(json.dumps({'type': 'FeatureCollection', 'name': 'layer_forest_baseline', 'features': feats}, separators=(',', ':')))
    stats = {
        'features': len(feats), 'fileMB': round(out.stat().st_size / 1048576, 2), 'totalHa': round(sum(f['properties']['area_ha'] for f in feats)),
        'pixelValueCounts10m': {str(k): v for k, v in sorted(counts.items())}, 'rows10m': rows_total, 'droppedTrailingRows10m': dropped_rows,
        'cols10m': int(ref['ncols']), 'cellDeg': [cell_x, cell_y], 'cellHaApprox': round(cell_ha, 3), 'minHa': min_ha, 'minCells': min_cells, 'block': BLOCK,
        'fraction': FRACTION, 'simplifyDeg': SIMPLIFY_DEG, 'snapDeg': SNAP, 'peakRssMB': resource.getrusage(resource.RUSAGE_SELF).ru_maxrss // 1024,
        'tileSha256': {n: sha256(tdir / n) for n in tiles}, 'outSha256': sha256(out),
    }
    sp = pathlib.Path(a.stats) if a.stats else out.with_suffix('.stats.json')
    sp.write_text(json.dumps(stats, indent=1))
    print(json.dumps(stats, indent=1))


if __name__ == '__main__':
    sys.exit(main())
