import { keccak256, stringToBytes } from 'viem';

export const ZERO_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000';

export function shortHash(hash) {
  if (!hash) return '0x0000…0000';
  return hash.slice(0, 6) + '…' + hash.slice(-4);
}

/** Thrown when a value cannot be canonicalised (too deep, a cycle, a BigInt, a stack overflow). Never a RangeError. */
export class CanonicalizationError extends Error {
  constructor(reason) {
    super(`cannot canonicalise: ${reason}`);
    this.name = 'CanonicalizationError';
    this.reason = reason;
  }
}

/** Deepest value canonicalJson will walk. Far above any real bundle (about 12 levels), far below the stack limit. */
export const MAX_CANONICAL_DEPTH = 64;

function canon(value, depth) {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'bigint' || typeof value === 'function' || typeof value === 'symbol') throw new CanonicalizationError('unsupported_value');
    return JSON.stringify(value === undefined ? null : value);
  }
  if (depth > MAX_CANONICAL_DEPTH) throw new CanonicalizationError('too_deep');
  if (Array.isArray(value)) return `[${value.map((v) => canon(v, depth + 1)).join(',')}]`;
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canon(value[k], depth + 1)}`).join(',')}}`;
}

/** Deterministic JSON: object keys sorted recursively, no whitespace, so the
 * same data always hashes to the same value regardless of key order.
 * Depth bounded, and any failure (stack overflow, BigInt, a throwing getter) becomes a CanonicalizationError. */
export function canonicalJson(value) {
  try {
    return canon(value, 0);
  } catch (e) {
    if (e instanceof CanonicalizationError) throw e;
    throw new CanonicalizationError(e instanceof RangeError ? 'stack_overflow' : `unreadable_${e?.name ?? 'error'}`);
  }
}

export function keccakText(text) {
  return keccak256(stringToBytes(text));
}

export function keccakJson(value) {
  return keccakText(canonicalJson(value));
}
