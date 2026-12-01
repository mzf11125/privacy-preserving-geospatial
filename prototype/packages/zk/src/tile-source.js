// Private tile fetch layer: direct, aligned chunk, decoy-batched chunk, and local mirror modes.
// Keeps witness inputs (words, 24-element Merkle paths, root) bit-identical across all modes.
import { randomInt } from 'node:crypto';
import { morton, TREE_DEPTH, WINDOW_TILES, N_WINDOW_TILES } from './grid.js';
import { poseidon2 } from './hash.js';
import { emptyHashes, leafHash, SparseTree } from './tree.js';

export const DEFAULT_CHUNK_BITS = 6; // 64x64 tiles per aligned chunk (4,096 tiles)
export const DEFAULT_BATCH_SIZE = 8; // fixed chunk batch size in decoy mode (>= 4 for corner windows)

export function chunkKeyOf(tileKey, chunkBits = DEFAULT_CHUNK_BITS) {
  return tileKey >>> (2 * chunkBits);
}

export function localKeyOf(tileKey, chunkBits = DEFAULT_CHUNK_BITS) {
  return tileKey & ((1 << (2 * chunkBits)) - 1);
}

/** Build a height-`chunkHeight` SparseTree for one chunk using global keys for leaf hashes. */
export async function buildChunkSubtree(entries, empty, chunkHeight) {
  const mask = (1 << chunkHeight) - 1;
  const levels = [new Map()];
  for (const [globalKey, word] of entries) {
    levels[0].set(globalKey & mask, await leafHash(globalKey, word));
  }
  for (let lvl = 0; lvl < chunkHeight; lvl++) {
    const cur = levels[lvl];
    const next = new Map();
    const parents = new Set();
    for (const idx of cur.keys()) parents.add(Math.floor(idx / 2));
    for (const p of parents) {
      const l = cur.get(2 * p) ?? empty[lvl];
      const r = cur.get(2 * p + 1) ?? empty[lvl];
      next.set(p, await poseidon2([l, r]));
    }
    levels.push(next);
  }
  return new SparseTree(levels, empty, chunkHeight);
}

/** Upper Merkle path from a chunk root at `chunkHeight` up to `TREE_DEPTH`. */
export function upperPathOf(tree, chunkKey, chunkHeight) {
  const out = [];
  let idx = chunkKey;
  for (let lvl = chunkHeight; lvl < tree.depth; lvl++) {
    out.push(tree.levels[lvl].get(idx ^ 1) ?? tree.empty[lvl]);
    idx = Math.floor(idx / 2);
  }
  return out;
}

/**
 * In-process server simulator that records exactly what each client request reveals.
 * Wire byte counts use compact binary framing matching tiles.bin (12 bytes per non-empty
 * tile record: u32 key + u64 word) and 32 bytes per BN254 field element.
 */
export class TileServerSimulator {
  constructor({ tiles, tree, defaultChunkBits = DEFAULT_CHUNK_BITS }) {
    this.tiles = tiles;
    this.tree = tree;
    this.defaultChunkBits = defaultChunkBits;
    this.log = [];
    this._chunkCache = new Map();
  }

  _getChunkIndex(chunkBits) {
    if (this._chunkCache.has(chunkBits)) return this._chunkCache.get(chunkBits);
    const shift = 2 * chunkBits;
    const byChunk = new Map();
    for (const [key, word] of this.tiles) {
      const ck = key >>> shift;
      let list = byChunk.get(ck);
      if (!list) { list = []; byChunk.set(ck, list); }
      list.push([key, word]);
    }
    const activeChunkKeys = [...byChunk.keys()].sort((a, b) => a - b);
    const index = { byChunk, activeChunkKeys };
    this._chunkCache.set(chunkBits, index);
    return index;
  }

  activeChunkKeys(chunkBits = this.defaultChunkBits) {
    return this._getChunkIndex(chunkBits).activeChunkKeys;
  }

  clearLog() {
    this.log.length = 0;
  }

  /** Direct mode RPC: client asks for exact tile keys and receives words + 24-level paths. */
  getTilesAndPaths(keys) {
    const words = [];
    const paths = [];
    for (const key of keys) {
      words.push(this.tiles.get(key) ?? 0n);
      paths.push(this.tree.path(key));
    }
    const requestBytes = 4 * keys.length;
    const responseBytes = 32 + keys.length * (8 + this.tree.depth * 32);
    this.log.push({
      mode: 'direct',
      requestedKeys: [...keys],
      requestBytes,
      responseBytes,
    });
    return { words, paths, root: this.tree.root, requestBytes, responseBytes };
  }

  /** Chunk/decoy mode RPC: client asks only for aligned chunk keys, never individual tile keys. */
  getChunks(chunkKeys, { chunkBits = this.defaultChunkBits, mode = 'chunk' } = {}) {
    const chunkHeight = 2 * chunkBits;
    const maxChunks = 1 << (TREE_DEPTH - chunkHeight);
    const { byChunk } = this._getChunkIndex(chunkBits);
    const upperLen = TREE_DEPTH - chunkHeight;

    const chunks = [];
    let responseBytes = 32; // root
    for (const ck of chunkKeys) {
      if (!Number.isInteger(ck) || ck < 0 || ck >= maxChunks) {
        throw new RangeError(`chunkKey ${ck} outside [0, ${maxChunks})`);
      }
      const entries = byChunk.get(ck) ?? [];
      const upperPath = upperPathOf(this.tree, ck, chunkHeight);
      chunks.push({ chunkKey: ck, entries, upperPath });
      responseBytes += 4 + 4 + entries.length * 12 + upperLen * 32;
    }
    const requestBytes = 4 * chunkKeys.length;
    this.log.push({
      mode,
      chunkBits,
      chunkKeys: [...chunkKeys],
      entryCounts: chunks.map((c) => c.entries.length),
      requestBytes,
      responseBytes,
    });
    return { chunks, root: this.tree.root, requestBytes, responseBytes };
  }
}

