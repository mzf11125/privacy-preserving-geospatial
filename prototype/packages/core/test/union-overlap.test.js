import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { evaluateRules } from '../src/rules.js';
import { unionIntersectionAreaHa, intersectionAreaHa, polygonAreaHa } from '../src/geometry.js';
import { square } from './fixtures.js';

const fx = JSON.parse(fs.readFileSync(new URL('./fixtures/rand-1362.json', import.meta.url)));

describe('F6 union area of overlapping loss features', () => {
  it('counts two identical loss features once', () => {
    const g = square(100, 0, 0.01);
    const one = intersectionAreaHa(g, g);
    expect(unionIntersectionAreaHa(g, [g, g])).toBeCloseTo(one, 6);
  });

  it('rand-1362: overlap uses the union (3.816 ha, independent shapely value) not the sum (3.847 ha)', () => {
    const geoms = fx.loss.map(f => f.geometry);
    const sum = geoms.reduce((s, g) => s + intersectionAreaHa(fx.plot.geometry, g), 0);
    const uni = unionIntersectionAreaHa(fx.plot.geometry, geoms);
    expect(sum).toBeGreaterThan(3.84);
    expect(uni).toBeGreaterThan(3.80);
    expect(uni).toBeLessThan(3.8258); // threshold for fraction 0.1 on this 38.26 ha plot
  });

  it('rand-1362: verdict is Review (loss_minor_overlap) at fraction 0.1, as the independent check says', () => {
    const rules = evaluateRules(fx.plot, { post2020Loss: fx.loss, forestBaselines: [], protectedAreas: [] }, { limits: { lossFraction: 0.1, lossMinHa: 0.1 } });
    const codes = rules.map(r => r.rule);
    expect(codes).toContain('loss_minor_overlap');
    expect(codes).not.toContain('high_risk_intersection');
    const loss = rules.find(r => r.rule === 'loss_minor_overlap');
    expect(loss.inputs.overlapHa).toBeLessThan(3.8258);
    expect(polygonAreaHa(fx.plot.geometry)).toBeGreaterThan(38);
  });
});
