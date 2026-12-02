import {
  inspectGeometry, hasGeometry, polygonAreaHa, polygonsIntersect, normalizeGeometry, unionIntersectionAreaHa,
} from './geometry.js';
import { reasonSeverity } from './reasons.js';

export { polygonAreaHa, isValidRing, polygonsIntersect, overlapRatio } from './geometry.js';

/** Hazard layers are injected: { post2020Loss, forestBaselines, protectedAreas },
 * each an array of GeoJSON Features (Polygon or MultiPolygon). */
export const EMPTY_LAYERS = { post2020Loss: [], forestBaselines: [], protectedAreas: [] };

const LABELS = {
  missing_geometry: ['Missing Geometry', 'Incomplete'],
  invalid_geometry: ['Invalid Polygon', 'Geometry Not Closed'],
  coordinate_out_of_range: ['Coordinate Out Of Range', 'Invalid Coordinates'],
  too_few_vertices: ['Too Few Vertices', 'Degenerate Polygon'],
  duplicate_vertices: ['Duplicate Vertices', 'Cleaned Automatically'],
  self_intersection: ['Self-Intersecting Boundary', 'Invalid Topology'],
  invalid_polygon: ['Invalid Polygon Shape', 'Invalid Topology'],
  outside_indonesia: ['Outside Indonesia', 'Out Of Region'],
  swapped_lat_lng: ['Swapped Latitude/Longitude', 'Invalid Coordinates'],
  area_too_small: ['Area Too Small', 'Implausible Area'],
  area_too_large: ['Area Too Large', 'Implausible Area'],
  too_large: ['Geometry Too Large', 'Refused Before Processing'],
  unsupported_geometry_type: ['Unsupported Geometry Type', 'Refused Before Processing'],
  high_risk_intersection: ['Intersects Post-2020 Forest Loss', 'Potential Land-Cover Change'],
  loss_minor_overlap: ['Minor Overlap With Post-2020 Forest Loss', 'Manual Review Required'],
  protected_area_intersection: ['Intersects Protected or Forest Baseline Area', 'Manual Review Required'],
  area_mismatch: ['Geometry Mismatch', 'Geometry Mismatch'],
  declared_area_invalid: ['Declared Area Not A Number', 'Manual Review Required'],
};

const fire = (rule, inputs) => ({ fired: true, rule, label: LABELS[rule][0], status: LABELS[rule][1], inputs });

/**
 * A post-2020 loss overlap only rejects the plot when it is material: at least
 * `minHa` hectares AND at least `fraction` of the plot. Smaller overlaps (Hansen
 * loss also contains plantation clear-felling and replanting, and its pixels are
 * about 30 m) go to human review with the numbers shown.
 */
export const LOSS_THRESHOLDS = Object.freeze({ minHa: 0.1, fraction: 0.05 });
const lossThresholds = (limits = {}) => ({
  minHa: Number.isFinite(limits.lossMinHa) ? limits.lossMinHa : LOSS_THRESHOLDS.minHa,
  fraction: Number.isFinite(limits.lossFraction) ? limits.lossFraction : LOSS_THRESHOLDS.fraction,
});

const firstHit = (plotGeometry, features = []) => features.find(f => f?.geometry && polygonsIntersect(plotGeometry, f.geometry));

/** Rules that make the geometry unusable for any further screening. */
// too_large: refused before any normalisation or overlay. area_too_large: a plot above the plausible area is never
// screened against the layers (it goes to review without an overlay, which keeps the overlay work bounded).
const BLOCKING = new Set(['missing_geometry', 'invalid_geometry', 'coordinate_out_of_range', 'swapped_lat_lng', 'too_few_vertices', 'too_large', 'unsupported_geometry_type', 'area_too_large']);

/**
 * Run every deterministic rule for a plot.
 * plot: { plot_id, area, geometry }   layers: see EMPTY_LAYERS
 * options: { limits: { minAreaHa, maxAreaHa } }
 */
