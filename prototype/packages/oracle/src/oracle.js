import { computeGeoVerdict, checkGeometryCaps, EMPTY_LAYERS, computeYieldCap, effectiveParams, checkProduction, extractEvidenceBundle, InvalidManifestError, OracleInfrastructureError, logInternalError, OracleRefusal, composeRulesetId, evaluateLegality } from '@geotrace/core';
import { createVerdictAttestor } from './attestor.js';

/**
 * The oracle: Layer 2 (deterministic GIS predicate) plus the signer.
 * It never trusts `bundle.claims` or `bundle.untrustedText`; the verdict comes only from geometry vs layers.
 * Implemented conjuncts: spatial (loss, forest baseline, protected) and geometry validity.
 * Production limb (mass balance): claimed FFB kg must not exceed core/yieldCap.js cap. It is FOLDED into the
 * same verdict (Pass only if spatial AND production hold), so the EIP-712 typehash is unchanged.
 * Default cap parameters are UNVERIFIED assumptions, see prototype/YIELD-REPORT.md.
 * Claim year: plantation age is measured at a claim year, default 2021 which is the DATASET END YEAR (not today).
 * A request can set it (`attest(manifest, { claimYear })` or the manifest field `claimYear`, the option wins). The
 * ruleset id the verdict is signed under depends on it, so a policy wallet pinned to one id accepts one claim year only.
 * A wallet pinned to the ruleset id of an earlier build reverts WrongRuleset until the timelocked rotation.
 * Legality limb (core/legality.js), OPT IN via `legality` = { id, version, sha256, featureCount, supportedRegion? } (loadLayers(...).legality):
 * a plot fully inside a protected area is Fail (unauthorized_land_use), a plot fully inside a recorded concession
 * with a legal status passes this limb (concession_proxy_match), everything else is Review. It is folded into the
 * same verdict (Pass only if spatial AND legality AND production hold). The concession layer is an INDICATIVE PROXY
 * with no legal authority, see LEGALITY-REPORT.md. Without `legality` the oracle makes NO legality claim and its
 * ruleset id carries no +LEGAL suffix, so a wallet that pins the +LEGAL id rejects it.
 * Ruleset id: composed by core/rulesetCompose.js in the fixed order YIELD (yield table, caps, claim year, Descals
 * age dataset), then FOREST (JRC baseline layer), then LOSS (Hansen loss layer, sha256 computed at load), then LEGAL (concession layer and supportedRegion), see INTEGRATION-REAL-DATA.md.
 * The supportedRegion is enforced if and only if it is bound: it is taken from `legality.supportedRegion`, or from
 * `layers.supportedRegion` when the descriptor omits it, and never enforced from the layer lookup alone.
 * core/massBalance.js (the ledger) is still not wired.
 */
/**
 * Every input the ruleset id binds, resolved from the loaded layers and the options: the effective yield params
 * (with the Descals dataset of the loaded tiles), the forest baseline descriptor, and the legality descriptor with
 * the supportedRegion taken from the descriptor or else from the layers, so the enforced region is always the bound one.
 */
export function resolveBindings({ layers, yieldParams, legality: legalityOption, forestBaseline: forestBaselineOption, lossLayer: lossLayerOption }) {
  const effectiveYieldParams = layers?.ageDataset && !yieldParams?.ageDataset
    ? { ...yieldParams, ageDataset: layers.ageDataset }
    : yieldParams;
  const forestBaseline = forestBaselineOption === undefined ? (layers?.forestBaseline ?? null) : forestBaselineOption;
  const lossLayer = lossLayerOption === undefined ? (layers?.lossLayer ?? null) : lossLayerOption;
  const legality = legalityOption
    ? { ...legalityOption, ...(legalityOption.supportedRegion || !layers?.supportedRegion ? {} : { supportedRegion: layers.supportedRegion }) }
    : null;
  return { effectiveYieldParams, forestBaseline, lossLayer, legality };
}

/** The ruleset id an oracle built from these layers and options signs under (for pinning a policy wallet before the oracle exists). */
export function oracleRulesetId({ layers, yieldParams, legality, forestBaseline, lossLayer } = {}) {
  const b = resolveBindings({ layers, yieldParams, legality, forestBaseline, lossLayer });
  return composeRulesetId({ yieldParams: b.effectiveYieldParams, forestBaseline: b.forestBaseline, lossLayer: b.lossLayer, legality: b.legality });
}

/** Wall clock budget for the per-plot geometry screening of one manifest. ASSUMPTION, UNVERIFIED: 5 s. Plots not reached
 *  inside it fail closed to Review (`evaluation_budget_exceeded`), so one manifest cannot hold the event loop for long. */
export const DEFAULT_EVALUATION_BUDGET_MS = 5000;

