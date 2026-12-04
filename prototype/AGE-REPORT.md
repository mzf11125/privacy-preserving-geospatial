# Derived Plantation Age for the Oracle Production Cap

Branch `real-age` in worktree `/home/zidan/Documents/Github/thesis-paper-real-age`. Nothing pushed. No changes to `contracts/`, `paper/main.tex` or the ZK path. This revision answers the review in `/home/zidan/Documents/Github/review-age.md` (verdict NOT READY).

## Summary

The production cap used to trust a self declared `ageClass`. It now derives the age class from the Descals et al. (2024) 30 m planting year raster. The manifest `ageClass` is only a consistency check (`declared_age_mismatch`). Every case that cannot be rated, including hostile or oversize input and any internal error, is unrated and the verdict is Review with no signature. A caller cannot inject a derived age: the `plot.derivedAge` path was removed from `computeYieldCap` (test: `plot.derivedAge is ignored`).

## Dataset and pixel encoding (re-measured)

Source: Descals, Gaveau, Wich, Szantoi, Meijaard (2024), "Global mapping of oil palm planting year from 1990 to 2021", Earth System Science Data 16(11), 5111 to 5129, DOI 10.5194/essd-16-5111-2024. Dataset: Descals (2024), "Global oil palm extent and planting year from 1990 to 2021", Zenodo v1.2, DOI 10.5281/zenodo.13379129, CC BY 4.0. Full citation fields, licence quotes and commands are in `data/layers/provenance.json` (`planting_year`). The raw data is not redistributed in the repo.

The earlier report histogram was wrong (it assumed every tile is 3334 x 3334). The counts below come from a full pass per tile, one tile in memory at a time (peak RSS 159 MB), over the 25 Riau tiles:

```
nice -n 10 python3 -I scripts/age-tiles-audit.py <riau_tiles dir> data/layers/descals-yop-riau-tiles.manifest.json results/age-histogram.json
```

| Quantity | Measured | Old report |
|---|---|---|
| Tile dimensions | 3334 or 3335 per axis (4 combinations, tiles overlap by one row or column) | 3334 x 3334 |
| Total pixels | 277,955,584 | 277,888,900 |
| Value 0 | 214,858,328 | 258,029,144 |
| Value 1989 | 3,802,930 | 3,802,930 |
| Values 1990 to 2021 | 59,285,392 | 16,047,892 |
| Value 2022 | 8,934 | 8,934 |
| Distinct values | 35 (0 and 1989 to 2022) | same set |

These agree exactly with the reviewer's independent figures (214,858,328, 59,285,392 and 277,955,584), no disagreement. Raw output, with per tile and per year counts: `results/age-histogram.json`.

Claim supported: only these 35 values occur. Claim NOT supported: what 1989 and 2022 mean. The Zenodo record and the ESSD paper do not document the pixel encoding or nodata (the strings 1989, nodata and pre-1990 do not occur in the paper text). The code reads 0 as no palm, 1989 as the year 1989 and 2022 as the year 2022. All three are INFERRED, and `ageLayer.js` says so in comments. Impact: 3.8 million pixels carry 1989 and are class `old` either way if it means "1989 or earlier". The paper says the product spans 1990 to 2021, so 2022 is itself an anomaly (0.003 percent of palm pixels). The raster year is the land preparation date (lowest NDWI), not the planting date.

## What the fixes do

