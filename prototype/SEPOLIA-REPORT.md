# SEPOLIA report: end to end verification attempt

Worktree `prototype/sepolia-e2e` from `origin/main` commit `07f73ea`. All numbers below come from commands run in this session. Log files from the run are not committed. The testnet `.env` was created in the worktree with mode 600, is gitignored, and was never printed or committed.

## Status

Local verification is complete and green. Sepolia is **BLOCKED**. The `RPC_URL` supplied from the owner's testnet env does not resolve, it is a placeholder host using `example.invalid`. `cast balance` could not reach the chain, so there is no balance reading, no Sepolia transaction, no Sepolia contract address, no transaction hash, and no Etherscan verification. Sepolia ETH spent is 0. No Sepolia result numbers were invented. `results/blocked-sepolia.json` records the block.

## Local suite

| Command | Result |
|---|---|
| `forge build` in `contracts/` | exit 0. Lint warnings only in the generated `HonkVerifier.sol`. |
| `npm test` | exit 0. Core JS 300 of 300, oracle JS 124 of 124, zk JS 23 of 23, forge 127 of 127 across 7 suites. |
| `node scripts/build-corpus.mjs` | exit 0. 67 plots, agreement 67 of 67 in every category. |
| `anvil`, chain 31337 | started. |
| `node scripts/scenarios.mjs all` | exit 0. A settles with status success, 108,013 gas, payee receives 1,000,000,000,000,000,000 wei, replay attempt reverts `AttestationReplay`. B oracle refuses with Fail, reasons `high_risk_intersection` and `protected_area_intersection`, unsigned wallet op reverts `InvalidEUDRVerification`, escrow intact. C injection rewrites payee and claims sustainability, oracle refuses, unsigned ops revert, escrow intact. |
| `node scripts/measure-gas.mjs` | exit 0, 5 runs. Median 112,801 gas via MockEntryPoint, 87,294 gas direct, `isValidVerdictSignature` estimate 25,470. |
| `node scripts/measure-latency.mjs 15` | exit 0. GIS median ms by plot count: 1 is 2.32, 10 is 11.67, 50 is 52.48, 100 is 101.51. By vertices: 256 is 4.13, 1024 is 27.87 with n 5. Oracle round trip median ms: 1 plot 7.43, 10 plots 18.06, 50 plots 60.4. |
| `node scripts/estimate-onchain-gas.mjs` | exit 0. Loss layer only median 327,750 gas, p95 1,938,201, max 3,809,024. Storing the loss layer 5,270,938,400 gas over 238,504 slots. This is an estimate, not a measurement of a real system. |
| `(cd eval && forge test)` | exit 0. 52 of 52 tests, 5 suites. |
| `(cd eval && python3 run_mutants.py)` | exit 0. 25 of 25 mutants killed. |
| `node eval/adversarial.mjs` | exit 0 after the fix below. 30 cases: 14 contained at oracle, 3 contained at wallet, 2 paid legitimately, 7 fail closed by exception, 4 accepted design gaps. |
| `(cd eval/aa && forge build)` | exit 0. Required before the feasibility script, produces the vendored EntryPoint artifact. |
| `node eval/measure-feasibility.mjs` | exit 0, 7 runs per path, all payments verified. Median gas: direct 87,294, MockEntryPoint 112,789, real v0.7.0 EntryPoint with deposit prefund 142,182, with wallet prefund 148,175. Deploy gas: real EntryPoint 3,705,642, mock 368,355, wallet plus escrow 3,353,768. |
| `(cd zk/spatial_noloss && nargo test)` | exit 0. 81 tests passed. |
| `(cd zk/aa && forge test)` | exit 0. 1 test passed. |
| ZK deploy on Anvil | exit 0 with `forge script script/DeployZk.s.sol:DeployZk --rpc-url http://127.0.0.1:8545 --broadcast --unlocked --sender <funded Anvil account>`. Details below. |

