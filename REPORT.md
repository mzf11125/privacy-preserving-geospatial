# Fix-Legality Report

Branch `real-legality` in `/home/zidan/Documents/Github/thesis-paper-real-legality` (unpushed, `paper/main.tex` untouched).

## What is done

1. M1 (squash `wip`): squashed `7abc4c6` (`wip`) into `122dbbd` ("Legality report, concession provenance metadata, eval scripts and results"). Verified `git diff origin/main HEAD` sha256 before and after the squash was byte identical (`6e12de038ab9dacbea6863edf9f65bfa386d78996d623458d131476c49a94e88`).
2. M2 (foreign territory):
   - Added optional `supportedRegion` polygon input (default `null`) to `evaluateLegality` (`prototype/packages/core/src/legality.js`) and `outside_supported_region` (`Review`) to `prototype/packages/core/src/reasons.js`. Plots outside `supportedRegion` fail closed to `Review` before `protectedAreas` is checked, so foreign protected area overlaps never produce `Fail` for an Indonesian EUDR claim.
   - Added `prototype/data/layers/layer_supported_region_idn.geojson` (764 KB, sha256 `1249c0834fa75889218d22de3cf06a5c9fe315be94ba0eae60da7902b6e420d5`) extracted from Natural Earth 1:10m Admin 0 Countries v5.1.1 (`ADM0_A3=IDN`, Public Domain, verified at `https://www.naturalearthdata.com/about/terms-of-use/`), wired in `prototype/packages/oracle/src/layers.js` and `prototype/packages/oracle/src/oracle.js`, and documented in `prototype/data/layers/provenance.json`.
   - Documented exact headline counts with and without the 14 coordinate verified foreign Fail plots (2 of 3 corpus Fails, 12 of 72 random Fails) and with `supportedRegion` enabled in `prototype/LEGALITY-REPORT.md`, backed by `prototype/results/legality/legality-corpus.json` and `prototype/results/legality/legality-overlays.json`. Noted that coarse 1:10m boundaries miss small coastal islands (such as `rand-431` on Pulau Berkey) and that foreign plots in `corpus.geojson` are a corpus construction issue not silently edited.
3. M3 (OSM ODbL 1.0 attribution): fetched `https://www.openstreetmap.org/copyright` and `https://osmfoundation.org/wiki/Licence/Attribution_Guidelines`, quoted the ODbL 1.0 summary and required attribution verbatim in `prototype/LEGALITY-REPORT.md` and `prototype/data/layers/provenance.json` (`redistributedInRepo: true`, `retrievedAt: 2026-11-10`), and flagged ODbL share alike handling for `layer_protected.geojson` as an open question for the owner.
4. Low (Scenario A): documented in `prototype/LEGALITY-REPORT.md` and `prototype/scripts/scenarios.mjs` that enabling `legality` turns Scenario A (`compliant` plots 0 and 1) into `Review` (`no_concession_match`) unless the plot matches a concession with a known legal status, and added a test covering both outcomes in `prototype/packages/oracle/test/legality.test.js`.

## Measured vs assumed

Measured:
- Clean copy tests (workspace links inside `/tmp/clean-legality-check`, unlicensed concession layer absent): `core` 11 files, 183 passed (up from 178). `oracle` 5 files, 48 passed (up from 46).
- `corpus67` legality Fail counts (`results/legality/legality-corpus.json`, `results/legality/legality-overlays.json`): 3 raw bbox (28/14/25 spatial, 31/34/2 combined), 1 excluding 2 verified foreign Fails (29/34/2 combined over 65 plots), 1 with `supportedRegion` enabled (29/36/2 combined, 19 `outside_supported_region`).
- `random1500` legality Fail counts: 72 raw bbox (813/616/71 spatial, 847/647/6 combined), 60 excluding 12 verified foreign Fails (835/647/6 combined over 1,488 plots), 59 with `supportedRegion` enabled (839/655/6 combined, 288 `outside_supported_region`, `rand-431` coastal island excluded by coarse 1:10m boundary).

Assumed or proxy:
- Greenpeace concession shapefile licence remains `UNVERIFIED` (not committed).
- OSM protected areas and Natural Earth 1:10m Indonesia boundary are proxies, not official KLHK or BIG legal boundaries.

## Reproduce

1. `cd /home/zidan/Documents/Github/thesis-paper-real-legality/prototype`
2. `nice -n 10 node eval/legality-overlays.mjs`
3. `nice -n 10 node eval/legality-corpus.mjs`
4. `cd packages/core && nice -n 10 npx vitest run`
5. `cd ../oracle && nice -n 10 npx vitest run`

## Open problems

- Owner confirmation on ODbL 1.0 share alike handling for the committed `layer_protected.geojson` extract.
- Concession shapefile licence remains `UNVERIFIED`.
- `corpus.geojson` contains foreign plots from the rectangular Riau bbox (not silently edited).
- `scripts/scenarios.mjs` and the server do not pass `legality: layers.legality` by default.
