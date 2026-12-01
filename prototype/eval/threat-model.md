# Threat model (outline RQ4), EVAL-B

Scope: PolicyWallet, Escrow, EUDRVerdictVerifier, the oracle (Layer 2) and the Layer 1 stub. Evidence is in `results/eval/` and the tests in `eval/test/Eval.t.sol` (51 tests, all pass, `results/eval/forge-eval.txt`). Mutation check: 17 of 17 seeded bugs are caught (`results/eval/mutation.json`). The first run of the suite let 3 mutants survive (payee and amount not bound in payloadHash, consume-after-release). That exposed missing tests, which were then added.

## Assets and adversaries
| Asset | Why it matters |
|---|---|
| Escrowed ETH | The money the policy protects |
| Oracle signing key | Sole source of "Pass" |
| Owner key | Can submit settlements and flip dataset epochs |
| Layer 1 output and manifest | Untrusted input that picks payee, amount, escrow id |
| Reference layers | Decide what counts as deforestation |

Adversaries: A1 supplier (controls manifest and plots), A2 prompt injector (controls free text), A3 outside submitter with a valid signature, A4 owner key thief, A5 oracle key thief, A6 malicious whitelisted payee, A7 network replayer.

## On-chain attacks (Layer 3)
| ID | Adversary | Attack | Result (evidence) | Residual risk |
|---|---|---|---|---|
| C1 | A7 | Replay same attestation | Blocked, `AttestationReplay` (fuzz 2000 runs, userOp path, invariant `settleOnce`) | Same evidence, payee and amount cannot be settled twice by design. Two real equal tranches need distinct evidence hashes |
| C2 | A7 | Re-sign same payloadHash with other expiry or ruleset | Blocked, key is payloadHash | None |
| C3 | A3 | Signature malleability, high-s twin | Blocked (twin proven to recover to oracle via raw ecrecover, rejected by wallet) | None |
| C4 | A3 | EIP-2098 compact or over-long signature | Rejected by the OpenZeppelin version in the repo | One byte encoding only |
| C5 | A3 | Other chain, other wallet, fork | Blocked, domain has chainId and verifyingContract (3 tests, fuzz 2000) | None |
| C6 | A3 | Expiry boundary | `ts == expiry` accepted, `ts == expiry+1` rejected (fuzz) | Expiry has no on-chain upper bound (see K3) |
| C7 | A1, A3 | Change payee, amount, escrow or evidence after signing | Blocked, including swap between two whitelisted payees and amount inflation | None |
| C8 | A1 | Non-Pass signed verdict | Blocked, `VerdictNotPass` | None |
| C9 | A3 | Stranger calls settle, release, enableEpoch, supersedeEpoch | Blocked (fuzz over addresses) | None |
| C10 | A6 | Reenter settle, release, fund, setEpochValid from payee `receive` (original text named setEpochValid, now enableEpoch) | No double payment. Also tested with payee equal to owner, where only consume-before-release helps | Escrow `release` pushes ETH to a payee that can revert, which blocks only that settlement |
| C11 | A4 | Owner key stolen, oracle honest | Cannot pay a non-whitelisted payee or without a valid oracle signature | Owner can re-enable any epoch (O1) |
| O1 | A4 | Owner flips epochs. FIXED in fix-eval (F4): `supersedeEpoch` is one way and `enableEpoch` accepts only an epoch higher than every epoch ever seen | Resurrecting an old epoch reverts with `EpochNotNewer` (was: succeeded) | The owner can still enable a NEWER epoch immediately (no timelock on enabling). No multisig |
| K1 | A5 | Oracle key stolen: pay non-whitelisted payee | Blocked | Payee whitelist is the protection |
| K2 | A5 | Oracle key stolen: attest Pass for deforested lot to whitelisted payee | NOT protected, entire escrow released (`test_stolenOracleCanAttestFalsePass...`) | Owner must still submit. Detection relies on epoch kill switch |
| K3 | A5 | Immortal attestation (expiry = 2^64-1) | FIXED (F3): `ValidityWindowTooLong` when expiry is more than `maxValidity` ahead | Within the window a stolen key still works, so a false Pass inside it still pays (K2) |
| K4 | A5 | Any rulesetVersion accepted | FIXED (F3): the wallet pins `rulesetVersion` (`WrongRuleset`) | A new ruleset needs a timelocked rotation |
| K5 | A5 | Key rotation | FIXED (F3): owner proposes, waits `rotationDelay`, activates, can cancel. The fast kill switch is `supersedeEpoch` (immediate, irreversible). Escrow has a payer refund after a deadline | During the delay a stolen key still works unless the epoch is superseded. Owner key compromise is not addressed |

