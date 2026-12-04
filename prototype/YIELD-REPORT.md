# Production cap (mass balance limb), oracle side

Branch `yield-limb`, from origin/main (ZK v2 and the updated paper included). Nothing pushed.
This is an implementation consistency result. There is no field ground truth, and every yield number below is an UNVERIFIED assumption.

## Design

Paper Section III defines the mass balance limb as claimed volume <= k x sum of verified yield over the plots. The prototype now implements it on the oracle side only.

- `packages/core/src/yieldCap.js`: `computeYieldCap(plots, params)` returns the cap in kg of FFB as the sum over plots of `area_ha x yield(age class) x k x periodYears x 1000`. `checkProduction(claimedKg, cap)` is the limb (`claimed <= cap`, exactly at the cap passes).
- Area is the engine area (`polygonAreaHa`, geodesic on WGS84 with the ellipsoid correction), never the declared area. The task text said equal area projection. The engine already computes an ellipsoidal area and that is what is used, so no second area method was added.
- `packages/core/src/layer1.js`: plots carry an optional untrusted `ageClass` string, used only as a lookup key into the parameter table. When it is absent the bundle bytes are unchanged, so existing evidence hashes do not move.
- `packages/oracle/src/oracle.js`: `evaluate` adds the limb. The claim is the sum of `deliveries[].ffbKg`. With no deliveries there is no claim and the limb is vacuous (all existing scenarios are unaffected).
- Failure handling, all fail closed to Review (which the oracle does not sign): `production_exceeds_cap`, `production_claim_invalid` (missing, negative or non-finite delivery weight, or a total that overflows to Infinity, so a negative cannot offset another), `production_untraceable_delivery` (delivery for a plot not in the manifest), `production_plot_unrated` (unknown age class, no geometry, a duplicate or overlapping plot, or a cap that is not finite).
- `checkProduction` never throws. It returns `ok: false` with `invalid: true` for any claim or cap that is not a finite non-negative number (NaN, Infinity, negative, string, null, an overflowed sum). `computeYieldCap` returns a NaN cap with an unrated reason for a non-array or more than 500 plots, and when any per plot cap or the total is not finite. Bad parameters still throw, because they are an operator error and not manifest input.
- The claim is part of the evidence bundle, so the evidence hash and the signature bind the claimed volume.

### Decision: fold the limb into the existing verdict

Pass only if the spatial limb AND the production limb hold, otherwise Review or Fail. The EIP-712 typehash, `EUDRVerdictVerifier.sol`, `PolicyWallet` and the ZK path are untouched, so there is no gas delta and no contract change.

What it costs:

- The wallet and anyone reading the verdict cannot tell which limb failed. A Review could be a spatial review or an over-cap claim. The reason is only in the oracle refusal and the off-chain evidence.
- The cap parameters are committed through the ruleset id, see the next section.
- An over-cap claim is Review, not Fail. Neither is signable, so the wallet outcome is the same.

## Ruleset id per yield table

Finding: two oracles with different yield tables used to sign under the same `rulesetVersion` bytes32, so a wallet pin and an auditor could not tell which table was enforced.

Options measured:

- Bump `RULESET_VERSION`. The string `EUDR-ID-HONESTY-1.0.0` is hardcoded in 12 tracked files outside `packages/core` (Solidity tests and deploy scripts, `anvil-gas.sh`, `data/corpus/engine-check.json`). A bump touches every one and still gives one id for every table.
- Derive the id from the table. Chosen. `yieldRulesetId(params)` in `core/src/yieldCap.js` returns `RULESET_VERSION + "+YIELD:" + keccak256(canonicalJson(effective params))`, where effective params are the defaults merged with the overrides. The oracle signs under that id (`oracle.rulesetId`) and `rulesetVersionHash` of it is the bytes32 in the verdict. `scripts/lib/chain.mjs` and `scripts/scenarios.mjs` pin `yieldRulesetId()` for the default table. No `RULESET_VERSION` bump, no Solidity edit, no contract constant change, the typehash is untouched, and `forge test` is unchanged.

What a wallet and an auditor can now know:

- A wallet pinned to `keccak256(yieldRulesetId(T))` accepts verdicts only from an oracle running table T. A different table gives `WrongRuleset`.
- An auditor holding the verdict and the published table T can recompute the id and check the bytes32. This proves which table the oracle claims to have used, bound by the oracle signature. It does not prove the table is agronomically right.
- The base GIS ruleset is still readable as the prefix of the id string, but only the hash is on chain, so the auditor needs the table to reproduce it.
- Not solved: the ruleset hash does not say whether the production limb was exercised. A verdict with no deliveries is still vacuous on that limb and carries the same id as one with deliveries.
- Existing signed verdicts under the bare `RULESET_VERSION` id are no longer what the oracle produces. A wallet pinned to the old id must rotate its ruleset pin (timelocked) to accept the new oracle.

