// Builds data/corpus/corpus.geojson deterministically from data/layers (seeded PRNG, no network).
// Fixed benchmark: do NOT rerun without --name-suffix, the placement depends on the layers.
// Rebuilt set: node scripts/build-corpus.mjs --name-suffix -jrc-rebuilt (seed 20261130)
// Run: node scripts/build-corpus.mjs    Output is byte-identical across runs on the same layers.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeGeoVerdict, intersectionAreaHa, polygonAreaHa, polygonsIntersect, LOSS_THRESHOLDS, RULESET_VERSION } from '@geotrace/core';
import { loadLayers, LAYER_DIR } from '@paperb/oracle';

const SEED = 20261130;
const arg = (n, d) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : d; };
const OUT = arg('--out-dir', fileURLToPath(new URL('../data/corpus/', import.meta.url))).replace(/\/?$/, '/');
const SUFFIX = arg('--name-suffix', ''); // e.g. -jrc-rebuilt writes corpus-jrc-rebuilt.geojson, the default overwrites the fixed benchmark
const rng = (() => { let s = SEED; return () => { s |= 0; s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; })();
const between = (a, b) => a + (b - a) * rng();
const r6 = (n) => Math.round(n * 1e6) / 1e6;
const sq = (lng, lat, d) => ({ type: 'Polygon', coordinates: [[[r6(lng), r6(lat)], [r6(lng + d), r6(lat)], [r6(lng + d), r6(lat + d)], [r6(lng), r6(lat + d)], [r6(lng), r6(lat)]]] });
const grow = (lng, lat, d, m) => sq(lng - m, lat - m, d + 2 * m);
const ring0 = (f) => (f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0]);
const polyHa = (f) => polygonAreaHa(f.geometry);

const L = loadLayers();
const loss = L.index.post2020Loss.map((e) => e.ft);
const baseline = L.index.forestBaselines.map((e) => e.ft);
const protectedAreas = L.index.protectedAreas.map((e) => e.ft);
const RIAU = [100.0, -1.2, 103.9, 2.6];
const hits = (g) => { const l = L.layersFor(g); return { loss: l.post2020Loss.filter((f) => polygonsIntersect(g, f.geometry)), base: l.forestBaselines.filter((f) => polygonsIntersect(g, f.geometry)), prot: l.protectedAreas.filter((f) => polygonsIntersect(g, f.geometry)) }; };
const nearFeature = (g, lng, lat, d, m) => { const l = L.layersFor(grow(lng, lat, d, m)); return l.post2020Loss.length + l.forestBaselines.length > 0; };

const items = [];
const add = (category, geometry, expected, extra) => { items.push({ category, geometry, expected, ...extra }); if (items.length % 6 === 0) process.stderr.write(`  ${items.length} items (${category})\n`); };

