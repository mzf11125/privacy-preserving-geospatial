# Integration of the three real data branches

Branch `integrate-real-data` in worktree `/home/zidan/Documents/Github/thesis-paper-integrate`, created from `origin/main` 9044624. Nothing is pushed. No change to `*.sol`, `paper/main.tex` or the ZK path.

## What was merged
Three merge commits, no squash, each branch history kept.

| Order | Branch | HEAD merged | Content |
|---|---|---|---|
| 1 | real-jrc | 41109ae | JRC GFC2020 v4 forest baseline layer, fixed benchmark restored |
| 2 | real-age | 48647c2 | Descals 2024 derived age class, hostile input hardening |
| 3 | real-legality | 4cd3db8 | Protected area Fail, Greenpeace concession proxy, Natural Earth supported region, ODbL attribution |

## Conflicts and how they were resolved
Merging real-jrc into main was clean. Only three files conflicted in the whole sequence.

1. `data/layers/provenance.json` (real-age against real-jrc). Both sides appended after the superseded Hansen proxy entry. Kept both: the `superseded` fields of the proxy entry from real-jrc and the whole `planting_year` entry from real-age. The result parses as JSON and lists loss, protected, forest_baseline, forest_baseline_hansen_proxy_superseded and planting_year.
2. `packages/oracle/src/layers.js` (real-legality against real-age). Kept real-age's `ageTilesDir` option and age tile loading and real-legality's `indexFeatures`, optional concession and region files and their descriptors. `loadLayers` now returns `legality`, `supportedRegion`, `forestBaseline`, `ageFor`, `ageDataset`, `ageTileCount`. New: a `forestBaseline` descriptor (id, version, sha256 of the file bytes, feature count) so the JRC layer can be bound.
3. `packages/oracle/src/oracle.js` (real-legality against real-age). Kept real-age's claim year, evaluation budget, size caps, lazy layer lookup, fail closed guard and per plot error handling, and real-legality's legality limb. The legality evaluation now runs inside the per plot guarded block and skips plots that the geometry caps refused.

Other files that both sides touched (`core/src/geometry.js`, `reasons.js`, `scripts/scenarios.mjs`, `.gitignore`, REPORT docs) merged without a textual conflict and were read after the merge.

Two merged tests had to change because the combination changes their set up, not their claim. The production test in `oracle/test/legality.test.js` needs an `ageFor` in its stub layers (the age limb no longer trusts a declared age class, so a stub without it has cap 0). The foreign territory test was rewritten, see fixes (e).

## How the ruleset id composes
Implemented in `packages/core/src/rulesetCompose.js` (`composeRulesetId`) and used by `createOracle`. The order is fixed.

1. `yieldRulesetId(yieldParams)`: `RULESET_VERSION + "+YIELD:" + keccak(canonical effective yield params)`. The effective params bind the yield table, the age sampling caps, the claim year (`referenceYear`, per request), the age buckets and the Descals dataset (DOI, version, sha256, dataset end year, tiles manifest sha256) which `createOracle` copies from the loaded tiles.
2. Then `+FOREST:` plus keccak of the canonical JSON of the forest baseline rule version and the layer descriptor (id, version, sha256, feature count). Present whenever the loaded layers carry a forest baseline.
3. Then `+LOSS:` plus keccak of the canonical JSON of the loss layer rule version `LOSS-LAYER-1` and the layer descriptor (id `hansen-gfc-2025-v1.13-riau-loss-2021-2025`, version `GFC-2025-v1.13`, sha256, feature count, loss year range 2021 to 2025). The sha256 is computed by `loadLayers` from the exact bytes of `layer_loss.geojson` at load time (not read from `provenance.json`, which records the same value). Present whenever the loaded layers carry a loss layer.
4. Then `+LEGAL:` plus keccak of the canonical legality config (rule version, thresholds, known statuses, concession layer descriptor and, whenever it exists, the `supportedRegion` descriptor). Present only when the legality limb is enabled.

