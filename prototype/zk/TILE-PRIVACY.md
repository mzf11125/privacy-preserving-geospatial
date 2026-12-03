# Tile Fetch Privacy (`@geotrace/zk`)

> STALE NUMBERS (hansen-2025 update, 2 Dec 2026): the numbers below were measured on the epoch 2024 tile tree built from GFC-2024-v1.12 (133,883 tiles, 3,842,842 loss cells, root 0x1762...1f5c, tiles.bin 1,606,596 B). The current build is epoch 2025 from GFC-2025-v1.13 (163,984 tiles, 4,781,486 loss cells, root 0x0ecf...44ac, tiles.bin 1,967,808 B), see HANSEN-2025-REPORT.md. The circuit, proof size and gas are unchanged.

## Problem

In `prototype/packages/zk`, `buildWitness` needs sixteen 64-bit tile `words` and sixteen 24-element Poseidon2 Merkle `paths` for the private `4x4` tile window `(tx0, ty0)` (`32x32` cells, `~889 m x 889 m` at the equator). If a prover queries a remote tile server directly for those sixteen Morton keys (`direct` mode), the server learns the exact `32x32`-cell plot window, even though the ZK proof itself hides the polygon and window coordinates.

## Design

`prototype/packages/zk/src/tile-source.js` defines a `TileSource` interface (`fetchWindow(tx0, ty0)` returning `{ keys, words, paths, root, meta }`) integrated into `buildWitness` in `prototype/packages/zk/src/witness.js` with four modes:

1. `direct` (baseline): Requests the 16 exact window Morton keys and receives their 16 words and 24-level Merkle paths (`64` B request, `12,448` B response, `12,512` B total).
2. `chunk` (aligned chunk fetch): Groups the 16 window keys into `1`, `2`, or `4` aligned `2^c x 2^c` tile chunks (default `c = 6`, so `64x64 = 4,096` tiles per chunk, which is `~14.2 km x 14.2 km` at the equator). Because Morton keys interleave `tx` and `ty`, an aligned `64x64` chunk is a single prefix `chunkKey = key >>> 12`. The server returns only the non-empty `(key, word)` entries in the chunk plus the `12`-level `upperPath` from level `12` to the root. The client rebuilds the height-`12` chunk subtree locally using `poseidon2` and concatenates `localPath.concat(upperPath)` to obtain the exact 24-level path.
3. `decoy` (uniform batched chunk fetch): Pads the `1`, `2`, or `4` real `chunkKey`s with distinct decoy `chunkKey`s sampled from the active Riau chunk pool up to a fixed `batchSize` (`k >= 4`, default `k = 8`), then sorts the batch in ascending order. Every request has identical shape (`k` unique sorted `u32` chunk keys) regardless of plot location or chunk-boundary crossings. The client hashes only the real chunks locally and discards the decoy payloads.
4. `mirror` (local mirror): Reads from a local copy of `tiles.bin` and a locally built `SparseTree`, making zero network requests at prove time.

`TileServerSimulator` in `prototype/packages/zk/src/tile-source.js` records every request and models compact binary wire sizes (`4` bytes per `u32` key, `12` bytes per `(u32 key, u64 word)` tile record matching `tiles.bin`, and `32` bytes per BN254 field element).

## Measured Results (4x4 Window, Riau Tile Set, 64 Valid Corpus Plots)

Measured by `nice -n 10 node scripts/measure-tile-privacy.mjs --runs 5 --seed 20261202 --json ../../zk/tile-privacy-v2.json` over `prototype/data/zk/tiles.bin` (`133,883` non-empty tiles, `1,606,596` bytes, `745` non-empty `64x64` chunks out of `4,096` total chunks in the `4096x4096` space) and the `64` valid plots in `prototype/data/corpus/corpus.geojson` (`64` in non-empty `64x64` chunks, `9` crossing a `64x64` chunk boundary). Raw output is saved in `prototype/zk/tile-privacy-v2.json`. Decoy sampling uses `mulberry32` across 5 runs (seeds `20261202` to `20261206`), and the table reports the median across the 5 runs with `(min to max)` for random decoy draws.

