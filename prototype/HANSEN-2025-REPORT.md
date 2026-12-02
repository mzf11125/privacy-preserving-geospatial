# Hansen GFC-2025-v1.13 update of the loss layer and the ZK loss tree

Branch `hansen-2025` in `/home/zidan/Documents/Github/thesis-paper-hansen`, from origin/main 6d276cc, not pushed. Only the Hansen loss layer and the ZK loss tile tree changed. The circuit, contracts, vk and verifier are untouched. The forest baseline stays the real JRC GFC2020 v4 layer. The frozen benchmark plots (`data/corpus/corpus.geojson`, `results/eval/random-plots.geojson`) are byte identical and were passed in explicitly, never regenerated.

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
- Bibliographic facts for BibTeX (from the fetched page only): authors and title as in the citation above, Science vol 342, 15 November 2013, pp 850-853. The DOI 10.1126/science.1244693 is the one already in the repo's earlier provenance entry. It does not appear on the page I fetched, so treat it as UNVERIFIED until a later agent checks the journal page. The dataset version has no DOI on the page. Tile Last-Modified dates are 16 and 19 March 2026.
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
No Foundry test hard codes a root or epoch (they read epoch and root from the fixture public inputs), so no Solidity test needed editing. One JS test did: `packages/zk/test/zk.test.js` expected epoch 2024, now 2025.

## 4. Which signed fields change (oracle binding)
The ruleset id has no loss segment. `composeRulesetId` builds yield, then `+FOREST:`, then `+LEGAL:` only. So `rulesetVersion` (the ruleset id) does NOT change with this update, and neither do the EIP-712 type string or the domain.
The loss vintage is bound only through:
1. `datasetEpoch` (uint64 in the signed `EUDRComplianceVerdict`). The oracle is created with `datasetEpoch`. Scripts and tests use 1. The ZK manifest epoch is 2025. For production a new epoch value must be allocated and the oracle restarted with it.
2. On the wallet, `setEpochRoot(newEpoch, 0x0ecf...44ac)`, once per epoch (`EpochRootAlreadySet`), and the old epoch must be marked superseded (epochs are one way, `SupersededDatasetEpoch`). The old root 0x1762...1f5c stays registered for the old epoch.
3. `layerSet.digestSha256` in provenance.json (new value above), which is documentation, not signed.
Design gap to flag for the paper: because the loss layer has no ruleset segment, a change of loss vintage on the oracle path is detectable on chain only through the epoch number. Adding a `+LOSS:` segment would be a core change and was out of scope.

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

Soundness cheat suite (`eval/zk/soundness.mjs`, S02 uses the rebuilt tree): outcomes identical to before, 66 rows, 49 reject as expected, 10 accept controls, 5 informational rejects, and exactly two accepted cheats, S02 and S47 (both blocked on chain by `WrongRoot` and `SupersededDatasetEpoch`). Per row circuit results were compared with the committed file and no row differs.
Not re-run: the mutant suite (circuit unchanged, so mutant outcomes cannot change) and the cost run (circuit and proof size unchanged).

Corpus labels: they were constructed from the layers by the rules and thresholds (see REPORT.md, "labels come from construction"). The committed `corpus.geojson` is frozen, none of the 67 verdicts changed, so labels were not regenerated and the corpus numbers are plumbing only. Nothing here measures accuracy against real deforestation. The 2025 layer is also not validated against field data.

## 6. Tests (clean clone of the branch HEAD for the JS suites)
- core vitest: 289 passed of 289 (15 files). oracle vitest: 119 passed of 119 (11 files). zk vitest: 23 passed of 23 (3 files).
- `forge test` in `contracts/`: 123 passed, 0 failed (run once in the worktree, which includes the ZK tests against the new fixtures and real verifier).
- `nargo test --test-threads 2`: 81 passed.
- Heavy jobs ran one at a time with `nice -n 10`, timeouts, and a wait for at least 2.5 GB available memory. Peak RSS of my jobs stayed under 1.6 GB (bb prove) and under 0.9 GB elsewhere.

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
Stale text elsewhere that still quotes old values and was not edited (it is history or other agents' files): `zk/REPORT.md` line 29 (133,883, epoch 2024), `packages/zk/REPORT.md` line 7, `zk/TILE-PRIVACY.md` line 20 and 28 and `zk/tile-privacy-v2.json` (tile counts and sizes, the measured tile privacy numbers were not re-measured), `results/latency.json` and `results/eval/jrc/compare.json` (`post2020Loss` 13838), `REPORT.md` line 65, `eval/REPORT.md`. The paper text in this worktree (`paper/main.tex` line 250) still says "Hansen proxy", and line 107 says the prototype uses a Hansen-derived proxy baseline, which is already outdated since the JRC merge. The loss description should now say Hansen GFC 2000 to 2025 v1.13 with loss years 2021 to 2025.

## 8. Not done
- Tile privacy measurement (`measure-tile-privacy.mjs`) not re-run, so the anonymity set numbers in `zk/TILE-PRIVACY.md` are stale.
- The latency and gas measurement scripts and `results/latency.json` were not regenerated.
- Mutants and the cost run were skipped for the reason given above.
- No on-chain deployment, no epoch registration on any real wallet.
- The DOI of the Science article is unverified from a fetched journal page.

## Commits (on `hansen-2025`)
See `git log 6d276cc..hansen-2025`.
