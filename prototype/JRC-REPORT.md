# JRC GFC2020 v4 forest baseline: report

Branch `real-jrc` in the worktree `thesis-paper-real-jrc`, 2 December 2026. This replaces the Hansen derived proxy forest baseline with the real JRC Global Forest Cover 2020 version 4 for Riau. All numbers come from files named next to them.

## 1. What is real and what is a proxy

Real: the input map. The two JRC v4 tiles are the publisher files, hashed locally.
Derived, and therefore an approximation of that map: the committed layer. It is the JRC mask aggregated from 10 m to about 83 m, with small blobs removed and edges simplified (section 4 and section 7).
Still a proxy elsewhere: the protected layer is OpenStreetMap, not WDPA (unchanged, `provenance.json`). The Hansen loss layer is real Hansen GFC and is untouched. The corpus labels are synthetic constructions, so agreement with them is plumbing and not accuracy. There is no field ground truth of deforestation in this work.

## 2. Version check (2 December 2026)

Fetched https://forobs.jrc.ec.europa.eu/GFC on 2026-12-02. The page lists "The global forest cover map of 2020 version 4" as the download and lists Version 3, 2 and 1 as previous versions. It says the v4 technical report is expected by December 2026. No newer version is listed, so v4 is the current version. The ISO 19139 metadata file (https://forobs.jrc.ec.europa.eu/GFC/download?version=v4&type=metadata) carries the date 2025-11-28. The page gives no checksum, so sha256 was computed after the download size matched Content-Length. Raw page copies are in `_raw-data/downloads/jrc-gfc2020-v4-page/`.

## 3. Data, definition, pixel meaning, terms

Tiles for Riau (lon 100.0 to 103.9, lat -1.2 to 2.6): `JRC_GFC2020_V4_N10_E100.tif` (lat 10 to 0) and `JRC_GFC2020_V4_N0_E100.tif` (lat 0 to -10). Download URL pattern read from the page script: `https://ies-ows.jrc.ec.europa.eu/iforce/gfc2020/download.py?version=v4&type=tile&lat=N10&lon=E100`. Both are 120000 x 120000 uint8, EPSG:4326, pixel 8.3333e-05 degrees, LZW, no nodata value.

| File | Bytes | sha256 |
|---|---|---|
| JRC_GFC2020_V4_N10_E100.tif | 186468682 | eb98fcb99099340b1b23de29d364778238dba2b6c3d414afb9575ba9dfb489b0 |
| JRC_GFC2020_V4_N0_E100.tif | 250662522 | e35552e19642a055aea504ebc5d456ad4b47e2c13386d6d571b2dc278d6dd779 |

Total download 437 MB, under the 3 GB cap. A first attempt was cut by a curl timeout at 177 MB and was discarded and redone, the server does not support range requests.

Forest definition, verbatim from the ISO 19139 metadata file: "Forest means land spanning more than 0.5 hectares with trees higher than 5 metres and a canopy cover of more than 10 %, or trees able to reach those thresholds in situ, excluding land that is predominantly under agricultural or urban land use." It also states that all plantations of cattle, cocoa, coffee, oil palm, rubber and soya are excluded. The Earth Engine catalog page repeats the definition.

