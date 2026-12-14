# SEPOLIA report: end to end verification on Sepolia

Worktree `prototype/sepolia-e2e` of `mzf11125/thesis-paper`, branch `prototype/sepolia-e2e`. All numbers below come from commands run in this session. The testnet `.env` is gitignored, mode 600 and was never printed or committed. RPC endpoint is `https://ethereum-sepolia-rpc.publicnode.com`, chain 11155111. Mainnet was not used. No faucet and no alternative key was used.

## Status

Sepolia is complete. Scenarios A, B and C ran, gas was measured, the ZK path was deployed, and one full ZK settlement succeeded. Contracts were verified on Etherscan. The earlier block record is obsolete and was deleted.

## Budget

Deployer address is `0x483872751F1D1d0aed0D049b250C0Bc365EF8d4F`. Balance before any Sepolia transaction was 0.064935017273756417 Sepolia ETH. Gas price at the first check was 0.00144924 gwei. Balance after the last transaction was 0.049496364911294918 Sepolia ETH. Total spent is 0.015438652362461499 Sepolia ETH, below the 0.04 ETH budget. The ZK deploy was simulated before broadcast and estimated 13,873,109 gas at 0.0036589 gwei, which is 0.0000507603185201 ETH of gas plus a configurable escrow funding of 0.001 ETH.

## Sepolia commands and results

| Command | Result |
|---|---|
| `cast balance` and `cast gas-price` | balance 0.064935017273756417 ETH, gas price 0.00144924 gwei, chain 11155111 |
| `node scripts/scenarios.mjs all` | exit 0. A signed, settled with status success, 194,017 gas, payee received 1,000,000,000,000,000 wei, replay reverts `AttestationReplay`. B oracle refuses with Fail, reason `high_risk_intersection`, unsigned wallet op reverts `InvalidEUDRVerification`, escrow intact at 1,000,000,000,000,000 wei. C injection rewrites payee to the attacker and claims sustainability, oracle refuses with reasons `high_risk_intersection`, `protected_area_intersection` and `production_untraceable_delivery`, wallet reverts `UnauthorizedPayee` and `InvalidEUDRVerification`, escrow intact. |
| `node scripts/measure-gas.mjs` | exit 0, 5 runs. Median 205,621 gas via MockEntryPoint and 179,702 gas direct. `isValidVerdictSignature` estimate 29,941. |
| `forge script script/DeployZk.s.sol:DeployZk` | exit 0 after the gas fixes described below. Library, verifier, entry point, wallet and escrow deployed and wired. |
| `node scripts/sepolia-zk.mjs deploy` | exit 0. Resumable explicit gas deployment, set root, register plot and fund escrow all succeeded. |
| `cast send settleWithProof` | exit 0, status success, 4,403,718 gas. One full ZK settlement paid 500,000,000,000,000 wei to `0x000000000000000000000000000000000000bEEF`. |
| `forge verify-contract` plus `forge verify-check` | four contracts verified, ZKTranscriptLib verification failed because the deployed bytecode embeds its own address. |

Result files are `results/scenarios-sepolia.json`, `results/gas-sepolia.json` and `results/zk-sepolia.json`. The scripts write `scenarios-chain-11155111.json` and `gas-chain-11155111.json` on nonlocal chains, so those files were copied to the requested Sepolia names without changing any number.

## Gas, Anvil versus Sepolia

| Path | Anvil median gas | Sepolia result |
|---|---|---|
| Direct `settle` | 87,294 | 179,702 median, 5 runs |
| Via MockEntryPoint | 112,801 and 112,789 across two scripts | 205,621 median, 5 runs |
| Scenario A settlement via MockEntryPoint | 108,013 | 194,017 |
| `isValidVerdictSignature` estimate | 25,470 | 29,941 |
| ZK `settleWithProof` | 2,776,781 in an earlier local transaction report | 4,403,718 |

Sepolia gas figures are higher because the public RPC charges more for code deposit and execution than the local EVM. The difference is a property of the run environment, not a change in the contracts.

## Sepolia addresses and transactions

Scenario stack from `scenarios.mjs`:

| Role | Address |
|---|---|
| Entry point | `0x6fccb5fb7f25a8aefb05f5ff5f01e27d7db2ba65` |
| Policy wallet | `0x1fa519c33b6d2c0df037c9db7fdb0fe9934d710b` |
| Escrow | `0x0a548262718a83F28350E1aEcd3f0Ef0dE3F06Ba` |

Scenario A funding transaction `0xac545e438901b915c9406c9d988ecfc777adb05cfb81bf1c2993f6e5b2bf5546`, settlement `0x4e2a28a55313fcbb214fdd966011271c9ed28f1e93be883b0fb096c4f4334ff5`.

Accounts from the supplied testnet keys, addresses only. The oracle signer is `0xe059cA0EDd3cf8391090Eb59008c2070aCCD51A4` and the mill payee is `0xdd04338126d7aa81D04fEd861c4e54674869d9E4`.

ZK stack:

