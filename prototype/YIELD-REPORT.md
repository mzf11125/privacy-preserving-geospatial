# Production cap (mass balance limb), oracle side

Branch `yield-limb`, from origin/main (ZK v2 and the updated paper included). Nothing pushed.
This is an implementation consistency result. There is no field ground truth.

**Update 4 Dec 2026 (owner decision, second update, wording corrected the same day): the cap is a TYPICAL-HIGH SCREEN built from an official POTENTIAL yield table by age, not a yield estimate and not a ceiling against observation.** Observed large company blocks exceed it (see "Observed company yields"), so it can send a true high yielder to Review. The per class values are 0 (immature), 28.0 (young), 35.0 (prime) and 27.0 (old) t FFB per hectare per year, from Permentan 131/2013 Tabel 3 (PPKS 2009), best land class S1, maximum over the ages in each class. They replace the flat 30.6 ceiling of the first update on the same day, which replaced the invented 10, 25, 15 placeholders. See the section "The ceiling". Text further down that describes the 30.6 table or the invented table is history.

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

## The ceiling

Source. Menteri Pertanian Republik Indonesia, Lampiran Peraturan Menteri Pertanian Nomor 131/Permentan/OT.140/12/2013 of 31 December 2013, "Pedoman Budidaya Kelapa Sawit (Elais guineensis) yang Baik", Tabel 3 "Potensi Produksi Kelapa Sawit Umur 3-25 Tahun Pada Setiap Kelas Kesesuaian Lahan", unit TBS (FFB) ton/ha/th, credited inside the document "Sumber : PPKS (2009)". Fetched 2026-12-04 from peraturan.bpk.go.id, 1,476,064 bytes, sha256 `6a0860a2...a05a73`. The text calls the numbers potentials ("secara potensial"). It is a national guideline for mineral soil, with no region, and smallholder and estate are not separated. The reuse terms are UNVERIFIED (the PDF states none), so the PDF and the whole table are not committed, only the four values below. Details in DATA-SOURCES.md section 7c.

What it is. `DEFAULT_YIELD_PARAMS.yieldTPerHaYear` is `{ immature: 0, young: 28.0, prime: 35.0, old: 27.0 }` t FFB per hectare per year, k = 1, one year. Each value is the maximum of the table over the ages inside our class, for land class S1:

| Class | Ages | Value | Where it comes from |
|---|---|---|---|
| immature | 0 to 2 | 0 | the table starts at age 3 (6.0), no source value before it, so no production claim |
| young | 3 to 7 | 28.0 | age 7, S1 |
| prime | 8 to 18 | 35.0 | ages 10 to 12, S1 |
| old | 19 and over | 27.0 | age 19, S1. The table declines after and ends at age 25. Ages beyond 25 are ASSUMED not to exceed the age 19 value |

Why class maxima and not a per year lookup. The Descals derived age has an RMSE of 2.65 years overall and 4.89 for smallholders, and plots can mix ages, so a per year lookup would claim precision the age does not have. The maximum over the class is the valid upper bound. Why S1. The plot's land class is unknown, so the best case is the only safe bound. A lower class would be tighter (S2 maxima 26, 32, 26 and S3 maxima 23, 30, 24).

Why it is a loose screen and not a ceiling. These are potentials (best case, good practice), not observed yields. They sit far above the 2020 national means from Zhao et al. 2023, 15.3 for smallholders and 19.7 for large plantations, which are context only. The prime value 35.0 is also above the attainable 30.6 that Zhao quote from Monzon et al. 2021 (the S2 peak 32.0 and S3 peak 30.0 bracket it). The young value is driven by age 7 and is more than four times the age 3 value of 6.0.

What it cannot do. It does not catch a claim that is inflated but still below the cap, and it is not a ceiling against observation, because the best company blocks exceed it (next section), so it can send a true high yielder to Review. A plot whose real yield is 12 t per hectare can claim 25 t and pass. It only refuses claims no palm could deliver even at the potential, and any claim from a plot the oracle cannot rate. The age class is derived from the Descals raster, so a wrong raster year can move a plot to another class, and an immature plot has a cap of 0.

Discrepancy kept open. The table peaks at ages 10 to 12 and declines from 13, while Zhao et al. 2023 say the peak is around 8 to 9 and held to 18, with decline from 19. The age class boundaries (immatureMax 2, youngMax 7, primeMax 18) follow the Zhao shape. Because each class takes the table maximum, the discrepancy cannot make the cap lower than the table, but it means the class edges are not tuned to the table.

