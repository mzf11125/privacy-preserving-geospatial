# EVALS-REFRESH

Branch `evals-refresh`, from origin/main 5824e61. Audit findings F1, F5, F6, F10, F13, F14, F15. All numbers below come from the files named next to them.

## Commits

| Commit | What |
|---|---|
| 476b3cf | hostile-geo.mjs reports a manifest level refusal instead of crashing, adds geomcol_nested_5000, timings regenerated |
| 9eb3fc1 | Anvil scenarios, gas and feasibility refreshed with JRC compliant corpus plots |
| 78153a7 | provenance JRC resolution corrected to about 83 m (0.00075 degrees) |
| abb1b27, 366a8ad | claimYear window cap, test, AGE-REPORT.md |

## 1. Hostile geometry timings (`results/hostile-geo-timing.txt`)

Header of that file: one case per process, 30 s hard kill, nice 10, `GEOTRACE_AGE_TILES_DIR=/home/zidan/Documents/Github/_raw-data/downloads/descals-yop/riau_tiles`. The file says it was recorded on 5824e61 plus the hostile-geo.mjs fix. The later commits change only the claimYear window in oracle.js, which cannot change a case with no deliveries or with the default year, so the table was not rerun.

Result for all 21 cases: every case finished, none timed out, none crashed, none signed (`signed:false` on each line). No High finding. Slowest cases: batch500_overlap_deliveries 2854 ms, batch500_disjoint_deliveries 2089 ms, everything else at most 94 ms.

| Case | Old (origin/main file) | New |
|---|---|---|
| v100k, v20k_selfx, v5k_selfx, v20k_neardup, parts_5000 | TIMEOUT over 10 s | 11 to 40 ms, rejected too_large |
| long_strings, bbox_enormous, batch500_11km, batch500_v100k, batch500_v5k_selfx, batch500_bbox_enormous, batch500_mixed | TIMEOUT over 10 s | 1 to 58 ms (Refused manifest_too_large or review area_too_large) |
| nested_arrays_5000 | CRASH RangeError | 1 ms, Refused manifest_too_large |
| geomcol_nested_5000 | not in old file | 1 ms, Refused manifest_too_large |
| batch500_overlap_deliveries | TIMEOUT over 10 s (branch row) | 2854 ms, review (area_mismatch, production_plot_unrated) |
| batch500_disjoint_deliveries | 1566 ms | 2089 ms, rejected |

Command per case: `GEOTRACE_AGE_TILES_DIR=... timeout 30 nice -n 10 node eval/hostile-geo.mjs <case>`.

## 2. Anvil scenarios, gas, feasibility

Scenario A plot: `compliant-001` and `compliant-002` (was `compliant-000` and `compliant-001`). Why: checked with `oracle.evaluate` on the loaded JRC layers, no `legality` passed, so the legality limb is off. `compliant-000`, `-004`, `-008` are Review with `protected_area_intersection`, the other six compliant plots are Compliant with no rules. Scenario semantics are unchanged, only the plot ids. `corpus.geojson` is byte identical.

| Measure | Old | New | Source |
|---|---|---|---|
| Scenario A settle gas | 107,734 | 108,013 | results/scenarios-anvil.json |
| Oracle direct (feasibility median, 7 runs) | 87,202 | 87,306 | results/eval/feasibility.json |
| Mock EntryPoint (feasibility median, 7 runs) | 112,570 | 112,801 | same |
| Real EntryPoint, deposit prefund | 141,939 | 142,182 | same |
| Real EntryPoint, wallet prefund | 147,944 | 148,199 | same |
| gas-anvil.json medians (5 runs) direct / mock | 87,202 / 112,558 | 87,306 / 112,813 | results/gas-anvil.json |

The numbers moved by 100 to 300 gas, and the cause was not isolated (the wallet is now deployed with the current composed ruleset id, which is the likely difference, UNVERIFIED). Feasibility was really rerun (7 runs each, anvil local, vendored account abstraction library from the main checkout read only). `measure-feasibility.mjs` and `measure-gas.mjs` now pick JRC compliant plots and `measure-feasibility.mjs` pins the current ruleset id. Commands: `node scripts/scenarios.mjs`, `node scripts/measure-gas.mjs 5`, `node eval/measure-feasibility.mjs`.

## 3. claimYear (F15)

Before: the request option beat the manifest field, which beat the oracle default 2021. Any integer from 1990 to 2100 was accepted and bound into the signed ruleset id. A caller could therefore move the plantation age class and the yield cap by picking the year.

Now: the oracle accepts a claim year only from the dataset end year (the default, 2021) to the current year plus one, with the year read from the oracle clock on each request. An operator can set `createOracle({ claimYearWindow: { min, max } })`. A year outside the window is Review (`production_claim_year_invalid`) and is not signed. A caller still chooses the year inside the window, and cannot change the window, the default or the signature. Minimal safe option chosen over "ignore the request value" because it needs no operator switch and keeps late filings possible. Test: `packages/oracle/test/hostile-age.test.js` (years 1990, 2020, 2025, 2100 are refused with a clock of 2023, 2024 signs). The existing option versus manifest precedence test now uses 2022. Documented in AGE-REPORT.md item 4.

## 4. Benchmark files

`git diff origin/main` is empty for `data/corpus`, `results/eval/random-plots.geojson`, `engine-verdicts.json`, `rq1.json`, `eval/zk`, `packages/zk`, `data/zk`. No `.sol` file changed, so forge was not run.

## 5. Tests (clean copy)

`git archive HEAD prototype` into `/home/zidan/Documents/Github/_evals-clean`, `node_modules` copied with relative links, `import.meta.resolve('@paperb/oracle')` and `@geotrace/core` both point inside the copy. Run with `nice -n 10 npx vitest run` in each package.

| Package | Result |
|---|---|
| core | 289 passed (15 files) |
| oracle | 120 passed (11 files), run twice, same result both times |

The first oracle run failed one fuzz test because the window read the clock at construction. Fixed in 366a8ad by reading it per request.

## 6. Not re-run

Hostile timings were not rerun after the claimYear commits (reason in section 1). Forge was not run (no Solidity change). The JRC provenance fix is text only.
