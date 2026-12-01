# REPORT: Paper B prototype (PROTO-B, workstream W2)

Location: `/home/zidan/Documents/Github/thesis-paper/prototype` (repo `thesis-paper`, working tree only, **nothing committed, nothing pushed**: the repo has no commits and sits on the unborn branch `lit/w0-references`, which another workstream may own, so I did not switch branches or commit).
`sawitai_geotrace` was not modified (clean, on `main`). No paper text was written. No `.env` file was read.

## What is done
| Item | Where | State |
|---|---|---|
| (a) `EUDRComplianceVerdict` EIP-712 {payloadHash, verdict, rulesetVersion, datasetEpoch, expiry} | builder `packages/core/src/verdict.js`, signer `packages/oracle/src/attestor.js`, verifier `contracts/src/EUDRVerdictVerifier.sol`, type in `contracts/abi/eip712.json` | done. Existing contracts and their tests unchanged |
| (b) Policy wallet + Escrow | `contracts/src/PolicyWallet.sol`, `Escrow.sol`, `mocks/MockEntryPoint.sol` | done. Called "policy wallet"; no ERC-8196 spec was located, none is claimed |
| (c) Layer 1 stub + injection fixture | `packages/core/src/layer1.js`, `data/manifests/injection-manifest.json`, `scripts/lib/adversary.mjs` | done |
| (d) Scenarios A, B, C | `scripts/scenarios.mjs` | done, run on Anvil. **Sepolia not run** (needs owner env, see README) |
| (e) Measurements | `scripts/measure-latency.mjs`, `measure-gas.mjs`, `estimate-onchain-gas.mjs`, `contracts/test/bench/` | done on Anvil / local Node |
| (f) Labelled corpus | `scripts/build-corpus.mjs` -> `data/corpus/` (67 plots) | done, byte-reproducible (sha256 checked across two runs) |

## Tests (all green, run in this repo)
- `forge test`: 70 tests. 45 existing GeoTrace tests unchanged and passing, 24 new in `PolicyWallet.t.sol`, 1 gas bench.
- Revert paths covered, each with an exact custom error: stale (`StaleAttestation`), wrong epoch (`SupersededDatasetEpoch`, also epoch superseded after signing), wrong payee (`UnauthorizedPayee`, even when the oracle signed for that payee), replay (`AttestationReplay`), bad signature (`InvalidEUDRVerification`: wrong key, missing, field tampered), wrong chain id (`InvalidEUDRVerification`, see design note 2), non-Pass verdict (`VerdictNotPass`), payload rewritten (`PayloadHashMismatch`), unauthorised caller, plus the userOp path (`InvalidOwnerSignature`, `NotEntryPoint`, `UnsupportedCall`, policy failure inside `validateUserOp`).
- JS: 101 core tests (89 existing + 12 new for builder and Layer 1) and 10 oracle tests (attestor, claims ignored, corpus consistency, prefilter equivalence).
- Commands: `npm test`.

## Design decisions (state these, they are not in the outline)
1. **Check order** in `checkPolicy`: verdict==Pass, expiry, epoch, payee whitelist, payload binding, replay, then ECDSA. Cheap checks first, and each failure mode gets one exact error. This differs from the outline's listing (signature first).
2. **Wrong chain id** has no dedicated error. The EIP-712 domain carries `chainId` and `verifyingContract`, so a signature for another chain or another wallet recovers to a different address and reverts with `InvalidEUDRVerification`.
3. **payloadHash** = keccak256(abi.encode(SettlementPayload typehash, evidenceHash, escrowId, payee, amount)). The wallet recomputes it from the settlement, so the verdict is bound to payee and amount.
4. **Policy immutability**: oracle key, payee whitelist and escrow binding are fixed at construction. The only mutable element is `epochValid` (owner flips it to supersede a dataset epoch). This slightly softens the outline's "immutable policy".
5. **Only Pass settles.** Review and Fail are refused by the oracle (`OracleRefusal`) and by the wallet (`VerdictNotPass`) even if signed.
6. **EAS not used.** The outline says the oracle signs via the Ethereum Attestation Service. The brief asked for an EIP-712 type, so this prototype uses plain EIP-712 and a custom verifier. Aligning with EAS is open.
7. `datasetEpoch` is a plain integer. Epoch 1 is assigned to GFC-2024-v1.12 (`data/layers/provenance.json`), an assumption of this prototype.

## Measured (local, Anvil + Node; one machine, one run set)
Hardware: Intel Core i7-11800H @ 2.30 GHz, 16 logical cores, 15.4 GiB RAM, Linux 7.3.4, Node v24.18.0 (`results/latency.json`).

