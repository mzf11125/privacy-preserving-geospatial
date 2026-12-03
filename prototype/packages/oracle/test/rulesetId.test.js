import { describe, it, expect } from 'vitest';
import { mkdtempSync, readdirSync, symlinkSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { privateKeyToAccount } from 'viem/accounts';
import { createOracle, oracleRulesetId } from '../src/oracle.js';
import { loadLayers, LAYER_DIR, LOSS_LAYER_ID, LOSS_LAYER_VERSION } from '../src/layers.js';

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
  it('the order is YIELD, FOREST, LOSS, LEGAL', () => {
    const id = make(L, { legality: legal }).rulesetId;
    expect(id.indexOf('+YIELD:')).toBeLessThan(id.indexOf('+FOREST:'));
    expect(id.indexOf('+FOREST:')).toBeLessThan(id.indexOf('+LOSS:'));
    expect(id.indexOf('+LOSS:')).toBeLessThan(id.indexOf('+LEGAL:'));
  });
  it('loadLayers exposes the loss layer descriptor, sha256 computed from the file bytes at load', () => {
    expect(L.lossLayer).toMatchObject({ id: LOSS_LAYER_ID, version: LOSS_LAYER_VERSION, lossYearFrom: 2021, lossYearTo: 2025 });
    expect(L.lossLayer.sha256).toBe(createHash('sha256').update(readFileSync(`${LAYER_DIR}layer_loss.geojson`)).digest('hex'));
    expect(L.lossLayer.featureCount).toBe(L.counts.post2020Loss);
    expect(make(L).rulesetId).toContain('+LOSS:');
  });
  it('a different loss layer id, version, sha256, feature count or year range changes the signed id', () => {
    const base = make(L).rulesetId;
    for (const patch of [{ id: 'other' }, { version: 'GFC-2024-v1.12' }, { sha256: '0'.repeat(64) }, { featureCount: 1 }, { lossYearTo: 2024 }]) {
      expect(make({ ...L, lossLayer: { ...L.lossLayer, ...patch } }).rulesetId).not.toBe(base);
    }
  });
  it('dropping the loss layer descriptor drops the +LOSS segment and changes the id', () => {
    const noLoss = make({ ...L, lossLayer: null }).rulesetId;
    expect(noLoss).not.toContain('+LOSS:');
    expect(noLoss).not.toBe(make(L).rulesetId);
  });
  it('a loss layer file with different bytes (same ids) gets a different ruleset id (the v1.12 versus v1.13 case)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'loss-layer-'));
    try {
      for (const f of readdirSync(LAYER_DIR)) if (f !== 'layer_loss.geojson') symlinkSync(join(LAYER_DIR, f), join(dir, f));
      const fc = JSON.parse(readFileSync(`${LAYER_DIR}layer_loss.geojson`, 'utf8'));
      fc.features = fc.features.filter((f) => f.properties.year !== 2025);
      writeFileSync(join(dir, 'layer_loss.geojson'), JSON.stringify(fc));
      const L2 = loadLayers(`${dir}/`);
      expect(L2.lossLayer.lossYearTo).toBe(2024);
      expect(L2.lossLayer.sha256).not.toBe(L.lossLayer.sha256);
      expect(oracleRulesetId({ layers: L2 })).not.toBe(oracleRulesetId({ layers: L }));
      // same descriptor id and version, only the bytes differ: still a different id
      const same = { ...L.lossLayer, sha256: L2.lossLayer.sha256 };
      expect(oracleRulesetId({ layers: L, lossLayer: same })).not.toBe(oracleRulesetId({ layers: L }));
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 60000);
  it('oracleRulesetId (used to pin a policy wallet) equals the id the oracle signs under', () => {
    expect(oracleRulesetId({ layers: L })).toBe(make(L).rulesetId);
    expect(oracleRulesetId({ layers: L, legality: legal })).toBe(make(L, { legality: legal }).rulesetId);
  });
});
