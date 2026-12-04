# Yield cap sensitivity analysis (SIMULATION under assumptions)

**This is a simulation under ASSUMED true-yield distributions. It is not a calibration and the rates below are not observed rates.** No field ground truth exists in this project. Nothing here was fitted to real claims.

Date: 2026-12-04. Source tree: `git archive HEAD prototype` of thesis-paper at commit `ea736e4`, extracted to a temporary copy (no repo edits, no commits, no pushes, no nargo, no bb).

## What was simulated

The code under test is `computeYieldCap` in `prototype/packages/core/src/yieldCap.js`, cap = sum over plots of area_ha x yield(age class) x k x periodYears x 1000 kg, with class values immature 0, young 28.0, prime 35.0, old 27.0 t FFB/ha/yr. The caps are computed by calling the real function (one call per plot, `allowSelfDeclaredAge: true` so the class from the corpus is used, `extractionFactor` set to k). The script also checks the result against the formula. `extractionFactor` is a supported parameter, so k in {1, 1.1, 1.25} was varied without any change to the repo.

Plots: the 22 corpus plots that the repo itself rates (Descals-derived age class in `prototype/results/yield-corpus.json`, geodesic area from `prototype/data/corpus/corpus.geojson`). 18 are in a bearing class (young 3, prime 3, old 12) and 4 are immature (true production 0, cap 0, nothing to claim). The other 45 corpus plots are unrated in the repo (no palm pixels and similar) and get a Review verdict whatever the claim, so they are left out. Total bearing area is 46.5 ha. Class counts among the 18: young 3, prime 3, old 12. These plots are small (1.3 to 4.5 ha) and are the synthetic corpus plots, not a real portfolio.

Within a class the age of each plot is drawn per replicate from the real Riau Descals planting year histogram (`prototype/results/age-histogram.json`, age = 2021 minus year, the 1989 bucket treated as age 32). The age only matters for the assumed true yield.

Claims: a claim is either one plot ("per plot", the unit the repo corpus eval uses) or all 18 bearing plots in one manifest ("portfolio", cap is the sum of plot caps). Honest claim = true production over the one year period. Inflated claim = true production x (1 + 0.10, 0.25, 0.50, 1.00). FALSE REVIEW = honest claim above cap. MISSED INFLATION = inflated claim still at or below cap (so it passes).

Each cell uses N = 20,000 independent replicates (per plot cells pool 360,000 plot draws, per class cells pool N x plots in the class). RNG: mulberry32, seed 20261204, Box-Muller normals. The run is bit for bit reproducible (checked with `cmp`).

## Assumptions (every one is an ASSUMPTION, none is a measured fact of this project)

| ID | Assumption | Source and status |
|---|---|---|
| S1 | Smallholder-like. Mean true yield over bearing plots (area weighted) scaled to 15.3 t/ha/yr. Age shape times a mean 1 lognormal factor with CV 0.3, independent per plot. | Mean 15.3 is the Zhao 2020 national smallholder mean as quoted in the code header (Zhao et al. 2023, context only). I did not re-fetch that paper. CV 0.3 is chosen by the task, no source. |
| S2 | Large-company-like. Same as S1 but mean 19.7 and CV 0.25. | 19.7 is the national large plantation mean quoted in the code header. CV 0.25 is chosen by the task, no source. |
| shape | Relative age shape: 0 below age 3, linear from 0.4 at age 3 to 1.0 at age 8, 1.0 from 8 to 18, then minus 0.03 per year after 18, floored at 0.5. | Qualitative form from Zhao (bearing 3, peak 8 to 9, held to 18, decline from 19) as quoted in the code header. The numeric values 0.4, 0.03 and 0.5 are MY ASSUMPTION, not read from Zhao. |
| S3 | Top-company blocks. Yield uniform in 36 to 43 at ages 6 to 12 and uniform in 28 to 33 at ages 19 and over. Ages 13 to 18 linear interpolation between the age 12 and age 19 ranges. Ages 3, 4, 5 fixed at 14, 24, 31. | The 36 to 43 and 28 to 33 ranges are the approximate Monzon 2023 Fig. 4 ten-best-per-age values given in the task, read from a plot by the task author. **UNVERIFIED, I did not read the paper.** The ages 3 to 5 values and the interpolation are MY ASSUMPTION. |
| S4 | Honest claimers sit exactly at the k = 1 cap of each plot. | By construction. For k above 1 the claim stays at the k = 1 cap. |
| scale | S1 and S2 means are scaled over bearing plots only (immature plots excluded). | A choice. The alternative (immature plots counted at 0 in the mean) is shown in the last table. |

## Results: portfolio claim (all 18 bearing plots in one manifest)

