// Production limb eval on the 67 plot corpus with SYNTHETIC claims (implementation consistency only,
// there is no field ground truth and the yield parameters are UNVERIFIED assumptions).
// Usage: nice -n 10 node eval/yield-corpus.mjs   (writes results/yield-corpus.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { extractEvidenceBundle, computeYieldCap, DEFAULT_YIELD_PARAMS } from '@geotrace/core';
import { createOracle, loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const layers = loadLayers();
const chain = { chainId: 31337, attestorAddress: '0x0', signTypedData: async () => '0x' };
const oracle = createOracle({ chain, layers, datasetEpoch: 1, wallet: '0x1111111111111111111111111111111111111111' });
const FACTORS = [0.5, 1.0, 1.01, 2.0];
const REFERENCE_YEAR = 2021; // dataset end year, NOT current year

const rows = [];
for (const f of corpus) {
  const plot = { plot_id: f.properties.id ?? f.id, geometry: f.geometry };
  let cap = null;
  try { cap = computeYieldCap([plot], { referenceYear: REFERENCE_YEAR, ageLookup: (p, params) => layers.ageFor(p.geometry, params) }); } catch {}
  const capKg = cap && Number.isFinite(cap.capKg) ? cap.capKg : null;
  const row = {
    id: plot.plot_id,
    category: f.properties.category,
    derivedAgeClass: cap?.perPlot?.[0]?.ageClass ?? null,
    unratedWhy: cap?.unrated?.[0]?.why ?? null,
    capKg,
    claims: {},
  };
  for (const k of FACTORS) {
    const m = { plots: [{ plot_id: plot.plot_id, geometry: f.geometry }], deliveries: [{ plot_id: plot.plot_id, ffbKg: (capKg ?? 0) * k }] };
    const { bundle } = extractEvidenceBundle(m);
    const geo = oracle.evaluate(bundle);
    row.claims[k] = { status: geo.status, rules: [...new Set(geo.rules.map((r) => r.rule))], productionFlag: geo.rules.some((r) => r.rule.startsWith('production_')) };
  }
  rows.push(row);
}
const summary = { corpusSize: rows.length, referenceYear: REFERENCE_YEAR, params: DEFAULT_YIELD_PARAMS, ageSource: layers.ageDataset, byFactor: {} };
for (const k of FACTORS) {
  const cells = rows.map((r) => r.claims[k]);
  summary.byFactor[k] = {
    productionFlagged: cells.filter((c) => c.productionFlag).length,
    overCapFlagged: cells.filter((c) => c.rules.includes('production_exceeds_cap')).length,
    unratedOrInvalidFlagged: cells.filter((c) => c.productionFlag && !c.rules.includes('production_exceeds_cap')).length,
    statusCounts: cells.reduce((a, c) => ({ ...a, [c.status]: (a[c.status] ?? 0) + 1 }), {}),
    signableCompliant: cells.filter((c) => c.status === 'compliant').length,
  };
}
summary.spatialOnlyCompliant = rows.filter((r) => r.category === 'compliant').length;
writeFileSync(root('results/yield-corpus.json'), JSON.stringify({ summary, rows }, null, 1));
console.log(JSON.stringify(summary, null, 1));