// 1. compliant: zero intersection with every layer, within ~3 km of a loss/baseline feature (land proxy).
{
  let n = 0, tries = 0;
  while (n < 12 && tries++ < 20000) {
    const lng = between(RIAU[0], RIAU[2]), lat = between(RIAU[1], RIAU[3]), d = between(0.001, 0.002);
    const g = sq(lng, lat, d);
    const h = hits(g);
    if (h.loss.length || h.base.length || h.prot.length) continue;
    if (!nearFeature(g, lng, lat, d, 0.03)) continue;
    add('compliant', g, { verdict: 'Pass', status: 'compliant', rules: [] }, { rule: 'construction: exact test finds zero intersection with loss, forest baseline and protected layers; valid square; within 0.03 deg of a layer feature (land proxy, no land-use ground truth)' });
    n++;
  }
}
// 2. non_compliant: fully inside a post-2020 loss polygon (>= 20 ha).
{
  const big = loss.filter((f) => polyHa(f) >= 20);
  let n = 0, tries = 0;
  while (n < 12 && tries++ < 20000) {
    const f = big[Math.floor(rng() * big.length)];
    const ring = ring0(f);
    const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
    const d = between(0.001, 0.0018);
    const lng = between(Math.min(...xs), Math.max(...xs) - d), lat = between(Math.min(...ys), Math.max(...ys) - d);
    const g = sq(lng, lat, d);
    const inter = intersectionAreaHa(g, f.geometry);
    if (inter < 0.99 * polygonAreaHa(g)) continue;
    add('non_compliant', g, { verdict: 'Fail', status: 'rejected', rules: ['high_risk_intersection'] }, { rule: 'construction: plot lies >= 99% inside one post-2020 loss polygon, so overlap is far above the material threshold', overlap_ha: r6(inter), overlap_pct: r6((inter / polygonAreaHa(g)) * 100), loss_year: f.properties?.year });
    n++;
  }
}
// 3. boundary_overlap: the plot reaches `depth` metres INTO a loss polygon across an axis-aligned edge. Expected label
// comes from the stated policy thresholds applied to the exact overlap (so both sides of the threshold are covered).
{
  const { minHa, fraction } = LOSS_THRESHOLDS;
  const want = { material: 8, minor: 8 }, got = { material: 0, minor: 0 };
  const big = loss.filter((f) => polyHa(f) >= 5);
  const M = 1 / 111000;
  let tries = 0;
  while ((got.material < want.material || got.minor < want.minor) && tries++ < 20000) {
    const f = big[Math.floor(rng() * big.length)];
    const ring = ring0(f);
    const i = Math.floor(rng() * (ring.length - 1));
    const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
    const vertical = Math.abs(x2 - x1) < 2e-5, horizontal = Math.abs(y2 - y1) < 2e-5;
    if (!vertical && !horizontal) continue;
    const d = between(0.001, 0.002), depth = between(1, 25) * M, sign = rng() < 0.5 ? -1 : 1;
    const lng = vertical ? (sign < 0 ? x1 - d + depth : x1 - depth) : (x1 + x2) / 2 - d / 2;
    const lat = horizontal ? (sign < 0 ? y1 - d + depth : y1 - depth) : (y1 + y2) / 2 - d / 2;
    const g = sq(lng, lat, d);
    const h = hits(g);
    if (h.base.length || h.prot.length || !h.loss.length) continue;
    const plotHa = polygonAreaHa(g);
    const sum = Math.min(plotHa, h.loss.reduce((s, x) => s + intersectionAreaHa(g, x.geometry), 0));
    const limit = Math.max(minHa, plotHa * fraction);
    const material = sum >= limit;
    const bucket = material ? 'material' : 'minor';
    if (got[bucket] >= want[bucket] || sum <= 0.0001) continue;
    add('boundary_overlap', g, material ? { verdict: 'Fail', status: 'rejected', rules: ['high_risk_intersection'] } : { verdict: 'Review', status: 'review', rules: ['loss_minor_overlap'] },
      { rule: `policy: overlap ${r6(sum)} ha is ${material ? '>=' : '<'} max(${minHa} ha, ${fraction * 100}% of plot = ${r6(plotHa * fraction)} ha)`, overlap_ha: r6(sum), overlap_pct: r6((sum / plotHa) * 100), near_threshold: Math.abs(sum - limit) / limit < 0.35 });
    got[bucket]++;
  }
}
// 4. adjacent_to_loss: the plot sits `gap` metres off an axis-aligned loss edge (outside it), so it intersects
// nothing. Verified: zero intersection with every layer, and a copy grown by 2x the gap does touch the loss polygon.
{
  const big = loss.filter((f) => polyHa(f) >= 5);
  const want = { 'gap<=15m': 6, 'gap<=40m': 6 }, got = { 'gap<=15m': 0, 'gap<=40m': 0 };
  const M = 1 / 111000; // degrees per metre (latitude; longitude differs by cos(lat) < 0.1% near the equator)
  let tries = 0;
  while ((got['gap<=15m'] < want['gap<=15m'] || got['gap<=40m'] < want['gap<=40m']) && tries++ < 20000) {
    const cls = got['gap<=15m'] < want['gap<=15m'] ? 'gap<=15m' : 'gap<=40m';
    const gapM = cls === 'gap<=15m' ? between(4, 15) : between(18, 40);
    const f = big[Math.floor(rng() * big.length)];
    const ring = ring0(f);
    const i = Math.floor(rng() * (ring.length - 1));
    const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
    const vertical = Math.abs(x2 - x1) < 2e-5, horizontal = Math.abs(y2 - y1) < 2e-5;
    if (!vertical && !horizontal) continue;
    const d = between(0.001, 0.002), gap = gapM * M, sign = rng() < 0.5 ? -1 : 1;
    const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
    const lng = vertical ? (sign < 0 ? x1 - gap - d : x1 + gap) : mx - d / 2;
    const lat = horizontal ? (sign < 0 ? y1 - gap - d : y1 + gap) : my - d / 2;
    const g = sq(lng, lat, d);
    const h = hits(g);
    if (h.loss.length || h.base.length || h.prot.length) continue;
    if (!polygonsIntersect(grow(lng, lat, d, gap * 2), f.geometry)) continue;
    add('adjacent_to_loss', g, { verdict: 'Pass', status: 'compliant', rules: [] }, { rule: `construction: edge placed ${gapM.toFixed(1)} m outside an axis-aligned loss edge; zero intersection with all layers; copy grown by 2x the gap touches the loss polygon`, gap_m: +gapM.toFixed(1), gap_class: cls });
    got[cls]++;
  }
}
// 5. invalid / self-intersecting: mutate compliant plots.
{
  const base = items.filter((i) => i.category === 'compliant').slice(0, 9).map((i) => i.geometry.coordinates[0]);
  const mk = (name, ring, expected, why) => add('invalid_geometry', { type: 'Polygon', coordinates: [ring] }, expected, { rule: `mutation of a compliant plot: ${why}`, mutation: name });
  const F = (rule) => ({ verdict: 'Fail', status: 'rejected', rules: [rule] });
  const [a, b, c, d] = [0, 1, 2, 3];
  const bow = (r) => [r[a], r[c], r[b], r[d], r[a]];
  mk('bowtie-1', bow(base[0]), F('self_intersection'), 'vertices 2 and 3 swapped so edges cross');
  mk('bowtie-2', bow(base[1]), F('self_intersection'), 'vertices 2 and 3 swapped so edges cross');
  const spike = (r) => [r[a], r[b], [r[b][0] + (r[c][0] - r[b][0]) / 2, r[a][1] - 0.001], r[c], r[d], r[a]];
  mk('bowtie-3-spike', [base[2][a], [base[2][c][0], base[2][a][1]], [base[2][a][0], base[2][c][1]], [base[2][c][0], base[2][c][1]], base[2][a]], F('self_intersection'), 'figure-8 ordering of the four corners');
  void spike;
  mk('unclosed-ring', base[3].slice(0, -1), F('invalid_geometry'), 'closing vertex removed');
  mk('two-distinct-vertices', [base[4][a], base[4][b], base[4][b], base[4][a], base[4][a]], F('too_few_vertices'), 'only 2 distinct vertices');
  mk('swapped-lat-lng', base[5].map(([x, y]) => [y, x]), F('swapped_lat_lng'), '[lat,lng] instead of [lng,lat]');
  mk('latitude-out-of-range', base[6].map(([x, y], i) => (i === 2 ? [x, 95] : [x, y])), F('coordinate_out_of_range'), 'one latitude set to 95');
  mk('outside-indonesia', base[7].map(([x, y]) => [x - 90, y]), F('outside_indonesia'), 'shifted 90 deg west (outside the Indonesia bbox)');
  const dup = [base[8][a], base[8][b], base[8][b], base[8][c], base[8][d], base[8][a]];
  mk('duplicate-vertex', dup, { verdict: 'Pass', status: 'compliant', rules: [] }, 'one duplicated vertex: core cleans it (info level only) so the verdict is unchanged');
}
// 6. protected / forest baseline (extra category: a Review rule outside the five requested ones).
{
  let n = 0, tries = 0;
  for (const [name, src] of [['protected', protectedAreas.filter((f) => polyHa(f) >= 50)], ['forest_baseline', baseline.filter((f) => polyHa(f) >= 50)]]) {
    n = 0; tries = 0;
    while (n < 3 && tries++ < 20000) {
      const f = src[Math.floor(rng() * src.length)];
      const ring = ring0(f);
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      const d = between(0.001, 0.0018);
      const g = sq(between(Math.min(...xs), Math.max(...xs) - d), between(Math.min(...ys), Math.max(...ys) - d), d);
      if (intersectionAreaHa(g, f.geometry) < 0.99 * polygonAreaHa(g)) continue;
      const h = hits(g);
      if (h.loss.length) continue;
      add('protected_or_baseline', g, { verdict: 'Review', status: 'review', rules: ['protected_area_intersection'] }, { rule: `construction: plot >= 99% inside a ${name} polygon and touches no loss polygon`, overlay: f.properties?.name?.slice(0, 60) });
      n++;
    }
  }
}

