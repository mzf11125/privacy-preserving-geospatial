// For every comparable corpus plot: circuit accepts (proves and verifies) iff raster verdict is no-loss.
// Usage: CKT=<circuit dir> node scripts/crosscheck.mjs [out.json]
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadContext, PROTO_ROOT, buildWitness, toProverToml, prove, verify, rasterVerdict, vectorVerdict, loadLossFeatures, WitnessError, closeHash, DEFAULT_CIRCUIT_DIR } from '../src/index.js';

const circuitDir = process.env.CKT || DEFAULT_CIRCUIT_DIR;
const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
const loss = loadLossFeatures(path.join(PROTO_ROOT, 'data/layers/layer_loss.geojson'));
const ctx = await loadContext();
const rows = [];
for (const f of corpus.features) {
  const ring = f.geometry.coordinates[0];
  const row = { id: f.id, category: f.properties.category };
  try {
    const w = await buildWitness(ring, ctx);
    row.raster = rasterVerdict(w.private.vertices, w.window, ctx.tiles).verdict;
    row.vector = vectorVerdict(ring, loss).verdict;
    const res = prove({ proverToml: toProverToml(w), circuitDir, workDir: mkdtempSync(path.join(os.tmpdir(), 'zk-')) });
    row.circuit = res.ok && verify({ proofDir: res.proofDir }).ok ? 'no-loss' : 'rejected';
    row.timings = res.timings;
    row.consistent = (row.circuit === 'no-loss') === (row.raster === 'no-loss');
  } catch (e) {
    if (e instanceof WitnessError) row.refused = e.code; else row.error = String(e.message).slice(0, 200);
  }
  rows.push(row);
}
const run = rows.filter((r) => r.circuit);
const med = (k) => { const a = run.filter((r) => r.timings?.[k]).map((r) => r.timings[k]).sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
const summary = {
  circuitDir, plots: rows.length, refused: rows.filter((r) => r.refused).length, run: run.length,
  circuitAccepted: run.filter((r) => r.circuit === 'no-loss').length, circuitRejected: run.filter((r) => r.circuit === 'rejected').length,
  consistentWithRaster: run.filter((r) => r.consistent).length,
  inconsistent: run.filter((r) => !r.consistent).map((r) => r.id),
  medianMs: { nargoExecute: med('nargoExecuteMs'), writeVk: med('writeVkMs'), prove: med('proveMs') },
};
console.log(JSON.stringify(summary, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 2) + '\n');
await closeHash();
