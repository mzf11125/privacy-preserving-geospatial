# EVAL-B report: hostile review of the Paper B prototype (workstream W3)

Target: `prototype/` (author report `prototype/REPORT.md`). I did not build it. I changed no contract or code under test. Everything I added is under `prototype/eval/` and `prototype/results/eval/`. Nothing is committed or pushed. Date of runs: 2026-11-30, one machine, Anvil and local EVM only.

## 1. Findings ranked by severity
| # | Sev | Finding | Evidence | Who fixes |
|---|---|---|---|---|
| F1 | High (claims) | The author report says no ERC-8196 spec was located. It exists locally (`ercs/ERCS/erc-8196.md`, status Final, "AI Agent Authenticated Wallet"). PolicyWallet implements none of its interface (no `registerPolicy`, `executeAction`, `policyHash`, nonce, audit trail, ERC-8126 score check). The paper must not call it an ERC-8196 wallet | spec read, contract read | Author: rename the claim or implement the interface |
| F2 | High | `checkPolicy` reads `block.timestamp`, and `validateUserOp` calls it. ERC-7562 rule OP-011 blocks TIMESTAMP in validation, so a public bundler would probably reject these ops. Expiry should go into `validationData` instead. Not tested with a tracing bundler | `erc-7562.md` line 168, PolicyWallet.sol lines 94 and 127 | Author |
| F3 | High (by design) | Compromised oracle key releases the whole escrow for a deforested lot to the whitelisted payee. Also: no max expiry, `rulesetVersion` signed but never checked, no key rotation, no refund path so funds can freeze | tests `EvalCompromisedOracleTest` | Author: add max validity, pin ruleset, rotation or timelocked recovery, refund path. Paper: state it |
| F4 | Medium | Owner can re-enable a superseded epoch or enable any new one, so stale-dataset verdicts become spendable again. Epoch "supersession" is only as strong as the owner | `test_ownerCanResurrectSupersededEpoch` | Author: timelock or one-way epoch rule |
| F5 | Medium | Nothing binds escrowId, amount, supplier or plot ownership to the evidence. Oracle signs whatever intent the manifest states. Accepted attacks: escrow swap D03, amount inflation D04, plot substitution D02, omission D01, location spoofing G01 | `adversarial.json` | Author and paper: these are design limits, say so. Wire mass balance and legality |
| F6 | Medium | Engine double counts overlapping loss features (sums per-feature intersections instead of the union). Overlap is overstated up to 16 percent relative (median 0.005 percent, p95 0.8 percent). It flipped one verdict Review to Fail at a threshold edge (rand-1362, fraction 0.1) | `rq1.json` | Author: use union area in `rules.js` |
| F7 | Medium | Oracle throws uncaught exceptions on malformed receiver, object receiver, huge or negative amount (fail closed, HTTP 500). Server has no body size limit or authentication | `adversarial.json` U01 N04 S04 S05 | Author: validate intent in Layer 1 |
| F8 | Low | `validateUserOp` panics on callData shorter than 4 bytes. Same attestation in two userOps passes validation twice and fails at execution (gas griefing) | U2 U3 tests | Author |
| F9 | Low | `Escrow.release` pushes ETH to the payee. A rejecting payee reverts only its own settlement | tests | Note only |
| F10 | Info | Slither: 16 results, none exploitable (triage below) | `slither.txt` | None |
| F11 | Info | Author's Layer 1 and the plan's "LLM" are different things: injection results hold for a stub that never reads text | threat-model | Paper |

### Slither triage (run with eval venv, `--filter-paths lib|test|mocks`, 102 detectors)
| Detector | Where | Verdict |
|---|---|---|
| unused-return (Medium x3) | `tryRecover` third value ignored in EUDRVerdictVerifier, PolicyWallet, PlotRegistry | False positive, the error code is used and the third value is only the error argument |
| missing-zero-check (Low x4) | Escrow settler, payee, PolicyWallet entryPoint, owner | Valid but low. A zero owner or entryPoint is a deployment mistake. Payee is whitelist checked upstream |
| reentrancy-events (Low x2) | Escrow.release, PolicyWallet.settle | Event after call only. State is updated first, reentrancy tests pass (including owner equal payee). Accept |
| timestamp (Low x2) | checkPolicy, PlotRegistry | Expected for expiry. Escalates for the 4337 path, see F2 |
| cyclomatic-complexity, low-level-calls, immutable-states, var-read-using-this | PlotRegistry, Escrow, PolicyWallet | Style or optimisation. `this.checkPolicy` adds a STATICCALL |

