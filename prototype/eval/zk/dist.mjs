// Distribution of covered-cell counts and refusal reasons for the v2 profile (4x4 tiles, 16 vertices). No hashing needed.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ringToFixed, placeWindow, countCells, signedArea2, WitnessError, MAX_VERTICES, PROTO_ROOT } from './lib.mjs';
const sets = { corpus: 'data/corpus/corpus.geojson', random: 'results/eval/random-plots.geojson' };
const out = {};
for (const [name, rel] of Object.entries(sets)) {
  const feats = JSON.parse(readFileSync(path.join(PROTO_ROOT, rel), 'utf8')).features;
  const counts = [], refused = {};
  for (const f of feats) {
    const verts = ringToFixed(f.geometry.coordinates[0]);
    try {
      if (verts.length > MAX_VERTICES) throw new WitnessError('too-many-vertices');
      const win = placeWindow(verts);
      if (signedArea2(verts) === 0n) throw new WitnessError('zero-area');
      const n = countCells(verts, win);
      if (n < 1) throw new WitnessError('no-cell-centre');
      counts.push(n);
    } catch (e) { if (e instanceof WitnessError) refused[e.code] = (refused[e.code] || 0) + 1; else throw e; }
  }
  counts.sort((a, b) => a - b);
  const q = (p) => counts[Math.min(counts.length - 1, Math.floor(p * counts.length))];
  out[name] = { plots: feats.length, fit: counts.length, refused, min: counts[0], q25: q(0.25), q50: q(0.5), q75: q(0.75), max: counts[counts.length - 1], counts };
  console.log(name, JSON.stringify({ ...out[name], counts: undefined }));
}
writeFileSync(path.join(path.dirname(new URL(import.meta.url).pathname), 'out/v2-cell-distribution.json'), JSON.stringify(out));
