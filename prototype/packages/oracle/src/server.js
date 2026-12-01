import { createServer } from 'node:http';

/** Minimal HTTP wrapper for the oracle (POST /attest with a manifest JSON body). Local measurement use only. */
export function createOracleServer(oracle) {
  return createServer(async (req, res) => {
    if (req.method !== 'POST' || req.url !== '/attest') { res.writeHead(404).end(); return; }
    let body = '';
    for await (const chunk of req) body += chunk;
    try {
      const r = await oracle.attest(JSON.parse(body));
      const payload = r.signed
        ? { signed: true, verdict: r.verdict, signature: r.signature, evidenceHash: r.evidenceHash }
        : { signed: false, refusal: r.refusal, evidenceHash: r.evidenceHash };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(payload, (_, v) => (typeof v === 'bigint' ? v.toString() : v)));
    } catch (e) {
      res.writeHead(500, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e.message) }));
    }
  });
}
