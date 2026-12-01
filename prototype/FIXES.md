# FIXES: response to the hostile review (`eval/REPORT.md`)

Branch `fix-eval` of the `thesis-paper` repo, on top of one baseline commit on `main`. Nothing is pushed.
Every number below comes from a command run in this session. Raw outputs are in `results/` and `results/eval/`.

## Status per finding
| Id | Fixed | What changed | Test that proves it |
|---|---|---|---|
| F1 ERC-8196 claim | Fixed (claim removed) | The wallet is called "policy wallet" everywhere. The Solidity header states it implements no published ERC interface. `REPORT.md` lists ERC-8196 conformance as not claimed. I did not implement the ERC-8196 interface, because the paper does not need it | `grep -rn 8196` finds only the disclaimers and the reviewer's own text |
| F2 TIMESTAMP in validation | Fixed in code. Bundler behaviour not tested | `validateUserOp` no longer reads `block.timestamp`. It returns `validUntil = expiry` inside validationData and the EntryPoint enforces it. A zero or above-uint48 expiry is refused so it can never turn into "no limit". `checkPolicy` and `settle` keep the clock check for the direct path | `test_userOp_validationIgnoresTheClock`, `test_userOp_returnsExpiryAsValidUntil`, `test_userOp_zeroExpiryNeverBecomesUnlimitedValidUntil`, `test_userOp_expiryAboveUint48Refused`, and against the REAL v0.7.0 EntryPoint `test_realEntryPoint_expiredIsRejectedByEntryPoint` (AA22) and `test_realEntryPoint_validWithinWindow` (inclusive boundary) |
| F3 compromised key, immortal expiry, ruleset, rotation, refund | Partly fixed. The false-Pass-inside-the-window case is NOT fixed | See the list under F3 below | new tests in `contracts/test/PolicyWallet.t.sol` (validity window, ruleset, rotation, refund, zero address) and reworked reviewer tests in `eval/test/Eval.t.sol` |
| F4 epoch resurrection | Fixed | `setEpochValid` is gone. `supersedeEpoch` is immediate and irreversible. `enableEpoch` accepts only an epoch higher than every epoch ever seen (`EpochNotNewer`) | `test_epoch_supersededNeverReturns`, `test_epoch_newerCanBeEnabledAndOlderStaysDead`, `test_epoch_cannotEnableAnAlreadySupersededNewerEpoch`, eval `testFuzz_supersededEpochStaysDead` |
| F5 evidence not bound to escrow, amount, supplier | Not fixed, by design | Stated as a design limit in `REPORT.md`. Needs mass balance and a legality registry, which are out of scope here | Reviewer cases D01 to D04 and G01 are still "ACCEPTED (design gap)" in `results/eval/adversarial.json` |
| F6 double counted loss overlap | Fixed | `rules.js` now uses the geodesic area of the union of the per-feature intersections (`unionIntersectionAreaHa`, `@turf/union`). Falls back to the plain sum only if the union operation throws | `packages/core/test/union-overlap.test.js` with the rand-1362 fixture (`fixtures/rand-1362.json`, built by `scripts/extract-rand1362.mjs`) |
| F7 oracle input handling | Fixed | Layer 1 validates receiver, amount and escrowId and throws `InvalidManifestError` listing every problem. The oracle server has a body limit, and returns 400, 404, 405, 413, 422 and only otherwise 500 | `layer1-validation.test.js` (28 cases), `server.test.js` (9 cases) |
| F8 short callData panic, double validation | Short callData fixed. Double validation not fixed | `UnsupportedCall(0x00000000)` instead of a slice panic. The same attestation in two userOps still validates twice and fails at execution (gas griefing only) | `test_userOp_shortCallDataIsACleanRevert`, eval `test_userOp_shortCallDataIsCleanRevert` |
| F9 rejecting payee | Not changed | Note only, as the review said | none |
| F10 Slither | Partly addressed | Zero address checks added for owner, entryPoint and oracle (the missing-zero-check results). Slither was not rerun | `test_constructor_zeroAddressRefused` |
| F11 stub vs LLM | Not changed | `REPORT.md` already says Layer 1 is a stub and the adversary is scripted | none |

### F3 in detail
- Maximum validity window: `maxValidity` (immutable, constructor). A verdict whose expiry is more than `maxValidity` seconds ahead reverts with `ValidityWindowTooLong`. Enforced at execution (the direct path and the execution phase of a userOp). Validation cannot read the clock, see F2.
- Pinned ruleset: `rulesetVersion` is stored in the wallet and compared (`WrongRuleset`). It checks before the signature, so it is enforced in validation too.
- Timelocked rotation: `proposeRotation(oracle, ruleset)`, then `activateRotation()` after `rotationDelay`, `cancelRotation()` any time. The old key keeps working during the delay. After activation the old key is dead.
- Fast stop: `supersedeEpoch` is immediate and irreversible, so the owner can kill every verdict of an epoch the moment a key theft is suspected.
- Refund path: the first funder of an escrow id becomes the payer and only that payer can top up (`NotPayer` for anyone else). After `refundDelay` the payer can take back the unreleased balance with `Escrow.refund`.
- Not fixed: a stolen oracle key can still sign a false Pass for a whitelisted payee and release the escrow inside the window, unless the owner reacts first. That is inherent to a single-signer oracle and needs a quorum or a TEE quote, which this prototype does not have. The owner key is a trust point and is not protected either.

