// Statuses of plots with the forest baseline removed (loss + protected layers only), used to isolate the baseline effect.
// Usage: node eval/jrc-nobase.mjs <plots.geojson> <out.json>
import { readFileSync, writeFileSync } from 'node:fs';
import { computeGeoVerdict } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';
const [inp, out] = process.argv.slice(2);
const L = loadLayers();
const rows = JSON.parse(readFileSync(inp, 'utf8')).features.map((f) => {
  const l = L.layersFor(f.geometry);
  const r = computeGeoVerdict({ plot_id: f.id, geometry: f.geometry }, { ...l, forestBaselines: [] });
  return { id: f.id, status: r.status, rules: r.rules.map((x) => x.rule) };
});
writeFileSync(out, JSON.stringify(rows));
