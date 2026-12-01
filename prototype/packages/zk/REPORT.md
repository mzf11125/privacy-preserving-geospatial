# zk-tiles report

Branch zk-confidentiality. Scope: `prototype/packages/zk`, `prototype/data/zk` (plus the workspace lockfile entry).

## Done (measured by the commands below)
- Grid and conventions (`src/grid.js`): fixed point = round(deg*1e6) + 2^31, cell = 250 fixed units (1/4000 degree, the Hansen pixel), origin lon 100.0 lat -1.2, tile 8x8, Morton key 24 bits.
- Loss rasterisation (`src/rasterise.js`): centre sampling of `data/layers/layer_loss.geojson`. Result: 133,883 non-empty tiles, 3,842,842 loss cells (about 296 kha at 0.0772 ha per cell, consistent with the 295,913 ha in provenance.json).
- Poseidon2 Merkle tree depth 24 (`src/tree.js`), hash = `@aztec/bb.js` 5.0.0-nightly.20260324 (same nightly as the installed bb). Leaf Poseidon2([key, word]), empty leaf Poseidon2([0]), node Poseidon2([l, r]). Root R in `data/zk/manifest.json`: `0x1762323743d0105333a967d6d5cf9a3a490daf88a616d0f35707c97460a61f5c`, epoch 2024. Build takes about 15 s.
- `data/zk/tiles.bin` (1.6 MB, committed, sha256 in manifest) holds the tiles. The tree itself is regenerated (never stored).
- Witness builder (`src/witness.js`): vertices fixed point, salt, window origin, 4 words, 4 paths, public C R epoch, `toProverToml()`. Refuses with a `WitnessError` and clear message: more than 8 vertices, fewer than 3, outside the grid, plot not fitting one 2x2 tile window.
- Vector reference (`src/reference.js`): `vectorVerdict` uses `@geotrace/core` geometry (intersect area above MIN_OVERLAP_HA), `rasterVerdict` computes the circuit statement with exact integer arithmetic, boundary counts as inside.
- Prover and verifier wrappers (`src/prove.js`): nargo execute, bb write_vk, bb prove, bb verify.
- Tests: `npx vitest run` in packages/zk (11 tests, all pass).

## Corpus comparison (`node scripts/compare.mjs out.json`)
67 corpus plots: 64 comparable, 3 refused (two lie south of the grid origin lat -1.2, one spans an absurd latitude range (invalid_geometry-058), all `invalid_geometry`). Of 64, 62 agree between vector and raster. 2 disagree (boundary_overlap-035 and -037): the vector engine finds overlap of 0.024 and 0.033 ha, but no loss cell has its centre inside the plot. This is the expected rasterised semantics gap, to be reported as a limit.

## Commands
- `npm install` (in prototype), `cd packages/zk`
- `node scripts/build-tree.mjs` rebuilds tiles.bin, manifest.json
- `node scripts/witness.mjs <corpus-id> [out.toml]`
- `node scripts/prove.mjs <corpus-id>` (needs `prototype/zk/spatial_noloss`)
- `node scripts/compare.mjs [out.json]`
- `node scripts/make-vectors.mjs` writes `packages/zk/vectors.zk-tiles.json` (12 Poseidon2 vectors)

## Assumed, not yet verified against the circuit
- Hash input conventions: C = Poseidon2([x0,y0,...,x7,y7 zero padded, n, salt]) with x,y interleaved. Prover.toml field names (`vertices_x`, `vertices_y`, `c`, `r`, ...) are my guess from SPEC. Both must be reconciled with the circuit agent.
- Whether Noir's poseidon library or `poseidon2_permutation` sponge equals bb.js `poseidon2Hash` (the shared `zk/vectors.json` test is wired in `test/zk.test.js` and runs automatically when the file exists).
