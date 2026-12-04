import { describe, it, expect } from 'vitest';
import {
  computeYieldCap, checkProduction, polygonAreaHa, yieldRulesetId, rulesetVersionHash, RULESET_VERSION,
  classifyPlantingYear, aggregateAgeSamples, DEFAULT_YIELD_PARAMS, YIELD_CEILING_T_FFB_HA_YEAR,
} from '../src/index.js';
import { square } from './fixtures.js';

const P = { yieldTPerHaYear: { prime: 20, old: 10 }, extractionFactor: 1, ageLookup: (pl) => ({ ok: true, ageClass: pl.ageClass }) };
const plotAt = (i, ageClass = 'prime', d = 0.002) => ({ plot_id: `p${i}`, geometry: square(101 + i * 0.01, 0.1, d), ageClass });

describe('computeYieldCap', () => {
  it('equals area x yield x k, using the engine area not a declared one', () => {
    const pl = { ...plotAt(0), area: 999999 };
    const cap = computeYieldCap([pl], P);
    expect(cap.capKg).toBeCloseTo(polygonAreaHa(pl.geometry) * 20 * 1000, 6);
  });
  it('exactly at the cap passes, 1 percent over does not', () => {
    const cap = computeYieldCap([plotAt(0)], P);
    expect(checkProduction(cap.capKg, cap).ok).toBe(true);
    expect(checkProduction(cap.capKg * 1.01, cap).ok).toBe(false);
  });
  it('zero area gives a zero cap, so any positive claim fails and zero passes', () => {
    const cap = computeYieldCap([{ plot_id: 'z', geometry: null, ageClass: 'prime' }], P);
    expect(cap.capKg).toBe(0);
    expect(cap.unrated).toEqual([{ plot_id: 'z', why: 'no_geometry' }]);
    expect(checkProduction(0, cap).ok).toBe(true);
    expect(checkProduction(1, cap).ok).toBe(false);
  });
  it('unknown age class is unrated and contributes nothing', () => {
    const cap = computeYieldCap([plotAt(0, 'bogus')], P);
    expect(cap.capKg).toBe(0);
    expect(cap.unrated[0].why).toBe('unknown_age_class');
    expect(computeYieldCap([plotAt(0, 'toString')], P).unrated[0].why).toBe('unknown_age_class');
  });
  it('immature default is a zero cap', () => { expect(computeYieldCap([plotAt(0, 'immature')], { ageLookup: (pl) => ({ ok: true, ageClass: pl.ageClass }) }).capKg).toBe(0); });
  it('many plots sum', () => {
    const plots = Array.from({ length: 200 }, (_, i) => plotAt(i, i % 2 ? 'prime' : 'old'));
    const cap = computeYieldCap(plots, P);
    expect(cap.perPlot).toHaveLength(200);
    expect(cap.capKg).toBeCloseTo(cap.perPlot.reduce((s, x) => s + x.capKg, 0), 6);
  });
  it('rejects negative or non-finite parameters and claims', () => {
    expect(() => computeYieldCap([], { extractionFactor: -1 })).toThrow(RangeError);
    expect(() => computeYieldCap([], { yieldTPerHaYear: { prime: NaN } })).toThrow(RangeError);
  });
  it('property: adding a plot never lowers the cap (seeded random, 300 trials)', () => {
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const classes = ['immature', 'young', 'prime', 'old', 'bogus', undefined];
    const lookup = { ageLookup: (pl) => ({ ok: true, ageClass: pl.ageClass }) };
    for (let t = 0; t < 300; t++) {
      const plots = Array.from({ length: Math.floor(rnd() * 6) }, (_, i) => plotAt(i, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.008));
      const extra = plotAt(9, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.008);
      expect(computeYieldCap([...plots, extra], lookup).capKg).toBeGreaterThanOrEqual(computeYieldCap(plots, lookup).capKg);
    }
  });

  it('checkProduction fails closed on every non-finite, negative, string or infinite input and never throws', () => {
    const cap = { capKg: 100 };
    for (const bad of [NaN, Infinity, -Infinity, -1, '5', '1e3', null, undefined, {}, [], 1e308 + 1e308]) {
      const r = checkProduction(bad, cap);
      expect(r.ok, String(bad)).toBe(false);
      expect(r.invalid).toBe(true);
    }
    for (const badCap of [{ capKg: NaN }, { capKg: Infinity }, { capKg: -1 }, { capKg: '9' }, {}, null, undefined]) {
      expect(checkProduction(1, badCap).ok).toBe(false);
      expect(checkProduction(0, badCap).ok).toBe(false);
    }
    expect(checkProduction(100, cap).ok).toBe(true);
  });
  it('two finite 1e308 deliveries overflow to Infinity and are refused, not thrown', () => {
    const sum = 1e308 + 1e308;
    expect(sum).toBe(Infinity);
    expect(checkProduction(sum, computeYieldCap([plotAt(0)], P)).ok).toBe(false);
  });
  it('a cap whose total overflows is NaN and unrated, so no claim passes', () => {
    const huge = { yieldTPerHaYear: { prime: 1e308 }, extractionFactor: 1e308, ageLookup: P.ageLookup };
    const cap = computeYieldCap([plotAt(0), plotAt(1)], huge);
    expect(Number.isNaN(cap.capKg)).toBe(true);
    expect(cap.unrated.some((u) => u.why === 'non_finite_cap')).toBe(true);
    expect(checkProduction(0, cap).ok).toBe(false);
  });
  it('a plots array that is not an array or too large fails closed', () => {
    for (const bad of [null, undefined, 'x', { length: 3 }, 5]) {
      const cap = computeYieldCap(bad, P);
      expect(Number.isNaN(cap.capKg)).toBe(true);
      expect(cap.unrated).toHaveLength(1);
    }
    const big = Array.from({ length: 501 }, (_, i) => plotAt(i));
    const cap = computeYieldCap(big, P);
    expect(Number.isNaN(cap.capKg)).toBe(true);
    expect(cap.unrated[0].why).toBe('too_many_plots');
  });
  it('500 copies of one plot do not multiply the cap, every copy is unrated', () => {
    const one = plotAt(0);
    const cap = computeYieldCap(Array.from({ length: 500 }, (_, i) => ({ ...one, plot_id: `c${i}` })), P);
    expect(cap.capKg).toBe(0);
    expect(cap.unrated).toHaveLength(500);
    expect(cap.unrated.every((u) => u.why === 'duplicate_geometry')).toBe(true);
  });
  it('two exact duplicates are both unrated, a distinct third plot is still rated', () => {
    const cap = computeYieldCap([plotAt(0), { ...plotAt(0), plot_id: 'dup' }, plotAt(5)], P);
    expect(cap.unrated.map((u) => u.why)).toEqual(['duplicate_geometry', 'duplicate_geometry']);
    expect(cap.capKg).toBeCloseTo(computeYieldCap([plotAt(5)], P).capKg, 6);
  });
  it('partially overlapping plots are unrated, touching plots are not', () => {
    const a = { plot_id: 'a', geometry: square(101, 0.1, 0.002), ageClass: 'prime' };
    const b = { plot_id: 'b', geometry: square(101.001, 0.1, 0.002), ageClass: 'prime' };
    const cap = computeYieldCap([a, b], P);
    expect(cap.capKg).toBe(0);
    expect(cap.unrated.map((u) => u.why)).toEqual(['overlapping_plots', 'overlapping_plots']);
    const c = { plot_id: 'c', geometry: square(101.002, 0.1, 0.002), ageClass: 'prime' };
    expect(computeYieldCap([a, c], P).unrated).toEqual([]);
  });
  it('a plot nested inside another is refused as overlapping', () => {
    const outer = { plot_id: 'o', geometry: square(101, 0.1, 0.004), ageClass: 'prime' };
    const inner = { plot_id: 'i', geometry: square(101.001, 0.101, 0.001), ageClass: 'prime' };
    expect(computeYieldCap([outer, inner], P).unrated).toHaveLength(2);
  });
  it('fails closed when no ageLookup is provided (self-declared ageClass is not trusted)', () => {
    const g = square(101, 0.1, 0.002);
    const cap = computeYieldCap([{ plot_id: 'x', geometry: g, ageClass: 'prime' }]);
    expect(cap.capKg).toBe(0);
    expect(cap.unrated).toEqual([{ plot_id: 'x', why: 'no_age_lookup' }]);
  });
  it('consistency check: declared ageClass that disagrees with derived age is unrated (declared_age_mismatch)', () => {
    const g = square(101, 0.1, 0.002);
    const cap = computeYieldCap(
      [{ plot_id: 'x', geometry: g, ageClass: 'prime' }],
      { ageLookup: () => ({ ok: true, ageClass: 'old', majorityPlantingYear: 1998, majorityShare: 1.0 }) },
    );
    expect(cap.capKg).toBe(0);
    expect(cap.unrated).toEqual([{ plot_id: 'x', why: 'declared_age_mismatch' }]);
  });
  it('derived ageClass is used when declared ageClass is omitted or matches', () => {
    const g = square(101, 0.1, 0.002);
    const lookup = () => ({ ok: true, ageClass: 'old', majorityPlantingYear: 1998, majorityShare: 0.9 });
    const c1 = computeYieldCap([{ plot_id: 'x', geometry: g }], { ...P, ageLookup: lookup });
    const c2 = computeYieldCap([{ plot_id: 'x', geometry: g, ageClass: 'old' }], { ...P, ageLookup: lookup });
    expect(c1.unrated).toEqual([]);
    expect(c1.capKg).toBeCloseTo(polygonAreaHa(g) * 10 * 1000, 6);
    expect(c2.capKg).toBeCloseTo(c1.capKg, 6);
  });
  it('classifyPlantingYear maps age = referenceYear - plantingYear to buckets and rejects future years', () => {
    expect(classifyPlantingYear(2020, 2021)).toBe('immature');
    expect(classifyPlantingYear(2016, 2021)).toBe('young');
    expect(classifyPlantingYear(2010, 2021)).toBe('prime');
    expect(classifyPlantingYear(1995, 2021)).toBe('old');
    expect(classifyPlantingYear(1989, 2021)).toBe('old');
    expect(classifyPlantingYear(2022, 2021)).toBeNull();
    expect(classifyPlantingYear(2022, 2026)).toBe('young');
    expect(classifyPlantingYear(0, 2021)).toBeNull();
  });
  it('aggregateAgeSamples handles area-weighted majority, no_palm_pixels, and mixed_age_classes', () => {
    expect(aggregateAgeSamples([{ plantingYear: 0, areaHa: 2 }], { referenceYear: 2021 }).why).toBe('no_palm_pixels');
    const mixed = aggregateAgeSamples([{ plantingYear: 2010, areaHa: 1.0 }, { plantingYear: 1995, areaHa: 1.0 }], { referenceYear: 2021 });
    expect(mixed.ok).toBe(false);
    expect(mixed.why).toBe('mixed_age_classes');
    const ok = aggregateAgeSamples([{ plantingYear: 0, areaHa: 5 }, { plantingYear: 2010, areaHa: 1.5 }, { plantingYear: 1995, areaHa: 0.5 }], { referenceYear: 2021, minPalmShare: 0.2 });
    expect(ok.ok).toBe(true);
    expect(ok.ageClass).toBe('prime');
    expect(ok.majorityPlantingYear).toBe(2010);
    expect(ok.majorityShare).toBeCloseTo(0.75, 6);
  });
  it('yieldRulesetId binds dataset DOI, version, sha256, and referenceYear', () => {
    const d = yieldRulesetId();
    expect(yieldRulesetId({})).toBe(d);
    expect(yieldRulesetId({ yieldTPerHaYear: { prime: 30.6 } })).toBe(d);
    expect(yieldRulesetId({ yieldTPerHaYear: { prime: 26 } })).not.toBe(d);
    expect(yieldRulesetId({ extractionFactor: 0.2 })).not.toBe(d);
    expect(yieldRulesetId({ periodYears: 2 })).not.toBe(d);
    expect(yieldRulesetId({ referenceYear: 2026 })).not.toBe(d);
    expect(yieldRulesetId({ ageDataset: { sha256: 'deadbeef' } })).not.toBe(d);
    expect(yieldRulesetId({ ageDataset: { version: 'v2.0' } })).not.toBe(d);
    expect(d.startsWith(`${RULESET_VERSION}+YIELD:0x`)).toBe(true);
    expect(rulesetVersionHash(d)).not.toBe(rulesetVersionHash(yieldRulesetId({ periodYears: 2 })));
    expect(() => yieldRulesetId({ extractionFactor: -1 })).toThrow(RangeError);
    expect(() => yieldRulesetId({ referenceYear: 1800 })).toThrow(RangeError);
  });
  it('default production cap is a ceiling: 30.6 t FFB/ha/yr for young, prime and old, 0 for immature', () => {
    const y = DEFAULT_YIELD_PARAMS.yieldTPerHaYear;
    expect(y).toEqual({ immature: 0, young: 30.6, prime: 30.6, old: 30.6 });
    expect(YIELD_CEILING_T_FFB_HA_YEAR).toBe(30.6);
    const ha = polygonAreaHa(square(101, 0.1, 0.01));
    for (const [cls, per] of [['young', 30.6], ['prime', 30.6], ['old', 30.6], ['immature', 0]]) {
      const plot = { plot_id: cls, geometry: square(101, 0.1, 0.01), ageClass: cls };
      const cap = computeYieldCap([plot], { ageLookup: (pl) => ({ ok: true, ageClass: pl.ageClass }) });
      expect(cap.capKg).toBeCloseTo(ha * per * 1000, 3);
    }
  });
  it('the ceiling table changes the derived ruleset id versus the old placeholder table (10, 25, 15)', () => {
    const old = yieldRulesetId({ yieldTPerHaYear: { immature: 0, young: 10, prime: 25, old: 15 } });
    expect(old).not.toBe(yieldRulesetId());
    expect(yieldRulesetId()).toBe(yieldRulesetId({ yieldTPerHaYear: { immature: 0, young: 30.6, prime: 30.6, old: 30.6 } }));
  });
});
