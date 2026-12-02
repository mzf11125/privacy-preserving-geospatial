import { describe, it, expect } from 'vitest';
import { computeYieldCap, checkProduction, polygonAreaHa, yieldRulesetId, rulesetVersionHash, RULESET_VERSION } from '../src/index.js';
import { square } from './fixtures.js';

const P = { yieldTPerHaYear: { prime: 20, old: 10 }, extractionFactor: 1 };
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
  it('immature default is a zero cap', () => { expect(computeYieldCap([plotAt(0, 'immature')]).capKg).toBe(0); });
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
    for (let t = 0; t < 300; t++) {
      const plots = Array.from({ length: Math.floor(rnd() * 6) }, (_, i) => plotAt(i, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.008));
      const extra = plotAt(9, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.008);
      expect(computeYieldCap([...plots, extra]).capKg).toBeGreaterThanOrEqual(computeYieldCap(plots).capKg);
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
    const huge = { yieldTPerHaYear: { prime: 1e308 }, extractionFactor: 1e308 };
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
  it('ageClass is self-declared, so declaring prime on an old plot raises the cap (documented, not detected)', () => {
    const g = square(101, 0.1, 0.002);
    const asOld = computeYieldCap([{ plot_id: 'x', geometry: g, ageClass: 'old' }], P).capKg;
    const asPrime = computeYieldCap([{ plot_id: 'x', geometry: g, ageClass: 'prime' }], P).capKg;
    expect(asPrime).toBeGreaterThan(asOld);
  });
  it('yieldRulesetId differs per yield table, is stable, and keeps the base id as a prefix', () => {
    const d = yieldRulesetId();
    expect(yieldRulesetId({})).toBe(d);
    expect(yieldRulesetId({ yieldTPerHaYear: { prime: 25 } })).toBe(d);
    expect(yieldRulesetId({ yieldTPerHaYear: { prime: 26 } })).not.toBe(d);
    expect(yieldRulesetId({ extractionFactor: 0.2 })).not.toBe(d);
    expect(yieldRulesetId({ periodYears: 2 })).not.toBe(d);
    expect(d.startsWith(`${RULESET_VERSION}+YIELD:0x`)).toBe(true);
    expect(rulesetVersionHash(d)).not.toBe(rulesetVersionHash(yieldRulesetId({ periodYears: 2 })));
    expect(() => yieldRulesetId({ extractionFactor: -1 })).toThrow(RangeError);
  });
});
