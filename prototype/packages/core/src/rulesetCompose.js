import { canonicalJson, keccakText } from './hash.js';
import { validateDescriptor, legalityRulesetId } from './legality.js';
import { yieldRulesetId } from './yieldCap.js';

/**
 * Composition of the derived ruleset id the oracle signs under. The order is FIXED and is part of the contract:
 *
 *   1. yieldRulesetId(yieldParams)          RULESET_VERSION + "+YIELD:" + keccak(canonical effective yield params).
 *      The effective params already bind the yield table, the sampling caps, the claim year (referenceYear),
 *      the age buckets and the Descals planting year dataset (DOI, version, sha256) via `ageDataset`.
 *   2. + "+FOREST:" + keccak(canonical forest baseline config)    only when a forest baseline layer is bound.
 *      Binds the rule version, the layer id, version, sha256 and feature count (JRC GFC2020 v4 mask).
 *   3. + "+LEGAL:" + keccak(canonical legality config)            only when the legality limb is enabled.
 *      Binds the legality rule version, thresholds, concession layer id, version, sha256 and, whenever it is
 *      present, the supportedRegion descriptor (Natural Earth Indonesia).
 *
 * Each segment hashes its own canonical JSON, and a segment is appended to the previous full id, so a change in
 * any one bound input changes that segment and therefore the whole id. Segments carry distinct tags and the
 * canonical JSON of different configs differs, so two different inputs cannot produce the same id short of a
 * keccak256 collision. Dropping a segment (layer not bound) also changes the id.
 */
export const FOREST_BASELINE_RULE_VERSION = 'FOREST-BASELINE-1';

export function forestBaselineRulesetId(baseId, descriptor) {
  if (typeof baseId !== 'string' || !baseId) throw new TypeError('baseId must be a non-empty string');
  const layer = validateDescriptor(descriptor ?? {}, 'forest baseline descriptor');
  return `${baseId}+FOREST:${keccakText(canonicalJson({ ruleVersion: FOREST_BASELINE_RULE_VERSION, layer }))}`;
}

/** yieldParams, forestBaseline (descriptor or null), legality (descriptor or null) -> ruleset id string. */
export function composeRulesetId({ yieldParams, forestBaseline = null, legality = null } = {}) {
  let id = yieldRulesetId(yieldParams);
  if (forestBaseline) id = forestBaselineRulesetId(id, forestBaseline);
  if (legality) id = legalityRulesetId(id, legality);
  return id;
}
