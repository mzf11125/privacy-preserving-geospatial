# REPORT: Paper B prototype (PROTO-B, workstream W2)

Location: `/home/zidan/Documents/Github/thesis-paper/prototype` (repo `thesis-paper`). Baseline commit on `main`, fixes on branch `fix-eval`. **Nothing is pushed.**
This report describes the state AFTER the fixes in `FIXES.md` (response to `eval/REPORT.md`). `sawitai_geotrace` was not modified. No paper text was written. No `.env` file was read.

**Claims this prototype does NOT support** (per the hostile review): privacy preservation (RQ3, no TEE or confidentiality code exists), sub-dollar settlement cost (O3, no L2 run), use of the Ethereum Attestation Service (plain EIP-712 is used), and any ERC-8196 conformance (the wallet implements no published ERC interface).

## What is done
| Item | Where | State |
|---|---|---|
| (a) `EUDRComplianceVerdict` EIP-712 {payloadHash, verdict, rulesetVersion, datasetEpoch, expiry} | builder `packages/core/src/verdict.js`, signer `packages/oracle/src/attestor.js`, verifier `contracts/src/EUDRVerdictVerifier.sol`, type in `contracts/abi/eip712.json` | done. Existing contracts and their tests unchanged |
| (b) Policy wallet + Escrow | `contracts/src/PolicyWallet.sol`, `Escrow.sol`, `mocks/MockEntryPoint.sol` | done. Called "policy wallet". It implements no published ERC interface and makes no ERC-8196 claim (F1) |
| (c) Layer 1 stub + injection fixture | `packages/core/src/layer1.js`, `data/manifests/injection-manifest.json`, `scripts/lib/adversary.mjs` | done |
| (d) Scenarios A, B, C | `scripts/scenarios.mjs` | done, run on Anvil. **Sepolia not run** (needs owner env, see README) |
| (e) Measurements | `scripts/measure-latency.mjs`, `measure-gas.mjs`, `estimate-onchain-gas.mjs`, `contracts/test/bench/` | done on Anvil / local Node |
| (f) Labelled corpus | `scripts/build-corpus.mjs` -> `data/corpus/` (67 plots) | done, byte-reproducible (sha256 checked across two runs) |

## Tests (all green, run in this repo)
- `forge test`: 95 tests. 45 existing GeoTrace tests unchanged and passing, 49 in `PolicyWallet.t.sol` (24 original plus 25 added for the fixes), 1 gas bench.
- `eval/` (reviewer suite, adapted to the fixed contracts): 52 forge tests, 25 of 25 mutants killed by the reviewer and author suites together, 6 real-EntryPoint tests in `eval/aa`.
- Revert paths covered, each with an exact custom error: stale (`StaleAttestation`), wrong epoch (`SupersededDatasetEpoch`, also epoch superseded after signing), wrong payee (`UnauthorizedPayee`, even when the oracle signed for that payee), replay (`AttestationReplay`), bad signature (`InvalidEUDRVerification`: wrong key, missing, field tampered), wrong chain id (`InvalidEUDRVerification`, see design note 2), non-Pass verdict (`VerdictNotPass`), payload rewritten (`PayloadHashMismatch`), unauthorised caller, plus the userOp path (`InvalidOwnerSignature`, `NotEntryPoint`, `UnsupportedCall`, policy failure inside `validateUserOp`).
- JS: 132 core tests (including the rand-1362 union-area regression and Layer 1 intent validation) and 19 oracle tests (attestor, claims ignored, corpus consistency, prefilter equivalence, HTTP error codes).
- Commands: `npm test`.

