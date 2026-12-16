import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import {
  finalizeDossier, hashDossier, dossierHashValid,
  auditDossierCoordinates, verifyDossierCoordinates,
  assertAuditorsRegistered, DOSSIER_FIELD_CLASSIFICATION,
} from '../src/dossier.js';
import {
  generateAuditorKeyPair, auditorKeyId, encryptPlotSecret, decryptPlotSecret,
  wrapDataKeyToAuditor, unwrapDataKeyForAuditor, generateDossierDataKey,
} from '../src/auditorCrypto.js';
import {
  approveDossier, verifyDossierApproval, assertAnchorableDossier,
} from '../src/dossierApproval.js';
import { computeGeoHash } from '../src/verify.js';
import { square } from './fixtures.js';

// Tamper on the raw bytes, not on a base64 character. Changing a fixed base64
// character could decode to the same bytes when that character was already
// present. XOR on the first decoded byte is always a different ciphertext.
const tamperBytes = (base64) => {
  const raw = Buffer.from(base64, 'base64');
  if (raw.length === 0) throw new Error('empty ciphertext cannot be tampered');
  raw[0] ^= 0x01;
  return raw.toString('base64');
};

const auditorA = generateAuditorKeyPair();
const auditorB = generateAuditorKeyPair();
const auditorC = generateAuditorKeyPair();
const registry = [
  { id: 'auditor-a', publicKey: auditorA.publicKey, active: true },
  { id: 'auditor-b', publicKey: auditorB.publicKey, active: true },
  { id: 'auditor-c', publicKey: auditorC.publicKey, active: false },
];
const auditors = [
  { id: 'auditor-a', publicKey: auditorA.publicKey, keyId: auditorA.keyId },
  { id: 'auditor-b', publicKey: auditorB.publicKey, keyId: auditorB.keyId },
];
const geometries = [square(101.5, 0.1), square(101.6, 0.2), square(101.7, 0.3)];
const plots = geometries.map((geometry, i) => ({
  plot_id: `P-${i}`,
  area: 5 + i,
  geometry,
  claimedKg: 1000 + i,
  evidence: { survey: `survey-${i}` },
  geo_verification_status: 'compliant',
  geospatial_risk_score: 5,
  onchain_geo_hash: computeGeoHash(geometry),
  evidence_hash: `0x${(i + 1).toString(16).padStart(64, '0')}`,
}));
const state = {
  plots,
  dossier: { dossier_id: 'D', shipment_id: 'SHP-SECRET-1', rulesetVersion: 'r', datasets: [] },
  supplyChain: { harvests: [{ plot_id: 'P-0', date: '2026-01-05', kg: 1000 }] },
};
const options = { auditors, auditorRegistry: registry };
const finalize = () => finalizeDossier(state, '2026-01-01T00:00:00Z', options);
const ctx = { chainId: 31337, verifyingContract: '0x2222222222222222222222222222222222222222' };
const officerKey = '0x' + '33'.repeat(32);
const strangerKey = '0x' + '66'.repeat(32);
const oracleKey = '0x' + '55'.repeat(32);
const officer = privateKeyToAccount(officerKey).address;
const approvalOpts = {
  ...ctx,
  approvers: [officer, privateKeyToAccount('0x' + '44'.repeat(32)).address],
  oracleAddress: privateKeyToAccount(oracleKey).address,
};
const approvedAt = new Date('2026-01-02T00:00:00Z');