Superseded. The flat 30.6 ceiling (Zhao et al. 2023 quoting Monzon et al. 2021) is no longer the cap. It stays as context. The constant `YIELD_CEILING_T_FFB_HA_YEAR` was removed so no unused default is left.

Still unvalidated and tagged ASSUMPTION in the code: `minMajorityShare`, `minPalmShare`, the sampling coverage and work caps, the 1,500 overlap test budget and the 500 plot bound.

Effect on the ruleset id (third change). The id hashes the effective parameters. The default `yieldRulesetId()` is now `EUDR-ID-HONESTY-1.0.0+YIELD:0xa57f5d7e91b8722bd6f149cc39bd4e4ea3c37096e4b8ba18df6d6adf8e6a3856`. It was `0x47b8baf7...` for the flat 30.6 table and `0x60b38fa6...` for the invented table. A policy wallet pinned to an earlier id reverts `WrongRuleset` on `settle` and `settleWithProof` until the timelocked rotation. Testnet only, nothing is deployed. The composed id in `results/legality/legality-corpus.json` follows.

Measured on 4 Dec 2026 (clean copy of the branch, see Reproduce). Core 300 tests passed, oracle 124 passed, zk 23 passed. Corpus eval compared with the flat 30.6 run: the summary counts by claim factor, every derived age class, every unrated reason and every claim cell are identical, because 45 of 67 plots are unrated and 4 are immature with cap 0, and every claim is a multiple of the plot's own cap. Only the params and the `capKg` of the 18 rated bearing plots (3 young, 3 prime, 12 old) changed. In `legality-corpus.json` only `rulesetId` changed.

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

## Parameter status

| Parameter | Default | Status |
|---|---|---|
| FFB ceiling, immature | 0 | Permentan 131/2013 Tabel 3 starts at age 3, no source value before |
| FFB ceiling, young, prime, old | 28.0, 35.0, 27.0 t/ha/yr | Permentan 131/2013 Tabel 3 (PPKS 2009), S1, maximum over the ages in the class. Potentials, not yields |
| extraction factor k | 1 (the claim is in FFB) | Design choice |
| claim period | 1 year | Design choice |
| minMajorityShare 0.6, minPalmShare 0.8, coverage 0.99, work caps | as in code | ASSUMPTION, UNVERIFIED |

The age class is derived from the planting year raster, the manifest label is only a consistency check (see AGE-REPORT.md). The sections below that describe an invented table or a self declared age describe earlier states of the branch.

## Measured

Tests, run once at the end (one heavy job at a time, `nice -n 10`):

| Suite | Result |
|---|---|
| packages/core (vitest) | 300 passed (15 files), 298 before the ceiling change |
| packages/oracle (vitest) | 124 passed (11 files) |
| contracts (`forge test`) | not re-run for the ceiling change, no contract changed |

These were run once in a clean copy of the worktree (`git archive HEAD` into the scratchpad, workspace links resolving inside the copy). The scripts that need a local chain (`scenarios.mjs`, `anvil-gas.sh`) were not run, they only changed to pin `yieldRulesetId()`.

New tests:

- `packages/core/test/yieldCap.test.js` (18, the original 8 plus 10 for the fixes below): engine area not declared area, exactly at cap passes, 1 percent over fails, zero area, unknown age class (including `toString`), 200 plots, bad parameters, and a seeded property test (300 trials) that adding a plot never lowers the cap.
- Fix coverage: `checkProduction` on NaN, both infinities, negative, strings, null, objects and the 1e308 plus 1e308 overflow, a cap that overflows, a non-array or 501 plots, 500 copies of one plot, duplicates beside a distinct plot, partial and nested overlap versus touching plots, the self declared age class, and the ruleset id per table.
- `packages/oracle/test/production.test.js` (13, the original 9 plus overflow to Review, 500 copies, non-array `deliveries`, and the ruleset id per table), the Foundry-free proof of the gate: a claim at the cap is signed, 1 percent over yields no signature and the reason `production_exceeds_cap`, split deliveries do not help, a negative delivery cannot offset, untraceable delivery, unrated plot, untrusted verdict and area fields cannot raise the cap, no deliveries is vacuous, the claim is bound into the evidence hash.
- `contracts/test/PolicyWallet.t.sol::test_revert_overCapClaimHasNoAttestation`: with no oracle signature (which is what an over-cap claim produces) `settle` reverts with `InvalidEUDRVerification`. It needs no contract change. It is the same mechanism as the existing missing signature test, named for the limb. The link between the cap and the missing signature is proved by the oracle test, not by Foundry.

