import {
  buildComplianceVerdict, buildComplianceVerdictTypedData, recoverVerdictSigner,
} from '@geotrace/core';

/**
 * Signer for EUDRComplianceVerdict. Same shape as createAttestor in the GeoTrace API
 * (packages/api-services/src/services/attestor.js): a `chain` object exposing chainId, attestorAddress
 * and signTypedData, so the two can be merged later. Throws OracleRefusal (from core) for non-Pass results.
 */
export function createVerdictAttestor({ chain, ttlSeconds = 3600, now = () => Date.now() }) {
  async function signComplianceVerdict(geoResult, { verifyingContract, evidenceHash, intent, rulesetVersion, datasetEpoch, expiry, allowNonPass = false }) {
    if (!chain.attestorAddress) throw new Error('attestor key is not configured');
    if (!verifyingContract) throw new Error('verifyingContract (the policy wallet) is required');
    const verdict = buildComplianceVerdict(geoResult, {
      evidenceHash, intent, rulesetVersion, datasetEpoch, allowNonPass,
      expiry: expiry ?? Math.floor(now() / 1000) + ttlSeconds,
    });
    const typed = buildComplianceVerdictTypedData(verdict, { chainId: chain.chainId, verifyingContract });
    const signature = await chain.signTypedData(typed);
    const signer = await recoverVerdictSigner(typed, signature);
    if (signer.toLowerCase() !== chain.attestorAddress.toLowerCase()) throw new Error('attestor self-check failed');
    return { verdict, signature, signer, domain: typed.domain };
  }
  return { signComplianceVerdict };
}
