import { createServer } from 'node:http';
import { InvalidManifestError } from '@geotrace/core';

export const DEFAULT_MAX_BODY_BYTES = 1_000_000;

const json = (res, status, obj) =>
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(obj, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));

/**
 * Minimal HTTP wrapper for the oracle (POST /attest with a manifest JSON body). Local measurement use only:
 * it has NO authentication, so it must not be exposed beyond localhost.
 * Errors are explicit: 404 unknown path, 405 wrong method, 413 body over the limit, 400 unparseable JSON,
 * 422 manifest that fails Layer 1 validation (issues listed), 500 only for an internal fault.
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
      return json(res, 500, { error: 'internal_error' });
    }
  });
}