Corpus eval (`eval/yield-corpus.mjs`, output `results/yield-corpus.json`): 67 plots, one synthetic claim per plot at a multiple of that plot's own cap, with the layers loaded by `loadLayers`.

Current run (4 Dec 2026, Permentan class ceilings, real Descals tiles):

| Claim / cap | Production flagged | Over cap | Signable (status compliant) |
|---|---|---|---|
| 0.5 | 45 of 67 | 0 | 8 |
| 1.0 (exactly at cap) | 45 of 67 | 0 | 8 |
| 1.01 | 63 of 67 | 18 | 2 |
| 2.0 | 63 of 67 | 18 | 2 |

The 45 flagged at 0.5 and 1.0 are the unrated plots (no palm pixel, partial palm cover, mixed ages, invalid geometry, too small, outside tiles). The 18 over cap at 1.01 are the rated bearing plots (3 young, 3 prime, 12 old). The 4 immature plots have cap 0 and a claim of 0. These counts are identical to the runs with the invented table and with the flat 30.6 table. This shows the gate behaves consistently with its definition. It says nothing about real over-reporting.

## Reproduce

```
cd prototype
nice -n 10 npx vitest run --root packages/core
nice -n 10 npx vitest run --root packages/oracle
(cd contracts && nice -n 10 forge test)
GEOTRACE_AGE_TILES_DIR=<25 Descals riau tiles> nice -n 10 node eval/yield-corpus.mjs
```

## What changed after the independent review

1. A committed `node_modules` symlink to another checkout was removed from the index and `node_modules` is ignored for any entry type. It stays in the history of this unpushed branch (commit 640882b), history was not rewritten, a squash is the owner's decision.
2. Overflow and non-finite handling, see Design.
3. Ruleset id derived from the yield table, see the ruleset section.
4. Duplicate and overlapping plots, see the overlap section.
5. Also fixed, low severity: a non-array `deliveries` field is now an `InvalidManifestError`, so it cannot make the production limb vacuous.

## Yield sources read

Retrieved 2026-12-03 by the owner side research pass. Every quote below is verbatim (marked as quotes) from the page named, nothing is recalled from memory.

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
| Tonnes per hectare by age | YES, potentials only: Permentan 131/2013 Tabel 3 (PPKS 2009), land classes S1 to S3, ages 3 to 25, text readable by pdftotext. Not observed yields. Zhao Fig. 1 itself is an image with no readable values |
| 30.6 t FFB/ha/yr attainable yield | Context only now (Zhao et al. 2023 quoting Monzon et al. 2021, Monzon et al. 2021 itself not read). No longer the cap |
| immature 0 | Yes, qualitatively (bearing starts about 3 years after planting) |
| 15.3, 19.7 (2020 national means) | Context only, not used in the cap |
| young 10, prime 25, old 15 (the earlier table) | Removed. They were from no source |

### Observed company yields (Monzon et al. 2023, full text read 2026-12-04, Fig. 4 as a plot only)

Monzon et al. 2023, Agricultural Systems 210:103689, DOI 10.1016/j.agsy.2023.103689. The full text was read from the open access copy at https://edepot.wur.nl/636416 (13 pages, sha256 `98884c2d...ffa1fac`). It is a READ source only: no data file was copied and nothing is redistributed. Licence, verbatim from page 1: "This is an open access article under the CC BY-NC-ND license (http://creativecommons.org/licenses/by-nc-nd/4.0/)." No derivatives, so only short attributed quotes are used.

Fig. 4 plots measured FFB yield by palm age for large plantations, "207 commercial blocks located in mineral soils in Sumatra and Kalimantan between 2010 and 2020 (total of 1908 block-year observations)" from "two private oil palm companies". The values below were read BY EYE from a plot, so they are APPROXIMATE (about +/- 2 t) and are not citable numbers: about 40 to 46 t FFB/ha/yr at ages 7 to 10 for the best large company block-years (n=1908, two companies, Sumatra and Kalimantan), the ten best blocks per age about 36 to 43 at ages 6 to 12 and about 28 to 33 beyond age 19. So the Permentan class maxima 28, 35 and 27 are NOT a ceiling against observation. A legitimate high yielding company block can exceed them and be sent to Review.

