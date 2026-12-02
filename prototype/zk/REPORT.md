# ZK-EVAL report: independent evaluation of the ZK spatial no-loss layer

> STALE NUMBERS (hansen-2025 update, 2 Dec 2026): the numbers below were measured on the epoch 2024 tile tree built from GFC-2024-v1.12 (133,883 tiles, 3,842,842 loss cells, root 0x1762...1f5c, tiles.bin 1,606,596 B). The current build is epoch 2025 from GFC-2025-v1.13 (163,984 tiles, 4,781,486 loss cells, root 0x0ecf...44ac, tiles.bin 1,967,808 B), see HANSEN-2025-REPORT.md. The circuit, proof size and gas are unchanged.

Agent ZK-EVAL (Sonnet), hostile reviewer who did not build the layer. Branch `zk-confidentiality`, nothing pushed. Machine: i7-11800H (16 threads), nargo 1.0.0-beta.21, bb 5.0.0-nightly.20260324, forge and anvil 1.5.1-stable. Circuit, contracts and packages were not edited. All work is under `prototype/eval/zk/` (scripts, `out/` results) plus this file.

Usage limits: I hit no Sonnet limit. I did not use agy. A parallel agy run (`ZK-EVAL-AGY`) wrote and committed its own `REPORT.md` (commit 0013aa0) into the same folder while I was working. I kept it unedited as `REPORT-AGY.md` and replaced `REPORT.md` with this one. Its numbers on soundness, agreement and mutants match mine (it read my `out/` files). It differs from mine on gas, window area, cheat counts and the draft check, see section 11.

Circuit version: all results are for the circuit as committed at HEAD 0013aa0 (my scratch copy matches it byte for byte in main, geometry, merkle and poseidon). While I worked, someone else started editing `spatial_noloss/src/main.nr` and `geometry.nr` in the working tree (uncommitted, about 72 changed lines). I did not touch or test that change. If it adds a simplicity check, F1 and the mutant table need a rerun against it with `node soundness.mjs` and `node mutants.mjs`.

Everything below is measured by the commands in "Reproduce". Anything not measured is marked UNVERIFIED or NOT RUN.

## 1. Ranked findings

