# JRC GFC2020 v4 forest baseline: report

Branch `real-jrc` in the worktree `thesis-paper-real-jrc`, 2 December 2026. This replaces the Hansen derived proxy forest baseline with the real JRC Global Forest Cover 2020 version 4 for Riau. All numbers come from files named next to them.

## 1. What is real and what is a proxy

Real: the input map. The two JRC v4 tiles are the publisher files, hashed locally.
Derived, and therefore an approximation of that map: the committed layer. It is the JRC mask aggregated from 10 m to about 83 m, with small blobs removed and edges simplified (section 4 and section 8).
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

## 6. Fixed benchmark and what moved (correction after review)

The ORIGINAL 67 plot corpus (`data/corpus/corpus.geojson`, `engine-check.json`) and the ORIGINAL 1,500 random plots (`results/eval/random-plots.geojson`) are the fixed benchmark. The ZK evaluation and the paper numbers were computed on them. They are restored to the exact `origin/main` versions in this branch (`git diff origin/main` on those paths and on `results/eval/engine-verdicts.json` and `results/eval/rq1.json` is empty, and so is the diff on `eval/zk`, `packages/zk`, `data/zk`, and the other ZK and gas result files). An earlier commit of mine regenerated them, which was wrong, and it is reverted.

Why they moved: both generators place plots relative to the layers, including the forest baseline. `scripts/build-corpus.mjs` builds the corpus from features of the loss, baseline and protected layers (for example plots near or inside baseline polygons for the `compliant` and `protected_or_baseline` categories). `eval/dump-engine.mjs` drew 20 % of the random plots at random vertices of the forest baseline layer (the other 70 % loss, 10 % protected). So changing the baseline layer moves the plots, and a regenerated corpus agrees with its own labels by construction, which is circular. 284 of the 1,500 random plots and all 67 corpus geometries moved (counts from the reviewer, not recomputed here).

Fixes: `dump-engine.mjs` now reads the frozen random plot file by default and only generates plots with `--regenerate-random`. `build-corpus.mjs` takes `--out-dir` and `--name-suffix`, and writing the benchmark again needs no suffix, so it carries a warning. `dump-engine.mjs` and `rq1_independent.py` take the corpus, random plot, engine verdict, layer and output paths (flags or `RQ1_*` environment variables), so any set can run without overwriting the committed ones. The rebuilt corpus is kept only as `data/corpus/corpus-jrc-rebuilt.geojson` with `engine-check-jrc-rebuilt.json` (seed 20261130, command `node scripts/build-corpus.mjs --name-suffix -jrc-rebuilt`), labels by construction against the JRC layers, not used for any headline number. `packages/oracle/test/corpus.test.js` uses the original corpus for the structure checks and the rebuilt one for the engine-versus-label check, with a comment saying it is circular.

The ZK agreement script `eval/zk/agree.mjs` reads only `data/layers/layer_loss.geojson` (line 5), and the loss layer is unchanged, so the baseline swap cannot change the ZK numbers (corpus 60 of 67 fit, random 559 of 1,500 fit and so on). Its outputs in `eval/zk/out/` are unchanged from `origin/main`, which I did not rerun.

## 7. Results on the ORIGINAL sets: JRC versus Hansen proxy (plumbing only)

Same engine, same original plots, default thresholds, only the baseline layer differs. Proxy run: the committed `results/eval/rq1.json` and `engine-verdicts.json` from `origin/main` (also copied to `results/eval/jrc/rq1.hansen-proxy-baseline.json`). JRC run: `results/eval/jrc/engine-verdicts.jrc-original-sets.json` and `rq1.jrc-original-sets.json` (commands in section 12). Verdict by verdict flips come from `results/eval/jrc/compare.json`, made by `eval/jrc-compare.mjs` on the original files (I confirmed the corpus used there is byte identical to `origin/main`, its sha256 is 1ec480d3...731b in both).

| Set | Verdict | Hansen proxy | JRC v4 |
|---|---|---|---|
| Corpus, 67 original | compliant | 25 | 21 |
| | review | 14 | 18 |
| | rejected | 28 | 28 |
| Random, 1,500 original | compliant | 71 | 282 |
| | review | 616 | 405 |
| | rejected | 813 | 813 |

