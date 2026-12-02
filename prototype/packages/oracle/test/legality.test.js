import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import { computeYieldCap, yieldRulesetId, legalityRulesetId, PAYLOAD_TYPEHASH, EUDR_VERDICT_DEFINITION } from '@geotrace/core';
import { createOracle } from '../src/oracle.js';
import { loadLayers, CONCESSION_FILE } from '../src/layers.js';

const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const WALLET = '0x1111111111111111111111111111111111111111';
const sq = (lng, lat, d = 0.002) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] });
// tiny hand written layers, for tests only
const conc = (g, p = {}) => ({ type: 'Feature', properties: { PROVINCE: 'Riau', LEGAL_STAT: 'HGU', PO_COM: 'Test Co', ...p }, geometry: g });
const concessions = [conc(sq(101.0, 0.0, 0.1))];
const protectedAreas = [{ type: 'Feature', properties: { name: 'Test Reserve' }, geometry: sq(101.5, 0.0, 0.1) }];
const mkLayers = (c = concessions) => ({
  ageFor: () => ({ ok: true, ageClass: 'prime', majorityPlantingYear: 2010, majorityShare: 1 }),
  layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas, concessions: c }),
});
const desc = { id: 'test-layer', version: 'test', sha256: 'c'.repeat(64), featureCount: 1 };
const make = (over = {}) => createOracle({ chain, layers: mkLayers(), datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000, legality: desc, ...over });
const man = (geometry, extra = {}) => ({ escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1', plots: [{ plot_id: 'A', geometry, ageClass: 'prime' }], ...extra });

describe('oracle legality limb', () => {
  it('signs Pass for a plot fully inside a concession with a status, under the +LEGAL ruleset id', async () => {
    const o = make();
    const r = await o.attest(man(sq(101.02, 0.02)));
    expect(r.signed).toBe(true);
    expect(o.rulesetId).toBe(legalityRulesetId(yieldRulesetId(), desc));
    expect(r.geo.rules.map((x) => x.rule)).toContain('concession_proxy_match');
  });
  it('refuses a plot outside every concession with Review no_concession_match', async () => {
    const r = await make().attest(man(sq(101.8, 0.5)));
    expect(r.signed).toBe(false);
    expect(r.refusal.verdict).toBe('Review');
    expect(r.refusal.reasons).toContain('no_concession_match');
  });
  it('refuses a partial overlap with Review', async () => {
    const r = await make().attest(man(sq(101.099, 0.02)));
    expect(r.refusal.verdict).toBe('Review');
    expect(r.refusal.reasons).toContain('concession_partial_overlap');
  });
  it('refuses a plot fully inside a protected area with Fail unauthorized_land_use', async () => {
    const r = await make().attest(man(sq(101.52, 0.02)));
    expect(r.signed).toBe(false);
    expect(r.refusal.verdict).toBe('Fail');
    expect(r.refusal.reasons).toContain('unauthorized_land_use');
  });
  it('one bad plot among good ones blocks the whole manifest (worst plot wins)', async () => {
    const m = man(sq(101.02, 0.02));
    m.plots.push({ plot_id: 'B', geometry: sq(101.8, 0.5), ageClass: 'prime' });
    expect((await make().attest(m)).signed).toBe(false);
  });
  it('legality Pass does not rescue a production failure: Pass needs spatial, legality and production', async () => {
    const g = sq(101.02, 0.02);
    const cap = computeYieldCap([{ plot_id: 'A', geometry: g, ageClass: 'prime' }], { ageLookup: mkLayers().ageFor }).capKg;
    const ok = await make().attest(man(g, { deliveries: [{ plot_id: 'A', ffbKg: cap }] }));
    expect(ok.signed).toBe(true);
    const over = await make().attest(man(g, { deliveries: [{ plot_id: 'A', ffbKg: cap * 2 }] }));
    expect(over.signed).toBe(false);
    expect(over.refusal.reasons).toContain('production_exceeds_cap');
  });
  it('an empty concession layer (featureCount 0) is Review legality_layer_unavailable, never Pass', async () => {
    const r = await make({ legality: { ...desc, featureCount: 0 }, layers: mkLayers([]) }).attest(man(sq(101.02, 0.02)));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('legality_layer_unavailable');
  });
  it('layers that return no concessions key fail closed', async () => {
    const layers = { layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [] }) };
    const r = await make({ layers }).attest(man(sq(101.02, 0.02)));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('legality_layer_unavailable');
  });
  it('a plot with non finite coordinates is never signed', async () => {
    const bad = { type: 'Polygon', coordinates: [[[NaN, 0.02], [101.04, 0.02], [101.04, 0.04], [101.02, 0.04], [NaN, 0.02]]] };
    expect((await make().attest(man(bad))).signed).toBe(false);
  });
  it('a different layer sha256 gives a different signed ruleset id', () => {
    expect(make().rulesetId).not.toBe(make({ legality: { ...desc, sha256: 'd'.repeat(64) } }).rulesetId);
  });
  it('a malformed layer descriptor throws at construction', () => {
    expect(() => make({ legality: { ...desc, sha256: 'xyz' } })).toThrow(TypeError);
  });
  it('without the legality option the oracle makes no legality claim and the id has no +LEGAL suffix', async () => {
    const o = make({ legality: undefined });
    expect(o.rulesetId).toBe(yieldRulesetId());
    expect(o.rulesetId).not.toContain('+LEGAL');
    const r = await o.attest(man(sq(101.8, 0.5))); // would be Review with legality, signs without it
    expect(r.signed).toBe(true);
  });
  it('the EIP-712 type and payload typehash are unchanged', () => {
    expect(EUDR_VERDICT_DEFINITION.primaryType).toBe('EUDRComplianceVerdict');
    expect(EUDR_VERDICT_DEFINITION.types.EUDRComplianceVerdict.map((f) => f.name)).toEqual(['payloadHash', 'verdict', 'rulesetVersion', 'datasetEpoch', 'expiry']);
    expect(PAYLOAD_TYPEHASH).toMatch(/^0x[0-9a-f]{64}$/);
  });
});

