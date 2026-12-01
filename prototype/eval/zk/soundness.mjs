// ZK-EVAL part 1: run every cheating prover against the real circuit (nargo execute), prove the accepted ones with bb.
import { writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { loadContext, Circuit, sh, BB, HERE, closeHash } from './lib.mjs';
import { buildCheats } from './cheats.mjs';
const CK = path.join(HERE, 'work/ckt');
const OUT = path.join(HERE, 'out'); mkdirSync(path.join(OUT, 'proofs'), { recursive: true });
const ctx = await loadContext();
const circ = new Circuit(CK);
const cheats = await buildCheats(ctx);
const results = [];
mkdirSync(path.join(OUT, 'proofs'), { recursive: true });
const vk = path.join(HERE, 'work/vk0/vk');
const bytecode = path.join(CK, 'target/spatial_noloss.json');
for (const c of cheats) {
  const r = circ.execute(c.w, c.id);
  const row = { id: c.id, group: c.group, desc: c.desc, expect: c.expect, circuit: r.ok ? 'ACCEPT' : 'REJECT', err: r.err, executeMs: r.ms };
  const pi = [c.w.C, c.w.R, c.w.epoch, c.w.areaClass, c.w.binding ?? 0n].map(x => '0x' + BigInt(x).toString(16).padStart(64, '0'));
  row.pi = pi;
  if (r.ok) {
    const dir = path.join(OUT, 'proofs', c.id); mkdirSync(dir, { recursive: true });
    const p = sh(BB, ['prove', '--scheme', 'ultra_honk', '-t', 'evm', '-b', bytecode, '-w', r.witness, '-k', vk, '-o', dir], CK);
    row.proveMs = p.ms; row.proofOk = p.ok;
    if (p.ok) { const v = sh(BB, ['verify', '--scheme', 'ultra_honk', '-t', 'evm', '-k', vk, '-p', path.join(dir, 'proof'), '-i', path.join(dir, 'public_inputs')], CK); row.bbVerify = v.ok; }
    else row.proveErr = p.out.slice(-200);
    sh('rm', ['-f', r.witness], CK);
  }
  results.push(row);
  console.error(c.id.padEnd(4), row.circuit.padEnd(6), (row.err || '').slice(0, 110));
}
writeFileSync(path.join(OUT, 'soundness.json'), JSON.stringify(results, null, 2));
await closeHash();
