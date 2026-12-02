// EVAL-B RQ1 helper: (1) generate a deterministic random plot set around the real loss/baseline/protected features,
// (2) run the engine (the oracle's own layersFor + computeGeoVerdict path) over corpus + random plots for a grid of thresholds.
// Output (default): results/eval/random-plots.geojson only with --regenerate-random,, results/eval/engine-verdicts.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeGeoVerdict } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';
const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
// Args: --corpus <path> --random <frozen plots path> --out <verdicts path> --regenerate-random (generates plots near the CURRENT layers, they move with the baseline)
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const REGEN = process.argv.includes('--regenerate-random');
const RANDOM_PATH = arg('--random', root('results/eval/random-plots.geojson'));
const OUT_PATH = arg('--out', root('results/eval/engine-verdicts.json'));
const corpus = JSON.parse(readFileSync(arg('--corpus', root('data/corpus/corpus.geojson')), 'utf8')).features;
const layers = loadLayers();
const rd = (f) => JSON.parse(readFileSync(root(`data/layers/${f}`), 'utf8')).features;
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rnd = mulberry32(20261201);
const gauss = () => Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());

// anchors: random vertices of loss (70 percent), protected (10), baseline (20) features
const lossV = rd('layer_loss.geojson').flatMap((f) => f.geometry.coordinates.flatMap((p) => p[0].filter((_, i) => i % 5 === 0)));
const protV = rd('layer_protected.geojson').flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flatMap((p) => p[0].filter((_, i) => i % 20 === 0)));
const baseV = rd('layer_forest_baseline.geojson').flatMap((f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flatMap((p) => p[0].filter((_, i) => i % 50 === 0)));
const pickFrom = (a) => a[Math.floor(rnd() * a.length)];
const N = 1500;
const plots = REGEN ? [] : JSON.parse(readFileSync(RANDOM_PATH, 'utf8')).features; // frozen benchmark plots unless --regenerate-random
for (let i = 0; i < (REGEN ? N : 0); i++) {
  const r = rnd();
  const a = r < 0.7 ? pickFrom(lossV) : r < 0.8 ? pickFrom(protV) : pickFrom(baseV);
  const jitter = 0.003; // about 330 m
  const cx = a[0] + gauss() * jitter, cy = a[1] + gauss() * jitter;
  const side = 0.0015 + rnd() * 0.014; // about 170 m to 1.7 km
  const n = 4 + Math.floor(rnd() * 6); // 4..9 vertices
  const rot = rnd() * Math.PI;
  const ring = [];
  for (let k = 0; k < n; k++) { const ang = rot + (2 * Math.PI * k) / n; const rr = (side / 2) * (n === 4 ? 1.414 : 0.75 + rnd() * 0.5); ring.push([+(cx + rr * Math.cos(ang)).toFixed(6), +(cy + rr * Math.sin(ang)).toFixed(6)]); }
  ring.push(ring[0]);
  plots.push({ type: 'Feature', id: `rand-${String(i).padStart(4, '0')}`, properties: { id: `rand-${i}` }, geometry: { type: 'Polygon', coordinates: [ring] } });
}
if (REGEN) writeFileSync(RANDOM_PATH, JSON.stringify({ type: 'FeatureCollection', note: 'seed 20261201, 1500 random polygons around real layer features, EVAL-B', features: plots }));

const GRID = { minHa: [0.01, 0.05, 0.1, 0.2, 0.5, 1.0], fraction: [0.01, 0.02, 0.05, 0.1, 0.2] };
function run(set, minHa, fraction) {
  return set.map((f) => {
    const g = f.geometry;
    const r = computeGeoVerdict({ plot_id: f.id, geometry: g }, layers.layersFor(g), { limits: { lossMinHa: minHa, lossFraction: fraction } });
    const loss = r.rules.find((x) => x.rule === 'high_risk_intersection' || x.rule === 'loss_minor_overlap');
    return { id: f.id, status: r.status, rules: [...new Set(r.rules.map((x) => x.rule))], overlapHa: loss?.inputs?.overlapHa ?? 0, plotHa: loss?.inputs?.plotHa ?? null };
  });
}
const out = { grid: GRID, corpus: {}, random: {} };
for (const mh of GRID.minHa) for (const fr of GRID.fraction) {
  const key = `${mh}|${fr}`;
  out.corpus[key] = run(corpus, mh, fr);
  out.random[key] = run(plots, mh, fr);
  process.stdout.write('.');
}
writeFileSync(OUT_PATH, JSON.stringify(out));
console.log('\ndone', Object.keys(out.corpus).length, 'threshold pairs');
