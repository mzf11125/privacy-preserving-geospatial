// Counts, geodesic area (engine polygonAreaHa) and field completeness of the Riau concession subset.
// Usage: nice -n 10 node scripts/legality/profile-riau.mjs   (prints JSON, also saved to results/legality/riau-profile.json)
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { polygonAreaHa } from '@geotrace/core';
const fc = JSON.parse(readFileSync(new URL('../../data/layers/layer_concessions_riau.geojson', import.meta.url), 'utf8'));
const tally = (f) => fc.features.reduce((a, x) => { const k = f(x) ?? 'null'; a[k] = (a[k] ?? 0) + 1; return a; }, {});
const geoHa = (x) => polygonAreaHa(x.geometry);
let total = 0, hecTotal = 0; const byLegal = {}; const hecByLegal = {};
let multi = 0, holes = 0, emptyField = {};
for (const x of fc.features) {
  const a = geoHa(x); total += a; hecTotal += Number(x.properties.HECTARES) || 0;
  const k = x.properties.LEGAL_STAT || 'null'; byLegal[k] = (byLegal[k] ?? 0) + a;
  if (x.geometry.type === 'MultiPolygon') multi++;
  const polys = x.geometry.type === 'Polygon' ? [x.geometry.coordinates] : x.geometry.coordinates;
  if (polys.some((p) => p.length > 1)) holes++;
  for (const f of ['PO_COM', 'PO_GROUP', 'DISTRICT', 'SOURCES', 'HGU', 'IUP', 'LIC_PROCES']) if (!x.properties[f] || ['no data', 'No data', 'NO DATA', ''].includes(x.properties[f])) emptyField[f] = (emptyField[f] ?? 0) + 1;
}
const out = {
  features: fc.features.length, geometryTypes: tally((x) => x.geometry.type), multipartFeatures: multi, featuresWithHoles: holes,
  geodesicHaTotalSumOfFeatures: Math.round(total), hectaresFieldSum: Math.round(hecTotal),
  legalStatCount: tally((x) => x.properties.LEGAL_STAT), legalStatGeodesicHa: Object.fromEntries(Object.entries(byLegal).map(([k, v]) => [k, Math.round(v)])),
  districts: tally((x) => x.properties.DISTRICT), commodity: tally((x) => x.properties.commodity),
  noDataOrEmptyByField: emptyField,
  sampleSources: Object.entries(tally((x) => x.properties.SOURCES)).sort((a, b) => b[1] - a[1]).slice(0, 8),
};
mkdirSync(new URL('../../results/legality/', import.meta.url), { recursive: true });
writeFileSync(new URL('../../results/legality/riau-profile.json', import.meta.url), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