export function createOracle({ chain, layers, datasetEpoch, wallet, ttlSeconds = 3600, now, yieldParams, legality: legalityOption, forestBaseline: forestBaselineOption, lossLayer: lossLayerOption, evaluationBudgetMs = DEFAULT_EVALUATION_BUDGET_MS, clock = () => performance.now(), claimYearWindow }) {
  const { effectiveYieldParams, forestBaseline, lossLayer, legality } = resolveBindings({ layers, yieldParams, legality: legalityOption, forestBaseline: forestBaselineOption, lossLayer: lossLayerOption });
  const composeFor = (params) => composeRulesetId({ yieldParams: params, forestBaseline, lossLayer, legality }); // throws at construction on a bad table or descriptor
  const rulesetId = composeFor(effectiveYieldParams);
  const defaultClaimYear = effectiveParams(effectiveYieldParams).referenceYear;
  // Accepted claim year window (audit F15): from the dataset end year (the default claim year) to the current year plus one,
  // taken from the oracle clock. An operator can widen it with `claimYearWindow: { min, max }`. A year outside it is Review.
  const MIN_CLAIM_YEAR = claimYearWindow?.min ?? defaultClaimYear;
  const maxClaimYear = () => claimYearWindow?.max ?? new Date(now ? now() : Date.now()).getUTCFullYear() + 1; // read lazily, per request
  const validClaimYear = (y) => Number.isInteger(y) && y >= MIN_CLAIM_YEAR && y <= maxClaimYear();
  const idCache = new Map([[defaultClaimYear, rulesetId]]);
  const paramsFor = (claimYear) => ({ ...effectiveYieldParams, referenceYear: claimYear });
  /** Ruleset id for a claim year. The claim year is part of the signed ruleset, so a wallet pins one year. */
  const rulesetIdFor = (claimYear = defaultClaimYear) => {
    if (!idCache.has(claimYear)) idCache.set(claimYear, composeFor(paramsFor(claimYear)));
    return idCache.get(claimYear);
  };
  const attestor = createVerdictAttestor({ chain, ttlSeconds, now });

  /** Production limb. No deliveries means no claim, so the limb is vacuous. Anything that cannot be rated
   *  (bad claim, untraceable delivery, unrated/mixed/missing derived age, declared mismatch, no geometry) is Review. */
  function evaluateProduction(bundle, claimYear) {
    if (bundle.deliveries.length === 0) return { detail: null };
    if (!validClaimYear(claimYear)) return { rule: { rule: 'production_claim_year_invalid' }, detail: null };
    const ids = new Set(bundle.plots.map((p) => p.plot_id));
    if (bundle.deliveries.some((d) => d.ffbKg === undefined || d.ffbKg < 0)) return { rule: { rule: 'production_claim_invalid' }, detail: null };
    if (bundle.deliveries.some((d) => d.plot_id === null || !ids.has(d.plot_id))) return { rule: { rule: 'production_untraceable_delivery' }, detail: null };
    const ageLookup = layers?.ageFor ? (plot, p) => layers.ageFor(plot.geometry, p) : undefined;
    let cap;
    try {
      cap = computeYieldCap(bundle.plots, { ...paramsFor(claimYear), ageLookup });
    } catch {
      // computeYieldCap is written not to throw. If anything still does, the whole production limb fails closed.
      return { rule: { rule: 'production_plot_unrated', inputs: [{ plot_id: null, why: 'production_error' }] }, detail: null };
    }
    const claimedKg = bundle.deliveries.reduce((s, d) => s + d.ffbKg, 0);
    const checked = checkProduction(claimedKg, cap);
    const detail = { ...checked, unrated: cap.unrated };
    if (checked.invalid) return { rule: { rule: 'production_claim_invalid' }, detail };
    if (cap.unrated.length) return { rule: { rule: 'production_plot_unrated', inputs: cap.unrated }, detail };
    if (!detail.ok) return { rule: { rule: 'production_exceeds_cap', inputs: { claimedKg, capKg: cap.capKg } }, detail };
    return { detail };
  }

  function evaluate(bundle, { claimYear = bundle.claimYear ?? defaultClaimYear } = {}) {
    const started = clock();
    const rank = { compliant: 0, review: 1, rejected: 2 };
    const results = bundle.plots.map((p) => {
      // Hard bound on the whole manifest: one plot is bounded by the geometry caps, the sum by this budget.
      if (clock() - started > evaluationBudgetMs) return { plot_id: p.plot_id, status: 'review', rules: [{ rule: 'evaluation_budget_exceeded' }] };
      try {
        // The size caps run before the layer lookup too (layersFor reads every position of the plot).
        const oversize = p.geometryRefusal ?? checkGeometryCaps(p.geometry);
        // Lazy: a plot that the geometry rules block (too large, area above the plausible maximum, invalid) never pays for the lookup.
        let looked;
        const lookup = () => (looked ??= oversize ? EMPTY_LAYERS : layers.layersFor(p.geometry));
        const lazy = {
          get post2020Loss() { return lookup().post2020Loss; },
          get forestBaselines() { return lookup().forestBaselines; },
          get protectedAreas() { return lookup().protectedAreas; },
          get concessions() { return lookup().concessions; },
          get supportedRegion() { return lookup().supportedRegion; },
        };
        const geo = computeGeoVerdict(p, lazy);
        if (!legality || oversize) return { plot_id: p.plot_id, ...geo };
        const near = lazy;
        // an empty concession layer cannot distinguish "no concession here" from "no data", so it is unavailable
        const leg = evaluateLegality(p, {
          concessions: legality.featureCount > 0 ? near.concessions : null,
          protectedAreas: near.protectedAreas,
          ...(legality.supportedRegion && near.supportedRegion ? { supportedRegion: near.supportedRegion } : {}),
        });
        // a bound region whose features did not reach the lookup must not silently disable the check
        const regionMissing = legality.supportedRegion && !near.supportedRegion;
        const legStatus = regionMissing ? 'review' : leg.outcome === 'fail' ? 'rejected' : leg.outcome === 'review' ? 'review' : 'compliant';
        const status = rank[legStatus] > rank[geo.status] ? legStatus : geo.status;
        const legRules = regionMissing ? [{ rule: 'outside_supported_region', inputs: { reason: 'region_layer_missing' } }] : [leg.rule];
        return { plot_id: p.plot_id, ...geo, status, rules: [...geo.rules, ...legRules], legality: leg };
      } catch {
        return { plot_id: p.plot_id, status: 'review', rules: [{ rule: 'geometry_evaluation_error' }] }; // fail closed
      }
    });
    const worst = results.reduce((w, r) => (rank[r.status] > rank[w.status] ? r : w), { status: 'compliant' });
    const empty = bundle.plots.length === 0;
    let status = empty ? 'rejected' : worst.status;
    const rules = empty ? [{ rule: 'no_plots' }] : results.flatMap((r) => r.rules);
    const production = evaluateProduction(bundle, claimYear);
    if (production.rule) {
      rules.push(production.rule);
      if (rank[status] < rank.review) status = 'review';
    }
    return { status, rules, results, production: production.detail };
  }

  /** manifest -> { signed:false, refusal } | { signed:true, verdict, signature, ... }
   *  Throws InvalidManifestError (plain validation, HTTP 422) or OracleInfrastructureError (signer or internal fault, HTTP 5xx). */
  async function attest(manifest, options = {}) {
    // Fail closed guard for HOSTILE INPUT only: a manifest that cannot be extracted is refused with a reason code and
    // never signed. A plain validation problem (malformed receiver, plots not an array) is still thrown as
    // InvalidManifestError, the documented 422 contract. A signer or KMS outage, or an unexpected exception after the
    // manifest was accepted, is NOT a compliance refusal: it is thrown as OracleInfrastructureError so the HTTP layer
    // answers 5xx, and it is logged with message and stack (private sink) and counted.
    try {
      return await attestUnguarded(manifest, options);
    } catch (e) {
      if (e instanceof OracleInfrastructureError) throw e;
      if (e instanceof InvalidManifestError && !e.reason) throw e;
      const reason = e instanceof InvalidManifestError ? e.reason : 'internal_error_refused';
      if (reason === 'internal_error_refused' && !(e instanceof InvalidManifestError)) logInternalError(e);
      return { signed: false, geo: null, evidenceHash: null, intent: null, refusal: { verdict: 'Refused', reasons: [reason] } };
    }
  }

  async function attestUnguarded(manifest, { intentOverride, allowNonPass = false, claimYear } = {}) {
    const { bundle, evidenceHash } = extractEvidenceBundle(manifest); // hostile input is refused here
    let intent; let year; let geo; let signedRuleset;
    try {
      intent = { ...bundle.intent, ...intentOverride };
      year = claimYear ?? bundle.claimYear ?? defaultClaimYear; // the request option beats the untrusted manifest field
      geo = evaluate(bundle, { claimYear: year });
      signedRuleset = validClaimYear(year) ? rulesetIdFor(year) : rulesetId;
    } catch (e) {
      logInternalError(e, 'oracle_internal_error');
      throw new OracleInfrastructureError('oracle_internal_error', e);
    }
    try {
      const out = await attestor.signComplianceVerdict(geo, {
        verifyingContract: wallet, evidenceHash, intent, rulesetVersion: signedRuleset, datasetEpoch, allowNonPass,
      });
      return { signed: true, geo, evidenceHash, intent, ...out };
    } catch (e) {
      if (e instanceof OracleRefusal) return { signed: false, geo, evidenceHash, intent, refusal: { verdict: e.verdict, reasons: [...new Set(e.reasons)] } };
      logInternalError(e, 'signer_unavailable');
      throw new OracleInfrastructureError('signer_unavailable', e);
    }
  }
  return { attest, evaluate, rulesetId, rulesetIdFor, defaultClaimYear, get claimYearWindow() { return { min: MIN_CLAIM_YEAR, max: maxClaimYear() }; } };
}
