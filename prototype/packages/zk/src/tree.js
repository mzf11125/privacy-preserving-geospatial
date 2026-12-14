// Sparse Poseidon2 Merkle tree over Morton-keyed tiles, depth 24.
// leaf(key) = Poseidon2([key, word]); empty leaf = Poseidon2([0]);
// node = Poseidon2([left, right]); index bit i (LSB first) at level i says right (1) or left (0).
// path[i] is the sibling at level i (0 = leaf level), root at level 24.
import { poseidon2 } from './hash.js';
import { TREE_DEPTH } from './grid.js';

export async function emptyHashes(depth = TREE_DEPTH) {
  const e = [await poseidon2([0n])];
  for (let i = 0; i < depth; i++) e.push(await poseidon2([e[i], e[i]]));
  return e; // e[i] = root of an empty subtree of height i
}

// Match merkle.nr leaf_hash: a zero word is an absent tile and uses the empty leaf
// Poseidon2([0]) rather than Poseidon2([key, 0]). The tree builder never stores a zero word.
export async function leafHash(key, word) {
  const w = BigInt(word);
  if (w === 0n) return poseidon2([0n]);
  return poseidon2([BigInt(key), w]);
}

export class SparseTree {
  constructor(levels, empty, depth) {
    this.levels = levels; // levels[i]: Map(index -> BigInt) of non-empty nodes
    this.empty = empty;
    this.depth = depth;
  }

  get root() {
    return this.levels[this.depth].get(0) ?? this.empty[this.depth];
  }

  static async build(tiles, { depth = TREE_DEPTH, onProgress } = {}) {
    const empty = await emptyHashes(depth);
    const levels = [new Map()];
    let done = 0;
    for (const [key, word] of tiles) {
      levels[0].set(key, await leafHash(key, word));
      if (onProgress && ++done % 20000 === 0) onProgress('leaves', done, tiles.size);
    }
    for (let lvl = 0; lvl < depth; lvl++) {
      const cur = levels[lvl];
      const next = new Map();
      const parents = new Set();
      for (const idx of cur.keys()) parents.add(Math.floor(idx / 2));
      let n = 0;
      for (const p of parents) {
        const l = cur.get(2 * p) ?? empty[lvl];
        const r = cur.get(2 * p + 1) ?? empty[lvl];
        next.set(p, await poseidon2([l, r]));
        if (onProgress && ++n % 50000 === 0) onProgress(`level ${lvl}`, n, parents.size);
      }
      levels.push(next);
    }
    return new SparseTree(levels, empty, depth);
  }

  /** Sibling path for leaf index `key` (works for empty leaves too). */
  path(key) {
    const out = [];
    let idx = key;
    for (let lvl = 0; lvl < this.depth; lvl++) {
      out.push(this.levels[lvl].get(idx ^ 1) ?? this.empty[lvl]);
      idx = Math.floor(idx / 2);
    }
    return out;
  }

  leaf(key) { return this.levels[0].get(key) ?? this.empty[0]; }
}

/** Recompute the root from a leaf hash, key and path (verifier side check in JS). */
export async function rootFromPath(leaf, key, path) {
  let h = leaf, idx = key;
  for (const sib of path) {
    h = (idx & 1) ? await poseidon2([sib, h]) : await poseidon2([h, sib]);
    idx = Math.floor(idx / 2);
  }
  return h;
}
