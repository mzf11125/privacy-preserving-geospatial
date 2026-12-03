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