describe('auditor envelope encryption', () => {
  it('wraps one data key to two auditors and both can open the dossier', () => {
    const d = finalize();
    for (const a of [auditorA, auditorB]) {
      const report = auditDossierCoordinates(d, { auditorId: a.keyId, privateKey: a.privateKey });
      expect(report.valid).toBe(true);
      expect(report.checked).toBe(3);
      expect(report.mismatches).toEqual([]);
    }
  });

  it('a key that is not listed on the dossier cannot decrypt', () => {
    const d = finalize();
    expect(verifyDossierCoordinates(d, { auditorId: auditorC.keyId, privateKey: auditorC.privateKey })).toBe(false);
    const wrong = auditDossierCoordinates(d, { auditorId: auditorA.keyId, privateKey: auditorC.privateKey });
    expect(wrong.valid).toBe(false);
  });

  it('a tampered plot ciphertext fails authentication', () => {
    const d = finalize();
    const changed = structuredClone(d);
    changed.plots.registry[0].encryptedSecret.ciphertext = tamperBytes(changed.plots.registry[0].encryptedSecret.ciphertext);
    const report = auditDossierCoordinates(changed, { auditorId: auditorA.keyId, privateKey: auditorA.privateKey });
    expect(report.valid).toBe(false);
    expect(report.mismatches).toContain('P-0');
  });

  it('a tampered wrapped key fails authentication', () => {
    const d = finalize();
    const changed = structuredClone(d);
    changed.plots.dataKeyWrapping[0].ciphertext = tamperBytes(changed.plots.dataKeyWrapping[0].ciphertext);
    expect(verifyDossierCoordinates(changed, { auditorId: auditorA.keyId, privateKey: auditorA.privateKey })).toBe(false);
  });

  it('the dossier hash covers ciphertext and wrapped data key entries', () => {
    const d = finalize();
    expect(dossierHashValid(d)).toBe(true);
    const changed = structuredClone(d);
    changed.plots.registry[1].encryptedSecret.ciphertext = tamperBytes(changed.plots.registry[1].encryptedSecret.ciphertext);
    expect(hashDossier(changed)).not.toBe(d.dossier_hash);
    const changedWrap = structuredClone(d);
    changedWrap.plots.dataKeyWrapping[1].ciphertext = tamperBytes(changedWrap.plots.dataKeyWrapping[1].ciphertext);
    expect(hashDossier(changedWrap)).not.toBe(d.dossier_hash);
  });

  it('a deactivated auditor is refused for a new dossier', () => {
    expect(() => assertAuditorsRegistered(
      [{ id: 'auditor-c', publicKey: auditorC.publicKey, keyId: auditorC.keyId }], registry,
    )).toThrow(/deactivated/);
    expect(() => finalizeDossier(state, 't', {
      auditors: [{ id: 'auditor-c', publicKey: auditorC.publicKey, keyId: auditorC.keyId }],
      auditorRegistry: registry,
    })).toThrow(/deactivated/);
  });

  it('an auditor id outside the registry is refused', () => {
    expect(() => assertAuditorsRegistered(
      [{ id: 'unknown', publicKey: auditorC.publicKey, keyId: auditorC.keyId }], registry,
    )).toThrow(/not registered/);
  });

  it('decrypted geometry matches the dossier geoHash and the on chain commitment', () => {
    const d = finalize();
    const report = auditDossierCoordinates(d, { auditorId: auditorA.keyId, privateKey: auditorA.privateKey });
    expect(report.secretsByPlot['P-1'].geometry).toEqual(geometries[1]);
    expect(computeGeoHash(report.secretsByPlot['P-1'].geometry)).toBe(d.plots.registry[1].geoHash);
    const wrong = auditDossierCoordinates(d, {
      auditorId: auditorA.keyId,
      privateKey: auditorA.privateKey,
      onchainGeoHashes: { 'P-0': '0x' + '00'.repeat(32) },
    });
    expect(wrong.valid).toBe(false);
  });

  it('a data key envelope round trips with plot binding', () => {
    const key = generateDossierDataKey();
    const ct = encryptPlotSecret('hello', key, { dossierId: 'D', plotId: 'P-0' });
    expect(decryptPlotSecret(ct, key, { dossierId: 'D', plotId: 'P-0' })).toBe('hello');
    expect(() => decryptPlotSecret(ct, key, { dossierId: 'D', plotId: 'P-1' })).toThrow();
  });

  it('a wrapped key round trips with dossier binding', () => {
    const key = generateDossierDataKey();
    const wrapped = wrapDataKeyToAuditor(key, auditorA.publicKey, auditorA.keyId, 'D');
    expect(unwrapDataKeyForAuditor(wrapped, auditorA.privateKey, 'D')).toEqual(key);
    expect(() => unwrapDataKeyForAuditor(wrapped, auditorA.privateKey, 'OTHER')).toThrow();
    expect(auditorKeyId(auditorA.publicKey)).toBe(auditorA.keyId);
  });
});

