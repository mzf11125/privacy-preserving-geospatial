import { describe, it, expect } from 'vitest';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { computeGeoVerdict, EMPTY_LAYERS } from '@geotrace/core';
import { loadLayers, LAYER_DIR } from '../src/layers.js';

const prov = JSON.parse(readFileSync(`${LAYER_DIR}provenance.json`, 'utf8'));
const sha = (f) => createHash('sha256').update(readFileSync(`${LAYER_DIR}${f}`)).digest('hex');

describe('forest baseline is the real JRC GFC2020 v4 layer and is bound to its provenance', () => {
  const fb = prov.datasets.forest_baseline;
  it('provenance names JRC v4, the DOI, not a proxy, and the tile hashes', () => {
    expect(fb.doi).toBe('10.2905/JRC.3KATEH8');
    expect(fb.version).toBe('v4');
    expect(fb.proxy).toBe(false);
    expect(Object.values(fb.tileSha256).every((h) => /^[0-9a-f]{64}$/.test(h))).toBe(true);
    expect(fb.requiredAttribution).toContain('10.2905/JRC.3KATEH8');
  });
  it('every layer file matches the sha256 bound in provenance layerSet', () => {
    for (const [f, h] of Object.entries(prov.layerSet.files)) expect(sha(f)).toBe(h);
    expect(sha('layer_forest_baseline.geojson')).toBe(fb.stats.sha256);
    const digest = createHash('sha256').update(Object.entries(prov.layerSet.files).sort(([a], [b]) => (a < b ? -1 : 1)).map(([f, h]) => `${h}  ${f}
`).join('')).digest('hex');
    expect(digest).toBe(prov.layerSet.digestSha256);
  });
  const layers = loadLayers();
  it('loads as non empty valid polygons inside the Riau bbox', () => {
    expect(layers.counts.forestBaselines).toBe(fb.stats.features);
    const { west, south, east, north } = prov.bbox;
    for (const e of layers.index.forestBaselines) {
      expect(e.ft.geometry.type).toBe('MultiPolygon');
      expect(e.bb[0]).toBeGreaterThanOrEqual(west - 1e-6); expect(e.bb[2]).toBeLessThanOrEqual(east + 1e-6);
      expect(e.bb[1]).toBeGreaterThanOrEqual(south - 1e-4); expect(e.bb[3]).toBeLessThanOrEqual(north + 1e-6);
      expect(e.ft.properties.area_ha).toBeGreaterThan(0);
    }
  });
  it('a plot on a forest polygon goes to review (engine semantics unchanged), fail closed to review not compliant', () => {
    const ring = layers.index.forestBaselines[0].parts[0].c[0];
    const [x, y] = ring[0];
    const d = 0.0004;
    const geometry = { type: 'Polygon', coordinates: [[[x - d, y - d], [x + d, y - d], [x + d, y + d], [x - d, y + d], [x - d, y - d]]] };
    const withLayer = computeGeoVerdict({ plot_id: 'p', geometry }, { ...EMPTY_LAYERS, forestBaselines: layers.layersFor(geometry).forestBaselines });
    expect(withLayer.rules.map((r) => r.rule)).toContain('protected_area_intersection');
    expect(withLayer.status).toBe('review');
    expect(computeGeoVerdict({ plot_id: 'p', geometry }, EMPTY_LAYERS).rules.map((r) => r.rule)).not.toContain('protected_area_intersection');
  });
});
