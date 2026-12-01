# Paper B Report: Number-to-Source Map and Audit Resolution

## Build and Verification Summary

- Target file: `paper/main.tex` (IEEEtran conference format)
- Page count: Exactly 6 pages (`Output written on main.pdf (6 pages, 289627 bytes)`)
- Toolchain: `pdflatex`, `bibtex`, `pdflatex`, `pdflatex` (0 undefined references, 0 warnings, 0 Overfull hboxes)
- Prose lint: 0 semicolons, 0 em dashes, 0 en dashes, 0 dash punctuation
- Citations: All cited keys have `status = {VERIFIED}` in `paper/refs-B.bib`
- Audit `audit-B2.md` status: H2, H3, M1 to M13, and L1 to L8 addressed (H1 title left as requested for separate decision)

## Number-to-Source Table

| Value in `main.tex` | Context in Paper | Source File | JSON Key / Section |
| :--- | :--- | :--- | :--- |
| 67 plots | Synthetic test corpus total | `prototype/results/eval/rq1.json` | `A_corpus_default` |
| 1,500 plots | Random evaluation dataset | `prototype/results/eval/rq1.json` | `B_random_default` |
| 45,000 evaluations | 30 threshold pairs x 1,500 plots, 0 disagreements | `prototype/results/eval/rq1.json` | `C_sensitivity`, `grid_disagreements_engine_vs_independent` |
| 0.00016 / 0.000499 ha | Mean and max absolute overlap difference | `prototype/results/eval/rq1.json` | `B_random_default` |
| 60 / 67 (89.6%), 7 refused | Corpus fitting ZK window (4 zero-area, 2 outside-grid, 1 window) | `prototype/eval/zk/out/agree.json` | `corpus.comparable`, `corpus.refusedBy` |
| 58 agree, 2 false neg (0.0244, 0.0332 ha) | Corpus ZK vs. vector disagreements | `prototype/eval/zk/out/agree.json` | `corpus.bothNoLoss`, `corpus.bothLoss`, `corpus.disagreements` |
| 98 / 1,500 (6.5%), 1,402 refused (93.5%) | Random plots fitting ZK window (1,128 window, 267 >8v, 7 outside) | `prototype/eval/zk/out/agree.json` | `random.comparable`, `random.refusedBy` |
| 96 agree, 2 false neg (0.0607, 0.0406 ha) | Random ZK vs. vector disagreements | `prototype/eval/zk/out/agree.json` | `random.bothNoLoss`, `random.bothLoss`, `random.disagreements` |
| 4 of 71 (5.6%) | Combined sub-cell false negative rate on loss plots | `prototype/eval/zk/out/agree.json` | `(2+2) / (28+43)` |
| 60/60, 98/98 | Circuit execution equals raster semantics | `prototype/eval/zk/out/agree.json` | `corpus.circuitEqualsRaster`, `random.circuitEqualsRaster` |
| 0.0772 ha, 1/4000 deg (~28 m) | Hansen raster cell size | `prototype/packages/zk/REPORT.md` | Section Done |
| 133,883 tiles, 3,842,842 cells | Riau loss rasterisation | `prototype/packages/zk/REPORT.md` | Section Done |
| 87,202 / 112,570 / 141,939 / 147,944 gas | 7-run Anvil receipt medians (direct, MockEP, EP deposit, EP wallet) | `prototype/results/eval/feasibility.json` | `receiptsGasUsed` |
| 87,789 gas | Oracle direct settlement in-function `gasleft()` delta (`test_gas_settleDirect`) | `prototype/zk/REPORT.md` | Section 4 table (L113) |
| 4,500 net (25,500 with intrinsic) | Isolated ECDSA signature verification | `prototype/REPORT.md` | Gas table |
| 55M gas | Median all-layer native EVM lower-bound estimate | `prototype/results/onchain-gas-estimate.json` | `NaivePolygonGas.t.sol` |
| 0.55 ms / 95.51 ms / 48.76 ms | GIS 1 plot, 100 plots, HTTP 50 plots median | `prototype/results/latency.json` | `gisByPolygonCount`, `roundTripByPolygonCount` |
| 59 tests | Hardened `nargo test` suite | `prototype/zk/CIRCUIT-REPORT.md` | Section Hardening update |
| 91,811 opcodes / 144,499 gates (`log_n=18`) | Hardened circuit size | `prototype/zk/CIRCUIT-REPORT.md` | Section Hardening update |
| 438 to 470 ms / 1.40 to 1.57 s / 290 to 301 MB | Execute, prove time, peak RSS (5 polygons, <12% spread) | `prototype/eval/zk/out/cost.json` | `results` |
| 7 to 9 ms | Off-chain `bb verify` time | `prototype/eval/zk/out/cost.json` | `results[*].verifyMs` |
| 9,536 / 160 / 1,888 bytes | Proof, 5-field public inputs, vk sizes | `prototype/eval/zk/out/cost.json` | `results[*].proofBytes`, `piBytes`, `vkBytes` |
| 116 tests | Foundry contract tests (49 PolicyWallet, 21 PolicyWalletZk) | `prototype/zk/CHAIN-REPORT.md` | Section Hardening and calldata gas fix |
| 25,174 / 24,244 bytes (332 under 24,576) | `HonkVerifier` runtime size (`runs=200` vs. `runs=1`) | `prototype/zk/CHAIN-REPORT.md` | Measurements |
| 6,108 bytes | `ZKTranscriptLib` runtime size | `prototype/zk/CHAIN-REPORT.md` | Measurements |
| 2,588,982 / 2,681,457 gas | Calldata `verifier.verify` and direct `settleWithProof` (`gasleft()`) | `prototype/zk/CHAIN-REPORT.md` | Section Hardening and calldata gas fix |
| 2,847,325 gas | Direct `settleWithProof` receipt `gasUsed` on fresh Anvil | `prototype/eval/zk/out/anvil-gas.txt` | `good-proof` |
| 2,750,644 / 2,928,904 gas (10,692 calldata) | Real EntryPoint v0.7.0 inner and estimated tx gas | `prototype/zk/CHAIN-REPORT.md` | Section Hardening and calldata gas fix |
| 30.5x / 32.7x / 20.6x / 19.8x | ZK vs. oracle gas ratios | `prototype/zk/REPORT.md`, `anvil-gas.txt` | `2,681,457/87,789`, `2,847,325/87,202`, `2,928,904/141,939`, `2,928,904/147,944` |
| 107,734 gas, 10 ms | Scenario A Anvil settlement and signing | `prototype/results/scenarios-anvil.json` | `scenarios` |
| 25 / 25 mutants | Contract mutants killed | `prototype/results/eval/mutation.json` | Array of 25 rows |
| 30 manifests (14, 3, 5, 3, 5) | Adversarial manifest campaign | `prototype/results/eval/adversarial.json` | `summary` |
| 44 / 46 cheats rejected (`S21` rejected) | Hardened ZK cheating-prover evaluation | `prototype/eval/zk/out/soundness.json` | 46 genuine cheats (`S02`, `S47` accepted by circuit) |
| 13 / 22 mutants (14 with `S44`, 8 survive) | Hardened circuit mutation testing | `prototype/eval/zk/out/mutants.json` | `caughtByTests`, `exploitsAccepted` |
| 376 flips, pos 9408 to 9535, 29.53M gas | Tail-byte gas griefing on hardened 9,536-byte proof | `prototype/eval/zk/out/proof-attacks.jsonl`, `anvil-gas.txt` | `flip-summary`, `bad-last-byte` at 30M |
