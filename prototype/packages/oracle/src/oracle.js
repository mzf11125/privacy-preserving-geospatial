import { computeGeoVerdict, extractEvidenceBundle, OracleRefusal, RULESET_VERSION } from '@geotrace/core';
import { createVerdictAttestor } from './attestor.js';

/**
 * The oracle: Layer 2 (deterministic GIS predicate) plus the signer.
 * It never trusts `bundle.claims` or `bundle.untrustedText`; the verdict comes only from geometry vs layers.
 * Implemented conjuncts: spatial (loss, forest baseline, protected) and geometry validity.
 * NOT implemented here: legality (concession) and mass balance (core/massBalance.js exists, not wired).
 */
export function createOracle({ chain, layers, datasetEpoch, wallet, ttlSeconds = 3600, now }) {
  const attestor = createVerdictAttestor({ chain, ttlSeconds, now });

  function evaluate(bundle) {
    const results = bundle.plots.map((p) => ({ plot_id: p.plot_id, ...computeGeoVerdict(p, layers.layersFor(p.geometry)) }));
    const rank = { compliant: 0, review: 1, rejected: 2 };
    const worst = results.reduce((w, r) => (rank[r.status] > rank[w.status] ? r : w), { status: 'compliant' });
    const empty = bundle.plots.length === 0;
    const status = empty ? 'rejected' : worst.status;
    const rules = empty ? [{ rule: 'no_plots' }] : results.flatMap((r) => r.rules);
    return { status, rules, results };
  }

  /** manifest -> { signed:false, refusal } | { signed:true, verdict, signature, ... } */
  async function attest(manifest, { intentOverride, allowNonPass = false } = {}) {
    const { bundle, evidenceHash } = extractEvidenceBundle(manifest);
    const intent = { ...bundle.intent, ...intentOverride };
    const geo = evaluate(bundle);
    try {
      const out = await attestor.signComplianceVerdict(geo, {
        verifyingContract: wallet, evidenceHash, intent, rulesetVersion: RULESET_VERSION, datasetEpoch, allowNonPass,
      });
      return { signed: true, geo, evidenceHash, intent, ...out };
    } catch (e) {
      if (e instanceof OracleRefusal) return { signed: false, geo, evidenceHash, intent, refusal: { verdict: e.verdict, reasons: [...new Set(e.reasons)] } };
      throw e;
    }
  }
  return { attest, evaluate };
}