Pixel values, read from the JRC symbology file (https://forobs.jrc.ec.europa.eu/GFC/download?version=v4&type=symbology&output=qgis): value 0 is "Non-forest", value 1 is "Forest". Counts over the Riau crop, 10 m: value 0 is 1,552,590,249 and value 1 is 581,489,751. No other value occurs (`results/eval/jrc/forest_stats.json`). The build stops if any other value appears.

V3 versus v4: the notebook uses Earth Engine asset `JRC/GFC2020/V3`, band `Map`, forest as `Map == 1`. The v4 Earth Engine catalog page (https://developers.google.com/earth-engine/datasets/catalog/JRC_GFC2020_V4) lists band `Map` with class value 1 Forest. The coding is the same. The map content differs, the v4 page adds tree height dynamics to the inputs, and no pixel coding change is stated. I did not compare v3 and v4 pixels.

Terms, verbatim from the landing page: "All data are provided free-of-charge, without restriction of use. For the full license information see the Copernicus Regulation of the European Commission. Publications, models and data products that make use of this dataset must include proper acknowledgement, including citing dataset as in the following citation:" followed by the citation in section 8. The metadata file says "No limitations on use." No named licence such as CC BY is stated, so the licence field in `provenance.json` is marked UNVERIFIED as a named licence and quotes the terms. Because the terms allow use without restriction and ask for the citation, the 4.3 MB derived layer is committed with attribution. The raw tiles are not committed.

## 4. Processing

Script `prototype/scripts/jrc_forest2020.py`, run with `nice -n 10`, one process, python `-I`, in a venv outside the repo (`_raw-data/jrc-venv`, rasterio 1.5.2, shapely 2.2.0, numpy 2.5.5).

1. Windowed reads of 450 rows by 46,800 columns, never a whole tile. Crop to the Riau bbox from `provenance.json`. The task text says lon up to 103.8, the existing layers use 103.9, so 103.9 is used for consistency.
2. Aggregate 9 x 9 pixels (10 m to 0.00075 degrees, about 83 m wide, about 0.69 ha per cell). A cell is forest when at least half of its 81 pixels are 1. This is the same method as the old proxy, to isolate the effect of the data.
3. Remove blobs under 22 cells (about 15 ha, same as the old proxy), 8-connectivity. This also fills non-forest holes under 15 ha.
4. Polygonise, simplify 0.0008 degrees, snap to 1e-5 degrees, make valid, geodesic area, MultiPolygon.
5. Six 10 m rows at the southern edge (about 50 m) are dropped because 45,600 rows is not a multiple of 9.

Cost: 97 s wall, peak RSS 1,027,052 KB (about 1.0 GB), under the 3 GB limit. Re-running from the tiles gives the same file byte for byte (sha256 7d398d38...04ab both times). Output: 2,646 features, 4.34 MB, total 4,994,451 ha. The old proxy had 12,260 features, 18.99 MB, 6,698,934 ha (`provenance.json`, entry `forest_baseline_hansen_proxy_superseded`).

Layer check against the raw 10 m map, 20,000 random points in the bbox (`results/eval/jrc/verify.txt`): 5,442 forest in both, 14,152 non-forest in both, 236 forest in the layer but non-forest at 10 m, 170 non-forest in the layer but forest at 10 m, agreement 97.97 %. 0 invalid polygons. The point test is a smoothness check, it is not an accuracy statement about the JRC map.

## 5. Engine semantics (unchanged)

Read from `packages/core/src/rules.js`. Loss: overlap counted as a union, rejected when the overlap is at least max(minHa 0.1, 5 % of the plot), otherwise review. Forest baseline: `forestBaselines` is merged with `protectedAreas` and checked with `firstHit`, so ANY intersection of the plot with a baseline polygon fires `protected_area_intersection`, which is review. There is no area threshold for the baseline. No engine file was changed. Only the data file changed, so a plot that touches JRC forest goes to review, and a plot that touches none is not flagged by this rule. The review outcome is conservative, nothing can go to a signature through this rule.

Binding: `provenance.json` now has `layerSet` with the sha256 of the three layer files and a digest of that listing (definition stored next to it), and the forest entry has the DOI, version, tile hashes and the exact command. The scripts use `datasetEpoch` 1 for this layer set, the comment in `scripts/scenarios.mjs` now says so. A test (`packages/oracle/test/jrc-layer.test.js`) fails if any layer file differs from the bound hash. The ZK tile tree uses the loss layer only and was not touched.

## 6. Results: JRC versus Hansen proxy (plumbing only)

Commands: `node eval/jrc-compare.mjs <proxy layer dir> data/layers <out>`. Same engine, same plots, default thresholds. Output `results/eval/jrc/compare.json`. The 1,500 random plots are the ORIGINAL set (seed 20261201, anchored on the old layers), not regenerated, and the 67 corpus plots are the ORIGINAL corpus. Both runs used only the baseline layer as the difference.

| Set | Verdict | Hansen proxy | JRC v4 |
|---|---|---|---|
| Corpus, 67 | compliant | 25 | 21 |
| | review | 14 | 18 |
| | rejected | 28 | 28 |
| Random, 1,500 | compliant | 71 | 282 |
| | review | 616 | 405 |
| | rejected | 813 | 813 |

Flips, corpus: 7 compliant to review and 3 review to compliant, 10 of 67. Random: 221 review to compliant and 10 compliant to review, 231 of 1,500. Rejected counts are identical because rejection comes from loss or geometry and the baseline rule can only add a review. Rule counts (`compare.json`): `protected_area_intersection` fired on 1,388 random plots under the proxy and 694 under JRC, and on 18 corpus plots under both. `high_risk_intersection` 813 and `loss_minor_overlap` 162 in both.

Why they flip: every one of the 231 random flips and 10 corpus flips changes only the `protected_area_intersection` rule. The proxy counted any tree canopy of 30 % in 2000 as forest, which includes oil palm and acacia plantations, so it hit twice as many plots. JRC excludes oil palm and other listed plantations by definition, so 221 plots that touched proxy forest no longer touch JRC forest. The 10 plots that went the other way touch JRC forest that the proxy did not have, for example regrowth or forest the proxy lost by removing 2001 to 2020 loss. I did not inspect those plots on imagery, so the cause for the 10 is not verified.

Corpus labels: the old corpus labels were built from the proxy layers. Against those labels the JRC run agrees on 57 of 67 and the proxy on 67 of 67 by construction. The 10 disagreements are exactly the 10 flips (`compliant-000, 004, 008, adjacent_to_loss-041, 045, 046, invalid_geometry-060` now review, and `protected_or_baseline-064, 065, 066` now compliant). This is stale labels, not an engine fault. The corpus was rebuilt from the JRC layers with `node scripts/build-corpus.mjs` (commit 173206e) and agrees 67 of 67 again, again by construction and so again only consistency. The old corpus is kept outside the repository for the comparison.

None of this says the JRC baseline is more accurate at finding deforestation. It says the plumbing works and shows how much the verdicts depend on the baseline choice.

## 7. Limit: aggregation to about 83 m, and its measured effect

The layer is not the 10 m map. Aggregation, the 15 ha minimum blob size and simplification remove thin or small forest and smooth edges. Measured on the ORIGINAL 1,500 random plots and the 67 corpus plots with `eval/jrc_raw_check.py` (output `results/eval/jrc/rawcheck.*.json`): for each plot it counts 10 m JRC forest pixels (value 1, pixel centre inside the plot) read windowed from the raw tiles. A plot with at least one such pixel, and no other flag, counts as a baseline hit. This is the engine rule applied to the 10 m map and is compared to the aggregated layer. The three effects (aggregation, sieve, simplification) are measured together, not separately.

| Set | Layer verdict versus 10 m verdict |
|---|---|
| Random 1,500 | 1,479 same. 20 plots compliant on the layer would be review at 10 m. 1 plot review on the layer would be compliant at 10 m. |
| Corpus 67 | 67 same (4 invalid geometry plots are not read from the raster and keep their geometry result) |

Layer counts compliant 282, review 405, rejected 813. At 10 m: compliant 263, review 424, rejected 813. So the aggregation makes the layer miss 20 of 1,500 plots (1.3 %) that touch forest at 10 m, which are all in the direction of fewer reviews, and the other direction is 1 plot. Rejected plots are unaffected. These plots are an extension of synthetic plots placed near layer features, so the 1.3 % is not a rate for real plots. A user of this layer should treat small forest patches under about 15 ha as missing. Not done: a 10 m vector layer. At 10 m the Riau mask has 581 million forest pixels, which is not usable as polygons in this engine, so a raster lookup would be the way if exact 10 m semantics are needed.

## 8. Independent Shapely comparison

`eval/rq1_independent.py` ran (python venv with shapely 2.2.0 and pyproj) against the JRC baseline, after `eval/dump-engine.mjs` regenerated the engine verdicts. Note that `dump-engine.mjs` regenerates the random plots, 20 % anchored on baseline vertices, so the committed `results/eval/random-plots.geojson` and `rq1.json` use a new random set that follows the JRC layer. The section 6 comparison uses the original set instead. Results in `results/eval/rq1.json`: corpus 67 of 67 agree between engine and Shapely (and with the rebuilt labels), random 1,500 of 1,500 agree (821 Fail, 130 Pass, 549 Review), loss overlap difference mean 0.000159 ha and max 0.000499 ha, 0 plots above 0.01 ha. The Hansen baseline result is kept as `results/eval/jrc/rq1.hansen-proxy-baseline.json` (1,500 of 1,500, 813 Fail, 71 Pass, 616 Review). Shapely and the engine agree, and both use the same layer files, so this shows implementation consistency only. The old pre-change run of the Shapely script on the old corpus against the JRC layer also agreed 67 of 67 engine to Shapely, with labels 57 of 67.

## 9. Tests (clean clone of the branch)

Run in a fresh `git clone` with its own `npm install` and links inside that clone, nice 10.

| Suite | Before the change (baseline) | After, clean clone |
|---|---|---|
| packages/core (vitest) | 150 pass | 150 pass |
| packages/oracle (vitest) | 32 pass | 36 pass (4 new in `jrc-layer.test.js`: provenance binding, sha256 of every layer file, polygons valid and inside the bbox, a plot on forest goes to review) |
| `scripts/test_jrc_forest2020.py` (unittest) | none | 7 pass |

The Python tests write tiny synthetic rasters inside the test: a forest patch across the tile seam stays one polygon, a small blob is removed by the minimum area, the 5 of 9 versus 4 of 9 pixel fraction threshold, an all non-forest input gives an empty layer, an unexpected pixel value (255) stops the build, a missing tile stops the build with no output file, and forest touching the bbox edge is clipped to the bbox. Contracts and Solidity were not touched so forge was not run.

## 10. Not done, UNVERIFIED

- No 10 m vector layer or raster lookup in the engine.
- The 10 plots that flip toward review under JRC are not inspected on imagery.
- The v3 versus v4 maps were not compared pixel by pixel.
- The JRC v4 accuracy report is not published yet per the page (expected December 2026), so no accuracy figure for the map is quoted.
- The licence is not a named licence, only the quoted terms. The Copernicus Regulation text that the page points to was not fetched.
- The paper text was not edited.

## 11. DATA CITATION list

JRC GFC2020 v4 (used, committed derived subset). Title: Global map of forest cover 2020 - version 4. Authors: Bourgoin, Clement; Achard, Frederic; Beuchle, Rene; Carboni, Silvia; Carreiras, Joao; Marinelli, Daniele; Rotllan-Puig, Xavier; Simonetti, Dario; Colditz, Rene. Publisher: European Commission, Joint Research Centre. Year 2026. Version v4. DOI 10.2905/JRC.3KATEH8. PID http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580. Landing page https://forobs.jrc.ec.europa.eu/GFC, fetched 2026-12-02. Required attribution, verbatim: "Bourgoin, Clement; Achard, Frederic; Beuchle, Rene; Carboni, Silvia; Carreiras, Joao; Marinelli, Daniele; Rotllan-Puig, Xavier; Simonetti, Dario; Colditz, Rene (2026): Global map of forest cover 2020 - version 4. European Commission, Joint Research Centre [Dataset] doi: 10.2905/JRC.3KATEH8 PID: http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580". Also named on the page for the method: Bourgoin et al 2024 (v1, and later versions 2025 and 2026), Colditz et al. (2025) for the v2 accuracy assessment. The v4 technical report is not yet published. The v3 methodology reference given on the Earth Engine page is Publications Office of the European Union, Luxembourg, 2026, https://data.europa.eu/doi/10.2760/9982436 (JRC146622), the title and author list of that report are only partly shown on the page I read, so write BibTeX for it only after fetching its own page.

Hansen Global Forest Change (kept, loss 2021 to 2024, unchanged). Entry `loss` in `provenance.json`: Hansen/UMD/Google/USGS/NASA, GFC-2024-v1.12, CC BY 4.0, Hansen et al. 2013, Science 342:850-853, doi:10.1126/science.1244693, downloaded 2026-11-10. The earlier session recorded these facts, I did not re-fetch that page, so its licence text and tile hashes are as recorded there.

OpenStreetMap protected areas (kept, unchanged): ODbL 1.0, (c) OpenStreetMap contributors, downloaded 2026-11-10, entry `protected`.

Not used and not committed: the Hansen treecover2000 derived proxy (superseded, in git history only).

## 12. Reproduce

```
nice -n 10 python3 -m venv _raw-data/jrc-venv && _raw-data/jrc-venv/bin/pip install rasterio shapely numpy pyproj scipy
# download both tiles from the URL pattern above into _raw-data/downloads/jrc-gfc2020-v4/, check the sha256 in section 3
nice -n 10 _raw-data/jrc-venv/bin/python -I prototype/scripts/jrc_forest2020.py --tiles-dir _raw-data/downloads/jrc-gfc2020-v4 --out prototype/data/layers/layer_forest_baseline.geojson
_raw-data/jrc-venv/bin/python -I prototype/scripts/jrc_verify_layer.py prototype/data/layers/layer_forest_baseline.geojson _raw-data/downloads/jrc-gfc2020-v4 20000
node prototype/eval/jrc-compare.mjs <dir with old proxy layers> prototype/data/layers out.json
node prototype/eval/jrc-nobase.mjs <plots.geojson> nobase.json   # then eval/jrc_raw_check.py
```
