import { computeGeoVerdict, computeYieldCap, checkProduction, extractEvidenceBundle, OracleRefusal, yieldRulesetId, legalityRulesetId, evaluateLegality } from '@geotrace/core';
import { createVerdictAttestor } from './attestor.js';

/**
 * The oracle: Layer 2 (deterministic GIS predicate) plus the signer.
 * It never trusts `bundle.claims` or `bundle.untrustedText`; the verdict comes only from geometry vs layers.
 * Implemented conjuncts: spatial (loss, forest baseline, protected) and geometry validity.
 * Production limb (mass balance): claimed FFB kg must not exceed core/yieldCap.js cap. It is FOLDED into the
 * same verdict (Pass only if spatial AND production hold), so the EIP-712 typehash is unchanged.
 * Default cap parameters are UNVERIFIED assumptions, see prototype/YIELD-REPORT.md.
 * Legality limb (core/legality.js), OPT IN via `legality` = { id, version, sha256, featureCount } (loadLayers(...).legality):
 * a plot fully inside a protected area is Fail (unauthorized_land_use), a plot fully inside a recorded concession
 * with a legal status passes this limb (concession_proxy_match), everything else is Review. It is folded into the
 * same verdict (Pass only if spatial AND legality AND production hold) and the layer id, version and sha256 are
 * bound into the ruleset id. The concession layer is an INDICATIVE PROXY with no legal authority, see LEGALITY-REPORT.md.
 * Without `legality` the oracle makes NO legality claim and its ruleset id carries no +LEGAL suffix, so a wallet that
 * pins the +LEGAL id rejects it. core/massBalance.js (the ledger) is still not wired.
 */
export function createOracle({ chain, layers, datasetEpoch, wallet, ttlSeconds = 3600, now, yieldParams, legality }) {
  const yieldId = yieldRulesetId(yieldParams); // throws at construction on a bad table
  const rulesetId = legality ? legalityRulesetId(yieldId, legality) : yieldId; // throws on a bad descriptor
  const attestor = createVerdictAttestor({ chain, ttlSeconds, now });

  /** Production limb. No deliveries means no claim, so the limb is vacuous. Anything that cannot be rated
   *  (bad claim, untraceable delivery, unknown age class, no geometry) is Review, which is not signable. */
  function evaluateProduction(bundle) {
    if (bundle.deliveries.length === 0) return { detail: null };
    const ids = new Set(bundle.plots.map((p) => p.plot_id));
    if (bundle.deliveries.some((d) => d.ffbKg === undefined || d.ffbKg < 0)) return { rule: { rule: 'production_claim_invalid' }, detail: null };
    if (bundle.deliveries.some((d) => d.plot_id === null || !ids.has(d.plot_id))) return { rule: { rule: 'production_untraceable_delivery' }, detail: null };
    const cap = computeYieldCap(bundle.plots, yieldParams);
    const claimedKg = bundle.deliveries.reduce((s, d) => s + d.ffbKg, 0);
    const checked = checkProduction(claimedKg, cap);
    const detail = { ...checked, unrated: cap.unrated };
    if (checked.invalid) return { rule: { rule: 'production_claim_invalid' }, detail };
    if (cap.unrated.length) return { rule: { rule: 'production_plot_unrated', inputs: cap.unrated }, detail };
    if (!detail.ok) return { rule: { rule: 'production_exceeds_cap', inputs: { claimedKg, capKg: cap.capKg } }, detail };
    return { detail };
  }

  function evaluate(bundle) {
    const rank = { compliant: 0, review: 1, rejected: 2 };
    const results = bundle.plots.map((p) => {
      const near = layers.layersFor(p.geometry);
      const geo = computeGeoVerdict(p, near);
      if (!legality) return { plot_id: p.plot_id, ...geo };
      // an empty concession layer cannot distinguish "no concession here" from "no data", so it is unavailable
      const leg = evaluateLegality(p, {
        concessions: legality.featureCount > 0 ? near.concessions : null,
        protectedAreas: near.protectedAreas,
        ...(near.supportedRegion ? { supportedRegion: near.supportedRegion } : {}),
      });
      const status = leg.outcome === 'fail' ? 'rejected' : leg.outcome === 'review' && rank[geo.status] < rank.review ? 'review' : geo.status;
      return { plot_id: p.plot_id, ...geo, status: rank[status] > rank[geo.status] ? status : geo.status, rules: [...geo.rules, leg.rule], legality: leg };
    });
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
