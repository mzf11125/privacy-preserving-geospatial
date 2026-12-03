import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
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

export const CONCESSION_FILE = 'layer_concessions_riau.geojson';
/** Identity of the concession layer, bound into the ruleset id. Version names the source, it is not a claim of currency. */
export const CONCESSION_LAYER_ID = 'greenpeace-indonesia-oil-palm-concessions-2020-riau';
export const CONCESSION_LAYER_VERSION = 'Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020 (PROVINCE=Riau)';
export const FOREST_BASELINE_FILE = 'layer_forest_baseline.geojson';
/** Identity of the forest baseline layer (JRC GFC2020 v4, Riau mask), bound into the ruleset id. */
export const FOREST_BASELINE_ID = 'jrc-gfc2020-v4-riau-forest-mask';
export const FOREST_BASELINE_VERSION = 'JRC GFC2020 v4 (doi 10.2905/JRC.3KATEH8), Riau forest mask aggregated to 0.00075 deg';
export const LOSS_FILE = 'layer_loss.geojson';
/** Identity of the tree-cover loss layer (Hansen GFC-2025-v1.13, Riau), bound into the ruleset id (LOSS segment). */
export const LOSS_LAYER_ID = 'hansen-gfc-2025-v1.13-riau-loss-2021-2025';
export const LOSS_LAYER_VERSION = 'GFC-2025-v1.13';
export const SUPPORTED_REGION_FILE = 'layer_supported_region_idn.geojson';
export const SUPPORTED_REGION_ID = 'natural-earth-10m-admin-0-idn';
export const SUPPORTED_REGION_VERSION = 'Natural Earth 1:10m Admin 0 Countries v5.1.1 (ADM0_A3=IDN)';

function indexFeatures(jsonText) {
  return JSON.parse(jsonText).features.map((ft) => {
    const polys = ft.geometry.type === 'Polygon' ? [ft.geometry.coordinates] : ft.geometry.coordinates;
    const parts = polys.map((c) => ({ c, bb: bboxOf({ type: 'Polygon', coordinates: c }) }));
    return { ft, bb: bboxOf(ft.geometry), parts };
  });
}

/**
 * Load the reference layers once and index each feature by bounding box. The concession layer is OPTIONAL
 * (its licence is UNVERIFIED so the file is never committed): when the file is absent `concessions` is null and
 * `legality` is null, and an oracle built from it makes no legality claim and says so in its ruleset id.
 * When present, `legality` is { id, version, sha256, featureCount, supportedRegion? } with the sha256 of the exact file bytes.
 */
export function loadLayers(dir = LAYER_DIR, { ageTilesDir = DEFAULT_AGE_TILES_DIR } = {}) {
  const concPath = `${dir}${CONCESSION_FILE}`;
  const concBytes = existsSync(concPath) ? readFileSync(concPath) : null;
  const regPath = `${dir}${SUPPORTED_REGION_FILE}`;
  const regBytes = existsSync(regPath) ? readFileSync(regPath) : null;
  const read = (f) => indexFeatures(readFileSync(`${dir}${f}`, 'utf8'));
  const forestBytes = readFileSync(`${dir}${FOREST_BASELINE_FILE}`);
  const lossBytes = readFileSync(`${dir}${LOSS_FILE}`);
  const idx = { post2020Loss: indexFeatures(lossBytes.toString('utf8')), forestBaselines: indexFeatures(forestBytes.toString('utf8')), protectedAreas: read('layer_protected.geojson') };
  const forestBaseline = { id: FOREST_BASELINE_ID, version: FOREST_BASELINE_VERSION, sha256: createHash('sha256').update(forestBytes).digest('hex'), featureCount: idx.forestBaselines.length };
  // The loss layer sha256 is computed here from the exact file bytes at load time (not read from provenance.json),
  // so the signed id always names the file the oracle actually evaluates. provenance.json layerSet records the same value.
  const lossYears = idx.post2020Loss.map((e) => e.ft.properties?.year).filter(Number.isInteger);
  const lossLayer = {
    id: LOSS_LAYER_ID, version: LOSS_LAYER_VERSION, sha256: createHash('sha256').update(lossBytes).digest('hex'), featureCount: idx.post2020Loss.length,
    lossYearFrom: lossYears.length ? Math.min(...lossYears) : 0, lossYearTo: lossYears.length ? Math.max(...lossYears) : 0,
  };
  if (concBytes) idx.concessions = indexFeatures(concBytes.toString('utf8'));
  if (regBytes) idx.supportedRegion = indexFeatures(regBytes.toString('utf8'));
  const supportedRegion = regBytes
    ? { id: SUPPORTED_REGION_ID, version: SUPPORTED_REGION_VERSION, sha256: createHash('sha256').update(regBytes).digest('hex'), featureCount: idx.supportedRegion.length }
    : null;
  const legality = concBytes
    ? {
      id: CONCESSION_LAYER_ID,
      version: CONCESSION_LAYER_VERSION,
      sha256: createHash('sha256').update(concBytes).digest('hex'),
      featureCount: idx.concessions.length,
      ...(supportedRegion ? { supportedRegion } : {}),
    }
    : null;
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
    return {
      post2020Loss: pick(idx.post2020Loss), forestBaselines: pick(idx.forestBaselines), protectedAreas: pick(idx.protectedAreas),
      ...(idx.concessions ? { concessions: pick(idx.concessions) } : {}),
      ...(idx.supportedRegion ? { supportedRegion: pick(idx.supportedRegion) } : {}),
    };
  }
  function fullLayers() {
    return {
      post2020Loss: idx.post2020Loss.map((e) => e.ft), forestBaselines: idx.forestBaselines.map((e) => e.ft), protectedAreas: idx.protectedAreas.map((e) => e.ft),
      ...(idx.concessions ? { concessions: idx.concessions.map((e) => e.ft) } : {}),
      ...(idx.supportedRegion ? { supportedRegion: idx.supportedRegion.map((e) => e.ft) } : {}),
    };
  }
  const ageLayer = loadAgeTiles(ageTilesDir);
  return {
    counts, layersFor, fullLayers, index: idx, legality, supportedRegion, forestBaseline, lossLayer,
    ageFor: ageLayer.ageFor, ageDataset: ageLayer.datasetMeta, ageTileCount: ageLayer.tileCount,
  };
}
