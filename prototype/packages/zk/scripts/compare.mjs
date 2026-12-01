// Compare vector engine verdict with the raster (circuit semantics) verdict on the corpus.
// Usage: node scripts/compare.mjs [out.json]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadContext, PROTO_ROOT, ringToFixed, placeWindow, countCells, signedArea2, WitnessError, rasterVerdict, vectorVerdict, loadLossFeatures, closeHash } from '../src/index.js';

const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
const loss = loadLossFeatures(path.join(PROTO_ROOT, 'data/layers/layer_loss.geojson'));
const ctx = await loadContext();
const rows = [];
for (const f of corpus.features) {
  const ring = f.geometry.coordinates[0];
  const row = { id: f.id, category: f.properties.category, expected: f.properties.expected_verdict };
  try {
    const verts = ringToFixed(ring);
    if (verts.length > 8) throw new WitnessError('too-many-vertices', `${verts.length} vertices`);
    const win = placeWindow(verts);
    if (signedArea2(verts) === 0n) throw new WitnessError('zero-area', 'net signed area is zero');
    if (countCells(verts, win) < 1) throw new WitnessError('no-cell-centre', 'covers no cell centre');
    row.raster = rasterVerdict(verts, win, ctx.tiles);
    row.vector = vectorVerdict(ring, loss);
    row.vector.verdict; // vector verdict is always computed, also for refused plots below
    row.agree = row.raster.verdict === row.vector.verdict;
  } catch (e) {
    if (!(e instanceof WitnessError)) { row.error = String(e.message).slice(0, 200); } else {
      row.refused = { code: e.code, message: e.message };
      try { row.vector = vectorVerdict(ring, loss); } catch (e2) { row.vectorError = String(e2.message).slice(0, 120); }
    }
  }
  rows.push(row);
}
const comp = rows.filter((r) => r.raster);
const summary = {
  plots: rows.length, comparable: comp.length, refused: rows.filter((r) => r.refused).length, errors: rows.filter((r) => r.error).length,
  agree: comp.filter((r) => r.agree).length, disagree: comp.filter((r) => !r.agree).map((r) => ({ id: r.id, raster: r.raster.verdict, vector: r.vector.verdict, lossCells: r.raster.lossCells, overlapHa: r.vector.overlapHa })),
};
console.log(JSON.stringify(summary, null, 2));
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ summary, rows }, null, 2) + '\n');
await closeHash();