## Design decisions (state these, they are not in the outline)
1. **Check order** in `checkPolicy` (direct path): verdict==Pass, expiry, validity window, pinned ruleset, epoch, payee whitelist, payload binding, replay, then ECDSA. `validateUserOp` runs the same list without the clock: expiry is returned as `validUntil` in validationData for the EntryPoint to enforce (F2), and the validity window is enforced at execution. Cheap checks first, and each failure mode gets one exact error. This differs from the outline's listing (signature first).
2. **Wrong chain id** has no dedicated error. The EIP-712 domain carries `chainId` and `verifyingContract`, so a signature for another chain or another wallet recovers to a different address and reverts with `InvalidEUDRVerification`.
3. **payloadHash** = keccak256(abi.encode(SettlementPayload typehash, evidenceHash, escrowId, payee, amount)). The wallet recomputes it from the settlement, so the verdict is bound to payee and amount.
4. **Policy mutability** (changed by F3 and F4): the payee whitelist, escrow binding, max validity window and delays are fixed at construction. The oracle key and the pinned ruleset change only through an owner proposal that waits `rotationDelay` (owner can cancel). Dataset epochs are one way: `supersedeEpoch` is immediate and irreversible, `enableEpoch` accepts only an epoch higher than any seen before. The escrow lets the payer take back the unreleased balance after `refundDelay`. This softens the outline's "immutable policy" and the owner key remains a trust point (not addressed).
5. **Only Pass settles.** Review and Fail are refused by the oracle (`OracleRefusal`) and by the wallet (`VerdictNotPass`) even if signed.
6. **EAS not used.** The outline says the oracle signs via the Ethereum Attestation Service. The brief asked for an EIP-712 type, so this prototype uses plain EIP-712 and a custom verifier. Aligning with EAS is open.
7. `datasetEpoch` is a plain integer. It is operator managed and does not bind data on the vector path. The layers are bound by the ruleset id (`+FOREST`, `+LOSS`, `+LEGAL` segments, see INTEGRATION-REAL-DATA.md).

## Measured (local, Anvil + Node; one machine, one run set)
Hardware: Intel Core i7-11800H @ 2.30 GHz, 16 logical cores, 15.4 GiB RAM, Linux 7.3.4, Node v24.18.0 (`results/latency.json`).

**Gas per settlement** (`results/gas-anvil.json`, median of 5 runs, receipts, includes 21,000 intrinsic):
| Path | Gas |
|---|---|
| `settle` via MockEntryPoint `handleOp` (validate + execute) | 112,558 |
| `settle` called directly by the owner | 87,202 |
| `settle` via the REAL eth-infinitism v0.7.0 EntryPoint, single op, deposit prefund (`results/eval/feasibility.json`, median of 7, local Anvil, no bundler) | 141,939 |
| same, wallet prefunds from its balance | 147,944 |
| `isValidVerdictSignature` `eth_estimateGas` (includes 21,000 intrinsic, so about 4,500 net) | 25,500 |
| Deploy MockEntryPoint / PolicyWallet+Escrow / real EntryPoint | 368,343 / 2,376,245 / 3,705,642 |

Caveat: MockEntryPoint is not the canonical EntryPoint, so use the real-EntryPoint rows for 4337 cost. They still exclude a bundler, a paymaster and initCode. The deploy size of PolicyWallet grew with the fixes (see `FIXES.md` for before and after). A USD grid exists in the JSON but its gas prices and ETH price are **assumptions**, not market data. No L2 figure was measured, so the sub-dollar target (O3) is not evidenced here.

**GIS time** (`computeGeoVerdict`, prefiltered layers, single thread, median of 15, ms):
- by plot count (4-vertex plots): 1 → 0.55, 5 → 2.99, 10 → 9.21, 25 → 26.4, 50 → 53.7, 100 → 95.5.
- by vertex count (one plot): 4 → 0.36, 16 → 0.42, 64 → 0.60, 256 → 2.80, 1024 → 28.9 (n=5), 4096 → 273 (n=5).
- no spatial index, every feature tested (one 4-vertex plot, n=3): 1,221 ms. Shows why the prefilter matters.

**Oracle round trip** (HTTP over localhost, extract + GIS + EIP-712 sign + JSON, median of 15): 1 plot 5.5 ms, 10 plots 12.5 ms, 50 plots 48.8 ms. Excludes TEE, DON, WAN. Production numbers will be higher and are not claimed.