Flips, corpus: 7 compliant to review and 3 review to compliant, 10 of 67. Random: 221 review to compliant and 10 compliant to review, 231 of 1,500. Rejected counts are the same because rejection comes from loss or geometry and the baseline rule can only add a review. `protected_area_intersection` fired on 1,388 random plots under the proxy and 694 under JRC, and on 18 corpus plots under both. Every flip changes only that rule.

Why compliant random plots rise from 71 to 282 (221 review to compliant): the baseline rule fires on any intersection with the forest layer. The Hansen proxy counted any canopy of 30 % or more in 2000, which includes oil palm, rubber and acacia plantations, so in Riau it touched about twice as many plots (6.70 million ha against 4.99 million ha, and 12,260 polygons against 2,646). JRC excludes oil palm and the other listed plantation commodities by definition and uses height and land use data, so 221 plots that touched plantation canopy no longer touch the baseline and fall back to compliant. The rise therefore comes from the baseline rule seeing less of the landscape. It is not evidence that those plots are free of deforestation, and it is not a statement that JRC is more accurate. The 10 plots that flip toward review touch JRC forest that the proxy lacked. I did not inspect those 10 on imagery, so I do not know the cause.

Corpus labels: the original labels were constructed against the proxy layers. The JRC run agrees with them on 57 of 67 (`rq1.jrc-original-sets.json`), the proxy on 67 of 67 by construction. The 10 disagreements are the 10 flips (compliant-000, 004, 008, adjacent_to_loss-041, 045, 046 and invalid_geometry-060 now review, protected_or_baseline-064, 065, 066 now compliant). That is a stale-label effect, not an engine fault. Agreement with the rebuilt corpus (67 of 67) is circular and only shows consistency.

## 8. Limits of the committed layer: aggregation and the 15 ha minimum blob size

A follow up check that reads only committed files is in `FINER-THRESHOLD-REPORT.md`. It measures 2,646 polygons with a smallest area of 8.3078 ha and zero polygons below 0.5 ha, so applying a 0.5 ha filter to the committed geometry changes no verdict. That is not a finer baseline. The raw 10 m tiles are outside the repository, so the finer resolution counts in this section are cited from earlier work and were not recomputed from repository data.

The layer is not the 10 m map. The EUDR forest definition (quoted in section 3) starts at more than 0.5 ha, while the layer drops forest blobs under about 15 ha (22 cells of about 0.69 ha) and cannot see anything smaller than one cell. This is a real limitation, and it was chosen to match the old proxy, not for a reason in the definition.

Measured from the raw 10 m tiles with `eval/jrc_blob_analysis.py` (`results/eval/jrc/blob.random.json`, grid part):

- Raw forest in the Riau crop: 581,362,261 pixels of 10 m, about 5.81 million ha.
- Forest cell blobs under 22 cells: 22,882 blobs of the 25,528 blobs in total. They hold 81,206 cells (about 56,222 ha at cell size), which hold 4,885,776 raw forest pixels, about 48,858 ha, that is 0.84 % of the raw forest. By size: 1 cell 9,740 blobs (about 6,743 ha), 2 to 4 cells 7,864 blobs (about 14,516 ha), 5 to 9 cells 3,188 blobs (about 14,483 ha), 10 to 21 cells 2,090 blobs (about 20,479 ha).
- Separate effect of the 0.5 fraction aggregation: 14,299,790 raw forest pixels, about 142,998 ha, 2.46 % of the raw forest, sit in 9 x 9 cells with fewer than half forest pixels and are not in the layer. This is larger than the minimum blob loss.
- The sieve also fills 94,026 non-forest cells (holes under 15 ha inside forest) and removes 81,190 forest cells, so it adds forest as well as removing it.

Effect on verdicts, ORIGINAL plots (`eval/jrc_raw_check.py` for the layer versus 10 m comparison, `eval/jrc_blob_analysis.py` for the cause). A plot is a miss when it has at least one 10 m forest pixel (pixel centre inside the plot), no other flag from the engine without the baseline, and the layer says compliant. The engine has no area threshold for the baseline rule, so any 10 m forest pixel would send a plot to review.

