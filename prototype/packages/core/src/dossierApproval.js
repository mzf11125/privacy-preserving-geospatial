import { privateKeyToAccount } from 'viem/accounts';
import { EIP712_DEFINITION, typedDataDigest, recoverAttestationSigner } from './eip712.js';
import { dossierHashValid } from './dossier.js';

/**
 * Dossier approval by an operator's named compliance officer.
 *
 * The operator (the exporter placing the shipment) carries the EUDR due
 * diligence duty. Approval is an EIP-712 signature over dossier_hash, so any
 * later change to the dossier breaks the approval. Only addresses on the
 * approver list may sign, and the oracle key (which signs verdicts) may not,
 * so the two duties stay separate. Approval is workflow state and is excluded
 * from dossier_hash. The on chain AttestationLedger only knows the attestor
 * key; it does not check the approver signature. That check is made here in
 * core before the attestor signs the anchor.
 */
export const APPROVAL_DOMAIN = { name: 'GeoTraceDossierApproval', version: '1' };
// Shared interface with the contracts task:
// DossierApproval(bytes32 dossierHash,address approver,uint256 deadline)
export const DOSSIER_APPROVAL_TYPES = {
  DossierApproval: [
    { name: 'dossierHash', type: 'bytes32' },
    { name: 'approver', type: 'address' },
    { name: 'deadline', type: 'uint256' },
  ],
};

const norm = (a) => String(a || '').toLowerCase();
export const approvalDeadline = (dossier) => Math.floor(Date.parse(dossier.approved_at || 0) / 1000);

export function buildDossierApprovalTypedData(dossier, { chainId, verifyingContract, deadline }) {
  return {
    domain: { ...APPROVAL_DOMAIN, chainId, verifyingContract },
    types: DOSSIER_APPROVAL_TYPES,
    primaryType: 'DossierApproval',
    message: {
      dossierHash: dossier.dossier_hash,
      approver: dossier.approved_by,
      deadline: BigInt(deadline ?? approvalDeadline(dossier)),
    },
  };
}

function approvalChecks(dossier, { approvers = [], oracleAddress }) {
  if (!dossierHashValid(dossier)) return 'dossier hash no longer matches its content';
  if (dossier.approval_status !== 'Approved') return 'dossier is not approved';
  if (!dossier.approved_by) return 'approver is missing';
  if (!dossier.approved_at) return 'approval time is missing';
  if (!dossier.approval_signature) return 'approval signature is missing';
  if (!approvers.map(norm).includes(norm(dossier.approved_by))) return 'approver is not on the approver list';
  if (oracleAddress && norm(dossier.approved_by) === norm(oracleAddress)) return 'oracle key may not approve a dossier';
  return null;
}

/** Sign a finalised dossier as the operator's compliance officer. */
export async function approveDossier(dossier, {
  privateKey, approvers = [], oracleAddress, chainId, verifyingContract,
  now = () => new Date(),
}) {
  const account = privateKeyToAccount(privateKey);
  if (!approvers.map(norm).includes(norm(account.address))) throw new Error('signer is not on the approver list');
  if (oracleAddress && norm(account.address) === norm(oracleAddress)) throw new Error('oracle key may not approve a dossier');
  if (dossier.approval_status === 'Rejected') throw new Error('a rejected dossier must be rebuilt before approval');
  if (!dossierHashValid(dossier)) throw new Error('dossier hash no longer matches its content');
  const approvedAt = now();
  const pending = { ...dossier, approved_by: account.address, approved_at: approvedAt.toISOString() };
  const typed = buildDossierApprovalTypedData(pending, {
    chainId, verifyingContract, deadline: Math.floor(approvedAt.getTime() / 1000),
  });
  const signature = await account.signTypedData(typed);
  return {
    ...pending,
    approval_status: 'Approved',
    approval_signature: signature,
    approval_digest: typedDataDigest(typed),
  };
}

/** Check approval without throwing. Returns { valid, reason }. */
export async function verifyDossierApproval(dossier, opts) {
  const reason = approvalChecks(dossier, opts);
  if (reason) return { valid: false, reason };
  const typed = buildDossierApprovalTypedData(dossier, opts);
  let signer;
  try {
    signer = await recoverAttestationSigner(typed, dossier.approval_signature);
  } catch {
    return { valid: false, reason: 'approval signature is unreadable' };
  }
  if (norm(signer) !== norm(dossier.approved_by)) return { valid: false, reason: 'approval signature does not match the approver' };
  return { valid: true, reason: null };
}

/** Core gate used before an attestor signs the on chain anchor. */
export async function assertAnchorableDossier(dossier, opts) {
  const { valid, reason } = await verifyDossierApproval(dossier, opts);
  if (!valid) throw new Error(`dossier cannot be anchored: ${reason}`);
  return true;
}
