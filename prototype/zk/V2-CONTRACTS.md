# ZK v2 Contracts Report

Branch: `zk-v2-contracts`
Worktree: `/home/zidan/Documents/Github/thesis-paper-zkv2-contracts`

## Change List

1. `prototype/contracts/src/PolicyWallet.sol`
   * Replaced `mapping(bytes32 => uint32) public registeredCells` with `mapping(bytes32 => uint8) public registeredClass`, storing `areaClass + 1` so `0` remains a distinct unregistered sentinel and `areaClass = 0` is valid.
   * Added `uint8 internal constant MAX_AREA_CLASS = 3`.
   * Updated `registerPlot(bytes32 commitment, uint8 areaClass)` to reject `areaClass > 3` with `AreaClassOutOfRange(uint8 areaClass)`, store `areaClass + 1`, and emit `PlotRegistered(commitment, areaClass)`.
   * Updated `event PlotRegistered(bytes32 indexed commitment, uint8 areaClass)` to carry the commitment and coarse class only.
   * Replaced `WrongCellCount(uint256 given, uint32 expected)` and `ZeroCells()` with `WrongAreaClass(uint256 given, uint8 expected)` and `AreaClassOutOfRange(uint8 areaClass)`.
   * Updated `_checkProofStatic` to require `stored = registeredClass[pi[0]]` nonzero (`UnregisteredCommitment`), compute `expected = stored - 1`, and require `uint256(pi[3]) == expected` (`WrongAreaClass`).
   * Preserved all other ordered checks, nullifier computation, 253 bit binding check, and ERC 4337 `validateUserOp` behavior.

2. `prototype/contracts/script/DeployZk.s.sol`
   * Updated `run()` to validate `uint256(pi[3]) <= 3` and call `w.registerPlot(pi[0], uint8(areaClassRaw))`.

3. `prototype/contracts/test/PolicyWalletZk.t.sol`
   * Added `MockHonkVerifier` implementing `IHonkVerifier` so `settleWithProof` tests run against the v2 public input layout `(C, R, epoch, areaClass, binding)` while real circuit fixtures still use v1 `n_cells`.
   * Added tests: `test_happyPath_mockProof_areaClassZero`, `test_happyPath_allAreaClasses`, `test_revert_areaClassOutOfRange`, `test_event_plotRegistered_carriesClassOnly`, `test_revert_wrongAreaClass`, and `test_revert_twoPlotsDifferentClassesCannotShareC`.
   * Updated `test_revert_unregisteredCommitment` to verify that `areaClass = 0` still reverts with `UnregisteredCommitment` when `C` is not registered.
   * Kept `test_gas_verifyOnly_legacyFixture` and `test_gas_deployVerifier` exercising the real `HonkVerifier` on the existing v1 fixtures.

## Public Input Order

The five public inputs expected by `PolicyWallet._checkProofStatic` are ordered as `(C, R, epoch, areaClass, binding)`:

1. `pi[0]`: `C`, plot commitment checked against `registeredClass[C]` (stored as `areaClass + 1`, where `0` means unregistered).
2. `pi[1]`: `R`, loss raster Merkle root checked against `epochRoot[epoch]`.
3. `pi[2]`: `epoch`, dataset epoch checked to fit in `uint64` and be valid in `epochValid[epoch]`.
4. `pi[3]`: `areaClass`, coarse parcel area class in `0..3` checked against `registeredClass[C] - 1`.
5. `pi[4]`: `binding`, 253 bit masked `keccak256(abi.encode(wallet, payee, amount, escrowId))`.

## Test Counts

Command run: `cd /home/zidan/Documents/Github/thesis-paper-zkv2-contracts/prototype/contracts && nice -n 10 forge test --summary`

| Test Suite | Passed | Failed | Skipped |
| --- | --- | --- | --- |
| `AttestationLedgerTest` | 9 | 0 | 0 |
| `PlotRegistryTest` | 34 | 0 | 0 |
| `PolicyWalletTest` | 49 | 0 | 0 |
| `PolicyWalletZkTest` | 25 | 0 | 0 |
| `VectorsTest` | 2 | 0 | 0 |
| `NaivePolygonGasTest` | 1 | 0 | 0 |
| Total | 120 | 0 | 0 |

All 23 `settleWithProof` tests in `PolicyWalletZkTest` are pending real v2 circuit fixtures and currently run against `MockHonkVerifier`. The remaining 2 tests in `PolicyWalletZkTest` (`test_gas_verifyOnly_legacyFixture` and `test_gas_deployVerifier`) run against `HonkVerifier`.

## Rewiring When Circuit Fixtures Land

The existing `prototype/zk/fixtures/public_inputs.hex` encodes `pi[3] = 4` (`n_cells` in v1), which `PolicyWallet.registerPlot` rejects because `areaClass > 3`. Once the `zkv2-circuit` branch lands updated `HonkVerifier.sol`, `prototype/zk/fixtures/proof.hex`, and `prototype/zk/fixtures/public_inputs.hex`:

1. In `PolicyWalletZkTest.setUp()`, instantiate `HonkVerifier` instead of `MockHonkVerifier`, pass `address(verifier)` to `wallet.setZkVerifier(...)`, load `proof` and `pi` directly from `../zk/fixtures/proof.hex` and `../zk/fixtures/public_inputs.hex` without overwriting `pi[3]`, and register `wallet.registerPlot(pi[0], uint8(uint256(pi[3])))`.
2. Update `test_happyPath_mockProof_areaClassZero` (or rename to `test_happyPath_realProof`) to assert `registeredClass(pi[0]) == uint8(uint256(pi[3])) + 1` for the fixture's `areaClass`.
3. Update `test_revert_wrongAreaClass` to register a different valid class (`(uint8(uint256(pi[3])) + 1) % 4`) so the mismatch is checked against the real proof.
4. Update `test_gas_settleWithProof_mockVerifier` and `test_gas_verifyOnly_legacyFixture` to measure `HonkVerifier` with the v2 fixtures, and remove `MockHonkVerifier` if no longer needed for multi class tests.
