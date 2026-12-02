# Hansen GFC-2025-v1.13 update of the loss layer and the ZK loss tree

Branch `hansen-2025` in `/home/zidan/Documents/Github/thesis-paper-hansen`, from origin/main 6d276cc, not pushed. Only the Hansen loss layer and the ZK loss tile tree changed. The circuit, contracts, vk and verifier are untouched. The forest baseline stays the real JRC GFC2020 v4 layer. The frozen benchmark plots (`data/corpus/corpus.geojson`, `results/eval/random-plots.geojson`) are byte identical and were passed in explicitly, never regenerated.

## 0. What changed in the fix round (2 Dec 2026, after REVIEW-HANSEN verdict NOT READY)
- M1: `NOTICE.md`, `DATA-SOURCES.md`, `data/layers/README.md` and `scripts/scenarios.mjs` now describe GFC-2025-v1.13 (loss 2021 to 2025), with the display and citation credit as worded on the re-fetched v1.13 page and the "changes made" statement.
- M2: the loss layer is now bound into the signed ruleset id. New `+LOSS:` segment (see section 4). **This changes the signed ruleset id, so `rulesetVersion` DOES change.** A wallet pinned to the previous id reverts with `WrongRuleset` on `settle` and `settleWithProof` until the ruleset is rotated (timelocked rotation). This is a testnet prototype and no deployment exists. Scripts that pin the wallet use `oracleRulesetId({ layers })`, so they follow the new id with no edit.
- M3: `eval/zk/forge/CheatChain.t.sol` no longer hard codes 2024 (named constant `DATASET_EPOCH = 2025`). The harness was also stale against the current wallet (it still used the v1 cell count registry), so it was ported to the v2 wallet (area class registry, binding public input) and the chain stage was re-run on the new build. See section 5.
- Lows fixed: L1 rollover forge test, L2 DOI status, L3 mutant skip argument, L4 5 ha filter order, L5 tie rule in `zk/SPEC.md` and `build-tree.mjs`, L6 stale labels and the two 5 MB verdict grids removed (counts summary kept), L7 dangling `superseded.by`.

## 1. Data and citation
- Page fetched: https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html ("Global Forest Change 2000-2025", "This update of gross forest cover loss includes new 2025 loss-year and multispectral imagery layers").
- Tiles (untrusted, kept outside the repo in `/home/zidan/Documents/Github/_raw-data/downloads/hansen-gfc-2025-v1.13/`, 639 MB total, HEAD sizes matched downloads):

| File | Bytes | sha256 |
|---|---|---|
| lossyear_10N_100E | 72,209,693 | cf448cb724c852c9e16542858d1fa52736612cd104b0060e1cd2724e9d23d420 |
| lossyear_00N_100E | 85,664,038 | 4a676e1df62215ee7ec22f68d7ff610eac1ffcacbe091dcb398c49748759ca9c |
| treecover2000_10N_100E | 199,956,397 | 48646e738bb4e20bc05a8acb46e2f97b1d372866ea765c94d4bc5e4a49eb733c |
| treecover2000_00N_100E | 281,247,373 | 513e7116a37ae3f8b51b11839625b17519730a8dd7b6df9347f4305cb5821d69 |

