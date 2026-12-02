// Time the hostile geometry cases on the REAL Riau tiles (the reviewer's three cases plus a batch of 500).
// Usage: GEOTRACE_AGE_TILES_DIR=/path/to/riau_tiles nice -n 10 node eval/hostile-timing.mjs   (writes results/hostile-timing.json)
// Before the fix (measured on the previous commit, 924779d, same machine, scratch script not in the repo):
//   1e999 coordinates: killed after 150 s without finishing, null coordinate: 12.1 s, 11 km plot: 4.5 s.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { computeYieldCap } from '@geotrace/core';
import { loadAgeTiles } from '@paperb/oracle';

const layer = loadAgeTiles(process.env.GEOTRACE_AGE_TILES_DIR ?? null);
if (!layer.tileCount) { console.error('no tiles loaded', layer.integrity); process.exit(1); }
const sq = (x, y, d) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
const INF = JSON.parse('{"type":"Polygon","coordinates":[[[-1e999,-1e999],[1e999,-1e999],[1e999,1e999],[-1e999,1e999],[-1e999,-1e999]]]}');
const NULLC = { type: 'Polygon', coordinates: [[[101.5, 0.3], [101.5, null], [101.6, 0.4], [101.6, 0.3], [101.5, 0.3]]] };
const NULLPAIR = { type: 'Polygon', coordinates: [[[null, null], [null, null], [null, null], [null, null]]] };
const cases = {
  '1e999 coordinates': INF,
  'null coordinate': NULLC,
  'null pair coordinates': NULLPAIR,
  '11 km plot (0.1 deg)': sq(101.5, 0.3, 0.1),
  'plot under the pixel cap (0.07 deg, about 7 km)': sq(101.5, 0.3, 0.07),
};
const lookup = (plot, p) => layer.ageFor(plot.geometry, p);
const out = { perCase: {}, batch: null };
for (const [name, g] of Object.entries(cases)) {
  const t = performance.now();
  let res;
  try { res = computeYieldCap([{ plot_id: 'x', geometry: g }], { ageLookup: lookup }).unrated.map((u) => u.why).join(',') || 'rated'; } catch (e) { res = `THROWS ${e.message}`; }
  out.perCase[name] = { ms: Math.round(performance.now() - t), result: res };
  console.log(name.padEnd(50), `${out.perCase[name].ms} ms`, res);
}
const shapes = [INF, NULLC, NULLPAIR, sq(101.5, 0.3, 0.1)];
const plots = Array.from({ length: 500 }, (_, i) => ({ plot_id: `h${i}`, geometry: shapes[i % 4].coordinates[0].length && i % 4 === 3 ? sq(101.5 + (i % 9) * 0.0002, 0.3, 0.1) : shapes[i % 4] }));
const t0 = performance.now();
const r = computeYieldCap(plots, { ageLookup: lookup });
const ms = performance.now() - t0;
out.batch = { plots: 500, totalMs: Math.round(ms), perPlotMs: +(ms / 500).toFixed(2), unrated: r.unrated.length };
console.log('500 hostile plots', out.batch);
writeFileSync(fileURLToPath(new URL('../results/hostile-timing.json', import.meta.url)), JSON.stringify(out, null, 1));
