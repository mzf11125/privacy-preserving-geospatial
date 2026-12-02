import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { createOracle, oracleRulesetId } from '../src/oracle.js';
import { loadLayers } from '../src/layers.js';

const acct = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
const chain = { chainId: 31337, attestorAddress: acct.address, signTypedData: (t) => acct.signTypedData(t) };
const L = loadLayers();
const make = (layers, over = {}) => createOracle({ chain, layers, datasetEpoch: 1, wallet: '0x1111111111111111111111111111111111111111', now: () => 1_700_000_000_000, ...over });
const legal = { id: 'c', version: 'v', sha256: 'a'.repeat(64), featureCount: 1 };

describe('oracle ruleset id binds the loaded reference layers', () => {
  it('loadLayers exposes the forest baseline descriptor with the real file sha256', () => {
    expect(L.forestBaseline.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(L.forestBaseline.featureCount).toBe(L.counts.forestBaselines);
    expect(make(L).rulesetId).toContain('+FOREST:');
  });
  it('a different forest baseline sha256 or version changes the signed id', () => {
    const base = make(L).rulesetId;
    expect(make({ ...L, forestBaseline: { ...L.forestBaseline, sha256: '0'.repeat(64) } }).rulesetId).not.toBe(base);
    expect(make({ ...L, forestBaseline: { ...L.forestBaseline, version: 'other' } }).rulesetId).not.toBe(base);
  });
  it('layers without a forest baseline descriptor sign under an id with no +FOREST segment', () => {
    expect(make({ ...L, forestBaseline: null }).rulesetId).not.toContain('+FOREST:');
  });
  it('the claim year changes the id for every composed segment set', () => {
    const o = make(L, { legality: { ...legal, supportedRegion: L.supportedRegion } });
    expect(o.rulesetIdFor(2020)).not.toBe(o.rulesetIdFor(2021));
    expect(o.rulesetIdFor(2020)).toContain('+LEGAL:');
    expect(o.rulesetIdFor(2020)).toContain('+FOREST:');
  });
  it('the order is YIELD, FOREST, LEGAL', () => {
    const id = make(L, { legality: legal }).rulesetId;
    expect(id.indexOf('+YIELD:')).toBeLessThan(id.indexOf('+FOREST:'));
    expect(id.indexOf('+FOREST:')).toBeLessThan(id.indexOf('+LEGAL:'));
  });
  it('oracleRulesetId (used to pin a policy wallet) equals the id the oracle signs under', () => {
    expect(oracleRulesetId({ layers: L })).toBe(make(L).rulesetId);
    expect(oracleRulesetId({ layers: L, legality: legal })).toBe(make(L, { legality: legal }).rulesetId);
  });
});