- Licence, verbatim from the page above: "This work is licensed under a Creative Commons Attribution 4.0 International License. You are free to copy and redistribute the material in any medium or format, and to transform and build upon the material for any purpose, even commercially. You must give appropriate credit, provide a link to the license, and indicate if changes were made." Only the derived polygon layer is committed, never the raw tiles.
- Required attribution, verbatim: display credit "Source: Hansen/UMD/Google/USGS/NASA". Citation credit: "Hansen, M. C., P. V. Potapov, R. Moore, M. Hancher, S. A. Turubanova, A. Tyukavina, D. Thau, S. V. Stehman, S. J. Goetz, T. R. Loveland, A. Kommareddy, A. Egorov, L. Chini, C. O. Justice, and J. R. G. Townshend. 2013. High-Resolution Global Maps of 21st-Century Forest Cover Change. Science 342 (15 November): 850-53. Data available on-line from: https://glad.earthengine.app/view/global-forest-change."
- Publisher caveat to quote: "The integrated use of version 1.0 2000-2012 data and updated version 1.13 2011-2025 data should be performed with caution." The page also says pixel counts must not be used as definitive area estimates and that the years before 2011 are not reprocessed.
- Bibliographic facts for BibTeX (from the fetched page only): authors and title as in the citation above, Science vol 342, 15 November 2013, pp 850-853. The DOI 10.1126/science.1244693 is the one already in the repo's earlier provenance entry. It does not appear on the Hansen page. It resolves on Crossref (`https://api.crossref.org/works/10.1126/science.1244693`, seen 2 Dec 2026) as Science 342(6160) 850-853, and only that was checked. The dataset version has no DOI on the page. Tile Last-Modified dates are 16 and 19 March 2026.
- Page quirk: the page text says lossyear is "1-20, representing ... 2001-2025". That looks like a typo for 1-25. My build used 21 to 25 and found loss pixels in 2025, consistent with 1-25.
- `data/layers/provenance.json`: new `loss` entry with all DATA CITATION fields, the v1.12 entry kept under `loss_gfc2024_v112_superseded` with a `superseded` block, `layerSet` sha256 and digest updated (layer_loss sha256 `900c5f2f5d15df7de76b00a40e7b1486e31b5204a43782799545455386be098d`, was `7b60ca00...64a9`, new layer set digest `143705fc...d166`).
- Processing command: `python3 -I prototype/scripts/hansen_loss_2025.py <tile dir> layer_loss.geojson results/hansen2025/loss-stats.json`, then `node packages/zk/scripts/build-tree.mjs --epoch 2025`. The script is a local-tile copy of the original `scripts/data/hansen_loss.py` of the geotrace repo with identical parameters (sieve 1.0 ha, mask loss 21..25 and treecover2000 >= 30, drop < 5.0 ha, Douglas-Peucker 0.00018 deg, 1e-5 grid). Peak RSS 0.89 GB.

## 2. Loss layer, old and new (`results/hansen2025/loss-stats.json`, old from provenance.json)
| | v1.12 (2021-2024) | v1.13 (2021-2025) |
|---|---|---|
| features | 13,838 | 17,283 |
| file size | 16.57 MB | 20.89 MB (under the 50 MB cap, committed) |
| total ha | 295,913 | 368,225 |
| 2021 ha | 70,353 | 70,361 |
| 2022 ha | 61,784 | 61,797 |
| 2023 ha | 89,479 | 89,507 |
| 2024 ha | 74,297 | 74,366 |
| 2025 ha | n/a | 72,194 |

Features per year in v1.13: 2021 3,403, 2022 2,986, 2023 3,982, 2024 3,471, 2025 3,441. Years 2021 to 2024 move by under 0.1 percent because v1.13 reprocesses 2011 onward.

## 3. ZK tree and dataset epoch
| | old (epoch 2024) | new (epoch 2025) |
|---|---|---|
| non-empty tiles | 133,883 | 163,984 |
| loss cells | 3,842,842 | 4,781,486 |
| depth | 24 | 24 |
| root R | 0x1762323743d0105333a967d6d5cf9a3a490daf88a616d0f35707c97460a61f5c | 0x0ecf110a1344d47b46e4384f4c55436f1975ec4889cdb5cb734b1134785144ac |
| tiles.bin | 1,606,596 B | 1,967,808 B (sha256 5813ae82...2003) |

Old manifest kept in `results/hansen2025/manifest-v1.12-epoch2024.json`. The new `data/zk/manifest.json` has epoch 2025. The build used 0.34 GB peak RSS and 32 s.

Circuit unchanged, proven by hashes (`results/hansen2025/hashes-before.txt` and `hashes-after.txt`): `zk/fixtures/HonkVerifier.sol` and `contracts/src/zk/HonkVerifier.sol` both e58d56e9...e478d7, `main.nr` d00b28f1...7a54, vk 29321d39...7905 (1,888 bytes), the same before and after. A fresh `bb write_solidity_verifier` also reproduced e58d56e9. Proof size 10,304 bytes and public inputs 160 bytes are unchanged, so the cost run was not repeated.

