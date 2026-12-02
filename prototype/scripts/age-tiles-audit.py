"""Audit the 25 Riau Descals et al. 2024 planting-year tiles: per-tile sha256 manifest plus an exact pixel histogram.

Usage (the raw data is UNTRUSTED, so run isolated and never run anything from its folder):
  nice -n 10 python3 -I scripts/age-tiles-audit.py TILES_DIR MANIFEST_OUT HISTOGRAM_OUT

Needs numpy, tifffile, imagecodecs (the script itself is not in the data folder). One tile is decoded at a time
(about 45 MB peak), values are counted with np.bincount, so memory stays far below 1 GB.
The meaning of 1989 and 2022 is INFERRED. Neither the Zenodo record nor the ESSD paper documents the pixel encoding.
"""
import hashlib, json, os, sys
import numpy as np
import tifffile

tiles_dir, manifest_out, hist_out = sys.argv[1:4]
names = sorted(f for f in os.listdir(tiles_dir) if f.endswith(('.tif', '.tiff')))
total = np.zeros(65536, dtype=np.int64)
manifest_tiles, per_tile = [], {}
for name in names:
    path = os.path.join(tiles_dir, name)
    h = hashlib.sha256()
    with open(path, 'rb') as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b''):
            h.update(chunk)
    with tifffile.TiffFile(path) as tf:
        page = tf.pages[0]
        tags = page.tags
        scale = tags[33550].value
        tie = tags[33922].value
        arr = page.asarray()
        assert arr.dtype == np.uint16, (name, arr.dtype)
        rows, cols = arr.shape
        counts = np.bincount(arr.ravel(), minlength=65536)
        del arr
    total += counts
    manifest_tiles.append({
        'file': name, 'sha256': h.hexdigest(), 'bytes': os.path.getsize(path),
        'width': int(cols), 'height': int(rows),
        'originX': float(tie[3]), 'originY': float(tie[4]), 'scaleX': float(scale[0]), 'scaleY': float(scale[1]),
    })
    nz = np.nonzero(counts)[0]
    per_tile[name] = {'width': int(cols), 'height': int(rows), 'pixels': int(rows) * int(cols),
                      'zero': int(counts[0]), 'distinct': int(nz.size), 'min_nonzero': int(nz[nz > 0].min()), 'max': int(nz.max())}

vals = np.nonzero(total)[0]
palm_years = [int(v) for v in vals if 1990 <= v <= 2021]
hist = {
    'tilesCount': len(names),
    'totalPixels': int(total.sum()),
    'tileDimensions': sorted({(t['width'], t['height']) for t in per_tile.values()}),
    'value0': int(total[0]),
    'value1989': int(total[1989]),
    'years1990to2021': int(total[1990:2022].sum()),
    'value2022': int(total[2022]),
    'otherValues': {int(v): int(total[v]) for v in vals if v != 0 and not (1989 <= v <= 2022)},
    'distinctValues': int(vals.size),
    'perYear': {int(v): int(total[v]) for v in vals if v != 0},
    'perTile': per_tile,
    'encodingNote': 'INFERRED: 1989 and 2022 are not documented by Zenodo or the ESSD paper.',
}
hist['tileDimensions'] = [list(d) for d in hist['tileDimensions']]
json.dump({'dataset': 'Descals et al. 2024 GlobalOilPalm_OP-YoP v1.2 (Zenodo 10.5281/zenodo.13379129)',
           'tiles': manifest_tiles}, open(manifest_out, 'w'), indent=1)
json.dump(hist, open(hist_out, 'w'), indent=1)
print(json.dumps({k: v for k, v in hist.items() if k not in ('perTile', 'perYear')}, indent=1))
