import turfArea from '@turf/area';
import booleanIntersects from '@turf/boolean-intersects';
import booleanValid from '@turf/boolean-valid';
import cleanCoords from '@turf/clean-coords';
import kinks from '@turf/kinks';
import rewind from '@turf/rewind';
import truncate from '@turf/truncate';
import turfIntersect from '@turf/intersect';
import turfUnion from '@turf/union';
import { feature, featureCollection } from '@turf/helpers';

/** [minLng, minLat, maxLng, maxLat] with a small margin around the archipelago. */
export const INDONESIA_BBOX = [94.5, -11.5, 141.5, 6.5];

export const DEFAULT_LIMITS = {
  minAreaHa: 0.01,
  maxAreaHa: 5000,
  minDistinctVertices: 3,
};

/** Intersections smaller than this (ha) are treated as edge-touching, not overlap. */
export const MIN_OVERLAP_HA = 0.0001;

const HA = 10000;
const round6 = (n) => Math.round(n * 1e6) / 1e6;

// @turf/area integrates on a sphere of radius R, but PostGIS `ST_Area(geom::geography)`
// (our area authority) is geodesic on the WGS84 ellipsoid. Near the equator the
// sphere overstates area by ~0.45%. Correct the spherical result by the local
// ellipsoid/sphere area-element ratio M·N / R² at the polygon's mean latitude.
// For plot-sized polygons (up to several km) this matches GeographicLib to ~1e-6,
// comfortably inside our 0.1% accuracy budget.
const WGS84_A = 6378137;
const WGS84_E2 = 0.00669437999014;
const TURF_R = 6371008.8;

/** WGS84 M·N / R² at a latitude (degrees) — the single area correction factor. */
export function ellipsoidScale(latDeg) {
  const s = Math.sin((latDeg * Math.PI) / 180);
  const w = 1 - WGS84_E2 * s * s;
  const M = (WGS84_A * (1 - WGS84_E2)) / w ** 1.5;
  const N = WGS84_A / Math.sqrt(w);
  return (M * N) / (TURF_R * TURF_R);
}

const isPosition = (p) => Array.isArray(p) && p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]);

/** A "ring" argument is an array of positions; a geometry is an object. */
const isRing = (v) => Array.isArray(v) && v.length > 0 && Array.isArray(v[0]) && typeof v[0][0] === 'number';

function asGeometry(input) {
  if (isRing(input)) return { type: 'Polygon', coordinates: [input] };
  if (input?.type === 'Feature') return input.geometry;
  return input;
}

/** Polygons of a (Multi)Polygon as arrays of rings, or null if unsupported. */
export function polygonsOf(geometry) {
  const g = asGeometry(geometry);
  if (g?.type === 'Polygon' && Array.isArray(g.coordinates)) return [g.coordinates];
  if (g?.type === 'MultiPolygon' && Array.isArray(g.coordinates)) return g.coordinates;
  return null;
}

export function hasGeometry(geometry) {
  const polys = polygonsOf(geometry);
  return Boolean(polys && polys.length > 0 && polys[0]?.[0]);
}

/** Hard cap on the total number of positions the raster lookup will accept for one plot. */
export const MAX_COORD_VERTICES = 5000;

/**
 * Validate every coordinate of a (Multi)Polygon BEFORE any raster or area work, so a hostile geometry cannot
 * reach the expensive loops. Returns null when fine, else a short reason code. Accepts only real JSON numbers
 * (no null, strings, NaN, Infinity or 1e999 which JSON.parse turns into Infinity), lon in [-180, 180], lat in
 * [-90, 90], and at most `maxVertices` positions in total. It never throws, whatever the input is.
 */