| Scenario | k | mean true yield (t/ha/yr) | honest claim above cap (FALSE REVIEW) | missed +10% | missed +25% | missed +50% | missed +100% |
|---|---|---|---|---|---|---|---|
| S1 | 1 | 15.3 | 0.0% | 100.0% | 100.0% | 99.6% | 23.8% |
| S1 | 1.1 | 15.3 | 0.0% | 100.0% | 100.0% | 100.0% | 65.6% |
| S1 | 1.25 | 15.3 | 0.0% | 100.0% | 100.0% | 100.0% | 97.1% |
| S2 | 1 | 19.7 | 0.0% | 100.0% | 98.1% | 36.7% | 0.0% |
| S2 | 1.1 | 19.7 | 0.0% | 100.0% | 100.0% | 82.5% | 0.2% |
| S2 | 1.25 | 19.7 | 0.0% | 100.0% | 100.0% | 99.5% | 11.6% |
| S3 | 1 | 31.9 | 99.6% | 0.0% | 0.0% | 0.0% | 0.0% |
| S3 | 1.1 | 31.9 | 64.5% | 0.4% | 0.0% | 0.0% | 0.0% |
| S3 | 1.25 | 31.9 | 0.0% | 68.8% | 0.4% | 0.0% | 0.0% |
| S4 | 1 | 28.7 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| S4 | 1.1 | 28.7 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% |
| S4 | 1.25 | 28.7 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% |

## Results: per plot claims

| Scenario | k | mean true yield (t/ha/yr) | honest claim above cap (FALSE REVIEW) | missed +10% | missed +25% | missed +50% | missed +100% |
|---|---|---|---|---|---|---|---|
| S1 | 1 | 15.3 | 2.1% | 95.9% | 91.1% | 78.6% | 47.9% |
| S1 | 1.1 | 15.3 | 1.0% | 97.9% | 94.9% | 86.0% | 58.8% |
| S1 | 1.25 | 15.3 | 0.3% | 99.3% | 97.9% | 92.9% | 72.6% |
| S2 | 1 | 19.7 | 8.2% | 85.4% | 73.1% | 50.4% | 18.7% |
| S2 | 1.1 | 19.7 | 4.1% | 91.8% | 82.7% | 62.7% | 27.4% |
| S2 | 1.25 | 19.7 | 1.4% | 96.8% | 91.8% | 77.5% | 42.1% |
| S3 | 1 | 31.9 | 90.3% | 6.0% | 2.5% | 2.5% | 0.8% |
| S3 | 1.1 | 31.9 | 61.2% | 9.7% | 5.4% | 2.5% | 2.5% |
| S3 | 1.25 | 31.9 | 8.3% | 57.2% | 9.7% | 2.5% | 2.5% |
| S4 | 1 | 28.7 | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| S4 | 1.1 | 28.7 | 0.0% | 100.0% | 0.0% | 0.0% | 0.0% |
| S4 | 1.25 | 28.7 | 0.0% | 100.0% | 100.0% | 0.0% | 0.0% |

## Per class, per plot claims, k = 1

| Scenario | class | FALSE REVIEW | missed +10% | missed +25% | missed +50% | missed +100% |
|---|---|---|---|---|---|---|
| S1 | young | 1.0% | 98.0% | 95.3% | 87.3% | 63.5% |
| S1 | prime | 1.4% | 97.1% | 92.9% | 79.9% | 43.9% |
| S1 | old | 2.6% | 95.1% | 89.6% | 76.1% | 45.0% |
| S2 | young | 4.1% | 92.1% | 84.1% | 66.9% | 36.6% |
| S2 | prime | 6.0% | 87.9% | 74.5% | 47.0% | 10.8% |
| S2 | old | 9.9% | 83.1% | 70.0% | 47.2% | 16.2% |
| S3 | young | 69.6% | 30.4% | 15.1% | 15.1% | 5.0% |
| S3 | prime | 72.1% | 5.4% | 0.0% | 0.0% | 0.0% |
| S3 | old | 100.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| S4 | young | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| S4 | prime | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |
| S4 | old | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% |

## True production divided by cap (portfolio, the mechanism behind the tables)

| Scenario | k | true / cap mean | 5th pct | median | 95th pct |
|---|---|---|---|---|---|
| S1 | 1 | 0.53 | 0.46 | 0.53 | 0.61 |
| S1 | 1.1 | 0.49 | 0.42 | 0.48 | 0.56 |
| S1 | 1.25 | 0.43 | 0.37 | 0.43 | 0.49 |
| S2 | 1 | 0.69 | 0.60 | 0.68 | 0.77 |
| S2 | 1.1 | 0.62 | 0.55 | 0.62 | 0.70 |
| S2 | 1.25 | 0.55 | 0.48 | 0.55 | 0.62 |
| S3 | 1 | 1.11 | 1.04 | 1.12 | 1.17 |
| S3 | 1.1 | 1.01 | 0.95 | 1.01 | 1.07 |
| S3 | 1.25 | 0.89 | 0.83 | 0.89 | 0.94 |
| S4 | 1 | 1.00 | 1.00 | 1.00 | 1.00 |
| S4 | 1.1 | 0.91 | 0.91 | 0.91 | 0.91 |
| S4 | 1.25 | 0.80 | 0.80 | 0.80 | 0.80 |

