// Usage: node scripts/regen-fixture-toml.mjs <old Prover.toml> <out Prover.toml>
// Rebuilds the witness for the SAME polygon, salt and binding as an existing fixture against the current tile tree.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadContext, buildWitness, toProverToml, closeHash } from '../src/index.js';
import * as G from '../src/grid.js';
const [src, out] = process.argv.slice(2);
const t = readFileSync(src, 'utf8');
const arr = (k) => JSON.parse(t.match(new RegExp(`^${k} = (\\[.*?\\])$`, 'm'))[1].replace(/"0x([0-9a-f]+)"/g, (_, h) => BigInt('0x' + h).toString()));
const one = (k) => BigInt(t.match(new RegExp(`^${k} = "(0x[0-9a-f]+)"`, 'm'))[1]);
const n = Number(one('n')), xs = arr('vertices_x'), ys = arr('vertices_y');
const ring = [];
for (let i = 0; i < n; i++) ring.push([G.fromFp(xs[i]), G.fromFp(ys[i])]);
ring.push(ring[0]);
const ctx = await loadContext();
ctx.salt = one('salt'); ctx.binding = one('binding');
const w = await buildWitness(ring, ctx);
if (w.private.vertices.some((v, i) => v[0] !== xs[i] || v[1] !== ys[i])) throw new Error('vertex round trip mismatch');
if (w.window.tx0 !== Number(one('tx0')) || w.window.ty0 !== Number(one('ty0'))) throw new Error('window differs');
writeFileSync(out, toProverToml(w));
console.log('class', w.public.areaClass, 'nCells', w.private.nCells, 'epoch', w.public.epoch, 'R', '0x' + w.public.R.toString(16));
await closeHash();