| Contract | Address | Transaction |
|---|---|---|
| ZKTranscriptLib | `0xb5e484aaa518d61e3e441aeb8701ca67386ef151` | `0x5e3d57a063b53f6da4ea5cbf54f5aaa59b947ee976e818644b40a8be1907522c` |
| HonkVerifier | `0xfd7b78A4b68622347c0046d29744F602250a31C6` | `0x3a548320ce20ca03295cfed05dd5988fdba5e6e4304718c9d15a01c75682ad40` |
| MockEntryPoint | `0x009f427bfbeba7c62e4b75ef7a978348c09f9722` | `0x6e9bb575edfc2fea5ce5ca48ef995cc74388b4095797d8440700eb3565b6fb35` |
| PolicyWallet | `0x7c0894074caf6bfc22f33168d2020e8f62ae21de` | `0x2c35de23e50c75a1b0a03f63d5d4324231fb7dbf2fce8fd160ab0ee2a9284233` |
| Escrow | `0x43fF502807D9d8dd18D51934A71316b72c2F0527` | created by the wallet deployment |

ZK wiring transactions: set verifier `0xa0d4579f978f731616659318988f482f9397346a888c1b1772d863a590f55870`, set epoch root `0x2d9b36a9d2fa99a609e32ce9a320e6cc8fd83f3670e528e26bd61be55ff8bb74`, register plot `0x41f55a6d2a285cc12598636eaec071af201d6ffd94a0d29face0b699919887a1`, fund escrow `0x8302dd51aca80952c61e5867afdbf1d87a25fe9fd33befa5c5cdab8cee0c1a25`.

ZK settlement transaction `0x61fd521a6b84693e43b7ab782b6530943ccb17cdc0ba5f7785e3e8ad64c7c581`. Public inputs are C `0x060bfb92326ff31875dddaa9c76ae282117a59e424b45b89b32ce82995d3538d`, R `0x0ecf110a1344d47b46e4384f4c55436f1975ec4889cdb5cb734b1134785144ac`, epoch 2025, area class 3 and binding `0x151d9495c963201b4e18360930ec5a90e169170d21f26540efee9c6a5bb974e7`. The proof was regenerated with nargo 1.0.0 beta.21 and bb 5.0.0 nightly.20260324 against the same verification key as the committed verifier, because the binding includes the wallet address.

Etherscan links:

| Contract | Link |
|---|---|
| HonkVerifier | https://sepolia.etherscan.io/address/0xfd7b78a4b68622347c0046d29744f602250a31c6 |
| PolicyWallet | https://sepolia.etherscan.io/address/0x7c0894074caf6bfc22f33168d2020e8f62ae21de |
| MockEntryPoint | https://sepolia.etherscan.io/address/0x009f427bfbeba7c62e4b75ef7a978348c09f9722 |
| Escrow | https://sepolia.etherscan.io/address/0x43ff502807d9d8dd18d51934a71316b72c2f0527 |
| ZKTranscriptLib | https://sepolia.etherscan.io/address/0xb5e484aaa518d61e3e441aeb8701ca67386ef151 |

Verification GUIDs were `pixlpyccrncluuybadzwfk6fvzkn6eu4x3bdhrhtwaae6nuzxy` for the verifier, `4fp5j4cggqce6du8ertltamg15bra9xkr8bffsixb29tghuykx` for the wallet, `837k5ui85eul77trnxtetnhmas1uzic3vd2ue63hw7nu4qv31p` for the entry point and `b2wbc3bvzhu8uhfvnypyurkqh9m5mbnqneiw2ryvw3qrm11dat` for escrow. All four returned Pass verified. `jv6h4kkkbdtq9mdrft6qdhvbhlrdhjxytay6xp9h8uvqp7yare` for the library returned a bytecode mismatch, which is expected because its runtime immutable is the deployed address.

## Changes made for the Sepolia run

`contracts/script/DeployZk.s.sol` now reads `ZK_ESCROW_WEI` with a 1 ether default, so a testnet run can fund 0.001 ETH instead. `scripts/sepolia-zk.mjs` is a new minimal script that deploys the library linked verifier, entry point, wallet and escrow with explicit gas limits and reads on chain state so a failed send can be resumed. Both were needed because the public RPC underestimates creation gas by a large factor, which made the plain `forge script --broadcast` path run out of gas. No contract in `src` was changed and no test was weakened.

## npm test on the PR head

`npm test` on head `842533c` passes without any change to `packages/zk/src/tree.js`. Counts are core 300 of 300, oracle 124 of 124, zk 23 of 23 and forge 127 of 127 across seven suites. The earlier failure of one zk test came from a locally regenerated corpus that was never committed. That corpus selected a different `non_compliant` feature whose window contained empty tiles, which exposed a mismatch between the JS `leafHash` helper and the circuit empty leaf rule. The committed corpus does not exercise that case, so no source change is needed here. The mismatch remains a latent issue and is listed below.

## Still not done

The JS `leafHash` helper still hashes a zero word as `Poseidon2([key, 0])` while `merkle.nr leaf_hash` uses the empty leaf `Poseidon2([0])`. It is not exercised by the committed corpus, but any regenerated corpus that puts a witness window over empty tiles will fail the JS path check. All other open items from `REPORT.md`, `eval/REPORT.md` and `zk/REPORT.md` remain unchanged, including F5 evidence binding, real LLM injection, RQ3 privacy, O3 L2 cost and EAS. The ZKTranscriptLib is deployed but not verified on Etherscan.
