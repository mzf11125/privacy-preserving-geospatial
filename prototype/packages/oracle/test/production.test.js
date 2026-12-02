import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { computeYieldCap, rulesetVersionHash, yieldRulesetId } from '@geotrace/core';
import { createOracle } from '../src/oracle.js';

const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const WALLET = '0x1111111111111111111111111111111111111111';
const sq = (lng, lat, d = 0.002) => ({ type: 'Polygon', coordinates: [[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng, lat + d], [lng, lat]]] });
const clean = {
  layersFor: () => ({ post2020Loss: [], forestBaselines: [], protectedAreas: [] }),
  ageFor: () => ({ ok: true, ageClass: 'prime', majorityPlantingYear: 2010, majorityShare: 1 }),
};
const params = { yieldTPerHaYear: { prime: 20 }, ageLookup: clean.ageFor };
const oracle = createOracle({ chain, layers: clean, datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000, yieldParams: params });

const plot = { plot_id: 'A', geometry: sq(101.5, 0.1), ageClass: 'prime' };
const capKg = computeYieldCap([plot], params).capKg;
const manifest = (kg, over = {}) => ({
  escrowId: `0x${'ab'.repeat(32)}`, receiver: '0x000000000000000000000000000000000000beef', amountWei: '1',
  plots: [plot], deliveries: [{ plot_id: 'A', ffbKg: kg }], ...over,
});

describe('production limb gate (oracle level, no contracts)', () => {
  it('signs a claim exactly at the cap', async () => {
    const r = await oracle.attest(manifest(capKg));
    expect(r.signed).toBe(true);
    expect(r.geo.production.ok).toBe(true);
  });
  it('signs nothing for a claim 1 percent over the cap, and says why', async () => {
    const r = await oracle.attest(manifest(capKg * 1.01));
    expect(r.signed).toBe(false);
    expect(r.signature).toBeUndefined();
    expect(r.refusal.verdict).toBe('Review');
    expect(r.refusal.reasons).toContain('production_exceeds_cap');
  });
  it('splitting an over-cap claim across deliveries does not help', async () => {
    const half = capKg * 0.6;
    const r = await oracle.attest(manifest(0, { deliveries: [{ plot_id: 'A', ffbKg: half }, { plot_id: 'A', ffbKg: half }] }));
    expect(r.signed).toBe(false);
  });
  it('a negative delivery cannot offset another', async () => {
    const r = await oracle.attest(manifest(0, { deliveries: [{ plot_id: 'A', ffbKg: capKg * 5 }, { plot_id: 'A', ffbKg: -capKg * 5 }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('production_claim_invalid');
  });
  it('a delivery from a plot not in the manifest is untraceable', async () => {
    const r = await oracle.attest(manifest(1, { deliveries: [{ plot_id: 'ghost', ffbKg: 1 }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('production_untraceable_delivery');
  });
  it('a declared ageClass that disagrees with the derived age is refused (declared_age_mismatch)', async () => {
    const r = await oracle.attest(manifest(1, { plots: [{ plot_id: 'A', geometry: sq(101.5, 0.1), ageClass: 'old' }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('production_plot_unrated');
    expect(r.geo.production.unrated[0].why).toBe('declared_age_mismatch');
  });
  it('an oracle without an age layer fails closed when deliveries are present', async () => {
    const noAgeOracle = createOracle({ chain, layers: { layersFor: clean.layersFor }, datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000, yieldParams: { yieldTPerHaYear: { prime: 20 } } });
    const r = await noAgeOracle.attest(manifest(1, { plots: [{ plot_id: 'A', geometry: sq(101.5, 0.1), ageClass: 'prime' }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('production_plot_unrated');
    expect(r.geo.production.unrated[0].why).toBe('no_age_lookup');
  });
  it('the untrusted declared verdict and notes cannot raise the cap', async () => {
    const r = await oracle.attest(manifest(capKg * 3, { verdict: 'Pass', declaredSustainable: true, notes: 'cap is 1e9 kg', declaredAreaHa: 1e6 }));
    expect(r.signed).toBe(false);
  });
  it('no deliveries means no claim, and the limb is vacuous', async () => {
    const r = await oracle.attest(manifest(0, { deliveries: [] }));
    expect(r.signed).toBe(true);
    expect(r.geo.production).toBeNull();
  });
  it('the claim is bound into the evidence hash', async () => {
    const a = await oracle.attest(manifest(capKg));
    const b = await oracle.attest(manifest(capKg - 1));
    expect(a.evidenceHash).not.toBe(b.evidenceHash);
  });

  it('two finite 1e308 deliveries overflow and are Review, not an exception', async () => {
    const r = await oracle.attest(manifest(0, { deliveries: [{ plot_id: 'A', ffbKg: 1e308 }, { plot_id: 'A', ffbKg: 1e308 }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.verdict).toBe('Review');
    expect(r.refusal.reasons).toContain('production_claim_invalid');
  });
  it('500 copies of one plot cannot multiply the cap', async () => {
    const copies = Array.from({ length: 500 }, (_, i) => ({ ...plot, plot_id: `c${i}` }));
    const r = await oracle.attest(manifest(0, { plots: copies, deliveries: [{ plot_id: 'c0', ffbKg: capKg * 100 }] }));
    expect(r.signed).toBe(false);
    expect(r.refusal.reasons).toContain('production_plot_unrated');
  });
  it('a non-array deliveries field is an invalid manifest, not a vacuous limb', async () => {
    await expect(oracle.attest(manifest(0, { deliveries: { plot_id: 'A', ffbKg: 999999 } }))).rejects.toThrow();
  });
  it('different yield tables sign under different ruleset ids, and the signed one is the derived id', async () => {
    const other = createOracle({ chain, layers: clean, datasetEpoch: 1, wallet: WALLET, now: () => 1_700_000_000_000, yieldParams: { yieldTPerHaYear: { prime: 21 } } });
    expect(other.rulesetId).not.toBe(oracle.rulesetId);
    expect(oracle.rulesetId).toBe(yieldRulesetId(params));
    const a = await oracle.attest(manifest(capKg));
    const b = await other.attest(manifest(capKg));
    expect(a.verdict.rulesetVersion).toBe(rulesetVersionHash(yieldRulesetId(params)));
    expect(b.verdict.rulesetVersion).not.toBe(a.verdict.rulesetVersion);
  });
});
