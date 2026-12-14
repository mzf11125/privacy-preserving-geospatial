# Paper B report (ZK v2 update)

Build: copy of `paper/` in a temp dir, `pdflatex, bibtex, pdflatex, pdflatex`. Result (paper-real-final): 6 pages, 0 undefined references, 0 Overfull boxes, fig-arch 0.85 textwidth (`figure*`), fig-scenarios `\columnwidth`. Prose has no em dashes, dash punctuation or semicolons. Negated mentions of Sepolia and EAS remain as before.

## Number to source map (v2)
| Value in `main.tex` | Source |
|---|---|
| Window 32x32 cells (4x4 tiles), 16 vertices, bounds 1,80,176,312,1025, order C,R,epoch,areaClass,binding | `prototype/zk/spatial_noloss/src/main.nr` |
| Corpus 60/67 (4 zero-area, 2 outside, 1 window), 32 bothNoLoss, 26 bothLoss, 2 FN, 60/60 | `eval/zk/out/agree.json` corpus |
| Random 559/1,500 (37.3%), 941 refused (934 window, 7 outside), 258+290 agree (now 252+296 on GFC-2025-v1.13), 11 FN (0.0010 to 0.0607 ha), 559/559 | `agree.json` random |
| 13 FN of 335 loss plots (28 corpus + 307 random) = 3.9% on GFC-2025-v1.13 (was 13 of 329 = 4.0% on 2024) | computed: (26+2)+(296+11)=335 |
| Class split 130/145/142/142, corpus all class 0 (16 to 64 cells) | `v2-cell-distribution.json`, recomputed with the bounds |
| 635,002 opcodes, 976,932 gates (6.76x of 144,499) | `cost.json` |
| Execute 2.53 to 2.85 s, prove 7.30 to 7.73 s, RSS 1,559,684 to 1,575,600 KB (about 5.2 to 5.4x of 290 to 301 MB), verify 8 to 9 ms, proof 10,304 B, PI 160 B, vk 1,888 B | `cost.json` |
| 81 Noir tests, 23 zk tests (not re-run, unchanged from `V2-INTEGRATION.md`) | `V2-INTEGRATION.md` |
| 123 Foundry (50 PolicyWallet + 27 PolicyWalletZk), 150 core, 32 oracle | clean copy of `git archive HEAD` of this branch, `forge test`, `npx vitest run --root packages/core` and `packages/oracle` (2 Dec 2026) |
| Production cap: 67 plots, flagged 0, 0, 63, 63 at claim/cap 0.5, 1.0, 1.01, 2.0, signable 25, 25, 0, 0, 4 zero-area plots (`invalid_geometry-052, -053, -054, -056`) with cap 0 | `prototype/results/yield-corpus.json` (`summary.byFactor`, rows with `capKg` 0), recounted with a script |
| Cap design: engine geodesic area, 500-plot limit, fail closed list, ruleset id from the yield table, age class untrusted, ZK path excluded | `prototype/YIELD-REPORT.md`, `packages/core/src/yieldCap.js` |
| Verifier 24,245 B (331 under EIP-170), deploy 4,894,863, verify 2,712,830, settleWithProof 2,805,604 (forge gasleft deltas) | re-run `forge test --match-contract PolicyWalletZkTest -vv` |
| 160 tail flips, 0 accepted, 128 burn the 5M cap (10,176 to 10,303) | same forge run (`test_tailByteFlips_onRealWallet`) |
| EntryPoint inner 2,875,667 (forge delta), calldata 11,460 B, est. tx 3,066,335 (ESTIMATE) | `V2-ENTRYPOINT.md`, re-run in `prototype/zk/aa` |
| 32.0x = 2,805,604 / 87,789 (forge delta over forge delta) | computed |
| 21.6x, 20.7x = 3,066,335 / 141,939 and / 147,944 (estimate over receipts, deposit and wallet prefund) | computed, receipts from `results/eval/feasibility.json` |
| 52 of 54 genuine cheats rejected (66 rows: 10 accept controls, 2 honest rows C01 and C04 that must reject, 47 reject, 5 info rejected, 2 accept-circuit S02 and S47) | `soundness.json` |
| 30 mutants: 19 killed by cheats, 2 by nargo test, 9 survive (M04 genuine, M10 and M14 equivalence arguments only, M11 M15 M16 M27 M29 M30 unexplained) | `mutants.json`, `V2-REPORT.md` |
| Unlinkability: 8 of 322 words equal, public inputs equal except C, 36 vs 64 cells same class | `unlink.json` |
| Tile fetch (4x4 window, 64 corpus windows): direct 12,512 B, chunk 3,908 B median, 745 active chunks, k=8 gives 32,768 tiles, k=16 gives 65,536 tiles. Decoy byte figures are not in the paper because they vary with the random decoy draw (the raw file shows k=8 from 7,112 to 40,016 B) | `prototype/zk/tile-privacy-v2.json` (5 seeded runs), `TILE-PRIVACY.md` |
| DP2: 55M/2,805,604 = 19.6x, 55M/87,789 = 626x | computed, 55M is an estimate |

## Claims I could not fully support or that differ from the brief
- The brief says 960 m x 960 m. 32 cells of 1/4000 degree is about 0.89 km, so the paper says about 0.89 km. The 960 m figure assumes 30 m cells.
- `TILE-PRIVACY.md` was regenerated for the 4x4 window from `tile-privacy-v2.json` and the paper uses those numbers. Latency is local hashing only, not network time. The 64 windows are the valid corpus plots, not the 60 comparable ones.
- No v2 ZK receipt gas exists, so no receipt to receipt ratio is reported. 141,939 and 147,944 are receipt medians and the paper labels them so (the repo report label was corrected).
- Soundness count of "genuine cheats" (54) excludes the 10 accept controls and the 2 honest rows C01 and C04 that must reject: 47 reject rows plus 5 info rows plus 2 accept-circuit rows. 52 of the 54 are rejected in-circuit.
- Fig. 1 (`fig-arch.svg`, `.pdf`) updated to 32x32, 16 vertices, areaClass, 10,304 B and 2.81M forge gas. The `.excalidraw` source holds no such text and was not changed.

