import {
  inspectGeometry, normalizeGeometry, polygonAreaHa, polygonsIntersect, unionIntersectionAreaHaStrict,
} from './geometry.js';
import { canonicalJson, keccakText } from './hash.js';

/**
 * Legality limb of the EUDR predicate, oracle side only (never on the ZK path, no contract change).
 *
 * WHAT THIS IS. A spatial screen of a plot against two open layers:
 *   1. the OSM protected areas layer (volunteer mapped, a WDPA substitute), and
 *   2. a concession layer. The one built here is the Greenpeace Indonesia Oil Palm Concessions Map Nov 2020,
 *      Riau subset, a compilation of the best available public datasets. Its own metadata cautions that it
 *      "does not represent complete information on oil palm concessions in Indonesia" and states NO licence
 *      or use terms (licence UNVERIFIED, so no derived data is committed).
 *
 * WHAT THIS IS NOT. The concession layer is an INDICATIVE PROXY WITH NO LEGAL AUTHORITY. A match is not a
 * permit check and absence is not proof of illegality. The limb never certifies that land use is lawful, it
 * only routes plots, and it routes anything it cannot rate to Review, which is not signable.
 *
 * Rule, in precedence order (coverage = geodesic area of plot inside the union of features / plot area):
 *   - plot cannot be rated (bad geometry, a layer operation failed)           -> Review legality_unrated
 *   - concession layer not loaded / empty                                     -> Review legality_layer_unavailable
 *   - optional supportedRegion provided and plot coverage < FULL_COVERAGE     -> Review outside_supported_region
 *   - coverage by protected areas >= FULL_COVERAGE                            -> Fail   unauthorized_land_use
 *   - coverage by concessions with a known legal status >= FULL_COVERAGE      -> Pass of this limb, reason concession_proxy_match
 *   - coverage by any concession >= FULL_COVERAGE (some status unknown)       -> Review concession_status_unknown
 *   - 0 < coverage by concessions < FULL_COVERAGE                             -> Review concession_partial_overlap
 *   - no concession touches the plot                                          -> Review no_concession_match
 * Default for supportedRegion is null (no polygon boundary check). When provided, plots outside it never
 * reach protectedAreas, so foreign protected-area overlaps never yield Fail for an Indonesian EUDR claim.
 * "Pass of this limb" is only one conjunct: the oracle signs Pass only if spatial, legality and production hold.
 */
export const LEGALITY_RULE_VERSION = 'LEGALITY-PROXY-1';

/** Coverage at or above this share counts as "fully inside". 0.1 percent slack absorbs vertex snapping and float error. */
export const FULL_COVERAGE = 0.999;

/**
 * LEGAL_STAT values that occur in the Greenpeace shapefile (counted over all Indonesia: "no data" 5929, HGU 4435,
 * IUP 1323, Location Permit 571, Individual Ownership Right 1). "no data" is deliberately NOT a known status.
 * Note "Location Permit" (izin lokasi) is an early permit, not a cultivation right, it is listed because the
 * source labels it as a legal status. See LEGALITY-REPORT.md.
 */
export const KNOWN_LEGAL_STATUS = Object.freeze(['HGU', 'IUP', 'Location Permit', 'Individual Ownership Right (Sertifkat Hak Milik)']);

export const PROXY_NOTICE = 'INDICATIVE PROXY, no legal authority, compiled from public sources and not complete.';

/** A feature has a usable legal standing only with a recognised LEGAL_STAT AND a non-empty PROVINCE (fail closed). */
export function hasKnownLegalStatus(properties) {
  const status = properties?.LEGAL_STAT;
  const province = properties?.PROVINCE;
  return typeof status === 'string' && KNOWN_LEGAL_STATUS.includes(status.trim())
    && typeof province === 'string' && province.trim().length > 0;
}

/** sha256 must be lowercase hex: the descriptor is hashed into a signed ruleset id, so it must be exact. */
const SHA256_RE = /^[0-9a-f]{64}$/;

export function validateDescriptor(d, label) {
  if (typeof d.id !== 'string' || !d.id) throw new TypeError(`${label} needs an id`);
  if (typeof d.version !== 'string' || !d.version) throw new TypeError(`${label} needs a version`);
  if (typeof d.sha256 !== 'string' || !SHA256_RE.test(d.sha256)) throw new TypeError(`${label} needs a lowercase hex sha256`);
  if (!Number.isInteger(d.featureCount) || d.featureCount < 0) throw new TypeError(`${label} needs a featureCount`);
  return { id: d.id, version: d.version, sha256: d.sha256, featureCount: d.featureCount };
}

/**
 * Ruleset id the oracle signs under when the legality limb is configured. It is the base ruleset id (already
 * carrying the yield table hash) plus a keccak hash of the canonical legality configuration, including the
 * concession layer identity, version and sha256 (and optional supportedRegion descriptor), so a wallet pin
 * names exactly one layer file and one rule. Same pattern as yieldRulesetId. The contracts are untouched,
 * they treat the ruleset as an opaque id string.
 * descriptor: { id, version, sha256, featureCount, supportedRegion? }
 */
export function legalityRulesetId(baseId, descriptor) {
  const d = descriptor ?? {};
  if (typeof baseId !== 'string' || !baseId) throw new TypeError('baseId must be a non-empty string');
  const layer = validateDescriptor(d, 'layer descriptor');
  const config = {
    ruleVersion: LEGALITY_RULE_VERSION,
    fullCoverage: FULL_COVERAGE,
    knownLegalStatus: KNOWN_LEGAL_STATUS,
    layer,
    ...(d.supportedRegion ? { supportedRegion: validateDescriptor(d.supportedRegion, 'supportedRegion descriptor') } : {}),
  };
  return `${baseId}+LEGAL:${keccakText(canonicalJson(config))}`;
}