### What I verified held
Replay, epoch, payee, amount, expiry boundary, high-s, compact signatures, cross-chain, cross-wallet, non-Pass, access control and reentrancy all behave as stated. 51 of my tests pass (2000 fuzz runs per fuzz test, 4 invariants at 256 runs and depth 60, 15,360 calls each), and 17 of 17 seeded mutants are caught. The author's own suites pass too (70 forge, 101 core, 10 oracle).

## 2. Feasibility (re-measured, `results/eval/feasibility.json`)
Anvil receipts, 7 runs each, payments verified by balance (2.8 ETH moved as expected, so no silent inner failure).

| Path | Median gas | Author figure |
|---|---|---|
| Direct owner `settle` | 82,153 | 82,141 |
| MockEntryPoint `handleOp` | 109,719 | 109,707 |
| Real eth-infinitism v0.7.0 EntryPoint, deposit prefund | 138,846 | not measured |
| Real EntryPoint, wallet prefunds | 144,875 | not measured |

The author's numbers reproduce within 12 gas. The real EntryPoint adds 29,127 gas over the mock and 56,693 over a direct call (single op per bundle, deposit prefund). Bundling many ops amortises the fixed part. These are local measurements with no bundler, no paymaster and no initCode.

Deployment: PolicyWallet plus Escrow 1,697,614 gas, MockEntryPoint 337,648, real EntryPoint 3,705,642 (compiled here from the vendored v0.7.0 source with via-IR). Runtime sizes against the EIP-170 limit of 24,576 bytes: PolicyWallet 6,193, Escrow 907, EntryPoint 16,314. All fit with large headroom.

L2 assumptions (not measured, sources in `results/eval/sources-tavily.json`, retrieved by tavily search):
- EntryPoint v0.7 address 0x0000000071727De22E5E9d8BAf0edAc6f37da032 and deployment on Optimism, Arbitrum, Base and others: eth-infinitism release page and an @erc4337 post of 2024-02-23. Reasonable, not re-checked on chain by me.
- Base gas price about 0.006 gwei on 2026-11-25 and median fee about 0.002 USD: aggregator pages only (chaingate, fibo-crypto). UNVERIFIED against primary data.
- Execution cost at that price is 138,846 gas x 0.006 gwei = about 8.3e-7 ETH. This excludes the L1 data fee, which on OP Stack chains depends on blob and calldata prices and was not estimated. A sub-dollar claim (objective O3) is plausible but UNSUPPORTED by my measurements. No USD figure is given because I have no verified ETH price.
- Author's on-chain GIS estimate (median 0.36 M gas for the loss layer alone, 4.18 billion gas to store it) is a lower bound by their method. I did not re-derive it, the conclusion that on-chain polygon checks are infeasible is directionally sound.

## 3. RQ1 correctness (independent check, `results/eval/rq1.json`)
Second implementation: shapely 2.2.0 (GEOS) plus pyproj WGS84 geodesic area, written from the rule description, not from the engine source. Layers are the repo's real layers.

| Check | Result |
|---|---|
| Corpus 67 plots: independent vs construction label vs engine | 67 of 67 agree in all three pairs |
| 1,500 random plots near real loss, baseline and protected features: engine vs independent at default thresholds | 1,500 of 1,500 agree (813 Fail, 616 Review, 71 Pass) |
| Same, over 30 threshold pairs (45,000 verdicts) | 44,994 agree, 6 disagree, all the single plot rand-1362 (F6) |
| Overlap area, engine vs independent | median relative difference 0.005 percent, p95 0.8 percent, max 16.4 percent |

Threshold sensitivity (minHa 0.01 to 1.0 by fraction 0.01 to 0.2): across all 30 cells the corpus shows 0 false negatives and 0 false positives against the construction labels. Pass count on the random set is 71 in every cell. Reason: any overlap above 0.0001 ha already blocks payment, so minHa and fraction only move plots between Review and Fail. Examples: at fraction 0.2 the random set has 462 Fail and 967 Review, at fraction 0.01 and minHa 0.01 it has 932 Fail and 497 Review, and 4 corpus Fail plots drop to Review at fraction 0.2. The thresholds change routing, not whether money moves.

