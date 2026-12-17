import * as core from '@geotrace/core';

const { assertAnchorableDossier, buildDossierAttestationTypedData, shipmentIdHash } = core;

/**
 * Attestor for the dossier hash anchor. The core check runs before any
 * signature is produced: an unapproved dossier, an approval by a key outside
 * the approver list, the oracle key as approver, or a dossier changed after
 * approval all stop the anchor here. The AttestationLedger contract itself
 * only verifies the attestor signature and does not know the approver list,
 * so the approver check is the attestor's responsibility and is listed as a
 * limitation in the paper.
 */
export function createDossierAttestor({
  chain, approvers = [], oracleAddress, chainId, verifyingContract,
}) {
  async function signDossierAnchor(dossier, { shipmentId, salt, shipmentIdHashValue, verdict, deadline }) {
    await assertAnchorableDossier(dossier, { approvers, oracleAddress, chainId, verifyingContract });
    if (!chain.attestorAddress) throw new Error('attestor key is not configured');
    if (!shipmentIdHashValue && (!shipmentId || !salt)) {
      throw new Error('shipmentId and salt, or shipmentIdHashValue, are required');
    }
    const input = {
      dossierHash: dossier.dossier_hash,
      shipmentIdHash: shipmentIdHashValue ?? shipmentIdHash(shipmentId, salt),
      verdict,
      deadline,
    };
    const typed = buildDossierAttestationTypedData(input, { chainId, verifyingContract });
    const signature = await chain.signTypedData(typed);
    return { input, signature, signer: chain.attestorAddress, domain: typed.domain };
  }
  return { signDossierAnchor };
}
