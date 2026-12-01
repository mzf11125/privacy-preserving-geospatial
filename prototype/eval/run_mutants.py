#!/usr/bin/env python3
"""Mutation check of the EVAL-B suite: apply one small bug to a COPY of the contracts and see whether
test/Eval.t.sol notices. Does not touch contracts/. Output: ../results/eval/mutation.json"""
import json, shutil, subprocess, pathlib, sys
root = pathlib.Path(__file__).resolve().parent
src = root.parent / 'contracts' / 'src'
M = [
 ('M1 drop replay check', 'PolicyWallet.sol', '        if (consumed[v.payloadHash]) revert AttestationReplay(v.payloadHash);\n', ''),
 ('M2 drop epoch check', 'PolicyWallet.sol', '        if (!epochValid[v.datasetEpoch]) revert SupersededDatasetEpoch(v.datasetEpoch);\n', ''),
 ('M3 drop payee whitelist', 'PolicyWallet.sol', '        if (!payeeWhitelisted[s.payee]) revert UnauthorizedPayee(s.payee);\n', ''),
 ('M4 drop payload binding', 'PolicyWallet.sol', '        if (v.payloadHash != expected) revert PayloadHashMismatch(expected, v.payloadHash);\n', ''),
 ('M5 expiry >= instead of >', 'PolicyWallet.sol', 'block.timestamp > v.expiry', 'block.timestamp >= v.expiry'),
 ('M6 expiry off by one late', 'PolicyWallet.sol', 'block.timestamp > v.expiry', 'block.timestamp > v.expiry + 1'),
 ('M7 signature always valid', 'PolicyWallet.sol', '        if (!isValidVerdictSignature(v, oracleSig)) revert InvalidEUDRVerification();\n', ''),
 ('M8 drop Pass-only check', 'PolicyWallet.sol', '        if (v.verdict != Verdict.Pass) revert VerdictNotPass(uint8(v.verdict));\n', ''),
 ('M9 never mark consumed', 'PolicyWallet.sol', '        consumed[v.payloadHash] = true;\n', ''),
 ('M10 mark consumed after release (CEI break)', 'PolicyWallet.sol', '        consumed[v.payloadHash] = true;\n        escrow.release(s.escrowId, s.payee, s.amount);\n', '        escrow.release(s.escrowId, s.payee, s.amount);\n        consumed[v.payloadHash] = true;\n'),
 ('M11 escrow release open to anyone', 'Escrow.sol', '        if (msg.sender != settler) revert NotSettler(msg.sender);\n', ''),
 ('M12 owner check missing in settle', 'PolicyWallet.sol', '        if (msg.sender != entryPoint && msg.sender != owner) revert NotOwnerOrEntryPoint(msg.sender);\n', ''),
 ('M13 epoch and rotation admin open to anyone', 'PolicyWallet.sol', '        if (msg.sender != owner) revert NotOwner(msg.sender);\n        _;', '        _;'),
 ('M14 validateUserOp skips owner sig', 'PolicyWallet.sol', '|| rec != owner', '|| false'),
 ('M15 domain separator without chainId (fixed id)', 'EUDRVerdictVerifier.sol', 'return _hashTypedDataV4(\n            keccak256(\n                abi.encode(VERDICT_TYPEHASH, v.payloadHash, uint8(v.verdict), v.rulesetVersion, v.datasetEpoch, v.expiry)\n            )\n        );',
   'return keccak256(abi.encode(VERDICT_TYPEHASH, v.payloadHash, uint8(v.verdict), v.rulesetVersion, v.datasetEpoch, v.expiry));'),
 ('M16 payee not in payloadHash', 'EUDRVerdictVerifier.sol', 'abi.encode(PAYLOAD_TYPEHASH, evidenceHash, escrowId, payee, amount)', 'abi.encode(PAYLOAD_TYPEHASH, evidenceHash, escrowId, address(0), amount)'),
 ('M17 amount not in payloadHash', 'EUDRVerdictVerifier.sol', 'abi.encode(PAYLOAD_TYPEHASH, evidenceHash, escrowId, payee, amount)', 'abi.encode(PAYLOAD_TYPEHASH, evidenceHash, escrowId, payee, uint256(0))'),
 ('M18 drop max validity window', 'PolicyWallet.sol', '        if (v.expiry > block.timestamp + maxValidity) {\n            revert ValidityWindowTooLong(v.expiry, block.timestamp + maxValidity);\n        }\n', ''),
 ('M19 drop ruleset pin', 'PolicyWallet.sol', '        if (v.rulesetVersion != rulesetVersion) revert WrongRuleset(v.rulesetVersion, rulesetVersion);\n', ''),
 ('M20 allow re-enabling an old epoch', 'PolicyWallet.sol', '        if (epoch <= highestEpoch) revert EpochNotNewer(epoch, highestEpoch);\n', ''),
 ('M21 skip rotation timelock', 'PolicyWallet.sol', '        if (block.timestamp < r.eta) revert RotationNotReady(r.eta, block.timestamp);\n', ''),
 ('M22 refund before deadline', 'Escrow.sol', '        if (block.timestamp < t) revert RefundNotYetAvailable(t, block.timestamp);\n', ''),
 ('M23 refund open to anyone', 'Escrow.sol', '        if (msg.sender != payer) revert NotPayer(msg.sender, payer);\n        uint64 t', '        uint64 t'),
 ('M24 zero expiry allowed into validUntil', 'PolicyWallet.sol', 'if (v.expiry == 0 || v.expiry > type(uint48).max)', 'if (v.expiry > type(uint48).max)'),
 ('M25 validateUserOp returns 0 instead of validUntil', 'PolicyWallet.sol', 'return uint256(uint48(v.expiry)) << 160;', 'return 0;'),
]
out = []
for name, f, old, new in M:
    d = root / 'vendor' / 'mut'
    if d.exists(): shutil.rmtree(d)
    shutil.copytree(src, d / 'src')
    p = d / 'src' / f
    t = p.read_text()
    if old not in t:
        out.append({'mutant': name, 'result': 'MUTATION-NOT-APPLIED'}); continue
    p.write_text(t.replace(old, new, 1))
    # run the EVAL suite AND the author's own PolicyWallet suite against each mutant
    (d / 'test').mkdir(exist_ok=True)
    shutil.copy(root / 'test' / 'Eval.t.sol', d / 'test' / 'Eval.t.sol')
    shutil.copy(root.parent / 'contracts' / 'test' / 'PolicyWallet.t.sol', d / 'test' / 'PolicyWallet.t.sol')
    (d / 'foundry.toml').write_text((root / 'foundry.toml').read_text()
        .replace('@gt/=../contracts/src/', '@gt/=src/').replace('"../contracts/lib', '"../../../contracts/lib').replace('../contracts/lib', '../../../contracts/lib')
        .replace('src = "../contracts/src"', 'src = "src"').replace('test = "test"', 'test = "test"')
        .replace('allow_paths = ["../contracts"]', 'allow_paths = ["../../../contracts"]')
        .replace('runs = 256', 'runs = 64').replace('runs = 2000', 'runs = 500'))
    r = subprocess.run(['forge', 'test', '--root', str(d)], capture_output=True, text=True, cwd=d)
    txt = r.stdout + r.stderr
    killed = 'FAIL' in txt and ('[FAIL' in txt)
    comp = 'Compiler run failed' in txt
    failing = sorted({l.split('] ')[-1].split(' (')[0] for l in txt.splitlines() if l.startswith('[FAIL')})[:6]
    out.append({'mutant': name, 'result': 'COMPILE-ERROR' if comp else ('KILLED' if killed else 'SURVIVED'), 'caught_by': failing})
    print(out[-1], flush=True)
(root.parent / 'results' / 'eval' / 'mutation.json').write_text(json.dumps(out, indent=1))
print('killed', sum(o['result']=='KILLED' for o in out), '/', len(out))
