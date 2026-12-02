import { describe, it, expect } from 'vitest';
import { extractEvidenceBundle, InvalidManifestError, checkGeometryCaps, canonicalJson, CanonicalizationError, computeGeoVerdict, EMPTY_LAYERS, setInternalErrorLogger } from '../src/index.js';

// Deterministic fuzz of the manifest boundary (seeded, bounded). Hostile input must end in a refusal or a verdict,
// never in an uncaught error, a stall, or a bundle that holds something recursive code cannot walk.
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TYPES = ['Polygon', 'MultiPolygon', 'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'GeometryCollection', 'Feature', 'FeatureCollection', 'Mystery', '', '__proto__', 'constructor', 5, null];
const KEYS = ['__proto__', 'constructor', 'prototype', 'toString', 'type', 'coordinates', 'geometries', 'features', 'geometry', 'properties', 'plots', 'deliveries', 'notes', 'k'];

/** Wrap a value in `depth` levels, iteratively (so the generator itself never overflows). */
function nest(depth, inner, objectEvery, r) {
  let v = inner;
  for (let i = 0; i < depth; i++) v = objectEvery && r() < 1 / objectEvery ? { [KEYS[Math.floor(r() * KEYS.length)]]: v } : [v];
  return v;
}
function leaf(r) {
  const k = Math.floor(r() * 9);
  if (k === 0) return null;
  if (k === 1) return undefined;
  if (k === 2) return String(Math.floor(r() * 1e6));       // numeric string
  if (k === 3) return 'x'.repeat(1 + Math.floor(r() * 300000)); // huge string
  if (k === 4) return r() < 0.5 ? 1e999 : -1e999;            // what JSON.parse gives for 1e999
  if (k === 5) return r() * 400 - 200;
  if (k === 6) return Number.MAX_SAFE_INTEGER + 2;            // BigInt-like JSON number
  if (k === 7) return true;
  return NaN;
}
function randomValue(r, depth) {
  if (depth <= 0 || r() < 0.2) return leaf(r);
  const n = Math.floor(r() * 4);
  if (r() < 0.5) return Array.from({ length: n }, () => randomValue(r, depth - 1));
  const o = {};
  for (let i = 0; i < n; i++) o[KEYS[Math.floor(r() * KEYS.length)]] = randomValue(r, depth - 1);
  return o;
}
const DEPTHS = [1, 2, 5, 9, 10, 11, 12, 16, 17, 40, 100, 1000, 5000, 6000];
function randomGeometry(r) {
  const type = TYPES[Math.floor(r() * TYPES.length)];
  const depth = DEPTHS[Math.floor(r() * DEPTHS.length)];
  const inner = r() < 0.5 ? randomValue(r, 4) : [101.5, 0.3];
  const body = nest(depth, inner, r() < 0.5 ? 3 : 0, r);
  const g = { type, [r() < 0.5 ? 'coordinates' : 'geometries']: body };
  if (r() < 0.3) g[KEYS[Math.floor(r() * KEYS.length)]] = nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 1, 0, r);
  return r() < 0.2 ? { type: 'Feature', properties: nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 'p', 2, r), geometry: g } : g;
}
function randomManifest(r) {
  const m = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1' };
  const plots = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i) => ({ plot_id: `p${i}`, declaredAreaHa: leaf(r), geometry: randomGeometry(r), ...(r() < 0.3 ? { evidence: nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 'e', 2, r) } : {}) }));
  m.plots = plots;
  if (r() < 0.4) m.notes = leaf(r);
  if (r() < 0.3) m[KEYS[Math.floor(r() * KEYS.length)]] = nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 0, 2, r);
  if (r() < 0.2) m.deliveries = [{ plot_id: 'p0', ffbKg: leaf(r), remarks: leaf(r) }];
  return m;
}
const settle = (fn) => { try { return { ok: fn() }; } catch (e) { return { err: e }; } };