| Set | Layer versus 10 m verdict |
|---|---|
| Random, 1,500 | 1,479 same. 20 layer-compliant plots would be review at 10 m (20 misses). 1 layer-review plot would be compliant at 10 m. |
| Corpus, 67 | 0 misses. 67 same (4 invalid geometry plots are not read from the raster) |

Cause of the 20 misses: 13 have a forest pixel in a cell that belongs to a blob under the minimum size, 19 have a pixel in a cell below the 0.5 fraction, 12 have both, 1 is due only to the minimum blob rule, 7 only to the 0.5 fraction aggregation, 0 are due to simplification. Removing the minimum blob rule alone, with the aggregation unchanged, would send up to 13 of the 1,500 random plots (0.87 %) from compliant to review (12 of those 13 plots also touch cells under the 0.5 fraction, so only 1 plot is missed by the blob rule alone). None of the 67 corpus plots changes. The random plots sit near layer features, so these shares are not rates for real plots. Treat forest patches under about 15 ha as absent from this layer. Not done: a 10 m vector layer or a raster lookup, which would remove this limit.

## 9. Independent Shapely comparison

`eval/rq1_independent.py` ran against the JRC baseline on the ORIGINAL sets, with the verdicts from the frozen plots (`results/eval/jrc/rq1.jrc-original-sets.json`). Corpus: engine equals Shapely on 67 of 67, and both agree with the original labels on 57 of 67. Random: engine equals Shapely on 1,500 of 1,500 (813 Fail, 282 Pass, 405 Review). Loss overlap difference: mean 0.000158 ha, max 0.000499 ha, 0 plots above 0.01 ha. The Hansen baseline run on the same plots is the committed `results/eval/rq1.json` (1,500 of 1,500, 813 Fail, 71 Pass, 616 Review, corpus 67 of 67 with labels). Shapely and the engine read the same layer files, so this shows implementation consistency only.

## 10. Tests (clean copy of HEAD)

Run in a copy made with `git archive HEAD`, with its own `npm install` and `@geotrace/*` links inside that copy, nice 10.

| Suite | Before the change (baseline) | After, clean clone |
|---|---|---|
| packages/core (vitest) | 150 pass | 150 pass |
| packages/oracle (vitest) | 32 pass | 37 pass (4 new in `jrc-layer.test.js`, and one existing corpus test split in two so the circular rebuilt-corpus check is separate, 32 + 4 + 1 in `jrc-layer.test.js`: provenance binding, sha256 of every layer file, polygons valid and inside the bbox, a plot on forest goes to review) |
| `scripts/test_jrc_forest2020.py` (unittest) | none | 7 pass |

The Python tests write tiny synthetic rasters inside the test: a forest patch across the tile seam stays one polygon, a small blob is removed by the minimum area, the 5 of 9 versus 4 of 9 pixel fraction threshold, an all non-forest input gives an empty layer, an unexpected pixel value (255) stops the build, a missing tile stops the build with no output file, and forest touching the bbox edge is clipped to the bbox. Contracts and Solidity were not touched so forge was not run.

## 11. Not done, UNVERIFIED

- No 10 m vector layer or raster lookup in the engine.
- The 10 plots that flip toward review under JRC are not inspected on imagery.
- The v3 versus v4 maps were not compared pixel by pixel.
- The JRC v4 accuracy report is not published yet per the page (expected December 2026), so no accuracy figure for the map is quoted.
- The licence is not a named licence, only the quoted terms. The Copernicus Regulation text that the page points to was not fetched.
- The paper text was not edited.

## 12. DATA CITATION list