| Mode | Chunk Anonymity Set | Tile Anonymity Set | Median Bytes / Proof (5-run min to max) | P95 Bytes / Proof (5-run min to max) | Median Extra Latency | Source |
|---|---|---|---|---|---|---|
| `direct` | 1 window (0 chunks hidden) | 16 tiles (exact 4x4 window) | 12,512 B | 12,512 B | 0.022 ms | `prototype/zk/tile-privacy-v2.json` |
| `chunk` (`64x64`) | 1 chunk (or 2 to 4 on edges) | 4,096 tiles / chunk | 3,908 B | 10,700 B | 48.744 ms | `prototype/zk/tile-privacy-v2.json` |
| `decoy` (`64x64`, `k=8`) | 8 of 745 active chunks | 32,768 tiles | 21,236 B (20,012 to 21,740 B) | 33,812 B (32,540 to 41,288 B) | 50.587 ms | `prototype/zk/tile-privacy-v2.json` |
| `decoy` (`64x64`, `k=16`) | 16 of 745 active chunks | 65,536 tiles | 41,948 B (39,428 to 42,452 B) | 56,972 B (54,320 to 58,676 B) | 53.426 ms | `prototype/zk/tile-privacy-v2.json` |
| `mirror` | Full dataset (0 requests) | 133,883 non-empty (2^24 space) | 0 B (1,606,596 B / epoch) | 0 B | 0.024 ms (24,349.2 ms init) | `prototype/zk/tile-privacy-v2.json` |

Chunk size trade-off in `chunk` mode (`prototype/zk/tile-privacy-v2.json`):

| Chunk Size | Active Chunks (Riau) | Crossing Plots (of 64) | Median Bytes / Proof | P95 Bytes / Proof | Median Extra Latency | Source |
|---|---|---|---|---|---|---|
| `32x32` (`1,024` tiles) | 2,250 | 15 | 1,716 B | 5,356 B | 18.230 ms | `prototype/zk/tile-privacy-v2.json` |
| `64x64` (`4,096` tiles) | 745 | 9 | 3,908 B | 10,700 B | 62.065 ms | `prototype/zk/tile-privacy-v2.json` |
| `128x128` (`16,384` tiles) | 213 | 4 | 11,080 B | 24,448 B | 189.488 ms | `prototype/zk/tile-privacy-v2.json` |

## Recommendation by Measurement

- **Desktop or backend provers**: Use `mirror` mode. The entire Riau loss dataset (`tiles.bin`) is `1,606,596` bytes (`1.61 MB`), which is smaller than 39 `decoy-k16` proofs, and per-proof network leakage is zero.
- **Lightweight or mobile provers**: Use `decoy` mode with `64x64` chunks and `k = 8` (`21,236` B median, `50.6 ms` median) or `k = 16` (`41,948` B median, `53.4 ms` median). On the `4x4` window, `direct` mode already transfers `12,512` B (16 Merkle paths of 24 elements), so `chunk` mode (`3,908` B median) is smaller than `direct`, and `decoy-k8` adds only `~8.7 KB` median over `direct` plus `~51 ms` of local Poseidon2 hashing, which is small relative to `nargo` + `bb` v2 proving (`7.30 to 7.73 s` in `prototype/eval/zk/out/cost.json`, cited in `prototype/zk/V2-REPORT.md`).

## What Remains Leaked (Not PIR)

None of the network modes (`chunk`, `decoy`) provide Private Information Retrieval (PIR) or full privacy:

1. **Chunk-level location**: `chunk` mode reveals the exact `64x64` chunk (`~14.2 km` cell) and whether the plot crosses a chunk boundary. `decoy` mode hides boundary crossings and reduces location to `k` chunks, but still reveals that the plot lies in one of those `k` chunks.
2. **Intersection across repeated queries**: If a prover re-queries the same plot across multiple epochs or retries with fresh random decoys, a stateful server can intersect the `k`-chunk sets to isolate the real chunk.
3. **Timing and participation**: Every network fetch reveals the timestamp and the fact that a proof is being generated.
4. **Chunk density prior**: If a real plot lies in a dense chunk while decoys are empty or sparse, a server can weight candidates by prior plot density (mitigated partially by sampling decoys from the `745` active Riau chunks rather than the full `4,096`-chunk grid).

## Reproduce

```bash
cd prototype/packages/zk
nice -n 10 npx vitest run test/tile-privacy.test.js
nice -n 10 node scripts/measure-tile-privacy.mjs --runs 5 --seed 20261202 --json ../../zk/tile-privacy-v2.json
```

## Open Problems

- **Deterministic per-plot decoy sets**: Using a PRF keyed by `(plot_salt, epoch)` or `(commitment, epoch)` to pick decoy chunks prevents intersection attacks on retries within the same epoch, though cross-epoch intersection remains if the plot does not move.
- **Prebuilt tree distribution for `mirror` mode**: Distributing a compact serialized `SparseTree` or top-12-level cache alongside `tiles.bin` would eliminate the `24.35 s` initial tree rebuild on client startup.
- **Single-server or two-server PIR**: Replacing decoy batches with cryptographic PIR (e.g. FrodoPIR or SimplePIR) over the `745` active chunks (`~1.61 MB` database) would eliminate chunk leakage entirely at higher server compute cost.
