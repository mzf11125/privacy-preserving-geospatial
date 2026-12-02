import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EMPTY_LAYERS } from '@geotrace/core';
import { DEFAULT_AGE_TILES_DIR, loadAgeTiles } from './ageLayer.js';

export const LAYER_DIR = fileURLToPath(new URL('../../../data/layers/', import.meta.url));

const bboxOf = (geometry) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  for (const poly of polys) for (const [x, y] of poly[0]) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
  return [a, b, c, d];
};
const overlaps = (p, q) => p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1];

/** Sutherland-Hodgman clip of one ring to an axis-aligned box. Edges created along the box boundary lie outside
 *  the plot (the box has a margin around it), so intersection tests and areas against the plot are unchanged. */
function clipRing(ring, [x0, y0, x1, y1]) {
  const edges = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + ((b[1] - a[1]) * (x0 - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + ((b[1] - a[1]) * (x1 - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + ((b[0] - a[0]) * (y0 - a[1])) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + ((b[0] - a[0]) * (y1 - a[1])) / (b[1] - a[1]), y1]],
  ];
  let pts = ring.slice(0, -1);
  for (const [inside, cut] of edges) {
    const next = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (inside(b)) { if (!inside(a)) next.push(cut(a, b)); next.push(b); } else if (inside(a)) next.push(cut(a, b));
    }
    pts = next;
    if (!pts.length) return null;
  }
  return pts.length < 3 ? null : [...pts, pts[0]];
}
const CLIP_OVER = 300; // only parts with more vertices than this are clipped
const CLIP_MARGIN = 0.01; // degrees (~1.1 km) around the plot bbox

/** Load the three reference layers once and index each feature by bounding box. */
export function loadLayers(dir = LAYER_DIR, { ageTilesDir = DEFAULT_AGE_TILES_DIR } = {}) {
  const read = (f) => JSON.parse(readFileSync(`${dir}${f}`, 'utf8')).features.map((ft) => {
    const polys = ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates;
    const parts = polys.map((c) => ({ c, bb: bboxOf({ type: 'Polygon', coordinates: c }) }));
    return { ft, bb: bboxOf(ft.geometry), parts };
  });
  const idx = { post2020Loss: read('layer_loss.geojson'), forestBaselines: read('layer_forest_baseline.geojson'), protectedAreas: read('layer_protected.geojson') };
  const counts = Object.fromEntries(Object.entries(idx).map(([k, v]) => [k, v.length]));
  /** Bbox prefilter: returns exactly the features whose bbox touches the plot bbox (a spatial-index stand-in;
   *  it cannot change a verdict because non-overlapping bboxes cannot intersect). */
  function layersFor(geometry) {
    if (!geometry?.coordinates) return EMPTY_LAYERS;
    let bb;
    try { bb = bboxOf(geometry); } catch { return EMPTY_LAYERS; }
    // Feature bbox filter, then keep only the polygon parts whose own bbox touches the plot. Dropped parts
    // cannot intersect the plot, so intersection tests and areas are unchanged; it avoids running exact
    // geometry on the huge multipolygons of the forest baseline layer.
    const pick = (arr) => arr.filter((e) => overlaps(bb, e.bb)).map((e) => {
      const box = [bb[0] - CLIP_MARGIN, bb[1] - CLIP_MARGIN, bb[2] + CLIP_MARGIN, bb[3] + CLIP_MARGIN];
      const keep = e.parts.filter((p) => overlaps(bb, p.bb)).map((p) => {
        if (p.c.reduce((n, r) => n + r.length, 0) <= CLIP_OVER) return p;
        const rings = p.c.map((r) => clipRing(r, box));
        return rings[0] ? { c: rings.filter(Boolean), bb: p.bb } : null;
      }).filter(Boolean);
      if (keep.length === e.parts.length && keep.every((k, i) => k.c === e.parts[i].c)) return e.ft;
      return { ...e.ft, geometry: keep.length === 1 ? { type: 'Polygon', coordinates: keep[0].c } : { type: 'MultiPolygon', coordinates: keep.map((p) => p.c) } };
    }).filter((f) => f.geometry.coordinates.length > 0);
    return { post2020Loss: pick(idx.post2020Loss), forestBaselines: pick(idx.forestBaselines), protectedAreas: pick(idx.protectedAreas) };
  }
  function fullLayers() {
    return { post2020Loss: idx.post2020Loss.map((e) => e.ft), forestBaselines: idx.forestBaselines.map((e) => e.ft), protectedAreas: idx.protectedAreas.map((e) => e.ft) };
  }
  const ageLayer = loadAgeTiles(ageTilesDir);
  return { counts, layersFor, fullLayers, index: idx, ageFor: ageLayer.ageFor, ageDataset: ageLayer.datasetMeta, ageTileCount: ageLayer.tileCount };
}
