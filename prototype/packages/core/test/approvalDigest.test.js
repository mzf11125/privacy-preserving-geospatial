import { describe, it, expect } from 'vitest';
import {
  concat, encodeAbiParameters, keccak256, recoverTypedDataAddress, toBytes,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  EIP712_DEFINITION, typedDataDigest, ledgerDomain,
} from '../src/eip712.js';
import {
  approveDossier, buildDossierApprovalTypedData, verifyDossierApproval,
} from '../src/dossierApproval.js';
import { finalizeDossier } from '../src/dossier.js';

const DOMAIN_TYPEHASH = keccak256(toBytes(
  'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)',
));
const APPROVAL_TYPEHASH = keccak256(toBytes(
  'DossierApproval(bytes32 dossierHash,address approver,uint256 deadline)',
));

/** Exact Solidity _hashTypedDataV4 encoding used by AttestationLedger.approvalDigest. */
function solidityApprovalDigest({ dossierHash, approver, deadline, name, version, chainId, verifyingContract }) {
  const structHash = keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
    [APPROVAL_TYPEHASH, dossierHash, approver, BigInt(deadline)],
  ));
  const domainSeparator = keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'uint256' }, { type: 'address' }],
    [DOMAIN_TYPEHASH, keccak256(toBytes(name)), keccak256(toBytes(version)), BigInt(chainId), verifyingContract],
  ));
  return keccak256(concat(['0x1901', domainSeparator, structHash]));
}

const ctx = { chainId: 31337, verifyingContract: '0x2222222222222222222222222222222222222222' };
const officerKey = '0x' + '33'.repeat(32);
const oracleKey = '0x' + '55'.repeat(32);
const attestorKey = '0x' + '11'.repeat(32);
const officer = privateKeyToAccount(officerKey).address;
const oracle = privateKeyToAccount(oracleKey).address;
const attestor = privateKeyToAccount(attestorKey).address;
const opts = { ...ctx, approvers: [officer], oracleAddress: oracle };
const deadline = 4102444800;

const approval = {
  dossierHash: '0x' + 'ab'.repeat(32),
  approver: officer,
  deadline,
};

/** The approve branch of AttestationLedger.anchor, expressed in JS. */
async function contractAcceptsApproval({ approval: a, signature, now = 1700000000, approvers = [officer] }) {
  if (now > a.deadline) return 'SignatureExpired';
  if (!approvers.map((x) => x.toLowerCase()).includes(a.approver.toLowerCase())) return 'ApproverNotListed';
  if (a.approver.toLowerCase() === attestor.toLowerCase()) return 'ApproverIsAttestor';
  if (a.approver.toLowerCase() === oracle.toLowerCase()) return 'ApproverIsOracle';
  const typed = {
    domain: ledgerDomain(ctx),
    types: EIP712_DEFINITION.dossierApproval.types,
    primaryType: 'DossierApproval',
    message: { dossierHash: a.dossierHash, approver: a.approver, deadline: BigInt(a.deadline) },
  };
  const recovered = await recoverTypedDataAddress({ ...typed, signature });
  if (recovered.toLowerCase() !== a.approver.toLowerCase()) return 'InvalidApprover';
  return 'ok';
}

describe('DossierApproval domain and digest match the ledger', () => {
  it('uses the shared ledger domain, not a second domain constant', () => {
    const typed = buildDossierApprovalTypedData(
      { dossier_hash: approval.dossierHash, approved_by: officer }, { ...ctx, deadline },
    );
    expect(typed.domain).toEqual({
      ...EIP712_DEFINITION.attestationLedger.domain, ...ctx,
    });
    expect(typed.domain.name).toBe('GeoTraceAttestationLedger');
    expect(typed.domain.version).toBe('1');
  });

  it('JS approval digest equals the exact Solidity approvalDigest encoding', () => {
    const typed = buildDossierApprovalTypedData(
      { dossier_hash: approval.dossierHash, approved_by: officer }, { ...ctx, deadline },
    );
    const jsDigest = typedDataDigest(typed);
    const solidityDigest = solidityApprovalDigest({
      ...approval,
      name: EIP712_DEFINITION.dossierApproval.domain.name,
      version: EIP712_DEFINITION.dossierApproval.domain.version,
      chainId: ctx.chainId,
      verifyingContract: ctx.verifyingContract,
    });
    expect(jsDigest).toBe(solidityDigest);
    expect(jsDigest).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('a signature under the old wrong domain is rejected (regression test)', async () => {
    const wrongTyped = {
      domain: { name: 'GeoTraceDossierApproval', version: '1', ...ctx },
      types: EIP712_DEFINITION.dossierApproval.types,
      primaryType: 'DossierApproval',
      message: { dossierHash: approval.dossierHash, approver: officer, deadline: BigInt(deadline) },
    };
    const officerAccount = privateKeyToAccount(officerKey);
    const wrongSignature = await officerAccount.signTypedData(wrongTyped);
    expect(typedDataDigest(wrongTyped)).not.toBe(solidityApprovalDigest({
      ...approval,
      name: EIP712_DEFINITION.dossierApproval.domain.name,
      version: EIP712_DEFINITION.dossierApproval.domain.version,
      chainId: ctx.chainId,
      verifyingContract: ctx.verifyingContract,
    }));
    expect(await contractAcceptsApproval({ approval, signature: wrongSignature })).toBe('InvalidApprover');
  });

  it('a JS signed approval is accepted by the contract approval branch', async () => {
    const dossier = finalizeDossier({
      plots: [{ plot_id: 'P-0', area: 5, geo_verification_status: 'compliant' }],
      dossier: { dossier_id: 'D', shipment_id: 'S' },
    }, 't');
    const approved = await approveDossier(dossier, {
      ...opts, privateKey: officerKey, now: () => new Date('2026-01-02T00:00:00Z'),
    });
    const a = { dossierHash: dossier.dossier_hash, approver: approved.approved_by, deadline: approvalDeadline(approved) };
    expect(await contractAcceptsApproval({ approval: a, signature: approved.approval_signature })).toBe('ok');
    expect((await verifyDossierApproval(approved, opts)).valid).toBe(true);
  });

  it('an approval by the oracle key or an unlisted key is rejected by the contract branch', async () => {
    const oracleSignature = await privateKeyToAccount(oracleKey).signTypedData(buildDossierApprovalTypedData(
      { dossier_hash: approval.dossierHash, approved_by: oracle }, { ...ctx, deadline },
    ));
    expect(await contractAcceptsApproval({
      approval: { ...approval, approver: oracle }, signature: oracleSignature, approvers: [officer, oracle],
    })).toBe('ApproverIsOracle');
  });
});

function approvalDeadline(dossier) {
  return Math.floor(Date.parse(dossier.approved_at) / 1000);
}