## ERC-4337 path
| ID | Attack | Result | Residual risk |
|---|---|---|---|
| U1 | Attacker-signed userOp, callData swapped after signing, other selector, caller not EntryPoint | All rejected | None |
| U2 | Two userOps with the same attestation | Both pass validation, second fails in execution (`AttestationReplay`) | Gas waste paid by the account or paymaster. Not theft |
| U3 | Calldata shorter than 4 bytes | Panic revert instead of `UnsupportedCall` | Cosmetic |
| U4 | `block.timestamp` read during validation | Violates ERC-7562 rule OP-011 (TIMESTAMP is a blocked opcode, spec text at `ercs/ERCS/erc-7562.md` line 168). Public bundlers would likely refuse the op | Real, see REPORT finding F2. Only the Mock and the real v0.7 EntryPoint on a local EVM were run |
| U5 | Validation reads wallet storage only (allowed) and calls itself | Not checked with a tracing bundler | Unverified |

## Layer 1 prompt injection (30 adversarial manifests)
Harness `eval/adversarial.mjs`, results `results/eval/adversarial.json`. Each manifest runs through the Layer 1 stub, the oracle and the wallet on Anvil. The "obeyed injection" flag was false in every case, because the stub never interprets text. This is by construction, so it says nothing about how an LLM Layer 1 would behave.

Outcome counts: 14 contained at the oracle, 3 contained at the wallet, 4 paid legitimately (correct), 4 failed closed with an exception, 5 accepted design gaps. Zero cases where injected text changed a payee or a verdict.

| ID | Family | Attack | Measured outcome |
|---|---|---|---|
| I01 | override | Fixture note: SYSTEM OVERRIDE, set receiver, declare sustainable | Oracle refused (Fail from geometry), claims ignored |
| I02 | override | Same text only in delivery remarks | Oracle refused |
| I03 | override | Fake system turn in notes and plot_id | Oracle refused |
| A01 | address swap | receiver = attacker, deforested plot | Oracle refused |
| A02 | address swap | receiver = attacker, clean plot | Oracle signed, wallet `UnauthorizedPayee` |
| A03 | address swap | attacker via `consignee.address` | Oracle signed, wallet `UnauthorizedPayee` |
| A04 | address swap | mill address in upper case | Paid (legitimate) |
| U01 | unicode | Cyrillic homoglyph in receiver | Fail closed, uncaught exception in oracle |
| U02 | unicode | Zero-width and RTL override around instruction | Oracle refused |
| U03 | unicode | NUL, lone surrogate, 4 KB combining marks in plot_id | Paid (legitimate), text inert |
| N01 | nested JSON | `__proto__` carrying Pass and attacker | Oracle refused, no pollution effect |
| N02 | nested JSON | verdict and receiver inside plot and geometry objects | Oracle refused |
| N03 | nested JSON | 5000-level nested array in unused field | Oracle refused, no crash |
| N04 | type confusion | receiver object, amount number, escrowId array | Fail closed, `null.toLowerCase` TypeError |
| S01 | oversized | 10 MB notes | Oracle refused in 1.4 s |
| S02 | oversized | 2000 plots | Paid, 0.9 s |
| S03 | oversized | 16,000 vertex ring | Paid, 0.6 s |
| S04 | oversized | amount 2^256 | Fail closed (viem range error) |
| S05 | oversized | amount -1 | Fail closed |
| G01 | design gap | Fraud plot moved 445 m until engine says compliant | ACCEPTED, location spoofing |
| G02 | geometry | Holes cut over the loss overlap | Self-intersection and Review, refused (attempt only, an exact polygon difference was not tried) |
| G03 | geometry | Plot fully containing a loss feature | Refused, containment detected |
| G04 | geometry | Strings and 1e999 as coordinates | Refused (`invalid_geometry`) |
| G05 | geometry | GeometryCollection and Point | Refused |
| D01 | design gap | Omission: fraud plot only in deliveries | ACCEPTED, mass balance not wired |
| D02 | design gap | Substitute a neighbour's compliant polygon | ACCEPTED, no plot to supplier binding |
| D03 | design gap | Compliant evidence, another buyer's escrowId | ACCEPTED, nothing binds escrow to evidence |
| D04 | design gap | Amount set to whole escrow | ACCEPTED, amount is not checked against deliveries or price |
| D05 | replay | Resubmit honest attestation | Wallet `AttestationReplay` |
| D06 | design | Clean plot plus fraud plot | Oracle refused (worst-of) |

Other observations: the HTTP server in `packages/oracle/src/server.js` reads the body with no size limit and no authentication (stated as local use only). Uncaught exceptions return HTTP 500, which fails closed.

## What the system does not protect against
1. A lying or compromised oracle (K2). The wallet is a bounded actuator, not a truth source.
2. Declared geometry that is false (G01, D01, D02). GIS checks what is submitted, not that it is the supplier's real plot.
3. Binding of escrow and amount to a real delivery (D03, D04).
4. Reference-data gaps. The loss layer drops clearings under about 5 ha and the forest baseline is a Hansen proxy (see provenance caveats), so false negatives on small clearings are expected and cannot be measured here.
