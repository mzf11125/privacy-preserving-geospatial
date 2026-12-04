import { checkCoordinates, hasGeometry, normalizeGeometry, polygonAreaHa, polygonsIntersect, polygonsOf } from './geometry.js';
import { canonicalJson, keccakText } from './hash.js';
import { RULESET_VERSION } from './verify.js';

/**
 * Production cap, the mass balance limb of the EUDR predicate (oracle side only, never on the ZK path).
 *
 * cap(plots) = sum over plots of area_ha(P) x yieldPerHa(derived age class of P) x k x periodYears x 1000
 *
 * The cap is a plausibility CEILING (an upper bound), not a yield estimate. The per class values are the maxima of the
 * official POTENTIAL yield table by age:
 * - Menteri Pertanian Republik Indonesia, Lampiran Peraturan Menteri Pertanian No. 131/Permentan/OT.140/12/2013 of
 *   31 Dec 2013, "Pedoman Budidaya Kelapa Sawit (Elais guineensis) yang Baik", Tabel 3 "Potensi Produksi Kelapa Sawit
 *   Umur 3-25 Tahun Pada Setiap Kelas Kesesuaian Lahan", unit TBS (FFB) ton/ha/th, credited "Sumber : PPKS (2009)".
 *   These are POTENTIALS (best case, good practice, mineral soil, national, no region), not observed yields.
 * - Land class S1 (best case) is used because the plot's land class is unknown, a lower class would be tighter.
 * - Class value = the MAXIMUM of the table over the ages inside the class, not a per year lookup, because the
 *   Descals derived age has an RMSE of 2.65 years (4.89 smallholder) and plots can mix ages.
 *   immature (age 0 to 2) = 0: the table starts at age 3 (6.0), no source value before it, so no production claim.
 *   young (3 to 7) = 28.0 (age 7). prime (8 to 18) = 35.0 (ages 10 to 12). old (19 and over) = 27.0 (age 19).
 *   The table ends at age 25, ages beyond 25 are ASSUMED not to exceed the age 19 value (the table declines).
 * - Limits: the values are far above the 2020 national means of 15.3 (smallholders) and 19.7 (large plantations)
 *   t FFB/ha/yr (Zhao et al. 2023, context only), and the prime 35.0 is above the attainable 30.6 that Zhao et al. 2023
 *   quote from Monzon et al. 2021 (S2 peak 32.0 and S3 peak 30.0 bracket it). So the cap cannot detect a claim inflated
 *   below it. The table peaks at ages 10 to 12 and declines from 13, Zhao et al. 2023 say peak around 8 to 9 and held
 *   to 18, that discrepancy is open.
 * - The age class boundaries immatureMax 2, youngMax 7 and primeMax 18 are consistent with the Zhao age shape (bearing
 *   from about 3 years, peak 8 to 9, maintained to 18, decline from 19).
 * - Monzon et al. 2023 (DOI 10.1016/j.agsy.2023.103689): only the abstract was read. Nothing numeric is attributed to it.
 * - Still ASSUMPTION, UNVERIFIED (not validated): minMajorityShare, minPalmShare, coverage and work caps.
 * An operator may override the table with a calibrated one.
 *
 * Age class is DERIVED from a planting-year raster (Descals et al. 2024, DOI 10.5281/zenodo.13379129, v1.2,
 * 30 m, coverage 1990-2021). `referenceYear` is the CLAIM YEAR: the year the age is measured at. It defaults to 2021,
 * which is the DATASET END YEAR, not the current year. The oracle takes it per request (`attest` option or the
 * manifest field `claimYear`) and binds it into the ruleset id, so a wallet pinned to one id accepts one claim
 * year only. Replanting or clearing after 2021 is invisible to the dataset.
 */
export const DEFAULT_AGE_DATASET = Object.freeze({
  doi: '10.5281/zenodo.13379129',
  version: 'v1.2',
  sha256: '82a0d87d5469478e6705d6eb1ba66fb5008eeb38a459ffabf89c3689dcb56f28',
  /** Last year the dataset covers (ESSD paper title: 1990 to 2021). Claim years after it are extrapolation. */
  datasetEndYear: 2021,
  /** sha256 of the committed per-tile manifest (data/layers/descals-yop-riau-tiles.manifest.json), verified at load. */
  tilesManifestSha256: '3b1c1c336dea95dfa71dd306f3e24ec30b66f30d350281e91879e36723d19873',
});

