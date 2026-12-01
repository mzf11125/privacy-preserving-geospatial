// Reference verdicts for one plot:
//  (a) vector: geometry.js exact overlap against the loss layer polygons (the vector engine)
//  (b) raster: what the circuit proves (centre-sampled cells in the 32x32 window, boundary inside)
import { readFileSync } from 'node:fs';
import { intersectionAreaHa, MIN_OVERLAP_HA, polygonsIntersect } from '@geotrace/core/geometry';
import * as G from './grid.js';

let lossCache = null;
export function loadLossFeatures(file) {
  lossCache ??= JSON.parse(readFileSync(file, 'utf8')).features;
  return lossCache;
}

function bbox(ring) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const [x, y] of ring) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
  return [a, b, c, d];
}
function featureBbox(g) {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (const p of polys) { const [w, x, y, z] = bbox(p[0]); a = Math.min(a, w); b = Math.min(b, x); c = Math.max(c, y); d = Math.max(d, z); }
  return [a, b, c, d];
}

/** Vector engine verdict: loss if the plot overlaps any loss polygon by more than MIN_OVERLAP_HA. */
export function vectorVerdict(ring, lossFeatures) {
  const pb = bbox(ring);
  const plot = { type: 'Polygon', coordinates: [ring] };
  let overlapHa = 0, hits = 0;
  for (const f of lossFeatures) {
    const [a, b, c, d] = featureBbox(f.geometry);
    if (c < pb[0] || a > pb[2] || d < pb[1] || b > pb[3]) continue;
    if (!polygonsIntersect(plot, f.geometry)) continue;
    const ha = intersectionAreaHa(plot, f.geometry);
    if (ha > MIN_OVERLAP_HA) { overlapHa += ha; hits++; }
  }
  return { verdict: hits > 0 ? 'loss' : 'no-loss', overlapHa, features: hits };
}

/** Exact integer point in polygon, boundary counts as inside (the circuit convention). */
export function insideFixed(px, py, verts) {
  const n = verts.length;
  // boundary test
  for (let i = 0; i < n; i++) {
    const [x1, y1] = verts[i], [x2, y2] = verts[(i + 1) % n];
    const cross = BigInt(x2 - x1) * BigInt(py - y1) - BigInt(y2 - y1) * BigInt(px - x1);
    if (cross === 0n && px >= Math.min(x1, x2) && px <= Math.max(x1, x2) && py >= Math.min(y1, y2) && py <= Math.max(y1, y2)) return true;
  }
  let c = false;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = verts[i], [x2, y2] = verts[(i + 1) % n];
    if ((y1 > py) !== (y2 > py)) {
      // px < x1 + (py-y1)(x2-x1)/(y2-y1), multiply out without division
      const lhs = BigInt(px - x1) * BigInt(y2 - y1);
      const rhs = BigInt(py - y1) * BigInt(x2 - x1);
      if (y2 > y1 ? lhs < rhs : lhs > rhs) c = !c;
    }
  }
  return c;
}

/** Raster verdict over the 32x32 window: what the circuit asserts. */
export function rasterVerdict(verts, win, tiles) {
  let covered = 0, lossCells = 0;
  for (let cy = win.ty0 * 8; cy < win.ty0 * 8 + G.WINDOW_CELLS; cy++) {
    for (let cx = win.tx0 * 8; cx < win.tx0 * 8 + G.WINDOW_CELLS; cx++) {
      if (!insideFixed(G.centreFpX(cx), G.centreFpY(cy), verts)) continue;
      covered++;
      const word = tiles.get(G.morton(cx >> 3, cy >> 3)) ?? 0n;
      if ((word >> BigInt(G.bitIndex(cx, cy))) & 1n) lossCells++;
    }
  }
  return { verdict: lossCells > 0 ? 'loss' : 'no-loss', coveredCells: covered, lossCells };
}