## Production cap update (Paper B now describes the oracle-side cap)
Changed claims (old to new):
- Abstract, Section III, threats, conclusion: "legality and mass balance are left to the oracle path (spatial only implemented)" and "treating legality and mass balance as architectural targets" became "oracle-only production cap implemented, folded into the verdict, ZK path does not cover production, legality not implemented".
- Mass-balance predicate now says the yield term is meant to be verified, while the prototype's yields are unverified assumptions, the age class is self-declared and untrusted, and there is no agronomic accuracy claim.
- Threat 1 reworded, new threat 11 (cap assumptions), threats count ten to eleven. DP1 mentions the production cap on the oracle path.
- Test counts: Foundry 122 to 123, core 132 to 150, oracle 19 to 32.
- Future work lists only items that are not implemented: legality, cited and field-validated yield table, trusted age class, production check inside ZK or a yield range proof, committing checked deliveries on chain, wiring the `core/massBalance.js` ledger, TEE for the oracle, larger plots in ZK, live deployment (plus PIR and multi-window tiling as before).
- Wording trims to keep 6 pages with the figures at origin/main size (fig-arch 0.85 textwidth, fig-scenarios columnwidth): shorter intro, RQ2, RQ3 and conclusion phrasing, repeated number lists cut from abstract and conclusion (the numbers stay in RQ2). No caveat removed.
Not supported or not run: Noir (81) and `@geotrace/zk` (23) test counts were not re-run. Scripts needing a local chain (`scenarios.mjs`, `anvil-gas.sh`) were not re-run, so the scenario gas numbers are unchanged from before and the oracle now signs under a table-derived ruleset id, which those older measurements predate. The ledger `core/massBalance.js` is separate and not wired, and the paper says so only in future work.

## paper-yield-fix2 (reaudit F1 to F3)

- F1: Section III production cap text and threat (11) now say a wallet pinned to the old bare ruleset id reverts with `WrongRuleset` on `settle` and `settleWithProof` until a timelocked rotation (`PolicyWallet.sol` L246, L291, `YIELD-REPORT.md`), and that the chain cannot tell whether deliveries were checked.
- F2: caveat after Scenario A that the Anvil scenario and oracle gas baselines predate the table derived ruleset id, were not re-run (live chain needed), and the unchanged verification cost is not measured.
- F3: `fig-arch.svg` Layer 3 policy check lines 5 and 6 font reduced (6.2 and 5.9) for clear right margin, exported with `cairosvg fig-arch.svg -o fig-arch.pdf -W 504 -H 270`. Content unchanged.
- Room made by trimming prose (removed duplicate sentences and secondary parentheticals, no caveat or privacy scope text removed). Build: 6 pages, 0 undefined, 0 Overfull.

## Real data integration update (paper-real)

Build: temp copy and in-place `pdflatex, bibtex, pdflatex, pdflatex` (`nice -n 10`). Result: 6 pages (`284,975` bytes), 0 undefined references/citations, 0 Overfull boxes. Figure widths unchanged: `fig-arch.pdf` at `0.85\textwidth` (`figure*`) and `fig-scenarios.pdf` at `\columnwidth` (`figure`). `fig-arch.svg` updated and exported via `cairosvg fig-arch.svg -o fig-arch.pdf -W 504 -H 270`, verified visually with `pdftoppm`.

### Old vs new claims
- Forest baseline: "Hansen-derived proxy baseline (target: JRC GFC2020)" -> real JRC GFC2020 v4 (`10.2905/JRC.3KATEH8`, 2,646 features, aggregated 9x9 to about 83 m with 15 ha minimum blob, coarser than EU 0.5 ha). States measured limits (0.84 percent in blobs under 15 ha, 2.46 percent aggregation loss, 20 of 1,500 random plots and 0 of 67 corpus plots layer-compliant despite raw 10 m forest) and plumbing verdict shifts (random 1,500 compliant 71 to 282, review 616 to 405, rejected 813 unchanged, corpus 67 compliant 25 to 21, review 14 to 18, rejected 28 unchanged, 57 of 67 matching stale proxy labels).
- Age class: "self-declared and untrusted" -> derived from Descals 2024 30 m Landsat planting-year raster (`10.5281/zenodo.13379129`, ends 2021, reported RMSE 2.65 yr overall and 4.89 yr smallholders) at explicit claim year (default 2021, post-2021 replanting invisible), failing closed to Review when unrated (22 of 34 palm corpus plots = 65 percent, 283 of 454 palm random plots = 62 percent). Yield values and sampling thresholds (`0.6`, `0.8`) remain unverified assumptions, with Monzon 2023 and Zhao 2023 cited for curve shape only.
- Legality: "legality is not implemented" -> implemented on the oracle path as an opt-in indicative proxy without legal authority (OSM protected areas ODbL 1.0 Fail at >= 0.999 coverage, Greenpeace Nov 2020 compilation with known status proxy match, Natural Earth 1:10m Indonesia supported region, 74 percent unknown status in Riau, unrated/outside/partial Review). Authoritative registries (BPN, Satu Peta, smallholder zones, KLHK forest estate) are not public and not used. Measured counts: about 19 percent (288 of 1,500) random plots outside supported region, 59 Fail, 122 concession match, combined 839 rejected / 655 review / 6 compliant (corpus 67: 29 rejected / 36 review / 2 compliant).
- Oracle hardening and ruleset id: composed ruleset id (`+YIELD:`, `+FOREST:`, `+LEGAL:`), `WrongRuleset` on pinned earlier ids until timelocked rotation, 5xx (`503`/`500`) on signer/KMS outage, hostile input caps (2,000 positions, 50 rings/parts, depth 16, 500k nodes, 100k char strings, 5 s budget, all ASSUMPTION), 600 seeded fuzz manifests per suite, 2 to 7 ms refusal on 100k-vertex/5k-nesting inputs, 153 ms on 500-plot mixed hostile batch, and honest note on unproven earlier oracle flake (passed 3 clean-copy runs of 119/119 plus 16-core saturation).
- Test counts updated to clean-copy `HEAD`: 123 Foundry, 81 Noir, 289 core JS, 119 oracle, 7 Python JRC, 23 `@geotrace/zk`.
- Future work: removed legality as unimplemented, now lists authoritative registries if public, 0.5 ha forest baseline, Hansen 2025 loss update if not yet merged, trusted age beyond 2021 Landsat, cited yield table, ZK production check, on-chain delivery commitment, mass-balance ledger wiring, TEE, larger ZK plots, PIR, live deployment.

