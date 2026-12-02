import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { InvalidManifestError, setInternalErrorLogger } from '@geotrace/core';
import { createOracle } from '../src/oracle.js';

// Deterministic fuzz of oracle.attest (seeded, bounded). Hostile input is refused or judged, never thrown and never signed.
const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const WALLET = '0x1111111111111111111111111111111111111111';
let layerCalls = 0;
const layers = { layersFor: () => { layerCalls++; return { post2020Loss: [], forestBaselines: [], protectedAreas: [] }; } };
const mk = () => createOracle({ chain, layers, datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000 });

function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const TYPES = ['Polygon', 'MultiPolygon', 'Point', 'MultiPoint', 'LineString', 'MultiLineString', 'GeometryCollection', 'Feature', 'FeatureCollection', 'Mystery', '', '__proto__', 'constructor', 5, null];
const KEYS = ['__proto__', 'constructor', 'prototype', 'type', 'coordinates', 'geometries', 'features', 'geometry', 'properties', 'notes', 'k'];
const DEPTHS = [1, 2, 5, 9, 10, 11, 12, 16, 17, 40, 100, 1000, 5000, 6000];
function nest(depth, inner, objectEvery, r) {
  let v = inner;
  for (let i = 0; i < depth; i++) v = objectEvery && r() < 1 / objectEvery ? { [KEYS[Math.floor(r() * KEYS.length)]]: v } : [v];
  return v;
}
function leaf(r) {
  const k = Math.floor(r() * 9);
  return [null, undefined, String(Math.floor(r() * 1e6)), 'x'.repeat(1 + Math.floor(r() * 300000)), r() < 0.5 ? 1e999 : -1e999, r() * 400 - 200, Number.MAX_SAFE_INTEGER + 2, true, NaN][k];
}
function randomValue(r, depth) {
  if (depth <= 0 || r() < 0.2) return leaf(r);
  const n = Math.floor(r() * 4);
  if (r() < 0.5) return Array.from({ length: n }, () => randomValue(r, depth - 1));
  const o = {};
  for (let i = 0; i < n; i++) o[KEYS[Math.floor(r() * KEYS.length)]] = randomValue(r, depth - 1);
  return o;
}
function randomGeometry(r) {
  const g = { type: TYPES[Math.floor(r() * TYPES.length)], [r() < 0.5 ? 'coordinates' : 'geometries']: nest(DEPTHS[Math.floor(r() * DEPTHS.length)], r() < 0.5 ? randomValue(r, 4) : [101.5, 0.3], r() < 0.5 ? 3 : 0, r) };
  if (r() < 0.3) g[KEYS[Math.floor(r() * KEYS.length)]] = nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 1, 0, r);
  return r() < 0.2 ? { type: 'Feature', properties: nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 'p', 2, r), geometry: g } : g;
}
function randomManifest(r) {
  const m = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1' };
  m.plots = Array.from({ length: 1 + Math.floor(r() * 4) }, (_, i) => ({ plot_id: `p${i}`, declaredAreaHa: leaf(r), geometry: randomGeometry(r), ...(r() < 0.3 ? { evidence: nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 'e', 2, r) } : {}) }));
  if (r() < 0.4) m.notes = leaf(r);
  if (r() < 0.3) m[KEYS[Math.floor(r() * KEYS.length)]] = nest(DEPTHS[Math.floor(r() * DEPTHS.length)], 0, 2, r);
  if (r() < 0.2) m.deliveries = [{ plot_id: 'p0', ffbKg: leaf(r), remarks: leaf(r) }];
  return m;
}
/** attest must resolve. Only the documented InvalidManifestError validation contract (no `reason`) may reject. */
async function run(oracle, m) {
  try {
    return { r: await oracle.attest(m) };
  } catch (e) {
    expect(e, `unexpected ${e?.name}: ${String(e?.message).slice(0, 80)}`).toBeInstanceOf(InvalidManifestError);
    expect(e.reason).toBeUndefined();
    return { validation: e };
  }
}
const nestPlain = (d) => { let a = [1, 2]; for (let i = 0; i < d; i++) a = [a]; return a; };

describe('fuzz: oracle.attest never throws on hostile input and never signs it', () => {
  it('600 seeded random manifests within 20 s', async () => {
    const logged = [];
    setInternalErrorLogger((c) => logged.push(c));
    const oracle = mk();
    const t0 = performance.now();
    let signed = 0;
    for (let seed = 1; seed <= 600; seed++) {
      const out = await run(oracle, randomManifest(rng(seed)));
      if (out.r?.signed) signed++;
    }
    expect(performance.now() - t0).toBeLessThan(20000);
    expect(signed).toBe(0);
    expect(logged).toEqual([]);
    setInternalErrorLogger();
  });

  it('exact reviewer case: GeometryCollection with 5,000 level nesting inside the plot, and at manifest level', async () => {
    const oracle = mk();
    const gc = { type: 'GeometryCollection', geometries: [nestPlain(5000)] };
    const inPlot = await run(oracle, { plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: gc }] });
    const atTop = await run(oracle, { evidence: gc, plots: [] });
    const asFeature = await run(oracle, { plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: { type: 'Feature', properties: gc, geometry: null } }] });
    for (const o of [inPlot, atTop, asFeature]) {
      expect(o.r.signed).toBe(false);
      expect(o.r.refusal.reasons).toEqual(['manifest_too_large']);
    }
  });

  it('a shallow GeometryCollection or any non polygon type is a rejected plot with unsupported_geometry_type', async () => {
    const oracle = mk();
    for (const type of ['GeometryCollection', 'Point', 'LineString', 'FeatureCollection', 'MultiPoint']) {
      layerCalls = 0;
      const { r } = await run(oracle, { plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: { type, coordinates: [1, 2], geometries: [] } }] });
      expect(r.signed, type).toBe(false);
      expect(r.geo.status).toBe('rejected');
      expect(r.geo.rules.map((x) => x.rule)).toContain('unsupported_geometry_type');
      expect(layerCalls).toBe(0);
    }
  });

  it('an unexpected exception after the manifest was accepted is an infrastructure fault, not a refusal, and is logged with message and stack', async () => {
    const logged = [];
    setInternalErrorLogger((c, d) => logged.push({ c, d }));
    const boom = createOracle({ chain, layers, datasetEpoch: 1, wallet: WALLET, now: () => { throw new TypeError('clock broke'); } });
    const m = { plots: [{ plot_id: 'a', declaredAreaHa: 1, geometry: { type: 'Polygon', coordinates: [[[101.5, 0.3], [101.501, 0.3], [101.501, 0.301], [101.5, 0.3]]] } }] };
    await expect(boom.attest(m)).rejects.toMatchObject({ name: 'OracleInfrastructureError' });
    expect(logged).toHaveLength(1);
    expect(logged[0].c).toBe('TypeError');
    expect(logged[0].d.message).toBe('clock broke');
    expect(logged[0].d.stack).toContain('clock broke');
    setInternalErrorLogger();
  });

  it('JSON bodies parsed from text with __proto__ and constructor keys do not pollute and are not signed', async () => {
    const m = JSON.parse('{"__proto__":{"polluted":1},"constructor":{"prototype":{"polluted":1}},"plots":[{"plot_id":"a","geometry":{"__proto__":{"x":1},"type":"GeometryCollection","geometries":[]}}]}');
    const { r } = await run(mk(), m);
    expect(r.signed).toBe(false);
    expect({}.polluted).toBeUndefined();
  });
});
