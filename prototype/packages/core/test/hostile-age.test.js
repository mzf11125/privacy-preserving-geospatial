import { describe, it, expect } from 'vitest';
import { computeYieldCap, checkCoordinates, aggregateAgeSamples, yieldRulesetId, DEFAULT_AGE_SAMPLING, extractEvidenceBundle, computeGeoVerdict } from '../src/index.js';

const poly = (ring) => ({ type: 'Polygon', coordinates: [ring] });
const sq = (x, y, d) => poly([[x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y]]);
const okLookup = () => ({ ok: true, ageClass: 'prime', majorityPlantingYear: 2010, majorityShare: 1 });
const run = (geometry, extra = {}) => computeYieldCap([{ plot_id: 'h', geometry }], { ageLookup: okLookup, ...extra });

describe('checkCoordinates (validated before any raster or area work)', () => {
  const bad = {
    '1e999 parses to Infinity': JSON.parse('{"type":"Polygon","coordinates":[[[-1e999,-1e999],[1e999,-1e999],[1e999,1e999],[-1e999,-1e999]]]}'),
    null: poly([[101.5, 0.3], [101.6, null], [101.6, 0.4], [101.5, 0.3]]),
    'null pair': poly([[null, null], [null, null], [null, null], [null, null]]),
    string: poly([['101.5', '0.3'], [101.6, 0.3], [101.6, 0.4], ['101.5', '0.3']]),
    NaN: poly([[NaN, 0.3], [101.6, 0.3], [101.6, 0.4], [NaN, 0.3]]),
    Infinity: poly([[Infinity, 0.3], [101.6, 0.3], [101.6, 0.4], [Infinity, 0.3]]),
    'lon out of range': poly([[181, 0.3], [101.6, 0.3], [101.6, 0.4], [181, 0.3]]),
    'lat out of range': poly([[101.5, 91], [101.6, 0.3], [101.6, 0.4], [101.5, 91]]),
    'ring not array': { type: 'Polygon', coordinates: ['x'] },
    'position too short': poly([[101.5], [101.6, 0.3], [101.6, 0.4], [101.5]]),
    'too many vertices': poly(Array.from({ length: DEFAULT_AGE_SAMPLING.maxVertices + 1 }, (_, i) => [101 + i * 1e-7, 0.3])),
    'not a polygon': { type: 'Point', coordinates: [101, 0.3] },
  };
  for (const [name, g] of Object.entries(bad)) {
    it(`rejects ${name}`, () => { expect(checkCoordinates(g)).toBeTypeOf('string'); });
  }
  it('accepts a normal plot and never throws on garbage', () => {
    expect(checkCoordinates(sq(101.5, 0.3, 0.001))).toBeNull();
    for (const g of [undefined, null, 5, 'x', [], {}, { type: 'Polygon' }]) expect(() => checkCoordinates(g)).not.toThrow();
  });
});

describe('computeYieldCap fails closed on hostile input and never throws', () => {
  it('hostile coordinates are unrated invalid_geometry and the lookup is never called', () => {
    let calls = 0;
    const lookup = () => { calls++; return { ok: true, ageClass: 'prime' }; };
    for (const g of [
      JSON.parse('{"type":"Polygon","coordinates":[[[-1e999,-1e999],[1e999,-1e999],[1e999,1e999],[-1e999,-1e999]]]}'),
      poly([[101.5, 0.3], [101.6, null], [101.6, 0.4], [101.5, 0.3]]),
      poly([['101.5', '0.3'], [101.6, 0.3], [101.6, 0.4], ['101.5', '0.3']]),
    ]) {
      const r = computeYieldCap([{ plot_id: 'h', geometry: g }], { ageLookup: lookup });
      expect(r.unrated.map((u) => u.why)).toContain('invalid_geometry');
      expect(r.capKg).toBe(0);
    }
    expect(calls).toBe(0);
  });
  it('a lookup that throws becomes age_lookup_error', () => {
    const r = run(sq(101.5, 0.3, 0.001), { ageLookup: () => { throw new RangeError('Set maximum size exceeded'); } });
    expect(r.unrated).toEqual([{ plot_id: 'h', why: 'age_lookup_error' }]);
  });
  it('a lookup that returns garbage is unrated, not a rating', () => {
    for (const out of [undefined, null, 5, { ok: false }, { ok: true, ageClass: 'nonsense' }]) {
      const r = run(sq(101.5, 0.3, 0.001), { ageLookup: () => out });
      expect(r.unrated.length).toBeGreaterThan(0);
    }
  });
  it('plot.derivedAge is ignored: a caller cannot inject an age', () => {
    const plot = { plot_id: 'h', geometry: sq(101.5, 0.3, 0.001), derivedAge: { ok: true, ageClass: 'prime', majorityPlantingYear: 2010 } };
    const r = computeYieldCap([plot], {});
    expect(r.unrated).toEqual([{ plot_id: 'h', why: 'no_age_lookup' }]);
    const r2 = computeYieldCap([plot], { ageLookup: () => ({ ok: false, why: 'outside_tiles' }) });
    expect(r2.unrated).toEqual([{ plot_id: 'h', why: 'outside_tiles' }]);
  });
  it('time budget: 500 hostile plots are all refused fast (well under 1 s per plot)', () => {
    const inf = JSON.parse('{"type":"Polygon","coordinates":[[[-1e999,-1e999],[1e999,-1e999],[1e999,1e999],[-1e999,-1e999]]]}');
    const plots = Array.from({ length: 500 }, (_, i) => ({
      plot_id: `h${i}`,
      geometry: i % 3 === 0 ? inf : i % 3 === 1 ? poly([[101.5, 0.3], [101.6, null], [101.6, 0.4], [101.5, 0.3]]) : poly([['a', 'b'], [1, 2], [3, 4], ['a', 'b']]),
    }));
    const t = performance.now();
    const r = computeYieldCap(plots, { ageLookup: okLookup });
    const ms = performance.now() - t;
    expect(r.unrated.length).toBe(500);
    expect(ms).toBeLessThan(1000); // the whole batch, so under 2 ms per plot
  });
});

