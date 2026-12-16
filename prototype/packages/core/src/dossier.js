import { randomBytes } from 'node:crypto';
import { keccakJson, canonicalJson } from './hash.js';
import {
  generateDossierDataKey, encryptPlotSecret, decryptPlotSecret,
  wrapDataKeyToAuditor, unwrapDataKeyForAuditor,
} from './auditorCrypto.js';
import { computeGeoHash } from './verify.js';

// Workflow state, not content: approving, attesting or anchoring a dossier must not change
// its hash. The row-level fields (approval_status and the attestation/anchor columns the API
// layers onto a dossier response) are filtered here for the same reason — a response object
// must still hash-validate against the stored content. The approval signature is workflow
// state too: it signs the hash, so it must not be part of the hash it signs.
const UNHASHED_KEYS = [
  'dossier_hash', 'disclaimer', 'approval_status',
  'approved_by', 'approved_at', 'approval_note', 'approval_signature', 'approval_digest',
  'attested_at', 'attested_by', 'attested_deadline',
  'tx_hash', 'anchored_at',
];

/**
 * Single source of truth for the dossier field split. Anything that can reveal
 * a location, a supplier or a trade volume is encrypted to the listed auditors.
 * Anything needed to verify stays plain. The whole dossier, plain fields plus
 * ciphertext plus the wrapped data key entries, is covered by dossier_hash.
 */
export const DOSSIER_FIELD_CLASSIFICATION = {
  encrypted: [
    'plotCoordinates', 'plotPolygon', 'harvestRecords', 'claimedKgPerPlot',
    'claimedKgTotal', 'plotArea', 'evidenceContent', 'shipmentId', 'shipmentSalt',
  ],
  plain: [
    'plotId', 'verdict', 'riskScore', 'geometryHash', 'evidenceHash',
    'rulesetVersion', 'datasets', 'approval', 'auditorIds',
  ],
};

/**
 * Plot coordinates, claimed FFB quantity and harvest dates are sensitive.
 * They are stored only in AES-256-GCM ciphertext inside the dossier, encrypted
 * with one data key per dossier. That key is wrapped to each chosen auditor.
 * Ciphertext and wrapped keys are in the hashed body, so dossier_hash, and the
 * on chain anchor, commit to them. The secrets and the key are never on chain:
 * a public chain is permanent, so a later key leak would expose every plot.
 */
export function buildDossierBody(state, generatedAt, options = {}) {
  const base = state.dossier || {};
  const auditors = options.auditors || [];
  const registry = options.auditorRegistry || null;
  if (registry) assertAuditorsRegistered(auditors, registry);
  const plots = [...state.plots].sort((a, b) => a.plot_id.localeCompare(b.plot_id));
  const dossierId = base.dossier_id;
  const dataKey = auditors.length ? generateDossierDataKey() : null;
  const harvests = state.supplyChain?.harvests || [];
  const registryRows = plots.map((p) => {
    const secret = {
      geometry: p.geometry || null,
      area: p.area ?? null,
      claimedKg: p.claimedKg ?? null,
      harvests: harvests.filter((h) => h.plot_id === p.plot_id),
      evidenceContent: p.evidence || null,
    };
    return {
      plot_id: p.plot_id,
      status: p.geo_verification_status,
      riskScore: p.geospatial_risk_score,
      geoHash: p.onchain_geo_hash || null,
      evidenceHash: p.evidence_hash || null,
      onchain: Boolean(p.onchain_tx || p.onchain),
      auditorKeyIds: auditors.map((a) => a.keyId),
      encryptedSecret: dataKey
        ? encryptPlotSecret(canonicalJson(secret), dataKey, { dossierId, plotId: p.plot_id })
        : null,
    };
  });
  const totalKg = plots.reduce((sum, p) => sum + Number(p.claimedKg || 0), 0);
  const shipmentSalt = auditors.length ? randomBytes(16).toString('hex') : null;
  const shipmentSecret = canonicalJson({
    shipmentId: base.shipment_id,
    shipmentSalt,
    claimedKgTotal: totalKg,
  });
  const body = {
    dossier_id: dossierId,
    product: base.product,
    productionCountry: base.productionCountry,
    plots: {
      count: plots.length,
      rawCoordinatesDisclosure: false,
      auditorIds: auditors.map((a) => a.id),
      auditorKeyIds: auditors.map((a) => a.keyId),
      dataKeyWrapping: dataKey
        ? auditors.map((a) => wrapDataKeyToAuditor(dataKey, a.publicKey, a.keyId, dossierId))
        : [],
      encryptedShipmentSecret: dataKey
        ? encryptPlotSecret(shipmentSecret, dataKey, { dossierId, plotId: 'SHIPMENT' })
        : null,
      registry: registryRows,
    },
    checks: {
      deforestationFree: !plots.some((p) => p.geo_verification_status === 'rejected'),
      reviewPlots: plots.filter((p) => p.geo_verification_status === 'review').length,
      unknownSources: 0,
    },
    rulesetVersion: base.rulesetVersion,
    datasets: base.datasets || [],
    generatedAt,
    approval_status: base.approval_status || 'Pending',
  };
  return body;
}

