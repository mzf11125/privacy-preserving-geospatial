import { createServer } from 'node:http';
import { InvalidManifestError, OracleInfrastructureError, logInternalError } from '@geotrace/core';

export const DEFAULT_MAX_BODY_BYTES = 1_000_000;

const json = (res, status, obj) =>
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

/**
 * Minimal HTTP wrapper for the oracle (POST /attest with a manifest JSON body). Local measurement use only:
 * it has NO authentication, so it must not be exposed beyond localhost.
 * Errors are explicit: 404 unknown path, 405 wrong method, 413 body over the limit, 400 unparseable JSON,
 * 422 manifest that fails Layer 1 validation (issues listed), 503 { error: 'signer_unavailable' } when the signer or KMS failed,
 * 500 for an internal fault. Hostile input that is refused (manifest_too_large, any bad plot) is 200 with signed:false, never 5xx.
 * One hostile plot refuses the WHOLE manifest, see AGE-REPORT.md.
 */
export function createOracleServer(oracle, { maxBodyBytes = DEFAULT_MAX_BODY_BYTES } = {}) {
  return createServer(async (req, res) => {
    if (req.url !== '/attest') return json(res, 404, { error: 'not_found' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method_not_allowed', allow: 'POST' });
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxBodyBytes) {
      req.resume();
      return json(res, 413, { error: 'payload_too_large', maxBytes: maxBodyBytes });
    }
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > maxBodyBytes) {
        req.destroy();
        return json(res, 413, { error: 'payload_too_large', maxBytes: maxBodyBytes });
      }
      chunks.push(chunk);
    }
    let manifest;
    try {
      manifest = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      return json(res, 400, { error: 'invalid_json' });
    }
    try {
      const r = await oracle.attest(manifest);
      return json(res, 200, r.signed
        ? { signed: true, verdict: r.verdict, signature: r.signature, evidenceHash: r.evidenceHash }
        : { signed: false, refusal: r.refusal, evidenceHash: r.evidenceHash });
    } catch (e) {
      if (e instanceof InvalidManifestError) return json(res, 422, { error: 'invalid_manifest', issues: e.issues });
      // An infrastructure fault is never a 200 Refused: 503 for a signer or KMS outage (retryable), 500 for an internal fault.
      if (e instanceof OracleInfrastructureError) return json(res, e.reason === 'signer_unavailable' ? 503 : 500, { error: e.reason });
      logInternalError(e, 'oracle_internal_error');
      return json(res, 500, { error: 'internal_error' });
    }
  });
}
