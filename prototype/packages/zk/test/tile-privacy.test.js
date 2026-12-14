import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import * as G from '../src/grid.js';
import { closeHash } from '../src/hash.js';
import { SparseTree, rootFromPath, leafHash } from '../src/tree.js';
import { buildWitness, toProverToml } from '../src/witness.js';
import { loadContext, PROTO_ROOT } from '../src/context.js';
import { TileServerSimulator, createTileSource, chunkKeyOf } from '../src/tile-source.js';

afterAll(closeHash);

function ringAtTile(tx, ty) {
  const cx = tx * 8 + 2;
  const cy = ty * 8 + 2;
  const lon0 = G.fromFp(G.centreFpX(cx));
  const lat0 = G.fromFp(G.centreFpY(cy));
  const lon1 = G.fromFp(G.centreFpX(cx + 2));
  const lat1 = G.fromFp(G.centreFpY(cy + 2));
  return [[lon0, lat0], [lon1, lat0], [lon1, lat1], [lon0, lat1], [lon0, lat0]];
}

describe('TileSource on synthetic tree (boundary & shape invariants)', () => {
  let tiles, tree, server;

  beforeAll(async () => {
    // Include tiles in interior (tx=10,ty=10), 2-chunk edge (tx=63..64,ty=10), and 4-chunk corner (tx=63..64,ty=63..64).
    tiles = new Map([
      [G.morton(10, 10), 0x11n],
      [G.morton(63, 10), 0x22n],
      [G.morton(64, 10), 0x33n],
      [G.morton(63, 63), 0x44n],
      [G.morton(64, 63), 0x55n],
      [G.morton(63, 64), 0x66n],
      [G.morton(64, 64), 0x77n],
      [G.morton(200, 200), 0x88n],
    ]);
    tree = await SparseTree.build(tiles);
    server = new TileServerSimulator({ tiles, tree });
  }, 60000);

  it('produces byte-identical witness and Prover.toml across all modes (including 2-chunk and 4-chunk boundaries)', async () => {
    const locations = [
      { name: 'interior (1 chunk)', ring: ringAtTile(10, 10) },
      { name: 'vertical edge (2 chunks)', ring: ringAtTile(63, 10) },
      { name: 'corner (4 chunks)', ring: ringAtTile(63, 63) },
      { name: 'empty region (0 loss tiles)', ring: ringAtTile(300, 300) },
    ];

    for (const loc of locations) {
      const base = await buildWitness(loc.ring, { tiles, tree, epoch: 2024, salt: 99n });
      const baseToml = toProverToml(base);

      for (const mode of ['direct', 'chunk', 'decoy', 'mirror']) {
        const tileSource = createTileSource({ mode, server, tiles, tree, batchSize: 8 });
        const w = await buildWitness(loc.ring, { tileSource, epoch: 2024, salt: 99n });
        expect(toProverToml(w), `${loc.name} / ${mode}`).toBe(baseToml);
        expect(w.public).toEqual(base.public);
        expect(w.private.words).toEqual(base.private.words);
        expect(w.private.paths).toEqual(base.private.paths);
        for (let j = 0; j < G.N_WINDOW_TILES; j++) {
          const k = w.private.keys[j];
          expect(await rootFromPath(await leafHash(k, w.private.words[j]), k, w.private.paths[j])).toBe(tree.root);
        }
      }
    }
  });

  it('empty tile leaf matches the Noir rule and verifies against the root', async () => {
    // merkle.nr leaf_hash returns poseidon::hash([0]) for word == 0.
    // This window has no loss tiles, so every word is zero and every leaf is the empty leaf.
    const ring = ringAtTile(300, 300);
    const w = await buildWitness(ring, { tiles, tree, epoch: 2025, salt: 42n });
    expect(w.private.words).toHaveLength(G.N_WINDOW_TILES);
    expect(w.private.words.every((word) => word === 0n)).toBe(true);
    for (let j = 0; j < G.N_WINDOW_TILES; j++) {
      const k = w.private.keys[j];
      expect(await leafHash(k, 0n)).toBe(tree.empty[0]);
      expect(await rootFromPath(await leafHash(k, w.private.words[j]), k, w.private.paths[j])).toBe(tree.root);
    }
  });

  it('decoy mode has identical request shape regardless of plot location (1, 2, or 4 chunks)', async () => {
    const batchSize = 8;
    const decoySource = createTileSource({ mode: 'decoy', server, batchSize });
    const rings = [
      ringAtTile(10, 10),   // 1 real chunk
      ringAtTile(63, 10),   // 2 real chunks
      ringAtTile(63, 63),   // 4 real chunks
      ringAtTile(300, 300), // 1 empty chunk
    ];

    server.clearLog();
    for (const ring of rings) {
      await buildWitness(ring, { tileSource: decoySource, epoch: 2024, salt: 1n });
    }

    expect(server.log).toHaveLength(rings.length);
    const shapes = server.log.map((entry) => ({
      mode: entry.mode,
      chunkBits: entry.chunkBits,
      chunkCount: entry.chunkKeys.length,
      uniqueCount: new Set(entry.chunkKeys).size,
      isSortedAsc: entry.chunkKeys.every((v, i, a) => i === 0 || a[i - 1] < v),
      requestBytes: entry.requestBytes,
      hasRequestedKeys: 'requestedKeys' in entry,
    }));

    for (const s of shapes) {
      expect(s).toEqual({
        mode: 'decoy',
        chunkBits: 6,
        chunkCount: batchSize,
        uniqueCount: batchSize,
        isSortedAsc: true,
        requestBytes: batchSize * 4,
        hasRequestedKeys: false,
      });
    }
  });

  it('server log never contains the exact tile keys of the private window in chunk, decoy, or mirror modes', async () => {
    const ring = ringAtTile(10, 10);
    const base = await buildWitness(ring, { tiles, tree, epoch: 2024, salt: 7n });
    const windowKeySet = new Set(base.private.keys);

    // Control: direct mode DOES leak the exact window keys.
    server.clearLog();
    await buildWitness(ring, { tileSource: createTileSource({ mode: 'direct', server }), epoch: 2024, salt: 7n });
    expect(server.log).toHaveLength(1);
    expect(server.log[0].requestedKeys).toEqual(base.private.keys);

    // Chunk and decoy modes only log chunkKeys, never individual tile keys.
    for (const mode of ['chunk', 'decoy']) {
      server.clearLog();
      await buildWitness(ring, { tileSource: createTileSource({ mode, server, batchSize: 8 }), epoch: 2024, salt: 7n });
      expect(server.log).toHaveLength(1);
      const entry = server.log[0];
      expect(entry.requestedKeys).toBeUndefined();
      // Even numerically, chunk keys are shifted by 12 bits so none can match a window tile key in this region.
      for (const ck of entry.chunkKeys) {
        expect(windowKeySet.has(ck)).toBe(false);
      }
      expect(entry.chunkKeys).toContain(chunkKeyOf(base.private.keys[0], 6));
    }

    // Mirror mode logs zero server requests.
    server.clearLog();
    await buildWitness(ring, { tileSource: createTileSource({ mode: 'mirror', tiles, tree }), epoch: 2024, salt: 7n });
    expect(server.log).toHaveLength(0);
  });
});

describe('TileSource on real Riau tile set', () => {
  let ctx, server, corpus;

  beforeAll(async () => {
    ctx = await loadContext();
    server = new TileServerSimulator({ tiles: ctx.tiles, tree: ctx.tree });
    corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
  }, 120000);

  it('produces identical Prover.toml on a real Riau corpus plot across all modes', async () => {
    const feat = corpus.features.find((x) => x.id === 'non_compliant-012') ?? corpus.features[0];
    const ring = feat.geometry.coordinates[0];
    const direct = await buildWitness(ring, { tileSource: createTileSource({ mode: 'direct', server }), epoch: ctx.epoch, salt: 42n });
    const directToml = toProverToml(direct);

    for (const mode of ['chunk', 'decoy', 'mirror']) {
      const tileSource = createTileSource({ mode, server, tiles: ctx.tiles, tree: ctx.tree, batchSize: 8 });
      const w = await buildWitness(ring, { tileSource, epoch: ctx.epoch, salt: 42n });
      expect(toProverToml(w), `Riau corpus plot / ${mode}`).toBe(directToml);
    }
  }, 60000);
});
