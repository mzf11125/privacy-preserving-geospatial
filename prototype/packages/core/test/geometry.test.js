import { describe, it, expect } from 'vitest';
import {
  polygonAreaHa, normalizeGeometry, inspectGeometry, overlapRatio, polygonsIntersect, intersectionAreaHa, isValidRing, INDONESIA_BBOX,
} from '../src/geometry.js';
import { square } from './fixtures.js';

const codes = (g, limits) => inspectGeometry(g, limits).map(f => f.rule);
const bowTie = { type: 'Polygon', coordinates: [[[101, 0.1], [101.002, 0.102], [101.002, 0.1], [101, 0.102], [101, 0.1]]] };

// Independent WGS84 reference: integrate M·N·cosφ over a lat/lng cell (Simpson).
function cellHa(lng1, lng2, lat1, lat2) {
  const a = 6378137, e2 = 0.00669437999014, n = 2000;
  const f = (deg) => {
    const p = (deg * Math.PI) / 180, s = Math.sin(p), w = 1 - e2 * s * s;
    return ((a * (1 - e2)) / w ** 1.5) * (a / Math.sqrt(w)) * Math.cos(p);
  };
  const h = (lat2 - lat1) / n;
  let sum = f(lat1) + f(lat2);
  for (let i = 1; i < n; i++) sum += f(lat1 + i * h) * (i % 2 ? 4 : 2);
  const dPhi = (h * Math.PI) / 180 / 3;
  return (sum * dPhi * ((lng2 - lng1) * Math.PI) / 180) / 10000;
}

describe('polygonAreaHa (geodesic)', () => {
  it('matches an independent WGS84 cell integration for a ring, polygon and MultiPolygon', () => {
    const sq = square(101, 0.1);
    const expected = cellHa(101, 101.002, 0.1, 0.102);
    expect(polygonAreaHa(sq.coordinates[0])).toBeCloseTo(expected, 6);
    expect(polygonAreaHa(sq)).toBeCloseTo(expected, 6);
    const mp = { type: 'MultiPolygon', coordinates: [sq.coordinates, square(102, 0.1).coordinates] };
    expect(polygonAreaHa(mp)).toBeCloseTo(expected * 2, 4);
  });

  it('subtracts holes', () => {
    const hole = { type: 'Polygon', coordinates: [square(101, 0.1, 0.01).coordinates[0], [[101.0025, 0.1025], [101.0025, 0.1075], [101.0075, 0.1075], [101.0075, 0.1025], [101.0025, 0.1025]]] };
    expect(polygonAreaHa(hole)).toBeLessThan(polygonAreaHa(square(101, 0.1, 0.01)) * 0.8);
  });

  it('returns 0 for non-polygons', () => {
    expect(polygonAreaHa(null)).toBe(0);
    expect(polygonAreaHa({ type: 'Point', coordinates: [1, 1] })).toBe(0);
  });
});

describe('normalizeGeometry', () => {
  it("rounds to 6 decimals", () => {
    const g = normalizeGeometry({ type: 'Polygon', coordinates: [[[101.12345678, 0.1], [101.2, 0.1], [101.2, 0.2], [101.12345678, 0.1]]] });
    expect(g.coordinates[0][0][0]).toBe(101.123457);
  });

  it('removes duplicate vertices and rewinds a clockwise ring to counter-clockwise', () => {
    const cw = { type: 'Polygon', coordinates: [[[101, 0.1], [101, 0.102], [101, 0.102], [101.002, 0.102], [101.002, 0.1], [101, 0.1]]] };
    const g = normalizeGeometry(cw);
    expect(g.coordinates[0]).toHaveLength(5);
    // exterior CCW: shoelace sum is positive
    const r = g.coordinates[0];
    let s = 0;
    for (let i = 0; i < r.length - 1; i++) s += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
    expect(s).toBeGreaterThan(0);
  });

  it('keeps MultiPolygon type and never throws on malformed input', () => {
    const mp = { type: 'MultiPolygon', coordinates: [square(101, 0.1).coordinates, square(102, 0.1).coordinates] };
    expect(normalizeGeometry(mp).type).toBe('MultiPolygon');
    expect(() => normalizeGeometry({ type: 'Polygon', coordinates: [[[1, 1], [2, 2]]] })).not.toThrow();
    expect(normalizeGeometry(undefined)).toBeUndefined();
  });

  it('is stable regardless of winding or start-vertex duplicates', () => {
    const a = normalizeGeometry(square(101, 0.1));
    const reversed = { type: 'Polygon', coordinates: [[...square(101, 0.1).coordinates[0]].reverse()] };
    expect(normalizeGeometry(reversed)).toEqual(a);
  });
});

