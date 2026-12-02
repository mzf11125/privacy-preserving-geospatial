import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { InvalidManifestError, GEOMETRY_CAPS } from '@geotrace/core';
import { createOracle } from '../src/oracle.js';

// oracle.attest must refuse oversized or hostile geometry at once: no stall, no signature, never a Pass.
const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const WALLET = '0x1111111111111111111111111111111111111111';
const X = 101.5, Y = 0.3;
const sq = (x, y, d) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const ring = (n, r = 0.01, cross = false) => {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (2 * Math.PI * (cross ? (i * 7919) % n : i)) / n; pts.push([X + r * Math.cos(a), Y + r * Math.sin(a)]); }
  pts.push(pts[0]);
  return pts;
};
const tiny = (i) => [[X + i * 1e-5, Y], [X + i * 1e-5 + 1e-6, Y], [X + i * 1e-5 + 1e-6, Y + 1e-6], [X + i * 1e-5, Y]];
const nest = (d) => { let a = [1, 2]; for (let i = 0; i < d; i++) a = [a]; return a; };
const loss = [{ type: 'Feature', properties: { name: 'L' }, geometry: sq(X - 0.05, Y - 0.05, 0.2) }];
let layerCalls = 0;
const fakeLayers = { layersFor: () => { layerCalls++; return { post2020Loss: loss, forestBaselines: [], protectedAreas: [] }; } };
const mk = (extra = {}) => createOracle({ chain, layers: fakeLayers, datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000, ...extra });
const manifest = (plots, extra = {}) => ({ escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1', plots, ...extra });
const plot = (geometry, i = 0) => ({ plot_id: `h${i}`, declaredAreaHa: 1, geometry });

const SHAPES = {
  '100,000 vertices': { type: 'Polygon', coordinates: [ring(100000)] },
  '20,000 vertices, self intersecting': { type: 'Polygon', coordinates: [ring(20000, 0.01, true)] },
  '5,000 holes': { type: 'Polygon', coordinates: [ring(8, 0.02), ...Array.from({ length: 5000 }, (_, i) => tiny(i))] },
  '5,000 parts': { type: 'MultiPolygon', coordinates: Array.from({ length: 5000 }, (_, i) => [sq(X + i * 1e-4, Y, 5e-5).coordinates[0]]) },
  '5,000 level nesting': { type: 'Polygon', coordinates: [[nest(5000), nest(5000), nest(5000), nest(5000)]] },
  '2 MB strings': { type: 'Polygon', coordinates: [[['1'.repeat(2e6), '2'], ['3', '4'], ['5', '6'], ['1'.repeat(2e6), '2']]] },
};

describe('oracle.attest refuses hostile geometry fast', () => {
  // Deep nesting and huge strings are caught by the raw manifest scan: the whole manifest is refused, no evaluation.
  const MANIFEST_LEVEL = new Set(['5,000 level nesting', '2 MB strings']);
  for (const name of MANIFEST_LEVEL) {
    it(`${name}: whole manifest refused by the raw scan in under 2 s, not signed, never touches the layers`, async () => {
      layerCalls = 0;
      const t = performance.now();
      const r = await mk().attest(manifest([plot(SHAPES[name])]));
      expect(performance.now() - t).toBeLessThan(2000);
      expect(r.signed).toBe(false);
      expect(r.refusal.reasons).toEqual(['manifest_too_large']);
      expect(layerCalls).toBe(0);
    });
  }
  for (const [name, g] of Object.entries(SHAPES).filter(([n]) => !MANIFEST_LEVEL.has(n))) {
    it(`${name}: refused in under 2 s, not signed, never touches the layers`, async () => {
      layerCalls = 0;
      const t = performance.now();
      const r = await mk().attest(manifest([plot(g)]));
      expect(performance.now() - t).toBeLessThan(2000);
      expect(r.signed).toBe(false);
      expect(r.geo.status).toBe('rejected');
      expect(r.geo.rules.map((x) => x.rule)).toContain('too_large');
      expect(layerCalls).toBe(0);
    });
  }

  it('the 500 plot hostile batch is refused in under 5 s', async () => {
    const shapes = Object.entries(SHAPES).filter(([n]) => !MANIFEST_LEVEL.has(n)).map(([, g]) => g);
    const t = performance.now();
    const r = await mk().attest(manifest(Array.from({ length: 500 }, (_, i) => plot(shapes[i % shapes.length], i))));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(r.signed).toBe(false);
    // 500 plots of 100,000 positions exceed the raw manifest node budget, so the whole manifest is refused before any evaluation.
    expect(r.refusal.reasons).toEqual(['manifest_too_large']);
  });

  it('500 plots of 11 km (above the plausible area) finish in under 5 s and are never a Pass', async () => {
    const t = performance.now();
    const r = await mk().attest(manifest(Array.from({ length: 500 }, (_, i) => plot(sq(X + i * 1e-4, Y, 0.1), i))));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(r.signed).toBe(false);
    expect(r.geo.status).not.toBe('compliant');
  });

  it('500 plots with an enormous bounding box never pay for the layer lookup and finish in under 5 s', async () => {
    layerCalls = 0;
    const huge = { type: 'Polygon', coordinates: [[[95, -10], [140, -10], [140, 6], [95, 6], [95, -10]]] };
    const t = performance.now();
    const r = await mk().attest(manifest(Array.from({ length: 500 }, (_, i) => plot(huge, i))));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(layerCalls).toBe(0);
    expect(r.signed).toBe(false);
    expect(r.geo.status).toBe('review');
  });

  it('the worst plot that passes the caps (self intersecting, at the vertex cap) is bounded and not a Pass', async () => {
    const t = performance.now();
    const r = await mk().attest(manifest([plot({ type: 'Polygon', coordinates: [ring(GEOMETRY_CAPS.maxVertices - 1, 0.01, true)] })]));
    expect(performance.now() - t).toBeLessThan(2000);
    expect(r.signed).toBe(false);
  });

  it('a manifest over the total position cap is refused outright', async () => {
    const per = GEOMETRY_CAPS.maxVertices - 1;
    const plots = Array.from({ length: 6 }, (_, i) => plot({ type: 'Polygon', coordinates: [ring(per, 0.01 + i * 1e-4)] }, i));
    await expect(mk().attest(manifest(plots))).rejects.toBeInstanceOf(InvalidManifestError);
  });

  it('a normal plot is unaffected by the caps', async () => {
    const r = await mk().attest(manifest([{ plot_id: 'ok', declaredAreaHa: 4.9, geometry: sq(101.2, 0.1, 0.002) }]));
    expect(r.signed).toBe(true);
  });
});

describe('manifest evaluation budget', () => {
  it('plots not reached inside the budget fail closed to review', async () => {
    let t = 0;
    const oracle = mk({ evaluationBudgetMs: 100, clock: () => (t += 60) });
    const r = await oracle.attest(manifest(Array.from({ length: 5 }, (_, i) => plot(sq(101.2 + i * 0.01, 0.1, 0.002), i))));
    const budget = r.geo.results.filter((x) => x.rules.some((q) => q.rule === 'evaluation_budget_exceeded'));
    expect(budget.length).toBeGreaterThan(0);
    expect(r.signed).toBe(false);
    expect(r.geo.status).not.toBe('compliant');
  });
});

describe('production limb stays bounded', () => {
  it('500 valid plots that all overlap each other, with deliveries, finish in under 5 s and are never signed', async () => {
    const plots = Array.from({ length: 500 }, (_, i) => plot(sq(X + i * 2e-5, Y, 0.0013), i));
    const deliveries = plots.map((p) => ({ plot_id: p.plot_id, ffbKg: 1 }));
    const t = performance.now();
    const r = await mk().attest(manifest(plots, { deliveries }));
    expect(performance.now() - t).toBeLessThan(5000);
    expect(r.signed).toBe(false);
  });
});
