// Poseidon2 over BN254 Fr via the pinned barretenberg wasm build (@aztec/bb.js).
// Hash(inputs) = Noir std poseidon2 sponge as implemented by bb (checked by vectors).
import { Barretenberg } from '@aztec/bb.js';

export const FR_MODULUS = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;

let bbPromise = null;
const getBb = () => (bbPromise ??= Barretenberg.new({ threads: 1 }));

export function toBytes(n) {
  let x = BigInt(n);
  if (x < 0n || x >= FR_MODULUS) throw new RangeError(`field element out of range: ${x}`);
  const b = new Uint8Array(32);
  for (let i = 31; i >= 0; i--) { b[i] = Number(x & 255n); x >>= 8n; }
  return b;
}

export function fromBytes(b) {
  let x = 0n;
  for (const v of b) x = (x << 8n) | BigInt(v);
  return x;
}

/** Poseidon2 hash of field elements (BigInt-able), returns BigInt. */
export async function poseidon2(inputs) {
  const bb = await getBb();
  const r = await bb.poseidon2Hash({ inputs: inputs.map(toBytes) });
  return fromBytes(r.hash);
}

export async function closeHash() {
  if (bbPromise) { const bb = await bbPromise; bbPromise = null; await bb.destroy(); }
}

export const hex = (n) => '0x' + BigInt(n).toString(16).padStart(64, '0');