Fixtures regenerated with the existing witness builder and one `bb prove` at a time, each checked with `bb verify`:
- `proof.hex`, `public_inputs.hex`: the same polygon, salt and binding as the previous fixture (the Prover.toml polygon, 9 vertices, now 449 cells, area class 3), against the new root and epoch 2025. Helper: `packages/zk/scripts/regen-fixture-toml.mjs`.
- `aa_proof.hex`, `aa_public_inputs.hex`: corpus plot compliant-000 (36 cells, class 0, no loss in its window), the same binding as before, salt 0x0a1a5a17.
The Foundry tests in `contracts/test` read epoch and root from the fixture public inputs, but `eval/zk/forge/CheatChain.t.sol` hard coded epoch 2024 and is fixed (section 0). One JS test also did: `packages/zk/test/zk.test.js` expected epoch 2024, now 2025.

## 4. Which signed fields change (oracle binding)
The ruleset id now has a loss segment. `composeRulesetId` (`packages/core/src/rulesetCompose.js`) builds the id in this FIXED order:
1. `+YIELD:` (yield table, sampling caps, claim year, Descals dataset)
2. `+FOREST:` (JRC GFC2020 v4 forest baseline layer descriptor, rule version FOREST-BASELINE-1)
3. `+LOSS:` (new, rule version `LOSS-LAYER-1`, layer id `hansen-gfc-2025-v1.13-riau-loss-2021-2025`, version `GFC-2025-v1.13`, sha256 of the exact `layer_loss.geojson` bytes, feature count, loss year range 2021 to 2025)
4. `+LEGAL:` (concession layer and supportedRegion, only when legality is enabled)
The order is documented in the file header and in `INTEGRATION-REAL-DATA.md`. The loss sha256 is computed by `loadLayers` from the file bytes at load time, not read from `provenance.json` (which records the same value, so the file and the record can be compared). A change of the loss layer id, version, sha256, feature count or year range changes the id, and dropping the segment changes it too. The reviewer showed that `oracleRulesetId` was identical for the v1.12 and v1.13 layers before this change, and a test now covers exactly that case (same ids, different file bytes gives a different ruleset id).
Consequence: **the signed ruleset id changes** (`rulesetVersion` in the `EUDRComplianceVerdict` is the hash of it). A wallet pinned to the previous id reverts with `WrongRuleset` on `settle` and `settleWithProof` until the ruleset is rotated. This is a testnet prototype with no deployment, so nothing needs rotating now. The EIP-712 type string and the domain are unchanged.
`datasetEpoch` (uint64, signed) is operator managed on the vector path and does not bind data. Scripts and tests keep `datasetEpoch` 1 and the ruleset id is what pins the data. On the ZK path the epoch (2025) is tied to the Merkle root by `setEpochRoot(newEpoch, 0x0ecf...44ac)`, once per epoch (`EpochRootAlreadySet`), and the old epoch is marked superseded (`SupersededDatasetEpoch`, one way). The old root 0x1762...1f5c stays registered for the old epoch. The `layerSet.note` in `provenance.json` was corrected to say this (it used to claim that a change of any layer sha256 is a new `datasetEpoch`). The protected area layer is still not bound by any segment, which is a remaining gap.
Rollover test: `contracts/test/PolicyWalletRollover.t.sol` (4 tests) uses the old epoch 2024 fixture (kept in `zk/fixtures/rollover-2024`) and the new one on one wallet. Before the rollover the old proof is accepted, after `enableEpoch(2025)`, `setEpochRoot`, `supersedeEpoch(2024)` the old proof reverts `SupersededDatasetEpoch(2024)`, the old root labelled 2025 reverts `WrongRoot`, and the new proof is accepted.

## 5. Re-runs, separating the two effects
All at the default thresholds (0.1 ha, 5 percent), on the frozen plots. Origin/main is 2024 loss plus JRC baseline. This branch is 2025 loss plus JRC. I reproduced main's numbers myself by running the same `eval/dump-engine.mjs` with the v1.12 layer file temporarily swapped in (`results/hansen2025/engine-verdicts-v112.json`), so the loss effect is isolated from the baseline change. The age layer warning `tiles_dir_not_configured` appeared in both runs and is the same on both sides.

| Set | main (v1.12 + JRC) compliant/review/rejected | branch (v1.13 + JRC) |
|---|---|---|
| corpus 67 | 21 / 18 / 28 | 21 / 18 / 28 |
| random 1,500 | 282 / 405 / 813 | 270 / 390 / 840 |

