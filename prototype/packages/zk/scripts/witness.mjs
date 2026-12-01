// Usage: node scripts/witness.mjs <corpus-id> [out.toml]
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadContext, PROTO_ROOT, buildWitness, toProverToml, WitnessError, closeHash } from '../src/index.js';

const id = process.argv[2];
if (!id) { console.error('usage: witness.mjs <corpus-id> [out.toml]'); process.exit(2); }
const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
const f = corpus.features.find((x) => x.id === id);
if (!f) { console.error(`no corpus plot ${id}`); process.exit(2); }
const ctx = await loadContext();
try {
  const w = await buildWitness(f.geometry.coordinates[0], ctx);
  const toml = toProverToml(w);
  if (process.argv[3]) writeFileSync(process.argv[3], toml); else process.stdout.write(toml);
} catch (e) {
  if (e instanceof WitnessError) { console.error(`REFUSED (${e.code}): ${e.message}`); process.exitCode = 1; } else throw e;
}
await closeHash();
