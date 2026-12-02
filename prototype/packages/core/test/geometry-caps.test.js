import { describe, it, expect } from 'vitest';
import {
  computeGeoVerdict, evaluateRules, inspectGeometry, checkGeometryCaps, GEOMETRY_CAPS, MAX_MANIFEST_VERTICES,
  extractEvidenceBundle, InvalidManifestError, reasonSeverity,
} from '../src/index.js';

// A DoS gate: oversized or hostile geometry is refused at once with `too_large`, never normalised, never signed.
const X = 101.5, Y = 0.3;
const sq = (x, y, d) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const ring = (n, r = 0.01, { cross = false, jitter = 0 } = {}) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * (cross ? (i * 7919) % n : i)) / n;
    pts.push([X + r * Math.cos(a) + jitter * (i % 3), Y + r * Math.sin(a) + jitter * (i % 5)]);
  }
  pts.push(pts[0]);
  return pts;
};
const tiny = (i) => [[X + i * 1e-5, Y], [X + i * 1e-5 + 1e-6, Y], [X + i * 1e-5 + 1e-6, Y + 1e-6], [X + i * 1e-5, Y]];
const nest = (depth) => { let a = [1, 2]; for (let i = 0; i < depth; i++) a = [a]; return a; };
const layers = { post2020Loss: [{ type: 'Feature', properties: { name: 'L' }, geometry: sq(X - 0.05, Y - 0.05, 0.2) }], forestBaselines: [], protectedAreas: [] };
const timed = (fn) => { const t = performance.now(); const out = fn(); return { out, ms: performance.now() - t }; };

const HOSTILE = {
  'vertices over the cap': { type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices + 1)] },
  '100,000 vertices': { type: 'Polygon', coordinates: [ring(100000)] },
  '20,000 vertices that also self intersect': { type: 'Polygon', coordinates: [ring(20000, 0.01, { cross: true })] },
  '20,000 near duplicate vertices': { type: 'Polygon', coordinates: [ring(20000, 0.01, { jitter: 1e-9 })] },
  'one outer ring and 5,000 holes': { type: 'Polygon', coordinates: [ring(8, 0.02), ...Array.from({ length: 5000 }, (_, i) => tiny(i))] },
  'more rings than the cap': { type: 'Polygon', coordinates: [ring(8, 0.02), ...Array.from({ length: GEOMETRY_CAPS.maxRings }, (_, i) => tiny(i))] },
  '5,000 MultiPolygon parts': { type: 'MultiPolygon', coordinates: Array.from({ length: 5000 }, (_, i) => [sq(X + i * 1e-4, Y, 5e-5).coordinates[0]]) },
  '100,000 degenerate parts': { type: 'MultiPolygon', coordinates: Array.from({ length: 100000 }, () => [[[X, Y], [X, Y], [X, Y], [X, Y]]]) },
  '5,000 level nested coordinate arrays': { type: 'Polygon', coordinates: [[nest(5000), nest(5000), nest(5000), nest(5000)]] },
  '5,000 level nested object under an extra key': { type: 'Polygon', coordinates: sq(X, Y, 0.001).coordinates, extra: (() => { let o = {}; for (let i = 0; i < 5000; i++) o = { o }; return o; })() },
  '2 MB coordinate strings': { type: 'Polygon', coordinates: [[['1'.repeat(2e6), '2'], ['3', '4'], ['5', '6'], ['1'.repeat(2e6), '2']]] },
  'a getter that throws': { type: 'Polygon', get coordinates() { throw new Error('boom'); } },
};

describe('checkGeometryCaps', () => {
  it('passes a normal plot and the worst allowed plot', () => {
    expect(checkGeometryCaps(sq(X, Y, 0.0013))).toBeNull();
    expect(checkGeometryCaps({ type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices - 1)] })).toBeNull();
  });
  it('is not a verdict by itself for a missing geometry', () => {
    for (const g of [null, undefined]) expect(checkGeometryCaps(g)).toBeNull();
  });
  it('refuses every unsupported geometry type with unsupported_geometry_type', () => {
    for (const g of ['x', 5, true, { type: 'Point', coordinates: [1, 2] }, { type: 'GeometryCollection', geometries: [] }, { type: 'FeatureCollection', features: [] }, { type: 'Mystery' }, {}, [1, 2]]) {
      expect(checkGeometryCaps(g)?.rule).toBe('unsupported_geometry_type');
    }
  });
  for (const [name, g] of Object.entries(HOSTILE)) {
    it(`refuses ${name} fast and never throws`, () => {
      const { out, ms } = timed(() => checkGeometryCaps(g));
      expect(out?.rule).toBe('too_large');
      expect(ms).toBeLessThan(250);
    });
  }
});

describe('too_large is blocking and can never be a Pass', () => {
  it('is a fail reason', () => { expect(reasonSeverity('too_large')).toBe('fail'); });
  for (const [name, g] of Object.entries(HOSTILE)) {
    it(`${name}: rejected in under 2 s, only too_large fires, no overlay runs`, () => {
      const { out, ms } = timed(() => computeGeoVerdict({ plot_id: 'h', area: 1, geometry: g }, layers));
      expect(ms).toBeLessThan(2000);
      expect(out.status).toBe('rejected');
      expect(out.rules.map((r) => r.rule)).toEqual(['too_large']);
    });
  }
  it('inspectGeometry alone refuses before normalising', () => {
    expect(timed(() => inspectGeometry(HOSTILE['100,000 vertices'])).ms).toBeLessThan(250);
  });
});