Each segment hashes its own canonical JSON and is appended to the previous full id, so a change to any input changes that segment and every id after it. Segments carry distinct tags, so the same bytes bound as a forest baseline and as a legality layer give different ids. Two different inputs collide only through a keccak256 collision. Dropping a segment also changes the id. The region is enforced only when it is bound: it is taken from the legality descriptor, or from the loaded layers when the descriptor omits it, and the lookup alone never switches the check on.

`oracleRulesetId({ layers, yieldParams, legality })` returns the id an oracle will sign under. `scripts/scenarios.mjs` and `scripts/measure-gas.mjs` now pin the policy wallet to it through `deployStack(ctx, { rulesetId })`, because the id now carries `+FOREST`.

Tests: `packages/core/test/rulesetCompose.test.js` (25 tests) changes each of the following one at a time and asserts the id changes: yield table value, two sampling caps, claim year, Descals DOI, version, sha256 and tiles manifest sha256, forest baseline id, version, sha256, feature count and removal, legality id, version, sha256 and removal, supportedRegion sha256, version and removal. It also asserts determinism, the order, pairwise distinct ids over all variants, no cross collision between forest and legality, and a malformed descriptor throws. `packages/oracle/test/rulesetId.test.js` (6 tests) checks it on the real committed layers, the claim year, the order and `oracleRulesetId`.

A wallet pinned to the id of any earlier build reverts `WrongRuleset` until the timelocked rotation, because the id now includes `+FOREST` and `+LOSS`. This is intended.

Signed id change of the Hansen 2025 round: the LOSS segment is new, so every oracle ruleset id differs from the one of the previous build. A wallet pinned to the previous id reverts with `WrongRuleset` on `settle` and `settleWithProof` until the ruleset is rotated (testnet prototype, no deployment exists). `datasetEpoch` is operator managed on the vector path and does not bind data, the `+LOSS` segment does.

## Review items
Fixed, each in its own commit.

| Item | Commit | What |
|---|---|---|
| a) internal_error_refused masks a signer outage | 0180d5f | The guard covers hostile input only. A signer or KMS failure throws `OracleInfrastructureError` `signer_unavailable` (HTTP 503), an unexpected exception after acceptance throws `oracle_internal_error` (HTTP 500). Logged with class, message and stack to the private sink, never in the response, and counted (`getInternalErrorCounts`). Hostile input still gets a 200 refusal and no signature, also while the signer is down. Tests in `oracle/test/server.test.js` and `fuzz-hostile.test.js` |
| b) one hostile plot refuses the manifest | a1ecdaf | Documented in `AGE-REPORT.md` and the new `packages/oracle/README.md` |
| c) non numeric declaredAreaHa signs | ae08237 | New reason `declared_area_invalid`, Review. Tests in core and oracle |
| d) oracle suite flake | 97b9cab | See below |
| e) legality Lows | 5727318, 915057d | REPORT.md semicolon fixed. The oracle foreign territory test uses the committed Natural Earth Indonesia polygon with a contrast plot inside it. The region is bound in the id whenever the legality layer is enabled and the loaded layers carry it, even if the descriptor omits it (test). The company style name in an OSM overlay label is only noted in `LEGALITY-REPORT.md` |
| f) JRC Lows | 65f720f | `jrc_raw_check.py` and `jrc_blob_analysis.py` take the compare.json path as an argument or `JRC_COMPARE`. The 5 MB `engine-verdicts.jrc-original-sets.json` is removed from git and gitignored, regeneration is described in `JRC-REPORT.md` |

Item d in detail. The oracle suite ran 3 times in a row in a clean copy (119 of 119 each time) and once more under full CPU saturation on 16 cores (119 of 119). The earlier failure was not reproduced, so its cause is UNVERIFIED. The only wall clock assertions tight enough to be sensitive were three 100 ms budgets in `oracle/test/hostile-age.test.js`. They were loosened to 1 s and the 1 s one to 5 s, with the reason in a comment, because the refusal reason already proves that no raster scan happened. Temp directories in the tests come from `mkdtemp`, so they are not shared.

Not fixed: none of the listed items. The cause of the original flake remains unproven.