Two run setup issues were resolved. The first feasibility run failed because `eval/aa/out` was missing, fixed by building the vendored EntryPoint. The first ZK deploy simulation failed because Forge used its default unfunded sender, fixed by broadcasting with an unlocked funded Anvil account. Neither changed contract code.

## Fix made in code

`eval/adversarial.mjs` deployed the wallet with the default ruleset version from `scripts/lib/chain.mjs`, while the oracle signs under `oracleRulesetId({ layers })`. Every apparent Layer 3 containment was actually a `WrongRuleset` revert, and the final replay send aborted the script. The script now imports `oracleRulesetId` and passes it to `deployStack`, the same wiring `scripts/scenarios.mjs` and `scripts/measure-gas.mjs` already use. This makes the harness measure wallet policy behavior instead of a deployment mismatch. No test was weakened and no contract was changed.

## Gas, Anvil versus Sepolia

| Path | Anvil median gas | Sepolia |
|---|---|---|
| Direct `settle` | 87,294 | not run |
| Via MockEntryPoint | 112,801 to 112,789 across the two scripts | not run |
| Real v0.7.0 EntryPoint, deposit prefund | 142,182 | not run |
| Real v0.7.0 EntryPoint, wallet prefund | 148,175 | not run |
| ZK `settleWithProof` | not measured in this session on Anvil | not run |

No Sepolia gas price or cost figure is reported because no Sepolia transaction exists.

## Addresses and transactions

Sepolia accounts derived from the supplied testnet keys, addresses only. There is no Sepolia deployment and there are no Sepolia transaction hashes or Etherscan links.

| Role | Address |
|---|---|
| Deployer | `0x483872751F1D1d0aed0D049b250C0Bc365EF8d4F` |
| Oracle signer | `0xe059cA0EDd3cf8391090Eb59008c2070aCCD51A4` |
| Mill payee | `0xdd04338126d7aa81D04fEd861c4e54674869d9E4` |

Anvil ZK deployment from `DeployZk.s.sol`, library linked and verifier under the EIP 170 limit. These are local chain addresses, so there are no public Etherscan links.

| Contract | Address | Deploy transaction |
|---|---|---|
| ZKTranscriptLib | `0xb5e484aaa518d61e3e441aeb8701ca67386ef151` | `0x33ea97d8066877affb238363435eaa343b3fc70b1eb0e159a40af178bed03bb5` |
| HonkVerifier | `0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512` | `0x04d78405611e5feff91b06d207f5f8422e14b6e3798b4bf42b008ca6fa2a68a7` |
| MockEntryPoint | `0x9fe46736679d2d9a65f0992f2272de9f3c7fa6e0` | `0xbf238e96716ceff142f8a1ff99c6e4eeaec346b3eca58b9cc6ac7bed2dceedd4` |
| PolicyWallet | `0xCf7Ed3AccA5a467e9e704C703E8D87F634fB0Fc9` | `0x23e0921284fc4d7196474bfc8342941d6ae6289b29346ccc8c68faf19a5e3e62` |
| Escrow | `0xd8058efe0198ae9dd7d563e1b4938dcbc86a1f81` | `0x87fdb18747aedc7b15b2d23ede6e151e40dfb1e0ef40d73723a33e807f4533b7` |

Scenario A on Anvil used entry point `0x5fbdb2315678afecb367f032d93f642f64180aa3`, wallet `0xe7f1725e7734ce288f8367e1bb143e90bb3f0512`, escrow `0xCafac3dD18aC6c6e92c921884f9E4176737C052c`.

## Not done

Sepolia scenarios A, B and C, Sepolia gas measurement, Sepolia ZK deployment, a Sepolia ZK settlement, contract verification on Etherscan, and the `results/scenarios-sepolia.json` and `results/gas-sepolia.json` outputs. These require a resolving Sepolia RPC URL and a funded deployer. The owner should replace the placeholder RPC URL in the testnet env with a working endpoint. The balance check must show at least 0.05 Sepolia ETH before any transaction. Mainnet remains forbidden.