## Sensitivity of S1 and S2 to how the mean is scaled

Same runs with the 15.3 and 19.7 means applied over all 22 plots with immature plots counted as zero, so bearing plots get higher yields (scale factor 23.1 instead of 19.1 for S1).

| Scenario | k | mean true yield, bearing plots | portfolio FALSE REVIEW | portfolio missed +10% | +25% | +50% | +100% | per plot FALSE REVIEW | per plot missed +25% |
|---|---|---|---|---|---|---|---|---|---|
| S1 | 1 | 18.5 | 0.0% | 100.0% | 99.5% | 66.3% | 0.2% | 7.4% | 77.9% |
| S1 | 1.1 | 18.5 | 0.0% | 100.0% | 100.0% | 93.9% | 3.5% | 4.1% | 85.4% |
| S1 | 1.25 | 18.5 | 0.0% | 100.0% | 100.0% | 99.9% | 36.5% | 1.7% | 92.6% |
| S2 | 1 | 23.8 | 0.7% | 89.5% | 32.6% | 0.2% | 0.0% | 23.4% | 49.3% |
| S2 | 1.1 | 23.8 | 0.0% | 99.3% | 79.3% | 5.3% | 0.0% | 14.6% | 61.6% |
| S2 | 1.25 | 23.8 | 0.0% | 100.0% | 99.3% | 53.5% | 0.0% | 6.6% | 76.6% |

## Plain conclusion

1. **If true yields look like the national means (S1, S2), the cap almost never rejects an honest claim and almost never catches inflation.** At k = 1 the portfolio cap is about 1.9 times the S1 true production and 1.5 times the S2 true production. Honest portfolios are never flagged. A claim inflated by 100 percent is missed 23.8% of the time in S1 and 0.0% in S2 at k = 1, and +50 percent is missed 99.6% (S1) and 36.7% (S2). This matches the code header: the cap cannot detect a claim inflated below it. Per single plot, noise makes it slightly better (false review 2.1% in S1, 8.2% in S2, +100 percent missed 47.9% and 18.7%).
2. **If true yields are those of top company blocks (S3), the cap flags most honest claims.** Honest per plot claims are above the cap 90.3% of the time and honest portfolios 99.6% of the time at k = 1, because the assumed 36 to 43 at ages 6 to 12 exceeds the young class value 28 (ages 6 and 7) and the prime value 35. In exchange almost no inflation is missed. This is the Monzon 2023 point already stated in the code header. It rests on UNVERIFIED approximate values.
3. **Raising k trades the two errors the expected way.** Going from k = 1 to 1.25 cuts S3 portfolio false review from 99.6% to 0.0% and per plot from 90.3% to 8.3%, but it makes the already weak S1 and S2 screens weaker (S2 portfolio +50 percent missed rises from 36.7% to 99.5%). No single k fits both a smallholder and a top company population. For the S3 population the portfolio false review is small only when k is near 1.25, while at that k a +10 percent inflation by an S3 claimer is missed 68.8% of the time.
4. **S4 is a boundary check, not a finding.** A claim exactly at the cap passes by design (`claimedKg <= cap`), and any inflation above it is caught at k = 1. For k above 1 the caps rise, so +10 percent is missed at k = 1.1 and +10, +25 percent at k = 1.25, exactly the k margin.
5. **Caveats that limit any reading of these numbers.** (a) Only 18 small synthetic corpus plots with a skewed class mix (12 old). (b) The rates depend entirely on the assumed means, CVs, age shape and the Monzon values, none of which are validated here. (c) Plot level yield noise is independent across plots, real farms share management and weather, which would widen the portfolio spread (the independent case understates it). (d) Age class errors from the Descals product (RMSE 2.65 years) are not simulated, the class is taken as true. (e) Claim period is one year as in the code default.

## Reproduce
From the repository root, with dependencies installed (`cd prototype && npm install`):
```
node prototype/scripts/yield-sensitivity.mjs prototype 20000 20261204 > prototype/results/yield-sensitivity.json
```
Arguments: the prototype directory, N replicates, seed, optional `--incl-immature`. It imports `computeYieldCap` from `packages/core`, so it follows the code. The committed JSON was regenerated by the owner side from the seed and matches the agent's run on the headline cells. This is a simulation under stated assumptions, not observed rates, and it does not calibrate the class values.
