// Usage: node scripts/prove.mjs <corpus-id>   (needs prototype/zk/spatial_noloss)
import { readFileSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadContext, PROTO_ROOT, buildWitness, toProverToml, prove, verify, circuitAvailable, WitnessError, closeHash } from '../src/index.js';

const id = process.argv[2];
const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
const f = corpus.features.find((x) => x.id === id);
if (!f) { console.error(`no corpus plot ${id}`); process.exit(2); }
if (!circuitAvailable()) { console.error('circuit project prototype/zk/spatial_noloss not present yet'); process.exit(3); }
const ctx = await loadContext();
try {
  const w = await buildWitness(f.geometry.coordinates[0], ctx);
  const res = prove({ proverToml: toProverToml(w), workDir: mkdtempSync(path.join(os.tmpdir(), 'zk-')) });
  console.log(JSON.stringify({ id, ok: res.ok, stage: res.stage, timings: res.timings, stderr: res.stderr?.slice(0, 800) }, null, 2));
  if (res.ok) console.log('verify', verify({ proofDir: res.proofDir }));
} catch (e) {
  if (e instanceof WitnessError) console.error(`REFUSED (${e.code}): ${e.message}`); else throw e;
}
await closeHash();