The same paper (Sec. 2.3) treated smallholder fields with annual FFB yield above 35 t/ha as unrealistic: "in some fields, annual FFB yield exceeded 35 t FFB ha-1, suggesting that the reported harvested FFB may have included bunches from other adjacent fields". Those fields were excluded after verification. This is consistent with the 35.0 prime value as a screen for smallholder claims, but it is a data cleaning rule of that paper and not a measured ceiling.

Open item: calibration needs the underlying data. The company block database is described in Agus et al. 2023 (cited inside Monzon, not fetched) and could also come from company records. Until then no percentile (P90, P95) can be proposed.

The earlier statement that only the abstract was read is superseded. The abstract quote ("Average yield represented 42% of the attainable yield, with largest yield gaps occurring in young plantations.") stays valid.

### Oil extraction rate and k

The only OER figure found in a fetched page is 21 percent, "using an average OER of 21 % and no impact of BMPs on OER, that Indonesia could produce 3.6 MMT more CPO" (Sugianto et al. 2025, Agricultural Systems 224, 104269, DOI 10.1016/j.agsy.2025.104269, https://edepot.wur.nl/687788). It is an assumption inside a national scenario, not a measurement, and the same paper says dura-heavy smallholder fields have a lower OER. The claim in this prototype is in FFB, so k = 1 and no OER is applied. Nothing to apply. A CPO claim would need a cited OER range, which is UNVERIFIED beyond that single scenario value.

### Not fetched

yieldgap.org Indonesia oil palm page (the cited source of Zhao Fig. 1), Woittiez et al. 2017 full text (European Journal of Agronomy 83, 57-77), BPS Statistik Kelapa Sawit Indonesia, PPKS (IOPRI) standard yield tables, Monzon et al. 2021. These are the next targets for real by-age numbers. Monzon et al. 2021 is the original source of the 30.6.

## Open problems

1. The cap is a typical-high screen, not a yield and not a ceiling against observation. Decision (4 Dec 2026, owner): the earlier decisions of that day (placeholders stay, then a flat 30.6) are SUPERSEDED. The cap now uses the class maxima of the official potential table (0, 28.0, 35.0, 27.0, Permentan 131/2013 Tabel 3, PPKS 2009, S1). These are potentials far above observed means, so inflation below the cap (25 t claimed where 12 t is real) is not caught, the best observed company blocks exceed it so a true high yielder can go to Review (Monzon et al. 2023 Fig. 4, approximate), the table and Zhao disagree on the age of the peak, the land class is unknown so S1 is used, and ages beyond 25 are assumed not to exceed the age 19 value. A calibrated observed by age table needs the underlying data (Agus et al. 2023 or company records) and remains future work and can replace the table through the per class override.
2. The age class is now derived from the Descals planting year raster (see AGE-REPORT.md). Its error (RMSE 2.65 years overall, 4.89 smallholder) can move a plot across a class edge, and an immature plot has a cap of 0.
3. Overlapping plots are refused, not merged. A manifest of adjacent plots with tiny digitizing overlaps will be Review until fixed.
4. The wallet cannot tell which limb failed, and a Pass with no deliveries is indistinguishable on chain from a Pass that was checked against the cap.
5. The claim is a single annual FFB figure. No period split, no carry over stock, no conversion to CPO, and `core/massBalance.js` (the ledger) is still not wired. Float summation can differ from a single multiplication in the last digits (about 5e-7 kg for 500 plots), so split deliveries exactly at the cap may be refused.
6. The cap is not on the ZK path by design. The ZK layer exposes only a coarse area class, so an exact cap there would reintroduce the area leak. The oracle sees the exact geometry, so the cap leaks nothing new to the oracle.
7. The corpus eval is circular. Claims are multiples of the oracle's own cap, so it checks plumbing only.
8. Environment note: `prototype/node_modules` in this worktree is an untracked directory of symlinks into the main checkout's dependencies, with `@geotrace/*` and `@paperb/oracle` pointing at this worktree. Not part of any commit.
