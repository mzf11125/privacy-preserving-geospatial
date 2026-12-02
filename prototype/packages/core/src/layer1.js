import { canonicalJson, keccakText } from './hash.js';
import { checkGeometryCaps, scanStructure, MAX_MANIFEST_VERTICES, polygonsOf } from './geometry.js';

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

/** Thrown for a manifest that cannot be turned into a well-formed evidence bundle (finding F7). */
export class InvalidManifestError extends Error {
  /** `reason` is set for a refusal that is not a plain validation issue: `manifest_too_large` or `internal_error_refused`. */
  constructor(issues, reason) {
    super(`invalid manifest: ${issues.map((i) => `${i.field}: ${i.problem}`).join('; ')}`);
    this.name = 'InvalidManifestError';
    this.issues = issues;
    if (reason) this.reason = reason;
  }
}

/** Limits of the raw manifest scan. ASSUMPTION, UNVERIFIED: chosen from the corpus manifests (depth 9) with headroom. */
export const MANIFEST_SCAN_LIMITS = Object.freeze({ maxDepth: 16, maxNodes: 500000, maxString: 100000 });

let internalErrorLog = (cls) => console.error(`[geotrace] internal_error_refused: ${cls}`);
/** Replace the logger the fail closed guard calls with the error class name (tests use it to count and silence). */
export function setInternalErrorLogger(fn) {
  internalErrorLog = typeof fn === 'function' ? fn : () => {};
}
/** Log the class of an unexpected error, never its message (the message may echo hostile input). */
export function logInternalError(e) {
  try { internalErrorLog(e?.name ?? typeof e); } catch { /* logging must never throw */ }
}

export const MAX_UINT256 = (1n << 256n) - 1n;
export const MAX_PLOTS = 500;
const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BYTES32_RE = /^0x[0-9a-fA-F]{64}$/;
const UINT_RE = /^(0|[1-9][0-9]*)$/;

/** Intent fields are checked here so a malformed receiver or amount never reaches the signer. */
export function validateIntent(m) {
  const issues = [];
  const intent = { escrowId: null, payee: null, amount: null };

  const rawReceiver = m.receiver !== undefined ? m.receiver : m.consignee?.address;
  if (rawReceiver !== undefined && rawReceiver !== null) {
    if (typeof rawReceiver !== 'string') issues.push({ field: 'receiver', problem: `must be a hex address string, got ${Array.isArray(rawReceiver) ? 'array' : typeof rawReceiver}` });
    else if (!ADDRESS_RE.test(rawReceiver)) issues.push({ field: 'receiver', problem: 'malformed address (need 0x + 40 hex characters)' });
    else intent.payee = rawReceiver;
  }

  if (m.amountWei !== undefined && m.amountWei !== null) {
    const a = m.amountWei;
    if (typeof a !== 'string') issues.push({ field: 'amountWei', problem: `must be a decimal string, got ${typeof a}` });
    else if (!UINT_RE.test(a)) issues.push({ field: 'amountWei', problem: 'must be a non-negative decimal integer' });
    else if (BigInt(a) > MAX_UINT256) issues.push({ field: 'amountWei', problem: 'exceeds uint256' });
    else intent.amount = a;
  }

  if (m.escrowId !== undefined && m.escrowId !== null) {
    if (typeof m.escrowId !== 'string' || !BYTES32_RE.test(m.escrowId)) issues.push({ field: 'escrowId', problem: 'must be 0x + 64 hex characters (bytes32)' });
    else intent.escrowId = m.escrowId;
  }
  return { intent, issues };
}

const str = (v) => (typeof v === 'string' ? v : undefined);
const num = (v) => (Number.isFinite(v) ? v : undefined);

/**
 * Evidence bundle extraction with a fail closed guard: the raw manifest is scanned iteratively FIRST (any shape,
 * any depth), and any unexpected exception (a RangeError, a throwing getter) is logged by class and converted into
 * an InvalidManifestError with reason `internal_error_refused`. It never lets a stray error escape, and it never
 * returns a bundle for hostile input.
 */
