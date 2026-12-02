// JRC vs Hansen-proxy forest baseline comparison (plumbing only, labels are synthetic constructions).
// Runs the UNCHANGED engine (oracle layersFor + computeGeoVerdict, default thresholds minHa 0.1, fraction 0.05) over the
// 67 plot corpus and the SAME 1,500 random plots (results/eval/random-plots.geojson, not regenerated) against two layer dirs.
// Usage: node eval/jrc-compare.mjs <proxyLayerDir> <jrcLayerDir> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeGeoVerdict } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const [proxyDir, jrcDir, outPath] = process.argv.slice(2);
if (!proxyDir || !jrcDir || !outPath) throw new Error('usage: jrc-compare.mjs <proxyLayerDir> <jrcLayerDir> <out.json>');
const dir = (d) => (d.endsWith('/') ? d : `${d}/`);
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const random = JSON.parse(readFileSync(root('results/eval/random-plots.geojson'), 'utf8')).features;

function run(layers, set) {
  return set.map((f) => {
    const r = computeGeoVerdict({ plot_id: f.id, geometry: f.geometry }, layers.layersFor(f.geometry));
    return { id: f.id, category: f.properties?.category ?? null, expected: f.properties?.expected_status ?? null, status: r.status, rules: [...new Set(r.rules.map((x) => x.rule))].sort() };
  });
}
const tally = (rows, key = 'status') => rows.reduce((m, r) => ((m[r[key]] = (m[r[key]] || 0) + 1), m), {});
const ruleTally = (rows) => rows.reduce((m, r) => (r.rules.forEach((x) => (m[x] = (m[x] || 0) + 1)), m), {});
const out = { engineThresholds: { minHa: 0.1, fraction: 0.05 }, proxyDir, jrcDir, sets: {} };
for (const [label, set] of [['corpus67', corpus], ['random1500', random]]) {
  const lp = loadLayers(dir(proxyDir)); const a = run(lp, set);
  const lj = loadLayers(dir(jrcDir)); const b = run(lj, set);
  const flips = {};
  const flipped = [];
  a.forEach((x, i) => {
    const y = b[i];
    if (x.status !== y.status) { const k = `${x.status}->${y.status}`; flips[k] = (flips[k] || 0) + 1; flipped.push({ id: x.id, category: x.category, from: x.status, to: y.status, rulesFrom: x.rules, rulesTo: y.rules }); }
  });
  const baseHit = (rows) => rows.filter((r) => r.rules.includes('protected_area_intersection')).length;
  out.sets[label] = {
    n: set.length, layerCounts: { proxy: lp.counts, jrc: lj.counts },
    proxy: { verdicts: tally(a), rules: ruleTally(a) }, jrc: { verdicts: tally(b), rules: ruleTally(b) },
    changedCount: flipped.length, flipTable: flips, flipped,
    agreementWithConstructionLabel: label === 'corpus67' ? { proxy: a.filter((r) => r.status === r.expected).length, jrc: b.filter((r) => r.status === r.expected).length } : undefined,
    baselineOrProtectedHit: { proxy: baseHit(a), jrc: baseHit(b) },
  };
  console.log(label, 'proxy', JSON.stringify(tally(a)), 'jrc', JSON.stringify(tally(b)), 'flips', flipped.length);
  out.sets[label].perPlot = { proxy: a, jrc: b };
}
writeFileSync(outPath, JSON.stringify(out, null, 1));
