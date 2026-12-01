# ZK Draft Notes (`paper/zk-section-draft.tex`)

This file documents the `TODO` markers in `paper/zk-section-draft.tex` on branch `zk-confidentiality` and the exact result files that fill them.

## Status of TODO Markers

1. **`TODO-CHAIN` (Resolved)**
   - **Filled from**: `prototype/zk/CHAIN-REPORT.md`
   - **Contents integrated**:
     - Twelve ordered `settleWithProof` checks and `validateUserOp` time-independent check split
     - `HonkVerifier.sol` deployed runtime size of 24,244 bytes (332 bytes under the 24,576-byte EIP-170 limit) achieved only with per-file `optimizer_runs = 1` and no `via-IR`, linked to `ZKTranscriptLib` (6,108 bytes runtime)
     - Local EVM gas: `verifier.verify` 3,162,425 gas, direct `settleWithProof` 3,256,952 gas, real v0.7.0 `EntryPoint` `handleOps` inner 2,685,807 gas (estimated tx gas 2,857,435 with 10,276 bytes calldata)
     - 113 `forge test` cases passing across 6 suites (95 existing plus 18 in `PolicyWalletZk.t.sol`)
     - Replay nullifier `keccak256(abi.encode(C, escrowId))`, `registerPlot(C, n_cells)` trust anchor, bad-proof gas burn (~1.04 billion gas in `test_revert_badProof`), and no Sepolia deployment

2. **`TODO-RESULTS` (Resolved)**
   - **Filled from**: `prototype/zk/REPORT.md` (and `prototype/eval/zk/out/agree.json`, `soundness.json`, `mutants.json`, `unlink.json`)
   - **Contents integrated**: 60/67 corpus comparable (89.6%, 2 sub-cell disagreements), 98/1,500 random comparable (1,402 refused = 93.5%, 2 sub-cell disagreements), 44/46 genuine cheats rejected in-circuit (`S21` rejected, `S02`/`S47` blocked on-chain), 13/22 mutants caught by `nargo test` (plus `M07` by `S44`), and two-salt unlinkability test.

## Proof Path vs. Oracle Signature Path Gas Ratio Arithmetic

Source numbers:
- From `prototype/zk/CHAIN-REPORT.md`:
  - `settleWithProof` direct (owner call, `runs=200` wallet): `3,256,952` gas
  - `settleDirect` (oracle path in `PolicyWalletZkTest`): `109,105` gas
  - `settleWithProof` via real v0.7.0 `EntryPoint` (`via-IR` `runs=1,000,000` wallet, `handleOps` inner): `2,685,807` gas
  - `settleWithProof` via real v0.7.0 `EntryPoint` (estimated tx gas: `21,000` + calldata + inner): `2,857,435` gas
- From `paper/main.tex` and `prototype/REPORT.md` (oracle signature path):
  - `settle` direct (owner call, median): `87,202` gas
  - `settle` via `MockEntryPoint` (median): `112,558` gas
  - `settle` via real v0.7.0 `EntryPoint` (deposit prefund, median tx gas): `141,939` gas
  - `settle` via real v0.7.0 `EntryPoint` (wallet prefund, median tx gas): `147,944` gas

Ratios:
- Direct `settleWithProof` vs. `PolicyWalletZkTest` `settleDirect`: `3,256,952 / 109,105 = 29.85x` (about 30x)
- Direct `settleWithProof` vs. `MockEntryPoint` oracle `settle`: `3,256,952 / 112,558 = 28.94x` (about 29x)
- Direct `settleWithProof` vs. direct oracle `settle` (`main.tex` / `REPORT.md`): `3,256,952 / 87,202 = 37.35x`
- Real `EntryPoint` `settleWithProof` (tx estimate) vs. real `EntryPoint` oracle `settle` (deposit prefund): `2,857,435 / 141,939 = 20.13x`
- Real `EntryPoint` `settleWithProof` (tx estimate) vs. real `EntryPoint` oracle `settle` (wallet prefund): `2,857,435 / 147,944 = 19.31x`
- Real `EntryPoint` `settleWithProof` (inner) vs. real `EntryPoint` oracle `settle` (deposit prefund): `2,685,807 / 141,939 = 18.92x`

Summary statement in `paper/zk-section-draft.tex`: the proof path costs roughly 25 to 30 times the oracle signature path (comparing direct `settleWithProof` against `settleDirect` at 29.85x, `MockEntryPoint` at 28.94x, and real `EntryPoint` around 20x, with direct-to-direct against `REPORT.md` reaching 37.35x due to different test-suite compiler settings and warm/cold slot state).

## Verification Notes

- `paper/main.tex` was not modified.
- All cited bibliography keys (`ernstberger2025zklp`, `lee2025spatial`, `noir2026docs`, `aztec2026bb`, `aztec2026uhonk`, `grassi2023poseidon2`, `erc4337`, `aztec2026bbsolidity`, `eip170`) are marked `VERIFIED` in `lit/refs-B.bib`.
