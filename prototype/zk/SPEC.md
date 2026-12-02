# ZK spatial no-loss proof: shared spec (owner of this file: orchestrator)

Goal: prove, without revealing the plot, that no 30 m raster cell covered by a committed polygon is forest loss in dataset epoch E whose tile Merkle root is R.

## Parameters (do not change without telling the orchestrator)
- Field: BN254 scalar field (Noir Field). Toolchain: nargo 1.0.0-beta.21, bb 5.0.0-nightly.20260324. In this nargo, `std::hash::poseidon2::Poseidon2` is NOT in std. Use the `poseidon` library from noir-lang (dependency in Nargo.toml, pin a tag, record it) or `std::hash::poseidon2_permutation` wrapped in your own sponge. JS side must produce identical hashes (candidate: @aztec/bb.js poseidon2Hash matching the bb version, or a pure JS port). FIRST deliverable of every agent that hashes: a test vector file `zk/vectors.json` with at least 10 (inputs, hash) pairs that both Noir and JS reproduce.
- Grid: Hansen 30 m. Cell index (cx, cy) = integer lon/lat grid index at a fixed origin; fixed point coordinates = degrees * 1e6 rounded (i64 offset to u64 by adding 2^31 style offset, document it). Cell centre = fixed point centre of the cell.
- Tile: 8x8 cells, 64 bit word (bit (ty*8+tx) = 1 if loss). Window: 2x2 tiles = 16x16 cells, window origin tile (tx0, ty0) private.
- Tree: Poseidon Merkle over tiles ordered by Morton (z-order) key, depth 24 (key space 2^24 tiles for Riau), empty leaf = hash(0). Leaf = Poseidon(key, word). Root R public.
- Polygon: at most 8 vertices, closed implicitly, simple, fixed point, plot bbox must fit inside the 16x16 window. Commitment C = Poseidon(vertices padded with zeros, n_vertices, salt).
- Point in polygon: integer crossing number with exact integer arithmetic (no division), boundary convention: a cell centre exactly on an edge counts as INSIDE (conservative). State it in the circuit.
- Public inputs (in this order): C, R, epoch. Private: vertices, n, salt, window origin, 4 tile words, 4 Merkle paths.
- Loss raster tie rule (tile tree, `packages/zk/src/rasterise.js`): a cell is loss if its centre lies in a loss polygon, in 1e-5 degree fixed point, half open in both axes (an upward edge counts when y1 <= yc < y2, and the centre x must be in [x_left, x_right)). A centre exactly on a loss polygon edge is therefore inside on a lower or left edge and outside on an upper or right edge. This is NOT the plot polygon rule above (edge counts as inside). The layer is snapped to a 1e-5 degree grid, so about 2.8 percent of loss cells (136,018 of 4,781,486 in the committed build) sit exactly on an edge, and a floating point rasteriser (Shapely or similar) gives a different tile set and a different root R. An independent implementation must use exact integer arithmetic with this half open rule to reproduce the committed root.
- Output statement: for all 256 window cells with centre inside polygon, loss bit == 0.
- Nullifier for chain replay protection: N = Poseidon(C, escrowId) computed on chain by the wallet from the public C (not in the circuit).

## Files
- `zk/spatial_noloss/` Noir project (agent zk-circuit).
- `packages/zk/` JS tooling (agent zk-tiles).
- `contracts/src/zk/HonkVerifier.sol`, PolicyWallet changes (agent zk-chain).
- `zk/REPORT.md`, `eval/zk/` (agent zk-eval).
## Honest limits to preserve
Rasterised semantics, not vector geometry. 16x16 window (about 4 ha plots). Dataset root is a trust anchor. Tile retrieval can leak region of interest. Spatial conjunct only.
