// Pick a compliant random plot that fits the v2 window with the most vertices, write the circuit's Prover.toml sample.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadContext, buildWitness, toProverToml, rasterVerdict, WitnessError, PROTO_ROOT, closeHash } from './lib.mjs';
const ctx = await loadContext();
ctx.binding = BigInt('0x0e4bfa1109f07b4ee20d8b3625a25855990a52176adaa3cd657f729d0509be33'); // binding of the contract test wallet, unchanged from v1
ctx.salt = 123456789n;
const feats = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'results/eval/random-plots.geojson'), 'utf8')).features;
let best = null;
for (const f of feats) {
  try {
    const w = await buildWitness(f.geometry.coordinates[0], ctx);
    if (rasterVerdict(w.private.vertices, w.window, ctx.tiles).verdict !== 'no-loss') continue;
    if (!best || w.private.n > best.w.private.n || (w.private.n === best.w.private.n && w.private.nCells > best.w.private.nCells)) best = { f, w };
  } catch (e) { if (!(e instanceof WitnessError)) throw e; }
}
const { f, w } = best;
console.error('sample', f.id ?? f.properties.id, 'n', w.private.n, 'cells', w.private.nCells, 'class', w.public.areaClass, 'tx0', w.private.tx0, 'ty0', w.private.ty0);
writeFileSync(path.join(PROTO_ROOT, 'zk/spatial_noloss/Prover.toml'), toProverToml(w));
await closeHash();
