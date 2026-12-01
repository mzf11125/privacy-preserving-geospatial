// RQ2 measurements: oracle round-trip latency and GIS time vs polygon count and vertex count.
// Run: node scripts/measure-latency.mjs [reps=15]      Output: results/latency.json
import os from 'node:os';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { privateKeyToAccount } from 'viem/accounts';
import { computeGeoVerdict } from '@geotrace/core';
import { createOracle, createOracleServer, loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const REPS = Number(process.argv[2] ?? 15);
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const compliant = corpus.filter((f) => f.properties.category === 'compliant');
const stats = (xs) => { const s = [...xs].sort((a, b) => a - b); const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, median_ms: +q(0.5).toFixed(2), p95_ms: +q(0.95).toFixed(2), min_ms: +s[0].toFixed(2), max_ms: +s.at(-1).toFixed(2) }; };
const time = async (fn) => { const t = performance.now(); await fn(); return performance.now() - t; };

const hardware = { cpu: os.cpus()[0].model, logicalCores: os.cpus().length, memGiB: +(os.totalmem() / 2 ** 30).toFixed(1), os: `${os.type()} ${os.release()}`, node: process.version };
const L = loadLayers();
const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const WALLET = '0x1111111111111111111111111111111111111111';
const oracle = createOracle({ chain, layers: L, datasetEpoch: 1, wallet: WALLET });

// Polygon with `v` vertices: regular v-gon with ~2.3 ha area around the centre of a compliant corpus plot.
const centre = (f) => { const r = f.geometry.coordinates[0]; return [(r[0][0] + r[2][0]) / 2, (r[0][1] + r[2][1]) / 2]; };
const ngon = (c, v, rDeg = 0.0009) => { const pts = Array.from({ length: v }, (_, i) => [+(c[0] + rDeg * Math.cos((2 * Math.PI * i) / v)).toFixed(6), +(c[1] + rDeg * Math.sin((2 * Math.PI * i) / v)).toFixed(6)]); return { type: 'Polygon', coordinates: [[...pts, pts[0]]] }; };
const manifestFor = (plots) => ({ escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1', plots });
const plotsN = (n) => Array.from({ length: n }, (_, i) => { const f = compliant[i % compliant.length]; return { plot_id: `P${i}`, geometry: f.geometry }; });

const out = { hardware, reps: REPS, layers: L.counts, notes: [
  'GIS time uses core computeGeoVerdict (turf) with the bbox/part prefilter in packages/oracle/src/layers.js (a stand-in for a spatial index), single Node thread, no TEE, no network.',
  'Round trip = HTTP POST over localhost loopback: manifest in, Layer 1 stub, GIS, EIP-712 sign, JSON out. No TEE, DON or WAN latency is included.',
  'Plot-count series cycles the 12 corpus compliant plots, so plots repeat beyond 12.',
] };

// 1. GIS time vs polygon count (4-vertex plots)
out.gisByPolygonCount = {};
for (const n of [1, 5, 10, 25, 50, 100]) {
  const plots = plotsN(n); const xs = [];
  for (let r = 0; r < REPS; r++) xs.push(await time(() => { for (const p of plots) computeGeoVerdict({ plot_id: p.plot_id, geometry: p.geometry }, L.layersFor(p.geometry)); }));
  out.gisByPolygonCount[n] = stats(xs);
  console.log('plots', n, out.gisByPolygonCount[n]);
}
// 2. GIS time vs vertex count (one plot)
out.gisByVertexCount = {};
const c0 = centre(compliant[0]);
for (const v of [4, 16, 64, 256, 1024, 4096]) {
  const g = ngon(c0, v); const xs = []; let status;
  for (let r = 0; r < Math.max(3, Math.floor(REPS / (v >= 1024 ? 3 : 1))); r++) xs.push(await time(() => { status = computeGeoVerdict({ plot_id: 'V', geometry: g }, L.layersFor(g)).status; }));
  out.gisByVertexCount[v] = { ...stats(xs), status };
  console.log('vertices', v, out.gisByVertexCount[v]);
}
// 3. naive full scan of every layer feature (no prefilter), one 4-vertex plot
{
  const full = L.fullLayers(); const g = compliant[0].geometry; const xs = [];
  for (let r = 0; r < 3; r++) xs.push(await time(() => computeGeoVerdict({ plot_id: 'F', geometry: g }, full)));
  out.gisNaiveFullScan = { ...stats(xs), features: L.counts, note: 'no spatial index: every feature tested' };
  console.log('full scan', out.gisNaiveFullScan);
}
// 4. oracle round trip over HTTP (signed Pass), by plot count
const server = createOracleServer(oracle);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${server.address().port}/attest`;
out.roundTripByPolygonCount = {};
for (const n of [1, 10, 50]) {
  const body = JSON.stringify(manifestFor(plotsN(n))); const xs = []; let signed;
  await fetch(url, { method: 'POST', body }); // warm-up
  for (let r = 0; r < REPS; r++) xs.push(await time(async () => { signed = (await (await fetch(url, { method: 'POST', body })).json()).signed; }));
  out.roundTripByPolygonCount[n] = { ...stats(xs), signed };
  console.log('round trip', n, out.roundTripByPolygonCount[n]);
}
{ // signing alone
  const geo = computeGeoVerdict({ plot_id: 'S', geometry: compliant[0].geometry }, L.layersFor(compliant[0].geometry));
  const xs = [];
  for (let r = 0; r < REPS; r++) xs.push(await time(async () => { await acct.signTypedData({ domain: { name: 'GeoTraceEUDRVerdict', version: '1', chainId: 31337, verifyingContract: WALLET }, types: { EUDRComplianceVerdict: [{ name: 'payloadHash', type: 'bytes32' }, { name: 'verdict', type: 'uint8' }, { name: 'rulesetVersion', type: 'bytes32' }, { name: 'datasetEpoch', type: 'uint64' }, { name: 'expiry', type: 'uint64' }] }, primaryType: 'EUDRComplianceVerdict', message: { payloadHash: `0x${'11'.repeat(32)}`, verdict: 0, rulesetVersion: `0x${'22'.repeat(32)}`, datasetEpoch: 1n, expiry: 2n } }); }));
  out.signOnly = stats(xs); void geo;
}
server.close();
mkdirSync(root('results'), { recursive: true });
writeFileSync(root('results/latency.json'), JSON.stringify(out, null, 2) + '\n');
console.log('wrote results/latency.json');