export function checkCoordinates(geometry, { maxVertices = MAX_COORD_VERTICES } = {}) {
  try {
    const polys = polygonsOf(geometry);
    if (!polys) return 'unsupported_geometry';
    if (polys.length > maxVertices) return 'too_many_vertices';
    let n = 0;
    for (const poly of polys) {
      if (!Array.isArray(poly)) return 'invalid_coordinates';
      for (const ring of poly) {
        if (!Array.isArray(ring)) return 'invalid_coordinates';
        n += ring.length;
        if (n > maxVertices) return 'too_many_vertices';
        for (const pt of ring) {
          if (!Array.isArray(pt) || pt.length < 2 || pt.length > 3) return 'invalid_coordinates';
          const [x, y, z] = pt;
          if (typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)) return 'invalid_coordinates';
          if (z !== undefined && (typeof z !== 'number' || !Number.isFinite(z))) return 'invalid_coordinates';
          if (x < -180 || x > 180 || y < -90 || y > 90) return 'coordinates_out_of_range';
        }
      }
    }
    return null;
  } catch {
    return 'invalid_coordinates';
  }
}

/**
 * Hard caps on one plot, checked BEFORE any normalisation, kinks, buffering, union or intersection.
 * ASSUMPTION, UNVERIFIED: the numbers are chosen from the measured Riau corpus (67 plots, at most 6 positions,
 * 1 ring, 1 part) and the 1,500 seeded random plots (5 positions) with generous headroom, not from a standard.
 * `maxVertices` bounds the O(n^2) self-intersection check, `maxRings` and `maxParts` bound the overlay work.
 */
export const GEOMETRY_CAPS = Object.freeze({ maxVertices: 2000, maxRings: 50, maxParts: 50 });

/** Cap on the total positions of every plot in one manifest. ASSUMPTION, UNVERIFIED: 10,000 is about 3x the 3,000 positions of a 500 plot manifest of corpus-size plots, and 5 worst-case plots at the per-plot cap (about 0.4 s each) stay near 2 s. */
export const MAX_MANIFEST_VERTICES = 10000;

/** Deepest legitimate nesting: Feature > geometry > coordinates > polygon > ring > position > number is 7 levels. */
const MAX_NEST_DEPTH = 10;
/** Most values (arrays, objects, numbers) the structure scan will look at in one geometry. ASSUMPTION, UNVERIFIED. */
const MAX_SCAN_NODES = 50000;
const MAX_STRING_LENGTH = 64;

/**
 * Iterative (explicit stack, never recursive) structure scan of ANY JSON-like value. Bounds nesting depth, total
 * node count, per-container size and string length, and refuses values JSON cannot carry (bigint, function, symbol).
 * Returns null when within the limits, else { rule: 'too_large', inputs: { what, count, max } }. Never throws:
 * a getter that throws or a hostile Proxy becomes an `unreadable` refusal. Cycles end at the depth cap.
 */
export function scanStructure(root, { maxDepth = MAX_NEST_DEPTH, maxNodes = MAX_SCAN_NODES, maxString = MAX_STRING_LENGTH } = {}) {
  const refuse = (what, count, max) => ({ rule: 'too_large', inputs: { what, count, max } });
  try {
    const stack = [root, 0];
    let nodes = 0;
    while (stack.length) {
      const depth = stack.pop();
      const v = stack.pop();
      if (++nodes > maxNodes) return refuse('nodes', nodes, maxNodes);
      const t = typeof v;
      if (t === 'string') {
        if (v.length > maxString) return refuse('string_length', v.length, maxString);
      } else if (t === 'bigint' || t === 'function' || t === 'symbol') {
        return refuse('unsupported_value', 1, 0);
      } else if (v !== null && t === 'object') {
        if (depth > maxDepth) return refuse('depth', depth, maxDepth);
        const kids = Array.isArray(v) ? v : Object.values(v);
        if (kids.length > maxNodes) return refuse('nodes', kids.length, maxNodes);
        for (let i = 0; i < kids.length; i++) stack.push(kids[i], depth + 1);
      }
    }
    return null;
  } catch {
    return refuse('unreadable', 0, 0);
  }
}

