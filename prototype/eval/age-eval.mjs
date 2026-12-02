// Evaluate Descals et al. 2024 planting-year lookup on the 67 Riau corpus plots and 1,500 seeded random plots.
// Usage: nice -n 10 node eval/age-eval.mjs   (writes results/age-eval.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { hasGeometry } from '@geotrace/core';
import { loadAgeTiles, DEFAULT_AGE_TILES_DIR } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const ageLayer = loadAgeTiles(DEFAULT_AGE_TILES_DIR);

// Seeded LCG for 1,500 deterministic ~2 ha plots across Riau (lon 100.0..103.8, lat -1.2..2.6)
let seed = 20261202;
const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const D = 0.0013; // ~144 m (~2.08 ha)
const randomPlots = Array.from({ length: 1500 }, (_, i) => {
  const lng = 100.0 + rnd() * (103.8 - D - 100.0);
  const lat = -1.2 + rnd() * (2.6 - D - -1.2);
  return {
    id: `rand-${String(i + 1).padStart(4, '0')}`,
    geometry: {
      type: 'Polygon',
      coordinates: [[[lng, lat], [lng + D, lat], [lng + D, lat + D], [lng, lat + D], [lng, lat]]],
    },
  };
});

function evaluateSet(items, referenceYear) {
  const ageClassCounts = { immature: 0, young: 0, prime: 0, old: 0 };
  const unratedReasons = {};
  let hasPalmPixel = 0;
  let rated = 0;
  let unrated = 0;

  for (const item of items) {
    if (!hasGeometry(item.geometry)) {
      unrated++;
      unratedReasons.no_geometry = (unratedReasons.no_geometry ?? 0) + 1;
      continue;
    }
    const res = ageLayer.ageFor(item.geometry, { referenceYear });
    if ((res.palmAreaHa ?? 0) > 0) hasPalmPixel++;
    if (res.ok) {
      rated++;
      ageClassCounts[res.ageClass] = (ageClassCounts[res.ageClass] ?? 0) + 1;
    } else {
      unrated++;
      const why = res.why ?? 'unknown';
      unratedReasons[why] = (unratedReasons[why] ?? 0) + 1;
    }
  }
  return { total: items.length, referenceYear, hasPalmPixel, rated, unrated, ageClassCounts, unratedReasons };
}

const out = {
  dataset: { ...ageLayer.datasetMeta, tileCount: ageLayer.tileCount },
  corpus_2021: evaluateSet(corpus.map((f) => ({ id: f.properties?.id ?? f.id, geometry: f.geometry })), 2021),
  random1500_2021: evaluateSet(randomPlots, 2021),
  corpus_2026: evaluateSet(corpus.map((f) => ({ id: f.properties?.id ?? f.id, geometry: f.geometry })), 2026),
  random1500_2026: evaluateSet(randomPlots, 2026),
};

writeFileSync(root('results/age-eval.json'), JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
