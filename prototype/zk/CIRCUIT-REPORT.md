# ZK-CIRCUIT report: spatial no-loss Noir circuit

Branch zk-confidentiality. Project: `prototype/zk/spatial_noloss/`. Spec: `prototype/zk/SPEC.md`. No parameter was changed.

## Versions (from `nargo --version`, `bb --version`)
- nargo 1.0.0-beta.21 (noirc 1.0.0-beta.21+89a0f0faf3a5f1273c8ac4843b7877882437e277)
- bb 5.0.0-nightly.20260324 (CLI), Honk target `evm`
- No Noir dependencies. Poseidon2 is a local sponge (`src/poseidon.nr`) over `std::hash::poseidon2_permutation`: rate 3, capacity 1, IV = len * 2^64 in state[3], one permutation per 3-element block (an empty input gives one permutation).

## Hash vectors (first deliverable)
`prototype/zk/vectors.json` holds 12 (inputs, hash) pairs. They were produced by paper-zktiles (`@aztec/bb.js` 5.0.0-nightly.20260324, `packages/zk/vectors.zk-tiles.json`) and all 12 are asserted in Noir by `poseidon::vec_0..11` (`nargo test poseidon`, all pass). The Noir sponge therefore equals the JS hash for 1, 2, 3, 4 and 18 inputs and for values near the field modulus. The JS-built sample witness also solved in Noir, so tree, commitment and Morton conventions agree end to end.

