import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import {
  generateAuditorKeyPair, finalizeDossier, approveDossier,
  buildDossierAttestationTypedData, recoverAttestationSigner,
} from '@geotrace/core';
import { createDossierAttestor } from '../src/dossierAttestor.js';

const auditor = generateAuditorKeyPair();
const chainId = 31337;
const verifyingContract = '0x2222222222222222222222222222222222222222';
const attestorKey = '0x' + '11'.repeat(32);
const officerKey = '0x' + '33'.repeat(32);
const oracleKey = '0x' + '55'.repeat(32);
const attestor = privateKeyToAccount(attestorKey);
const officer = privateKeyToAccount(officerKey).address;
const opts = {
  approvers: [officer],
  oracleAddress: privateKeyToAccount(oracleKey).address,
  chainId,
  verifyingContract,
};
const chain = {
  chainId,
  attestorAddress: attestor.address,
  signTypedData: (typed) => attestor.signTypedData(typed),
};
const dossier = () => finalizeDossier({
  plots: [{ plot_id: 'P-0', area: 5, geo_verification_status: 'compliant' }],
  dossier: { dossier_id: 'D', shipment_id: 'S' },
}, 't', {
  auditors: [{ id: 'a', publicKey: auditor.publicKey, keyId: auditor.keyId }],
});
const input = { shipmentIdHashValue: '0x' + 'ab'.repeat(32), verdict: 'Pass', deadline: 4102444800 };

describe('dossier anchor requires approval', () => {
  it('an unapproved dossier cannot be anchored', async () => {
    await expect(createDossierAttestor({ chain, ...opts }).signDossierAnchor(dossier(), input))
      .rejects.toThrow(/not approved/);
  });

  it('an approved dossier is anchored by the attestor key', async () => {
    const approved = await approveDossier(dossier(), { ...opts, privateKey: officerKey });
    const result = await createDossierAttestor({ chain, ...opts }).signDossierAnchor(approved, input);
    expect(result.signer).toBe(attestor.address);
    const typed = buildDossierAttestationTypedData(result.input, { chainId, verifyingContract });
    expect(await recoverAttestationSigner(typed, result.signature)).toBe(attestor.address);
    expect(result.input.shipmentIdHash).toBe(input.shipmentIdHashValue);
    expect(result.input.plotCount).toBeUndefined();
  });

  it('a dossier changed after approval cannot be anchored', async () => {
    const approved = await approveDossier(dossier(), { ...opts, privateKey: officerKey });
    const changed = { ...approved, rulesetVersion: 'changed' };
    await expect(createDossierAttestor({ chain, ...opts }).signDossierAnchor(changed, input))
      .rejects.toThrow(/cannot be anchored/);
  });
});