## Plot overlap, duplicates and the age class

`computeYieldCap` no longer sums areas blindly. Exact duplicates are detected by the hash of the normalized geometry (cheap, so 500 copies cost 500 hashes and no polygon intersection). Distinct geometries are compared pairwise, after a bounding box prefilter, with the GIS engine's `polygonsIntersect` (real shared area above its minimum overlap, touching edges do not count). Every plot in a duplicate or overlapping set contributes 0 and is unrated, so the oracle returns Review. This refuses to rate rather than computing the union area, because refusing is simple to test and cannot over-count. The cost is that a legitimate manifest with sloppy overlapping plots needs fixing, which is the intended fail closed behavior.

The age class is self declared and untrusted. The code only uses it as a lookup key. A farmer who declares `prime` for an old plot raises their own cap, and nothing in this change detects that. A test documents it.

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
| packages/core (vitest) | 150 passed (10 files) | 132 |
| packages/oracle (vitest) | 32 passed (4 files) | 19 |
| contracts (`forge test`) | 123 passed, 0 failed, 0 skipped | 122 (derived, the only added test is one) |

These were run once in a clean copy of the worktree (`git archive HEAD` into the scratchpad, workspace links resolving inside the copy). The scripts that need a local chain (`scenarios.mjs`, `anvil-gas.sh`) were not run, they only changed to pin `yieldRulesetId()`.

New tests:

- `packages/core/test/yieldCap.test.js` (18, the original 8 plus 10 for the fixes below): engine area not declared area, exactly at cap passes, 1 percent over fails, zero area, unknown age class (including `toString`), 200 plots, bad parameters, and a seeded property test (300 trials) that adding a plot never lowers the cap.
- Fix coverage: `checkProduction` on NaN, both infinities, negative, strings, null, objects and the 1e308 plus 1e308 overflow, a cap that overflows, a non-array or 501 plots, 500 copies of one plot, duplicates beside a distinct plot, partial and nested overlap versus touching plots, the self declared age class, and the ruleset id per table.
- `packages/oracle/test/production.test.js` (13, the original 9 plus overflow to Review, 500 copies, non-array `deliveries`, and the ruleset id per table), the Foundry-free proof of the gate: a claim at the cap is signed, 1 percent over yields no signature and the reason `production_exceeds_cap`, split deliveries do not help, a negative delivery cannot offset, untraceable delivery, unrated plot, untrusted verdict and area fields cannot raise the cap, no deliveries is vacuous, the claim is bound into the evidence hash.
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

## What changed after the independent review

1. A committed `node_modules` symlink to another checkout was removed from the index and `node_modules` is ignored for any entry type. It stays in the history of this unpushed branch (commit 640882b), history was not rewritten, a squash is the owner's decision.
2. Overflow and non-finite handling, see Design.
3. Ruleset id derived from the yield table, see the ruleset section.
4. Duplicate and overlapping plots, see the overlap section.
5. Also fixed, low severity: a non-array `deliveries` field is now an `InvalidManifestError`, so it cannot make the production limb vacuous.

## Yield sources read

Documentation only. No default, computed value, test or result file changed. Retrieved 2026-12-03 by the owner side research pass. Every quote below is verbatim (marked as quotes) from the page named, nothing is recalled from memory.

### Zhao et al. 2023, accepted manuscript, READ

- Citation: Zhao J, Elmore AJ, Lee JSH, Numata I, Zhang X, Cochrane MA. Replanting and yield increase strategies for alleviating the potential decline in palm oil production in Indonesia. Agricultural Systems 210 (2023) 103714, DOI 10.1016/j.agsy.2023.103714.
- URL fetched: https://par.nsf.gov/servlets/purl/10488429 (NSF Public Access Repository, labelled Accepted Manuscript). The publisher version was not read. License UNVERIFIED, the PDF is not committed.
- Quote on age shape: "Approximately three years after planting, oil palms start to bear a few fruits. Annual yields increase very quickly thereafter and peak when around 8-9 years old (Woittiez et al., 2017). Peak yields are typically maintained until reaching 18 years old. From 19 years old onward, yields of palm oil decline gradually"
- Quote on national yields: "average oil palm yields across Indonesia were only 15.3 and 19.7 tons FFB per hectare for smallholders and large plantations in 2020, which is far lower than the attainable yield of 30.6 ton FFB per hectare (Monzon et al., 2021)"
- The 30.6 figure is cited in Zhao to Monzon et al. 2021, not to Monzon et al. 2023. That distinction is kept exact everywhere.