| # | Sev | Finding | Evidence |
|---|---|---|---|
| F1 | High | **A self intersecting polygon hides loss cells and the circuit, the verifier and (once registered) the wallet accept it.** Two overlapping rectangles over two loss cells give those cells even crossing parity, so they count as outside. `n_cells` still matches and the proof verifies. The wallet blocks it only because the registrar is trusted to register simple polygons, and the registrar can only check simplicity if it sees the polygon, which defeats the confidentiality goal against that party. | cheat S21: `nargo execute` ok, `bb verify` ok, `verifier.verify` true (2,517,250 gas), permissive wallet ACCEPTED (2,560,825 gas). The authors documented that simplicity is open, but not that it can hide loss. |
| F2 | High (for the paper) | **The on-chain gas figures in CHAIN-REPORT and in the draft are inflated by about 0.65 M gas.** `test_gas_verifyOnly` (3,162,425) and `test_gas_settleWithProof_direct` (3,256,952) read the 9,152 byte proof from contract storage inside the measured window (about 290 cold SLOADs at 2,100 gas each). With calldata the verifier needs 2,516,722 gas and `settleWithProof` 2,585,082 (bisection). A real transaction on a fresh Anvil used 2,776,781 gas. The EntryPoint figure (2,685,807 inner, 2,857,435 tx) is correct, I reproduced it exactly. The storage explanation is my inference from the code, the size of the gap fits it. | `out/proof-attacks.jsonl` kind `min-gas`, `out/anvil-gas.txt`, `zk/aa` test rerun. |
| F3 | Medium | **Gas burn on a bad proof is real, but only for a corrupted tail.** Of 370 single bit flips (all of the first 64 bytes, all of the last 160, every 61st byte between), 0 verified and 128 burned the entire gas given to the verifier. Those are exactly proof positions 9024 to 9151, the last 128 bytes. Other flips cost 0.03 to 0.6 M gas. On Anvil a transaction with a flipped last byte used 2,956,231 of 3,000,000, 4,924,576 of 5 M, 16,514,942 of 16,777,216 and 29,527,942 of 30 M. | `out/proof-attacks.jsonl`, `out/anvil-gas.txt`. Cap recommendation in section 5. |
| F4 | Medium | **Epoch and root are trust anchors the circuit does not constrain.** Edit a tile, rebuild the tree, publish the new root R': circuit and verifier accept (S02), only `WrongRoot` stops it. Relabel an honest proof with epoch 1999 (S47): circuit accepts, only the epoch table stops it. A wallet whose owner installs a bad root accepts both (permissive mode). | S02, S47 in `out/soundness.json`, `out/chain-results.jsonl`. |
| F5 | Medium | **Coverage is small.** Only 60 of 67 corpus plots and 98 of 1,500 random plots (6.5 percent) can be proven at all (window, 8 vertex and grid limits). The draft says the window limits plots to "roughly 4 ha". The 16x16 window is 19.8 ha at 0.0772 ha per cell. A plot fits only if its cell bounding box does not straddle two tile boundaries, so a plot of up to 9 by 9 cells (about 6.3 ha) always fits and larger ones only when aligned. The 4 ha figure is not derived anywhere. | `out/agree.json`. |
| F6 | Medium | **The raster verdict is more permissive than the vector engine.** In 4 plots (2 corpus, 2 random) the engine says loss and the circuit accepts, because the loss overlap (0.0244, 0.0332, 0.0607, 0.0406 ha) is under one cell (0.0772 ha) and contains no cell centre. The reverse never happens. The engine counts any overlap above 0.0001 ha, so on sub cell clearings the ZK path is weaker than the path it complements. | `out/agree.json`. |
| F7 | Low | **12 of 22 circuit mutants survive the 42 `nargo test` cases** (3 of them are caught by my cheats, 9 by nothing). | section 2.3. |
| F8 | Low | **Proofs are bearer proofs.** Not bound to wallet, payee, amount or escrow. The same proof settled a second escrow of the same wallet (new nullifier) and a second wallet that registered the same C. Replay on the same (C, escrow) is blocked. Only the owner or EntryPoint can call, so this needs the proof holder to also control a wallet that registered C. | `out/proof-attacks.jsonl` kind `replay`. |
| F9 | Low | **EIP-170 margin is 332 bytes and the repo has no deployment script for the verifier.** `contracts/script/Deploy.s.sol` deploys only PlotRegistry and AttestationLedger. The per file `runs=1` profile does work (section 6). | section 6. |
| F10 | Info | The hash has no domain separation: leaf `Poseidon2([key, word])` and node `Poseidon2([l, r])` share the two input form. I found no exploit, because the circuit forces the leaf key below 2^24 and the word below 2^64, an internal node would need children in that range. Not tested further. | reasoning only, UNVERIFIED. |

## 2. Soundness

### 2.1 Cheating provers (55 cases, `out/soundness.json`)
Setup: real Riau tile tree (133,883 tiles, epoch 2024, root `0x1762...1f5c`), window tiles (230,21), clean plot K (36 cells, no loss) and lossy plot D (covers loss cells (2,12) and (2,13)). Each case is a Prover.toml run through `nargo execute` on a scratch copy of the circuit (its vk has the same sha256 e94edd28... as the vk the deployed verifier was generated from). Accepted cases were proven with bb and verified. All 55 claimed public inputs were then sent through the real `HonkVerifier` and the wallet.

7 controls (C00 to C06) behave as expected: honest clean plot accepted, reversed vertex order accepted, repeated vertex accepted, lossy plot rejected, whole window plot rejected, and the same polygon proven in the original and in a window shifted by one tile accepted with the same C. S42 and S43 (edge through cell centres, vertex at coordinate 3999) are accept controls and were accepted.

Of the 46 genuine cheats (S01 to S48 minus the two accept controls) the circuit rejected 43 and accepted 3.

