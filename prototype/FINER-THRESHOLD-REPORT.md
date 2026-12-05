# Finer forest baseline threshold report

Scope: repository data only. This report reads `prototype/data/layers/layer_forest_baseline.geojson` and `prototype/data/corpus/corpus.geojson`. No raw JRC tiles, network data, or generated data are used.

## What the committed layer permits

The script `prototype/eval/finer-threshold-check.py` computes WGS84 geodesic areas for every polygon in the committed baseline. Run it from the repository root with `prototype/eval/.venv/bin/python -I prototype/eval/finer-threshold-check.py`.

| Quantity | Measured value |
|---|---|
| Baseline polygons | 2,646 |
| Smallest polygon | 8.3077865704 ha |
| Median polygon | 40.4835954598 ha |
| Polygons below 0.5 ha | 0 |
| Polygons below 15 ha | 80 |
| Total polygon area | 4,994,451.10 ha |
| Corpus plots in `corpus.geojson` | 67 |

Applying a 0.5 ha minimum polygon area to the committed layer therefore removes zero polygons. For the 67 corpus plots and the 1,500 anchored stress plots, that operation alone changes zero baseline intersections and zero verdicts.

This is not evidence that a 0.5 ha forest baseline gives the same verdicts. The committed file is already aggregated from 10 m pixels to 0.00075 degree cells, about 83 m, keeps a cell only when at least half of its 81 pixels are forest, removes blobs under 22 cells, about 15.2 ha, and simplifies the result. Patches removed during aggregation or sieving are absent from the geometry, so no later threshold can restore them. Raw 10 m tiles are not in this repository.

## Measured false negative change already recorded in the repository

`prototype/JRC-REPORT.md` section 8 records the only measurement at the finer resolution. It used the raw 10 m tiles outside this repository, so it is cited here and was not recomputed for this report.

| Quantity | Value | Source |
|---|---|---|
| Stress plots where the layer says compliant despite a 10 m forest pixel | 20 of 1,500 | `prototype/JRC-REPORT.md` section 8 |
| Same for the 67 corpus plots | 0 of 67 | `prototype/JRC-REPORT.md` section 8 |
| Misses with a pixel in a cell below the 0.5 forest fraction | 19 | same |
| Misses with a pixel in a blob below the minimum size | 13 | same |
| Misses with both effects | 12 | same |
| Misses due only to the minimum blob rule | 1 | same |
| Misses due only to the 0.5 fraction aggregation | 7 | same |
| Misses due to simplification | 0 | same |
| Change from removing only the minimum blob rule, aggregation unchanged | up to 13 of 1,500, about 0.87 percent, from compliant to review | same |
| Same change for the 67 corpus plots | 0 | same |

These are counts on a constructed set placed near layer features. They are not field false negative rates. The word miss in that report means a plot with a 10 m forest pixel and no other engine flag where the committed layer says compliant.

## Exact limitation

The finer baseline required by the EU definition, more than 0.5 ha, is unavailable inside the repository. The committed geometry has already passed a much coarser 15 ha sieve, and the raw 10 m input is not committed. A verdict difference at 0.5 ha can only be quoted from the earlier raw tile measurement in `prototype/JRC-REPORT.md`, not measured again from `prototype/data/layers` and `prototype/data/corpus`. Applying a 0.5 ha filter to the committed polygons changes nothing and must not be presented as a finer threshold result.
