# zk-tiles report

> STALE NUMBERS (hansen-2025 update, 2 Dec 2026): the numbers below were measured on the epoch 2024 tile tree built from GFC-2024-v1.12 (133,883 tiles, 3,842,842 loss cells, root 0x1762...1f5c, tiles.bin 1,606,596 B). The current build is epoch 2025 from GFC-2025-v1.13 (163,984 tiles, 4,781,486 loss cells, root 0x0ecf...44ac, tiles.bin 1,967,808 B), see HANSEN-2025-REPORT.md. The circuit, proof size and gas are unchanged.

Branch zk-confidentiality. Scope: `prototype/packages/zk`, `prototype/data/zk` (plus the workspace lockfile entry).

## Done (measured by the commands below)
- Grid and conventions (`src/grid.js`): fixed point = round(deg*1e6) + 2^31, cell = 250 fixed units (1/4000 degree, the Hansen pixel), origin lon 100.0 lat -1.2, tile 8x8, Morton key 24 bits.
- Loss rasterisation (`src/rasterise.js`): centre sampling of `data/layers/layer_loss.geojson`. Result: 133,883 non-empty tiles, 3,842,842 loss cells (about 296 kha at 0.0772 ha per cell, consistent with the 295,913 ha in provenance.json).
- Poseidon2 Merkle tree depth 24 (`src/tree.js`), hash = `@aztec/bb.js` 5.0.0-nightly.20260324 (same nightly as the installed bb). Leaf Poseidon2([key, word]), empty leaf Poseidon2([0]), node Poseidon2([l, r]). Root R in `data/zk/manifest.json`: `0x1762323743d0105333a967d6d5cf9a3a490daf88a616d0f35707c97460a61f5c`, epoch 2024. Build takes about 15 s.
- `data/zk/tiles.bin` (1.6 MB, committed, sha256 in manifest) holds the tiles. The tree itself is regenerated (never stored).
- Witness builder (`src/witness.js`): vertices fixed point, salt, window origin, 4 words, 4 paths, public C R epoch, `toProverToml()`. Refuses with a `WitnessError` and clear message: more than 8 vertices, fewer than 3, outside the grid, plot not fitting one 2x2 tile window.
- Vector reference (`src/reference.js`): `vectorVerdict` uses `@geotrace/core` geometry (intersect area above MIN_OVERLAP_HA), `rasterVerdict` computes the circuit statement with exact integer arithmetic, boundary counts as inside.
- Prover and verifier wrappers (`src/prove.js`): nargo execute, bb write_vk, bb prove, bb verify.
- Tests: `npx vitest run` in packages/zk (see update below).

## Update: public input n_cells (circuit now has 4 public inputs: c, r, epoch, n_cells)
- `buildWitness` computes `n_cells` = number of 16x16-window cell centres inside the polygon, same rule as the circuit (exact integer, boundary inclusive, `insideFixed`). `toProverToml` emits `c, r, epoch, n_cells` first. `w.public.nCells`, `countCells()`, `signedArea2()` are exported.
- New refusals mirroring circuit asserts: `no-cell-centre` (n_cells >= 1) and `zero-area` (shoelace area2 != 0, e.g. a symmetric bow-tie).
- Tests: `npx vitest run` gives 17 passed (12 unit in `test/zk.test.js`, 4 end to end in `test/e2e.test.js`, skipped when nargo, bb or the circuit are missing). E2E covers prove and verify, n_cells as 4th public input in the proof, altered public input fails `bb verify`, wrong n_cells fails at execute, loss inside fails at execute.
- Circuit used: uncommitted working tree of `prototype/zk/spatial_noloss` (zk-circuit2), compiles with nargo. Not committed by me.

## ZK versus vector engine, 67 plot corpus
Data: `data/zk/compare-vector-vs-raster.json` (`node scripts/compare.mjs`), `data/zk/crosscheck.json` (`node scripts/crosscheck.mjs`, runs the real circuit).

| Stage | Count |
|---|---|
| Corpus plots | 67 |
| Refused by the witness builder | 7 |
| Comparable (ZK has a verdict) | 60 |
| Vector and ZK agree | 58 |
| Disagree | 2 |
| Circuit verdict equals raster verdict (proof or execute failure) | 60 of 60 |

Verdict split of the 60: both no-loss 32, both loss 26, vector loss but ZK no-loss 2, the reverse 0. Circuit accepted 34 (32 + the 2 disagreements), rejected 26. Median over 60 runs: nargo execute 389 ms, write_vk 531 ms, prove 1178 ms, verify about 7 ms.

Disagreements (both cause: raster boundary, sampling at cell centres):
- boundary_overlap-035: vector overlap 0.0244 ha with 1 loss polygon, 42 covered cells, 0 loss cells. The overlap is a sliver under one cell (0.077 ha) that contains no loss cell centre.
- boundary_overlap-037: vector overlap 0.0332 ha, 20 covered cells, 0 loss cells. Same cause.
Both are labelled Review in the corpus. The ZK proof would accept them as no-loss: a false negative of the 30 m raster for overlaps below one cell. The other 6 boundary_overlap plots with loss (overlap 0.033 to 0.205 ha) agree because at least one centre falls in the overlap.

Refused (7, all `invalid_geometry`, expected Fail), with vector verdict for reference:
- window overflow: invalid_geometry-058 (absurd extent, vector says loss; ZK cannot attest). Window overflow caused no other refusal: every valid corpus plot fits the 2x2 tile window.
- outside grid (south of lat -1.2): 057, 059 (vector no-loss).
- zero area: 052, 053, 054 (symmetric bow-ties) and 056. The circuit rejects them because of the area2 != 0 assert, not because of a simplicity check.

Findings worth stating in the paper:
- The circuit has no self-intersection check. A bow-tie with unequal lobes has non-zero shoelace area and would be proven under even-odd semantics. Only the zero-area bow-ties in the corpus are caught, by accident.
- invalid_geometry-055 (unclosed ring) passes both engines and the circuit: the ring is implicitly closed in the witness. Ring validity stays a Layer 1 concern outside the proof.
- Only one direction of error exists in this corpus: ZK is never stricter than the vector engine on valid plots; it misses sub-cell overlaps.

## Commands
- `npm install` (in prototype), `cd packages/zk`
- `node scripts/build-tree.mjs` rebuilds tiles.bin, manifest.json
- `node scripts/witness.mjs <corpus-id> [out.toml]`
- `node scripts/prove.mjs <corpus-id>` (needs `prototype/zk/spatial_noloss`)
- `node scripts/compare.mjs [out.json]`
- `node scripts/make-vectors.mjs` writes `packages/zk/vectors.zk-tiles.json` (12 Poseidon2 vectors)

## Reconciled with the circuit
- Field names (`c, r, epoch, n_cells, vertices_x, vertices_y, n, salt, tx0, ty0, words, paths`), commitment layout and the Poseidon2 vectors (`zk/vectors.json`) agree with the circuit: proofs verify end to end.
