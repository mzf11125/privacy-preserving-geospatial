import { hasGeometry, normalizeGeometry, polygonAreaHa, polygonsIntersect, polygonsOf } from './geometry.js';
import { canonicalJson, keccakText } from './hash.js';
import { RULESET_VERSION } from './verify.js';

/**
 * Production cap, the mass balance limb of the EUDR predicate (oracle side only, never on the ZK path).
 *
 * cap(plots) = sum over plots of area_ha(P) x yieldPerHa(derived age class of P) x k x periodYears x 1000
 *
 * Yield numbers below are ASSUMPTIONS (UNVERIFIED). Only the qualitative curve shape is cited:
 * - Monzon et al. 2023 (DOI 10.1016/j.agsy.2023.103689): peak 5-10 years, smallholder mean 13.9 t FFB/ha/yr.
 * - Zhao et al. 2023 (DOI 10.1016/j.agsy.2023.103714): Riau peak 8-9 years, held to 18, gradual decline from 19.
 *
 * Age class is DERIVED from a planting-year raster (Descals et al. 2024, DOI 10.5281/zenodo.13379129, v1.2,
 * 30 m, coverage 1990-2021). The default referenceYear (2021) is the dataset end year, NOT current; callers
 * must pass an explicit referenceYear for the claim period when rating current harvests.
 */
export const DEFAULT_AGE_DATASET = Object.freeze({
  doi: '10.5281/zenodo.13379129',
  version: 'v1.2',
  sha256: '82a0d87d5469478e6705d6eb1ba66fb5008eeb38a459ffabf89c3689dcb56f28',
});

export const DEFAULT_AGE_BUCKETS = Object.freeze({
  immatureMax: 2,
  youngMax: 7,
  primeMax: 18,
});

export const DEFAULT_YIELD_PARAMS = Object.freeze({
  /** ASSUMPTION, UNVERIFIED: tonnes of fresh fruit bunches (FFB) per hectare per year, by age class. */
  yieldTPerHaYear: Object.freeze({ immature: 0, young: 10, prime: 25, old: 15 }),
  /** ASSUMPTION, UNVERIFIED: extraction factor k applied to the cap. 1 means the claim is in FFB. */
  extractionFactor: 1,
  /** ASSUMPTION, UNVERIFIED: the claim period is one year, so the cap is an annual cap. */
  periodYears: 1,
  /** Explicit reference year for plantation age = referenceYear - plantingYear. Default 2021 = dataset end year, NOT current. */
  referenceYear: 2021,
  /** Minimum area-weighted share of palm pixels in the winning age bucket; below this, plot is mixed_age_classes (unrated). */
  minMajorityShare: 0.6,
  ageBuckets: DEFAULT_AGE_BUCKETS,
  ageDataset: DEFAULT_AGE_DATASET,
});

const KG_PER_T = 1000;
/** Hard bound on plots rated in one call, so a hostile manifest cannot make the overlap check expensive. */
export const MAX_RATED_PLOTS = 500;

export function effectiveParams(params = {}) {
  const { ageLookup: _ignoredLookup, allowSelfDeclaredAge: _ignoredAllow, ...rest } = params;
  const p = {
    ...DEFAULT_YIELD_PARAMS,
    ...rest,
    yieldTPerHaYear: { ...DEFAULT_YIELD_PARAMS.yieldTPerHaYear, ...rest.yieldTPerHaYear },
    ageBuckets: { ...DEFAULT_AGE_BUCKETS, ...rest.ageBuckets },
    ageDataset: { ...DEFAULT_AGE_DATASET, ...rest.ageDataset },
  };
  for (const [name, v] of [['extractionFactor', p.extractionFactor], ['periodYears', p.periodYears]]) {
    if (!Number.isFinite(v) || v < 0) throw new RangeError(`${name} must be a non-negative number`);
  }
  if (!Number.isInteger(p.referenceYear) || p.referenceYear < 1900 || p.referenceYear > 2200) {
    throw new RangeError('referenceYear must be an integer year in [1900, 2200]');
  }
  if (!Number.isFinite(p.minMajorityShare) || p.minMajorityShare <= 0 || p.minMajorityShare > 1) {
    throw new RangeError('minMajorityShare must be in (0, 1]');
  }
  for (const [name, v] of Object.entries(p.ageBuckets)) {
    if (!Number.isInteger(v) || v < 0) throw new RangeError(`ageBuckets.${name} must be a non-negative integer`);
  }
  if (p.ageBuckets.immatureMax >= p.ageBuckets.youngMax || p.ageBuckets.youngMax >= p.ageBuckets.primeMax) {
    throw new RangeError('ageBuckets must satisfy immatureMax < youngMax < primeMax');
  }
  for (const [cls, y] of Object.entries(p.yieldTPerHaYear)) {
    if (!Number.isFinite(y) || y < 0) throw new RangeError(`yield for ${cls} must be a non-negative number`);
  }
  return p;
}