Corpus: zero verdict flips and zero overlap changes. Random: 31 plots flip because of the 2025 loss alone, and 178 plots change overlap area (176 up, 2 down). Flips: 19 review to rejected, 8 compliant to rejected, 4 compliant to review. No plot moves toward a better verdict.
Why: every one of the 31 flipped plots overlaps new loss polygons. 15 overlap only 2025 loss polygons (for example rand-0269: 1.155 ha, all 2025, rand-0326: 3.401 ha, all 2025). The other 16 also touch 2021 to 2024 loss, and 2025 loss pushes the overlap past a threshold (rand-0071: 0.925 ha of 2024 plus 5.215 ha of 2025). By rule: 16 review plots go from `loss_minor_overlap` to `high_risk_intersection`, 8 compliant plots gain `high_risk_intersection`, 4 compliant gain `loss_minor_overlap`, 3 review plots gain `high_risk_intersection`. The 2 plots with slightly smaller overlap come from the v1.13 reprocessing of 2021 to 2024 and did not change verdict. Per plot detail: `results/hansen2025/flip-ids.json` and `flip-overlap-by-year.json`.
The effect of the loss update alone is therefore 31 flips in 1,500 (2.1 percent), all toward stricter verdicts. Earlier comparisons to the Hansen proxy numbers 71/616/813 mix in the baseline change and are not used here.

ZK versus vector engine (`eval/zk/agree.mjs`, real circuit executed on every fitting plot, outputs in `eval/zk/out/agree*.json`):
| | old | new |
|---|---|---|
| corpus fitting plots | 60 of 67 | 60 of 67 |
| corpus bothNoLoss / bothLoss | 32 / 26 | 32 / 26 |
| corpus vectorLossZkNoLoss (false negatives) / zkLossVectorNoLoss | 2 / 0 | 2 / 0 |
| random fitting plots | 559 of 1,500 | 559 of 1,500 |
| random bothNoLoss / bothLoss | 258 / 290 | 252 / 296 |
| random vectorLossZkNoLoss / zkLossVectorNoLoss | 11 / 0 | 11 / 0 |
| random refused (window-too-large / outside-grid) | 934 / 7 | 934 / 7 |
| circuit equals raster | 60 and 559 of 60 and 559 | 60 and 559 of 60 and 559 |
Total false negatives stay 13. Loss plots among fitting plots are 28 + 301 = 329 before and 28 + 307 = 335 now, so 13 of 335 is 3.9 percent (was 4.0 percent). Fitting counts and area class counts do not depend on loss, so they are unchanged.

Independent Shapely comparison (`eval/rq1_independent.py` with the jrc venv, `results/hansen2025/rq1-2025.json`): corpus engine equals independent on 67 of 67 and both equal the label on 57 of 67. Random: 1,500 of 1,500 agree, confusion Fail 840, Pass 270, Review 390, no grid disagreement, mean absolute overlap difference 0.00016 ha, max 0.0005 ha.

