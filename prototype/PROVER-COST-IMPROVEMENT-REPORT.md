# Prover and verifier cost improvement search

Scope: existing prototype and existing measured artifacts. No dependencies were installed and no circuit or contract was rewritten for this report.

## Current baseline

| Metric | Value | Source |
|---|---|---|
| UltraHonk gates | 976,932 | `prototype/eval/zk/out/cost.json`, field `gates` |
| ACIR opcodes | 635,002 | same |
| Prove time, five polygons and three runs each | 7.30 to 7.73 s | `prototype/eval/zk/out/cost.json`, field `rows` |
| Prove peak resident memory | 1,559,684 to 1,575,600 KB | same |
| Proof bytes | 10,304 | same |
| Public input bytes | 160 | same |
| `verifier.verify` gas, forge | 2,712,830 | `prototype/zk/V2-INTEGRATION.md` table and `prototype/zk/V2-REPORT.md` |
| `settleWithProof` direct gas, forge | 2,805,604 | same |
| `HonkVerifier` runtime bytes | 24,245 | same |

The verifier call is 96.69 percent of the direct settlement gas. That is the measured bottleneck. Any sizable improvement has to reduce the cost of the generated UltraHonk verifier or remove that call for most settlements. Neither is a small local change. Batch verification would need an aggregate proof scheme and a new contract. Calldata compression would need a different proof encoding and a new transcript decoder. Both are major rewrites and were not attempted.

## Concrete measured improvement already in the repository

`prototype/zk/CHAIN-REPORT.md` section "Hardening and calldata gas fix" and `prototype/zk/REPORT.md` section "After hardening" record a change in the gas test harness. The earlier `test_gas_verifyOnly` and `test_gas_settleWithProof_direct` read the proof from contract storage inside the measured window, about 290 cold storage reads. Copying the proof and public inputs to memory before starting the gas window passes them as calldata on the external call.

| Metric | Before, storage in measured window | After, calldata in test | Change |
|---|---|---|---|
| `verifier.verify` gas, forge | 3,162,425 | 2,588,982 | 573,443 lower, 18.13 percent |
| `settleWithProof` direct gas, forge | 3,256,952 | 2,681,457 | 575,495 lower, 17.67 percent |

This is a measurement correction. It removes inflated gas from the test, not gas from a deployed transaction. The gate count, proving time, proving memory, proof bytes and public input bytes were not changed by this fix. The related hardening step changed the circuit from 119,178 gates, 0.96 to 1.06 s prove and 9,152 byte proofs to 144,499 gates, 1.40 to 1.57 s prove, 290 to 301 MB peak memory and 9,536 byte proofs, which is a cost increase, not an improvement (`prototype/zk/REPORT.md`, section "After hardening"). The later window enlargement to a 32 by 32 cell circuit raised the gate count to 976,932 and the prove time and memory to the current baseline (`prototype/zk/V2-REPORT.md`).

## Outcome

No deployable improvement was found that is measurable without a new dependency or a major rewrite. The honest result is the baseline above and the identified bottleneck. The only concrete before and after gas reduction in the repository is the calldata measurement fix, and it is already included in every current gas number quoted in the paper.
