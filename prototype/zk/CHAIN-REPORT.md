# ZK-CHAIN report: on-chain verification of the spatial no-loss proof

Branch zk-confidentiality. Circuit commit 06ba7fb (public inputs C, R, epoch, n_cells), tiles commit 483ae4f. Everything below was run on one machine on a local EVM. Sepolia deployment and one full ZK settlement were completed later in the `prototype/sepolia-e2e` worktree. See `../SEPOLIA-REPORT.md`.

## Versions
- nargo 1.0.0-beta.21, bb 5.0.0-nightly.20260324 (`bb --version`), forge 1.5.1-stable, solc 0.8.38 (from the build metadata), evm_version prague in `prototype/contracts`, cancun in `prototype/zk/aa`.
- Verifier: `bb write_solidity_verifier -t evm` (ZK Honk variant, `HonkVerifier`, `NUMBER_OF_PUBLIC_INPUTS = 12` = 4 circuit inputs + 8 pairing point inputs carried inside the proof, so the contract takes `bytes32[4]` public inputs).

## What was added
- `prototype/contracts/src/zk/HonkVerifier.sol`: generated, not edited. sha256 prefix 47a07c5e7cec182c.
- `PolicyWallet.settleWithProof(settlement, verdictLite, proof, publicInputs)` and `registerPlot`, `setEpochRoot`, `setZkVerifier` (all owner only, `setZkVerifier` and each epoch root once only). `validateUserOp` also accepts the new selector and runs the time independent checks there. The proof itself is verified at execution.
- Check order: owner or EntryPoint caller, expiry, validity window, 4 public inputs, ruleset pin, epoch valid (one way, as today), R == epochRoot[epoch], commitment registered, n_cells == registered count, payee whitelist, nullifier unused, then the verifier. The nullifier is keccak256(abi.encode(C, escrowId)) (SPEC says Poseidon, keccak is used because it is computed on chain and has no need to match the circuit).
- The oracle signature path `settle` is unchanged. All 95 earlier tests still pass.
- `VerdictLite` = (rulesetVersion, expiry). The expiry is declared by the submitter and is NOT signed, so on this path it only bounds when a prepared submission stays acceptable. There is no oracle on this path.

## Trust anchor and limits (must be stated in the paper)
- `registerPlot(C, n_cells)` is the only thing that ties a commitment to the real plot. The owner acting as registrar is trusted to register the commitment of the true polygon. The proof cannot detect a registration of a different, cleaner polygon. The circuit does not prove polygon simplicity (see CIRCUIT-REPORT).
- The epoch root R is set by the owner once per epoch. It is the dataset trust anchor.
- The proof is not bound to payee or amount. The owner or EntryPoint gate does that. Only the spatial conjunct is proven.
- Flipping one byte of the proof burns almost all forwarded gas: `test_revert_badProof` costs about 1.04 billion gas in the test (a malformed curve point makes a precompile consume all its gas, caught by try/catch as `InvalidProof`). Under a real gas limit this is an out of gas style failure of the verifier call, not a cheap revert. A bundler should simulate before including.

## Measurements
| Item | Value | Source |
|---|---|---|
| HonkVerifier runtime size, optimizer runs=200 (repo default) | 25,174 bytes, over EIP-170 (24,576) | `forge build`, out/HonkVerifier.json |
| runs=1, no via-IR | 24,244 bytes, fits (332 under the limit) | same, `FOUNDRY_OPTIMIZER_RUNS=1` |
| runs=1,200,1000000 with via-IR | does not compile: "Variable expr_mpos_20 is 1 too deep in the stack" | `FOUNDRY_VIA_IR=true forge build` |
| runs=1,000,000 no via-IR | 26,462 bytes, over | same |
| ZKTranscriptLib (linked, separate contract) | 6,108 bytes runtime, 1,257,541 deployment gas | `zk/aa` test log |
| HonkVerifier deployment gas | 4,888,765 (aa test) and 4,894,663 (contracts test, `test_gas_deployVerifier`) | forge |
| PolicyWallet runtime size | 12,271 bytes | out/PolicyWallet.json |
| verifier.verify, real proof | 3,162,425 gas | `test_gas_verifyOnly` |
| settleWithProof direct (owner call) | 3,256,952 gas | `test_gas_settleWithProof_direct` |
| settleWithProof via real v0.7.0 EntryPoint, handleOps inner | 2,685,807 gas | `zk/aa` test |
| same, estimated tx gas (21,000 + calldata + inner) | 2,857,435, calldata 10,276 bytes | `zk/aa` test |
| proof / public inputs / vk | 9,152 / 128 / 1,888 bytes | `ls -l` |

Notes. The direct and EntryPoint figures differ because the two test projects compile with different settings (contracts: runs=200, wallet cold in the measurement. aa: via-IR runs=1,000,000, wallet touched before) and the verifier artifact is the same runs=1 build in both. They are single runs, not a distribution. For comparison the oracle path costs 109,105 gas direct (`test_gas_settleDirect`), so the proof path is about 30 times more.
EIP-170: the verifier fits only with `optimizer_runs = 1` for that one file. This is configured with `additional_compiler_profiles` and `compilation_restrictions` in `prototype/contracts/foundry.toml`, other contracts keep runs=200. Because it fits, no Anvil size override was needed and contract size did not block a Sepolia deployment. Deployment needs the library `ZKTranscriptLib` deployed and linked first. Sepolia deployment used an explicit gas deployment script because the public RPC underestimated creation gas. The deployed verifier has 24,245 runtime bytes by `cast code`. One settlement used 4,403,718 gas on Sepolia.

