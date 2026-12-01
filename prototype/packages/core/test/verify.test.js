import { describe, it, expect } from 'vitest';
import {
  verifyPlot, checkOverlaps, computeGeoHash, ringFromVertices, parseCoordinates, createHttpDocumentAnalyzer,
} from '../src/verify.js';
import { canonicalJson, keccakJson } from '../src/hash.js';
import { layers, square } from './fixtures.js';

const draft = (extra = {}) => ({ plot_id: 'PLT-TEST-001', location: 'Siak, Riau', geometry: square(101.5, 0.1), ...extra });
const analyzer = (issues) => async (docs) => docs.map(d => ({ type: d.type, label: d.label || d.type, issues, confidence: 0.9, summary: 's' }));
const failingAnalyzer = async (docs) => docs.map(d => ({ type: d.type, label: d.type, error: 'boom' }));
const opts = (extra = {}) => ({ layers, ...extra });

describe('verifyPlot', () => {
  it('passes a clean plot and returns a bytes32 evidence hash', async () => {
    const r = await verifyPlot(draft(), opts());
    expect(r.verdict).toBe('Pass');
    expect(r.riskScore).toBeLessThan(35);
    expect(r.evidenceHash).toMatch(/^0x[0-9a-f]{64}$/);
    expect(r.geoHash).toBe(computeGeoHash(draft().geometry));
    expect(r.reasons).toEqual([]);
  });

  it('is deterministic and sensitive to geometry', async () => {
    const a = await verifyPlot(draft(), opts());
    const b = await verifyPlot(draft(), opts());
    const c = await verifyPlot(draft({ geometry: square(101.6, 0.1) }), opts());
    expect(a.evidenceHash).toBe(b.evidenceHash);
    expect(a.evidenceHash).not.toBe(c.evidenceHash);
  });

  it('fails inside injected forest loss, with structured reasons', async () => {
    const r = await verifyPlot(draft({ geometry: square(102.005, 0.505, 0.004) }), opts());
    expect(r.verdict).toBe('Fail');
    expect(r.riskScore).toBeGreaterThanOrEqual(80);
    const reason = r.reasons.find(x => x.code === 'high_risk_intersection');
    expect(reason).toMatchObject({ severity: 'fail', data: { overlay: 'Loss A' } });
    expect(reason.message).toMatch(/Loss A/);
    expect(reason.messageEn).toMatch(/post-2020/);
  });

  it('passes the same plot when no layers are injected', async () => {
    expect((await verifyPlot(draft({ geometry: square(102.005, 0.505, 0.004) }))).verdict).toBe('Pass');
  });

  it('fails missing geometry, bow-tie, outside Indonesia and swapped coordinates', async () => {
    const bow = { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.102], [101.502, 0.1], [101.5, 0.102], [101.5, 0.1]]] };
    const cases = [
      [{ plot_id: 'X', location: 'Y', area: 1 }, 'missing_geometry'],
      [draft({ geometry: bow }), 'self_intersection'],
      [draft({ geometry: square(2.35, 48.85) }), 'outside_indonesia'],
      [draft({ geometry: { type: 'Polygon', coordinates: [[[0.1, 101], [0.102, 101], [0.102, 101.002], [0.1, 101.002], [0.1, 101]]] } }), 'swapped_lat_lng'],
    ];
    for (const [d, code] of cases) {
      const r = await verifyPlot(d, opts());
      expect(r.verdict, code).toBe('Fail');
      expect(r.reasons.some(x => x.code === code), code).toBe(true);
    }
  });

  it('verifies a MultiPolygon draft', async () => {
    const mp = { type: 'MultiPolygon', coordinates: [square(101.5, 0.1).coordinates, square(101.6, 0.1).coordinates] };
    const r = await verifyPlot(draft({ geometry: mp }), opts());
    expect(r.verdict).toBe('Pass');
    expect(r.geometry.type).toBe('MultiPolygon');
    expect(r.area).toBeGreaterThan(9);
  });

  it('uses the injected registered-plot set: duplicate fails, small overlap reviews', async () => {
    const dup = await verifyPlot(draft(), opts({ existingPlots: [{ plot_id: 'PLT-OLD', geometry: square(101.5, 0.1) }] }));
    expect(dup.verdict).toBe('Fail');
    expect(dup.reasons.some(x => x.code === 'duplicate_polygon')).toBe(true);
    const small = await verifyPlot(draft(), opts({ existingPlots: [{ plot_id: 'PLT-OLD', geometry: square(101.5018, 0.1) }] }));
    expect(small.verdict).toBe('Review');
    expect(small.reasons.some(x => x.code === 'plot_overlap')).toBe(true);
  });

  it('does not overlap-check against a registered plot sitting in this plot\'s hole', async () => {
    const donut = { type: 'Polygon', coordinates: [square(101.5, 0.1, 0.01).coordinates[0], [[101.503, 0.103], [101.503, 0.107], [101.507, 0.107], [101.507, 0.103], [101.503, 0.103]]] };
    const inner = [{ plot_id: 'INNER', geometry: square(101.504, 0.104, 0.002) }];
    expect(checkOverlaps(donut, inner, 'ME')).toEqual([]);
  });

  it('ignores the plot itself when checking overlaps', () => {
    expect(checkOverlaps(square(101.5, 0.1), [{ plot_id: 'SELF', geometry: square(101.5, 0.1) }], 'SELF')).toEqual([]);
  });

  it('sends a high-severity document issue to Review via the injected analyzer', async () => {
    const r = await verifyPlot(
      draft({ documents: [{ type: 'STDB', text: 'x' }] }),
      opts({ analyzeDocuments: analyzer([{ field: 'luas', severity: 'high', description: 'Luas tidak cocok' }]) }),
    );
    expect(r.verdict).toBe('Review');
    expect(r.reasons.some(x => x.code === 'document_issue_high')).toBe(true);
  });

  it('needs Review when documents were supplied but the Document Agent is unavailable or not injected', async () => {
    for (const analyzeDocuments of [failingAnalyzer, undefined]) {
      const r = await verifyPlot(draft({ documents: [{ type: 'STDB', text: 'x' }] }), opts({ analyzeDocuments }));
      expect(r.verdict).toBe('Review');
      const reason = r.reasons.find(x => x.code === 'document_check_unavailable');
      expect(reason?.severity).toBe('review');
      expect(reason?.message).not.toBe('document_check_unavailable');
    }
  });

  it('reports progress per agent', async () => {
    const seen = [];
    await verifyPlot(draft(), opts({ onProgress: e => seen.push(e.agent) }));
    expect(seen).toEqual(['Geometry', 'Deforestation', 'Overlap', 'Document', 'Verdict']);
  });

  it('honours a configurable max area', async () => {
    const r = await verifyPlot(draft(), opts({ limits: { maxAreaHa: 1 } }));
    expect(r.verdict).toBe('Review');
    expect(r.reasons.some(x => x.code === 'area_too_large')).toBe(true);
  });
});