What this does NOT prove:
1. Labels come from construction with the same thresholds, so the 67 of 67 is consistency. My check shows the code implements the stated predicate, with a different geometry library.
2. No field ground truth exists. FP and FN rates against real deforestation are not measured. The zero FN and FP above are against constructed labels only.
3. The Hansen loss layer drops clearings under about 5 ha and includes plantation replanting. The forest baseline is a Hansen proxy that counts plantations as forest. So real false negatives on small clearings and false positives on plantation rotation are expected. The random set is biased toward loss areas (71 Pass of 1,500) so it is not a prevalence estimate.
4. Agreement of two implementations of the same predicate shares assumptions (geodesic area, 0.0001 ha touch rule, bbox of Indonesia).

## 4. Paper claims vs evidence
| Claim | Status | Basis |
|---|---|---|
| Wallet releases funds only for a fresh, epoch-valid, payee-bound, unreplayed oracle verdict | SUPPORTED | 51 eval tests, invariants, 17 of 17 mutants killed |
| Replay, signature malleability, cross-chain and cross-wallet attacks blocked | SUPPORTED | C1 to C5 |
| Compromised or injected Layer 1 cannot redirect payment | PARTIAL | Holds for a deterministic stub (30 manifests, 0 breaches). No LLM was tested |
| Compromised oracle is bounded | PARTIAL | Payee whitelist holds. False Pass, immortal expiry, no rotation or refund do not (F3) |
| ERC-8196 policy wallet | UNSUPPORTED | Interface not implemented (F1) |
| ERC-4337 compatible | PARTIAL | Works with real v0.7 EntryPoint locally. TIMESTAMP in validation breaks bundler rules (F2). Not tried on a bundler or testnet |
| Settlement gas | SUPPORTED | 82k direct, 139k via real EntryPoint, reproduced |
| Sub-dollar cost on L2 (O3) | UNSUPPORTED | No L2 run, fee sources are aggregators, L1 data fee excluded |
| On-chain GIS is infeasible | SUPPORTED (as estimate) | Author's lower-bound estimate, not re-derived |
| Verdicts are correct (RQ1) | PARTIAL | Implementation correct against an independent library. Accuracy against reality unmeasured |
| Verdict reflects EUDR compliance | UNSUPPORTED | Proxy baseline layer, Hansen loss with plantation noise, no legality or mass balance conjuncts, no JRC GFC2020 |
| Privacy preserving (RQ3) | UNSUPPORTED | No TEE or confidentiality code exists |
| Attestation via EAS | UNSUPPORTED | Plain EIP-712 used instead |
| Supplier cannot cheat with false geometry or amount | UNSUPPORTED | D01 to D04 and G01 accepted |
| Sepolia deployment | UNSUPPORTED | Not run |

## 5. Must be fixed by the author before the paper relies on it
F1 (claim or implement), F2 (move expiry to validationData), F3 and F4 (hardening or explicit limitation), F6 (union area), F7 (validate intent). State F5 in the threat section. Do not claim RQ3, O3 or EAS.

## 6. Reproduce
```
cd prototype/eval && forge test                         # 51 tests
python3 run_mutants.py                                  # 17 mutants, needs forge
cd ../contracts && ../eval/.venv/bin/slither . --filter-paths "lib|test|mocks"
cd ../eval/aa && forge build                            # real EntryPoint v0.7.0 (git clone into eval/vendor/aa, tag v0.7.0)
cd .. && anvil &  node eval/adversarial.mjs ; node eval/measure-feasibility.mjs
node eval/dump-engine.mjs                               # about 8 minutes
eval/.venv/bin/python -I eval/rq1_independent.py        # about 90 seconds
```
Setup note: `eval/.venv` holds slither, shapely and pyproj (git-ignored). `eval/vendor/aa` is a read-only clone of eth-infinitism/account-abstraction v0.7.0, treated as untrusted and only compiled.

## 7. Open problems and limits of this review
- Slither ran from `contracts/` and rebuilt `contracts/out` (ignored build output, no source change).
- I did not run a bundler, a testnet, or a tracing check of ERC-7562 storage rules.
- 30 manifests is a sample, not a proof. Real LLM injection was not tested.
- Dataset layer provenance was read, not re-verified against Hansen or OSM.
- L2 fee numbers come from third-party pages.