### Citations added to `paper/refs-B.bib`
- `bourgoin2026jrc` (JRC GFC2020 v4 dataset, `10.2905/JRC.3KATEH8`, `status = {VERIFIED}`)
- `descals2024data` (Descals 2024 Zenodo v1.2 dataset, `10.5281/zenodo.13379129`, `status = {VERIFIED}`)
- `naturalearth2022` (Natural Earth 1:10m Admin 0 v5.1.1, `status = {VERIFIED}`)
- `osm2026` (OpenStreetMap contributors, ODbL 1.0, `status = {VERIFIED}`)
- `greenpeace2020` (Greenpeace Indonesia Nov 2020 concessions shapefile, `status = {UNVERIFIED}`)
- `monzon2023` (`10.1016/j.agsy.2023.103689`, Crossref metadata only, numbers unverified, `status = {UNVERIFIED}`)
- `zhao2023` (`10.1016/j.agsy.2023.103714`, Crossref metadata only, numbers unverified, `status = {UNVERIFIED}`)

## GFC-2025-v1.13 refresh (paper-real-final): per number change table
Loss vintage everywhere is now `GFC-2025-v1.13` (loss 2021 to 2025), cited with `hansen2013` (Science paper, DOI on Crossref only) plus new `hansen2025data` (dataset page, CC BY 4.0, fetched 2 Dec 2026, from `prototype/DATA-SOURCES.md` and `HANSEN-2025-REPORT.md` section 1). Line numbers refer to `paper/main.tex` after this pass. Recomputes ran in a temp copy of `git archive HEAD prototype` (scratchpad, `node_modules` copied from `_evals-clean`, Greenpeace layer rebuilt from the local raw shapefile with `pyshp`, sha256 matched `23c96480...d792`, Descals tiles via `GEOTRACE_AGE_TILES_DIR`), all `nice -n 10`, nothing written into the repo.

