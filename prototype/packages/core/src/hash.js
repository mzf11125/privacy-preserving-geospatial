import { keccak256, stringToBytes } from 'viem';

export const ZERO_HASH = '0x0000000000000000000000000000000000000000000000000000000000000000';

export function shortHash(hash) {
  if (!hash) return '0x0000…0000';
  return hash.slice(0, 6) + '…' + hash.slice(-4);
}

/** Deterministic JSON: object keys sorted recursively, no whitespace, so the
 * same data always hashes to the same value regardless of key order. */
export function canonicalJson(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value === undefined ? null : value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const keys = Object.keys(value).filter(k => value[k] !== undefined).sort();
  return `{${keys.map(k => `${JSON.stringify(k)}:${canonicalJson(value[k])}`).join(',')}}`;
}

export function keccakText(text) {
  return keccak256(stringToBytes(text));
}

export function keccakJson(value) {
  return keccakText(canonicalJson(value));
}