1. **Hostile geometry (HIGH).** `checkCoordinates` runs before any area or raster work: only finite JSON numbers, lon in [-180, 180], lat in [-90, 90], no null, string, NaN, Infinity or 1e999, at most 5,000 positions. Caps per plot (`DEFAULT_AGE_SAMPLING`, all bound into the ruleset id): the plot bounding box may cover at most 100,000 pixels (about 9,000 ha of bbox), and pixels x 16 subpixels x vertices may not exceed 100,000,000. Above a cap the plot is refused at once as `too_large` and nothing is read. The lookup is wrapped so any error returns `age_lookup_error`, `computeYieldCap` catches lookup and geometry errors, and the oracle wraps the production limb and the per plot geo verdict, so nothing throws out of `attest`. The lookup receives the normalized geometry that the area was computed from. The per subpixel string Set was replaced by one pass over a shared grid (each pixel belongs to one tile, first match wins) and typed arrays.
2. **Partial coverage (MEDIUM).** `ageFor` measures the share of the polygon inside the tiles. Below 0.99 the plot is `partial_coverage` (unrated). A plot whose palm share of the covered area is below 0.8 is `partial_palm_cover`, because the cap multiplies the full polygon area. Both thresholds are ASSUMPTIONS and are bound into the ruleset id.
3. **Tile integrity (MEDIUM).** `data/layers/descals-yop-riau-tiles.manifest.json` records sha256, size, dimensions and georeferencing per tile. At load every tile is hashed and compared, unlisted or missing tiles and grid mismatches fail, and the manifest's own sha256 is pinned in `DEFAULT_AGE_DATASET.tilesManifestSha256` (so it is in the ruleset id). Any failure makes the layer unrated (`tiles_integrity_failed`) with a logged warning. The directory is no longer hard coded: pass it, or set `GEOTRACE_AGE_TILES_DIR`. Unset or missing also fails closed with a warning. Hashes are checked at load only. All 25 manifest hashes were also compared with the same members read straight from the zip, 0 mismatches.
4. **Claim year (MEDIUM, capped).** Age is measured at a claim year. It comes from `attest(manifest, { claimYear })` or the manifest field `claimYear` (the option wins over the manifest field, which wins over the oracle default 2021, the dataset end year, not the current year). A non integer is rejected as an invalid manifest. The ruleset id depends on the year (`oracle.rulesetIdFor(year)`), so a wallet pins one claim year, and a year after 2021 sets `referenceYearBeyondDataset` on the rating. What a caller can influence: the year, hence the plantation age class and the yield cap. What a caller cannot influence: the default, the window, the ruleset id of any other year, and the signature (an out of window year is never signed). Cap added (audit F15): the oracle accepts a claim year only inside a window, default from the dataset end year (2021) to the current year plus one, with the current year read from the oracle clock. An operator can set another window with `createOracle({ claimYearWindow: { min, max } })`. A year outside the window is Review (`production_claim_year_invalid`) and nothing is signed. The old 1990 to 2100 range is gone. Tests: `packages/oracle/test/hostile-age.test.js`. Chosen over ignoring the request value because it keeps the option usable for a late filing and needs no operator switch.
5. **Bucket boundaries (MEDIUM).** Plots whose age at the claim year is within one RMSE (2.65 years) of a bucket edge (2.5, 7.5, 18.5) get `nearBoundary: true`. Decision: flag, do not refuse. With edges 5 and 11 years apart and an RMSE of 2.65 (4.89 for smallholders) a large share of plots would be unrated, which removes the feature, and a wrong bucket is off by one neighbouring bucket. The flag is carried in the per plot result for a reviewer or a stricter policy. Nothing validates whether a bucket is correct.
6. **SUB.** The 4 x 4 sampling is now `ageSampling.subpixels` and is bound into the ruleset id.

## Limitations to state in the paper

- Replanting, clearing or new planting after 2021 is invisible. A plot replanted in 2022 or later is still rated by its earlier year and can get a cap that is too high.
- The Descals RMSE is 2.65 years overall and 4.89 for smallholders, comparable to the 3 to 5 year bucket widths, so a plot near an edge is uncertain.
- The raster year is the land preparation date, so bearing age is lower by an UNVERIFIED gap.
- The age bucket edges (immature 0 to 2, young 3 to 7, prime 8 to 18, old 19 and over) are consistent with the age shape in Zhao 2023 (DOI 10.1016/j.agsy.2023.103714, accepted manuscript read, publisher version not read). Monzon 2023 (DOI 10.1016/j.agsy.2023.103689) was read as an abstract only and nothing is attributed to it. Updated 4 Dec 2026: the per class t/ha are no longer invented placeholders. The cap is a ceiling taken from Permentan 131/2013 Tabel 3 (PPKS 2009), land class S1, maximum over each age class: 0 (immature), 28.0 (young), 35.0 (prime), 27.0 (old), see YIELD-REPORT.md. They are potentials, not observed yields, so the ceiling is loose and cannot detect inflation below it. The flat 30.6 used earlier the same day is superseded.
- A policy wallet pinned to an earlier ruleset id reverts `WrongRuleset` on `settle` and `settleWithProof` until the timelocked ruleset rotation. The id changes because the params gained the claim year, the sampling caps, the palm share, the RMSE and the tile manifest hash.
- `paper/main.tex` is not edited here. Its text that the age class is self declared is false once this merges, the cap uses an age derived as of the claim year, default 2021.