## What the circuit proves
Public: `c`, `r`, `epoch`, `n_cells` (in this order). Private: `vertices_x[8]`, `vertices_y[8]`, `n`, `salt`, `tx0`, `ty0`, `words[4]`, `paths[4][24]` (names match `toProverToml` in packages/zk).
1. `c = Poseidon2([x0,y0,...,x7,y7,n,salt])`, 3 <= n <= 8, padding vertices must be 0.
2. Window origin tile (tx0, ty0) < 4095. Every vertex must lie inside the 4000 x 4000 fixed unit window (16 cells of 250).
3. For each of the 4 window tiles (j = ty_local*2 + tx_local) the Morton key is derived in circuit and `Leaf(key, word)` is a member of the depth 24 tree under `r`.
4. For all 256 window cells whose centre is inside the polygon the loss bit is 0. Inside = exact integer crossing number, no division. Boundary: a centre exactly on an edge or vertex counts as INSIDE (stated in `src/main.nr`).
5. `n_cells` (soundness fix): the circuit counts the window cells whose centre is inside the polygon and asserts the count equals the public `n_cells`, with `n_cells >= 1`. A polygon covering no cell centre therefore proves nothing and is rejected, and the verifier sees how many cells the claim covers.
6. Non zero area: twice the shoelace signed area of the n active vertices must be non zero. A zero area polygon (all vertices collinear, or net signed area cancelling) is rejected even if it passes through cell centres.
7. `epoch` is only range checked (32 bits). It is a public input the verifier checks against the dataset epoch. The circuit does not tie it to R (R is the epoch's root by construction).

## Decisions the orchestrator and other agents must know
- **Zero word = empty leaf.** SPEC says empty leaf = hash(0) and leaf = Poseidon(key, word). A tile with word 0 is absent from the tree, so the circuit uses `Poseidon2([0])` for word 0 and `Poseidon2([key, word])` otherwise (`merkle::leaf_hash`). The JS builder must never store a zero word (it does not today). Found by running the JS witness through Noir.
- Window membership is stricter than a cell bbox: each vertex coordinate must be inside the window in fixed point, not only its cell.
- **Limit, not enforced: polygon simplicity.** The commitment binds whatever polygon the prover chose. The circuit does not check non self intersection. A self intersecting polygon with non zero net area passes (test `self_intersecting_polygon_passes_the_circuit`; the cells it marks inside follow the crossing parity rule, so a loss cell in a lobe still fails, test `self_intersecting_polygon_loss_in_a_lobe_still_fails`, but the polygon need not match the plot boundary). A symmetric bowtie is rejected only because its net area is 0 (`symmetric_bowtie_fails`), which is an accident, not a simplicity check. Simplicity stays a witness side precondition (SPEC) and must be checked off circuit or by the registry. Repeated vertices are accepted. Zero area polygons are rejected.
- Edge case: `n` must equal the count of non zero padded vertices only by the commitment, not by an extra check.

## Tests (`nargo test`, 42 pass: 12 hash vectors, 30 circuit tests)
compliant plot (even and odd window origin), loss cell inside (same tile and across a tile boundary), loss on a vertex, loss on an edge, loss in window but outside polygon (passes, other tiles fully lossy), bbox outside window (x and y), collinear extra vertex (pass and fail variants), all collinear polygon (now always fails: zero area, with loss on or off the line and through cell centres), zero area covering no centre, `n_cells` too high, too low, zero, correct, tiny polygon covering no centre, self intersecting polygon passes (limit), symmetric bowtie fails (zero net area), repeated vertex, wrong Merkle path, wrong tile word, wrong commitment, wrong root, wrong salt, wrong window origin. `should_fail` tests only differ from a passing twin by the single tampered field, but they check "some constraint fails", not which one.

## Measurements (one machine, 16 threads, `nproc` = 16, single sample witness)
| Item | Value | Source |
|---|---|---|
| ACIR opcodes | 72,041 | `nargo info` |
| Circuit size (UltraHonk gates) | 119,178 | `bb gates` |
| write_vk time / peak RSS | 0.46 s / 188 MB | `/usr/bin/time -v` |
| prove time (3 runs) | 1.04, 1.07, 1.03 s | `/usr/bin/time -v` |
| prove peak RSS | 222 MB (222,308 / 221,792 / 221,944 kB) | `/usr/bin/time -v` |
| proof size | 9,152 bytes | `ls -l target/proof/proof` |
| public inputs | 128 bytes (4 fields, 32 bytes each) | `ls -l` |
| vk size | 1,888 bytes | `ls -l target/vk/vk` |
| verify | OK; flipping the last bit of the public inputs fails ("verification failed at reduction step") | `bb verify` |

Sample: 8 vertex polygon near lon 100.1, lat -1.1, window tiles (49,50)..(50,51), built by `packages/zk` (synthetic tiles incl. loss tiles inside the window but outside the polygon). `Prover.toml` is committed. Its `n_cells = 4` was computed by hand with an independent Python implementation of the same crossing number rule on the committed vertices, because the witness builder in `packages/zk` (outside this commit scope) does not emit `n_cells` yet; `nargo execute` accepts it, which cross checks the count against the circuit. `packages/zk` `toProverToml` still needs an `n_cells` field. The timings are for this witness only, not a distribution. Prove time does not depend on the witness for a fixed circuit, peak memory was not varied.

## Reproduce
```
cd prototype/zk/spatial_noloss
nargo test
nargo compile && nargo execute
bb gates -b target/spatial_noloss.json
bb write_vk -b target/spatial_noloss.json -o target/vk -t evm
/usr/bin/time -v bb prove -b target/spatial_noloss.json -w target/spatial_noloss.gz -k target/vk/vk -t evm -o target/proof
bb verify -k target/vk/vk -p target/proof/proof -i target/proof/public_inputs -t evm
```
Solidity verifier (for zk-chain): `bb write_solidity_verifier -k target/vk/vk -t evm -o ...` was NOT run here.

## Open problems
- Simplicity of the polygon is now enforced in-circuit (`geometry::assert_simple`).
- Only one sample was timed in the original run; `prototype/eval/zk/out/cost.json` adds 5 polygons.
- Solidity verifier size and gas are measured in `CHAIN-REPORT.md`.

## Hardening update (ZK-HARDEN)
- **Polygon simplicity (`geometry::assert_simple`)**: For all pairs of non-adjacent active edges among the `n` real edges, exact integer orientation and segment-intersection checks reject any crossing, touching, or collinear overlap; adjacent edges reject collinear fold-back (`dot > 0`) while still allowing repeated adjacent vertices (`degenerate_repeated_vertex`).
- **5th public input (`binding`)**: `main` now takes `c, r, epoch, n_cells, binding` (`binding.assert_max_bit_size::<253>()`), binding the proof to `(wallet, payee, amount, escrowId)` on-chain.
- **Tests (`nargo test`)**: 59 passed, 0 failed (42 existing with `self_intersecting_polygon_passes_the_circuit` flipped to `self_intersecting_polygon_fails`, plus 17 new tests covering simplicity, `binding`, and mutant killers).
- **Hardened measurements (`target/spatial_noloss.json`, `eval/zk/out/cost.json`)**:
  - ACIR opcodes: `91,811` (up from `72,041`)
  - UltraHonk gates (`bb gates`): `144,499` (up from `119,178`, `log_n` moves from 17 to 18)
  - `write_vk` peak memory: `235.03 MiB` (`bb write_vk`)
  - Prove time (5 polygons, `eval/zk/out/cost.json`): `1.40` to `1.57 s` (up from `0.96` to `1.06 s`), peak RSS `290` to `301 MB`
  - Proof size: `9,536 bytes` (up from `9,152 bytes` due to `log_n = 18`)
  - Public inputs: `160 bytes` (5 fields, up from `128 bytes`)
  - `vk` size: `1,888 bytes` (unchanged)