const SUPPORTED_TYPES = new Set(['Polygon', 'MultiPolygon']);

/**
 * Refuses a geometry that is too big, too deep or not a supported type, WITHOUT recursion, normalisation or
 * allocation proportional to the input. The structure scan runs FIRST on the RAW input, whatever its shape
 * (GeometryCollection, Feature, FeatureCollection, Point, unknown type, arrays, extra keys), so nothing
 * recursive (canonicalJson, a deep copy, turf) ever sees a 5,000 level nested value or a 2 MB string. Then parts,
 * rings and positions are counted. Returns null when within the caps, else { rule, inputs } with the stable
 * reason code `too_large` or `unsupported_geometry_type`. A missing geometry (null or undefined) returns null
 * (`missing_geometry` is reported by the other rules). Never throws, whatever the input is.
 */
export function checkGeometryCaps(geometry, caps = GEOMETRY_CAPS) {
  const refuse = (what, count, max) => ({ rule: 'too_large', inputs: { what, count, max } });
  try {
    const scanned = scanStructure(geometry);
    if (scanned) return scanned;
    if (geometry === null || geometry === undefined) return null;
    const g = asGeometry(geometry);
    if (g === null || g === undefined) return null; // a Feature with no geometry: missing_geometry
    const polys = polygonsOf(g);
    if (!polys) {
      const type = g !== null && typeof g === 'object' && !Array.isArray(g) ? g.type : undefined;
      // Polygon or MultiPolygon with a malformed coordinates member stays `invalid_geometry`. Every other shape is unsupported.
      if (typeof type === 'string' && SUPPORTED_TYPES.has(type)) return null;
      return { rule: 'unsupported_geometry_type', inputs: { type: typeof type === 'string' ? type.slice(0, 32) : typeof g } };
    }
    if (polys.length > caps.maxParts) return refuse('parts', polys.length, caps.maxParts);
    let rings = 0;
    let vertices = 0;
    for (const poly of polys) {
      if (!Array.isArray(poly)) continue;
      rings += poly.length;
      if (rings > caps.maxRings) return refuse('rings', rings, caps.maxRings);
      for (const ring of poly) {
        if (!Array.isArray(ring)) continue;
        vertices += ring.length;
        if (vertices > caps.maxVertices) return refuse('vertices', vertices, caps.maxVertices);
      }
    }
    return null;
  } catch {
    return refuse('unreadable', 0, 0);
  }
}

export function isValidRing(ring) {
  if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPosition)) return false;
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly;
}

const allRings = (polys) => polys.flatMap(p => p);

/** Close a ring if needed so turf calls never see an open ring. */
const closeRing = (ring) => {
  if (ring.length === 0) return ring;
  const [fx, fy] = ring[0];
  const [lx, ly] = ring[ring.length - 1];
  return fx === lx && fy === ly ? ring : [...ring, ring[0]];
};

/** Canonical geometry: truncated to 6 decimals (~0.1 m), duplicate and collinear
 * vertices removed, rings wound per RFC 7946 (exterior CCW, holes CW).
 * Never throws: malformed input falls back to rounding only. */
export function normalizeGeometry(geometry) {
  const g = asGeometry(geometry);
  const polys = polygonsOf(g);
  if (!polys) return g;
  const roundOnly = {
    type: g.type,
    coordinates: g.type === 'Polygon'
      ? g.coordinates.map(r => r.map(([x, y]) => [round6(x), round6(y)]))
      : g.coordinates.map(p => p.map(r => r.map(([x, y]) => [round6(x), round6(y)]))),
  };
  try {
    if (!allRings(polys).every(isValidRing)) return roundOnly;
    const t = truncate(feature(roundOnly), { precision: 6, coordinates: 2, mutate: false });
    const cleaned = cleanCoords(t);
    const wound = rewind(cleaned);
    const out = wound.geometry;
    // cleanCoords can collapse a degenerate ring; keep the rounded input then.
    return allRings(polygonsOf(out) || []).every(isValidRing) ? out : roundOnly;
  } catch {
    return roundOnly;
  }
}

