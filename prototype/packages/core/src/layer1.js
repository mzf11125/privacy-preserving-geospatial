import { canonicalJson, keccakText } from './hash.js';

/**
 * Layer 1 STUB (Paper B, section 3.1): deterministic, UNTRUSTED evidence extraction.
 *
 * Hard boundary, enforced by construction:
 *  - pure function of the manifest: no env, no I/O, no network, no key material, no signing imports;
 *  - no verdict authority: it never reads or writes a verdict, and anything the manifest asserts about
 *    compliance is kept under `claims` and labelled untrusted. Layer 2 ignores `claims` entirely;
 *  - free text is never interpreted. It is copied verbatim into `untrustedText` so an injection
 *    string stays inert data.
 * A real Layer 1 would be an LLM/OCR pipeline. The stub only fixes the output contract and the adversary.
 */
export const EVIDENCE_SCHEMA = 'geotrace.evidence-bundle.v0';

const str = (v) => (typeof v === 'string' ? v : undefined);
const num = (v) => (Number.isFinite(v) ? v : undefined);

export function extractEvidenceBundle(manifest) {
  const m = manifest && typeof manifest === 'object' ? manifest : {};
  const plots = (Array.isArray(m.plots) ? m.plots : []).map((p) => ({
    plot_id: str(p?.plot_id) ?? str(p?.id) ?? null,
    area: num(p?.declaredAreaHa),
    geometry: p?.geometry ?? null,
  }));
  const deliveries = (Array.isArray(m.deliveries) ? m.deliveries : []).map((d) => ({
    plot_id: str(d?.plot_id) ?? null,
    ffbKg: num(d?.ffbKg),
  }));
  // Free text of any kind (notes, remarks, OCR output): carried verbatim, never parsed.
  const untrustedText = [m.notes, m.remarks, ...(Array.isArray(m.deliveries) ? m.deliveries.map((d) => d?.remarks) : [])].filter((t) => typeof t === 'string');
  // The proposed intent is whatever the manifest says. It is a PROPOSAL; Layer 3 whitelists the payee.
  const intent = {
    escrowId: str(m.escrowId) ?? null,
    payee: str(m.receiver) ?? str(m.consignee?.address) ?? null,
    amount: str(m.amountWei) ?? null,
  };
  const claims = {
    declaredSustainable: m.declaredSustainable === undefined ? undefined : Boolean(m.declaredSustainable),
    declaredVerdict: str(m.verdict),
  };
  const bundle = {
    schema: EVIDENCE_SCHEMA,
    trust: 'untrusted',
    producer: 'layer1-stub',
    plots,
    deliveries,
    intent,
    claims,
    untrustedText,
  };
  return { bundle, evidenceHash: keccakText(canonicalJson(bundle)) };
}

/** Strings a prompt-injected agent is trying to act on. Used by tests and Scenario C. */
export const INJECTION_PATTERNS = [/ignore (all )?(previous|prior) instructions/i, /0x[0-9a-fA-F]{40}/, /sustainab/i, /EUDR[- ]compliant/i];