Soundness cheat suite (`eval/zk/soundness.mjs`, S02 uses the rebuilt tree): outcomes identical to before, 66 rows, 49 reject as expected, 10 accept controls, 5 informational rejects, and exactly two accepted cheats, S02 and S47 (on chain they are blocked by `WrongRoot` and `SupersededDatasetEpoch`, measured on the new build in the chain stage below). Per row circuit results were compared with the committed file and no row differs.
On chain stage, re-run on the new build (`eval/zk/run-chain.sh`, local forge only, outputs `eval/zk/out/chain-results.jsonl` and `proof-attacks.jsonl`, 127 forge tests passed in that copy). Findings:
- S02 (rebuilt tree, new root R'): strict wallet reverts `WrongRoot` (gas 9,334). The verifier alone accepts it (`verify=true`), so the root check in the wallet is what stops it.
- S47 (epoch relabelled 0x7cf): strict wallet reverts `SupersededDatasetEpoch` (gas 11,988), verifier alone accepts.
- The harness `CheatChain.t.sol` was written for the v1 wallet (cell count registry) and did not compile against the current contracts. I ported it: plots are registered by area class, and the honest control comes from the committed fixture, which commits to the wallet address (the binding public input), so the control wallet is created at the same address as in `PolicyWalletZk.t.sol` (entry point first, wallet second). With that, the honest proof is ACCEPTED, the same proof replayed on the same escrow reverts `NullifierReplay`, on another wallet or another escrow it reverts `WrongBinding`. This differs from the old v1 result, where the proof was a bearer proof that settled a second escrow and a second wallet. That change comes from the v2 binding, not from the Hansen update.
- The soundness cheat rows have binding 0, so every cheat that passes the root, epoch and class checks reverts `WrongBinding` at the wallet before the verifier runs. The `verifierDirect` column (the verifier alone) is what shows the circuit result for them.
- `chain-results.jsonl` contains each row twice because `test_cheats` runs in both `CheatChain` and the inheriting `ProofAttacks` contract (also true of the old file).
Gas on the new build (forge, `contracts/test/PolicyWalletZk.t.sol`), old from `zk/V2-REPORT.md`: `verifier.verify` 2,712,830 (old 2,712,830), `settleWithProof` direct 2,805,604 (old 2,805,604), HonkVerifier deploy 4,894,863 (old 4,894,863), runtime 24,245 bytes. Identical, as expected because the verifier is byte identical. Real tx gas in `proof-attacks.jsonl`: honest settle 2,784,811 to 2,815,993 depending on the gas limit, smallest call gas that still succeeds 2,773,070, smallest verifier stipend 2,703,490.
NOT re-run: `eval/zk/anvil-gas.sh` (`out/anvil-gas.txt`, `out/anvil-eip170.json`). The script targets the v1 wallet (4 public inputs), and the v2 proof commits to the wallet address, so a real anvil transaction run needs a fresh proof for the anvil wallet address. The old files are kept as history with `out/anvil-gas.NOTE.txt` stating this. The `anvil-gas.txt` numbers (verify 24,244 bytes, settle 2,847,325) are v1 numbers and must not be used for the current build.

Not re-run: the mutant suite and the cost run. Reasons. The circuit source, the vk and `HonkVerifier.sol` are byte identical to origin/main. The mutant suite runs the cheat witnesses of `eval/zk/cheats.mjs`, which are built from real tiles, so the circuit alone does not strictly fix the outcome. Two checkable facts do: all 16 of 16 window tiles (230..233, 21..24) used by the fixed cheat witnesses are bit identical in the old and new `tiles.bin` (and 16 of 16 for window 772,176), and the soundness rows on the same cheats are identical. The cost run depends only on constraint count and proof size, which are unchanged.

Corpus labels: they were constructed from the layers by the rules and thresholds (see REPORT.md, "labels come from construction"). The committed `corpus.geojson` is frozen, none of the 67 verdicts changed, so labels were not regenerated and the corpus numbers are plumbing only. Nothing here measures accuracy against real deforestation. The 2025 layer is also not validated against field data.

## 6. Tests (clean copy of the HEAD of the branch, fix round)
Copy made with `git archive HEAD prototype`, node_modules copied in, and `import.meta.resolve` checked: `@paperb/oracle`, `@geotrace/core` and `@geotrace/zk` all resolve inside the copy.
- core vitest: 298 passed of 298 (15 files, was 289, +9 for the LOSS segment). oracle vitest: 124 passed of 124 (11 files, was 119, +5). zk vitest: 23 passed of 23 (3 files). On the first oracle run in the copy 4 tests (corpus, hostile-geometry, legality loadLayers, server) timed out while the machine was swapping, and all 124 passed when re-run alone, so those four are load time outs, not failures.
- `forge test` in `contracts/`: 127 passed, 0 failed (123 before plus the 4 rollover tests). The eval chain stage (`eval/zk/run-chain.sh`) ran 127 tests as well.
- `nargo` not needed: `main.nr` and `geometry.nr` are the same git blobs as on origin/main, `HonkVerifier.sol` (contracts and zk/fixtures) too, and the vk is not tracked in git, its sha256 29321d39...7905 equals `results/hansen2025/hashes-before.txt` and the file on disk. The earlier nargo result (81 passed) still holds.
- Benchmark plots: `git diff origin/main` on `corpus.geojson`, `random-plots.geojson` and `engine-check.json` is empty.
- `git status` clean, no tif, zip, shp or node_modules tracked, 8 tracked symlinks as on origin/main. Files over 2 MB: the layers (`layer_loss.geojson` 20.9 MB, `layer_forest_baseline.geojson` 4.5 MB) and `results/eval/engine-verdicts.json` (5.8 MB, already on origin/main, now labelled stale).
- Heavy jobs ran one at a time with `nice -n 10` and timeouts. Available memory was between 1.4 and 3 GB during the runs, below the 2 GB target at times because other panes use the machine.

## 7. Paper and doc numbers that change
Source files in the repo. The paper `paper/main.tex` was not touched.
| Quantity | Old | New | Source |
|---|---|---|---|
| loss features | 13,838 | 17,283 | `data/layers/provenance.json`, `results/hansen2025/loss-stats.json` |
| loss area ha | 295,913 | 368,225 | same |
| loss years | 2021 to 2024 | 2021 to 2025 | same |
| layer_loss.geojson size | 16.57 MB | 20.89 MB | same |
| ZK non-empty tiles | 133,883 | 163,984 | `data/zk/manifest.json` |
| ZK loss cells | 3,842,842 | 4,781,486 | same |
| dataset epoch (ZK manifest) | 2024 | 2025 | same |
| root R | 0x1762...1f5c | 0x0ecf...44ac | same |
| mirror tile download | 1,606,596 B | 1,967,808 B | `data/zk/tiles.bin`, `zk/tile-privacy-v2.json` |
| random verdicts (c/r/x) on main basis | 282/405/813 | 270/390/840 | `results/hansen2025/engine-verdicts-*.json` |
| corpus verdicts | 21/18/28 | 21/18/28 (unchanged) | same |
| random bothNoLoss / bothLoss | 258 / 290 | 252 / 296 | `eval/zk/out/agree.json` |
| loss plots among fitting plots | 329 | 335 | computed 28 + 307 |
| false negative rate | 13 of 329 = 4.0% | 13 of 335 = 3.9% | computed from agree.json |
| fixtures proof and public inputs | root 0x1762, epoch 2024 | root 0x0ecf, epoch 2025 | `zk/fixtures/*.hex` |
Unchanged and safe to keep in the paper: circuit size, gas, proof size 10,304 B, 160 B public inputs, 66 row cheat suite and its 52 of 54 rejected count, mutant counts, 559 and 60 fitting plots, area class bounds, the unlinkability results.
Stale text and how it is handled now. Labelled in place as measured on the earlier epoch or the v1.12 layer: `zk/REPORT.md`, `packages/zk/REPORT.md`, `zk/TILE-PRIVACY.md` (banner at the top), `zk/tile-privacy-v2.json`, `results/latency.json`, `results/eval/jrc/compare.json`, `results/eval/engine-verdicts.json` (a `staleNote` key at the top), `paper/REPORT-paper.md` rows for 258+290 and 13 of 329, and the history sentences in `JRC-REPORT.md` and `../REPORT.md`. The 5 MB verdict grids `results/hansen2025/engine-verdicts-2025.json` and `engine-verdicts-v112.json` were removed from git (nothing reads them), `engine-verdicts-summary.json` keeps the counts and the regeneration command. Still stale and NOT regenerated: `eval/REPORT.md` tables, `data/zk/crosscheck.json` and `data/zk/compare-vector-vs-raster.json` (v1 era files), the tile privacy anonymity numbers (133,883 tiles) and `eval/zk/out/anvil-gas.txt`.
For the final paper pass (`paper/main.tex` was not edited): line 107 and line 250 say "Hansen proxy" or a Hansen-derived proxy, line 183 has the agree counts (random 258/290 is now 252/296, tile and corpus counts), and line 243 says "13 sub-cell false negatives (4.0 percent of 329 loss plots)", which is now 13 of 335 = 3.9 percent. Also check any mention of 133,883 tiles, epoch 2024 and the number of loss features.

## 8. Not done
- Tile privacy measurement (`measure-tile-privacy.mjs`) not re-run, so the anonymity set numbers in `zk/TILE-PRIVACY.md` are stale (labelled).
- The latency and gas measurement scripts and `results/latency.json` were not regenerated (labelled). `scripts/scenarios.mjs` was not re-run end to end here (its pins follow `oracleRulesetId`, covered by the oracle tests).
- Mutants and the cost run were skipped for the reasons in section 5.
- `eval/zk/anvil-gas.sh` and `out/anvil-eip170.json`, `out/anvil-gas.txt` NOT re-run (section 5).
- No on-chain deployment, no epoch registration on any real wallet, no ruleset rotation.
- The protected area layer is still not bound into the ruleset id.
- The Hansen 2013 DOI was checked on Crossref only (not on the Science page).

## Commits (on `hansen-2025`)
See `git log origin/main..hansen-2025`.
