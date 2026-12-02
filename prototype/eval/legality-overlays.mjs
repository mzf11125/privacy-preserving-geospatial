// Which protected overlays drive unauthorized_land_use in the 67 plot corpus and the 1,500 random plots, and which
// legal statuses drive concession_proxy_match. Reports both raw bbox (without supportedRegion) and with supportedRegion
// (Natural Earth 1:10m IDN), plus coordinate-verified foreign vs Indonesian Fail splits.
// Usage: nice -n 10 node eval/legality-overlays.mjs (writes results/legality/legality-overlays.json)
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { evaluateLegality } from '@geotrace/core';
import { loadLayers } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const L = loadLayers();
const sets = {
  corpus67: JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features,
  random1500: JSON.parse(readFileSync(root('results/eval/random-plots.geojson'), 'utf8')).features,
};
const out = {};
for (const [name, fs] of Object.entries(sets)) {
  const failRaw = {}, failIndonesian = {}, failForeign = {}, passRaw = {}, passWithRegion = {};
  const foreignFailIds = [];
  let rawFailCount = 0, indonesianFailCount = 0, foreignFailCount = 0, withRegionFailCount = 0;
  for (const f of fs) {
    const id = f.properties?.id ?? f.id;
    const near = L.layersFor(f.geometry);
    const rRaw = evaluateLegality({ plot_id: id, geometry: f.geometry }, { concessions: near.concessions, protectedAreas: near.protectedAreas });
    const rReg = evaluateLegality({ plot_id: id, geometry: f.geometry }, { concessions: near.concessions, protectedAreas: near.protectedAreas, supportedRegion: near.supportedRegion });
    if (rRaw.outcome === 'fail') {
      rawFailCount++;
      const ov = rRaw.rule.inputs.overlay;
      failRaw[ov] = (failRaw[ov] ?? 0) + 1;
      if (rReg.rule.rule === 'outside_supported_region') {
        foreignFailCount++;
        foreignFailIds.push(id);
        failForeign[ov] = (failForeign[ov] ?? 0) + 1;
      } else {
        indonesianFailCount++;
        failIndonesian[ov] = (failIndonesian[ov] ?? 0) + 1;
      }
    }
    if (rReg.outcome === 'fail') withRegionFailCount++;
    if (rRaw.outcome === 'pass') passRaw[rRaw.rule.inputs.legalStat] = (passRaw[rRaw.rule.inputs.legalStat] ?? 0) + 1;
    if (rReg.outcome === 'pass') passWithRegion[rReg.rule.inputs.legalStat] = (passWithRegion[rReg.rule.inputs.legalStat] ?? 0) + 1;
  }
  out[name] = {
    failCounts: { rawBboxTotal: rawFailCount, indonesianOnly: indonesianFailCount, outsideSupportedRegion: foreignFailCount, withSupportedRegionEnabled: withRegionFailCount },
    foreignFailIds,
    failByProtectedOverlayRaw: failRaw,
    failByProtectedOverlayIndonesian: failIndonesian,
    failByProtectedOverlayForeign: failForeign,
    passByLegalStatRaw: passRaw,
    passByLegalStatWithRegion: passWithRegion,
  };
}
writeFileSync(root('results/legality/legality-overlays.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