## ESTIMATE (clearly not a measurement of a real system)
`results/onchain-gas-estimate.json`. Method: forge measures an all-pairs segment-crossing routine (`contracts/test/bench/NaivePolygonGas.t.sol`), fit gas ≈ 163,812 + 2,411 × (n × m) per vertex pair. For each corpus plot, m = vertices of the layer polygon parts whose bbox touches the plot. It is a **lower bound**: no containment test, no overlap area (needed for the tolerance rule), no calldata cost, proper crossings only.
- Loss layer only: median 0.36 M gas, p95 1.5 M, max 12.1 M per plot.
- All three layers: median 55 M, p95 about 1.0 billion per plot (the forest-baseline PROXY has huge polygons).
- Storing the loss layer on-chain: 756,195 vertices, 189,049 slots at 4 vertices per word, about 4.18 billion gas at 22,100 gas per fresh slot.
- Against about 82k to 110k gas for the signature path. The "about 30 M block limit" in the JSON is an assumption to verify before citing.

## Corpus (`data/corpus/`, 67 plots, seed 20261130)
compliant 12, non_compliant 12, boundary_overlap 16 (8 Fail and 8 Review, both sides of the threshold, flag `near_threshold`), adjacent_to_loss 12 (gap ≤15 m and ≤40 m by construction), invalid_geometry 9 (bow-ties, unclosed ring, 2 distinct vertices, swapped lat/lng, out-of-range, outside Indonesia, duplicate vertex), protected_or_baseline 6 (extra category). Every feature carries `expected_verdict`, `expected_rules`, and `label_rule` (the construction or policy rule that produced it).
**Important limitation:** labels come from construction plus the stated thresholds (minHa 0.1, fraction 5%), using the same geometry primitives as the engine. `engine-check.json` shows 67/67 agreement, which proves implementation consistency, **not** independent accuracy. There is no field ground truth, so RQ1 accuracy, false positive and false negative rates cannot honestly be claimed from this corpus alone. The "compliant" label uses "near a layer feature" as a land proxy. The forest baseline layer is now the real JRC GFC2020 v4 map, aggregated to about 83 m and vectorised (see JRC-REPORT.md), the earlier Hansen-derived proxy numbers in this file were measured before that change. The outline's Descals planting-year layer is absent.

## Not done, or only partly
- Sepolia run (needs owner env). Scripts are written for it but untested off Anvil.
- Mass balance and legality conjuncts of the predicate are not wired into the oracle (spatial and geometry only). `massBalance.js` is copied but unused.
- No TEE, no confidentiality boundary, no WASM or DON. Privacy claims (RQ3) have nothing implemented behind them here.
- The real v0.7.0 EntryPoint was exercised locally (eval suite) but no bundler, no tracing check of the ERC-7562 storage rules, and no testnet. Expiry no longer reads the clock in validation (F2), the other storage rules were not traced.
- Tolerance sensitivity: run by the reviewer (`eval/REPORT.md` section 3). Thresholds only move plots between Review and Fail, they do not decide whether money moves.
- Findings F5 (nothing binds escrow, amount, supplier or plot ownership to the evidence), F9 and F11 are design limits, stated here and not fixed. F8 (same attestation in two userOps wastes gas) is not fixed, only the short-callData panic is.
- The API attestor in sawitai_geotrace was not touched (instruction). The signer lives in `packages/oracle` with the same interface so it can be merged later.
- Layer 1 is a deterministic stub, no LLM. Scenario C's "compromised agent" is a scripted adversary (`scripts/lib/adversary.mjs`), which shows containment given a worst-case agent output, not behaviour of a real LLM.
- Commits exist on `fix-eval` (baseline on `main`). Nothing is pushed.
- `contracts/lib` and `data/layers` add about 60 MB to the repo. Consider git LFS or fetching them by script before committing.
