// Legality limb plumbing run on the 67 plot corpus and the 1,500 random plots, against the REAL Greenpeace
// concession layer (Riau subset), the OSM protected layer, and the Natural Earth 1:10m Indonesia boundary.
// INDICATIVE PROXY, no accuracy claim: the concession layer is an incomplete compilation and there is no ground
// truth for legality here. Reports counts with supportedRegion enabled, without supportedRegion (raw bbox),
// and without the 14 coordinate-verified foreign Fail overlay plots (2 corpus, 12 random).
// Usage: nice -n 10 node eval/legality-corpus.mjs   (writes results/legality/legality-corpus.json)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeGeoVerdict, evaluateLegality } from '@geotrace/core';
import { loadLayers, oracleRulesetId } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const L = loadLayers();
if (!L.legality) throw new Error('concession layer file missing, run scripts/legality/extract_riau.py first');

const VERIFIED_FOREIGN_FAIL_IDS = new Set([
  'protected_or_baseline-061', 'protected_or_baseline-062',
  'rand-276', 'rand-367', 'rand-427', 'rand-511', 'rand-743', 'rand-830',
  'rand-956', 'rand-964', 'rand-1004', 'rand-1008', 'rand-1330', 'rand-1437',
]);

const sets = {
  corpus67: JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features.map((f) => ({ id: f.properties.id ?? f.id, category: f.properties.category, geometry: f.geometry })),
  random1500: JSON.parse(readFileSync(root('results/eval/random-plots.geojson'), 'utf8')).features.map((f) => ({ id: f.properties.id ?? f.id, category: 'random', geometry: f.geometry })),
};

const rank = { compliant: 0, review: 1, rejected: 2 };
const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };

function summarize(plots, useSupportedRegion) {
  const byRule = {}, byOutcome = {}, byCategoryRule = {}, combined = {}, spatialOnly = {}, flips = {};
  let signablePass = 0;
  for (const p of plots) {
    const near = L.layersFor(p.geometry);
    const geo = computeGeoVerdict({ plot_id: p.id, geometry: p.geometry }, near);
    const leg = evaluateLegality(
      { plot_id: p.id, geometry: p.geometry },
      { concessions: near.concessions, protectedAreas: near.protectedAreas, ...(useSupportedRegion ? { supportedRegion: near.supportedRegion } : {}) },
    );
    const status = leg.outcome === 'fail' ? 'rejected' : leg.outcome === 'review' && rank[geo.status] < 1 ? 'review' : geo.status;
    const final = rank[status] > rank[geo.status] ? status : geo.status;
    inc(byRule, leg.rule.rule); inc(byOutcome, leg.outcome); inc(spatialOnly, geo.status); inc(combined, final);
    inc(byCategoryRule, `${p.category}:${leg.rule.rule}`);
    if (final !== geo.status) inc(flips, `${geo.status}->${final}`);
    if (final === 'compliant') signablePass++;
  }
  return { plots: plots.length, legalityByRule: byRule, legalityByOutcome: byOutcome, spatialStatus: spatialOnly, combinedStatus: combined, statusChangesCausedByLegality: flips, signablePass, byCategoryRule };
}

const out = {
  layer: L.legality,
  rulesetId: oracleRulesetId({ layers: L, legality: L.legality }), // full id: YIELD + FOREST (JRC baseline) + LOSS (Hansen 2025) + LEGAL
  sets: {},
  setsWithoutSupportedRegion: {},
  setsExcludingVerifiedForeignFails: {},
};

for (const [name, plots] of Object.entries(sets)) {
  out.sets[name] = summarize(plots, true);
  out.setsWithoutSupportedRegion[name] = summarize(plots, false);
  out.setsExcludingVerifiedForeignFails[name] = summarize(plots.filter((p) => !VERIFIED_FOREIGN_FAIL_IDS.has(p.id)), false);
}

mkdirSync(root('results/legality'), { recursive: true });
writeFileSync(root('results/legality/legality-corpus.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
console.error('rssMB', Math.round(process.resourceUsage().maxRSS / 1024));