JRC GFC2020 v4 (used, committed derived subset). Title: Global map of forest cover 2020 - version 4. Authors: Bourgoin, Clement; Achard, Frederic; Beuchle, Rene; Carboni, Silvia; Carreiras, Joao; Marinelli, Daniele; Rotllan-Puig, Xavier; Simonetti, Dario; Colditz, Rene. Publisher: European Commission, Joint Research Centre. Year 2026. Version v4. DOI 10.2905/JRC.3KATEH8. PID http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580. Landing page https://forobs.jrc.ec.europa.eu/GFC, fetched 2026-12-02. Required attribution, verbatim: "Bourgoin, Clement; Achard, Frederic; Beuchle, Rene; Carboni, Silvia; Carreiras, Joao; Marinelli, Daniele; Rotllan-Puig, Xavier; Simonetti, Dario; Colditz, Rene (2026): Global map of forest cover 2020 - version 4. European Commission, Joint Research Centre [Dataset] doi: 10.2905/JRC.3KATEH8 PID: http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580". Also named on the page for the method: Bourgoin et al 2024 (v1, and later versions 2025 and 2026), Colditz et al. (2025) for the v2 accuracy assessment. The v4 technical report is not yet published. The v3 methodology reference given on the Earth Engine page is Publications Office of the European Union, Luxembourg, 2026, https://data.europa.eu/doi/10.2760/9982436 (JRC146622), the title and author list of that report are only partly shown on the page I read, so write BibTeX for it only after fetching its own page.

Hansen Global Forest Change (kept, loss 2021 to 2024, unchanged in that run, SUPERSEDED on 2 Dec 2026 by GFC-2025-v1.13 with loss 2021 to 2025, see HANSEN-2025-REPORT.md). Entry `loss` in `provenance.json`: Hansen/UMD/Google/USGS/NASA, GFC-2024-v1.12, CC BY 4.0, Hansen et al. 2013, Science 342:850-853, doi:10.1126/science.1244693, downloaded 2026-11-10. The earlier session recorded these facts, I did not re-fetch that page, so its licence text and tile hashes are as recorded there.

OpenStreetMap protected areas (kept, unchanged): ODbL 1.0, (c) OpenStreetMap contributors, downloaded 2026-11-10, entry `protected`.

Not used and not committed: the Hansen treecover2000 derived proxy (superseded, in git history only).

## 13. Reproduce

```
nice -n 10 python3 -m venv _raw-data/jrc-venv && _raw-data/jrc-venv/bin/pip install rasterio shapely numpy pyproj scipy
# download both tiles from the URL pattern above into _raw-data/downloads/jrc-gfc2020-v4/, check the sha256 in section 3
nice -n 10 _raw-data/jrc-venv/bin/python -I prototype/scripts/jrc_forest2020.py --tiles-dir _raw-data/downloads/jrc-gfc2020-v4 --out prototype/data/layers/layer_forest_baseline.geojson
_raw-data/jrc-venv/bin/python -I prototype/scripts/jrc_verify_layer.py prototype/data/layers/layer_forest_baseline.geojson _raw-data/downloads/jrc-gfc2020-v4 20000
node prototype/eval/jrc-compare.mjs <dir with the old proxy layers, from git show 9044624:prototype/data/layers/layer_forest_baseline.geojson plus the other two> prototype/data/layers out.json
node prototype/eval/dump-engine.mjs --corpus data/corpus/corpus.geojson --random results/eval/random-plots.geojson --out results/eval/jrc/engine-verdicts.jrc-original-sets.json
RQ1_ENGINE=results/eval/jrc/engine-verdicts.jrc-original-sets.json RQ1_OUT=results/eval/jrc/rq1.jrc-original-sets.json _raw-data/jrc-venv/bin/python -I prototype/eval/rq1_independent.py
_raw-data/jrc-venv/bin/python -I prototype/eval/jrc_blob_analysis.py <tiles dir> <plots> <nobase.json> <set key> <out>
node prototype/eval/jrc-nobase.mjs <plots.geojson> nobase.json   # then eval/jrc_raw_check.py
```

## Intermediate file no longer in git
`results/eval/jrc/engine-verdicts.jrc-original-sets.json` (5 MB) is an intermediate. Nothing in the repo reads it except `eval/rq1_independent.py` through the `RQ1_ENGINE` variable. It is now gitignored and removed from the tree. The committed summary is `results/eval/jrc/compare.json` together with `results/eval/jrc/rq1.jrc-original-sets.json`. To regenerate it run the `dump-engine.mjs` and `rq1_independent.py` lines in the reproduction block above. The two analysis scripts `eval/jrc_raw_check.py` and `eval/jrc_blob_analysis.py` take the compare.json path as an optional sixth argument or the `JRC_COMPARE` variable, and default to `results/eval/jrc/compare.json`.