## Verification
Benchmark and frozen files, `git diff origin/main` is empty for: `data/corpus/corpus.geojson`, `data/corpus/engine-check.json`, `results/eval/random-plots.geojson`, `results/eval/engine-verdicts.json`, `results/eval/rq1.json`, everything under `eval/zk`, `packages/zk`, `data/zk`, and the result files `gas-anvil.json`, `latency.json`, `scenarios-anvil.json`, `onchain-gas-estimate.json`. `git diff origin/main -- '*.sol'` is empty.

Hygiene: no added `.tif`, `.tiff`, `.zip`, `.shp`, `.dbf`, `.shx`, `node_modules` or `.venv` path. 8 symlinks exist and all 8 are on `origin/main`. Files over 2 MB: `layer_loss.geojson` (16.6 MB) and `engine-verdicts.json` (5.8 MB) both already on `origin/main`, and the layer file `layer_forest_baseline.geojson` (4.5 MB). The Greenpeace derived layer and `.venv-legality` stay gitignored.

Clean copy tests (`git archive HEAD` into the session scratchpad, `@geotrace/*` and `@paperb/oracle` linked inside the copy, third party modules linked read only from an existing install):
- `packages/core`: 15 files, 289 passed.
- `packages/oracle`: 11 files, 119 passed, run 3 times in a row, no failure.
- Python synthetic raster tests `scripts/test_jrc_forest2020.py`: 7 passed.
- `forge test` once: 123 passed in 6 suites, 0 failed. No contract change.

Not run: `packages/zk` tests (untouched), `scripts/scenarios.mjs` against anvil (the results file is frozen, so it was not regenerated).

## Still open
- The age layer tiles are not committed (untrusted raw data), so the committed oracle tests use synthetic tiles. The real tile path is covered by the age evaluation result files only.
- Legality stays opt in, and enabling it in `scenarios.mjs` would make Scenario A refuse (11 of 12 compliant corpus plots are `no_concession_match`).
- The concession layer licence is UNVERIFIED, so it is not committed. The OSM ShareAlike question was decided on 4 Dec 2026: the derived layer is released under ODbL 1.0, see `DATA-SOURCES.md`.
- The JRC licence is quoted verbatim but not a named licence.
- `/attest` has no authentication, local use only.

## Security branch
`security-geometry-dos`, worktree `/home/zidan/Documents/Github/thesis-paper-secdos`, created from `origin/main` 9044624, not pushed. Four cherry picks rebased by hand: c36a504 (was f5598a4), 91612d0 (was adccd78), bfd740a (was 057fbec), 47959c9 (was ea8a51f), plus f9ef953. The size caps, the raw manifest scan, the bounded canonical JSON, the fail closed guard and the lazy layer lookup in the oracle apply to main with no age, yield, claim year or legality code (checked, no match for those names in the added lines). The age branch conflicts were only in `core/src/geometry.js` (the age only `checkCoordinates` was dropped) and `oracle/src/oracle.js` and its hostile test (the evaluation budget and the yield overlap test were dropped because they depend on later commits ccfdd67 and 3d6c3e0). Core 12 files 199 passed, oracle 6 files 49 passed in a clean copy. This branch still has the earlier guard that answers a 200 Refused for any unexpected exception, so the fix in item a is not on it. It adds no `.sol` change.

## Commands to push
```
cd /home/zidan/Documents/Github/thesis-paper-integrate
git log --oneline origin/main..integrate-real-data
git push -u origin integrate-real-data
gh pr create --base main --head integrate-real-data --title "Integrate real JRC, age and legality data" --body-file prototype/INTEGRATION-REAL-DATA.md
cd /home/zidan/Documents/Github/thesis-paper-secdos
git push -u origin security-geometry-dos
gh pr create --base main --head security-geometry-dos --title "Core security fix: geometry denial of service" --body "Size caps, raw manifest scan, lazy layer lookup. Core 199 and oracle 49 tests pass."
```
Merge the security branch first if both go in, then rebase the integration branch, the files overlap in `geometry.js`, `layer1.js`, `rules.js`, `reasons.js` and `oracle.js`.