export function evaluateRules(plot, layers = EMPTY_LAYERS, options = {}) {
  // Layer 1 already refused this geometry as too large (it is carried as null): report that, not 'missing'.
  const refusedRule = plot?.geometryRefusal?.rule;
  const found = refusedRule === 'too_large' || refusedRule === 'unsupported_geometry_type'
    ? [{ rule: refusedRule, inputs: plot.geometryRefusal.inputs }]
    : inspectGeometry(plot?.geometry, options.limits);
  const results = found.map(f => fire(f.rule, f.inputs));
  if (found.some(f => BLOCKING.has(f.rule))) return results;
  // Read the layers only now, so a caller can pass lazy getters and skip the lookup for a blocked plot.
  const { post2020Loss = [], forestBaselines = [], protectedAreas = [] } = layers || {};

  const geometry = normalizeGeometry(plot.geometry);

  const lossHits = post2020Loss.filter(f => f?.geometry && polygonsIntersect(geometry, f.geometry));
  if (lossHits.length) {
    const plotHa = polygonAreaHa(geometry);
    // union of the per-feature intersections: overlapping loss features are counted once (F6)
    const overlapHa = Math.min(unionIntersectionAreaHa(geometry, lossHits.map(f => f.geometry)), plotHa);
    const overlapPct = plotHa > 0 ? (overlapHa / plotHa) * 100 : 0;
    const { minHa, fraction } = lossThresholds(options.limits);
    const material = overlapHa >= Math.max(minHa, plotHa * fraction);
    const inputs = {
      overlay: lossHits[0].properties?.name, overlap: true,
      overlapHa: Math.round(overlapHa * 1000) / 1000, overlapPct: Math.round(overlapPct * 100) / 100, plotHa: Math.round(plotHa * 1000) / 1000,
    };
    results.push(fire(material ? 'high_risk_intersection' : 'loss_minor_overlap', inputs));
  }

  const protectedPoly = firstHit(geometry, [...forestBaselines, ...protectedAreas]);
  if (protectedPoly) results.push(fire('protected_area_intersection', { overlay: protectedPoly.properties?.name, overlap: true }));

  if (plot.areaInvalid === true) results.push(fire('declared_area_invalid', {}));
  if (plot.area != null) {
    const measuredArea = Math.round(polygonAreaHa(geometry) * 10) / 10;
    const diffRatio = Math.abs(measuredArea - plot.area) / Math.max(plot.area, 0.01);
    if (diffRatio > 0.42) results.push(fire('area_mismatch', { registered: plot.area, measured: measuredArea }));
  }

  return results;
}

/** Deterministic verdict for a plot from the rules: status, risk score and
 * the evidence ratio. Info-level findings (e.g. cleaned duplicate vertices)
 * are recorded but do not change status or score. */
export function computeGeoVerdict(plot, layers = EMPTY_LAYERS, options = {}) {
  const rules = evaluateRules(plot, layers, options);
  const severe = rules.filter(r => reasonSeverity(r.rule) !== 'info');
  const hasFail = severe.some(r => reasonSeverity(r.rule) === 'fail');
  const hasReview = severe.some(r => reasonSeverity(r.rule) === 'review');
  const firedCount = severe.length;

  let status = 'compliant';
  if (hasFail) status = 'rejected';
  else if (hasReview) status = 'review';

  const totalChecks = 4;
  const passedChecks = Math.max(0, totalChecks - firedCount);
  const riskScore = status === 'rejected'
    ? Math.min(98, 80 + firedCount * 6)
    : status === 'review'
      ? Math.min(65, 35 + firedCount * 10)
      : Math.max(3, 12 - passedChecks);
  const risk = status === 'compliant' ? 'Rendah' : status === 'rejected' ? 'Tinggi' : 'Sedang';

  return { status, riskScore, risk, evidence: `${passedChecks}/${totalChecks}`, rules };
}

export { hasGeometry };
