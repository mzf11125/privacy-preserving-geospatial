// ESTIMATE (not a measurement of a real system) of the gas to do polygon intersection natively on-chain.
// Method:
//  1. MEASURED: forge runs contracts/test/bench/NaivePolygonGas.t.sol, an all-pairs segment-crossing test,
//     for polygons of n and m vertices. We fit gas = a + c * n * m.
//  2. EXTRAPOLATED: for each corpus plot we count the vertices M of the loss/baseline/protected polygon PARTS that
//     the prefilter returns (the work a perfect spatial index would leave), and estimate gas = a + c * n * M.
//  3. STORAGE: storing the post-2020 loss layer on-chain at 4 vertices per 32-byte slot (int32 lng + int32 lat)
//     at 22,100 gas per fresh SSTORE. Counted from data/layers.
// Lower bound: ignores point-in-polygon containment, overlap AREA (needed for the tolerance rule), calldata,
// collinear cases, and any proof/merkle cost to supply the layer. Block gas limits are quoted as context only.
// Run: node scripts/estimate-onchain-gas.mjs   Output: results/onchain-gas-estimate.json
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const log = execFileSync('forge', ['test', '--match-contract', 'NaivePolygonGasTest', '-vv'], { cwd: root('contracts'), encoding: 'utf8' });
const pts = [...new Set([...log.matchAll(/NAIVE_GAS: (\d+),(\d+),(\d+)/g)].map((m) => m.slice(1).join(',')))].map((s) => s.split(',').map(Number));
// least squares gas = a + c * (n*m)
const xs = pts.map(([n, m]) => n * m), ys = pts.map(([, , g]) => g);
const mean = (v) => v.reduce((s, x) => s + x, 0) / v.length;
const mx = mean(xs), my = mean(ys);
const c = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
const a = my - c * mx;

const L = loadLayers();
const verts = (parts) => parts.reduce((s, p) => s + p.c.reduce((t, r) => t + r.length, 0), 0);
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const bb = (g) => { const r = g.coordinates[0]; const xsr = r.map((p) => p[0]), ysr = r.map((p) => p[1]); return [Math.min(...xsr), Math.min(...ysr), Math.max(...xsr), Math.max(...ysr)]; };
const ov = (p, q) => p[0] <= q[2] && p[2] >= q[0] && p[1] <= q[3] && p[3] >= q[1];
const rows = corpus.filter((f) => f.properties.vertices >= 3 && f.properties.category !== 'invalid_geometry').map((f) => {
  const box = bb(f.geometry);
  const M = ['post2020Loss', 'forestBaselines', 'protectedAreas'].reduce((s, k) => s + verts(L.index[k].filter((e) => ov(box, e.bb)).flatMap((e) => e.parts.filter((p) => ov(box, p.bb)))), 0);
  const Mloss = verts(L.index.post2020Loss.filter((e) => ov(box, e.bb)).flatMap((e) => e.parts.filter((p) => ov(box, p.bb))));
  const n = f.properties.vertices;
  return { id: f.properties.id, category: f.properties.category, n, M, Mloss, estGas: Math.round(a + c * n * M), estGasLossLayerOnly: Math.round(a + c * n * Mloss) };
});
const gasVals = rows.map((r) => r.estGas).sort((x, y) => x - y);
const q = (p) => gasVals[Math.min(gasVals.length - 1, Math.floor(p * gasVals.length))];
const lossVals = rows.map((r) => r.estGasLossLayerOnly).sort((x, y) => x - y);
const ql = (p) => lossVals[Math.min(lossVals.length - 1, Math.floor(p * lossVals.length))];
const lossVertices = verts(L.index.post2020Loss.flatMap((e) => e.parts));
const slots = Math.ceil(lossVertices / 4);
const out = {
  LABEL: 'ESTIMATE, lower bound, not a measured on-chain geospatial check',
  method: 'see header of scripts/estimate-onchain-gas.mjs',
  measuredMatrix: pts.map(([n, m, g]) => ({ n, m, gas: g })),
  fit: { a: Math.round(a), gasPerSegmentPair: +c.toFixed(1) },
  perPlot: { count: rows.length, medianGas: q(0.5), p95Gas: q(0.95), maxGas: gasVals.at(-1), lossLayerOnly: { medianGas: ql(0.5), p95Gas: ql(0.95), maxGas: lossVals.at(-1) }, note: 'all three layers use whole polygon PARTS (unclipped) that touch the plot bbox, which is what a bbox index would hand to an on-chain routine; lossLayerOnly counts the post-2020 loss layer alone', medianM: rows.map((r) => r.M).sort((x, y) => x - y)[Math.floor(rows.length / 2)] },
  rows,
  layerStorage: { lossVertices, slotsAt4VerticesPerWord: slots, gasAt22100PerSstore: slots * 22100, note: 'one-off cost to hold only the post-2020 loss layer; baseline and protected layers excluded; layer epochs would need re-storing' },
  context: { ecdsaCheckGasRef: 'see results/gas-*.json (isValidVerdictSignature estimate and settlement totals)', ethereumBlockGasLimitNote: 'ASSUMPTION: about 30,000,000 gas per L1 block; verify before citing' },
};
mkdirSync(root('results'), { recursive: true });
writeFileSync(root('results/onchain-gas-estimate.json'), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ fit: out.fit, perPlot: out.perPlot, layerStorage: out.layerStorage }, null, 1));