| Line | Old | New | Source |
|---|---|---|---|
| 30, 93, 106, 256 | Hansen `GFC-2024-v1.12`, loss 2021 to 2024 | `GFC-2025-v1.13`, loss 2021 to 2025 | `HANSEN-2025-REPORT.md` s1, `results/hansen2025/loss-stats.json` |
| 106 | (no counts) | 17,283 features, 368,225 ha, polygons under 5 ha dropped | `loss-stats.json` (`features`, `totalHa`), report s1 |
| 122 | (no tree counts) | epoch 2025: 163,984 non-empty tiles, 4,781,486 loss cells | `data/zk/manifest.json`, report s3 |
| 103 | ruleset id `+YIELD:`, `+FOREST:`, optional `+LEGAL:` | `+YIELD:`, `+FOREST:`, `+LOSS:`, optional `+LEGAL:`, loss hash bound, `WrongRuleset` on pinned old id, vector `datasetEpoch` operator managed, protected area layer unbound | report s4 (`rulesetCompose.js`) |
| 30, 182, 242 | 13 FN of 329 loss plots (4.0 percent) | 13 of 335 (3.9 percent), 28 corpus + 307 random | `eval/zk/out/agree.json` (corpus 32/26/2, random 252/296/11), computed (26+2)+(296+11)=335 |
| 182 | 58 and 548 agree, 60 and 559 fit, 7 and 941 refused, 11 FN | unchanged, rechecked: corpus 58 (32+26), random 548 (252+296), 559, 941 (934+7), 11, circuit equals raster 60 and 559 | `agree.json` |
| 180 | overlap diff mean 0.000158 ha, max 0.000499 ha | mean 0.000162 ha, max 0.000499 ha, 1,500 of 1,500 agree, grid disagreements none | `results/hansen2025/rq1-2025.json` (`results/eval/rq1.json` is still the proxy baseline run and was NOT used) |
| 180 | random 1,500 compliant 282, review 405, rejected 813 (2024 loss plus JRC) | 270, 390, 840 on 2025 loss plus JRC, 31 flips all stricter (19 review to rejected, 8 compliant to rejected, 4 compliant to review), 15 only because of 2025 polygons, corpus 21/18/28 unchanged, 57 of 67 vs labels unchanged | `results/hansen2025/engine-verdicts-summary.json`, `flip-ids.json`, `rq1-2025.json`, report s5. Stated as plumbing, not accuracy |
| 180 | 71/616/813 proxy, 25/14/28 corpus proxy | unchanged (earlier proxy baseline on 2024 loss, labelled as such) | `results/eval/jrc/rq1.hansen-proxy-baseline.json` |
| 184 | combined random 839 rejected, 655 review, 6 compliant | 866, 619, 15 on 2025 loss, legality on. Corpus 29/36/2 unchanged. 288 outside region, 59 Fail, 122 match unchanged | RECOMPUTED here: `node eval/legality-corpus.mjs` (output `legality-corpus.json`, `spatialStatus` random 270/390/840, corpus 21/18/28). The committed `results/legality/legality-corpus.json` is STALE (its `spatialStatus` is the proxy baseline 71/616/813 and 25/14/28, so even the old 839/655/6 was a proxy plus 2024 figure) |
| 184 (re-confirmed) | 866 / 619 / 15 random, 29 / 36 / 2 corpus, 288 outside region, 59 Fail, 122 match, spatial 270 / 390 / 840 | all unchanged after regeneration with the concession layer re-derived (sha256 23c96480...) and the +LOSS ruleset id | `prototype/results/legality/legality-corpus.json` (`sets.random1500`, `sets.corpus67`; rulesetId now carries +FOREST +LOSS +LEGAL). `74 percent unknown status` = 592 of 795 `no data` in `prototype/results/legality/riau-profile.json`, `11 of 12 compliant corpus plots lack a match` = `byCategoryRule` compliant:concession_proxy_match 1 |
| 184 | 22 of 34, 283 of 454 rated, cap 45 flagged / 8 signable, 63 flagged, 18 over cap, 2 signable | unchanged, RECOMPUTED here: `age-eval.json` byte identical, `yield-corpus.json` `summary` identical (rows only gain `protected_area_intersection` tags) | `node eval/age-eval.mjs`, `node eval/yield-corpus.mjs` |
| 161, 172 | Scenario A 108,025 gas, 13 ms (unbacked temp copy figure; earlier committed 108,013 gas, 30 ms) | 108,001 gas, 15 ms in the committed run, range 108,001 to 108,025 gas and 15 to 16 ms over three fresh anvil deployments | `prototype/results/scenarios-anvil.json` (run 1) and `prototype/results/scenarios-anvil-runs.json` (3 runs, variance verified as calldata zero bytes: gas minus calldata cost is 99,941 in all three verification runs) |
| 172, 187 | direct 87,306, mock EntryPoint 112,801, real 142,182 and 148,199 | direct 87,306, mock 112,813, real 142,182 and 148,199 (7 run medians) | RECOMPUTED: `node eval/measure-feasibility.mjs`. Ratios 21.6x and 20.7x unchanged |
| 30, 77, 137 | 123 Foundry, 289 core, 119 oracle, 23 zk (earlier), 81 Noir (earlier) | 127 Foundry, 298 core, 124 oracle, 23 zk now re-run, 81 Noir still earlier | RECOMPUTED in the temp copy: `forge test` 127 passed, `vitest` core 298 of 298, oracle 124 of 124, zk 23 of 23. Foundry split 50 and 27 dropped from text for space |
| 189 | verify 2,712,830, settleWithProof 2,805,604 | unchanged, re-measured on the new build (`PolicyWalletZk.t.sol`), deploy 4,894,863 and 24,245 B also identical | report s5 |
| 177 | cost, mutants, unlinkability, byte flips, EntryPoint gas, tile fetch from the v2 update | labelled as the earlier 2024 epoch, not re-run because circuit, vk, `HonkVerifier` are byte identical (hashes in `results/hansen2025/hashes-*.txt`) | `eval/zk/out/cost.json`, `mutants.json`, `unlink.json`, `tile-privacy-v2.json` (`staleNote`) |
| 194 | tile fetch figures (12,512 B, 3,908 B, 745 chunks) | same numbers, labelled as measured on the 2024 tile set (133,883 tiles), not the 163,984 of 2025 | `zk/tile-privacy-v2.json` |
| 229 | 66 rows, 52 of 54 cheats rejected, S02 and S47 | unchanged, rechecked: 49 reject, 10 accept, 5 info reject, 2 accept-circuit, public input root is the 2025 root `0x0ecf...44ac` | `eval/zk/out/soundness.json` |
| 227 | 30 hostile manifests, 14/3/5/3/5 | unchanged but labelled "earlier proxy-baseline run, not re-run": `eval/adversarial.mjs` cannot complete on the JRC baseline because its clean plot `compliant-000` is Review there (crashes at D05 with undefined verdict). Pre-existing, not caused by the loss update | attempted rerun in temp copy |
| fig-arch | "Hansen loss v1.12 and 8x8 tile tree" | "Hansen v1.13 loss 2021-25, 8x8 tiles", exported with `cairosvg fig-arch.svg -o fig-arch.pdf -W 504 -H 270`, viewed with `pdftoppm` (clear margins) | figure source |
| future work | "Hansen 2025 loss update" | removed (implemented), added "binding the protected area layer into the ruleset id" | report s4 (gap remains) |
| 249 | (none) | threat 9 adds: Hansen layer not field validated, publisher cautions against mixing v1.0 and v1.13 | `HANSEN-2025-REPORT.md` s1 |

Not refreshed: cost.json numbers, mutants, unlinkability, EntryPoint gas and calldata, byte flips, tile fetch (earlier epoch, labelled), Noir test count 81 (not re-run, `main.nr` is the same blob), adversarial 30 manifest counts (harness cannot run on JRC, labelled), `eval/zk/anvil-gas.sh` numbers (v1, not used). The 7 Python JRC tests were not re-run (JRC unaffected). Page budget: about 25 lines of prose trimmed (duplicate caveats kept once, RQ4 flake sentence kept in threat 10 only, signing registry sentence kept in threat 9 only, hostile cap list compacted, the 50 and 27 Foundry split and two derived percentages dropped). No caveat or limit removed. Foundry, core and oracle numbers are from the temp copy of HEAD, which includes merge b15e652.

