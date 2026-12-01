# Tile Fetch Privacy (`@geotrace/zk`)

## Problem

In `prototype/packages/zk`, `buildWitness` needs four 64-bit tile `words` and four 24-element Poseidon2 Merkle `paths` for the private `2x2` tile window `(tx0, ty0)`. If a prover queries a remote tile server directly for those four Morton keys (`direct` mode), the server learns the exact `16x16`-cell (`~444 m x 444 m`) plot window, even though the ZK proof itself hides the polygon and window coordinates.

## Design

`prototype/packages/zk/src/tile-source.js` defines a `TileSource` interface (`fetchWindow(tx0, ty0)` returning `{ keys, words, paths, root, meta }`) integrated into `buildWitness` in `prototype/packages/zk/src/witness.js` with four modes:

1. `direct` (baseline): Requests the 4 exact window Morton keys and receives their 4 words and 24-level Merkle paths.
2. `chunk` (aligned chunk fetch): Groups the 4 window keys into `1`, `2`, or `4` aligned `2^c x 2^c` tile chunks (default `c = 6`, so `64x64 = 4,096` tiles per chunk, which is `~14.2 km x 14.2 km` at the equator). Because Morton keys interleave `tx` and `ty`, an aligned `64x64` chunk is a single prefix `chunkKey = key >>> 12`. The server returns only the non-empty `(key, word)` entries in the chunk plus the `12`-level `upperPath` from level `12` to the root. The client rebuilds the height-`12` chunk subtree locally using `poseidon2` and concatenates `localPath.concat(upperPath)` to obtain the exact 24-level path.
3. `decoy` (uniform batched chunk fetch): Pads the `1`, `2`, or `4` real `chunkKey`s with distinct decoy `chunkKey`s sampled from the active Riau chunk pool up to a fixed `batchSize` (`k >= 4`, default `k = 8`), then sorts the batch in ascending order. Every request has identical shape (`k` unique sorted `u32` chunk keys) regardless of plot location or chunk-boundary crossings. The client hashes only the real chunks locally and discards the decoy payloads.
4. `mirror` (local mirror): Reads from a local copy of `tiles.bin` and a locally built `SparseTree`, making zero network requests at prove time.

`TileServerSimulator` in `prototype/packages/zk/src/tile-source.js` records every request and models compact binary wire sizes (`4` bytes per `u32` key, `12` bytes per `(u32 key, u64 word)` tile record matching `tiles.bin`, and `32` bytes per BN254 field element).

## Measured Results (Riau Tile Set and 64 Valid Corpus Plots)

Measured by `node scripts/measure-tile-privacy.mjs` over `prototype/data/zk/tiles.bin` (`133,883` non-empty tiles, `1,606,596` bytes, `745` non-empty `64x64` chunks out of `4,096` total chunks in the `4096x4096` space) and the `64` valid plots in `prototype/data/corpus/corpus.geojson` (`63` in non-empty `64x64` chunks, `3` crossing a `64x64` chunk boundary).

| Mode | Chunk Anonymity Set | Tile Anonymity Set | Median Bytes / Proof | P95 Bytes / Proof | Median Extra Latency | Source |
|---|---|---|---|---|---|---|
| `direct` | 1 window (0 chunks hidden) | 4 tiles (exact window) | 3,152 B | 3,152 B | 0.033 ms | `scripts/measure-tile-privacy.mjs` |
| `chunk` (`64x64`) | 1 chunk (or 2 to 4 on edges) | 4,096 tiles / chunk | 3,860 B | 8,936 B | 61.389 ms | `scripts/measure-tile-privacy.mjs` |
| `decoy` (`64x64`, `k=8`) | 8 of 745 active chunks | 32,768 tiles | 22,976 B | 33,896 B | 54.623 ms | `scripts/measure-tile-privacy.mjs` |
| `decoy` (`64x64`, `k=16`) | 16 of 745 active chunks | 65,536 tiles | 41,444 B | 62,060 B | 65.915 ms | `scripts/measure-tile-privacy.mjs` |
| `mirror` | Full dataset (0 requests) | 133,883 non-empty (2^24 space) | 0 B (1,606,596 B / epoch) | 0 B | 0.030 ms (32,663.6 ms init) | `scripts/measure-tile-privacy.mjs` |

Chunk size trade-off in `chunk` mode (`scripts/measure-tile-privacy.mjs`):

| Chunk Size | Active Chunks (Riau) | Median Bytes / Proof | P95 Bytes / Proof | Median Extra Latency |
|---|---|---|---|---|
| `32x32` (`1,024` tiles) | 2,250 | 1,488 B | 4,752 B | 20.237 ms |
| `64x64` (`4,096` tiles) | 745 | 3,860 B | 8,936 B | 56.159 ms |
| `128x128` (`16,384` tiles) | 213 | 11,080 B | 24,448 B | 202.661 ms |

## Recommendation by Measurement

- **Desktop or backend provers**: Use `mirror` mode. The entire Riau loss dataset (`tiles.bin`) is `1,606,596` bytes (`1.6 MB`), which is smaller than 40 `decoy-k16` proofs, and per-proof network leakage is zero.
- **Lightweight or mobile provers**: Use `decoy` mode with `64x64` chunks and `k = 8` (`22,976` B median, `54.6 ms` median) or `k = 16` (`41,444` B median, `65.9 ms` median). Compared to `direct` mode (`3,152` B), `decoy-k8` adds `~20 KB` of transfer and `~55 ms` of local Poseidon2 hashing, which is small relative to `nargo` + `bb` proving (`~2.1 s` total in `packages/zk/REPORT.md`).

## What Remains Leaked (Not PIR)

None of the network modes (`chunk`, `decoy`) provide Private Information Retrieval (PIR) or full privacy:

1. **Chunk-level location**: `chunk` mode reveals the exact `64x64` chunk (`~14.2 km` cell) and whether the plot crosses a chunk boundary. `decoy` mode hides boundary crossings and reduces location to `k` chunks, but still reveals that the plot lies in one of those `k` chunks.
2. **Intersection across repeated queries**: If a prover re-queries the same plot across multiple epochs or retries with fresh random decoys, a stateful server can intersect the `k`-chunk sets to isolate the real chunk.
3. **Timing and participation**: Every network fetch reveals the timestamp and the fact that a proof is being generated.
4. **Chunk density prior**: If a real plot lies in a dense chunk while decoys are empty or sparse, a server can weight candidates by prior plot density (mitigated partially by sampling decoys from the `745` active Riau chunks rather than the full `4,096`-chunk grid).

## Reproduce

```bash
cd prototype/packages/zk
nice -n 10 npx vitest run test/zk.test.js test/tile-privacy.test.js
nice -n 10 node scripts/measure-tile-privacy.mjs
```

## Open Problems

- **Deterministic per-plot decoy sets**: Using a PRF keyed by `(plot_salt, epoch)` or `(commitment, epoch)` to pick decoy chunks prevents intersection attacks on retries within the same epoch, though cross-epoch intersection remains if the plot does not move.
- **Prebuilt tree distribution for `mirror` mode**: Distributing a compact serialized `SparseTree` or top-12-level cache alongside `tiles.bin` would eliminate the `32.66 s` initial tree rebuild on client startup.
- **Single-server or two-server PIR**: Replacing decoy batches with cryptographic PIR (e.g. FrodoPIR or SimplePIR) over the `745` active chunks (~1.6 MB database) would eliminate chunk leakage entirely at higher server compute cost.
