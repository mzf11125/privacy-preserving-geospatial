import { hasGeometry, normalizeGeometry, polygonAreaHa, polygonsIntersect, polygonsOf } from './geometry.js';
import { canonicalJson, keccakText } from './hash.js';
import { RULESET_VERSION } from './verify.js';

/**
 * Production cap, the mass balance limb of the EUDR predicate (oracle side only, never on the ZK path).
 *
 * cap(plots) = sum over plots of area_ha(P) x yieldPerHa(age class of P) x k
 *
 * Every default below is an ASSUMPTION. All are UNVERIFIED: no source was read or quoted, and none is a
 * claim of agronomic accuracy. They exist so the gate is exercised end to end, not to judge a real farm.
 * Replace them with sourced, locally calibrated values before any real use.
 */
export const DEFAULT_YIELD_PARAMS = Object.freeze({
  /** ASSUMPTION, UNVERIFIED: tonnes of fresh fruit bunches (FFB) per hectare per year, by age class. */
  yieldTPerHaYear: Object.freeze({ immature: 0, young: 10, prime: 25, old: 15 }),
  /** ASSUMPTION, UNVERIFIED: extraction factor k applied to the cap. 1 means the claim is in FFB. */
  extractionFactor: 1,
  /** ASSUMPTION, UNVERIFIED: the claim period is one year, so the cap is an annual cap. */
  periodYears: 1,
});

const KG_PER_T = 1000;
/** Hard bound on plots rated in one call, so a hostile manifest cannot make the overlap check expensive. */
export const MAX_RATED_PLOTS = 500;

function effectiveParams(params = {}) {
  const p = { ...DEFAULT_YIELD_PARAMS, ...params, yieldTPerHaYear: { ...DEFAULT_YIELD_PARAMS.yieldTPerHaYear, ...params.yieldTPerHaYear } };
  for (const [name, v] of [['extractionFactor', p.extractionFactor], ['periodYears', p.periodYears]]) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  for (const [cls, y] of Object.entries(p.yieldTPerHaYear)) {
    if (!Number.isFinite(y) || y < 0) throw new RangeError(`yield for ${cls} must be a non-negative number`);
  }
  return p;
}

/**
 * Ruleset id the oracle signs under when the production limb is configured with `params`.
 * It is the base GIS ruleset id plus a keccak hash of the canonical effective yield table, so two oracles
 * with different tables sign different bytes32 ruleset values and a wallet pin names exactly one table.
 * The contracts are untouched: they already treat the ruleset as keccak256 of an opaque id string.
 */
export function yieldRulesetId(params = {}) {
  return `${RULESET_VERSION}+YIELD:${keccakText(canonicalJson(effectiveParams(params)))}`;
}

const failClosed = (why, params) => ({ capKg: NaN, perPlot: [], unrated: [{ plot_id: null, why }], params });

/**
 * Area comes from the GIS engine (geodesic on WGS84, polygonAreaHa), never from the declared area.
 * plots: [{ plot_id, geometry, ageClass }]. ageClass is SELF-DECLARED and UNTRUSTED, it is only a lookup key.
 * A plot with no usable geometry, an unknown age class, a duplicate geometry or an overlap with another plot
 * contributes 0 to the cap and is listed in `unrated`, so the caller can fail closed. The total is NaN when
 * any intermediate or the sum is not finite, and checkProduction then refuses it.
 */
export function computeYieldCap(plots, params = {}) {
  const p = effectiveParams(params);
  if (!Array.isArray(plots)) return failClosed('plots_not_array', p);
  if (plots.length > MAX_RATED_PLOTS) return failClosed('too_many_plots', p);
  const perPlot = [];
  const unrated = [];
  const rows = plots.map((plot) => {
    const geom = hasGeometry(plot?.geometry) ? normalizeGeometry(plot.geometry) : null;
    const areaHa = geom ? polygonAreaHa(geom) : 0;
    return { plot, geom, areaHa, key: geom ? keccakText(canonicalJson(geom)) : null, bad: null };
  });
  // exact duplicates: the same normalized geometry again adds nothing
  const seen = new Map();
  rows.forEach((r, i) => {
    if (!r.geom) return;
    if (seen.has(r.key)) { r.bad = 'duplicate_geometry'; rows[seen.get(r.key)].bad ??= 'duplicate_geometry'; } else seen.set(r.key, i);
  });
  // partial overlaps between distinct geometries, bounding box prefilter then the engine's overlap test
  const boxes = rows.map((r) => (r.geom ? bbox(r.geom) : null));
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].geom || seen.get(rows[i].key) !== i) continue;
    for (let j = i + 1; j < rows.length; j++) {
      if (!rows[j].geom || seen.get(rows[j].key) !== j || !boxesTouch(boxes[i], boxes[j])) continue;
      if (polygonsIntersect(rows[i].geom, rows[j].geom)) { rows[i].bad = 'overlapping_plots'; rows[j].bad = 'overlapping_plots'; }
    }
  }
  let capKg = 0;
  for (const r of rows) {
    const { plot } = r;
    const yph = Object.hasOwn(p.yieldTPerHaYear, plot?.ageClass) ? p.yieldTPerHaYear[plot.ageClass] : null;
    if (!r.geom) unrated.push({ plot_id: plot?.plot_id ?? null, why: 'no_geometry' });
    else if (r.bad) unrated.push({ plot_id: plot?.plot_id ?? null, why: r.bad });
    else if (yph === null) unrated.push({ plot_id: plot?.plot_id ?? null, why: 'unknown_age_class' });
    const kg = r.bad || yph === null ? 0 : r.areaHa * yph * KG_PER_T * p.extractionFactor * p.periodYears;
    if (!Number.isFinite(kg) || kg < 0) unrated.push({ plot_id: plot?.plot_id ?? null, why: 'non_finite_cap' });
    perPlot.push({ plot_id: plot?.plot_id ?? null, areaHa: r.areaHa, ageClass: plot?.ageClass ?? null, capKg: kg });
    capKg += kg;
  }
  if (!Number.isFinite(capKg) && !unrated.some((u) => u.why === 'non_finite_cap')) unrated.push({ plot_id: null, why: 'non_finite_cap' });
  return { capKg: Number.isFinite(capKg) ? capKg : NaN, perPlot, unrated, params: p };
}

function bbox(geom) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polygonsOf(geom) ?? []) for (const [x, y] of poly[0] ?? []) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
}
const boxesTouch = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/**
 * Production limb: claimedKg <= cap. Exactly at the cap passes. Fails closed (ok false, never throws) on a
 * claim or cap that is not a finite non-negative number, so overflow, NaN, strings and negatives are Review.
 */
export function checkProduction(claimedKg, cap) {
  const capKg = cap?.capKg;
  const valid = typeof claimedKg === 'number' && Number.isFinite(claimedKg) && claimedKg >= 0
    && typeof capKg === 'number' && Number.isFinite(capKg) && capKg >= 0;
  return { claimedKg, capKg, ok: valid && claimedKg <= capKg, ...(valid ? {} : { invalid: true }) };
}