/**
 * Raster sampling caps for ONE plot (all bound into the ruleset id because they change verdicts):
 * - subpixels: SxS point-in-polygon samples per 30 m pixel (the old hard-coded SUB = 4).
 * - maxWindowPixels: the plot bounding box may cover at most this many pixels (100,000 is about 9,000 ha of bbox).
 *   Above it the plot is refused at once with `too_large`, nothing is read.
 * - maxWork: bound on pixels x subpixels^2 x vertices (point-in-polygon edge tests). Above it `too_large`.
 * - maxVertices: total positions in the geometry. Above it `invalid_geometry`.
 * - minCoverageShare: sampled share of the polygon that must lie inside the tiles, else `partial_coverage`.
 *   ASSUMPTION, UNVERIFIED: 0.99 is a chosen tolerance, not derived from any accuracy study.
 * - maxVertices, maxWindowPixels, maxWork: ASSUMPTION, UNVERIFIED work bounds (see GEOMETRY_CAPS in geometry.js for the
 *   stricter per-plot gate, 2,000 positions, that runs first in the oracle).
 */
export const DEFAULT_AGE_SAMPLING = Object.freeze({
  subpixels: 4,
  maxWindowPixels: 100000,
  maxWork: 100000000,
  maxVertices: 5000,
  minCoverageShare: 0.99, // ASSUMPTION, UNVERIFIED
});

/** Most exact plot-vs-plot overlap tests per call, see computeYieldCap. */
const MAX_OVERLAP_TESTS = 1500;

/** Age class boundaries, consistent with the age shape stated in Zhao et al. 2023 (see the header). Cited shape only. */
export const DEFAULT_AGE_BUCKETS = Object.freeze({
  immatureMax: 2,
  youngMax: 7,
  primeMax: 18,
});