describe('dossier field classification', () => {
  it('declares one explicit encrypted and plain field list', () => {
    expect(DOSSIER_FIELD_CLASSIFICATION.encrypted).toContain('plotCoordinates');
    expect(DOSSIER_FIELD_CLASSIFICATION.encrypted).toContain('shipmentId');
    expect(DOSSIER_FIELD_CLASSIFICATION.plain).toContain('geometryHash');
    expect(DOSSIER_FIELD_CLASSIFICATION.plain).toContain('auditorIds');
  });

  it('hides encrypted values from the plain JSON', () => {
    const d = finalize();
    const json = JSON.stringify(d);
    for (const g of geometries) {
      expect(json).not.toContain(String(g.coordinates[0][0][0]));
      expect(json).not.toContain(String(g.coordinates[0][0][1]));
    }
    expect(json).not.toContain('SHP-SECRET-1');
    expect(json).not.toContain('2026-01-05');
    expect(d.shipment_id).toBeUndefined();
    expect(d.plots.registry[0].area).toBeUndefined();
    expect(d.plots.registry[0].geometry).toBeUndefined();
    expect(d.plots.registry[0].claimedKg).toBeUndefined();
    expect(d.plots.registry[0].harvests).toBeUndefined();
    expect(json).toContain('encryptedSecret');
    expect(json).toContain('geoHash');
  });

  it('keeps every plain field present', () => {
    const d = finalize();
    expect(d.plots.auditorIds).toEqual(['auditor-a', 'auditor-b']);
    expect(d.plots.registry[0].geoHash).toBe(plots[0].onchain_geo_hash);
    expect(d.plots.registry[0].evidenceHash).toBe(plots[0].evidence_hash);
    expect(d.rulesetVersion).toBe('r');
    expect(d.approval_status).toBe('Pending');
  });

  it('an auditor reads quantity and harvest dates that match the manifest', () => {
    const d = finalize();
    const report = auditDossierCoordinates(d, { auditorId: auditorA.keyId, privateKey: auditorA.privateKey });
    expect(report.secretsByPlot['P-0'].claimedKg).toBe(1000);
    expect(report.secretsByPlot['P-0'].harvests).toEqual(state.supplyChain.harvests);
    expect(report.claimedKgTotal).toBe(3003);
    expect(report.shipmentSecret.shipmentId).toBe('SHP-SECRET-1');
  });

  it('no encrypted field value from the 67 corpus plots appears in plain JSON', () => {
    const corpus = JSON.parse(readFileSync(new URL('../../../data/corpus/corpus.geojson', import.meta.url), 'utf8'));
    expect(corpus.features).toHaveLength(67);
    const corpusState = {
      plots: corpus.features.map((f) => ({
        plot_id: f.properties.id,
        area: 5,
        geometry: f.geometry,
        claimedKg: 100,
        geo_verification_status: 'compliant',
        onchain_geo_hash: computeGeoHash(f.geometry),
      })),
      dossier: { dossier_id: 'C67', shipment_id: 'SHP-CORPUS', rulesetVersion: 'r', datasets: [] },
    };
    const json = JSON.stringify(finalizeDossier(corpusState, 't', options));
    expect(json).not.toContain('SHP-CORPUS');
    for (const f of corpus.features.slice(0, 5)) {
      const [lng, lat] = f.geometry.coordinates[0][0];
      expect(json).not.toContain(String(lng));
      expect(json).not.toContain(String(lat));
    }
  });
});

describe('compliance officer approval and anchored dossier', () => {
  it('an unapproved dossier cannot be anchored', async () => {
    await expect(assertAnchorableDossier(finalize(), approvalOpts)).rejects.toThrow(/not approved/);
  });

  it('an approval by a key not on the approver list fails', async () => {
    await expect(approveDossier(finalize(), {
      ...approvalOpts, privateKey: strangerKey, now: () => approvedAt,
    })).rejects.toThrow(/not on the approver list/);
  });

  it('the oracle key cannot approve', async () => {
    await expect(approveDossier(finalize(), {
      ...approvalOpts,
      privateKey: oracleKey,
      approvers: [privateKeyToAccount(oracleKey).address],
      now: () => approvedAt,
    })).rejects.toThrow(/oracle key/);
  });

  it('a dossier changed after approval invalidates the approval', async () => {
    const approved = await approveDossier(finalize(), { ...approvalOpts, privateKey: officerKey, now: () => approvedAt });
    expect((await verifyDossierApproval(approved, approvalOpts)).valid).toBe(true);
    const changed = { ...approved, rulesetVersion: 'changed' };
    expect((await verifyDossierApproval(changed, approvalOpts)).valid).toBe(false);
    await expect(assertAnchorableDossier(changed, approvalOpts)).rejects.toThrow();
  });

  it('a valid approval verifies, leaves the hash unchanged and permits the anchor', async () => {
    const d = finalize();
    const approved = await approveDossier(d, { ...approvalOpts, privateKey: officerKey, now: () => approvedAt });
    expect(hashDossier(approved)).toBe(d.dossier_hash);
    expect(approved.approved_by).toBe(officer);
    expect(approved.approved_at).toBe(approvedAt.toISOString());
    expect((await verifyDossierApproval(approved, approvalOpts)).valid).toBe(true);
    expect(await assertAnchorableDossier(approved, approvalOpts)).toBe(true);
  });
});