describe('loadLayers concession layer', () => {
  it('is optional: the descriptor is null or carries a real sha256 of the file', () => {
    const L = loadLayers();
    if (L.legality === null) expect(L.counts.concessions).toBeUndefined();
    else {
      expect(L.legality.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(L.legality.featureCount).toBe(L.counts.concessions);
    }
    expect(L.supportedRegion.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(L.supportedRegion.featureCount).toBe(1);
    expect(CONCESSION_FILE).toBe('layer_concessions_riau.geojson');
  });
});

// the committed Natural Earth Indonesia layer, a real polygon (not an empty region)
const REGION_FEATURES = JSON.parse(readFileSync(new URL('../../../data/layers/layer_supported_region_idn.geojson', import.meta.url), 'utf8')).features;
const regionDesc = { id: 'natural-earth-10m-admin-0-idn', version: 'test', sha256: 'e'.repeat(64), featureCount: REGION_FEATURES.length };

describe('oracle supportedRegion and Scenario A behaviour', () => {
  const foreignProt = { type: 'Feature', properties: { name: 'Bukit Timah Nature Reserve' }, geometry: sq(103.7, 1.3, 0.1) };
  const regionLayers = (concs = concessions) => ({
    ageFor: mkLayers().ageFor,
    supportedRegion: regionDesc,
    layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [foreignProt, ...protectedAreas], concessions: concs, supportedRegion: REGION_FEATURES }),
  });
  it('refuses a foreign protected-area plot with Review outside_supported_region, never Fail (real Indonesia polygon)', async () => {
    const r = await make({ layers: regionLayers(), legality: { ...desc, supportedRegion: regionDesc } }).attest(man(sq(103.75, 1.35)));
    expect(r.signed).toBe(false);
    expect(r.refusal.verdict).toBe('Review');
    expect(r.refusal.reasons).toContain('outside_supported_region');
    expect(r.refusal.reasons).not.toContain('unauthorized_land_use');
  });
  it('the same region lets a plot inside Indonesia and inside a concession through', async () => {
    const land = conc(sq(101.4, 0.4, 0.1));
    const r = await make({ layers: regionLayers([land]), legality: { ...desc, supportedRegion: regionDesc } }).attest(man(sq(101.42, 0.42)));
    expect(r.signed).toBe(true);
  });
  it('the region is bound into the ruleset id even when the descriptor omits it (taken from the layers)', () => {
    const withLayers = make({ layers: regionLayers() });
    const explicit = make({ layers: regionLayers(), legality: { ...desc, supportedRegion: regionDesc } });
    expect(withLayers.rulesetId).toBe(explicit.rulesetId);
    expect(withLayers.rulesetId).not.toBe(make().rulesetId);
  });
  it('a region that the layers do not carry is never enforced and never bound', async () => {
    const r = await make().attest(man(sq(103.75, 1.35))); // no supportedRegion anywhere: legality only
    expect(r.refusal.reasons).not.toContain('outside_supported_region');
  });

  it('Scenario A: settles without legality, turns Review with legality unless plot matches a known-status concession', async () => {
    const plotOutsideConc = sq(101.8, 0.5);
    const plotInsideConc = sq(101.02, 0.02);
    const withoutLegality = make({ legality: undefined });
    expect((await withoutLegality.attest(man(plotOutsideConc))).signed).toBe(true);

    const withLegality = make();
    const reviewRes = await withLegality.attest(man(plotOutsideConc));
    expect(reviewRes.signed).toBe(false);
    expect(reviewRes.refusal.verdict).toBe('Review');
    expect(reviewRes.refusal.reasons).toContain('no_concession_match');

    const passRes = await withLegality.attest(man(plotInsideConc));
    expect(passRes.signed).toBe(true);
    expect(passRes.geo.rules.map((x) => x.rule)).toContain('concession_proxy_match');
  });
});