// Engine check (NOT ground truth: labels come from construction, the engine uses the same primitives).
const sha = (f) => createHash('sha256').update(readFileSync(LAYER_DIR + f)).digest('hex');
const features = items.map((it, i) => {
  const id = `${it.category}-${String(i).padStart(3, '0')}`;
  const res = computeGeoVerdict({ plot_id: id, geometry: it.geometry }, L.layersFor(it.geometry));
  const fired = [...new Set(res.rules.map((r) => r.rule))];
  return {
    feature: { type: 'Feature', id, properties: { id, category: it.category, expected_verdict: it.expected.verdict, expected_status: it.expected.status, expected_rules: it.expected.rules, label_rule: it.rule, vertices: it.geometry.coordinates[0].length - 1, ...Object.fromEntries(Object.entries(it).filter(([k]) => !['category', 'geometry', 'expected', 'rule'].includes(k))) }, geometry: it.geometry },
    engine: { id, status: res.status, rules: fired, agrees: res.status === it.expected.status && it.expected.rules.every((r) => fired.includes(r)) },
  };
});
mkdirSync(OUT, { recursive: true });
writeFileSync(OUT + `corpus${SUFFIX}.geojson`, JSON.stringify({ type: 'FeatureCollection', name: 'paper-b-corpus', features: features.map((f) => f.feature) }, null, 1) + '\n');
const byCat = {};
for (const { feature, engine } of features) { const c = (byCat[feature.properties.category] ??= { n: 0, agree: 0 }); c.n++; c.agree += engine.agrees ? 1 : 0; }
writeFileSync(OUT + `engine-check${SUFFIX}.json`, JSON.stringify({
  note: 'Labels are derived by construction from the layers and the stated thresholds. The engine uses the same geometry primitives, so agreement shows implementation consistency, NOT independent accuracy.',
  rulesetVersion: RULESET_VERSION, seed: SEED, lossThresholds: LOSS_THRESHOLDS, total: features.length, byCategory: byCat,
  disagreements: features.filter((f) => !f.engine.agrees).map((f) => ({ ...f.engine, expected: f.feature.properties.expected_rules, expectedStatus: f.feature.properties.expected_status })),
  layerSha256: { 'layer_loss.geojson': sha('layer_loss.geojson'), 'layer_forest_baseline.geojson': sha('layer_forest_baseline.geojson'), 'layer_protected.geojson': sha('layer_protected.geojson') },
}, null, 2) + '\n');
console.log(`corpus: ${features.length} plots`, byCat);
