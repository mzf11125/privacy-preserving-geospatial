"""Rebuild layer_loss.geojson from the Hansen GFC-2025-v1.13 tiles (local copies, windowed reads).

Same pipeline and parameters as the GFC-2024-v1.12 build (sawitai_geotrace scripts/data/hansen_loss.py):
mask = lossyear in [21,25] AND treecover2000 >= 30, rasterio sieve (8-connectivity) at 1.0 ha per tile,
polygonise per loss year, drop polygons < 5.0 ha, Douglas-Peucker 0.00018 deg, snap to 1e-5 deg, make valid,
geodesic area on WGS84. Only the loss year range and the tile files change.

Usage (python3 -I): hansen_loss_2025.py TILE_DIR OUT_GEOJSON STATS_JSON
"""
import sys, json, gc
import numpy as np
import rasterio
from rasterio.windows import from_bounds
from rasterio.features import shapes, sieve
from shapely.geometry import shape, mapping, MultiPolygon
from shapely import set_precision
from shapely.validation import make_valid
from pyproj import Geod

BBOX = dict(west=100.0, south=-1.2, east=103.9, north=2.6)
H = dict(prefix="Hansen_GFC-2025-v1.13", tiles=["10N_100E", "00N_100E"], minLossYear=21, maxLossYear=25,
         minTreecover2000=30, sieveHa=1.0, minAreaHa=5.0, simplifyDeg=0.00018)
DEC = 5
GEOD = Geod(ellps="WGS84")


def area_ha(g):
    return abs(GEOD.geometry_area_perimeter(g)[0]) / 10000.0


def only_polygons(g):
    if g.is_empty:
        return None
    if g.geom_type == "Polygon":
        return MultiPolygon([g])
    if g.geom_type == "MultiPolygon":
        return g
    parts = []
    for p in getattr(g, "geoms", []):
        if p.geom_type == "Polygon":
            parts.append(p)
        elif p.geom_type == "MultiPolygon":
            parts.extend(p.geoms)
    return MultiPolygon(parts) if parts else None


def clean(geom, simplify_deg):
    g = make_valid(geom)
    g = g.simplify(simplify_deg, preserve_topology=True)
    g = set_precision(g, 10 ** -DEC)
    g = make_valid(g)
    return only_polygons(g)


def round_coords(o, d):
    if isinstance(o, (list, tuple)):
        if o and isinstance(o[0], (int, float)):
            return [round(c, d) for c in o]
        return [round_coords(x, d) for x in o]
    return o


def process_tile(tdir, tile, feats):
    ly_p = f"{tdir}/{H['prefix']}_lossyear_{tile}.tif"
    tc_p = f"{tdir}/{H['prefix']}_treecover2000_{tile}.tif"
    with rasterio.open(ly_p) as ly_ds, rasterio.open(tc_p) as tc_ds:
        tb = ly_ds.bounds
        w, s = max(BBOX["west"], tb.left), max(BBOX["south"], tb.bottom)
        e, n = min(BBOX["east"], tb.right), min(BBOX["north"], tb.top)
        if w >= e or s >= n:
            return
        win = from_bounds(w, s, e, n, ly_ds.transform).round_offsets().round_lengths()
        print(f"tile {tile}: window {win.width}x{win.height}px", flush=True)
        ly = ly_ds.read(1, window=win)
        tc = tc_ds.read(1, window=win)
        tr = ly_ds.window_transform(win)
    mask = ((ly >= H["minLossYear"]) & (ly <= H["maxLossYear"]) & (tc >= H["minTreecover2000"])).astype(np.uint8)
    del tc
    print(f"  loss pixels: {int(mask.sum())}", flush=True)
    px_ha = abs(tr.a * tr.e) * (111320.0 ** 2) / 1e4
    min_px = max(1, int(round(H["sieveHa"] / px_ha)))
    mask = sieve(mask, min_px, connectivity=8)
    ly = np.where(mask == 1, ly, 0).astype(np.uint8)
    del mask
    print(f"  after sieve(>= {min_px}px ~{H['sieveHa']}ha): {int((ly > 0).sum())} px", flush=True)
    for geom, val in shapes(ly, mask=(ly > 0), transform=tr, connectivity=8):
        feats.append((shape(geom), int(val)))
    del ly
    gc.collect()


def main(tdir, out, stats):
    raw = []
    for t in H["tiles"]:
        process_tile(tdir, t, raw)
    outf = []
    for g, yr in raw:
        if area_ha(g) < H["minAreaHa"]:
            continue
        c = clean(g, H["simplifyDeg"])
        if c is None:
            continue
        outf.append((c, {"year": 2000 + yr, "area_ha": round(area_ha(c), 2), "name": f"Tree-cover loss {2000 + yr}"}))
    outf.sort(key=lambda f: (f[1]["year"], -f[1]["area_ha"]))
    fc = {"type": "FeatureCollection", "name": "layer_loss", "features": []}
    for i, (g, p) in enumerate(outf):
        m = mapping(g)
        fc["features"].append({"type": "Feature", "id": i, "properties": p,
                               "geometry": {"type": m["type"], "coordinates": round_coords(m["coordinates"], DEC)}})
    with open(out, "w") as f:
        f.write(json.dumps(fc, separators=(",", ":")))
    import os
    mb = os.path.getsize(out) / 1e6
    by = {}
    for _, p in outf:
        by[p["year"]] = by.get(p["year"], 0) + p["area_ha"]
    st = {"features": len(outf), "fileMB": round(mb, 2), "rawPolygons": len(raw),
          "lossHaByYear": {str(k): round(v) for k, v in sorted(by.items())}, "totalHa": round(sum(by.values())),
          "featuresByYear": {str(y): sum(1 for _, p in outf if p["year"] == y) for y in sorted(by)}}
    json.dump(st, open(stats, "w"), indent=1)
    print(json.dumps(st))


if __name__ == "__main__":
    main(*sys.argv[1:4])