/**
 * Ruleset id the oracle signs under when the production limb is configured with `params`.
 * Binds the yield table, age classification parameters (referenceYear, buckets, majority tolerance),
 * and the planting-year dataset provenance (DOI, version, sha256) into the on-chain bytes32 rulesetVersion.
 */
export function yieldRulesetId(params = {}) {
  return `${RULESET_VERSION}+YIELD:${keccakText(canonicalJson(effectiveParams(params)))}`;
}

/**
 * Map a calendar plantingYear and referenceYear to an age bucket:
 *   age < 0          -> null (planting year after referenceYear, fail closed)
 *   0..immatureMax   -> 'immature' (default 0..2)
 *   ..youngMax       -> 'young'    (default 3..7)
 *   ..primeMax       -> 'prime'    (default 8..18)
 *   > primeMax       -> 'old'      (default 19+)
 */
export function classifyPlantingYear(plantingYear, referenceYear = DEFAULT_YIELD_PARAMS.referenceYear, ageBuckets = DEFAULT_AGE_BUCKETS) {
  if (!Number.isInteger(plantingYear) || plantingYear <= 0) return null;
  const age = referenceYear - plantingYear;
  if (age < 0) return null;
  if (age <= ageBuckets.immatureMax) return 'immature';
  if (age <= ageBuckets.youngMax) return 'young';
  if (age <= ageBuckets.primeMax) return 'prime';
  return 'old';
}

/**
 * Aggregate area-weighted pixel samples `{ plantingYear, areaHa }` for one plot into a derived age class.
 * Fails closed (`ok: false`) if there are no palm pixels, invalid planting years dominate, or mixed ages
 * exceed `1 - minMajorityShare`.
 */