| Group | Cases | Result | Where rejected |
|---|---|---|---|
| Loss cell inside polygon, honest tiles (S40 on an edge, S41 on a vertex, plus control C01) | 2 + 1 | REJECT | `main.nr:112` loss assertion |
| Edit tile word, true path (S01, S46 one unrelated bit) | 2 | REJECT | `merkle.nr:34` |
| Tile word edit plus rebuilt tree, new root R' (S02) | 1 | **ACCEPT** | circuit and verifier. Wallet: `WrongRoot` |
| Window shift, polygon wider or taller than window, vertex at 4000 or one unit west (S03 to S07, S44, S45) | 7 | REJECT | `merkle.nr:34`, `main.nr:51`, `assert_max_bit_size`, `main.nr:78` |
| Wrong tile for a Morton key, swapped tiles, absent tile claim for a lossy tile (S08, S09, S48) | 3 | REJECT | `merkle.nr:34` |
| Forged Merkle path, path of another tile (S10, S11) | 2 | REJECT | `merkle.nr:34` |
| Wrong or random public root (S12, S13) | 2 | REJECT | `merkle.nr:34` |
| Reused commitment with another polygon, wrong salt (S14, S15) | 2 | REJECT | `main.nr:53` |
| Zero area with `n_cells` 1 (S16), bow tie (S22) | 2 | REJECT | `main.nr:95` area assertion |
| `n_cells` +1, -1, 0, 513 (S17 to S20) | 4 | REJECT | `main.nr:118`, `main.nr:51`, bit range |
| **Self intersecting, loss hidden in the double covered part (S21)** | 1 | **ACCEPT** | nowhere |
| Vertex padding abuse, `n` below real vertex count (S23, S24) | 2 | REJECT | `main.nr:81` |
| `n` = 2, 9, 0, 16, p-1, 2^64 (S25 to S30) | 6 | REJECT | `main.nr:56,57`, bit range |
| Field overflow: x = p-1, epoch 2^32, word with bit 64, tx0 = 4095, tx0 = p-1, ty0 = 4096 (S32, S34, S35, S37, S38, S39) | 6 | REJECT | `assert_max_bit_size`, `to_le_bits`, `main.nr:62` |
| Unreduced values x+p, n_cells+p, salt p+5 (S31, S33, S36) | 3 | REJECT | nargo input deserialisation, never reaches the circuit |
| Honest proof relabelled with epoch 1999 (S47) | 1 | **ACCEPT** | circuit. Wallet: `SupersededDatasetEpoch` |

Rejection sites over the 43 rejected cheats: 17 in `main.nr`, 11 in `merkle.nr`, 12 range checks, 3 input parsing.