### What it supports and what it does not

| Item | Supported by the sources reached? |
|---|---|
| Age class boundaries 2, 7, 18 (bearing from about 3, peak about 8 to 9, maintained to 18, decline from 19) | Yes, consistent with the cited shape (qualitative) |
| Tonnes per hectare by age | NO. Zhao Fig. 1 is an image with no readable axis values. No readable by-age table exists in the sources reached |
| young 10, prime 25, old 15, immature 0 t FFB/ha/yr | ASSUMPTION, UNVERIFIED, from no source |
| 15.3, 19.7 (2020 national means) and 30.6 (attainable), t FFB/ha/yr | Plausibility context only. Prime 25 lies between the means and the attainable, which is context and not a derivation |

### Monzon et al. 2023, NOT readable

DOI 10.1016/j.agsy.2023.103689. The full text download was truncated on every attempt. Only the abstract was read, via the Semantic Scholar API, and it has no tonnes by age. Nothing is attributed to it except what that abstract says ("Average yield represented 42% of the attainable yield, with largest yield gaps occurring in young plantations."). The earlier comment claims of a 5 to 10 year peak and a 13.9 t FFB/ha/yr mean were removed because nobody read them there.

### Oil extraction rate and k

The only OER figure found in a fetched page is 21 percent, "using an average OER of 21 % and no impact of BMPs on OER, that Indonesia could produce 3.6 MMT more CPO" (Sugianto et al. 2025, Agricultural Systems 224, 104269, DOI 10.1016/j.agsy.2025.104269, https://edepot.wur.nl/687788). It is an assumption inside a national scenario, not a measurement, and the same paper says dura-heavy smallholder fields have a lower OER. The claim in this prototype is in FFB, so k = 1 and no OER is applied. Nothing to apply. A CPO claim would need a cited OER range, which is UNVERIFIED beyond that single scenario value.

### Not fetched

yieldgap.org Indonesia oil palm page (the cited source of Zhao Fig. 1), Woittiez et al. 2017 full text (European Journal of Agronomy 83, 57-77), BPS Statistik Kelapa Sawit Indonesia, PPKS (IOPRI) standard yield tables, Monzon et al. 2021. These are the next targets for real by-age numbers.

## Open problems

1. The tonnes per class are invented assumptions. Only the age class boundaries have a cited shape (Zhao et al. 2023, accepted manuscript read, see Yield sources read). A cited, locally calibrated by-age table (and a read of it) is needed before any real claim. Decision (4 Dec 2026, delegated to the maintainers by the owner): the per class yields stay explicit placeholders and no value is changed without a source that can be read in full, because replacing them with a cited ceiling would change the cap and force a new evaluation and audit for a number that still would not be a by age yield. A real calibration needs either the full text of Monzon et al. 2023 (for example through the university library) or local plantation records supplied by an operator, and it is listed as future work in the paper.
2. Age class is self declared. A binding to verified planting data or a satellite derived age is needed, otherwise the cap is only as honest as the label.
3. Overlapping plots are refused, not merged. A manifest of adjacent plots with tiny digitizing overlaps will be Review until fixed.
4. The wallet cannot tell which limb failed, and a Pass with no deliveries is indistinguishable on chain from a Pass that was checked against the cap.
5. The claim is a single annual FFB figure. No period split, no carry over stock, no conversion to CPO, and `core/massBalance.js` (the ledger) is still not wired. Float summation can differ from a single multiplication in the last digits (about 5e-7 kg for 500 plots), so split deliveries exactly at the cap may be refused.
6. The cap is not on the ZK path by design. The ZK layer exposes only a coarse area class, so an exact cap there would reintroduce the area leak. The oracle sees the exact geometry, so the cap leaks nothing new to the oracle.
7. The corpus eval is circular. Claims are multiples of the oracle's own cap and every plot is assumed prime, so it checks plumbing only.
8. Environment note: `prototype/node_modules` in this worktree is an untracked directory of symlinks into the main checkout's dependencies, with `@geotrace/*` and `@paperb/oracle` pointing at this worktree. Not part of any commit.
