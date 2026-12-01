// Turn out/soundness.json into hex fixtures for the forge stage: out/chain/<id>.pi, <id>.proof (own proof if the circuit accepted, else the control C00 proof).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { HERE } from './lib.mjs';
const OUT = path.join(HERE, 'out'); const CH = path.join(OUT, 'chain'); mkdirSync(CH, { recursive: true });
const rows = JSON.parse(readFileSync(path.join(OUT, 'soundness.json'), 'utf8'));
const hexOf = (f) => readFileSync(f).toString('hex');
const control = hexOf(path.join(OUT, 'proofs/C00/proof'));
const ids = [];
for (const r of rows) {
  const own = r.circuit === 'ACCEPT' && r.proofOk;
  const proof = own ? hexOf(path.join(OUT, 'proofs', r.id, 'proof')) : control;
  writeFileSync(path.join(CH, `${r.id}.proof`), proof);
  writeFileSync(path.join(CH, `${r.id}.pi`), r.pi.map(x => x.slice(2).padStart(64, '0')).join(''));
  writeFileSync(path.join(CH, `${r.id}.meta`), own ? 'own' : 'control-C00');
  ids.push(r.id);
}
writeFileSync(path.join(CH, 'ids.json'), JSON.stringify({ ids }));
console.log(ids.length, 'fixtures');