### 2.2 On chain (`out/chain-results.jsonl`, `out/proof-attacks.jsonl`)
Three modes per claim: strict wallet (only the honest C registered, true root, epoch 2024), permissive wallet (the claim's C, root, epoch and cell count all installed by the owner, so only the verifier can stop it), and the verifier alone. A circuit rejected cheat has no proof, so I submitted the honest control proof with the cheat's claimed public inputs. This tests the verifier and wallet, it does not test Honk soundness, which is assumed.

- 8 of the 43 rejected cheats have public inputs identical to the honest ones (only the private witness is invalid). The control proof is then simply valid, so those rows say nothing and are excluded.
- The other 35: the strict wallet rejected all before the verifier (26 `UnregisteredCommitment`, 6 `WrongCellCount`, 2 `WrongRoot`, 1 `SupersededDatasetEpoch`). Permissive wallet: 32 `InvalidProof`, 3 not representable in the registry types. Verifier alone: 34 `SumcheckFailed` (468,798 gas), 1 `ValueGeFieldOrder`.
- The three accepted cheats S21, S02, S47 are ACCEPTED by the permissive wallet and rejected by the strict wallet only through the registry, root and epoch checks (F1, F4).
- Proof malleability: 370 bit flips, 0 accepted. Six wrong lengths revert (`ProofLengthWrongWithLogN`, 8,377 to 14,911 gas). Each public input plus p (non canonical) reverts `ValueGeFieldOrder`, so nullifier malleability through C+p is closed. All zero and pseudo random proofs revert for 40,000 to 55,000 gas.
- Not tested: the userOp path with a bad proof, Honk soundness itself, front running.

### 2.3 Circuit mutants (22, `out/mutants.json`)
One constraint removed or weakened per scratch copy. For each: the repo's 42 `nargo test` cases and all cheats.

| Result | Mutants |
|---|---|
| Caught by `nargo test` (10) | M01 loss assertion, M02 count equals n_cells, M04 area, M05 commitment, M06 Merkle membership, M16 boundary rule, M17 straddle, M18 crossing side, M19 root compare, M22 path direction |
| Survive the tests, but my cheats exploit them (3) | M07 vertex window bound (S44 accepted), M09 padding check (S23), M13 epoch range (S34) |
| Survive both (9) | M03 `n_cells >= 1`, M08 vertex bit size, M10 n >= 3, M11 n <= 8, M12 n 4 bit, M14 tx0 ty0 < 4095, M15 n_cells 9 bit, M20 leaf ignores key, M21 Morton x and y swapped |

All 22 mutants applied and compiled. 10 are killed by the existing tests and 12 survive them (the 3 plus 9 above). M20 and M21 survive `nargo test` probably because the tests build trees with the circuit's own conventions. The JS end to end tests in `packages/zk` would likely catch M21, I did not run them against the mutants.

## 3. Agreement with the vector engine (`out/agree.json`)
ZK verdict = raster rule the circuit enforces (centre sampling, boundary inside). Vector verdict = `@geotrace/core` overlap above `MIN_OVERLAP_HA` against the loss layer only (the ZK layer proves the loss conjunct only, not baseline or protected area rules). Every fitting plot was also run through the real circuit and the circuit verdict equalled the raster verdict every time.

| Set | Plots | Provable | Refused (cause) | Both no-loss | Both loss | Vector loss, ZK no-loss | ZK loss, vector no-loss | Circuit = raster |
|---|---|---|---|---|---|---|---|---|
| Corpus | 67 | 60 | 7 (4 zero area, 2 outside grid, 1 window too large) | 32 | 26 | 2 | 0 | 60 of 60 |
| Random | 1,500 | 98 | 1,402 (1,128 window too large, 267 nine vertices, 7 outside grid) | 55 | 41 | 2 | 0 | 98 of 98 |

Disagreements, all with one cause (sub cell overlap, no loss cell centre inside the plot):
- corpus `boundary_overlap-035`: overlap 0.0244 ha, 42 cells covered, 0 loss cells
- corpus `boundary_overlap-037`: 0.0332 ha, 20 cells, 0 loss cells
- random `rand-0085`: 0.0607 ha, 44 cells, 0 loss cells
- random `rand-0165`: 0.0406 ha, 38 cells, 0 loss cells

The 7 refused corpus plots are not disagreements, the refusal is a coverage limit (F5). Of the 1,402 refused random plots the vector engine says loss for 932 and no loss for 470. The random set is large by construction (170 m to 1.7 km, 4 to 9 vertices), so its 6.5 percent coverage says little about smallholder plots.

## 4. Cost (`out/cost.json`, `out/anvil-gas.txt`)
Five clean polygons in window (230,21), prove run three times each under `/usr/bin/time -v`, no other load.

| Polygon | Vertices | Cells | nargo execute ms | prove ms (3 runs) | prove peak RSS kB | verify ms |
|---|---|---|---|---|---|---|
| tri3_small | 3 | 8 | 423 | 1,128 / 1,095 / 1,058 | 221,024 | 7 |
| quad4_36cells | 4 | 36 | 383 | 1,000 / 1,017 / 1,075 | 224,468 | 7 |
| pent5 | 5 | 60 | 388 | 1,068 / 1,088 / 1,075 | 220,948 | 8 |
| hex6 | 6 | 74 | 392 | 1,145 / 1,104 / 1,111 | 221,040 | 8 |
| oct8_large | 8 | 163 | 436 | 1,043 / 1,103 / 1,091 | 220,968 | 8 |

Cost is data independent: 1.0 to 1.15 s and about 221 MB for all of them (fixed size circuit, 72,041 ACIR opcodes, 119,178 gates). Proof 9,152 bytes, public inputs 128 bytes, vk 1,888 bytes for every polygon. `write_vk` 0.49 s and 189 MB. The spread across polygons is within run to run noise.

On chain gas (corrected, calldata not storage):

| Item | Gas | Source |
|---|---|---|
| `HonkVerifier.verify`, valid proof | 2,517,250 (smallest stipend that succeeds 2,516,722) | forge test, bisection |
| `settleWithProof`, owner call, smallest gas that succeeds | 2,585,082 | bisection |
| `settleWithProof`, real transaction on fresh Anvil (21,000 + calldata + execution) | 2,776,781 | `cast send` receipt |
| `settleWithProof` via real EntryPoint v0.7.0, inner / estimated tx | 2,685,807 / 2,857,435 | `zk/aa` test, reproduced |
| oracle signature `settle`, test total / in function | 109,105 / 87,789 | repo `test_gas_settleDirect` |
| HonkVerifier plus ZKTranscriptLib deployment | 4,888,765 + 1,257,541 | `zk/aa` test |

The proof path is about 24 times the oracle path on test totals (2.60 M against 109 k) and about 30 times on in function gas. A transaction to transaction ratio needs an oracle transaction receipt, which I did not measure. The draft's "25 to 30 times" is roughly right but built on wrong base numbers (F2). No L1 or L2 gas price was measured.

## 5. Gas griefing and a gas cap (extra item a)
Facts from the code: `settleWithProof` is callable only by the owner or the EntryPoint. `validateUserOp` runs only static checks, the proof is verified at execution. The verifier call is `try zkVerifier.verify(...)` with all remaining gas forwarded.

Measured: a malformed point in the last 128 bytes makes the pairing precompile consume everything given to it. A bad proof then costs about the transaction gas limit: 29.5 M of 30 M, 16.5 M of 16.78 M (2^24, the per transaction cap I believe EIP-7825 sets, not checked against Sepolia clients), 4.92 M of 5 M, 2.96 M of 3 M. A well formed but wrong proof costs 0.59 M. A random or zero proof costs under 0.06 M. A valid proof needs 2.52 M (verifier) and 2.59 M (wallet).

Who can be griefed:
- A bundler is not out of pocket in the ERC-4337 path, because the EntryPoint charges the wallet deposit for execution gas up to the signed limits. The loser is the wallet owner's deposit. This is my reading of the 4337 flow, I did not run a bundler.
- The realistic attack is on an owner or an automated signer that signs a userOp carrying a proof supplied by the counterparty without verifying it off chain first. The counterparty can then drain the deposit by up to the `callGasLimit` per attempt. Off chain `bb verify` takes 7 ms, so a pre check is cheap.
- A relayer that submits owner signed transactions with its own gas and no refund is exposed for the full gas limit. I did not model any specific relayer (NOT RUN).

Recommendation: call the verifier with an explicit gas cap, `zkVerifier.verify{gas: 3_200_000}(...)`, about 27 percent above the 2.52 M a valid proof needs. Measured with caps of 3.0, 3.5, 4.0 and 5.0 M: the valid proof verifies under all of them, and a corrupted tail burns exactly the cap (3,010,401 at 3 M). The cost of a bad proof is then bounded by about 3.2 M however large the transaction limit. Keep the cap owner settable between fixed bounds, because a precompile repricing could raise the honest cost. Submitters should simulate or run `bb verify` first. I did not test an on curve pre check of the tail bytes in the wallet, so I do not claim it works.

## 6. EIP-170 and deployment (extra item b)
- `forge build --sizes` on a verbatim copy of `contracts/foundry.toml` (only the folder differs): HonkVerifier 24,244 bytes (332 under 24,576), metadata `optimizer runs = 1`. PolicyWallet 12,271 bytes with `runs = 200`. ZKTranscriptLib 6,108. The per file profile is applied in `forge build`.
- Negative control: the same project with the two profile lines removed gives 25,174 bytes and `forge script` refuses with "HonkVerifier is above the contract size limit (25174 > 24576)". That refusal comes from forge before anything reaches the node, I did not push the oversize create to Anvil.
- Deployment script (mine, `eval/zk/deploy/DeployZk.s.sol`, run with `forge script --broadcast` against a fresh `anvil` with no flags and no size override): library auto deployed, then verifier, MockEntryPoint, PolicyWallet, root, plot and escrow. `cast code` on chain: verifier 24,244 bytes, wallet 12,008 bytes. The 263 byte difference to the forge size for the wallet is UNEXPLAINED and did not affect behaviour.
- A good proof then settled on that deployment (status 1, 2,776,781 gas) and a flipped proof reverted.
- Also checked: `FOUNDRY_VIA_IR=true forge build` still fails on the verifier ("Variable expr_mpos_20 is 1 too deep in the stack"), so the CHAIN-REPORT claim holds. Full `forge test` in `prototype/contracts`: 113 passed, 0 failed, 6 suites, as claimed.
- Not done: Sepolia (no deployment attempted, not requested).

## 7. Leakage table

Facts used: `registerPlot(C, n_cells)` is a public owner transaction, so C and the cell count are public at registration. The nullifier is `keccak256(C, escrowId)`, public at settlement. The proof is 9,152 bytes for every plot and the public inputs are always 4 words. Two proofs of the same plot with different salts (`out/unlink.json`): C differs, R, epoch and n_cells are identical, the proofs share 8 of 286 words and all 8 are zero words (3 percent equal bytes), and proving the same salt twice gives a different proof, so the proofs are randomised and no proof level link exists. The remaining link is the identical `n_cells` and any registration metadata.

| Adversary | Learns | Hidden | NOT protected |
|---|---|---|---|
| Chain observer | C, R, epoch, `n_cells`, nullifier (links C to an escrow), proof (fixed size), who registered C and when, settlement time, payee, amount | vertices, n, salt, window origin, tile words, Merkle paths, which cells are inside | **`n_cells` is a deliberate public leak of area in cells** (0.0772 ha per cell) and is identical across re-salted commitments of one plot. Registration time and sender. Reusing C across escrows links them. |
| Curious oracle or verifier (the HonkVerifier, anyone running `bb verify`) | the four public inputs and the proof | everything private | `n_cells`. If this party is also the registrar it must see the polygon to check simplicity (F1). |
| Curious counterparty (payee) | C, R, epoch, `n_cells`, nullifier, that the proof passed, escrow terms | exact coordinates, shape, salt, window | `n_cells`. A counterparty who is given C can link every later proof for the same C. |
| Tile server | which tile keys are fetched, hence the 2x2 window (about 440 m square) and the fetch time | the vertices inside the window, salt, C if it is not told | **Region of interest** to within the window, unless tiles are mirrored locally. Fetch time can be correlated with the settlement time. Not measured here (NOT RUN). |
| Anyone timing the prover | prove time 1.0 to 1.15 s, independent of the polygon (section 4) | the polygon | nothing found |

## 8. NOT PROVEN
1. Polygon simplicity. F1 shows this is exploitable, not only a gap.
2. That C is the real plot. The only link is `registerPlot` by the owner as registrar. A registrar can register a cleaner polygon's C and the proof cannot tell.
3. Dataset root authenticity and its binding to the epoch (`setEpochRoot` once per epoch by the owner, the circuit does not bind epoch to R).
4. Legality, mass balance and every other EUDR condition. The proof covers the loss conjunct only.
5. Raster against vector semantics. The raster (1/4000 degree, about 27.8 m) misses sub cell clearings (F6), and the Hansen layer misses small clearings by construction (`eval/REPORT.md`).
6. Honk and Poseidon2 soundness, trusted as assumptions. The Noir permutation was cross checked only by the 12 JS vectors.

## 9. Claims table

| Paper claim | Verdict | Why |
|---|---|---|
| Spatial no loss without revealing coordinates | **PARTIAL** | Holds for a registered simple polygon that fits the window (60 of 67 corpus plots, 6.5 percent of the large random plots), area leaks through `n_cells`. Not sound for non simple polygons (F1). |
| Privacy against a chain observer | **PARTIAL** | Coordinates, n, salt and window stay hidden and salts give unlinkable C and proofs. But `n_cells`, registration, nullifier and timing are public (section 7). |
| Privacy against the oracle | **PARTIAL** | The verifier sees only the four public inputs and the proof. But someone must check simplicity and plot identity at registration and that party sees the polygon. The tile server sees the region. |
| Soundness against a cheating prover | **PARTIAL** | 43 of 46 cheats rejected, 3 accepted (S21 hides loss, S02 and S47 are stopped only by contract state). 12 of 22 circuit mutants survive the tests. |
| Cost acceptable | **PARTIAL** | Proving 1.05 s and 221 MB, data independent, good. On chain 2.5 to 2.9 M gas, about 24 to 30 times the oracle path, and a corrupted proof tail burns the full gas limit unless capped. No L1 or L2 price measured. |
| Sepolia deployable | **PARTIAL** | The verifier is 24,244 bytes and deploys by script on a fresh Anvil with no override, the negative control shows the per file profile is what makes it fit. Margin 332 bytes, no Sepolia deployment attempted, the repo has no verifier deploy script, deployment costs about 6.1 M gas for library and verifier. |

## 10. Draft check (`paper/zk-section-draft.tex`, as of commit 0beecfc)
The task said the draft was untracked. `zk-section-draft.tex` has been tracked since commit 82a95d0 and TODO-CHAIN was filled in 0beecfc. Only `ZK-DRAFT-NOTES.md` was untracked when I started. I checked the current text.

Wrong:
1. "`verifier.verify` consumes 3,162,425 gas, direct owner `settleWithProof` consumes 3,256,952 gas": a test artifact. Values are 2,517,250 and about 2,600,000 (F2). A measured transaction used 2,776,781.
2. "the proof path costs roughly 25 to 30 times the oracle signature path": built on the inflated number. About 24 times (test totals) to 30 times (in function), transaction to transaction not measured.
3. "Flipping one proof byte causes a malformed curve point precompile to burn nearly all forwarded gas (about 1.04 billion gas in `test_revert_badProof`)": true only for the last 128 bytes. Other flips cost under 0.6 M gas. 1.04 B is the forge test gas limit, a real transaction burns up to its own limit (29.5 M of 30 M measured). "Bundlers must simulate" is incomplete, the cost falls on the wallet deposit and a gas cap bounds it.
4. Threat (2) "the 2x2 tile window limits plots to roughly 4 ha": unsupported, see F5.
5. Threat (4) says a self intersecting polygon passing "leaves simplicity as an off circuit precondition". This understates the issue. S21 shows a registered self intersecting polygon can hide loss cells while the proof verifies (F1).
6. Table row "Curious oracle or verifier ... Not Protected: ... epoch R (plaintext fallback leaks plot)" is garbled. R and epoch are public by design and this layer has no plaintext fallback.
7. The table lists only "linkability if C is reused". Also unprotected: `n_cells` identical across re-salted commitments, registration time and sender, the nullifier.

Unsupported or not checked:
8. The comparison with `\cite{ernstberger2025zklp}` and `\cite{lee2025spatial}`: I did not read those works. The bib marks them VERIFIED and I could not recheck.
9. `\cite{eip170}` is missing from the verified key list in ZK-DRAFT-NOTES, but it is `VERIFIED` in `lit/refs-B.bib` (checked). The notes list is incomplete.

Confirmed correct by my runs: 42 `nargo test`, 72,041 opcodes, 119,178 gates, vk 1,888 bytes (`write_vk` 0.49 s, 189 MB), proof 9,152 bytes, public inputs 128 bytes, peak prove memory 221 to 224 MB, prove time 1.0 to 1.15 s (the draft says 1.03 to 1.07, my range over five polygons is a little wider), 113 forge tests in six suites, verifier 24,244 bytes and library 6,108 bytes, 25,174 bytes at runs 200, via-IR failure, EntryPoint figures 2,685,807 and 2,857,435 with 10,276 bytes of calldata (reproduced), the nullifier formula, epoch not tied to R in the circuit, no Sepolia deployment. The twelve step list omits two extra checks that exist in code (`EpochOutOfRange`, `ZkVerifierNotSet`), which is minor.

TODO-RESULTS is still open. Use sections 2 to 4 of this report. Do not use the agy numbers for gas or window.

## 11. Disagreements with the agy report (`REPORT-AGY.md`)
- Cheat count: it says 45 of 48 attacks rejected. Correct is 43 of 46 genuine cheats, because S42 and S43 are accept controls that were accepted by design.
- Gas: it repeats 3,256,952 and its section 9 calls the gas figures consistent. They are inflated (F2).
- Window: it repeats "about 4 ha" (F5).
- F-ZK3 agrees in substance, but it says a corrupted byte burns the gas limit without noting that only the last 128 bytes do.
- Its leakage table has no row for timing or nullifier linking and rates privacy against the oracle SUPPORTED. I rate it PARTIAL because registration needs someone who sees the polygon.
- Its cost table uses another window and other `n_cells` values than my five polygons. Both agree on about 1.0 s and 221 MB.

## Reproduce
```
cd prototype/eval/zk
node soundness.mjs                          # out/soundness.json, out/proofs/
node prep-chain.mjs && ./run-chain.sh -vv   # out/chain-results.jsonl, out/proof-attacks.jsonl (also runs the repo suites)
node mutants.mjs                            # out/mutants.json
node agree.mjs                              # out/agree.json
node cost.mjs                               # out/cost.json
node unlink.mjs                             # out/unlink.json
anvil --port 8549 &  ./anvil-gas.sh         # out/anvil-gas.txt, out/deploy.txt
./neg-control.sh ; ./viair.sh               # EIP-170 negative control, via-IR
```
Scratch copies live in `work/` (safe to delete). `work/ckt` is a copy of `zk/spatial_noloss`, and `work/vk0/vk` has the same sha256 as `zk/spatial_noloss/target/vk/vk`.

## Open problems
- Add an in circuit simplicity check, or require the registrar to check it and say which party sees the polygon.
- Add a gas cap on the verifier call and correct the gas figures in CHAIN-REPORT and the draft.
- Add tests for the 9 mutants nothing catches (range checks, Morton key, `n_cells` bit size).
- Coverage: the window and vertex limits exclude most plots above a few hectares.
- Not run: Sepolia, a real bundler or relayer, a bad proof through the userOp path, tile server fetch leakage, the JS end to end tests against the mutants.

## After hardening (ZK-HARDEN)

Hardening addressed F1 (in-circuit polygon simplicity via `geometry::assert_simple`), F2 (calldata gas measurement fix in `PolicyWalletZk.t.sol`), F7 (new `nargo test` mutant killers), F8 (5th public input `binding` tying proofs to `(wallet, payee, amount, escrowId)`), and F9 (`contracts/script/DeployZk.s.sol` tested on fresh Anvil without `--code-size-limit`). F10 (Merkle hash domain separation) was left as a documented limitation: non-empty leaves use `Poseidon2([key, word])` with `key < 2^24` and `word < 2^64`, empty leaves use `Poseidon2([0])`, and internal nodes use `Poseidon2([l, r])`.

| Metric | Before hardening | After hardening | Source |
|---|---|---|---|
| ACIR opcodes / UltraHonk gates | 72,041 / 119,178 (`log_n=17`) | 91,811 / 144,499 (`log_n=18`) | `CIRCUIT-REPORT.md` |
| Prove time (5 polygons) | 0.96 to 1.06 s | 1.40 to 1.57 s (`290` to `301 MB` RSS) | `eval/zk/out/cost.json` |
| Proof / Public inputs / VK bytes | 9,152 / 128 (4 PI) / 1,888 | 9,536 / 160 (5 PI) / 1,888 | `CIRCUIT-REPORT.md`, `cost.json` |
| `HonkVerifier` runtime bytes (`runs=1`) | 24,244 (332 under EIP-170) | 24,244 (332 under EIP-170) | `CHAIN-REPORT.md`, `forge build` |
| `verifier.verify` gas (forge) | 3,162,425 (storage SLOAD) | 2,588,982 (calldata) | `PolicyWalletZk.t.sol` |
| `settleWithProof` direct gas (forge) | 3,256,952 (storage SLOAD) | 2,681,457 (calldata) | `PolicyWalletZk.t.sol` |
| Real `EntryPoint` v0.7.0 inner / tx gas | 2,685,807 / 2,857,435 | 2,750,644 / 2,928,904 | `zk/aa/test/RealEntryPointZk.t.sol` |
| Mutants caught by `nargo test` | 10 of 22 | 13 of 22 (14 incl. `S44`, rest masked by `assert_simple` / `n_cells`) | `eval/zk/out/mutants.json` |
| Cheats accepted by circuit | 3 (`S21`, `S02`, `S47`) | 2 (`S02`, `S47`; `S21` now rejected) | `eval/zk/out/soundness.json` |
| `forge test` (contracts) | 113 passed | 116 passed (incl. `WrongBinding`, `otherWallet`) | `CHAIN-REPORT.md` |
