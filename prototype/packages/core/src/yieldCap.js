import { hasGeometry, normalizeGeometry, polygonAreaHa } from './geometry.js';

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

/**
 * Area comes from the GIS engine (geodesic on WGS84, polygonAreaHa), never from the declared area.
 * plots: [{ plot_id, geometry, ageClass }]. A plot with no usable geometry or an unknown age class
 * contributes 0 to the cap and is listed in `unrated`, so the caller can fail closed.
 */
export function computeYieldCap(plots, params = {}) {
  const p = { ...DEFAULT_YIELD_PARAMS, ...params, yieldTPerHaYear: { ...DEFAULT_YIELD_PARAMS.yieldTPerHaYear, ...params.yieldTPerHaYear } };
  for (const [name, v] of [['extractionFactor', p.extractionFactor], ['periodYears', p.periodYears]]) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  for (const [cls, y] of Object.entries(p.yieldTPerHaYear)) {
    if (!Number.isFinite(y) || y < 0) throw new RangeError(`yield for ${cls} must be a non-negative number`);
  }
  const perPlot = [];
  const unrated = [];
  let capKg = 0;
  for (const plot of plots) {
    const geom = hasGeometry(plot.geometry) ? normalizeGeometry(plot.geometry) : null;
    const areaHa = geom ? polygonAreaHa(geom) : 0;
    const yph = Object.hasOwn(p.yieldTPerHaYear, plot.ageClass) ? p.yieldTPerHaYear[plot.ageClass] : null;
    if (!geom) unrated.push({ plot_id: plot.plot_id, why: 'no_geometry' });
    else if (yph === null) unrated.push({ plot_id: plot.plot_id, why: 'unknown_age_class' });
    const kg = yph === null ? 0 : areaHa * yph * KG_PER_T * p.extractionFactor * p.periodYears;
    perPlot.push({ plot_id: plot.plot_id, areaHa, ageClass: plot.ageClass ?? null, capKg: kg });
    capKg += kg;
  }
  return { capKg, perPlot, unrated, params: p };
}

/** Production limb: claimedKg <= cap. Exactly at the cap passes. */
export function checkProduction(claimedKg, cap) {
  if (!Number.isFinite(claimedKg) || claimedKg < 0) throw new RangeError('claimedKg must be a non-negative number');
  return { claimedKg, capKg: cap.capKg, ok: claimedKg <= cap.capKg };
}