## Tests (`forge test` in prototype/contracts: 113 passed, 0 failed, 6 suites. Earlier 95 plus 18 new in `test/PolicyWalletZk.t.sol`)
Happy path with a real proof, bad proof (last byte flipped), flipped public input byte (C flipped and registered, so only the proof can reject it), wrong root, superseded epoch, unregistered commitment, wrong n_cells, nullifier replay, wrong payee, expired, validity window too long, wrong ruleset, caller not owner or EntryPoint, wrong public input count, setters once and owner only, and three gas tests. Not tested: the userOp path with a bad proof (only the good path through the real EntryPoint), a flipped byte in R or n_cells reaching the verifier (the wallet rejects them first by design).

## Reproduce
```
cd prototype/zk/spatial_noloss
nargo compile && nargo execute
bb write_vk -b target/spatial_noloss.json -o target/vk -t evm
bb prove -b target/spatial_noloss.json -w target/spatial_noloss.gz -k target/vk/vk -t evm -o target/proof
bb verify -k target/vk/vk -p target/proof/proof -i target/proof/public_inputs -t evm
bb write_solidity_verifier -k target/vk/vk -t evm -o ../../contracts/src/zk/HonkVerifier.sol
xxd -p target/proof/proof | tr -d '\n' > ../fixtures/proof.hex
xxd -p target/proof/public_inputs | tr -d '\n' > ../fixtures/public_inputs.hex
cd ../../contracts && forge test
forge test --match-contract PolicyWalletZkTest --match-test gas_ -vv
FOUNDRY_OPTIMIZER_RUNS=1 FOUNDRY_VIA_IR=false forge build   # size sweep, change the two variables
cd ../zk/aa && forge test -vv      # needs ../../contracts/out built first
```
The proof was produced with `bb prove` directly (nargo execute then bb prove), not the JS prover wrapper, because `packages/zk` `toProverToml` was the older writer at the time and the committed `Prover.toml` already carries n_cells. Fixtures are the output of the final circuit: proof.hex sha256 prefix 7e81611dc943065b, public_inputs.hex df9cacc1f1c3e682. Public inputs: C 0x1d32efcb..a363, R 0x25046f3b..4245, epoch 2024, n_cells 4.

## Open problems
- Dataset root set by the owner (`setEpochRoot`); registration trust anchor (`registerPlot`).
- Bad-proof gas burn on the last 128 bytes (no gas cap was put on the verifier call).
- Deployed on Sepolia. `contracts/script/DeployZk.s.sol` ran successfully on a fresh local Anvil without any `--code-size-limit` override, and `scripts/sepolia-zk.mjs` deployed the same stack on Sepolia with explicit gas limits. It deployed `ZKTranscriptLib`, `HonkVerifier`, a mock entry point, `PolicyWallet` and an escrow. Addresses and transaction hashes for both chains are in `../SEPOLIA-REPORT.md`.

## Hardening and calldata gas fix (ZK-HARDEN)
- **Gas measurement fix (`PolicyWalletZk.t.sol`)**: Previously `test_gas_verifyOnly` (`3,162,425`) and `test_gas_settleWithProof_direct` (`3,256,952`) read `proof` from contract storage inside the `gasleft()` window (~290 cold SLOADs, inflating gas by ~0.65M). Copying `proof` and `pi` to memory before `gasleft()` passes them as calldata on the external call.
- **5th public input (`binding`)**: `PolicyWallet.settleWithProof` now requires `pi.length == 5` and `pi[4] == bytes32(uint256(keccak256(abi.encode(address(this), s.payee, s.amount, s.escrowId))) & ((1 << 253) - 1))` (masked to 253 bits so it is strictly `< 2^253 < BN254_FR_MODULUS`, matching Noir's `assert_max_bit_size::<253>()`), reverting with `WrongBinding` otherwise.
- **Tests**: `116 passed, 0 failed` in `prototype/contracts` (95 earlier + 21 in `PolicyWalletZk.t.sol`, adding `WrongBinding`, wrong amount, and cross-wallet replay tests). `RealEntryPointZkTest` in `prototype/zk/aa` passes (`1 passed`).

| Metric | Before (4 PI, storage SLOAD) | After (5 PI, calldata, `log_n=18`) |
|---|---|---|
| `HonkVerifier` runtime bytes (`runs=1`) | 24,244 | 24,244 |
| `PolicyWallet` runtime bytes (`runs=200`) | 12,271 | 12,575 |
| `verifier.verify` gas | 3,162,425 (inflated) | 2,588,982 |
| `settleWithProof` direct gas | 3,256,952 (inflated) | 2,681,457 |
| Real `EntryPoint` v0.7.0 inner / est. tx gas | 2,685,807 / 2,857,435 | 2,750,644 / 2,928,904 |
| Calldata bytes (EntryPoint `handleOps`) | 10,276 | 10,692 |
| Ratio vs. oracle path (`87,202` direct / `141,939` EntryPoint) | ~37.3x / ~20.1x (inflated) | ~30.8x direct / ~20.6x EntryPoint |
