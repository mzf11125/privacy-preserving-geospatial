import { describe, it, expect } from 'vitest';
import { computeYieldCap, checkProduction, polygonAreaHa } from '../src/index.js';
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
    const plots = Array.from({ length: 200 }, (_, i) => plotAt(i % 50, i % 2 ? 'prime' : 'old'));
    const cap = computeYieldCap(plots, P);
    expect(cap.perPlot).toHaveLength(200);
    expect(cap.capKg).toBeCloseTo(cap.perPlot.reduce((s, x) => s + x.capKg, 0), 6);
  });
  it('rejects negative or non-finite parameters and claims', () => {
    expect(() => computeYieldCap([], { extractionFactor: -1 })).toThrow(RangeError);
    expect(() => computeYieldCap([], { yieldTPerHaYear: { prime: NaN } })).toThrow(RangeError);
    expect(() => checkProduction(-1, { capKg: 1 })).toThrow(RangeError);
    expect(() => checkProduction(NaN, { capKg: 1 })).toThrow(RangeError);
  });
  it('property: adding a plot never lowers the cap (seeded random, 300 trials)', () => {
    let s = 12345;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const classes = ['immature', 'young', 'prime', 'old', 'bogus', undefined];
    for (let t = 0; t < 300; t++) {
      const plots = Array.from({ length: Math.floor(rnd() * 6) }, (_, i) => plotAt(i, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.01));
      const extra = plotAt(9, classes[Math.floor(rnd() * 6)], 0.0005 + rnd() * 0.01);
      expect(computeYieldCap([...plots, extra]).capKg).toBeGreaterThanOrEqual(computeYieldCap(plots).capKg);
    }
  });
});
