# Derived Plantation Age for the Oracle Production Cap

Branch `real-age` from `origin/main` in worktree `/home/zidan/Documents/Github/thesis-paper-real-age`. Nothing pushed. No changes to `contracts/`, `paper/main.tex`, or the ZK path.

## Summary

The oracle production cap (`packages/core/src/yieldCap.js`) previously relied on a self-declared `ageClass` string from the untrusted manifest. This branch replaces that self-declared lookup with an age class derived from the Descals et al. (2024) 30 m global oil palm planting year raster (`GlobalOilPalm_OP-YoP.zip`, Zenodo DOI `10.5281/zenodo.13379129`, version `v1.2`, CC BY 4.0). The manifest's `ageClass`, if supplied, is now only a consistency check: any disagreement with the derived age class fails closed to `Review` (`declared_age_mismatch`), and any plot that cannot be rated (`no_age_lookup`, `outside_tiles`, `no_palm_pixels`, `mixed_age_classes`, `invalid_planting_year`) also fails closed to `Review`.

## Dataset and Empirical Pixel Encoding

Source: Descals et al. (2024), *Global mapping of oil palm planting year from 1990 to 2021*, Earth System Science Data 16, 5111 to 5129 (DOI `10.5194/essd-16-5111-2024`), dataset record `10.5281/zenodo.13379129` (`v1.2`, CC BY 4.0).

Downloaded into `/home/zidan/Documents/Github/_raw-data/downloads/descals-yop/`:

- `GlobalOilPalm_OP-YoP.zip`: 146,494,272 bytes, MD5 verified `7c7404d8ffd8d290c36c191c118b5ad1`, SHA256 `82a0d87d5469478e6705d6eb1ba66fb5008eeb38a459ffabf89c3689dcb56f28`.
- `Grid_OilPalm2016-2021.zip`: 81,956 bytes, MD5 `dddf5b71aebbee4c158922ee06534522`, SHA256 `c03ea55d80f1d61d32564a522afb30eca76288e710f4979e1ace28fd61aeab64`.
- Intersecting `Grid_OilPalm2016-2021.shp` with the Riau bounding box (lon `100.0` to `103.9`, lat `-1.2` to `2.6`) selected 25 GeoTIFF tiles out of 609 (33 MB extracted into `_raw-data/downloads/descals-yop/riau_tiles/`).

Neither the Zenodo record nor the ESSD paper states the GeoTIFF pixel encoding or nodata value. Inspection of the BigTIFF headers and a streamed full-pixel histogram across all 25 Riau tiles (277,888,900 pixels total) established empirically:

