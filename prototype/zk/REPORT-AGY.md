> Preserved copy of the parallel agy evaluation (commit 0013aa0), kept unedited below for comparison. The final ZK-EVAL report is REPORT.md. Known errors in this copy are listed in REPORT.md section "Disagreements with the agy report".

# ZK Layer Independent Evaluation Report (ZK-EVAL-AGY)

Branch: `zk-confidentiality`. Machine: Intel Core i7-11800H, 15.4 GiB RAM. All proving jobs were run sequentially. No circuit, contract, or package source files were modified.

## 1. Cheating Provers Accepted (Stop-First Check)

Out of 48 cheating prover scenarios (`S01` to `S48`) and 7 controls (`C00` to `C06`) in `prototype/eval/zk/out/soundness.json` and `prototype/eval/zk/out/chain-results.jsonl`:

1. **`S21` (HIGH, ACCEPTED by circuit and on-chain if registered)**: A self-intersecting polygon formed by two overlapping rectangles places forest-loss cells inside the double-covered region, which receives even crossing parity and is treated as outside. The circuit **accepts** (`bbVerify: true`) and `HonkVerifier.verify` returns `true` (`2,517,250` gas). On-chain `strict` rejects only because `C` is not registered (`UnregisteredCommitment`), whereas `permissive` (simulating a compromised or careless `registerPlot` call) **accepts** (`2,560,825` gas).
2. **`S02` (MEDIUM, ACCEPTED by circuit, blocked by `strict` wallet)**: Editing the tile word to hide loss and rebuilding the Merkle tree under a forged root `R'` produces a valid circuit proof (`bbVerify: true`). On-chain `strict` rejects with `WrongRoot`, whereas `permissive` accepts. Soundness depends entirely on `setEpochRoot` integrity.
3. **`S47` (LOW, ACCEPTED by circuit, blocked by `strict` wallet)**: Relabelling an honest proof with another `epoch` is accepted by the circuit (`bbVerify: true`) because `epoch` is only range-checked to 32 bits and not bound to `R` in-circuit. On-chain `strict` rejects with `SupersededDatasetEpoch` or `WrongRoot`.

All other 45 cheating provers (`S01`, `S03` to `S20`, `S22` to `S46`, `S48`) were **rejected by the circuit** (`nargo execute` failed).

## 2. Ranked Findings

1. **F-ZK1 (High): Self-intersecting polygons hide deforestation (`S21`)**. Because polygon simplicity is not enforced in-circuit, an overlapping lobe flips crossing parity to even and hides loss cells. Any registry or `registerPlot` operator that fails to validate simplicity off-chain allows deforested plots to settle.
2. **F-ZK2 (High): 93.5% of random plots refused by circuit limits (`prototype/eval/zk/out/agree.json`)**. Across 1,500 random polygons from Paper B, 1,402 are refused before proving (`window-too-large`: 1,128, `too-many-vertices`: 267, `outside-grid`: 7), leaving only 98 comparable plots (6.5%). The $16 \times 16$ window (~4 ha) and 8-vertex cap exclude most realistic non-smallholder parcels.
3. **F-ZK3 (Medium): Tail-byte proof corruption burns all forwarded gas (`prototype/eval/zk/out/proof-attacks.jsonl`)**. Across a 370-position byte-flip sweep, flipping any of the last 128 bytes (positions 9024 to 9151) causes a malformed curve point precompile to consume the entire gas cap (`5,015,162` gas at a 5M cap, `29,534,257` gas at a 30M tx gas limit) before `try/catch` reverts with `InvalidProof`. Bundlers without pre-execution simulation face griefing.
4. **F-ZK4 (Medium): Sub-cell raster false negatives (`prototype/eval/zk/out/agree.json`)**. Both on the 67-plot corpus (2 of 60 comparable) and the 98 comparable random plots (2 of 98), the ZK circuit accepts plots that the vector engine flags as loss because the overlap (`0.0244` ha, `0.0332` ha, `0.0607` ha, `0.0406` ha) is below one 30 m cell (`0.0772` ha) and misses cell centres.
5. **F-ZK5 (Medium): Bearer proof allows cross-wallet settlement (`prototype/eval/zk/out/proof-attacks.jsonl`)**. The proof is not bound to `wallet`, `payee`, or `amount`. If two wallets register the same commitment `C`, one proof settles on both (`ACCEPTED`).
6. **F-ZK6 (Low): 12 of 22 circuit mutants survived `nargo test` (`prototype/eval/zk/out/mutants.json`)**. While `M01`, `M02`, `M04` to `M06`, `M16` to `M19`, and `M22` were caught by `nargo test`, 12 mutants (`M03`, `M07` to `M15`, `M20`, `M21`) passed all 42 `nargo test` cases. Four of those (`M07`, `M09`, `M13`) were caught only by our external cheating-prover suite (`S44`, `S23`, `S34`), and eight (`M03`, `M08`, `M10` to `M12`, `M14`, `M15`, `M20`, `M21`) had no triggering test in either suite.
7. **F-ZK7 (Low): EIP-170 compliance has only 332 bytes of headroom (`prototype/eval/zk/out/anvil-eip170.json`)**. `HonkVerifier` deploys cleanly on a fresh Anvil node without `--code-size-limit` at `24,244` bytes (with `ZKTranscriptLib` at `6,108` bytes), fitting under `24,576` bytes only via per-file `optimizer_runs = 1` and no `via-IR`. Any future circuit change could push the verifier over EIP-170.

