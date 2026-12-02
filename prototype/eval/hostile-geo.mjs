// Hostile geometry timing against oracle.attest (the whole path: layersFor, inspectGeometry, overlays, production cap).
// One case per process so a stall can be killed from outside:
//   GEOTRACE_AGE_TILES_DIR=/home/zidan/Documents/Github/_raw-data/downloads/descals-yop/riau_tiles nice -n 10 timeout 30 node eval/hostile-geo.mjs <case>
//   node eval/hostile-geo.mjs --list
// Set GEOTRACE_AGE_TILES_DIR to the 25 Riau Descals tiles so the age layer verifies and runs (otherwise it fails closed with tiles_dir_not_configured).
// The 500 plot batches are cases named batch500_*. Shapes sit in Riau, near the reference layers.
import { privateKeyToAccount } from 'viem/accounts';
import { createOracle, loadLayers } from '@paperb/oracle';

const X = 101.5, Y = 0.3;
const sq = (x, y, d) => ({ type: 'Polygon', coordinates: [[[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]] });
/** n-vertex ring around (X,Y). `cross` visits the points in a scrambled order so the edges cross a lot
 * (a real self-intersecting polygon, the worst case for the O(n^2) kinks check). `jitter` makes near duplicates. */
const ring = (n, r = 0.01, { cross = false, jitter = 0 } = {}) => {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const k = cross ? (i * 7919) % n : i;
    const a = (2 * Math.PI * k) / n;
    pts.push([X + r * Math.cos(a) + jitter * (i % 3), Y + r * Math.sin(a) + jitter * (i % 5)]);
  }
  pts.push(pts[0]);
  return pts;
};
const nest = (depth) => { let a = [1, 2]; for (let i = 0; i < depth; i++) a = [a]; return a; };
const nestGeomCol = (depth) => { let g = sq(X, Y, 0.0013); for (let i = 0; i < depth; i++) g = { type: 'GeometryCollection', geometries: [g] }; return g; };
const tiny = (i) => [[X + i * 1e-5, Y], [X + i * 1e-5 + 1e-6, Y], [X + i * 1e-5 + 1e-6, Y + 1e-6], [X + i * 1e-5, Y]];
export const CASES = {
  v100k: () => ({ type: 'Polygon', coordinates: [ring(100000)] }),
  v20k_selfx: () => ({ type: 'Polygon', coordinates: [ring(20000, 0.01, { cross: true })] }),
  v5k_selfx: () => ({ type: 'Polygon', coordinates: [ring(5000, 0.01, { cross: true })] }),
  v5k_clean: () => ({ type: 'Polygon', coordinates: [ring(5000)] }),
  v20k_neardup: () => ({ type: 'Polygon', coordinates: [ring(20000, 0.01, { jitter: 1e-9 })] }),
  rings_5000_holes: () => ({ type: 'Polygon', coordinates: [ring(8, 0.02), ...Array.from({ length: 5000 }, (_, i) => tiny(i))] }),
  parts_5000: () => ({ type: 'MultiPolygon', coordinates: Array.from({ length: 5000 }, (_, i) => [sq(X + i * 1e-4, Y, 5e-5).coordinates[0]]) }),
  parts_100000_degenerate: () => ({ type: 'MultiPolygon', coordinates: Array.from({ length: 100000 }, () => [[[X, Y], [X, Y], [X, Y], [X, Y]]]) }),
  nested_arrays_5000: () => ({ type: 'Polygon', coordinates: [[nest(5000), nest(5000), nest(5000), nest(5000)]] }),
  geomcol_nested_5000: () => nestGeomCol(5000),
  long_strings: () => ({ type: 'Polygon', coordinates: [[['1'.repeat(2e6), '2'], ['3', '4'], ['5', '6'], ['1'.repeat(2e6), '2']]] }),
  bbox_enormous: () => ({ type: 'Polygon', coordinates: [[[95, -10], [140, -10], [140, 6], [95, 6], [95, -10]]] }),
  plot_11km: () => sq(X, Y, 0.1),
  ok_2ha: () => sq(X, Y, 0.0013),
};
const batch = (g, n = 500) => Array.from({ length: n }, (_, i) => ({ plot_id: `h${i}`, declaredAreaHa: 1, geometry: typeof g === 'function' ? g(i) : g }));
export const BATCHES = {
  batch500_11km: () => batch((i) => sq(X + (i % 9) * 2e-4, Y, 0.1)),
  batch500_v100k: () => batch(CASES.v100k()),
  batch500_v5k_selfx: () => batch(CASES.v5k_selfx()),
  batch500_bbox_enormous: () => batch(CASES.bbox_enormous()),
  // production limb: 500 valid 2 ha plots that all overlap each other (pairwise overlap test), and 500 disjoint plots, both with deliveries
  batch500_overlap_deliveries: () => batch((i) => sq(X + i * 2e-5, Y, 0.0013)),
  batch500_disjoint_deliveries: () => batch((i) => sq(X + (i % 25) * 0.002, Y + Math.floor(i / 25) * 0.002, 0.0013)),
  batch500_mixed: () => { const shapes = [CASES.v100k, CASES.v20k_selfx, CASES.plot_11km, CASES.bbox_enormous, CASES.ok_2ha].map((f) => f()); return batch((i) => shapes[i % 5]); },
};

if (process.argv[1].endsWith('hostile-geo.mjs')) {
  const name = process.argv[2];
  if (name === '--list') { console.log([...Object.keys(CASES), ...Object.keys(BATCHES)].join('\n')); process.exit(0); }
  const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
  const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
  const layers = loadLayers();
  const oracle = createOracle({ chain, layers, datasetEpoch: 1, wallet: '0x1111111111111111111111111111111111111111', now: () => 1_700_000_000_000 });
  const plots = BATCHES[name] ? BATCHES[name]() : batch(CASES[name](), 1);
  const deliveries = name?.endsWith('_deliveries') ? plots.map((p) => ({ plot_id: p.plot_id, ffbKg: 1 })) : undefined;
  const manifest = { escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1', plots, ...(deliveries ? { deliveries } : {}) };
  const t = performance.now();
  const r = await oracle.attest(manifest);
  const ms = Math.round(performance.now() - t);
  const status = r.geo ? r.geo.status : (r.refusal?.verdict ?? 'Refused');
  const reasons = r.geo
    ? [...new Set(r.geo.rules.map((x) => x.rule))].slice(0, 8)
    : (r.refusal?.reasons ?? ['refused']);
  console.log(JSON.stringify({ case: name, ms, signed: r.signed, status, reasons, rssMB: Math.round(process.memoryUsage().rss / 1e6) }));
}