function windowKeys(tx0, ty0) {
  const keys = [];
  for (let j = 0; j < N_WINDOW_TILES; j++) {
    keys.push(morton(tx0 + (j % WINDOW_TILES), ty0 + Math.floor(j / WINDOW_TILES)));
  }
  return keys;
}

function sampleDecoys(realSet, pool, count, rng) {
  if (pool.length < realSet.size + count) {
    throw new Error(`decoyPool size ${pool.length} too small for ${realSet.size} real + ${count} decoy chunks`);
  }
  const chosen = new Set(realSet);
  const decoys = [];
  while (decoys.length < count) {
    const candidate = pool[rng(pool.length)];
    if (!chosen.has(candidate)) {
      chosen.add(candidate);
      decoys.push(candidate);
    }
  }
  return decoys;
}

/**
 * Create a TileSource for one of: 'direct' | 'chunk' | 'decoy' | 'mirror'.
 * Every source exposes `async fetchWindow(tx0, ty0)` -> `{ keys, words, paths, root, meta }`.
 */
export function createTileSource({
  mode = 'decoy',
  server = null,
  tiles = null,
  tree = null,
  chunkBits = DEFAULT_CHUNK_BITS,
  batchSize = DEFAULT_BATCH_SIZE,
  decoyPool = null,
  rng = (n) => randomInt(n),
} = {}) {
  const chunkHeight = 2 * chunkBits;
  let emptyCache = null;
  const getEmpty = async () => (emptyCache ??= await emptyHashes(chunkHeight));

  if (mode === 'mirror') {
    if (!tiles || !tree) throw new Error('mirror mode requires local { tiles, tree }');
    return {
      mode,
      async fetchWindow(tx0, ty0) {
        const t0 = performance.now();
        const keys = windowKeys(tx0, ty0);
        const words = keys.map((k) => tiles.get(k) ?? 0n);
        const paths = keys.map((k) => tree.path(k));
        return {
          keys,
          words,
          paths,
          root: tree.root,
          meta: {
            mode,
            requestBytes: 0,
            responseBytes: 0,
            bytesTransferred: 0,
            durationMs: performance.now() - t0,
            chunksFetched: 0,
          },
        };
      },
    };
  }

  if (!server) throw new Error(`${mode} mode requires a server instance`);

  if (mode === 'direct') {
    return {
      mode,
      async fetchWindow(tx0, ty0) {
        const t0 = performance.now();
        const keys = windowKeys(tx0, ty0);
        const { words, paths, root, requestBytes, responseBytes } = server.getTilesAndPaths(keys);
        return {
          keys,
          words,
          paths,
          root,
          meta: {
            mode,
            requestBytes,
            responseBytes,
            bytesTransferred: requestBytes + responseBytes,
            durationMs: performance.now() - t0,
            chunksFetched: 0,
          },
        };
      },
    };
  }

  if (mode === 'chunk' || mode === 'decoy') {
    const chunkSide = 1 << chunkBits;
    const minBatch = Math.pow(Math.ceil(WINDOW_TILES / chunkSide) + (chunkSide >= WINDOW_TILES ? 1 : 2), 2);
    if (mode === 'decoy' && batchSize < minBatch) {
      throw new RangeError(`decoy batchSize must be >= ${minBatch} (4x4 windows touch up to ${minBatch} chunks at chunkBits=${chunkBits}), got ${batchSize}`);
    }
    const totalChunks = 1 << (TREE_DEPTH - chunkHeight);
    const pool = decoyPool ?? (() => {
      const active = server.activeChunkKeys(chunkBits);
      return active.length >= batchSize ? active : Array.from({ length: totalChunks }, (_, i) => i);
    })();

    return {
      mode,
      chunkBits,
      batchSize: mode === 'decoy' ? batchSize : null,
      async fetchWindow(tx0, ty0) {
        const t0 = performance.now();
        const keys = windowKeys(tx0, ty0);
        const realSet = new Set(keys.map((k) => chunkKeyOf(k, chunkBits)));
        let requestedChunks = [...realSet];
        if (mode === 'decoy') {
          const decoys = sampleDecoys(realSet, pool, batchSize - realSet.size, rng);
          requestedChunks = [...realSet, ...decoys];
        }
        // Canonical ascending sort hides which positions are real vs decoy.
        requestedChunks.sort((a, b) => a - b);

        const { chunks, root, requestBytes, responseBytes } = server.getChunks(requestedChunks, { chunkBits, mode });
        const empty = await getEmpty();

        const chunkMap = new Map();
        for (const c of chunks) {
          if (!realSet.has(c.chunkKey)) continue;
          const subtree = await buildChunkSubtree(c.entries, empty, chunkHeight);
          const wordMap = new Map(c.entries);
          chunkMap.set(c.chunkKey, { subtree, wordMap, upperPath: c.upperPath });
        }

        const words = [];
        const paths = [];
        for (const key of keys) {
          const ck = chunkKeyOf(key, chunkBits);
          const lk = localKeyOf(key, chunkBits);
          const { subtree, wordMap, upperPath } = chunkMap.get(ck);
          words.push(wordMap.get(key) ?? 0n);
          paths.push([...subtree.path(lk), ...upperPath]);
        }

        return {
          keys,
          words,
          paths,
          root,
          meta: {
            mode,
            requestBytes,
            responseBytes,
            bytesTransferred: requestBytes + responseBytes,
            durationMs: performance.now() - t0,
            chunksFetched: requestedChunks.length,
          },
        };
      },
    };
  }

  throw new Error(`unknown tile source mode: ${mode}`);
}