## paper-real-fix1 (reaudit F2 to F4, F6 to F12, F14, F15)
- F2: yield table stated as invented unverified placeholder, Monzon and Zhao cited as literature to calibrate against only (still in bib as UNVERIFIED).
- F4: abstract privacy sentence restored verbatim from 9044624 (only changed words: none, number free); conclusion and intro sentences were already identical to 9044624 (the old and new conclusion read "not against the registrar or the oracle path", the audit's "plot" was in the old abstract only).
- F6: Noir (81) and `@geotrace/zk` (23) marked as counts from the earlier ZK evaluation, not re-run (no clean copy re-run done in this memory budget); byte flips, EntryPoint, tile fetch dated to the earlier v2 update.
- F7: Scenario A renamed "Compliant plot, legality off" in table, caption and `fig-scenarios.svg` (title "Scenario A: Compliant Plot", subtitle "Spatial check, legality off"); pdf re-exported with `cairosvg fig-scenarios.svg -o fig-scenarios.pdf -W 378 -H 195`, viewed with pdftoppm, `\columnwidth`.
- F8 proviso restored. F9: restored "can only err toward no-loss on sub-cell overlaps" and the 45,000 threshold evaluation sentence. Not restored: rationale that ZK does not cover production, and "ran on synthetic claims" in the conclusion (page budget, threat 11 and the cap text keep it).
- F10: 45 flagged plots stated as unrated, none over cap, 18 over cap at 1.01 and 2.0. F11: proxy matched 67 of 67. F12: Greenpeace bib note rewritten ("No standalone ... (status UNVERIFIED)"). F14: overlap diffs marked random set only. F15: claim year stated as a caller-chosen request option bound into the signed ruleset id, fix pending.
- Page budget: trimmed secondary detail to stay at 6 pages (EIP-170 bib note, 7 refused and 934 overflow breakdown, 98 earlier fit, area class corpus remark, window origin bound, M-id list, 36 and 64 cell remark, 10.4 percent corpus cap share, 60/60 and 559/559, a test timing note, Hostile stack overflow note). Higher in the list, no caveat removed.
- Left for part 2: F1, F5. F13 is a repo provenance fix.

## paper-real-part2 (reaudit F1, F5, F15 and oracle gas knock-on)
Sources: `prototype/EVALS-REFRESH.md`, `results/hostile-geo-timing.txt`, `results/scenarios-anvil.json`, `results/gas-anvil.json`, `results/eval/feasibility.json`, `AGE-REPORT.md` item 4.
- F1: Scenario A now `compliant-001` and `-002`, Compliant under JRC, legality off, 108,013 gas (was 107,734), oracle 30 ms (was 10), 87,306 direct (was 87,202), replay `AttestationReplay`. Earlier first plot is Review under JRC. Figure text unchanged (no plot id or number in it, viewed, still valid). Legality-on effect for these two plots is untested (stated).
- F5: all 21 hostile cases reported (40 ms 100,000 vertices, 1 ms nested array, 2.85 s overlap, 2.09 s disjoint, others at most 94 ms). Overlap earlier recording timed out over 10 s, before the overlap bound. The 500-plot mixed batch figure (was 153 ms, now 42 ms in the file) was dropped from the text for page budget.
- Oracle gas: direct 87,202 to 87,306, mock EntryPoint 112,570 to 112,801, real EntryPoint 141,939 to 142,182 and 147,944 to 148,199 (feasibility.json, 7 runs).
- Ratios: 3,066,335 / 142,182 = 21.566 (21.6x, unchanged), 3,066,335 / 148,199 = 20.691 (20.7x, unchanged), 2,805,604 / 87,789 = 31.96 (32.0x forge delta, unchanged, 87,789 from `test_gas_settleDirect` in `prototype/zk/V2-ENTRYPOINT.md`, NOT re-run, labelled), DP2 55M / 87,306 = 629.97 (630x receipt, unchanged), 55M / 2,805,604 = 19.6 (was written 20x, forge delta). Direct receipt ratio 2,805,604 / 87,306 = 32.1 not shown in paper.
- ZK gas (2,805,604, 3,066,335, 2,712,830, 2,875,667, 11,460 B) not re-measured, labelled earlier.
- F15: claim year sentence now states the window (dataset end year 2021 to current year plus one, outside it Review and unsigned, bound in the ruleset id).
- Page budget: trimmed redundant wording (threat 11 caps list and WrongRuleset repeat, conclusion wording, flake runs detail, "vs 4 of 71 earlier", "Nothing ran on Sepolia" sentence at RQ2, which stays in abstract). No caveat dropped.

## paper-real-fix-final (reaudit-paper-final F1 to F11)
Per number table (old, new, source):
| Claim | Old | New | Source |
|---|---|---|---|
| F1 name of the 1,500 plots | "random plots" | "anchored stress plots": 70 percent loss, 10 percent protected, 20 percent earlier proxy forest baseline layer vertices, Gaussian jitter about 330 m (0.003 deg), side 170 m to 1.7 km, 4 to 9 vertices, seed 20261201. Corpus called constructed. Threat 3 says the fit, refusal, false negative, verdict (270/390/840) and legality shares are not field or smallholder rates. All numbers unchanged. | `prototype/eval/dump-engine.mjs:21-38`, `JRC-REPORT.md:58,101` |
| F2 mock EntryPoint median | 112,813 (5-run) | 112,801 (7-run, same run set as 87,306, 142,182, 148,199). No ratio uses it. | `results/eval/feasibility.json` |
| F3 20 of 1,500 | unlabelled | "measured with the 2024 loss layer" (no 2025 recompute script) | `results/eval/jrc/rawcheck.random.json` |
| F4 81 Noir | bare count in contribution 3 | "81 Noir tests from the earlier ZK evaluation, not re-run" | `V2-INTEGRATION.md` |
| F5 not re-run reason | circuit, key, verifier byte identical | plus 16 of 16 fixture window tiles bit identical and identical soundness rows | `HANSEN-2025-REPORT.md` s5 |
| F6 byte flips | "160 tail bytes" | "389 sampled byte flips (including the last 160)", 128 burn the cap at 10,176 to 10,303 | `eval/zk/out/proof-attacks.jsonl` flip-summary, `prototype/zk/V2-REPORT.md:24` |
| F7 bib status | naturalearth2022 and osm2026 VERIFIED | both PARTIALLY VERIFIED. Natural Earth terms page and OSM copyright and attribution pages were re-fetched and compared verbatim by the independent review (`/home/zidan/Documents/Github/review-data-sources.md` section 1, rows "Natural Earth public domain terms", "optional citation text", "OpenStreetMap ODbL summary", "two requirements", "historical attribution forms"). That review does not check the Natural Earth authors and year (the terms page says crediting authors is unnecessary, they come from `DATA-SOURCES.md`), nor the OSM title and year (descriptive title, 2026-11-10 pull date). The final audit could not fetch the Natural Earth terms page (HTTP 406) and did not re-check it, so it is not re-fetched in the final audit. Nothing about this is in the paper text. | `refs-B.bib`, `review-data-sources.md` |
| F8 data limits | none | Hansen loss is any stand replacing disturbance including plantation clear-felling and rotation, not only deforestation. Descals planting year is a land preparation date. The v1.0 versus v1.13 caution already in threat 9. | `prototype/DATA-SOURCES.md` s1 and s4 usage and limits |
| F9 74 percent | "unknown status 74 percent in Riau" | "74 percent of Riau concession features by count (592 of 795), 59 percent by area" (1,252,462 / 2,112,666 = 0.5928) | `prototype/results/legality/riau-profile.json` `legalStatCount`, `legalStatGeodesicHa` |
| F10 Shapely | "confirms 100 percent vector agreement" | "reimplementation written within this project agrees on 100 percent of vector verdicts", RQ1 same wording, conclusion "cross-checked by an independent reimplementation" | `rq1-2025.json` method |
| F11 JRC licence | not stated | "free of charge, without restriction of use, citation requested, no formal licence named, not CC BY" | `prototype/DATA-SOURCES.md` JRC licence quote |

Page budget (kept 6 pages): dropped secondary numbers that stay in the repo reports: 0.84 and 2.46 percent raster shares, 813 and 28 rejected, 15 only from 2025 polygons, mean overlap diff 0.000162 ha, 12,512 B direct tile fetch, 2,875,667 EntryPoint forge delta, 2.53 to 2.85 s execute, 3 to 8 vertices, 19 and 2 killed split of mutants, hostile geometry timings except the slowest (2.85 s), HTTP 5xx on signer outage sentence, "On comparable plots, ZK matches raster semantics 100 percent", cell size repeat (28 m, 0.0772 ha) in RQ1 and threat 2. Not removed: any caveat or limit.
Not done: no 2025 recompute of the 20 of 1,500 raw check (labelled instead).

## paper-yield-docs (documentation only, no code, value, test or result change)
Per number table (old, new, source):

| Claim | Old | New | Source |
|---|---|---|---|
| Age class boundaries 2, 7, 18 | Monzon and Zhao "not read", boundaries copied unverified | Consistent with a cited age shape (bearing from about 3, peak 8 to 9, maintained to 18, decline from 19), cites zhao2023 | Zhao 2023 accepted manuscript, https://par.nsf.gov/servlets/purl/10488429, quote in `prototype/YIELD-REPORT.md` |
| Yield per class (0, 10, 25, 15) | invented placeholder | unverified assumption, unchanged values | no source |
| National means 2020 | none | 15.3 (smallholders) and 19.7 (large plantations) t FFB per hectare, context only | Zhao 2023 accepted manuscript |
| Attainable yield | none | 30.6 t FFB per hectare, context only, cited in Zhao to Monzon et al. 2021 (not Monzon 2023) | Zhao 2023 accepted manuscript |
| monzon2023 | cited in the text | no longer cited in the text, stays UNVERIFIED in the bib (abstract only), no numeric claim | Semantic Scholar abstract |
| zhao2023 bib status | UNVERIFIED | PARTIALLY VERIFIED (accepted manuscript read for the age shape and the three figures, publisher version not read, Crossref for bibliographic fields) | `paper/refs-B.bib` |
| Build | 6 pages | 6 pages, 0 undefined, 0 Overfull, only line 103 of `main.tex` changed so the privacy sentences and Table II are byte identical to 9044624 | pdflatex, bibtex, pdflatex, pdflatex in a temp copy and in place |
| Tests | 298 core, 124 oracle | 298 core, 124 oracle in a clean copy with links inside the copy | `npm test --workspace` |

## paper-b-5xx (infrastructure failure clause, author block)
Per number table (old, new, source):

| Claim | Old | New | Source |
|---|---|---|---|
| Infrastructure failure | not in the paper | "A signer or KMS outage returns HTTP 503 and an internal fault after acceptance returns 500, logged with message and stack and counted, so an infrastructure failure is never a 200 Refused and stays distinguishable from a compliance refusal." Hostile input still gets a 200 refusal with no signature (unchanged, already in the paper). | `prototype/packages/oracle/src/server.js` lines 13 to 14 and 49 to 52, `oracle.js` attest (OracleInfrastructureError), `oracle/test/server.test.js` signer_unavailable tests, `prototype/INTEGRATION-REAL-DATA.md` row a |
| Author block | Anonymous Authors | name, affiliation and email as supplied by the owner | owner instruction |
| Page budget | 6 pages | 6 pages. Dropped secondary numbers that stay in the repo reports: 45,000 threshold-pair evaluations, max overlap diff 0.000499 ha, 57 of 67 proxy label match, 8 signable and 2 zero cap plots in the cap check, 548 agreeing and 11 false negatives (stress), 635,002 ACIR opcodes, 148,199 gas wallet prefund and its 20.7x ratio, 3,908 B tile median, 122 known-status concession matches, corpus 29/36/2 combined verdicts, 2.85 s slowest hostile geometry, the 70/10/20 anchor split. All limitations kept. | `prototype/INTEGRATION-REAL-DATA.md`, earlier reports |

### paper-b-5xx follow-up (audit restore)
Restored exactly (had been cut, audit caveats): "(measured with the 2024 loss layer)" (F3), "(which included oil palm, rubber, acacia)", "(57 of 67 matching the proxy-built labels, 67 of 67 for the proxy)" (F11), "under one 1/4000 degree cell", and the anchoring clause now reads "anchored near loss, protected, and baseline feature vertices with about 330 m jitter, not field samples" (70/10/20 split stays dropped, "not field samples" and "not field rates" stay).
Newly cut (pure secondary numbers, in repo reports): C01 and C04 test names, "163,984 tiles of 2025", "about 14 km" chunk size, "1.56 to 1.58 GB peak RSS", "15 to 16 ms" signing time, "over three deployments", "170 m to 1.7 km" plot size range, the "(ZK forge delta)" and "(oracle receipt)" glosses in DP2. Earlier cuts stay: 45,000 evaluations, 548 agreeing, 11 false negatives (stress), 122 match, corpus 29/36/2, 8 signable, 2 signable zero cap, 148,199 prefund and 20.7x, calldata gloss, 635,002 opcodes, 3,908 B, 2.85 s.
Build: 6 pages, 0 undefined, no Overfull, exit statuses 0 0 0 0.
- Orchestrator fix on top of 7c62793: DP2 gas ratios regain their basis labels, 19.6x (ZK forge delta) and 630x (oracle receipt), which had been cut for space. Still 6 pages.

## paper-yield-ceiling (4 Dec 2026, owner decision: the production cap is a plausibility ceiling)
Per number table (old, new, source). The earlier entries above that call the yields an invented placeholder describe superseded states.

| Claim | Old | New | Source |
|---|---|---|---|
| Production cap yield per class | immature 0, young 10, prime 25, old 15 t FFB/ha/yr, invented placeholder | immature 0, young, prime and old all 30.6 t FFB per hectare per year, a plausibility ceiling and not a yield estimate | `prototype/packages/core/src/yieldCap.js`, `prototype/YIELD-REPORT.md` |
| Source of 30.6 | context only in the text | cited as "Zhao et al. 2023, quoting Monzon et al. 2021" (the paper cites zhao2023 only, nothing is attributed to Monzon 2023, monzon2023 is not cited in the text) | Zhao 2023 accepted manuscript, https://par.nsf.gov/servlets/purl/10488429 |
| Looseness | not stated | looser than reality for young and old palms, cannot detect a claim inflated below the ceiling | design decision, stated in Section III and threat 11 |
| 15.3 and 19.7 national means | context sentence in Section III | dropped from the paper for the page budget (kept in `YIELD-REPORT.md` as context) | Zhao 2023 accepted manuscript |
| Age class boundaries 2, 7, 18 | consistent with the Zhao age shape | unchanged | Zhao 2023 |
| Future work | "a cited and field-validated yield table" | "a calibrated by age yield table" | owner decision |
| Abstract, conclusion | "built on unverified assumed yields", "production cap" | "a plausibility ceiling from a cited attainable yield, not a yield estimate", "production ceiling" | as above |
| Threat 11 | "Yields, sampling thresholds ... are unverified assumptions" | "The single ceiling is not a by age yield and cannot catch inflation below it, and the sampling thresholds (0.6, 0.8) and hostile caps ... are unverified assumptions" | as above |
| Core test count | 298 | 300 (2 new ceiling tests), oracle 124, zk 23 unchanged, Foundry 127 not re-run (no contract change) | clean copy of `git archive HEAD`, `npx vitest run` in `packages/core`, `oracle`, `zk` |
| Corpus cap run | 45 flagged and 8 signable at 0.5 and 1.0, 63 flagged and 18 over cap and 2 signable at 1.01 and 2.0 | identical counts, only `capKg` of the 18 rated bearing plots changed | `prototype/results/yield-corpus.json`, regenerated |
| Ruleset id | `+YIELD:0x60b38fa6...` | `+YIELD:0x47b8baf7...`, wallets pinned to the old id revert `WrongRuleset` until rotation | `results/legality/legality-corpus.json` |
| zhao2023 bib status | PARTIALLY VERIFIED | stays PARTIALLY VERIFIED, note adds that 30.6 is used as the ceiling | `paper/refs-B.bib` |
| monzon2023 bib status | UNVERIFIED | stays UNVERIFIED, no number attributed | `paper/refs-B.bib` |

Page budget (kept 6 pages): dropped secondary numbers that stay in the repo reports: 59 percent by area (concession unknown status), 20 of 1,500 stress plots (JRC small patches), 368,225 ha (Hansen loss), scan depth 16 and string length 100,000 (hostile caps), and "definition" after "0.5~ha". The 15.3 and 19.7 means are not in the paper text any more. Caveats kept.
Build: `rm main.pdf main.log`, pdflatex, bibtex, pdflatex, pdflatex with `-halt-on-error`, exit statuses 0 0 0 0, fresh PDF, 6 pages, 0 undefined, 0 Overfull, no em dash or semicolon in the added prose. Title and Table II byte identical to 9044624. fig-arch 0.85 textwidth (figure*), fig-scenarios columnwidth.

## paper-yield-permentan (4 Dec 2026, second owner update: class ceilings from Permentan 131/2013 Tabel 3)
Supersedes the flat 30.6 rows of paper-yield-ceiling above. Per number table (old, new, source):

| Claim | Old | New | Source |
|---|---|---|---|
| Cap per class | immature 0, young, prime, old 30.6 (flat) | immature 0, young 28.0, prime 35.0, old 27.0 t FFB/ha/yr, potentials, S1, maximum over the ages in each class | Permentan 131/Permentan/OT.140/12/2013 Tabel 3 (PPKS 2009), `prototype/YIELD-REPORT.md`, `yieldCap.js` |
| Source | Zhao 2023 quoting Monzon 2021 | cited as `permentan131` (new bib entry, status VERIFIED for title, number, date, issuer and the PPKS 2009 credit, reuse terms not stated, PDF not redistributed). Zhao stays cited for the 2020 national means and the age shape | fetched PDF, sha256 6a0860a2...a05a73, 1,476,064 bytes, retrieved 2026-12-04 |
| Text in the paper | "attainable 30.6 ... for every bearing class" | "maximum of the official potential yield table by age (PPKS 2009, best land class) over each age class, 28, 35, and 27 t FFB per hectare per year, zero before bearing. Potentials, not observed yields, far above the 2020 national means, so the cap cannot detect a claim inflated below it" | as above |
| Open discrepancy (reports only, no room in the paper) | none | the table peaks at ages 10 to 12 and declines from 13, Zhao says peak 8 to 9 and held to 18. The prime ceiling 35.0 is above the attainable 30.6 | `YIELD-REPORT.md` |
| Future work | "a calibrated by age yield table" | "an observed by age yield table" | owner decision |
| Ruleset id | `+YIELD:0x47b8baf7...` | `+YIELD:0xa57f5d7e...` (third change, wallets pinned to earlier ids revert `WrongRuleset`, testnet only) | `results/legality/legality-corpus.json` |
| Corpus cap run | 45/45/63/63 flagged, 8/8/2/2 signable, 18 over cap | identical, only `capKg` of the 18 rated plots changed | `results/yield-corpus.json` |
| Test counts | core 300, oracle 124 | core 300, oracle 124, zk 23 | clean copy |
| zhao2023, monzon2023 | PARTIALLY VERIFIED, UNVERIFIED | unchanged | `refs-B.bib` |

Page budget (kept 6 pages, secondary numbers only): dropped the 270, 390, 840 stress counts after the 2025 loss ("stricter" kept), i7-11800H and the 8 to 9 ms verify time, 133,883 tiles and 64 valid windows, the 55M gas native bound, "about 330 m jitter", "transaction" before gas. Caveats kept.
Build: `rm main.pdf main.log`, pdflatex, bibtex, pdflatex, pdflatex with `-halt-on-error`, exit statuses 0 0 0 0, fresh PDF, 6 pages, 0 undefined, 0 Overfull, no em dash or semicolon in added prose, title, Table II and the privacy sentences identical to 9044624, fig-arch 0.85 textwidth, fig-scenarios columnwidth.

## Paper polish pass (post PR #40, `04e78e7`)

Build: `pdflatex, bibtex, pdflatex, pdflatex` and `paper/make-anon.sh build`. Result: both `main.pdf` and `main-anon.pdf` are 6 pages, 0 warnings, 0 overfull boxes, 0 undefined references, 0 bib warnings, and 0 anon grep hits on both tex and pdf.

### Changed numbers (before vs after)

| Item | Old (`04e78e7`) | New | Source |
|---|---|---|---|
| ZK package tests | 23 | 24 | PR #40 `tree.js` fix + empty-tile test (`npm test`) |
| Evaluation Forge tests | not stated | 52 | `(cd prototype/eval && forge test)` |
| Noir tests | 81 (not rerun) | 81 (pass) | PR #40 verification report |
| Corpus ZK agreement (regenerated corpus) | 60/67 fit, 58 agree, 2 FN | 60/67 fit, 56 agree, 4 FN | `prototype/eval/zk/out/agree.json`, `agree-corpus.json`, `agree-random.json` | `node eval/zk/agree.mjs` (both phases, exit 0) |
| Combined ZK false negatives | 13 of 335 (3.9%) | 15 of 335 (4.5%) | Recomputed: (24+4)+(296+11)=335 loss plots, 4+11=15 FN |
| Scenario A gas (Anvil) | 108,001 to 108,025 | 108,001 | `prototype/results/scenarios-anvil.json` |
| Scenario A gas (Sepolia) | not run | 194,017 | `prototype/results/scenarios-sepolia.json` |
| Oracle direct median (Anvil) | 87,306 | 87,294 | `prototype/results/eval/feasibility.json` (7 runs) |
| Oracle MockEntryPoint median (Anvil) | 112,801 | 112,789 | `prototype/results/eval/feasibility.json` (7 runs) |
| Oracle direct median (Sepolia) | not run | 179,702 | `prototype/results/gas-sepolia.json` (5 runs) |
| Oracle MockEntryPoint median (Sepolia) | not run | 205,621 | `prototype/results/gas-sepolia.json` (5 runs) |
| Oracle verify estimate (Sepolia) | not run | 29,941 | `prototype/results/gas-sepolia.json` |
| ZK `settleWithProof` (Sepolia) | not run | 4,403,718 | `prototype/results/zk-sepolia.json` |
| HonkVerifier deploy (Sepolia) | not run | 37,699,622 | `prototype/results/zk-sepolia.json` (7.1x Anvil 5,294,624, cause unconfirmed) |
| PolicyWallet deploy (Sepolia) | not run | 23,299,522 | `prototype/results/zk-sepolia.json` |
| Total Sepolia ETH spent | 0 (not run) | 0.0154 ETH | `prototype/SEPOLIA-REPORT.md` (0.0649 to 0.0495) |
| Hostile 30 manifests | 14/3/5/3/5 (prior) | 14/3/2/7/4 (evasion shift 1,781 m) | `prototype/results/eval/adversarial.json` on regenerated corpus |