**Gas per settlement** (`results/gas-anvil.json`, median of 5 runs, receipts, includes 21,000 intrinsic):
| Path | Gas |
|---|---|
| `settle` via MockEntryPoint `handleOp` (validate + execute) | 109,707 |
| `settle` called directly by the owner | 82,141 |
| `isValidVerdictSignature` `eth_estimateGas` (includes 21,000 intrinsic, so about 4,500 net) | 25,500 |
| Deploy MockEntryPoint / PolicyWallet+Escrow | 337,648 / 1,697,614 |

Caveat: MockEntryPoint is not the canonical EntryPoint (no bundler, no gas accounting), so real userOp overhead is higher. A USD grid exists in the JSON but its gas prices and ETH price are **assumptions**, not market data. No L2 figure was measured, so the sub-dollar target (O3) is not evidenced here.

**GIS time** (`computeGeoVerdict`, prefiltered layers, single thread, median of 15, ms):
- by plot count (4-vertex plots): 1 → 0.47, 5 → 2.39, 10 → 7.66, 25 → 20.9, 50 → 49.2, 100 → 86.8.
- by vertex count (one plot): 4 → 0.36, 16 → 0.41, 64 → 0.61, 256 → 2.36, 1024 → 28.1 (n=5), 4096 → 263 (n=5).
- no spatial index, every feature tested (one 4-vertex plot, n=3): 1,232 ms. Shows why the prefilter matters.

**Oracle round trip** (HTTP over localhost, extract + GIS + EIP-712 sign + JSON, median of 15): 1 plot 5.9 ms, 10 plots 14.4 ms, 50 plots 57.1 ms. Excludes TEE, DON, WAN. Production numbers will be higher and are not claimed.

## ESTIMATE (clearly not a measurement of a real system)
`results/onchain-gas-estimate.json`. Method: forge measures an all-pairs segment-crossing routine (`contracts/test/bench/NaivePolygonGas.t.sol`), fit gas ≈ 163,812 + 2,411 × (n × m) per vertex pair. For each corpus plot, m = vertices of the layer polygon parts whose bbox touches the plot. It is a **lower bound**: no containment test, no overlap area (needed for the tolerance rule), no calldata cost, proper crossings only.
- Loss layer only: median 0.36 M gas, p95 1.5 M, max 12.1 M per plot.
- All three layers: median 55 M, p95 about 1.0 billion per plot (the forest-baseline PROXY has huge polygons).
- Storing the loss layer on-chain: 756,195 vertices, 189,049 slots at 4 vertices per word, about 4.18 billion gas at 22,100 gas per fresh slot.
- Against about 82k to 110k gas for the signature path. The "about 30 M block limit" in the JSON is an assumption to verify before citing.

## Corpus (`data/corpus/`, 67 plots, seed 20261130)
compliant 12, non_compliant 12, boundary_overlap 16 (8 Fail and 8 Review, both sides of the threshold, flag `near_threshold`), adjacent_to_loss 12 (gap ≤15 m and ≤40 m by construction), invalid_geometry 9 (bow-ties, unclosed ring, 2 distinct vertices, swapped lat/lng, out-of-range, outside Indonesia, duplicate vertex), protected_or_baseline 6 (extra category). Every feature carries `expected_verdict`, `expected_rules`, and `label_rule` (the construction or policy rule that produced it).
**Important limitation:** labels come from construction plus the stated thresholds (minHa 0.1, fraction 5%), using the same geometry primitives as the engine. `engine-check.json` shows 67/67 agreement, which proves implementation consistency, **not** independent accuracy. There is no field ground truth, so RQ1 accuracy, false positive and false negative rates cannot honestly be claimed from this corpus alone. The "compliant" label uses "near a layer feature" as a land proxy. The forest baseline layer is a Hansen-derived PROXY, not JRC GFC2020, and the outline's Descals planting-year layer is absent.

## Not done, or only partly
- Sepolia run (needs owner env). Scripts are written for it but untested off Anvil.
- Mass balance and legality conjuncts of the predicate are not wired into the oracle (spatial and geometry only). `massBalance.js` is copied but unused.
- No TEE, no confidentiality boundary, no WASM or DON. Privacy claims (RQ3) have nothing implemented behind them here.
- The canonical ERC-4337 EntryPoint and bundlers were not used. PolicyWallet's validation phase was not checked against the 4337 storage rules.
- Tolerance sensitivity analysis (RQ1) not run. The thresholds are exposed via `LOSS_THRESHOLDS` and `limits` for it.
- The API attestor in sawitai_geotrace was not touched (instruction). The signer lives in `packages/oracle` with the same interface so it can be merged later.
- Layer 1 is a deterministic stub, no LLM. Scenario C's "compromised agent" is a scripted adversary (`scripts/lib/adversary.mjs`), which shows containment given a worst-case agent output, not behaviour of a real LLM.
- Nothing is committed. Needs the owner to say which branch of `thesis-paper` to use.
- `contracts/lib` and `data/layers` add about 60 MB to the repo. Consider git LFS or fetching them by script before committing.
