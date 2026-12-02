// Legality limb plumbing run on the 67 plot corpus and the 1,500 random plots, against the REAL Greenpeace
// concession layer (Riau subset) and the OSM protected layer. INDICATIVE PROXY, no accuracy claim: the layer is an
// incomplete compilation and there is no ground truth for legality here. It shows how plots are routed, nothing more.
// Usage: nice -n 10 node eval/legality-corpus.mjs   (writes results/legality/legality-corpus.json)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeGeoVerdict, evaluateLegality, legalityRulesetId, yieldRulesetId } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const L = loadLayers();
if (!L.legality) throw new Error('concession layer file missing, run scripts/legality/extract_riau.py first');
const full = L.fullLayers();
const sets = {
  corpus67: JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features.map((f) => ({ id: f.properties.id ?? f.id, category: f.properties.category, geometry: f.geometry })),
  random1500: JSON.parse(readFileSync(root('results/eval/random-plots.geojson'), 'utf8')).features.map((f) => ({ id: f.properties.id ?? f.id, category: 'random', geometry: f.geometry })),
};
const rank = { compliant: 0, review: 1, rejected: 2 };
const out = { layer: L.legality, rulesetId: legalityRulesetId(yieldRulesetId(), L.legality), sets: {}, prefilterMismatches: [] };
for (const [name, plots] of Object.entries(sets)) {
  const byRule = {}, byOutcome = {}, byCategoryRule = {}, combined = {}, spatialOnly = {}, flips = {};
  let signablePass = 0;
  for (const p of plots) {
    const near = L.layersFor(p.geometry);
    const geo = computeGeoVerdict({ plot_id: p.id, geometry: p.geometry }, near);
    const leg = evaluateLegality({ plot_id: p.id, geometry: p.geometry }, { concessions: near.concessions, protectedAreas: near.protectedAreas });
    // verdict-preservation of the bbox prefilter, against the full layers
    const legFull = evaluateLegality({ plot_id: p.id, geometry: p.geometry }, { concessions: full.concessions, protectedAreas: full.protectedAreas });
    if (legFull.rule.rule !== leg.rule.rule) out.prefilterMismatches.push({ id: p.id, prefiltered: leg.rule.rule, full: legFull.rule.rule });
    const status = leg.outcome === 'fail' ? 'rejected' : leg.outcome === 'review' && rank[geo.status] < 1 ? 'review' : geo.status;
    const final = rank[status] > rank[geo.status] ? status : geo.status;
    const inc = (o, k) => { o[k] = (o[k] ?? 0) + 1; };
    inc(byRule, leg.rule.rule); inc(byOutcome, leg.outcome); inc(spatialOnly, geo.status); inc(combined, final);
    inc(byCategoryRule, `${p.category}:${leg.rule.rule}`);
    if (final !== geo.status) inc(flips, `${geo.status}->${final}`);
    if (final === 'compliant') signablePass++;
  }
  out.sets[name] = { plots: plots.length, legalityByRule: byRule, legalityByOutcome: byOutcome, spatialStatus: spatialOnly, combinedStatus: combined, statusChangesCausedByLegality: flips, signablePass, byCategoryRule };
}
mkdirSync(root('results/legality'), { recursive: true });
writeFileSync(root('results/legality/legality-corpus.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
console.error('rssMB', Math.round(process.resourceUsage().maxRSS / 1024));