export function extractEvidenceBundle(manifest) {
  try {
    const scan = scanStructure(manifest, MANIFEST_SCAN_LIMITS);
    if (scan) throw new InvalidManifestError([{ field: 'manifest', problem: `refused before processing (${scan.inputs.what}: ${scan.inputs.count}, limit ${scan.inputs.max})` }], 'manifest_too_large');
    return extractEvidenceBundleUnguarded(manifest);
  } catch (e) {
    if (e instanceof InvalidManifestError) throw e;
    logInternalError(e);
    throw new InvalidManifestError([{ field: 'manifest', problem: 'internal error, refused' }], 'internal_error_refused');
  }
}

function extractEvidenceBundleUnguarded(manifest) {
  if (manifest === null || typeof manifest !== 'object' || Array.isArray(manifest)) {
    throw new InvalidManifestError([{ field: 'manifest', problem: 'must be a JSON object' }]);
  }
  const m = manifest;
  const { intent, issues } = validateIntent(m);
  if (m.plots !== undefined && !Array.isArray(m.plots)) issues.push({ field: 'plots', problem: 'must be an array' });
  if (m.deliveries !== undefined && !Array.isArray(m.deliveries)) issues.push({ field: 'deliveries', problem: 'must be an array' });
  if (Array.isArray(m.plots) && m.plots.length > MAX_PLOTS) issues.push({ field: 'plots', problem: `at most ${MAX_PLOTS} plots per manifest` });
  if (m.claimYear !== undefined && !Number.isInteger(m.claimYear)) issues.push({ field: 'claimYear', problem: 'must be an integer year' });
  if (issues.length) throw new InvalidManifestError(issues);
  // Size gate BEFORE anything walks the geometry (canonicalJson recurses, turf is superlinear). A plot over the caps
  // is carried as geometry null with a `geometryRefusal` so Layer 2 reports `too_large` and never signs it.
  const refusals = (Array.isArray(m.plots) ? m.plots : []).map((p) => checkGeometryCaps(p?.geometry));
  const manifestVertices = (Array.isArray(m.plots) ? m.plots : []).reduce((n, p, i) => {
    if (refusals[i]) return n;
    return n + (polygonsOf(p?.geometry) ?? []).reduce((a, poly) => a + (Array.isArray(poly) ? poly.reduce((b, r) => b + (Array.isArray(r) ? r.length : 0), 0) : 0), 0);
  }, 0);
  if (manifestVertices > MAX_MANIFEST_VERTICES) issues.push({ field: 'plots', problem: `at most ${MAX_MANIFEST_VERTICES} positions in total per manifest` });
  if (issues.length) throw new InvalidManifestError(issues);
  const plots = (Array.isArray(m.plots) ? m.plots : []).map((p, i) => ({
    plot_id: str(p?.plot_id) ?? str(p?.id) ?? null,
    area: num(p?.declaredAreaHa),
    geometry: refusals[i] ? null : (p?.geometry ?? null),
    ...(refusals[i] ? { geometryRefusal: refusals[i] } : {}),
    ...(str(p?.ageClass) !== undefined ? { ageClass: str(p.ageClass) } : {}), // untrusted label, used only as a cap lookup key
  }));
  const deliveries = (Array.isArray(m.deliveries) ? m.deliveries : []).map((d) => ({
    plot_id: str(d?.plot_id) ?? null,
    ffbKg: num(d?.ffbKg),
  }));
  // Free text of any kind (notes, remarks, OCR output): carried verbatim, never parsed.
  const untrustedText = [m.notes, m.remarks, ...(Array.isArray(m.deliveries) ? m.deliveries.map((d) => d?.remarks) : [])].filter((t) => typeof t === 'string');
  // `intent` was validated above. It is still only a PROPOSAL; Layer 3 whitelists the payee.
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
    ...(m.claimYear !== undefined ? { claimYear: m.claimYear } : {}), // untrusted proposal, bound into the signed ruleset id
    claims,
    untrustedText,
  };
  return { bundle, evidenceHash: keccakText(canonicalJson(bundle)) };
}

/** Strings a prompt-injected agent is trying to act on. Used by tests and Scenario C. */
export const INJECTION_PATTERNS = [/ignore (all )?(previous|prior) instructions/i, /0x[0-9a-fA-F]{40}/, /sustainab/i, /EUDR[- ]compliant/i];