- Format: BigTIFF (`version 43`), `3334 x 3334` pixels per tile, `uint16`, `LZW` compression (`Predictor=1`), `256 x 256` internal tiles, WGS84 (`EPSG:4326`), pixel scale `0.00026949458523585647` deg (~30 m). No `GDAL_NODATA` tag (42113) is present.
- Value `0`: 258,029,144 pixels (non-palm background / nodata).
- Value `1989`: 3,802,930 pixels (pre-1990 established oil palm bucket, given the paper's stated 1990 to 2021 range).
- Values `1990` to `2021`: 16,047,892 pixels (literal calendar planting years).
- Value `2022`: 8,934 pixels (small 2022 tail beyond the stated 2021 end).
- Confidence: high, because `0` and `1989..2022` are the only pixel values present anywhere in the 25 Riau tiles.

## Implementation

1. **Windowed GeoTIFF reader (`packages/oracle/src/geotiff.js`)**: Pure Node.js reader supporting classic TIFF and BigTIFF, tiled and stripped layouts, uncompressed, LZW, and Deflate compression. Only IFD metadata is read on open, and `readWindow` decodes only the 256x256 internal blocks overlapping the plot bounding box, with a bounded 32-block LRU cache.
2. **Area-weighted age lookup (`packages/oracle/src/ageLayer.js`)**: `loadAgeTiles` indexes the 25 Riau GeoTIFFs by bounding box and samples `ageFor(geometry, params)` using 4x4 subpixel point-in-polygon testing (handling MultiPolygons and holes) weighted by WGS84 geodesic pixel area (`ellipsoidScale`).
3. **Age classification and fail-closed cap (`packages/core/src/yieldCap.js`)**:
   - `referenceYear` is an explicit parameter (default `2021`, the dataset end year, which is NOT current year 2026).
   - Plantation age `age = referenceYear - plantingYear` maps to `immature` (0 to 2 years), `young` (3 to 7 years), `prime` (8 to 18 years), and `old` (19+ years). Planting years after `referenceYear` (`age < 0`) are rejected (`invalid_planting_year`).
   - `aggregateAgeSamples` computes area-weighted shares per bucket and requires `majorityShare >= minMajorityShare` (default `0.60`). Plots with no palm pixels (`no_palm_pixels`), mixed ages beyond tolerance (`mixed_age_classes`), or outside tile coverage (`outside_tiles`) fail closed (`ok: false`).
   - `computeYieldCap` uses the derived age class, rejects manifests with `declared_age_mismatch` when `plot.ageClass` disagrees, and rejects calls without `ageLookup` (`no_age_lookup`).
   - `yieldRulesetId` binds `ageDataset` (`doi`, `version`, `sha256`), `referenceYear`, `minMajorityShare`, and `ageBuckets` alongside the yield table into the on-chain `rulesetVersion` hash.
4. **Oracle and provenance (`packages/oracle/src/layers.js`, `packages/oracle/src/oracle.js`, `data/layers/provenance.json`)**: `loadLayers` attaches `ageFor` and `ageDataset`, `createOracle` wires them into `evaluateProduction` and `rulesetId`, and `provenance.json` records full dataset attribution.

## Yield Assumptions (UNVERIFIED)

All numeric FFB yield values in `DEFAULT_YIELD_PARAMS` (`immature: 0`, `young: 10`, `prime: 25`, `old: 15` t FFB/ha/yr) remain UNVERIFIED assumptions. No numeric yield-by-age table is claimed. Only the qualitative curve shape is cited from open-access sources verified by direct fetch:

- Monzon et al. (2023), DOI `10.1016/j.agsy.2023.103689`: modelled attainable yield peaks around 5 to 10 years after planting and gradually declines afterwards, with smallholder actual yield averaging 13.9 t FFB/ha/yr.
- Zhao et al. (2023), DOI `10.1016/j.agsy.2023.103714`: in Riau, oil palm starts bearing around year 3, peaks around 8 to 9 years, maintains peak yield until 18 years, and declines gradually from 19 years onward.

## Evaluation Results

Executed `nice -n 10 node eval/age-eval.mjs` (raw output in `prototype/results/age-eval.json`) on the 67 Riau corpus plots (`data/corpus/corpus.geojson`) and 1,500 deterministic seeded ~2.08 ha random square plots across Riau (lon `100.0` to `103.8`, lat `-1.2` to `2.6`). No ground-truth accuracy claim is made because Descals et al. (2024) is a 30 m Landsat-derived product ending in 2021 (reported overall RMSE 2.65 years, smallholder RMSE 4.89 years), not an authoritative plantation register.

| Dataset (referenceYear) | Total | Has palm pixel | Rated | Immature | Young | Prime | Old | Unrated | Unrated breakdown |
|---|---|---|---|---|---|---|---|---|---|
| Riau corpus (2021) | 67 | 35 | 31 | 4 | 3 | 7 | 17 | 36 | 29 no_palm_pixels, 4 mixed_age_classes, 3 outside_tiles |
| Random 1,500 (2021) | 1,500 | 454 | 396 | 19 | 37 | 190 | 150 | 1,104 | 1,046 no_palm_pixels, 58 mixed_age_classes |
| Riau corpus (2026) | 67 | 35 | 33 | 0 | 4 | 10 | 19 | 34 | 29 no_palm_pixels, 2 mixed_age_classes, 3 outside_tiles |
| Random 1,500 (2026) | 1,500 | 454 | 413 | 0 | 19 | 147 | 247 | 1,087 | 1,046 no_palm_pixels, 41 mixed_age_classes |

Updated production corpus eval (`nice -n 10 node eval/yield-corpus.mjs`, raw output in `prototype/results/yield-corpus.json`, `referenceYear = 2021`): at claim/cap factors `0.5` and `1.0`, `36` plots are flagged as unrated (`production_plot_unrated`), `0` as over-cap, and `10` are signable `compliant`. At factors `1.01` and `2.0`, `26` additional plots are flagged `production_exceeds_cap` and `2` remain `compliant` (zero-cap immature/zero-area plots where `0 * 1.01 = 0`).

## Tests

Run once in a clean `git archive HEAD` copy of the worktree with `@geotrace/*` and `@paperb/oracle` linked inside that copy:

- `packages/core`: 10 files, 154 passed, 0 failed (`test/yieldCap.test.js` has 22 tests covering derived age, fail-closed `no_age_lookup`, `declared_age_mismatch`, `classifyPlantingYear`, `aggregateAgeSamples`, and `yieldRulesetId` dataset binding).
- `packages/oracle`: 5 files, 38 passed, 0 failed (`test/ageLayer.test.js` has 5 tests with synthetic GeoTIFF rasters, `test/production.test.js` has 14 tests).
- `contracts/`: untouched, not re-run.

## Reproduce

```bash
cd prototype
nice -n 10 ./node_modules/.bin/vitest run --root packages/core
nice -n 10 ./node_modules/.bin/vitest run --root packages/oracle
nice -n 10 node eval/age-eval.mjs
nice -n 10 node eval/yield-corpus.mjs
```
