# Production cap (mass balance limb), oracle side

Branch `yield-limb`, from origin/main (ZK v2 and the updated paper included). Nothing pushed.
This is an implementation consistency result. There is no field ground truth, and every yield number below is an UNVERIFIED assumption.

## Design

Paper Section III defines the mass balance limb as claimed volume <= k x sum of verified yield over the plots. The prototype now implements it on the oracle side only.

- `packages/core/src/yieldCap.js`: `computeYieldCap(plots, params)` returns the cap in kg of FFB as the sum over plots of `area_ha x yield(age class) x k x periodYears x 1000`. `checkProduction(claimedKg, cap)` is the limb (`claimed <= cap`, exactly at the cap passes).
- Area is the engine area (`polygonAreaHa`, geodesic on WGS84 with the ellipsoid correction), never the declared area. The task text said equal area projection. The engine already computes an ellipsoidal area and that is what is used, so no second area method was added.
- `packages/core/src/layer1.js`: plots carry an optional untrusted `ageClass` string, used only as a lookup key into the parameter table. When it is absent the bundle bytes are unchanged, so existing evidence hashes do not move.
- `packages/oracle/src/oracle.js`: `evaluate` adds the limb. The claim is the sum of `deliveries[].ffbKg`. With no deliveries there is no claim and the limb is vacuous (all existing scenarios are unaffected).
- Failure handling, all fail closed to Review (which the oracle does not sign): `production_exceeds_cap`, `production_claim_invalid` (missing or negative delivery weight, so a negative cannot offset another), `production_untraceable_delivery` (delivery for a plot not in the manifest), `production_plot_unrated` (unknown age class or no geometry).
- The claim is part of the evidence bundle, so the evidence hash and the signature bind the claimed volume.

### Decision: fold the limb into the existing verdict

Pass only if the spatial limb AND the production limb hold, otherwise Review or Fail. The EIP-712 typehash, `EUDRVerdictVerifier.sol`, `PolicyWallet` and the ZK path are untouched, so there is no gas delta and no contract change.

What it costs:

- The wallet and anyone reading the verdict cannot tell which limb failed. A Review could be a spatial review or an over-cap claim. The reason is only in the oracle refusal and the off-chain evidence.
- The cap parameters are not committed on chain. A verdict carries `rulesetVersion` but this change did not bump `RULESET_VERSION`, so two oracles with different parameters sign under the same ruleset id. Open problem below.
- An over-cap claim is Review, not Fail. Neither is signable, so the wallet outcome is the same.

## Assumptions list (all UNVERIFIED, none sourced, none a claim of agronomic accuracy)

| Parameter | Default | Where |
|---|---|---|
| FFB yield t/ha/year, immature | 0 | `DEFAULT_YIELD_PARAMS` |
| young | 10 | same |
| prime | 25 | same |
| old | 15 | same |
| extraction factor k | 1 (the claim is in FFB) | same |
| claim period | 1 year | same |
| age class of every corpus plot in the eval | prime | `eval/yield-corpus.mjs` |

The age class is declared by the manifest and is untrusted. A farmer who declares a higher yielding class raises their own cap. The cap therefore only bounds claims against the declared class, it does not verify the class.

## Measured

Tests, run once at the end (one heavy job at a time, `nice -n 10`):

| Suite | Result | Before this branch |
|---|---|---|
| packages/core (vitest) | 140 passed | 132 |
| packages/oracle (vitest) | 28 passed | 19 |
| contracts (`forge test`) | 123 passed, 0 failed | 122 (derived, the only added test is one) |

New tests:

- `packages/core/test/yieldCap.test.js` (8): engine area not declared area, exactly at cap passes, 1 percent over fails, zero area, unknown age class (including `toString`), 200 plots, bad parameters, and a seeded property test (300 trials) that adding a plot never lowers the cap.
- `packages/oracle/test/production.test.js` (9), the Foundry-free proof of the gate: a claim at the cap is signed, 1 percent over yields no signature and the reason `production_exceeds_cap`, split deliveries do not help, a negative delivery cannot offset, untraceable delivery, unrated plot, untrusted verdict and area fields cannot raise the cap, no deliveries is vacuous, the claim is bound into the evidence hash.
- `contracts/test/PolicyWallet.t.sol::test_revert_overCapClaimHasNoAttestation`: with no oracle signature (which is what an over-cap claim produces) `settle` reverts with `InvalidEUDRVerification`. It needs no contract change. It is the same mechanism as the existing missing signature test, named for the limb. The link between the cap and the missing signature is proved by the oracle test, not by Foundry.

Corpus eval (`eval/yield-corpus.mjs`, output `results/yield-corpus.json`): 67 plots, one synthetic claim per plot at a multiple of that plot's own cap, with the layers loaded by `loadLayers`.

| Claim / cap | Production flagged | Signable (status compliant) |
|---|---|---|
| 0.5 | 0 of 67 | 25 |
| 1.0 (exactly at cap) | 0 of 67 | 25 |
| 1.01 | 63 of 67 | 0 |
| 2.0 | 63 of 67 | 0 |

The 4 never flagged are the zero area invalid geometries (`invalid_geometry-052`, `-053`, `-054`, `-056`). Their cap is 0 and the synthetic claim is 0, and they already fail the spatial limb. The 25 signable are the spatial result alone (12 compliant, 12 adjacent_to_loss, 1 invalid_geometry that still evaluates as compliant under the engine, unchanged by this branch). This shows the gate behaves consistently with its definition. It says nothing about real over-reporting.

## Reproduce

```
cd prototype
nice -n 10 npx vitest run --root packages/core
nice -n 10 npx vitest run --root packages/oracle
(cd contracts && nice -n 10 forge test)
nice -n 10 node eval/yield-corpus.mjs
```

## Open problems

1. The yield table is invented. It needs a cited, locally calibrated source (and a read of that source) before any real claim.
2. Age class is self declared. A binding to verified planting data or a satellite derived age is needed, otherwise the cap is only as honest as the label.
3. Overlapping plots in one manifest are summed, so overlap inflates the cap. The union area helper exists in `geometry.js` but is not used here.
4. The wallet cannot tell which limb failed, and the cap parameters are not committed in the signed ruleset id. Bumping `RULESET_VERSION` or hashing the parameters into it would fix the second part without a typehash change.
5. The claim is a single annual FFB figure. No period split, no carry over stock, no conversion to CPO, and `core/massBalance.js` (the ledger) is still not wired.
6. The cap is not on the ZK path by design. The ZK layer exposes only a coarse area class, so an exact cap there would reintroduce the area leak. The oracle sees the exact geometry, so the cap leaks nothing new to the oracle.
7. Environment note: `prototype/node_modules` in this worktree was a symlink into the main checkout, so the oracle tests silently imported the main checkout's core. It was replaced by an untracked directory of symlinks that points `@geotrace/*` and `@paperb/oracle` at this worktree. Not part of the commit.
