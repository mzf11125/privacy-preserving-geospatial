import { computeGeoVerdict, computeYieldCap, checkProduction, extractEvidenceBundle, OracleRefusal, yieldRulesetId } from '@geotrace/core';
import { createVerdictAttestor } from './attestor.js';

/**
 * The oracle: Layer 2 (deterministic GIS predicate) plus the signer.
 * It never trusts `bundle.claims` or `bundle.untrustedText`; the verdict comes only from geometry vs layers.
 * Implemented conjuncts: spatial (loss, forest baseline, protected) and geometry validity.
 * Production limb (mass balance): claimed FFB kg must not exceed core/yieldCap.js cap. It is FOLDED into the
 * same verdict (Pass only if spatial AND production hold), so the EIP-712 typehash is unchanged.
 * Default cap parameters are UNVERIFIED assumptions, see prototype/YIELD-REPORT.md.
 * NOT implemented here: legality (concession). core/massBalance.js (the ledger) is still not wired.
 */
export function createOracle({ chain, layers, datasetEpoch, wallet, ttlSeconds = 3600, now, yieldParams }) {
  const effectiveYieldParams = layers?.ageDataset && !yieldParams?.ageDataset
    ? { ...yieldParams, ageDataset: layers.ageDataset }
    : yieldParams;
  const rulesetId = yieldRulesetId(effectiveYieldParams); // throws at construction on a bad table
  const attestor = createVerdictAttestor({ chain, ttlSeconds, now });

  /** Production limb. No deliveries means no claim, so the limb is vacuous. Anything that cannot be rated
   *  (bad claim, untraceable delivery, unrated/mixed/missing derived age, declared mismatch, no geometry) is Review. */
  function evaluateProduction(bundle) {
    if (bundle.deliveries.length === 0) return { detail: null };
    const ids = new Set(bundle.plots.map((p) => p.plot_id));
    if (bundle.deliveries.some((d) => d.ffbKg === undefined || d.ffbKg < 0)) return { rule: { rule: 'production_claim_invalid' }, detail: null };
    if (bundle.deliveries.some((d) => d.plot_id === null || !ids.has(d.plot_id))) return { rule: { rule: 'production_untraceable_delivery' }, detail: null };
    const ageLookup = layers?.ageFor ? (plot, p) => layers.ageFor(plot.geometry, p) : undefined;
    const cap = computeYieldCap(bundle.plots, { ...effectiveYieldParams, ageLookup });
    const claimedKg = bundle.deliveries.reduce((s, d) => s + d.ffbKg, 0);
    const checked = checkProduction(claimedKg, cap);
    const detail = { ...checked, unrated: cap.unrated };
    if (checked.invalid) return { rule: { rule: 'production_claim_invalid' }, detail };
    if (cap.unrated.length) return { rule: { rule: 'production_plot_unrated', inputs: cap.unrated }, detail };
    if (!detail.ok) return { rule: { rule: 'production_exceeds_cap', inputs: { claimedKg, capKg: cap.capKg } }, detail };
    return { detail };
  }

  function evaluate(bundle) {
    const results = bundle.plots.map((p) => ({ plot_id: p.plot_id, ...computeGeoVerdict(p, layers.layersFor(p.geometry)) }));
    const rank = { compliant: 0, review: 1, rejected: 2 };
    const worst = results.reduce((w, r) => (rank[r.status] > rank[w.status] ? r : w), { status: 'compliant' });
    const empty = bundle.plots.length === 0;
    let status = empty ? 'rejected' : worst.status;
    const rules = empty ? [{ rule: 'no_plots' }] : results.flatMap((r) => r.rules);
    const production = evaluateProduction(bundle);
    if (production.rule) {
      rules.push(production.rule);
      if (rank[status] < rank.review) status = 'review';
    }
    return { status, rules, results, production: production.detail };
  }

  /** manifest -> { signed:false, refusal } | { signed:true, verdict, signature, ... } */
  async function attest(manifest, { intentOverride, allowNonPass = false } = {}) {
    const { bundle, evidenceHash } = extractEvidenceBundle(manifest);
    const intent = { ...bundle.intent, ...intentOverride };
    const geo = evaluate(bundle);
    try {
      const out = await attestor.signComplianceVerdict(geo, {
        verifyingContract: wallet, evidenceHash, intent, rulesetVersion: rulesetId, datasetEpoch, allowNonPass,
      });
      return { signed: true, geo, evidenceHash, intent, ...out };
    } catch (e) {
      if (e instanceof OracleRefusal) return { signed: false, geo, evidenceHash, intent, refusal: { verdict: e.verdict, reasons: [...new Set(e.reasons)] } };
      throw e;
    }
  }
  return { attest, evaluate, rulesetId };
}