describe('the worst input that passes the caps still finishes in bounded time', () => {
  const worst = {
    'clean polygon at the vertex cap': { type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices - 1)] },
    'self intersecting polygon at the vertex cap': { type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices - 1, 0.01, { cross: true })] },
    'near duplicates at the vertex cap': { type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices - 1, 0.01, { jitter: 1e-9 })] },
    'ring and hole count at the cap': { type: 'Polygon', coordinates: [ring(8, 0.02), ...Array.from({ length: GEOMETRY_CAPS.maxRings - 1 }, (_, i) => tiny(i))] },
    'part count at the cap': { type: 'MultiPolygon', coordinates: Array.from({ length: GEOMETRY_CAPS.maxParts }, (_, i) => [sq(X + i * 1e-3, Y, 5e-4).coordinates[0]]) },
  };
  for (const [name, g] of Object.entries(worst)) {
    it(`${name}: under 2 s`, () => {
      expect(checkGeometryCaps(g)).toBeNull();
      const { ms } = timed(() => computeGeoVerdict({ plot_id: 'w', area: 1, geometry: g }, layers));
      expect(ms).toBeLessThan(2000);
    });
  }
});

describe('a plot above the plausible area is not screened against the layers', () => {
  it('area_too_large is blocking, so an 11 km plot never runs the overlay and stays Review', () => {
    const r = evaluateRules({ plot_id: 'big', area: 1, geometry: sq(X, Y, 0.1) }, layers);
    expect(r.map((x) => x.rule)).toEqual(['area_too_large']);
    expect(computeGeoVerdict({ plot_id: 'big', area: 1, geometry: sq(X, Y, 0.1) }, layers).status).toBe('review');
  });
  it('500 of them finish in under 5 s', () => {
    const { ms } = timed(() => { for (let i = 0; i < 500; i++) computeGeoVerdict({ plot_id: `b${i}`, area: 1, geometry: sq(X + i * 1e-4, Y, 0.1) }, layers); });
    expect(ms).toBeLessThan(5000);
  });
});

describe('500 hostile plots in one batch', () => {
  it('finish in under 5 s and none passes', () => {
    const shapes = Object.values(HOSTILE);
    const { out, ms } = timed(() => Array.from({ length: 500 }, (_, i) => computeGeoVerdict({ plot_id: `h${i}`, area: 1, geometry: shapes[i % shapes.length] }, layers)));
    expect(ms).toBeLessThan(5000);
    expect(out.every((v) => v.status === 'rejected')).toBe(true);
  });
});

describe('extractEvidenceBundle (Layer 1) carries an oversized plot as a refusal, never as geometry', () => {
  const base = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1' };
  it('refuses the whole manifest, without recursing, when a plot nests 5,000 levels', () => {
    const { ms, out } = timed(() => { try { return extractEvidenceBundle({ ...base, plots: [{ plot_id: 'n', geometry: HOSTILE['5,000 level nested coordinate arrays'] }] }); } catch (e) { return e; } });
    expect(ms).toBeLessThan(500);
    expect(out).toBeInstanceOf(InvalidManifestError);
    expect(out.reason).toBe('manifest_too_large');
  });
  it('does not recurse into a nesting that passes the manifest scan but not the geometry caps, and does not hash it', () => {
    const deep = (d) => { let a = [1, 2]; for (let i = 0; i < d; i++) a = [a]; return a; };
    const { ms, out } = timed(() => extractEvidenceBundle({ ...base, plots: [{ plot_id: 'n', geometry: { type: 'Polygon', coordinates: [[deep(9)]] } }] }));
    expect(ms).toBeLessThan(500);
    expect(out.bundle.plots[0].geometry).toBeNull();
    expect(out.bundle.plots[0].geometryRefusal.rule).toBe('too_large');
    expect(computeGeoVerdict(out.bundle.plots[0], layers).rules.map((r) => r.rule)).toEqual(['too_large']);
  });
  it('keeps a normal plot unchanged', () => {
    const g = sq(X, Y, 0.001);
    const { bundle } = extractEvidenceBundle({ ...base, plots: [{ plot_id: 'ok', geometry: g }] });
    expect(bundle.plots[0].geometry).toEqual(g);
    expect(bundle.plots[0].geometryRefusal).toBeUndefined();
  });
  it('refuses a manifest whose total positions exceed the manifest cap', () => {
    const per = GEOMETRY_CAPS.maxVertices - 1;
    const plots = Array.from({ length: Math.ceil(MAX_MANIFEST_VERTICES / per) + 1 }, (_, i) => ({ plot_id: `p${i}`, geometry: { type: 'Polygon', coordinates: [ring(per, 0.01 + i * 1e-4)] } }));
    expect(() => extractEvidenceBundle({ ...base, plots })).toThrow(InvalidManifestError);
  });
});