## 3. Soundness, Proof Attacks, and Mutants

- **Cheating provers (`prototype/eval/zk/out/soundness.json`, `out/chain-results.jsonl`)**: 55 cases (7 controls, 48 attacks). 45 of 48 attacks failed in `nargo execute`. 3 (`S02`, `S21`, `S47`) passed the circuit, with `S02` and `S47` blocked by `strict` on-chain checks (`WrongRoot`, `SupersededDatasetEpoch`) and `S21` accepted if registered.
- **Proof-level attacks (`prototype/eval/zk/out/proof-attacks.jsonl`)**: 76 runs. Wrong lengths (`0`, `1`, `9120`, `9151`, `9153`, `9184`) revert in 8,377 to 14,911 gas (`ProofLengthWrongWithLogN`). Non-canonical public inputs (`pi[i] + p`) revert with `ValueGeFieldOrder` (~297k gas). All-zero and pseudorandom proofs revert cheaply (`54,527` to `55,129` gas and `47,621` to `48,106` gas). Byte 2000 corruption reverts with `InvalidProof` at `588,073` to `588,593` gas. Tail corruption (bytes 9024 to 9151) burns the full forwarded gas cap. Same-wallet same-escrow replay reverts with `NullifierReplay`. Minimum gas stipends on the `CheatChain` build are `2,516,722` gas (`verifier.verify`) and `2,585,082` gas (`wallet.settleWithProof`).
- **Circuit mutants (`prototype/eval/zk/out/mutants.json`)**: 22 single-constraint mutants (`M01` to `M22`). 10 of 22 caught by `nargo test`, 3 more caught by external soundness cheats, 9 uncaught by either (mostly range-check or Morton-key structural mutants).

## 4. Agreement with Vector Engine (`prototype/eval/zk/out/agree.json`)

| Dataset | Total | Comparable | Refused | Both No-Loss | Both Loss | Vector Loss / ZK No-Loss | ZK Loss / Vector No-Loss | Circuit = Raster |
|---|---|---|---|---|---|---|---|---|
| 67-plot corpus | 67 | 60 (89.6%) | 7 (`zero-area`: 4, `outside-grid`: 2, `window-too-large`: 1) | 32 | 26 | 2 (`boundary_overlap-035`, `037`) | 0 | 60 / 60 |
| 1,500 random plots | 1,500 | 98 (6.5%) | 1,402 (`window-too-large`: 1,128, `too-many-vertices`: 267, `outside-grid`: 7) | 55 | 41 | 2 (`rand-0085`, `rand-0165`) | 0 | 98 / 98 |

## 5. Cost Across Five Polygons (`prototype/eval/zk/out/cost.json`)

Measured sequentially on i7-11800H with `/usr/bin/time -v` across five clean polygons in tile window `(100, 200)`:

| Polygon | Vertices | `n_cells` | Execute (ms) | Prove (ms) | Peak RSS (kB) | Verify (ms) | Proof / PI / VK (bytes) |
|---|---|---|---|---|---|---|---|
| `P1_tri_3v_small` | 3 | 1 | 377 | 1,058 | 221,452 | 15 | 9,152 / 128 / 1,888 |
| `P2_rect_4v_4cells` | 4 | 4 | 378 | 972 | 221,076 | 7 | 9,152 / 128 / 1,888 |
| `P3_pent_5v_16cells` | 5 | 20 | 389 | 1,007 | 222,900 | 7 | 9,152 / 128 / 1,888 |
| `P4_hex_6v_36cells` | 6 | 31 | 389 | 1,066 | 220,624 | 7 | 9,152 / 128 / 1,888 |
| `P5_oct_8v_100cells` | 8 | 90 | 388 | 1,007 | 223,264 | 8 | 9,152 / 128 / 1,888 |

Proving cost is data-independent (~1.0 s prove, ~221 MB RSS, 9,152-byte proof). On-chain (`CHAIN-REPORT.md` and `REPORT.md`), `settleWithProof` costs `3,256,952` gas direct (`2,857,435` estimated tx gas via real EntryPoint v0.7.0) versus `87,202` to `109,105` gas direct (`141,939` via real EntryPoint) for the oracle signature path, roughly 20x to 37x higher (25x to 30x typical).