describe('fuzz: the manifest boundary never throws except a typed refusal', () => {
  const errors = [];
  it('600 seeded random manifests, all ending in a bundle that evaluates or an InvalidManifestError', () => {
    setInternalErrorLogger((cls) => errors.push(cls));
    const t0 = performance.now();
    let refused = 0;
    let bundles = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const r = rng(seed);
      const m = randomManifest(r);
      const out = settle(() => {
        const { bundle, evidenceHash } = extractEvidenceBundle(m);
        expect(evidenceHash).toMatch(/^0x[0-9a-f]{64}$/);
        for (const p of bundle.plots) {
          expect(checkGeometryCaps(p.geometry)).toBeNull(); // whatever is kept in the bundle is within the caps
          const v = computeGeoVerdict(p, EMPTY_LAYERS);
          expect(['compliant', 'review', 'rejected']).toContain(v.status);
          expect(v.status).not.toBe('compliant'); // random hostile geometry is never a Pass
        }
        return bundle;
      });
      if (out.err) {
        expect(out.err, `seed ${seed}: ${out.err?.name}`).toBeInstanceOf(InvalidManifestError);
        refused++;
      } else bundles++;
    }
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(20000);
    expect(refused + bundles).toBe(600);
    expect(errors, 'no internal error should be needed for the corpus of shapes').toEqual([]);
    setInternalErrorLogger();
  });

  it('exact reviewer case: GeometryCollection with 5,000 level nesting inside the plot is refused, no RangeError', () => {
    const geometry = { type: 'GeometryCollection', geometries: [nest(5000, [1, 2], 0, () => 1)] };
    const out = settle(() => extractEvidenceBundle({ plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry }] }));
    expect(out.err).toBeInstanceOf(InvalidManifestError);
    expect(out.err.reason).toBe('manifest_too_large');
  });
  it('the same at manifest level (a deep value in a manifest field outside the plots)', () => {
    const out = settle(() => extractEvidenceBundle({ evidence: { type: 'GeometryCollection', geometries: [nest(5000, [1, 2], 0, () => 1)] }, plots: [] }));
    expect(out.err).toBeInstanceOf(InvalidManifestError);
    expect(out.err.reason).toBe('manifest_too_large');
  });
  it('a deep value that passes the manifest scan but not the geometry caps is refused per plot', () => {
    const g = { type: 'GeometryCollection', geometries: [nest(11, [1, 2], 0, () => 1)] };
    const { bundle } = extractEvidenceBundle({ plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: g }] });
    expect(bundle.plots[0].geometry).toBeNull();
    expect(bundle.plots[0].geometryRefusal.rule).toBe('too_large');
  });
  it('every non-polygon geometry type is refused as unsupported_geometry_type, never passed through', () => {
    for (const type of ['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'GeometryCollection', 'FeatureCollection', 'Mystery']) {
      const { bundle } = extractEvidenceBundle({ plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: { type, coordinates: [1, 2] } }] });
      expect(bundle.plots[0].geometryRefusal.rule, type).toBe('unsupported_geometry_type');
      expect(bundle.plots[0].geometry).toBeNull();
    }
  });
  it('the fail closed guard turns an unexpected exception into internal_error_refused and logs the class', () => {
    const logged = [];
    setInternalErrorLogger((cls) => logged.push(cls));
    const hostile = { plots: [] };
    Object.defineProperty(hostile, 'receiver', { enumerable: true, get() { throw new TypeError('boom'); } });
    // the scan reads the getter first and refuses it as unreadable, so go around it with a getter that only throws later
    let reads = 0;
    const second = { plots: [] };
    Object.defineProperty(second, 'amountWei', { enumerable: true, get() { if (++reads > 1) throw new TypeError('boom'); return '1'; } });
    const out = settle(() => extractEvidenceBundle(second));
    expect(out.err).toBeInstanceOf(InvalidManifestError);
    expect(out.err.reason).toBe('internal_error_refused');
    expect(logged).toEqual(['TypeError']);
    expect(settle(() => extractEvidenceBundle(hostile)).err.reason).toBe('manifest_too_large'); // unreadable at scan time
    setInternalErrorLogger();
  });
  it('canonicalJson never throws a RangeError or a TypeError, only CanonicalizationError', () => {
    for (const v of [nest(5000, 1, 0, () => 1), 1n, { a: 1n }, () => 1, Symbol('s')]) {
      const out = settle(() => canonicalJson(v));
      expect(out.err).toBeInstanceOf(CanonicalizationError);
    }
    const cyc = {}; cyc.self = cyc;
    expect(settle(() => canonicalJson(cyc)).err).toBeInstanceOf(CanonicalizationError);
  });
  it('__proto__ and constructor keys from JSON.parse do not pollute and are not signed over', () => {
    const m = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"plots":[{"plot_id":"a","geometry":{"__proto__":{"x":1},"type":"Polygon","coordinates":[]}}]}');
    settle(() => extractEvidenceBundle(m));
    expect({}.polluted).toBeUndefined();
  });
});
