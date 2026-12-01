// Rasterise the loss layer onto the 30 m grid with centre sampling:
// cell is loss iff its centre lies inside a loss polygon (even-odd across rings of a feature).
import { readFileSync } from 'node:fs';
import { toFp, cellOfFpX, cellOfFpY, centreFpX, centreFpY, bitIndex, morton, ORIGIN_LON_FP, ORIGIN_LAT_FP, CELL_FP } from './grid.js';

/** Mark cells in `tiles` (Map key -> BigInt word) for one polygon (array of rings of [lon,lat]). */
export function rasterisePolygon(rings, tiles) {
  // edges in fixed point
  const edges = [];
  let minCy = Infinity, maxCy = -Infinity;
  for (const ring of rings) {
    for (let i = 0; i + 1 < ring.length; i++) {
      const x1 = toFp(ring[i][0]), y1 = toFp(ring[i][1]);
      const x2 = toFp(ring[i + 1][0]), y2 = toFp(ring[i + 1][1]);
      if (y1 === y2) continue;
      edges.push(y1 < y2 ? [x1, y1, x2, y2] : [x2, y2, x1, y1]);
      minCy = Math.min(minCy, cellOfFpY(Math.min(y1, y2)));
      maxCy = Math.max(maxCy, cellOfFpY(Math.max(y1, y2)));
    }
  }
  for (let cy = minCy; cy <= maxCy; cy++) {
    const yc = centreFpY(cy);
    const xs = [];
    for (const [x1, y1, x2, y2] of edges) {
      // half-open on y: upward edge counts when y1 <= yc < y2
      if (yc >= y1 && yc < y2) xs.push(x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      // cells with centre x in [xs[i], xs[i+1])
      const cxa = Math.ceil((xs[i] - ORIGIN_LON_FP - 125) / CELL_FP);
      const cxb = Math.ceil((xs[i + 1] - ORIGIN_LON_FP - 125) / CELL_FP) - 1;
      for (let cx = cxa; cx <= cxb; cx++) {
        if (cx < 0 || cy < 0) continue;
        const key = morton(cx >> 3, cy >> 3);
        tiles.set(key, (tiles.get(key) ?? 0n) | (1n << BigInt(bitIndex(cx, cy))));
      }
    }
  }
}

/** Build tiles Map(key -> BigInt word) from a GeoJSON file path or object. */
export function rasteriseLayer(geojsonOrPath) {
  const gj = typeof geojsonOrPath === 'string' ? JSON.parse(readFileSync(geojsonOrPath, 'utf8')) : geojsonOrPath;
  const tiles = new Map();
  for (const f of gj.features) {
    const g = f.geometry;
    const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    for (const rings of polys) rasterisePolygon(rings, tiles);
  }
  return tiles;
}

export function countLossCells(tiles) {
  let n = 0;
  for (const w of tiles.values()) { let x = w; while (x) { x &= x - 1n; n++; } }
  return n;
}
