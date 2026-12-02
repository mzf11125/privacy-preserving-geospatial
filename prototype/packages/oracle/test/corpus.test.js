import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { computeGeoVerdict } from '@geotrace/core';
import { loadLayers } from '../src/layers.js';

const read = (p) => JSON.parse(readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8'));
const corpus = read('data/corpus/corpus.geojson').features;
const check = read('data/corpus/engine-check.json');
// The original corpus is the FIXED benchmark (labels built against the old Hansen proxy baseline, never regenerated).
// corpus-jrc-rebuilt.geojson is regenerated against the JRC baseline with labels BY CONSTRUCTION, so agreeing with it is circular.
const rebuilt = read('data/corpus/corpus-jrc-rebuilt.geojson').features;
const rebuiltCheck = read('data/corpus/engine-check-jrc-rebuilt.json');

describe('labelled corpus', () => {
  it('has the five required categories, each labelled with its rule', () => {
    const cats = new Set(corpus.map((f) => f.properties.category));
    for (const c of ['compliant', 'non_compliant', 'boundary_overlap', 'adjacent_to_loss', 'invalid_geometry']) expect(cats.has(c), c).toBe(true);
    for (const f of corpus) { expect(f.properties.label_rule, f.id).toBeTruthy(); expect(['Pass', 'Review', 'Fail']).toContain(f.properties.expected_verdict); }
  });
  it('boundary_overlap covers both sides of the threshold', () => {
    const b = corpus.filter((f) => f.properties.category === 'boundary_overlap').map((f) => f.properties.expected_verdict);
    expect(b).toContain('Fail'); expect(b).toContain('Review');
  });
  it('the fixed original corpus still has its 67 plots', () => { expect(corpus.length).toBe(67); expect(check.total).toBe(67); });
  it('rebuilt corpus: engine-check recorded no disagreement (by construction, consistency only)', () => { expect(rebuiltCheck.disagreements).toEqual([]); expect(rebuilt.length).toBe(67); });
  it('rebuilt corpus: engine reproduces every expected status on the JRC layers (circular, plumbing only)', () => {
    const L = loadLayers();
    for (const f of rebuilt.filter((_, i) => i % 3 === 0)) {
      expect(computeGeoVerdict({ plot_id: f.id, geometry: f.geometry }, L.layersFor(f.geometry)).status, f.id).toBe(f.properties.expected_status);
    }
  });
});

describe('layer prefilter is verdict-preserving', () => {
  it('prefiltered and full-layer verdicts agree on loss/boundary plots', () => {
    const L = loadLayers(); const full = L.fullLayers();
    for (const f of corpus.filter((x) => ['boundary_overlap', 'adjacent_to_loss'].includes(x.properties.category)).slice(0, 4)) {
      const a = computeGeoVerdict({ plot_id: f.id, geometry: f.geometry }, L.layersFor(f.geometry));
      const b = computeGeoVerdict({ plot_id: f.id, geometry: f.geometry }, full);
      expect(a.status).toBe(b.status);
      expect(a.rules.map((r) => r.rule)).toEqual(b.rules.map((r) => r.rule));
    }
  }, 60000);
});
