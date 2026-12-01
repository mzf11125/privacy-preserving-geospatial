// Writes packages/zk/vectors.zk-tiles.json: Poseidon2 (bb.js) vectors the Noir side must reproduce.
import { writeFileSync } from 'node:fs';
import { poseidon2, closeHash, FR_MODULUS } from '../src/hash.js';
const cases = [[0n], [1n], [0n, 0n], [1n, 2n], [2n, 1n], [12345n, 67890n], [0n, 0n, 0n], [1n, 2n, 3n], [1n, 2n, 3n, 4n],
  [FR_MODULUS - 1n, 1n], [2n ** 64n - 1n, 7n], [1n, 2n, 3n, 4n, 5n, 6n, 7n, 8n, 9n, 10n, 11n, 12n, 13n, 14n, 15n, 16n, 17n, 18n]];
const vectors = [];
for (const inputs of cases) vectors.push({ inputs: inputs.map(String), hash: (await poseidon2(inputs)).toString() });
writeFileSync(new URL('../vectors.zk-tiles.json', import.meta.url), JSON.stringify({
  note: 'inputs and hash are decimal field elements. hash = poseidon2Hash of @aztec/bb.js 5.0.0-nightly.20260324 (variable length sponge).',
  vectors }, null, 2) + '\n');
console.log(vectors.length, 'vectors');
await closeHash();