describe('createHttpDocumentAnalyzer', () => {
  it('posts to the endpoint and maps success and failure without throwing', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push([url, JSON.parse(init.body)]);
      return calls.length === 1
        ? { ok: true, status: 200, json: async () => ({ issues: [], confidence: 0.5, summary: 's' }) }
        : { ok: false, status: 500, json: async () => ({ error: { message: 'down' } }) };
    };
    const res = await createHttpDocumentAnalyzer({ endpoint: '/x', fetchImpl })([{ type: 'A', text: '1' }, { type: 'B', text: '2' }]);
    expect(calls[0]).toEqual(['/x', { documentText: '1', documentType: 'A' }]);
    expect(res[0].error).toBeUndefined();
    expect(res[1].error).toBe('down');
    const boom = await createHttpDocumentAnalyzer({ endpoint: '/x', fetchImpl: async () => { throw new Error('net'); } })([{ type: 'A', text: '1' }]);
    expect(boom[0].error).toBe('net');
  });
});

describe('helpers', () => {
  it('builds a closed ring only from 3+ vertices', () => {
    expect(ringFromVertices([[1, 1], [2, 2]])).toBeNull();
    const g = ringFromVertices([[1, 1], [2, 1], [2, 2]]);
    expect(g.coordinates[0]).toHaveLength(4);
  });

  it('parses "lat, lng" lines into [lng, lat]', () => {
    expect(parseCoordinates('0.6, 101.9\n0.7 102.0')).toEqual([[101.9, 0.6], [102.0, 0.7]]);
    expect(parseCoordinates('abc, 1')).toBeNull();
    expect(parseCoordinates('95, 10')).toBeNull();
  });

  it('canonicalJson ignores key order', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: 3 } })).toBe(canonicalJson({ a: { c: 3, d: 2 }, b: 1 }));
    expect(keccakJson({ a: 1, b: 2 })).toBe(keccakJson({ b: 2, a: 1 }));
  });
});
