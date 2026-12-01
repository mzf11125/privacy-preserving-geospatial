# ZK v2 integration report

Branch `zk-v2-integrate` in `/home/zidan/Documents/Github/thesis-paper-zkv2`.

## What was merged
1. `zk-v2-circuit`: 4x4 tile window (32x32 cells), 16 vertices, `area_class` in `0..3` public input, `HonkVerifier.sol`, `proof.hex` (10,304 bytes), and `public_inputs.hex` (160 bytes, order `C, R, epoch, area_class, binding`).
2. `zk-v2-contracts`: `PolicyWallet.sol` updated for `registeredClass` (`areaClass + 1` so `0` stays unregistered), `DeployZk.s.sol`, and `PolicyWalletZk.t.sol`.
3. `zk-v2-tiles`: `tile-source.js` (direct, aligned chunk, decoy-batched chunk, and mirror fetch modes), `tile-privacy.test.js`, `measure-tile-privacy.mjs`, and `TILE-PRIVACY.md`.

## Resolved conflict and 4x4 generalization
- Resolved the merge conflict in `prototype/packages/zk/src/witness.js`: kept the v2 4x4 window (`G.N_WINDOW_TILES`, `G.WINDOW_TILES`), `areaClass` public input, and `nCells` private field, while keeping the `ctx.tileSource` fetch branch.
- Generalized `prototype/packages/zk/src/tile-source.js` (`windowKeys` and `minBatch` check for `decoy` mode) and `prototype/packages/zk/test/tile-privacy.test.js` (`G.N_WINDOW_TILES` leaf verification loop) from the 2x2 window to the 4x4 window.

## Contract and fixture rewiring
- Copied `prototype/zk/fixtures/HonkVerifier.sol` to `prototype/contracts/src/zk/HonkVerifier.sol`.
- Rewired `prototype/contracts/test/PolicyWalletZk.t.sol` so `setUp()` and all main `settleWithProof` tests run against the real `HonkVerifier` and v2 fixtures (`proof.hex` 10,304 bytes, `public_inputs.hex` 160 bytes, `areaClass = 3`). Kept `MockHonkVerifier` only for the two synthetic multi-class tests (`test_happyPath_allAreaClasses` and `test_revert_twoPlotsDifferentClassesCannotShareC`).
- Fixed `test_revert_wrongAreaClass`, `test_revert_flippedPublicInputByte_inC`, and `test_revert_otherWallet_binding` to use `uint8(uint256(pi[3]))` from the v2 fixture.
- Regenerated `prototype/zk/fixtures/aa_proof.hex` (10,304 bytes) and `prototype/zk/fixtures/aa_public_inputs.hex` (160 bytes, `areaClass = 0`) using the `packages/zk` witness builder and `bb prove` for the `RealEntryPointZkTest` binding.

## Final test counts
| Suite | Command | Passed | Failed | Skipped |
|---|---|---|---|---|
| Noir circuit | `cd prototype/zk/spatial_noloss && nice -n 10 nargo test --test-threads 2` | 81 | 0 | 0 |
| Foundry contracts | `cd prototype/contracts && nice -n 10 forge test --summary` | 122 | 0 | 0 |
| `packages/zk` | `cd prototype/packages/zk && npx vitest run` | 23 | 0 | 0 |
| `packages/core` | `cd prototype/packages/core && npm test` | 132 | 0 | 0 |
| `packages/oracle` | `cd prototype/packages/oracle && npm test` | 19 | 0 | 0 |

Foundry per-suite breakdown (`forge test --summary`): `AttestationLedgerTest` 9, `PlotRegistryTest` 34, `PolicyWalletTest` 49, `PolicyWalletZkTest` 27, `VectorsTest` 2, `NaivePolygonGasTest` 1.

## Final gas and size numbers
| Measurement | Value | Source command |
|---|---|---|
| `HonkVerifier` runtime size (runs=1) | 24,245 bytes (margin 331 under 24,576 EIP-170) | `cd prototype/contracts && forge build --sizes` |
| `HonkVerifier` deploy gas | 4,894,863 | `cd prototype/contracts && forge test --match-contract PolicyWalletZkTest -vv` |
| `verifier.verify` gas | 2,712,830 | `cd prototype/contracts && forge test --match-contract PolicyWalletZkTest -vv` |
| `wallet.settleWithProof` direct gas | 2,805,604 | `cd prototype/contracts && forge test --match-contract PolicyWalletZkTest -vv` |
| Tail byte flip on real wallet (5M gas cap) | 160 tail bytes tested (`10144..10303`), 0 accepted, 128 burned cap (`10176..10303`) | `cd prototype/contracts && forge test --match-contract PolicyWalletZkTest -vv` (`test_tailByteFlips_onRealWallet`) |
| Head and stride byte flips on real wallet (5M gas cap) | 103 sampled (`pos < 64` or `pos % 256 == 0`), 0 accepted, 0 burned cap | `cd prototype/contracts && forge test --match-contract PolicyWalletZkTest -vv` (`test_headAndStrideByteFlips_onRealWallet`) |

## Open items
- `prototype/zk/aa/test/RealEntryPointZk.t.sol` failed to compile because `prototype/eval/vendor/aa` (`@aa/core/EntryPoint.sol`) is not present in this worktree. `aa_proof.hex` and `aa_public_inputs.hex` are regenerated and ready to test where `vendor/aa` is present.
