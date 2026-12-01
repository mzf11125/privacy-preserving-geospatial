// ZK-EVAL part 2: ZK (raster, circuit semantics) versus the vector engine on the 67 corpus plots and the 1,500 random plots.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { loadContext, HERE, Circuit, closeHash, ringToFixed, placeWindow, signedArea2, countCells, buildWitness, rasterVerdict, vectorVerdict, loadLossFeatures, WitnessError, PROTO_ROOT, toProverToml } from './lib.mjs';
const loss = loadLossFeatures(path.join(PROTO_ROOT, 'data/layers/layer_loss.geojson'));
const ctx = await loadContext();
const sets = {
  corpus: JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8')).features,
  random: JSON.parse(readFileSync(path.join(PROTO_ROOT, 'results/eval/random-plots.geojson'), 'utf8')).features,
};
const circ = new Circuit(path.join(HERE, 'work/ckt'));
const CELL_HA = 0.0772;
const out = {};
for (const [name, feats] of Object.entries(sets)) {
  const rows = [];
  for (const f of feats) {
    const ring = f.geometry.coordinates[0];
    const row = { id: f.id ?? f.properties.id, category: f.properties?.category };
    row.vector = vectorVerdict(ring, loss);
    try {
      const w = await buildWitness(ring, ctx);
      row.raster = rasterVerdict(w.private.vertices, w.window, ctx.tiles);
      // run the real circuit on every fitting plot
      const pw = { C: w.public.C, R: w.public.R, epoch: w.public.epoch, areaClass: w.public.areaClass, binding: w.public.binding, verts: w.private.vertices, n: BigInt(w.private.n), salt: w.private.salt, tx0: BigInt(w.private.tx0), ty0: BigInt(w.private.ty0), words: w.private.words, paths: w.private.paths };
      const r = circ.execute(pw, `a${rows.length}`);
      if (r.witness) rmSync(r.witness, { force: true });
      row.circuit = r.ok ? 'accept' : 'reject';
    } catch (e) {
      if (e instanceof WitnessError) row.refused = e.code; else row.error = String(e.message).slice(0, 120);
    }
    rows.push(row);
  }
  const comp = rows.filter(r => r.raster);
  const dis = comp.filter(r => r.raster.verdict !== r.vector.verdict);
  const refusedBy = {}; rows.filter(r => r.refused).forEach(r => refusedBy[r.refused] = (refusedBy[r.refused] || 0) + 1);
  const refusedVec = { loss: 0, 'no-loss': 0 }; rows.filter(r => r.refused).forEach(r => refusedVec[r.vector.verdict]++);
  out[name] = {
    plots: rows.length, comparable: comp.length, refused: rows.length - comp.length - rows.filter(r => r.error).length, refusedBy, refusedVectorVerdict: refusedVec, errors: rows.filter(r => r.error).length,
    bothNoLoss: comp.filter(r => r.raster.verdict === 'no-loss' && r.vector.verdict === 'no-loss').length,
    bothLoss: comp.filter(r => r.raster.verdict === 'loss' && r.vector.verdict === 'loss').length,
    vectorLossZkNoLoss: dis.filter(r => r.vector.verdict === 'loss').length, zkLossVectorNoLoss: dis.filter(r => r.vector.verdict === 'no-loss').length,
    circuitEqualsRaster: comp.filter(r => (r.circuit === 'accept') === (r.raster.verdict === 'no-loss')).length,
    disagreements: dis.map(r => ({ id: r.id, category: r.category, vector: r.vector.verdict, overlapHa: +r.vector.overlapHa.toFixed(4), features: r.vector.features, zk: r.raster.verdict, covered: r.raster.coveredCells, lossCells: r.raster.lossCells, cause: r.vector.verdict === 'loss' && r.raster.lossCells === 0 ? (r.vector.overlapHa < CELL_HA ? 'overlap below one cell (0.0772 ha) and no loss cell centre inside the plot' : 'overlap above one cell but no loss cell centre inside the plot (raster sampling)') : 'raster loss where the vector overlap is below the engine threshold' })),
  };
  writeFileSync(path.join(HERE, `out/agree-${name}.json`), JSON.stringify(rows));
  console.error(name, JSON.stringify({ ...out[name], disagreements: out[name].disagreements.length }));
}
writeFileSync(path.join(HERE, 'out/agree.json'), JSON.stringify(out, null, 2));
await closeHash();