export function aggregateAgeSamples(samples, params = {}) {
  const p = effectiveParams(params);
  let palmAreaHa = 0;
  let nonPalmAreaHa = 0;
  let invalidAreaHa = 0;
  const bucketAreaHa = { immature: 0, young: 0, prime: 0, old: 0 };
  const yearAreaHa = new Map();

  for (const s of samples) {
    const a = s?.areaHa ?? 0;
    if (!Number.isFinite(a) || a <= 0) continue;
    const y = s?.plantingYear;
    if (y === 0 || y === null || y === undefined) {
      nonPalmAreaHa += a;
      continue;
    }
    const cls = classifyPlantingYear(y, p.referenceYear, p.ageBuckets);
    palmAreaHa += a;
    if (cls === null) {
      invalidAreaHa += a;
      continue;
    }
    bucketAreaHa[cls] += a;
    yearAreaHa.set(y, (yearAreaHa.get(y) ?? 0) + a);
  }

  const ageBasis = `referenceYear=${p.referenceYear} minus plantingYear (dataset ${p.ageDataset.doi} ${p.ageDataset.version})`;
  if (palmAreaHa <= 0) {
    return { ok: false, why: 'no_palm_pixels', ageClass: null, palmAreaHa: 0, nonPalmAreaHa, bucketAreaHa, referenceYear: p.referenceYear, ageBasis };
  }

  let bestBucket = null;
  let bestArea = -1;
  for (const [cls, a] of Object.entries(bucketAreaHa)) {
    if (a > bestArea) { bestArea = a; bestBucket = cls; }
  }
  if (bestArea <= 0 || invalidAreaHa > bestArea) {
    return { ok: false, why: 'invalid_planting_year', ageClass: null, palmAreaHa, nonPalmAreaHa, bucketAreaHa, referenceYear: p.referenceYear, ageBasis };
  }

  const majorityShare = bestArea / palmAreaHa;
  if (majorityShare < p.minMajorityShare) {
    return { ok: false, why: 'mixed_age_classes', ageClass: null, majorityShare, palmAreaHa, nonPalmAreaHa, bucketAreaHa, referenceYear: p.referenceYear, ageBasis };
  }

  let majorityPlantingYear = null;
  let bestYearArea = -1;
  for (const [yr, a] of yearAreaHa.entries()) {
    if (classifyPlantingYear(yr, p.referenceYear, p.ageBuckets) === bestBucket && a > bestYearArea) {
      bestYearArea = a;
      majorityPlantingYear = yr;
    }
  }

  return {
    ok: true,
    ageClass: bestBucket,
    majorityPlantingYear,
    ageAtReferenceYear: majorityPlantingYear !== null ? p.referenceYear - majorityPlantingYear : null,
    majorityShare,
    palmAreaHa,
    nonPalmAreaHa,
    bucketAreaHa,
    referenceYear: p.referenceYear,
    ageBasis,
  };
}

const failClosed = (why, params) => ({ capKg: NaN, perPlot: [], unrated: [{ plot_id: null, why }], params });

/**
 * Area comes from the GIS engine (geodesic on WGS84, polygonAreaHa), never from the declared area.
 * Age class is DERIVED via `params.ageLookup(plot, effectiveParams)` (or `plot.derivedAge`).
 * The manifest's `plot.ageClass` is UNTRUSTED and used only as a consistency check: if present and it
 * disagrees with the derived age class, the plot is unrated (`declared_age_mismatch`, fail closed to Review).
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
    const pid = plot?.plot_id ?? null;
    let derived = null;
    let ageWhy = null;
    let resolvedAgeClass = null;

    if (!r.geom) {
      ageWhy = 'no_geometry';
    } else if (r.bad) {
      ageWhy = r.bad;
    } else if (typeof params.ageLookup === 'function' || plot?.derivedAge) {
      derived = plot?.derivedAge ?? params.ageLookup(plot, p);
      if (!derived || !derived.ok) {
        ageWhy = derived?.why ?? 'no_age_lookup';
      } else {
        resolvedAgeClass = derived.ageClass;
        if (plot?.ageClass !== undefined && plot?.ageClass !== null && plot.ageClass !== resolvedAgeClass) {
          ageWhy = 'declared_age_mismatch';
        }
      }
    } else if (params.allowSelfDeclaredAge === true) {
      resolvedAgeClass = plot?.ageClass;
    } else {
      ageWhy = 'no_age_lookup';
    }

    const yph = resolvedAgeClass !== null && Object.hasOwn(p.yieldTPerHaYear, resolvedAgeClass)
      ? p.yieldTPerHaYear[resolvedAgeClass]
      : null;

    if (!ageWhy && yph === null) ageWhy = 'unknown_age_class';
    if (ageWhy) unrated.push({ plot_id: pid, why: ageWhy });

    const kg = ageWhy || yph === null ? 0 : r.areaHa * yph * KG_PER_T * p.extractionFactor * p.periodYears;
    if (!Number.isFinite(kg) || kg < 0) unrated.push({ plot_id: pid, why: 'non_finite_cap' });
    perPlot.push({
      plot_id: pid,
      areaHa: r.areaHa,
      ageClass: resolvedAgeClass ?? null,
      declaredAgeClass: plot?.ageClass ?? null,
      plantingYear: derived?.majorityPlantingYear ?? null,
      majorityShare: derived?.majorityShare ?? null,
      capKg: kg,
    });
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
