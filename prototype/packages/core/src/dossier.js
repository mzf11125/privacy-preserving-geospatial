import { keccakJson } from './hash.js';

// Workflow state, not content: approving, attesting or anchoring a dossier must not change
// its hash. The row-level fields (approval_status and the attestation/anchor columns the API
// layers onto a dossier response) are filtered here for the same reason — a response object
// must still hash-validate against the stored content.
const UNHASHED_KEYS = [
  'dossier_hash', 'disclaimer', 'approval_status',
  'approved_by', 'approved_at', 'approval_note',
  'attested_at', 'attested_by', 'attested_deadline',
  'tx_hash', 'anchored_at',
];

/** Canonical dossier body, built from live state so the hash covers the real
 * plot registry (IDs, geometry hashes, verdicts), not a template. */
export function buildDossierBody(state, generatedAt) {
  const base = state.dossier || {};
  const plots = [...state.plots].sort((a, b) => a.plot_id.localeCompare(b.plot_id));
  return {
    dossier_id: base.dossier_id,
    shipment_id: base.shipment_id,
    product: base.product,
    productionCountry: base.productionCountry,
    plots: {
      count: plots.length,
      rawCoordinatesDisclosure: false,
      registry: plots.map(p => ({
        plot_id: p.plot_id,
        area: p.area,
        status: p.geo_verification_status,
        riskScore: p.geospatial_risk_score,
        geoHash: p.onchain_geo_hash || null,
        evidenceHash: p.evidence_hash || null,
        onchain: Boolean(p.onchain_tx || p.onchain),
      })),
    },
    checks: {
      deforestationFree: !plots.some(p => p.geo_verification_status === 'rejected'),
      reviewPlots: plots.filter(p => p.geo_verification_status === 'review').length,
      unknownSources: 0,
    },
    rulesetVersion: base.rulesetVersion,
    datasets: base.datasets || [],
    generatedAt,
    approval_status: base.approval_status || 'Pending',
  };
}

/** keccak256 of the canonical JSON of the dossier (minus the hash itself). */
export function hashDossier(dossier) {
  const body = Object.fromEntries(Object.entries(dossier).filter(([k]) => !UNHASHED_KEYS.includes(k)));
  return keccakJson(body);
}

export function finalizeDossier(state, generatedAt = new Date().toISOString()) {
  const body = buildDossierBody(state, generatedAt);
  return { ...body, dossier_hash: hashDossier(body) };
}

/** True when the stored hash still matches the dossier's contents. */
export function dossierHashValid(dossier) {
  return Boolean(dossier?.dossier_hash) && hashDossier(dossier) === dossier.dossier_hash;
}