/** WGS84 geodesic area in m² of a ring, geometry or feature. This is the single
 *  shared implementation used by the editor and core so signed areaHa100 agrees
 *  with the server's ST_Area(geom::geography). */
export function geodesicAreaM2(input) {
  const g = asGeometry(input);
  const polys = polygonsOf(g);
  if (!polys) return 0;
  try {
    const coordinates = polys.map(p => p.map(closeRing));
    const geom = g.type === 'MultiPolygon' ? { type: 'MultiPolygon', coordinates } : { type: 'Polygon', coordinates: coordinates[0] };
    let sumLat = 0;
    let count = 0;
    for (const poly of coordinates) {
      for (const ring of poly) {
        for (const [, lat] of ring) { sumLat += lat; count += 1; }
      }
    }
    const meanLat = count ? sumLat / count : 0;
    return turfArea(feature(geom)) * ellipsoidScale(meanLat);
  } catch {
    return 0;
  }
}

/** Geodesic area in hectares. Accepts a ring, geometry or feature. */
export function polygonAreaHa(input) {
  return geodesicAreaM2(input) / HA;
}

/** Geodesic overlap area in hectares between two geometries (holes respected). */
export function intersectionAreaHa(a, b) {
  try {
    const out = turfIntersect(featureCollection([feature(asGeometry(a)), feature(asGeometry(b))]));
    return out ? geodesicAreaM2(out) / HA : 0;
  } catch {
    return 0;
  }
}

/**
 * Geodesic area in hectares of the UNION of (plot ∩ feature_i) over the given features. Overlapping
 * loss features must not be counted twice (finding F6). Falls back to the plain sum (an upper bound)
 * only if the union operation throws.
 */
export function unionIntersectionAreaHa(plot, geometries) {
  const pieces = [];
  for (const g of geometries) {
    try {
      const out = turfIntersect(featureCollection([feature(asGeometry(plot)), feature(asGeometry(g))]));
      if (out) pieces.push(out);
    } catch { /* skip an unusable feature */ }
  }
  if (!pieces.length) return 0;
  if (pieces.length === 1) return geodesicAreaM2(pieces[0]) / HA;
  try {
    const u = turfUnion(featureCollection(pieces));
    return u ? geodesicAreaM2(u) / HA : 0;
  } catch {
    return pieces.reduce((s, f) => s + geodesicAreaM2(f) / HA, 0);
  }
}

/**
 * Strict variant of unionIntersectionAreaHa for limbs that must fail closed (legality): returns NaN when
 * any intersection or the union throws, instead of skipping a feature or falling back to an upper bound,
 * so a coverage figure is never overstated by a failed operation.
 */
export function unionIntersectionAreaHaStrict(plot, geometries) {
  const pieces = [];
  try {
    for (const g of geometries) {
      const out = turfIntersect(featureCollection([feature(asGeometry(plot)), feature(asGeometry(g))]));
      if (out) pieces.push(out);
    }
    if (!pieces.length) return 0;
    if (pieces.length === 1) return geodesicAreaM2(pieces[0]) / HA;
    const u = turfUnion(featureCollection(pieces));
    return u ? geodesicAreaM2(u) / HA : NaN;
  } catch {
    return NaN;
  }
}

/** True when two geometries share real area (touching edges do not count). */
export function polygonsIntersect(a, b) {
  const ga = asGeometry(a);
  const gb = asGeometry(b);
  if (!hasGeometry(ga) || !hasGeometry(gb)) return false;
  try {
    if (!booleanIntersects(feature(ga), feature(gb))) return false;
  } catch {
    return false;
  }
  return intersectionAreaHa(ga, gb) > MIN_OVERLAP_HA;
}

