# ZK v2 EntryPoint Measurement Report

Branch `paper-v2` in `/home/zidan/Documents/Github/thesis-paper-paperv2`.

## Setup and Commands

The `eth-infinitism` v0.7.0 `EntryPoint` test links against the compiled `HonkVerifier` and `ZKTranscriptLib` artifacts from `prototype/contracts` (where `HonkVerifier.sol` is compiled at the per-file `optimizer_runs = 1` profile without `via_ir`). Both commands below were run sequentially with `nice -n 10` on a local EVM (`cancun` in `prototype/zk/aa`, `prague` in `prototype/contracts`), not on a public network.

1. Build contract artifacts:
   `cd /home/zidan/Documents/Github/thesis-paper-paperv2/prototype/contracts && nice -n 10 forge build`
2. Run the real `EntryPoint` v0.7.0 test against the v2 fixtures (`prototype/zk/fixtures/aa_proof.hex` of 10,304 bytes and `prototype/zk/fixtures/aa_public_inputs.hex` of 160 bytes):
   `cd /home/zidan/Documents/Github/thesis-paper-paperv2/prototype/zk/aa && nice -n 10 forge test -vv`

Result: `RealEntryPointZkTest::test_realEntryPoint_settleWithProof` passed (1 passed, 0 failed, 0 skipped). No edits to `prototype/zk/aa/test/RealEntryPointZk.t.sol` were required because `registerPlot(pi[0], uint8(uint256(pi[3])))` already passes `areaClass = 0` from `aa_public_inputs.hex`.

## Measured vs Estimated Figures

| Metric | v2 Value | v1 Value | Kind | Source |
| --- | --- | --- | --- | --- |
| `ZKTranscriptLib` deploy gas | 1,257,541 | 1,257,541 | Measured in-EVM `gasleft()` delta | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| `ZKTranscriptLib` runtime bytes | 6,108 | 6,108 | Measured bytecode length | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| `HonkVerifier` deploy gas | 4,888,965 | 4,888,765 | Measured in-EVM `gasleft()` delta | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| `HonkVerifier` runtime bytes | 24,245 | 24,244 | Measured bytecode length | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| `handleOps` inner gas | 2,875,667 | 2,750,644 | Measured in-EVM `gasleft()` delta (not a live network tx receipt) | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| `handleOps` calldata bytes | 11,460 | 10,692 | Measured ABI encoded length (`cd.length`) | `cd prototype/zk/aa && nice -n 10 forge test -vv` |
| Calldata gas | 169,668 | 157,260 | Exact formula (`4 * zero_bytes + 16 * nonzero_bytes`) | `RealEntryPointZkTest::_calldataGas(cd)` |
| Estimated tx gas | 3,066,335 | 2,928,904 | Estimate (`21,000` intrinsic + `169,668` calldata + `2,875,667` inner gas) | `cd prototype/zk/aa && nice -n 10 forge test -vv` |

Notes on measurement kind:
1. `handleOps` inner gas (`2,875,667`) and `handleOps` calldata bytes (`11,460`) are measured directly from the local `forge test` execution of `ep.handleOps(ops, payable(bundler))`. Because `forge test` measures `gasleft()` around the call inside the test EVM rather than submitting an outer Ethereum transaction, `2,875,667` is an in-EVM call delta rather than an on-chain transaction receipt.
2. Estimated tx gas (`3,066,335`) is an estimate constructed by adding the 21,000 base transaction intrinsic gas, the calldata gas (`169,668`, computed as 4 gas per zero byte and 16 gas per nonzero byte of the 11,460 byte `handleOps` calldata), and the measured `handleOps` inner gas (`2,875,667`).

## Ratios Against Oracle Baselines

The oracle signature path (`settle`) did not change in ZK v2, so the existing oracle baselines are retained:
1. Existing 7-run EntryPoint medians: `141,939` (deposit-prefund receipt gasUsed) and `147,944` (wallet-prefund receipt gasUsed), both receipt gasUsed, not inner gas.
2. Existing direct oracle receipt: `87,202`.
3. Existing `forge` direct delta (`test_gas_settleDirect` in-function gas): `87,789`.

| Baseline | Baseline Value | v2 Inner Gas (`2,875,667`) Ratio | v2 Estimated Tx Gas (`3,066,335`) Ratio |
| --- | --- | --- | --- |
| Oracle EntryPoint 7-run median (deposit-prefund receipt gasUsed) | 141,939 | 20.26x | 21.60x |
| Oracle EntryPoint 7-run median (wallet-prefund receipt gasUsed) | 147,944 | 19.44x | 20.73x |
| Oracle direct receipt | 87,202 | 32.98x | 35.16x |
| Oracle `forge` delta (`test_gas_settleDirect`) | 87,789 | 32.76x | 34.93x |
