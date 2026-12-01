// ZK-EVAL part 4: are two proofs of the same plot with different salts linkable from public data?
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { loadContext, honestWitness, abs, Circuit, sh, BB, HERE, closeHash } from './lib.mjs';
const CK = path.join(HERE, 'work/ckt'), vk = path.join(HERE, 'work/vk0/vk'), bc = path.join(CK, 'target/spatial_noloss.json');
const ctx = await loadContext(); const circ = new Circuit(CK);
const V = (...p) => p.map(([x, y]) => abs(230, 21, x, y));
const verts = V([1500, 500], [3000, 500], [3000, 2000], [1500, 2000]);
const res = [];
for (const [i, salt] of [[1, 111n], [2, 222n], [3, 333n]]) {
  const w = await honestWitness(ctx, { verts, tx0: 230, ty0: 21, salt });
  const e = circ.execute(w, 'unl' + i); const dir = path.join(HERE, 'out/unlink', 's' + i); mkdirSync(dir, { recursive: true });
  sh(BB, ['prove', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bc, '-w', e.witness, '-k', vk, '-o', dir], CK); rmSync(e.witness, { force: true });
  res.push({ proof: readFileSync(path.join(dir, 'proof')), pi: readFileSync(path.join(dir, 'public_inputs')) });
}
const words = (b) => { const a = []; for (let o = 0; o < b.length; o += 32) a.push(b.subarray(o, o + 32).toString('hex')); return a; };
const out = [];
for (const [a, b] of [[0, 1], [0, 2], [1, 2]]) {
  const wa = words(res[a].proof), wb = words(res[b].proof);
  const sa = new Set(wa); const common = wb.filter(x => sa.has(x)).length;
  const pa = words(res[a].pi), pb = words(res[b].pi);
  let bytesEq = 0; for (let i = 0; i < res[a].proof.length; i++) if (res[a].proof[i] === res[b].proof[i]) bytesEq++;
  out.push({ pair: `salt${a + 1} vs salt${b + 1}`, publicInputWordsEqual: pa.map((x, i) => x === pb[i]), proofLength: res[a].proof.length, identical32ByteWords: common, of: wa.length, equalBytesFraction: +(bytesEq / res[a].proof.length).toFixed(4) });
}
// same salt twice: is the proof deterministic?
const w = await honestWitness(ctx, { verts, tx0: 230, ty0: 21, salt: 111n }); const e = circ.execute(w, 'unlr'); const d2 = path.join(HERE, 'out/unlink/rep'); mkdirSync(d2, { recursive: true });
sh(BB, ['prove', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bc, '-w', e.witness, '-k', vk, '-o', d2], CK); rmSync(e.witness, { force: true });
const rep = readFileSync(path.join(d2, 'proof'));
out.push({ pair: 'same salt, proved twice', identicalProofBytes: Buffer.compare(rep, res[0].proof) === 0 });
// two plots with different exact cell counts in the same area class (36 cells vs 64 cells, both class 0)
const verts2 = V([1500, 500], [3500, 500], [3500, 2500], [1500, 2500]);
const w2 = await honestWitness(ctx, { verts: verts2, tx0: 230, ty0: 21, salt: 444n });
const e2 = circ.execute(w2, 'unl_diff_count'); const d3 = path.join(HERE, 'out/unlink/diff_count'); mkdirSync(d3, { recursive: true });
sh(BB, ['prove', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bc, '-w', e2.witness, '-k', vk, '-o', d3], CK); rmSync(e2.witness, { force: true });
const pi2 = readFileSync(path.join(d3, 'public_inputs'));
const p0 = words(res[0].pi), p2 = words(pi2);
out.push({
  pair: 'different cell counts, same area class',
  cellsA: Number(w.nCells), cellsB: Number(w2.nCells),
  areaClassA: Number(w.areaClass), areaClassB: Number(w2.areaClass),
  publicInputWordsEqual: p0.map((x, i) => x === p2[i]),
});
console.log(JSON.stringify(out, null, 1));
writeFileSync(path.join(HERE, 'out/unlink.json'), JSON.stringify(out, null, 2));
await closeHash();