/** Owner managed on chain auditor registry guard, mirrored in core. */
export function assertAuditorsRegistered(auditors, registry) {
  for (const a of auditors) {
    const found = registry.find((r) => r.id === a.id);
    if (!found) throw new Error(`auditor ${a.id} is not registered`);
    if (!found.active) throw new Error(`auditor ${a.id} is deactivated`);
    if (a.publicKey && found.publicKey !== a.publicKey) throw new Error(`auditor ${a.id} public key mismatch`);
  }
  return true;
}

/** keccak256 of the canonical JSON of the dossier (minus the hash itself). */
export function hashDossier(dossier) {
  const body = Object.fromEntries(Object.entries(dossier).filter(([k]) => !UNHASHED_KEYS.includes(k)));
  return keccakJson(body);
}

export function finalizeDossier(state, generatedAt = new Date().toISOString(), options = {}) {
  const body = buildDossierBody(state, generatedAt, options);
  return { ...body, dossier_hash: hashDossier(body) };
}

/** True when the stored hash still matches the dossier's contents. */
export function dossierHashValid(dossier) {
  return Boolean(dossier?.dossier_hash) && hashDossier(dossier) === dossier.dossier_hash;
}

/**
 * One registered auditor opens the dossier: unwrap the data key, decrypt every
 * plot secret, and recompute each geometry hash. `onchainGeoHashes` may supply
 * the registered hash values when the caller has them. Returns a report and
 * never throws on a hash mismatch, so an audit can list all failed plots.
 */
export function auditDossierCoordinates(dossier, { auditorId, privateKey, onchainGeoHashes } = {}) {
  const wrapped = (dossier?.plots?.dataKeyWrapping || []).find((w) => w.keyId === auditorId);
  if (!wrapped) return { valid: false, reason: 'auditor is not listed on this dossier', checked: 0, mismatches: [] };
  const dossierId = dossier.dossier_id;
  let dataKey;
  try {
    dataKey = unwrapDataKeyForAuditor(wrapped, privateKey, dossierId);
  } catch {
    return { valid: false, reason: 'auditor key cannot open this dossier', checked: 0, mismatches: [] };
  }
  const secretsByPlot = {};
  const mismatches = [];
  let checked = 0;
  for (const row of dossier.plots.registry) {
    if (!row.encryptedSecret) continue;
    checked += 1;
    let secret;
    try {
      secret = JSON.parse(decryptPlotSecret(row.encryptedSecret, dataKey, { dossierId, plotId: row.plot_id }));
    } catch {
      mismatches.push(row.plot_id);
      continue;
    }
    secretsByPlot[row.plot_id] = secret;
    const hash = secret.geometry ? computeGeoHash(secret.geometry) : null;
    const onchain = onchainGeoHashes?.[row.plot_id] ?? row.geoHash;
    if (hash !== row.geoHash || hash !== onchain) mismatches.push(row.plot_id);
  }
  let shipmentSecret = null;
  try {
    shipmentSecret = JSON.parse(decryptPlotSecret(
      dossier.plots.encryptedShipmentSecret, dataKey, { dossierId, plotId: 'SHIPMENT' },
    ));
  } catch {
    mismatches.push('SHIPMENT');
  }
  return {
    checked,
    mismatches,
    secretsByPlot,
    shipmentSecret,
    claimedKgTotal: shipmentSecret?.claimedKgTotal ?? null,
    valid: checked > 0 && mismatches.length === 0,
    reason: null,
  };
}

/** Convenience boolean form of auditDossierCoordinates. */
export function verifyDossierCoordinates(dossier, opts = {}) {
  return auditDossierCoordinates(dossier, opts).valid;
}
