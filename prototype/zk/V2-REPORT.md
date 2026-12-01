# ZK v2 report

Branch `zk-v2-circuit`. All circuit, witness builder, fixture, soundness, mutant, agreement, cost, unlinkability, EIP-170 size, tail byte flip, and verifier gas measurements are complete. `prototype/contracts` was not edited on this branch (owned by the contracts agent on `zk-v2-contracts`); contract size, tail byte flip, and verifier gas were measured in a throwaway copy at `prototype/eval/zk/work/v2-contracts` using the generated `prototype/zk/fixtures/HonkVerifier.sol` and the existing `PolicyWallet`.

## What changed
- Window enlarged from 2x2 tiles (16x16 cells) to 4x4 tiles (32x32 cells), vertex cap raised from 8 to 16, single profile.
- Public input `n_cells` replaced by `area_class` in `0..3` with bounds `1, 80, 176, 312, 1025` (quartiles of the 559 random plots that fit, rounded to multiples of 8). At most 2 bits leaked. Public input order: `C, R, epoch, area_class, binding`.

## Old versus new (measured, source in brackets)
| Item | v1 | v2 |
|---|---|---|
| Gates | 144,499 [CIRCUIT-REPORT.md] | 976,932 [eval/zk/out/cost.json] |
| ACIR opcodes | 91,811 [CIRCUIT-REPORT.md] | 635,002 [eval/zk/out/cost.json] |
| `write_vk` time, peak RSS | 0.46 s, 235.03 MiB [CIRCUIT-REPORT.md] | 3.87 s (3,873 ms), 1,445,532 KB (1.45 GB) [eval/zk/out/cost.json] |
| Prove time (5 polygons x 3) | 1.40 to 1.57 s [CIRCUIT-REPORT.md] | 7.30 to 7.73 s [eval/zk/out/cost.json] |
| Prove peak RSS (5 polygons x 3) | 290 to 301 MB [CIRCUIT-REPORT.md] | 1,559,684 to 1,575,600 KB (1.56 to 1.58 GB) [eval/zk/out/cost.json] |
| `bb verify` time | n/a | 8 to 9 ms [eval/zk/out/cost.json] |
| Proof bytes | 9,536 [CIRCUIT-REPORT.md] | 10,304 [eval/zk/out/cost.json] |
| Public input bytes | 160 (5 x 32 B) [CIRCUIT-REPORT.md] | 160 (5 x 32 B) [eval/zk/out/cost.json] |
| `HonkVerifier` runtime bytes (runs=1) | 24,244 [eval/zk/out/anvil-eip170.json] | 24,245 (initcode 24,573, margin 331 under 24,576 EIP-170; `ZKTranscriptLib` 6,108) [clean `forge build --sizes` in eval/zk/work/v2-contracts] |
| `HonkVerifier` deploy gas | n/a | 4,894,863 [forge test `PolicyWalletZkTest` in eval/zk/work/v2-contracts] |
| `verifier.verify` gas | n/a | 2,712,830 [forge test `PolicyWalletZkTest` in eval/zk/work/v2-contracts] |
| `settleWithProof` direct gas | 2,847,325 [eval/zk/out/anvil-gas.txt] | 2,805,483 (old `PolicyWallet`, 20/21 pass; `test_revert_wrongNCells` failed only on hardcoded 4 vs fixture `areaClass` 3) [forge test in eval/zk/work/v2-contracts] |
| Tail byte flip (5M gas cap) | 376 sampled, 0 accepted, 128 burned cap (pos 9408..9535) [eval/zk/out/proof-attacks.jsonl] | 389 sampled, 0 accepted, 128 burned cap (pos 10176..10303) [forge test `V2ByteFlipTest` in eval/zk/work/v2-contracts] |
| `nargo test` | 59 pass [CIRCUIT-REPORT.md] | 81 pass [nargo test --test-threads 2] |
| Corpus fit and agreement | 60 of 67 comparable (refused: `zero-area` 4, `outside-grid` 2, `window-too-large` 1), 32 bothNoLoss, 26 bothLoss, 2 vectorLossZkNoLoss, 0 zkLossVectorNoLoss, 60/60 circuitEqualsRaster [eval/zk/out/agree-v1.json] | 60 of 67 comparable (refused: `zero-area` 4, `outside-grid` 2, `window-too-large` 1), 32 bothNoLoss, 26 bothLoss, 2 vectorLossZkNoLoss, 0 zkLossVectorNoLoss, 60/60 circuitEqualsRaster [eval/zk/out/agree.json] |
| Random fit and agreement | 98 of 1,500 comparable (refused: `window-too-large` 1,128, `too-many-vertices` 267, `outside-grid` 7), 55 bothNoLoss, 41 bothLoss, 2 vectorLossZkNoLoss, 0 zkLossVectorNoLoss, 98/98 circuitEqualsRaster [eval/zk/out/agree-v1.json] | 559 of 1,500 comparable (refused: `window-too-large` 934, `outside-grid` 7, `too-many-vertices` 0), 258 bothNoLoss, 290 bothLoss, 11 vectorLossZkNoLoss, 0 zkLossVectorNoLoss, 559/559 circuitEqualsRaster [eval/zk/out/agree.json] |
| Random class split | n/a | 130 / 145 / 142 / 142 [eval/zk/out/v2-cell-distribution.json] |

