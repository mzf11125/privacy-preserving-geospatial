# Paper B report (ZK v2 update)

Build: copy of `paper/` in a temp dir, `pdflatex, bibtex, pdflatex, pdflatex`. Result: 6 pages, 0 undefined references, 0 Overfull boxes. Prose has no em dashes, dash punctuation or semicolons (the only dashes in the PDF are IEEEtran template and bibliography ranges). Negated mentions of Sepolia and EAS remain as before.

## Number to source map (v2)
| Value in `main.tex` | Source |
|---|---|
| Window 32x32 cells (4x4 tiles), 16 vertices, bounds 1,80,176,312,1025, order C,R,epoch,areaClass,binding | `prototype/zk/spatial_noloss/src/main.nr` |
| Corpus 60/67 (4 zero-area, 2 outside, 1 window), 32 bothNoLoss, 26 bothLoss, 2 FN, 60/60 | `eval/zk/out/agree.json` corpus |
| Random 559/1,500 (37.3%), 941 refused (934 window, 7 outside), 258+290 agree (epoch 2024 layer, now 252+296 on GFC-2025-v1.13), 11 FN (0.0010 to 0.0607 ha), 559/559 | `agree.json` random |
| 13 FN of 329 loss plots (28 corpus + 301 random) = 4.0% on the epoch 2024 layer, STALE. On GFC-2025-v1.13 it is 13 of 335 (28 corpus + 307 random) = 3.9% (earlier 4 of 71 = 5.6%) | computed: (26+2)+(296+11)=335 |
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

## LOSS DEPENDENT NUMBERS TO REFRESH
All numbers below depend on the Hansen loss layer (`GFC-2024-v1.12`, 2021 to 2024) or the ZK tile tree and were kept unchanged pending `hansen-2025` merge:
- Loss vintage string: `GFC-2024-v1.12` (2021 to 2024) in Abstract, Section III.C.2, Fig. 1 caption, and Section VII
- Corpus ZK fit and agreement: 60 of 67 fit (89.6 percent), 7 refused (4 zero-area, 2 outside, 1 overflow), 58 agree, 2 sub-cell false negatives, 60/60 raster match
- Random ZK fit and agreement: 559 of 1,500 fit (37.3 percent), 941 refused (62.7 percent: 934 overflow, 7 outside), 548 agree, 11 sub-cell false negatives (0.0010 to 0.0607 ha overlap), 559/559 raster match
- Combined ZK false negatives: 13 of 329 loss plots (4.0 percent)
- ZK area class fit: class bounds `1, 80, 176, 312, 1025` fitted to the 559 random plots, 60 corpus plots (16 to 64 cells) in class 0
- ZK circuit cost and prover metrics: 635,002 ACIR opcodes, 976,932 UltraHonk gates, 2.53 to 2.85 s execute, 7.30 to 7.73 s prove, 1.56 to 1.58 GB RSS, 8 to 9 ms verify, 10,304 B proof, 24,245 B `HonkVerifier`, 2,712,830 verify gas, 2,805,604 `settleWithProof` forge delta gas (32.0x oracle), 2,875,667 EntryPoint forge delta gas, 3,066,335 estimated tx gas (21.6x / 20.7x)
- ZK soundness, mutants, and tail-byte griefing: 52 of 54 genuine cheats rejected (`S02`, `S47` blocked on-chain), 21 of 30 mutants killed, 160 tail-byte flips (last 128 burn 5M gas)
- Tile fetch metrics: 64 valid corpus windows, 12,512 B direct, 3,908 B chunk median, decoy `k = 8` or `16`
- Spatial rejected counts on fixed benchmark: 28 of 67 corpus rejected, 813 of 1,500 random rejected (and combined legality counts if `layer_loss` changes)
- Unchanged Shapely vs Node.js overlap diff: mean 0.000158 ha, max 0.000499 ha

### Additions to the refresh list (paper-real-fix1, F3). Line numbers refer to `paper/main.tex` after this fix
JRC baseline plus loss layer, source `prototype/results/eval/jrc/compare.json` and `rq1.jrc-original-sets.json`:
- L180: random compliant 71 to 282 and review 616 to 405, 813 rejected; corpus compliant 25 to 21, review 14 to 18, 28 rejected, 57 of 67 (proxy 67 of 67); 20 of 1,500 and 0 of 67 layer-compliant despite a 10 m pixel; 0.84 and 2.46 percent drop shares.
- L180: mean 0.000158 ha and max 0.000499 ha overlap diff (random set only, `B_random_default.loss_overlap_abs_diff_ha`). L249 repeats 20 of 1,500. L106 holds the 2,646 JRC features (baseline, not loss).
- L182, L30, L242, L243, L256: 329 loss plots, 13 misses (4.0 percent), 89.6 and 37.3 percent fit, 62.7 percent refused.
Age and cap, source `age-eval.json`, `yield-corpus.json` (depend on the loss limb through combined verdicts):
- L184: 22 of 34 and 283 of 454 rated (these depend on the Descals layer, not loss); cap counts 45 flagged and 8 signable at 0.5 and 1.0 times, 63 flagged, 18 over cap and 2 signable at 1.01 and 2.0 times (spatial compliance gates which plots are signable).
Legality and combined verdicts, source `legality-corpus.json`, `riau-profile.json`:
- L184: 288 of 1,500 outside region, 59 Fail, 122 match, 839 rejected, 655 review, 6 compliant, corpus 29, 36, 2. L172: 11 of 12 compliant corpus plots lack a concession match. L103 and L249: 74 percent unknown status (Greenpeace, not loss).
Scenario A (refreshed in part 2 from `prototype/results/scenarios-anvil.json`): plots `compliant-001` and `-002`, 108,013 gas, 30 ms. These depend on the loss layer through the spatial verdict, recheck the plot ids and gas after the hansen-2025 merge.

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
