// Builds packages/core/test/fixtures/rand-1362.json: the plot and the loss features that touch it (F6 regression).
import fs from 'node:fs';
import { polygonsIntersect } from '../packages/core/src/index.js';
const plot = JSON.parse(fs.readFileSync('results/eval/random-plots.geojson')).features.find(f => f.id === 'rand-1362' || f.properties?.id === 'rand-1362');
const loss = JSON.parse(fs.readFileSync('data/layers/layer_loss.geojson')).features;
const hits = loss.filter(f => polygonsIntersect(plot.geometry, f.geometry));
fs.mkdirSync('packages/core/test/fixtures', { recursive: true });
fs.writeFileSync('packages/core/test/fixtures/rand-1362.json', JSON.stringify({ plot: { plot_id: 'rand-1362', geometry: plot.geometry }, loss: hits }));
console.log('loss features', hits.length);
