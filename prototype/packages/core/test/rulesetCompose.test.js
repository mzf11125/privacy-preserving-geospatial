import { describe, it, expect } from 'vitest';
import { composeRulesetId, yieldRulesetId, legalityRulesetId, forestBaselineRulesetId, lossLayerRulesetId, DEFAULT_YIELD_PARAMS } from '../src/index.js';

const layer = (id, c = 'a') => ({ id, version: 'v1', sha256: c.repeat(64), featureCount: 3 });
const lossLayer = (id = 'hansen-loss', c = 'a') => ({ ...layer(id, c), lossYearFrom: 2021, lossYearTo: 2025 });
const ageDataset = { doi: '10.5281/zenodo.13379129', version: 'v1.2', sha256: 'b'.repeat(64), datasetEndYear: 2021, tilesManifestSha256: 'c'.repeat(64) };
const base = {
  yieldParams: { ageDataset },
  forestBaseline: layer('jrc-forest'),
  lossLayer: lossLayer(),
  legality: { ...layer('concessions'), supportedRegion: layer('region', 'd') },
};
const id = (over = {}) => composeRulesetId({ ...base, ...over });
const withAge = (patch) => ({ yieldParams: { ageDataset: { ...ageDataset, ...patch } } });

describe('composeRulesetId binds every input, in a fixed order', () => {
  it('is deterministic', () => {
    expect(id()).toBe(id());
    expect(id()).toBe(composeRulesetId(JSON.parse(JSON.stringify(base))));
  });
  it('has the documented order: YIELD, FOREST, LOSS, LEGAL', () => {
    const v = id();
    expect(v.indexOf('+YIELD:')).toBeGreaterThan(0);
    expect(v.indexOf('+FOREST:')).toBeGreaterThan(v.indexOf('+YIELD:'));
    expect(v.indexOf('+LOSS:')).toBeGreaterThan(v.indexOf('+FOREST:'));
    expect(v.indexOf('+LEGAL:')).toBeGreaterThan(v.indexOf('+LOSS:'));
    expect(v).toBe(legalityRulesetId(lossLayerRulesetId(forestBaselineRulesetId(yieldRulesetId(base.yieldParams), base.forestBaseline), base.lossLayer), base.legality));
  });
  const cases = {
    'yield table value': { yieldParams: { ...base.yieldParams, yieldTPerHaYear: { ...DEFAULT_YIELD_PARAMS.yieldTPerHaYear, prime: 26 } } },
    'sampling cap maxWork': { yieldParams: { ...base.yieldParams, ageSampling: { maxWork: 1000 } } },
    'sampling cap maxVertices': { yieldParams: { ...base.yieldParams, ageSampling: { maxVertices: 100 } } },
    'claim year': { yieldParams: { ...base.yieldParams, referenceYear: 2020 } },
    'Descals DOI': withAge({ doi: '10.5281/zenodo.0000000' }),
    'Descals version': withAge({ version: 'v1.3' }),
    'Descals sha256': withAge({ sha256: 'e'.repeat(64) }),
    'Descals tiles manifest sha256': withAge({ tilesManifestSha256: 'f'.repeat(64) }),
    'forest baseline id': { forestBaseline: layer('other-forest') },
    'forest baseline version': { forestBaseline: { ...layer('jrc-forest'), version: 'v5' } },
    'forest baseline sha256': { forestBaseline: layer('jrc-forest', '1') },
    'forest baseline featureCount': { forestBaseline: { ...layer('jrc-forest'), featureCount: 4 } },
    'forest baseline dropped': { forestBaseline: null },
    'loss layer id': { lossLayer: lossLayer('other-loss') },
    'loss layer version': { lossLayer: { ...lossLayer(), version: 'GFC-2024-v1.12' } },
    'loss layer sha256': { lossLayer: lossLayer('hansen-loss', '1') },
    'loss layer featureCount': { lossLayer: { ...lossLayer(), featureCount: 4 } },
    'loss year from': { lossLayer: { ...lossLayer(), lossYearFrom: 2020 } },
    'loss year to': { lossLayer: { ...lossLayer(), lossYearTo: 2024 } },
    'loss layer dropped': { lossLayer: null },
    'legality id': { legality: { ...base.legality, id: 'other-concessions' } },
    'legality version': { legality: { ...base.legality, version: 'v2' } },
    'legality sha256': { legality: { ...base.legality, sha256: '2'.repeat(64) } },
    'legality dropped': { legality: null },
    'supportedRegion sha256': { legality: { ...base.legality, supportedRegion: layer('region', '3') } },
    'supportedRegion version': { legality: { ...base.legality, supportedRegion: { ...layer('region', 'd'), version: 'v2' } } },
    'supportedRegion dropped': { legality: { ...layer('concessions') } },
  };
  for (const [name, over] of Object.entries(cases)) {
    it(`changing ${name} changes the id`, () => {
      expect(id(over)).not.toBe(id());
    });
  }
  it('all variants are pairwise different (no collisions)', () => {
    const ids = [id(), ...Object.values(cases).map((o) => id(o))];
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('a layer bound as forest baseline cannot collide with the same bytes bound as legality', () => {
    const d = layer('same');
    expect(composeRulesetId({ forestBaseline: d })).not.toBe(composeRulesetId({ legality: d }));
  });
  it('a loss layer cannot collide with the same bytes bound as forest baseline', () => {
    expect(composeRulesetId({ lossLayer: lossLayer('same') })).not.toBe(composeRulesetId({ forestBaseline: layer('same') }));
  });
  it('rejects a malformed loss layer descriptor', () => {
    expect(() => id({ lossLayer: { ...lossLayer(), sha256: 'nothex' } })).toThrow(TypeError);
    expect(() => id({ lossLayer: { ...lossLayer(), lossYearFrom: 2026, lossYearTo: 2025 } })).toThrow(TypeError);
    expect(() => id({ lossLayer: layer('no-years') })).toThrow(TypeError);
  });
  it('rejects a malformed descriptor', () => {
    expect(() => id({ forestBaseline: { ...layer('x'), sha256: 'nothex' } })).toThrow(TypeError);
  });
});
