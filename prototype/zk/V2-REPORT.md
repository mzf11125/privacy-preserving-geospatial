# ZK v2 report (PARTIAL, usage limit reached)

Branch zk-v2-circuit. Status: circuit, witness builder, fixtures and soundness suite done. Mutant suite, agreement rerun, cost reruns and chain measurements NOT done. prototype/contracts was not changed on this branch (owned by the contracts agent).

## What changed
- 4x4 tile window (32x32 cells), 16 vertices, one profile (no second profile needed).
- Public input n_cells replaced by area_class in 0..3. Bounds 1, 80, 176, 312, 1025 (quartiles of the 559 random plots that fit). At most 2 bits leaked. Order: C, R, epoch, area_class, binding.

## Measured (source in brackets)
| Item | v1 | v2 |
|---|---|---|
| Gates | 144,499 [CIRCUIT-REPORT.md] | 976,936 [bb gates] |
| ACIR opcodes | 91,811 | 635,008 [nargo info] |
| Prove time, peak RSS | 1.40 to 1.57 s, 290 to 301 MB [eval/zk/out/cost.json] | 8.29 s, 1.59 GB, machine loaded [/usr/bin/time -v] |
| Proof bytes | 9,536 | 10,304 [ls -l] |
| Verifier runtime bytes | 24,244 | 24,246 at runs=1, from a build later reverted, re-measure [forge build] |
| nargo test | 59 | 81 pass |
| Random plots that fit | 98 of 1,500 | 559 of 1,500, 934 refused for window overflow, 7 outside grid (eval/zk/out/v2-cell-distribution.json, no circuit run) |
| Class split of fitting random plots | n/a | 130 / 145 / 142 / 142 |
Corpus: 60 of 67 fit, all class 0.

## Soundness (eval/zk/out/soundness.json)
66 cheats. No cheat expected to reject was accepted. Accepted by design: honest controls, S02 (rebuilt tree, dataset root trust anchor), S47 (epoch relabel).
Mutants (eval/zk/out/mutants.json, partial): M01 to M16 run so far. Survivors of cheats and unit tests: M04, M10, M12, M14 (M04 and M10 probably equivalent because simplicity and class checks cover them, not proven). M14 and M12 need new tests.

## Not done
Agreement rerun (agree.mjs needs area_class update), mutants M17 to M30, cost and unlink reruns, forge and EIP-170 and gas on the new proof (contracts agent), tail byte flip rerun, aa fixtures.

## Reproduce
cd prototype/zk/spatial_noloss; nargo test --test-threads 2; nargo execute; bb write_vk -b target/spatial_noloss.json -o target/vk -t evm; bb prove ...; bb write_solidity_verifier -k target/vk/vk -t evm -o ../fixtures/HonkVerifier.sol
cd prototype/eval/zk; node soundness.mjs; ONLY=M17,M18 node mutants.mjs