/** Fraction (0-1) of geometry `a`'s area that lies inside `b`. Exact geodesic. */
export function overlapRatio(a, b) {
  const area = polygonAreaHa(a);
  if (area === 0) return 0;
  return Math.min(1, intersectionAreaHa(a, b) / area);
}

const inBox = ([x, y], [minX, minY, maxX, maxY]) => x >= minX && x <= maxX && y >= minY && y <= maxY;

/** Every geometry check that does not need reference layers. Returns fired
 * findings [{ rule, inputs }] using the stable codes of reasons.js. */
export function inspectGeometry(geometry, limits = {}) {
  const oversize = checkGeometryCaps(geometry); // first: before any other read of the input
  if (oversize) return [oversize];
  const lim = { ...DEFAULT_LIMITS, ...limits };
  const found = [];
  const polys = polygonsOf(geometry);
  if (!polys || !hasGeometry(geometry)) return [{ rule: 'missing_geometry', inputs: { geometry: 'missing' } }];

  const rings = allRings(polys);
  const badRing = rings.find(r => !isValidRing(r));
  if (badRing) return [{ rule: 'invalid_geometry', inputs: { vertices: Array.isArray(badRing) ? badRing.length : 0 } }];

  const positions = rings.flat();
  if (positions.some(([x, y]) => Math.abs(y) > 90 || Math.abs(x) > 180)) {
    const swapped = positions.every(([x, y]) => Math.abs(x) <= 90 && Math.abs(y) <= 180 && inBox([y, x], INDONESIA_BBOX));
    return [swapped
      ? { rule: 'swapped_lat_lng', inputs: { example: positions[0] } }
      : { rule: 'coordinate_out_of_range', inputs: { example: positions[0] } }];
  }

  // Vertex hygiene, measured on the 6-decimal grid the hash uses.
  let duplicates = 0;
  let tooFew = null;
  for (const poly of polys) {
    for (const [i, ring] of poly.entries()) {
      const open = ring.slice(0, -1).map(([x, y]) => `${round6(x)},${round6(y)}`);
      const distinct = new Set(open).size;
      duplicates += open.length - distinct;
      if (distinct < lim.minDistinctVertices && !tooFew && i === 0) tooFew = { distinct };
    }
  }
  if (tooFew) return [{ rule: 'too_few_vertices', inputs: tooFew }];
  if (duplicates > 0) found.push({ rule: 'duplicate_vertices', inputs: { count: duplicates } });

  // Location plausibility.
  if (!positions.every(p => inBox(p, INDONESIA_BBOX))) {
    const swapped = positions.every(([x, y]) => inBox([y, x], INDONESIA_BBOX));
    found.push(swapped
      ? { rule: 'swapped_lat_lng', inputs: { example: positions[0] } }
      : { rule: 'outside_indonesia', inputs: { example: positions[0], bbox: INDONESIA_BBOX } });
  }

  // Topology on the canonical geometry (so cleaned duplicates don't trip kinks).
  const canonical = normalizeGeometry(geometry);
  try {
    const crossings = kinks(feature(canonical)).features.length;
    if (crossings > 0) found.push({ rule: 'self_intersection', inputs: { count: crossings } });
    else if (!booleanValid(feature(canonical))) found.push({ rule: 'invalid_polygon', inputs: {} });
  } catch {
    found.push({ rule: 'invalid_polygon', inputs: {} });
  }

  // Area bounds (geodesic).
  const measured = Math.round(polygonAreaHa(canonical) * 10000) / 10000;
  if (measured < lim.minAreaHa) found.push({ rule: 'area_too_small', inputs: { measured, min: lim.minAreaHa } });
  else if (measured > lim.maxAreaHa) found.push({ rule: 'area_too_large', inputs: { measured, max: lim.maxAreaHa } });

  return found;
}
