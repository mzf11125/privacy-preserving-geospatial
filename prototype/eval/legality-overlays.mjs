// Which protected overlays drive unauthorized_land_use in the 67 plot corpus and the 1,500 random plots, and which
// legal statuses drive concession_proxy_match. Usage: nice -n 10 node eval/legality-overlays.mjs (writes results/legality/legality-overlays.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluateLegality, inspectGeometry } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';
const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const L = loadLayers();
const sets = {
  corpus67: JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features,
  random1500: JSON.parse(readFileSync(root('results/eval/random-plots.geojson'), 'utf8')).features,
};
const out = {};
for (const [name, fs] of Object.entries(sets)) {
  const fail = {}, pass = {}, outsideIndonesiaAmongFail = { yes: 0, no: 0 };
  for (const f of fs) {
    const near = L.layersFor(f.geometry);
    const r = evaluateLegality({ plot_id: f.id, geometry: f.geometry }, { concessions: near.concessions, protectedAreas: near.protectedAreas });
    if (r.outcome === 'fail') {
      fail[r.rule.inputs.overlay] = (fail[r.rule.inputs.overlay] ?? 0) + 1;
      outsideIndonesiaAmongFail[inspectGeometry(f.geometry).some((x) => x.rule === 'outside_indonesia') ? 'yes' : 'no']++;
    }
    if (r.outcome === 'pass') pass[r.rule.inputs.legalStat] = (pass[r.rule.inputs.legalStat] ?? 0) + 1;
  }
  out[name] = { failByProtectedOverlay: fail, outsideIndonesiaAmongFail, passByLegalStat: pass };
}
writeFileSync(root('results/legality/legality-overlays.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
