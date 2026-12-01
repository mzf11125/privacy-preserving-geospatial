// ZK-EVAL part 3: prove cost over polygons of different vertex count and size. Run on an otherwise idle machine.
import { writeFileSync, statSync, rmSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { loadContext, honestWitness, abs, Circuit, sh, BB, HERE, closeHash, countCellsFor } from './lib.mjs';
const CK = path.join(HERE, 'work/ckt'), vk = path.join(HERE, 'work/vk0/vk'), bc = path.join(CK, 'target/spatial_noloss.json');
const ctx = await loadContext(); const circ = new Circuit(CK);
const TX = 230, TY = 21; const V = (...p) => p.map(([x, y]) => abs(TX, TY, x, y));
const polys = {
  'tri3_small': V([1600, 600], [2400, 600], [2000, 1400]),
  'quad4_36cells': V([1500, 500], [3000, 500], [3000, 2000], [1500, 2000]),
  'pent5': V([1000, 400], [2600, 300], [3300, 1500], [2200, 2600], [1100, 1800]),
  'hex6': V([1200, 300], [2400, 200], [3400, 900], [3300, 2300], [2300, 3000], [1300, 2200]),
  'oct8_large': V([900, 300], [2200, 100], [3700, 300], [3900, 1700], [3700, 3300], [2200, 3900], [900, 3500], [800, 1800]),
};
const rows = [];
for (const [name, verts] of Object.entries(polys)) {
  const w = await honestWitness(ctx, { verts, tx0: TX, ty0: TY });
  const e = circ.execute(w, 'cost_' + name);
  if (!e.ok) { rows.push({ name, error: e.err }); continue; }
  const proveRuns = [];
  for (let k = 0; k < 3; k++) {
    const dir = path.join(HERE, 'out/cost', name); mkdirSync(dir, { recursive: true });
    const r = sh('/usr/bin/time', ['-v', BB, 'prove', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bc, '-w', e.witness, '-k', vk, '-o', dir], CK);
    const rss = +(r.out.match(/Maximum resident set size \(kbytes\): (\d+)/) || [])[1];
    proveRuns.push({ ms: r.ms, rssKb: rss });
  }
  const dir = path.join(HERE, 'out/cost', name);
  const ver = sh(BB, ['verify', '--scheme', 'ultra_honk', '-t', 'evm', '-k', vk, '-p', path.join(dir, 'proof'), '-i', path.join(dir, 'public_inputs')], CK);
  rows.push({ name, vertices: verts.length, cells: Number(w.nCells), executeMs: e.ms, proveMs: proveRuns.map(r => r.ms), proveRssKb: proveRuns.map(r => r.rssKb), proofBytes: statSync(path.join(dir, 'proof')).size, piBytes: statSync(path.join(dir, 'public_inputs')).size, verifyMs: ver.ms, verifyOk: ver.ok });
  rmSync(e.witness, { force: true });
  console.error(JSON.stringify(rows.at(-1)));
}
const vkr = sh('/usr/bin/time', ['-v', BB, 'write_vk', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bc, '-o', path.join(HERE, 'out/cost/vkrun')], CK);
const gates = sh(BB, ['gates', '--scheme', 'ultra_honk', '-b', bc], CK);
const info = sh('nargo', ['info'], CK);
const out = { rows, writeVk: { ms: vkr.ms, rssKb: +(vkr.out.match(/Maximum resident set size \(kbytes\): (\d+)/) || [])[1], vkBytes: statSync(vk).size }, gates: gates.out.slice(0, 400), nargoInfo: info.out.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 600), cpu: sh('bash', ['-c', "lscpu | grep -E 'Model name|^CPU\\(s\\)'; uptime"], CK).out };
writeFileSync(path.join(HERE, 'out/cost.json'), JSON.stringify(out, null, 2));
await closeHash();