const round = (n, d = 4) => (Number.isFinite(n) ? Math.round(n * 10 ** d) / 10 ** d : null);
const review = (rule, inputs = {}) => ({ outcome: 'review', rule: { rule, inputs: { ...inputs, notice: PROXY_NOTICE } } });

/** Geometry problems after which no legality verdict can be given (the spatial limb already blocks these). */
const UNRATABLE = new Set(['missing_geometry', 'invalid_geometry', 'coordinate_out_of_range', 'swapped_lat_lng',
  'too_few_vertices', 'self_intersection', 'invalid_polygon']);

const hitsOf = (geometry, features) => features.filter((f) => f?.geometry && polygonsIntersect(geometry, f.geometry));

function normalizeRegionFeatures(supportedRegion) {
  if (Array.isArray(supportedRegion)) return supportedRegion;
  if (supportedRegion?.type === 'FeatureCollection' && Array.isArray(supportedRegion.features)) return supportedRegion.features;
  if (supportedRegion?.type === 'Feature' && supportedRegion.geometry) return [supportedRegion];
  if (supportedRegion?.type === 'Polygon' || supportedRegion?.type === 'MultiPolygon') {
    return [{ type: 'Feature', properties: {}, geometry: supportedRegion }];
  }
  return null;
}

/**
 * plot: { plot_id, geometry }
 * layers: { concessions, protectedAreas, supportedRegion }
 *   concessions: array of GeoJSON Features, or null/undefined when the layer is not available (fail closed)
 *   protectedAreas: array of GeoJSON Features
 *   supportedRegion: optional GeoJSON Feature/FeatureCollection/Polygon/MultiPolygon or Feature[] (default null: off).
 *     When provided, plots not fully inside supportedRegion return Review (outside_supported_region) before
 *     protectedAreas or concessions are checked.
 * Returns { outcome: 'pass' | 'review' | 'fail', rule: { rule, inputs } }. Never throws.
 */
export function evaluateLegality(plot, layers = {}) {
  try {
    const { concessions, protectedAreas = [], supportedRegion = null } = layers ?? {};
    if (!Array.isArray(concessions)) return review('legality_layer_unavailable');
    if (!Array.isArray(protectedAreas)) return review('legality_layer_unavailable', { layer: 'protectedAreas' });
    const regionFeatures = supportedRegion == null ? null : normalizeRegionFeatures(supportedRegion);
    if (supportedRegion != null && !regionFeatures) return review('legality_layer_unavailable', { layer: 'supportedRegion' });
    if (inspectGeometry(plot?.geometry).some((f) => UNRATABLE.has(f.rule))) return review('legality_unrated', { why: 'unusable_geometry' });
    const geometry = normalizeGeometry(plot.geometry);
    const plotHa = polygonAreaHa(geometry);
    if (!Number.isFinite(plotHa) || plotHa <= 0) return review('legality_unrated', { why: 'zero_or_nonfinite_area' });

    // 0. Optional supported-region check (fail closed to Review so foreign overlays never trigger Indonesian Fail).
    if (regionFeatures) {
      const regionHits = hitsOf(geometry, regionFeatures);
      if (!regionHits.length) return review('outside_supported_region', { coverage: 0 });
      const regionCover = unionIntersectionAreaHaStrict(geometry, regionHits.map((f) => f.geometry)) / plotHa;
      if (!Number.isFinite(regionCover)) return review('legality_unrated', { why: 'supported_region_overlay_failed' });
      if (regionCover < FULL_COVERAGE) return review('outside_supported_region', { coverage: round(regionCover) });
    }

    // 1. Fully inside protected area(s): unauthorized land use (indicative, OSM proxy).
    const protectedHits = hitsOf(geometry, protectedAreas);
    if (protectedHits.length) {
      const cover = unionIntersectionAreaHaStrict(geometry, protectedHits.map((f) => f.geometry)) / plotHa;
      if (!Number.isFinite(cover)) return review('legality_unrated', { why: 'protected_overlay_failed' });
      if (cover >= FULL_COVERAGE) {
        return { outcome: 'fail', rule: { rule: 'unauthorized_land_use', inputs: { overlay: protectedHits[0].properties?.name, coverage: round(cover), notice: PROXY_NOTICE } } };
      }
    }

    // 2. Concession proxy match.
    const hits = hitsOf(geometry, concessions);
    if (!hits.length) return review('no_concession_match');
    const cover = unionIntersectionAreaHaStrict(geometry, hits.map((f) => f.geometry)) / plotHa;
    if (!Number.isFinite(cover)) return review('legality_unrated', { why: 'concession_overlay_failed' });
    if (cover < FULL_COVERAGE) return review('concession_partial_overlap', { coverage: round(cover), concessions: hits.length });
    const known = hits.filter((f) => hasKnownLegalStatus(f.properties));
    const knownCover = known.length ? unionIntersectionAreaHaStrict(geometry, known.map((f) => f.geometry)) / plotHa : 0;
    if (!Number.isFinite(knownCover)) return review('legality_unrated', { why: 'concession_overlay_failed' });
    const first = (known[0] ?? hits[0]).properties ?? {};
    const info = { concession: first.HGU || first.IUP || first.PO_COM || null, company: first.PO_COM ?? null, legalStat: first.LEGAL_STAT ?? null, coverage: round(knownCover) };
    if (knownCover >= FULL_COVERAGE) return { outcome: 'pass', rule: { rule: 'concession_proxy_match', inputs: { ...info, notice: PROXY_NOTICE } } };
    return review('concession_status_unknown', { ...info, coverage: round(cover) });
  } catch {
    return review('legality_unrated', { why: 'exception' });
  }
}