## New numbers (rerun after the fixes)
Hardware is unchanged: Intel Core i7-11800H, 16 logical cores, Node v24.18.0 (`results/latency.json`).

### Tests
| Suite | Before | After |
|---|---|---|
| `forge test` in `contracts/` | 70 pass | 95 pass (PolicyWallet.t.sol 24 to 49) |
| core JS | 101 pass | 132 pass |
| oracle JS | 10 pass | 19 pass |
| `forge test` in `eval/` (reviewer, adapted) | 51 pass | 52 pass |
| mutants killed (`eval/run_mutants.py`, now runs reviewer and author suites together) | 17 of 17 | 25 of 25 (8 new mutants for the new checks) |
| real EntryPoint tests in `eval/aa` | 4 | 6 |

Reviewer tests that documented a flaw were rewritten to assert the fix: `test_ownerCanResurrectSupersededEpoch`, `test_ownerCanEnableAnyFutureEpoch`, `test_stolenOracleCanMintImmortalAttestation`, `testFuzz_anyRulesetVersionAccepted`, `test_noRefundPath`, `test_userOp_staleRevertsInsideValidation`, `test_userOp_shortCallDataPanics`. Two fuzz tests got their ranges bounded to the validity window.

### Gas (`results/gas-anvil.json`, `results/eval/feasibility.json`, receipts on Anvil)
| Path | Before | After | Change |
|---|---|---|---|
| `settle` direct by owner | 82,141 | 87,202 | +5,061 |
| `settle` via MockEntryPoint | 109,707 | 112,558 | +2,851 |
| `settle` via real v0.7.0 EntryPoint, deposit prefund (reviewer median of 7) | 138,846 | 141,939 | +3,093 |
| same, wallet prefund | 144,875 | 147,944 | +3,069 |
| Deploy PolicyWallet plus Escrow | 1,697,614 | 2,376,245 | +678,631 |
| Deploy MockEntryPoint | 337,648 | 368,343 | +30,695 |
| PolicyWallet runtime bytes | 6,193 | 8,099 | +1,906 (limit 24,576) |
| Escrow runtime bytes | 907 | 1,798 | +891 |

The direct path costs more because of the extra checks (window, pinned ruleset) and the oracle now being a storage read instead of an immutable. The mock path moves differently because the mock now decodes validationData. These are local figures with no bundler or paymaster.

### GIS time and oracle round trip (`results/latency.json`, median ms, n=15 unless noted)
| Series | Before | After |
|---|---|---|
| 1 plot | 0.47 | 0.55 |
| 10 plots | 7.66 | 9.21 |
| 50 plots | 49.2 | 53.7 |
| 100 plots | 86.8 | 95.5 |
| 256 vertices | 2.36 | 2.80 |
| 4096 vertices (n=5) | 263 | 273 |
| Round trip, 1 plot | 5.9 | 5.5 |
| Round trip, 10 plots | 14.4 | 12.5 |
| Round trip, 50 plots | 57.1 | 48.8 |

The union step adds roughly 10 percent to GIS time for plots that hit loss features. The round trip numbers are lower because this run was on an idle machine, so the two runs are not a controlled comparison. Do not read the round trip change as a speed-up.

### RQ1 correctness (`results/eval/rq1.json`, independent shapely implementation, rerun)
| Check | Before | After |
|---|---|---|
| Corpus, engine vs independent vs label | 67 of 67 | 67 of 67 |
| 1,500 random plots, default thresholds | 1,500 of 1,500 | 1,500 of 1,500 |
| 30 threshold pairs, 45,000 verdicts | 44,994 agree, 6 disagree (all rand-1362) | 0 disagreements in the grid |
| Overlap area difference vs independent | median 0.005 percent relative, p95 0.8, max 16.4 | max absolute difference 0.0005 ha, none above 0.01 ha |

The corpus itself did not change (`scripts/build-corpus.mjs` rebuilds the same labels and the engine still agrees 67 of 67).

### Reviewer adversarial run (`results/eval/adversarial.json`, 30 manifests, Anvil)
Outcome changes against the earlier run. S02 (2,000 tiny plots) was PAID and is now refused at validation (`plots: at most 500`). U01, N04, S04 and S05 used to throw an uncaught library error and now fail with a named validation issue. All five "ACCEPTED (design gap)" cases (F5) are unchanged. The case labelled "FAIL-CLOSED (exception)" in the reviewer's table now means a clean 422 at the HTTP layer rather than an uncaught exception.

## Not done, and why
- F5 and the claims RQ3, O3 and EAS are not supported and are listed as such in `REPORT.md`.
- ERC-7562 storage rules were not traced with a bundler. Only the TIMESTAMP rule (OP-011) was addressed.
- Slither was not rerun on the changed contracts.
- `scripts/measure-gas.mjs` was rerun but the L2 and USD grid is still assumption-based.
- Sepolia was not run (needs owner env).

## Reproduce
```
npm install && (cd contracts && forge build) && npm test
(cd eval && forge test && python3 run_mutants.py)
(cd eval/aa && forge build && forge test -vv)
anvil &
node scripts/scenarios.mjs all && node scripts/measure-gas.mjs && node scripts/measure-latency.mjs 15
node eval/adversarial.mjs && node eval/measure-feasibility.mjs
node eval/dump-engine.mjs && eval/.venv/bin/python -I eval/rq1_independent.py   # about 10 minutes
```