describe('inspectGeometry', () => {
  it('accepts a clean polygon and a clean MultiPolygon', () => {
    expect(codes(square(101, 0.1))).toEqual([]);
    expect(codes({ type: 'MultiPolygon', coordinates: [square(101, 0.1).coordinates, square(102, 0.1).coordinates] })).toEqual([]);
  });

  it('reports missing and unsupported geometry', () => {
    expect(codes(undefined)).toEqual(['missing_geometry']);
    expect(codes({ type: 'Point', coordinates: [101, 0.1] })).toEqual(['unsupported_geometry_type']);
  });

  it('flags unclosed rings', () => {
    expect(codes({ type: 'Polygon', coordinates: [[[101, 0.1], [101.002, 0.1], [101.002, 0.102], [101, 0.102]]] })).toEqual(['invalid_geometry']);
  });

  it('detects a bow-tie as self-intersection', () => {
    expect(codes(bowTie)).toContain('self_intersection');
  });

  it('detects a bow-tie inside one MultiPolygon member', () => {
    const mp = { type: 'MultiPolygon', coordinates: [square(101, 0.1).coordinates, bowTie.coordinates] };
    expect(codes(mp)).toContain('self_intersection');
  });

  it('flags a hole that escapes the exterior ring', () => {
    const bad = { type: 'Polygon', coordinates: [square(101, 0.1, 0.01).coordinates[0], [[101.005, 0.105], [101.02, 0.105], [101.02, 0.108], [101.005, 0.108], [101.005, 0.105]]] };
    expect(codes(bad).some(c => c === 'invalid_polygon' || c === 'self_intersection')).toBe(true);
  });

  it('flags a plot outside Indonesia', () => {
    expect(codes(square(2.35, 48.85))).toContain('outside_indonesia');
    expect(INDONESIA_BBOX).toHaveLength(4);
  });

  it('flags swapped lat/lng, both out-of-range and in-range forms', () => {
    const swappedOutOfRange = { type: 'Polygon', coordinates: [[[0.1, 101], [0.102, 101], [0.102, 101.002], [0.1, 101.002], [0.1, 101]]] };
    expect(codes(swappedOutOfRange)).toEqual(['swapped_lat_lng']);
    // lat -1.5 / lng 101 swapped -> x=-1.5,y=101 (invalid latitude)
    expect(codes({ type: 'Polygon', coordinates: [[[-1.5, 101], [-1.4, 101], [-1.4, 101.1], [-1.5, 101.1], [-1.5, 101]]] })).toEqual(['swapped_lat_lng']);
    // a garbage coordinate far out of range is not "swapped"
    expect(codes({ type: 'Polygon', coordinates: [[[500, 500], [501, 500], [501, 501], [500, 500]]] })).toEqual(['coordinate_out_of_range']);
  });

  it('enforces minimum and configurable maximum area', () => {
    expect(codes(square(101, 0.1, 0.00005))).toContain('area_too_small');
    expect(codes(square(101, 0.1, 0.002), { maxAreaHa: 1 })).toContain('area_too_large');
    expect(codes(square(101, 0.1, 0.002), { maxAreaHa: 100 })).toEqual([]);
  });

  it('needs 3 distinct vertices', () => {
    expect(codes({ type: 'Polygon', coordinates: [[[101, 0.1], [101.001, 0.1], [101, 0.1], [101, 0.1]]] })).toEqual(['too_few_vertices']);
  });

  it('reports duplicate vertices as info with a count', () => {
    const dup = { type: 'Polygon', coordinates: [[[101, 0.1], [101.002, 0.1], [101.002, 0.1], [101.002, 0.102], [101, 0.102], [101, 0.1]]] };
    const f = inspectGeometry(dup);
    expect(f).toEqual([{ rule: 'duplicate_vertices', inputs: { count: 1 } }]);
  });
});

describe('overlap helpers', () => {
  it('detects crossing edges with no vertex inside the other polygon', () => {
    const wide = { type: 'Polygon', coordinates: [[[0, 0.4], [1, 0.4], [1, 0.6], [0, 0.6], [0, 0.4]]] };
    const tall = { type: 'Polygon', coordinates: [[[0.4, 0], [0.6, 0], [0.6, 1], [0.4, 1], [0.4, 0]]] };
    expect(polygonsIntersect(wide, tall)).toBe(true);
    expect(polygonsIntersect(wide.coordinates[0], tall.coordinates[0])).toBe(true);
  });

  it('treats disjoint and merely edge-touching polygons as not intersecting', () => {
    expect(polygonsIntersect(square(0, 0), square(5, 5))).toBe(false);
    expect(polygonsIntersect(square(0, 0, 0.01), square(0.01, 0, 0.01))).toBe(false);
  });

  it('computes an exact overlap ratio', () => {
    const a = square(0, 0, 0.01);
    const b = square(0.005, 0, 0.01);
    expect(overlapRatio(a, b)).toBeCloseTo(0.5, 2);
    expect(overlapRatio(a, a)).toBe(1);
    expect(overlapRatio(a, square(1, 1))).toBe(0);
  });

  it('respects holes: a polygon inside a hole does not overlap', () => {
    const donut = { type: 'Polygon', coordinates: [square(0, 0, 0.04).coordinates[0], [[0.01, 0.01], [0.01, 0.03], [0.03, 0.03], [0.03, 0.01], [0.01, 0.01]]] };
    const inside = square(0.015, 0.015, 0.01);
    expect(intersectionAreaHa(donut, inside)).toBe(0);
    expect(polygonsIntersect(donut, inside)).toBe(false);
    expect(polygonsIntersect(donut, square(0.005, 0.005, 0.01))).toBe(true);
  });

  it('works across MultiPolygons', () => {
    const mp = { type: 'MultiPolygon', coordinates: [square(0, 0, 0.01).coordinates, square(1, 1, 0.01).coordinates] };
    expect(polygonsIntersect(mp, square(1.005, 1.005, 0.002))).toBe(true);
    expect(polygonsIntersect(mp, square(0.5, 0.5, 0.002))).toBe(false);
  });

  it('isValidRing', () => {
    expect(isValidRing(square(0, 0).coordinates[0])).toBe(true);
    expect(isValidRing([[0, 0], [1, 1]])).toBe(false);
    expect(isValidRing(square(0, 0).coordinates[0].slice(0, 4))).toBe(false);
  });
});
