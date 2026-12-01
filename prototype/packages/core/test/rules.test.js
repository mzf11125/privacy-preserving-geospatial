import { describe, it, expect } from 'vitest';
import { evaluateRules, computeGeoVerdict } from '../src/rules.js';
import { layers, plot, square } from './fixtures.js';

const ruleCodes = (p, l = layers) => evaluateRules(p, l).map(r => r.rule);

describe('evaluateRules with injected layers', () => {
  it('fires nothing for a clean plot', () => {
    expect(evaluateRules(plot(), layers)).toEqual([]);
  });

  it('works with no layers at all', () => {
    expect(evaluateRules(plot())).toEqual([]);
  });

  it('flags post-2020 loss intersection and names the overlay', () => {
    const r = evaluateRules(plot({ geometry: square(102.01, 0.51, 0.002), area: 4.9 }), layers);
    expect(r.map(x => x.rule)).toContain('high_risk_intersection');
    expect(r.find(x => x.rule === 'high_risk_intersection').inputs.overlay).toBe('Loss A');
  });

  it('flags forest baseline / protected intersection', () => {
    expect(ruleCodes(plot({ geometry: square(101.52, 0.32, 0.002) }))).toContain('protected_area_intersection');
  });

  it('intersects a MultiPolygon layer member', () => {
    expect(ruleCodes(plot({ geometry: square(101.33, 0.03, 0.002) }))).toContain('protected_area_intersection');
  });

  it('respects holes in a layer polygon', () => {
    // Fully inside the hole of Protected C: no intersection.
    expect(ruleCodes(plot({ geometry: square(101.045, 0.045, 0.005), area: 0.31 }))).not.toContain('protected_area_intersection');
    // Straddling the hole edge: intersects.
    expect(ruleCodes(plot({ geometry: square(101.03, 0.03, 0.015), area: 2.8 }))).toContain('protected_area_intersection');
  });

  it('does not count edge-touching a layer as an intersection', () => {
    // Loss A spans lng 102.0-102.02; this plot starts exactly at 102.02.
    expect(ruleCodes(plot({ geometry: square(102.02, 0.5, 0.002) }))).not.toContain('high_risk_intersection');
  });

  it('screens a MultiPolygon plot', () => {
    const mp = { type: 'MultiPolygon', coordinates: [square(101.5, 0.1).coordinates, square(102.005, 0.505, 0.002).coordinates] };
    expect(ruleCodes(plot({ geometry: mp, area: 9.8 }))).toContain('high_risk_intersection');
  });

  it('reports a bow-tie and does not crash', () => {
    const bow = { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.102], [101.502, 0.1], [101.5, 0.102], [101.5, 0.1]]] };
    expect(ruleCodes(plot({ geometry: bow }))).toContain('self_intersection');
  });

  it('stops at blocking findings', () => {
    expect(ruleCodes({ plot_id: 'X', area: 1 })).toEqual(['missing_geometry']);
  });

  it('flags a declared area far from the measured area', () => {
    expect(ruleCodes(plot({ area: 20 }))).toContain('area_mismatch');
  });

  it('honours configurable max area', () => {
    const r = evaluateRules(plot({ area: 4.9 }), layers, { limits: { maxAreaHa: 2 } });
    expect(r.map(x => x.rule)).toContain('area_too_large');
  });
});

describe('computeGeoVerdict', () => {
  it('passes a clean plot with a low score', () => {
    const v = computeGeoVerdict(plot(), layers);
    expect(v.status).toBe('compliant');
    expect(v.riskScore).toBeLessThan(35);
  });

  it('rejects self-intersection, outside Indonesia, swapped coords and tiny area', () => {
    const bow = { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.102], [101.502, 0.1], [101.5, 0.102], [101.5, 0.1]]] };
    for (const geometry of [bow, square(2.35, 48.85), square(101.5, 0.1, 0.00001)]) {
      expect(computeGeoVerdict(plot({ geometry, area: undefined }), layers).status).toBe('rejected');
    }
  });

  it('sends protected area and large area to review, loss to rejected', () => {
    expect(computeGeoVerdict(plot({ geometry: square(101.52, 0.32, 0.002) }), layers).status).toBe('review');
    expect(computeGeoVerdict(plot({ geometry: square(102.01, 0.51, 0.002) }), layers).status).toBe('rejected');
    expect(computeGeoVerdict(plot(), layers, { limits: { maxAreaHa: 1 } }).status).toBe('review');
  });

  it('ignores info-level duplicate vertices', () => {
    const dup = { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.1], [101.502, 0.1], [101.502, 0.102], [101.5, 0.102], [101.5, 0.1]]] };
    const v = computeGeoVerdict(plot({ geometry: dup }), layers);
    expect(v.status).toBe('compliant');
    expect(v.rules.map(r => r.rule)).toEqual(['duplicate_vertices']);
  });
});

describe('post-2020 loss overlap threshold (Fail only when material)', () => {
  // The fixture loss square has its west edge at lng 102.0. A plot of side d whose east edge sits at
  // 102.0 + w overlaps the loss by w/d of its width.
  const straddle = (d, overlapShare) => square(102.0 + d * overlapShare - d, 0.51, d);
  const loss = (geometry) => evaluateRules(plot({ geometry, area: undefined }), layers).find(r => r.rule === 'high_risk_intersection' || r.rule === 'loss_minor_overlap');

  it('fails a plot that is half inside loss', () => {
    const r = loss(straddle(0.002, 0.5));
    expect(r.rule).toBe('high_risk_intersection');
    expect(r.inputs.overlapPct).toBeGreaterThan(40);
  });

  it('sends a ~0.05 ha sliver (about 1% of a 4.9 ha plot) to Review with the numbers', () => {
    const r = loss(straddle(0.002, 0.01));
    expect(r.rule).toBe('loss_minor_overlap');
    expect(r.inputs.overlapHa).toBeLessThan(0.1);
    expect(r.inputs.overlapPct).toBeLessThan(2);
    expect(computeGeoVerdict(plot({ geometry: straddle(0.002, 0.01), area: undefined }), layers).status).not.toBe('rejected');
  });

  it('needs BOTH 0.1 ha and 5% of the plot: 3% of a 4.9 ha plot (0.15 ha) is still only Review', () => {
    const r = loss(straddle(0.002, 0.03));
    expect(r.inputs.overlapHa).toBeGreaterThan(0.1);
    expect(r.rule).toBe('loss_minor_overlap');
  });

  it('fails a small plot when the overlap is both >= 0.1 ha and >= 5%', () => {
    const r = loss(straddle(0.0005, 0.4)); // ~0.31 ha plot, ~0.12 ha inside loss
    expect(r.rule).toBe('high_risk_intersection');
  });

  it('keeps a small plot with < 0.1 ha inside loss at Review even when that is a large share of it', () => {
    const r = loss(straddle(0.0005, 0.13)); // ~0.04 ha inside loss
    expect(r.rule).toBe('loss_minor_overlap');
    expect(r.inputs.overlapHa).toBeLessThan(0.1);
  });

  it('honours configurable thresholds', () => {
    const geometry = straddle(0.002, 0.03);
    const strict = evaluateRules(plot({ geometry, area: undefined }), layers, { limits: { lossMinHa: 0.01, lossFraction: 0.01 } });
    expect(strict.map(r => r.rule)).toContain('high_risk_intersection');
  });

  it('a plot fully inside loss still fails', () => {
    expect(ruleCodes(plot({ geometry: square(102.01, 0.51, 0.002), area: undefined }))).toContain('high_risk_intersection');
  });
});