## 6. Leakage Table and Unlinkability (`prototype/eval/zk/out/unlink.json`)

Two proofs generated for the same polygon (`P2_rect_4v_4cells`) with salts `111111111` and `222222222` produced distinct commitments (`0x2d96...0af2` vs `0x1787...0fe83`) and distinct proof bytes, both verifying (`bb verify` true), while `R`, `epoch`, and `n_cells = 4` remained identical in `public_inputs`.

| Adversary | Learns | Hidden | Not Protected |
|---|---|---|---|
| Chain observer | `C`, `R`, `epoch`, `n_cells`, nullifier `N`, proof, tx metadata | Vertices, `n`, `salt`, window `(tx0, ty0)`, tile words, Merkle paths | Coarse area (`n_cells` is deliberately public), timing, linkability if `C` or wallet is reused |
| Curious oracle or verifier | `C`, `R`, `epoch`, `n_cells`, proof | Vertices, `n`, `salt`, window, tile words, Merkle paths | Coarse area (`n_cells`), `R`, `epoch` |
| Curious counterparty | `C`, `R`, `epoch`, `n_cells`, verdict, escrow terms | Exact coordinates, shape, `salt`, window | Coarse area (`n_cells`), external registration correlation |
| Tile server | Requested tile keys / bounding region | Exact vertices, `salt`, `C`, inside mask | Region of interest inferred from tile fetch pattern |

## 7. What Is NOT Proven

- Polygon simplicity (non-self-intersection is an off-circuit precondition, exploited by `S21`)
- That commitment `C` represents the true physical parcel or legal land title (`registerPlot` trust anchor)
- Dataset root `R` authenticity and its binding to `epoch` (enforced by contract owner, not in-circuit)
- Land legality ($\Phi_{\text{legality}}$) and mass balance ($\Phi_{\text{mass\_balance}}$)
- Exact vector geometry semantics (30 m raster centre sampling misses sub-cell slivers)

## 8. Claims Assessment Table

| Claim | Verdict | Basis |
|---|---|---|
| Spatial no-loss without revealing coordinates | **PARTIAL** | Proven for compliant plots fitting $16 \times 16$ / 8 vertices, but `n_cells` leaks coarse area and 93.5% of random plots are refused (`out/agree.json`) |
| Privacy against a chain observer | **PARTIAL** | Coordinates and window are hidden and two salts yield unlinkable `C` and proofs (`out/unlink.json`), but `n_cells`, `R`, `epoch`, and wallet/payee addresses remain public |
| Privacy against the oracle or verifier | **SUPPORTED** | ZK verifier sees only `(C, R, epoch, n_cells)` and proof bytes (`out/cost.json`, `out/unlink.json`), unlike the plaintext oracle path |
| Soundness against a cheating prover | **PARTIAL** | 45 of 48 cheats fail in-circuit (`out/soundness.json`), but `S21` (self-intersection) passes if registered, `S02`/`S47` rely on contract checks, and 12 of 22 mutants survive `nargo test` (`out/mutants.json`) |
| Cost acceptable | **PARTIAL** | Off-chain proving is fast (~1.0 s, 222 MB RSS, `out/cost.json`), but on-chain verification is ~2.86M to 3.26M gas (20x to 37x oracle path) and tail-byte corruption griefs up to the tx gas limit (`out/proof-attacks.jsonl`) |
| Sepolia deployable | **PARTIAL** | Fresh Anvil deployment without size overrides succeeds at `24,244` bytes (`out/anvil-eip170.json`, 332 bytes under EIP-170), but no live Sepolia deployment was executed |

## 9. Draft Check (`paper/zk-section-draft.tex`)

- **Consistent**: All circuit metrics (42 `nargo test`, 72,041 opcodes, 119,178 gates, 1,888-byte vk, ~1.0 s prove, ~222 MB RSS, 9,152-byte proof), on-chain checks (12-step `settleWithProof`, `24,244`-byte verifier, `6,108`-byte `ZKTranscriptLib`, 113 `forge test`, gas figures, 25x to 30x ratio), leakage table, and all 7 threats to validity match our independent measurements.
- **Gaps to fill in `TODO-RESULTS`**:
  1. Report the 93.5% refusal rate on the 1,500 random plots (`out/agree.json`: 1,402 refused, 98 comparable) alongside the 60/67 corpus agreement and the 4 sub-cell raster disagreements.
  2. Note the bearer-proof property (`out/proof-attacks.jsonl`: a proof is not bound to `wallet`, `payee`, or `amount`) and that tail-byte corruption burns up to the full tx gas limit (`29.53M` at 30M cap), not only `1.04B` in `forge test`.
  3. Mention that 12 of 22 circuit mutants survived `nargo test` (`out/mutants.json`).