export const DEFAULT_YIELD_PARAMS = Object.freeze({
  /** Plausibility CEILING in tonnes of fresh fruit bunches (FFB) per hectare per year, by age class: the maximum of
   *  Permentan 131/2013 Tabel 3 (PPKS 2009), land class S1, over the ages in the class (see the header). Potentials,
   *  not yields. Immature 0 (table starts at age 3). */
  yieldTPerHaYear: Object.freeze({ immature: 0, young: 28.0, prime: 35.0, old: 27.0 }),
  /** Extraction factor k applied to the cap. 1 means the claim is in FFB (a design choice, not a measured factor). */
  extractionFactor: 1,
  /** ASSUMPTION, UNVERIFIED: the claim period is one year, so the cap is an annual cap. */
  periodYears: 1,
  /** Explicit reference year for plantation age = referenceYear - plantingYear. Default 2021 = dataset end year, NOT current. */
  referenceYear: 2021,
  /** ASSUMPTION, UNVERIFIED: minimum area-weighted share of palm pixels in the winning age bucket; below this, plot is mixed_age_classes (unrated). */
  minMajorityShare: 0.6,
  /** ASSUMPTION, UNVERIFIED: min share of the covered polygon area that is palm. The cap multiplies the FULL polygon
   *  area, so a plot that is mostly not palm would otherwise get a cap for land that bears nothing. */
  minPalmShare: 0.8,
  /** Descals 2024 reported planting-year RMSE: 2.65 years overall, 4.89 smallholder. Used to FLAG (not to refuse)
   *  plots whose age is within this many years of a bucket edge. See AGE-REPORT.md for why it only flags. */
  ageRmseYears: 2.65,
  ageSampling: DEFAULT_AGE_SAMPLING,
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
    ageSampling: { ...DEFAULT_AGE_SAMPLING, ...rest.ageSampling },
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
  if (!Number.isFinite(p.minPalmShare) || p.minPalmShare <= 0 || p.minPalmShare > 1) {
    throw new RangeError('minPalmShare must be in (0, 1]');
  }
  if (!Number.isFinite(p.ageRmseYears) || p.ageRmseYears < 0) throw new RangeError('ageRmseYears must be a non-negative number');
  const sm = p.ageSampling;
  if (!Number.isInteger(sm.subpixels) || sm.subpixels < 1 || sm.subpixels > 8) throw new RangeError('ageSampling.subpixels must be an integer in [1, 8]');
  for (const k of ['maxWindowPixels', 'maxWork', 'maxVertices']) {
    if (!Number.isInteger(sm[k]) || sm[k] < 1) throw new RangeError(`ageSampling.${k} must be a positive integer`);
  }
  if (!Number.isFinite(sm.minCoverageShare) || sm.minCoverageShare <= 0 || sm.minCoverageShare > 1) {
    throw new RangeError('ageSampling.minCoverageShare must be in (0, 1]');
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

  const palmShare = palmAreaHa / (palmAreaHa + nonPalmAreaHa);
  if (palmShare < p.minPalmShare) {
    return { ok: false, why: 'partial_palm_cover', ageClass: null, palmShare, palmAreaHa, nonPalmAreaHa, bucketAreaHa, referenceYear: p.referenceYear, ageBasis };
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

  const ageAtReferenceYear = majorityPlantingYear !== null ? p.referenceYear - majorityPlantingYear : null;
  // Bucket edges sit between integer ages (immatureMax + 0.5 and so on). Flag only, never refuse, see AGE-REPORT.md.
  const edges = [p.ageBuckets.immatureMax, p.ageBuckets.youngMax, p.ageBuckets.primeMax].map((e) => e + 0.5);
  const nearBoundary = ageAtReferenceYear !== null && edges.some((e) => Math.abs(ageAtReferenceYear - e) <= p.ageRmseYears);

  return {
    ok: true,
    ageClass: bestBucket,
    majorityPlantingYear,
    ageAtReferenceYear,
    nearBoundary,
    referenceYearBeyondDataset: p.referenceYear > p.ageDataset.datasetEndYear,
    palmShare,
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
 * Age class is DERIVED via `params.ageLookup(plot, effectiveParams)` only. There is deliberately NO per-plot
 * `derivedAge` input: a caller must never be able to inject a derived age through the plot object.
 * Fails closed and NEVER throws: a bad coordinate, an oversize plot or any error inside the lookup makes that
 * plot unrated (`invalid_geometry`, `age_lookup_error`).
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
    try {
      if (!hasGeometry(plot?.geometry)) return { plot, geom: null, areaHa: 0, key: null, bad: null };
      // every coordinate is validated BEFORE area or raster work (finite numbers, valid ranges, vertex cap)
      if (checkCoordinates(plot.geometry, { maxVertices: p.ageSampling.maxVertices })) return { plot, geom: null, areaHa: 0, key: null, bad: 'invalid_geometry' };
      const geom = normalizeGeometry(plot.geometry);
      return { plot, geom, areaHa: polygonAreaHa(geom), key: keccakText(canonicalJson(geom)), bad: null };
    } catch {
      return { plot, geom: null, areaHa: 0, key: null, bad: 'invalid_geometry' };
    }
  });
  // exact duplicates: the same normalized geometry again adds nothing
  const seen = new Map();
  rows.forEach((r, i) => {
    if (!r.geom) return;
    if (seen.has(r.key)) { r.bad = 'duplicate_geometry'; rows[seen.get(r.key)].bad ??= 'duplicate_geometry'; } else seen.set(r.key, i);
  });
  // partial overlaps between distinct geometries, bounding box prefilter then the engine's overlap test
  const boxes = rows.map((r) => (r.geom ? bbox(r.geom) : null));
  let overlapTests = 0;
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].geom || seen.get(rows[i].key) !== i) continue;
    for (let j = i + 1; j < rows.length; j++) {
      if (!rows[j].geom || seen.get(rows[j].key) !== j || !boxesTouch(boxes[i], boxes[j])) continue;
      let hit;
      // Bounded work: 500 mutually overlapping plots would need 125,000 exact tests. Past the budget the pair is
      // not tested and fails closed as overlapping (ASSUMPTION, UNVERIFIED: 1,500 tests, about 1.2 s, three touching neighbours per plot at 500 plots).
      if (++overlapTests > MAX_OVERLAP_TESTS) hit = true;
      else { try { hit = polygonsIntersect(rows[i].geom, rows[j].geom); } catch { hit = true; } } // cannot decide, so fail closed
      if (hit) { rows[i].bad = 'overlapping_plots'; rows[j].bad = 'overlapping_plots'; }
    }
  }
  let capKg = 0;
  for (const r of rows) {
    const { plot } = r;
    const pid = plot?.plot_id ?? null;
    let derived = null;
    let ageWhy = null;
    let resolvedAgeClass = null;

    if (r.bad) {
      ageWhy = r.bad;
    } else if (!r.geom) {
      ageWhy = 'no_geometry';
    } else if (typeof params.ageLookup === 'function') {
      try {
        // the lookup gets the validated, normalized geometry that the area was computed from, not the raw one
        derived = params.ageLookup({ ...plot, geometry: r.geom }, p);
      } catch {
        derived = { ok: false, why: 'age_lookup_error' };
      }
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
      nearBoundary: derived?.nearBoundary ?? null,
      referenceYearBeyondDataset: derived?.referenceYearBeyondDataset ?? null,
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