describe('palm share, boundary flag and ruleset binding', () => {
  it('partial_palm_cover: a plot that is mostly not palm is unrated', () => {
    const s = [{ plantingYear: 0, areaHa: 6 }, { plantingYear: 2010, areaHa: 4 }];
    const r = aggregateAgeSamples(s, { referenceYear: 2021 });
    expect(r.ok).toBe(false);
    expect(r.why).toBe('partial_palm_cover');
    expect(r.palmShare).toBeCloseTo(0.4, 6);
    expect(aggregateAgeSamples([{ plantingYear: 0, areaHa: 1 }, { plantingYear: 2010, areaHa: 9 }], { referenceYear: 2021 }).ok).toBe(true);
    expect(aggregateAgeSamples(s, { referenceYear: 2021, minPalmShare: 0.4 }).ok).toBe(true);
  });
  it('flags plots within one RMSE of a bucket edge but does not refuse them', () => {
    const at = (y) => aggregateAgeSamples([{ plantingYear: y, areaHa: 1 }], { referenceYear: 2021 });
    expect(at(2010).ok).toBe(true); // age 11, edges at 2.5, 7.5, 18.5 so 4.0 to the nearest
    expect(at(2010).nearBoundary).toBe(false);
    expect(at(2005).nearBoundary).toBe(true); // age 16, 2.5 from 18.5
    expect(at(2000).nearBoundary).toBe(true); // age 21, 2.5 from 18.5
    expect(at(1995).nearBoundary).toBe(false); // age 26
    expect(at(2016).nearBoundary).toBe(true); // age 5, between 2.5 and 7.5
  });
  it('flags a claim year beyond the dataset end', () => {
    const a = aggregateAgeSamples([{ plantingYear: 2010, areaHa: 1 }], { referenceYear: 2026 });
    expect(a.referenceYearBeyondDataset).toBe(true);
    expect(aggregateAgeSamples([{ plantingYear: 2010, areaHa: 1 }], { referenceYear: 2021 }).referenceYearBeyondDataset).toBe(false);
  });
  it('the ruleset id binds the sampling caps (SUB), palm share, RMSE and the tile manifest hash', () => {
    const d = yieldRulesetId();
    expect(yieldRulesetId({ ageSampling: { subpixels: 5 } })).not.toBe(d);
    expect(yieldRulesetId({ ageSampling: { maxWindowPixels: 99999 } })).not.toBe(d);
    expect(yieldRulesetId({ ageSampling: { minCoverageShare: 0.5 } })).not.toBe(d);
    expect(yieldRulesetId({ minPalmShare: 0.5 })).not.toBe(d);
    expect(yieldRulesetId({ ageRmseYears: 1 })).not.toBe(d);
    expect(yieldRulesetId({ ageDataset: { tilesManifestSha256: 'x' } })).not.toBe(d);
    expect(yieldRulesetId({ ageDataset: { datasetEndYear: 2022 } })).not.toBe(d);
    expect(yieldRulesetId({ referenceYear: 2026 })).not.toBe(d);
  });
  it('rejects nonsense sampling parameters at construction', () => {
    expect(() => yieldRulesetId({ ageSampling: { subpixels: 0 } })).toThrow(RangeError);
    expect(() => yieldRulesetId({ ageSampling: { maxWork: -1 } })).toThrow(RangeError);
    expect(() => yieldRulesetId({ minPalmShare: 0 })).toThrow(RangeError);
  });
});

describe('declaredAreaHa that is not a finite number is refused to Review', () => {
  const sqm = { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.1], [101.502, 0.102], [101.5, 0.102], [101.5, 0.1]]] };
  const run = (declaredAreaHa) => {
    const { bundle } = extractEvidenceBundle({ plots: [{ plot_id: 'a', declaredAreaHa, geometry: sqm }] });
    return computeGeoVerdict(bundle.plots[0], { post2020Loss: [], forestBaselines: [], protectedAreas: [] });
  };
  it.each([['object', { a: 1 }], ['array', [5]], ['string', '5'], ['boolean', true]])('%s is declared_area_invalid and Review', (_n, v) => {
    const r = run(v);
    expect(r.status).toBe('review');
    expect(r.rules.map((x) => x.rule)).toContain('declared_area_invalid');
  });
  it('absent, null and a real number are unchanged (no declared_area_invalid)', () => {
    for (const v of [undefined, null, 0.05]) expect(run(v).rules.map((x) => x.rule)).not.toContain('declared_area_invalid');
  });
});