All 11 false negatives on the 559 fitting random plots (and 2 on the 60 fitting corpus plots) have vector overlap between `0.0010` and `0.0607 ha`, below the `0.0772 ha` area of one 30 m cell, with zero loss cell centres inside the polygon (`eval/zk/out/agree.json`).

## Soundness and mutation suite
- Soundness (`eval/zk/out/soundness.json`): 66 cheats. No cheat expected to reject was accepted. Accepted by design: honest controls, `S02` (rebuilt tree, dataset root trust anchor), `S47` (epoch relabel).
- Mutants (`eval/zk/out/mutants.json`): 30 mutants (`M01` to `M30`) run against the cheat suite and `nargo test`:
  - Killed by cheats: 19 (`M01, M02, M03, M05, M06, M07, M09, M13, M17, M18, M19, M20, M21, M22, M23, M24, M25, M26, M28`).
  - Killed by `nargo test`: 2 (`M08`, `M12` after updating `m12_n_above_5_bits_fails` to `0x100000004`).
  - Survivors: 9 (`M04, M10, M11, M14, M15, M16, M27, M29, M30`).
  - Equivalent mutant analysis:
    - `M10` (drop `n >= 3`): **equivalent mutant**. For `n_u` in `{0, 1, 2}`, the shoelace `area2` sum is algebraically zero, so `assert(area2 != 0)` already rejects every `n_u < 3`.
    - `M14` (drop `tx0, ty0 < 4093`): **equivalent mutant**. `merkle::morton_key` calls `to_le_bits::<12>()` on `tx0 + 3` and `ty0 + 3` (at `t = 3` and `t = 12`), which together with the 12-bit range checks on `tx0` and `ty0` already forces `tx0 < 4093` and `ty0 < 4093`.
    - `M04` (drop `area2 != 0`): **not equivalent (genuine survivor)**. A degenerate polygon with all `n >= 3` vertices equal to a cell centre `(125, 125)` has `zero_i = true` on every edge, so `assert_simple` skips all edge checks, while `on_edge` marks that cell centre inside (`count = 1`, `area_class = 0`). Only `assert(area2 != 0)` rejects it.

## Unlinkability (`eval/zk/out/unlink.json`)
- Same plot (36 cells, class 0) proved under 3 salts: `publicInputWordsEqual` is `[false, true, true, true, true]`, with `8` of `322` identical 32-byte words (`0.0290` to `0.0307` equal bytes fraction).
- Same salt proved twice: `identicalProofBytes: false` (randomized prover).
- Different exact cell counts (`36` cells vs `64` cells) in the same area class (`0`): `publicInputWordsEqual` is `[false, true, true, true, true]` (identical public inputs apart from `C`).

## Reproduce
```bash
cd prototype/zk/spatial_noloss
nargo test --test-threads 2
nargo compile && nargo execute
bb gates --scheme ultra_honk -b target/spatial_noloss.json
bb write_vk --scheme ultra_honk -b target/spatial_noloss.json -o target/vk -t evm
bb prove --scheme ultra_honk -t evm -b target/spatial_noloss.json -w target/spatial_noloss.gz -k target/vk/vk -o target/proof
bb write_solidity_verifier -k target/vk/vk -t evm -o ../fixtures/HonkVerifier.sol

cd ../../eval/zk
nice -n 10 node agree.mjs
nice -n 10 node soundness.mjs
ONLY=M01,M02,M03 node mutants.mjs
nice -n 10 node cost.mjs
nice -n 10 node unlink.mjs
```

## Open problems
- `prototype/zk/fixtures/aa_proof.hex` and `aa_public_inputs.hex` are still v1 (9,536 bytes) and need regeneration once `zk-v2-contracts` merges `PolicyWallet` v2.
- `M04`, `M11`, `M16`, `M27`, `M29` remain non-equivalent or untested survivors in the mutant suite.
- `934` of `1,500` random plots still exceed the 4x4 tile (960 m x 960 m) window.