## Timings of the hostile cases (real Riau tiles)

Before: commit 924779d, one plot through `computeYieldCap` with the real lookup, `nice -n 10`, same machine, scratch script not in the repo. After: `eval/hostile-timing.mjs`, output `results/hostile-timing.json`.

| Case | Before | After |
|---|---|---|
| Coordinates -1e999 and 1e999 | not finished after 150 s (killed), reviewer measured 16.9 s | 1 ms, `invalid_geometry` |
| A null coordinate | 12.1 s here and a rating built from garbage (the reviewer's ring threw `Set maximum size exceeded`) | under 1 ms, `invalid_geometry` |
| 11 km plot (0.1 degree) | 4.5 s here, reviewer 5.2 s | 3 ms, `too_large` |
| Largest plot class that passes the caps (0.07 degree) | not measured | 146 ms |
| 500 hostile plots in one call | not measured, a single 1e999 plot already exceeded 150 s | 72 ms total, 0.14 ms per plot, all 500 unrated |

The tests assert these budgets (`packages/core/test/hostile-age.test.js`, `packages/oracle/test/hostile-age.test.js`).

## Evaluation (re-run with the new rules)

`GEOTRACE_AGE_TILES_DIR=<tiles> nice -n 10 node eval/age-eval.mjs`, output `results/age-eval.json`. The 1,500 random plots are uniform over the Riau bounding box and are NOT plantations: most are forest, water, peat or other crops. The share of all plots therefore says little. The meaningful rate is the share rated among plots that contain a palm pixel.

| Set (claim year) | Total | With palm pixel | Rated | Rated among palm plots | Rated of all | Immature, young, prime, old |
|---|---|---|---|---|---|---|
| Corpus (2021) | 67 | 34 | 22 | 65 percent | 33 percent | 4, 3, 3, 12 |
| Random (2021) | 1,500 | 454 | 283 | 62 percent | 19 percent | 13, 25, 128, 117 |
| Corpus (2026) | 67 | 34 | 24 | 71 percent | 36 percent | 0, 4, 7, 13 |
| Random (2026) | 1,500 | 454 | 289 | 64 percent | 19 percent | 0, 13, 87, 189 |

The previous rates among palm plots (87 to 89 percent) were higher because plots only partly over palm or partly inside the tiles were rated from the covered part. They now fail closed, which is the intended correction. Unrated reasons, corpus 2021: 29 no palm pixel, 10 partial palm cover, 2 mixed ages, 2 invalid geometry (two deliberately bad corpus plots: `invalid_geometry-057` has lon and lat swapped, `-058` has latitude 95), 1 too small, 1 outside tiles. Random 2021: 1,046 no palm pixel, 135 partial palm cover, 36 mixed ages. No accuracy claim is made: the eval counts ratings and does not check them. `minMajorityShare` 0.6 and `minPalmShare` 0.8 are unvalidated. `results/yield-corpus.json` was regenerated with the new params.

## Reproduce

```bash
cd prototype
nice -n 10 ./node_modules/.bin/vitest run --root packages/core
nice -n 10 ./node_modules/.bin/vitest run --root packages/oracle
GEOTRACE_AGE_TILES_DIR=<riau_tiles> nice -n 10 node eval/age-eval.mjs
GEOTRACE_AGE_TILES_DIR=<riau_tiles> nice -n 10 node eval/hostile-timing.mjs
```

## Hostile geometry denial of service in oracle.attest (found by the second review, fixed here)

The stall is not age code. It exists on origin/main (9044624): `inspectGeometry` had no size cap before `normalizeGeometry` and the O(n^2) self intersection check, `layersFor` read every vertex first, and the 500 plot batch repeated the layer overlay for every oversized plot. A single unauthenticated manifest could hold the event loop for minutes. Measured on a clean copy of origin/main with a 10 s hard kill (raw lines in `results/hostile-geo-timing.txt`, script `eval/hostile-geo.mjs`):

| Input | origin/main | this branch after the fix |
|---|---|---|
| 100,000 vertices | killed at 10 s | 7 ms, too_large |
| 20,000 vertices, self intersecting | killed at 10 s | 6 ms, too_large |
| 5,000 vertices, self intersecting | killed at 10 s | 3 ms, too_large |
| 20,000 near duplicate vertices | killed at 10 s | 3 ms, too_large |
| 1 ring plus 5,000 holes | 7.2 s | 3 ms, too_large |
| 5,000 MultiPolygon parts | killed at 10 s | 2 ms, too_large |
| 5,000 level nested arrays | crash, stack overflow in canonicalJson | 3 ms, too_large |
| two MB coordinate strings | killed at 10 s | 2 ms, too_large |
| enormous bounding box | killed at 10 s | 6 ms, area_too_large (review) |
| 500 plots of 11 km | killed at 10 s | 73 ms, review |
| 500 plots of 100,000 vertices | killed at 10 s | 23 ms, rejected |
| 500 enormous bounding boxes | killed at 10 s | 50 ms, review |
| 500 mixed hostile plots | killed at 10 s | 153 ms, rejected |
| 500 mutually overlapping valid plots with deliveries | not measured before the fix (the overlap loop is unbounded in computeYieldCap) | 1.8 s, review |

Caps (all ASSUMPTION, UNVERIFIED, none comes from a standard). Measured corpus: the 67 Riau corpus plots have at most 6 positions, 1 ring and 1 part, the 1,500 seeded random plots have 5 positions.
- 2,000 positions per plot (about 330 times the corpus maximum). The worst plot that passes, a self intersecting one at the cap, takes about 0.25 to 0.45 s in the core test.
- 50 rings and 50 parts per plot.
- 10,000 positions per manifest, so at most five worst case plots (about 2 s). The existing limits stay: 500 plots per manifest and a 1 MB body in the HTTP server. Direct `attest` calls have no byte cap, the position cap bounds them instead.
- Nesting depth 10, 50,000 scanned values and 64 character strings, checked with an explicit stack so hostile nesting never reaches the recursive `canonicalJson`.
- A 5 s wall clock budget per manifest in the oracle. Plots not reached fail closed to review as `evaluation_budget_exceeded`.
- At most 1,500 exact plot against plot overlap tests in `computeYieldCap`, beyond which pairs fail closed as overlapping.

Above the caps the plot is refused before any normalisation, kinks, union or intersection with reason `too_large`, which is a fail severity and a BLOCKING rule, so the verdict is never a Pass and nothing is signed. `area_too_large` is now also blocking: a plot above the plausible area goes to review without the layer overlay, so it can no longer be rejected by a loss overlap, it stays review. Layer 1 carries a refused plot as `geometry: null` plus `geometryRefusal`, so the evidence hash covers the refusal and not the hostile content. The layer lookup is lazy so a blocked plot never pays for it.

Not fixed: the age raster lookup keeps its own 5,000 position cap (it is bound into the yield ruleset id, changing it would change the id), it is now only reached after the 2,000 position gate. The timing is wall clock on one laptop and not a worst case proof for turf.

### Third pass: the whole class of hostile shapes (GeometryCollection nesting crash)

Found by the third review: `checkGeometryCaps` returned null for any geometry that is not a Polygon or MultiPolygon, so a `GeometryCollection` with 5,000 level nesting skipped the structure scan and crashed the recursive `canonicalJson` in `extractEvidenceBundle` with a stack overflow. The fix closes the class, not that input.

Before and after, exact reviewer case (GeometryCollection with `geometries: [<5,000 level nested array>]`), run on clean copies of `70399df` and of the fix, one case per process (throwaway script, not committed):

| Call | Input | Before (70399df) | After |
|---|---|---|---|
| `extractEvidenceBundle` | nesting inside a plot geometry | throws RangeError (stack overflow) | throws InvalidManifestError, reason `manifest_too_large` |
| `oracle.attest` | nesting inside a plot geometry | throws RangeError (stack overflow) | returns `signed: false`, reasons `manifest_too_large` |
| `extractEvidenceBundle` | same value in a manifest field outside the plots | returns a bundle (the value is dropped by luck) | throws InvalidManifestError, reason `manifest_too_large` |
| `oracle.attest` | same value outside the plots | `signed: false`, `no_plots` | `signed: false`, `manifest_too_large` |

What changed:
- The depth, size and string scan (`scanStructure`, explicit stack, never recursive) now runs first on the RAW parsed manifest, for any shape and any field (limits: depth 16, 500,000 nodes, 100,000 character strings, BigInt, function and symbol values refused). It runs again on every plot geometry with the tight limits (depth 10, 50,000 nodes, 64 characters), before `polygonsOf`, normalisation or hashing.
- A geometry type the engine does not support (Point, LineString, Multi*, GeometryCollection, FeatureCollection, unknown type, non objects) is refused with the new blocking reason `unsupported_geometry_type`, carried as `geometry: null` plus `geometryRefusal`. It used to be reported as `missing_geometry`.
- `canonicalJson` is bounded (depth 64) and any failure becomes a `CanonicalizationError`, never a RangeError or TypeError.
- Fail closed guard at the manifest boundary. `extractEvidenceBundle` turns any unexpected exception into InvalidManifestError with reason `internal_error_refused`, and `oracle.attest` turns it into `{ signed: false, refusal: { verdict: 'Refused', reasons: ['internal_error_refused'] } }`. The guard logs the error class only (`setInternalErrorLogger` replaces the logger), so a real bug is still visible and the fuzz tests assert the log stays empty for the generated shapes.
- A plain validation problem (malformed receiver, plots not an array) is still thrown as InvalidManifestError without a `reason`, the existing 422 contract of the HTTP server. Everything hostile is a refusal.

Fuzz (`packages/core/test/fuzz-hostile.test.js`, `packages/oracle/test/fuzz-hostile.test.js`): 600 seeded manifests each (mulberry32 seeds 1 to 600), nesting depths 1 to 6,000 in arrays and objects, 15 geometry type names including `__proto__`, `constructor`, empty, numeric and null, Feature wrappers with nested properties, nested evidence and extra manifest fields, huge strings up to 300,000 characters, numeric strings, 1e999 and unsafe integers (the JSON form of BigInt), NaN, null and undefined at every level, plus a JSON.parse with `__proto__` keys. Each case must end in a bundle or verdict, or a typed refusal, within 20 s for all 600 cases, never an uncaught error, and none may be signed. The core fuzz file fails 7 of 7 tests on a clean copy of `70399df`.

Not fixed: nothing from this class is known to remain. A large mixed manifest is refused whole by the raw node budget (500,000 values) rather than plot by plot, which is stricter than before. The manifest limits are ASSUMPTION, UNVERIFIED, chosen from the corpus manifests (depth 9) with headroom. Passing a BigInt through the JS API is refused (`manifest_too_large`, what `unsupported_value`) instead of throwing a TypeError.

## Integration review fixes (branch integrate-real-data)

### One hostile plot refuses the whole manifest
A plot that nests deeper than 16 levels, or a manifest that carries a string over 100,000 characters or more than 500,000 nodes, is refused as `manifest_too_large` before any plot is looked at. The whole manifest is refused, not only that plot. This is intended. An oracle should not give partial trust to a manifest that has a hostile member. The cost is that in a batch of 500 plots one bad plot blocks the other 499. The damage is bounded to the submitter of that manifest, because the endpoint works per manifest. If a batch is ever shared across submitters, split it by submitter before it reaches the oracle. The HTTP answer is `200` with `signed:false` and reason `manifest_too_large`, never a 5xx. The same applies to the other manifest level refusals listed in `packages/oracle/README.md`.

### Infrastructure failure is not a compliance refusal
The earlier guard turned every unexpected exception into a `200 Refused` with reason `internal_error_refused`, so a signer or KMS outage looked like a hostile input. The guard now covers hostile input only. A failure of the signer is thrown as `OracleInfrastructureError` with reason `signer_unavailable` and the HTTP layer answers `503`. An unexpected exception after the manifest was accepted is thrown as reason `oracle_internal_error` and answered `500`. Nothing is signed in either case. Both are logged with class, message and stack to the private log sink (never in the response) and counted by `getInternalErrorCounts()`. Hostile input still gets a refusal and no signature, also while the signer is down (tested in `packages/oracle/test/server.test.js`).

### Declared area
A `declaredAreaHa` that is present but not a finite number (an object, an array, a string, a boolean) is refused to Review with reason `declared_area_invalid`. An absent or null value is unchanged.
