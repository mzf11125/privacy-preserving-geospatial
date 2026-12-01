import { loadContext, unmorton, morton, closeHash } from './lib.mjs';
const ctx = await loadContext();
// find windows (tx0,ty0) where the 4 tiles are all present and some have loss but cells free exist
const out = [];
for (const [key, word] of ctx.tiles) {
  const { tx, ty } = unmorton(key);
  // use window anchored at (tx,ty)
  const ks = [morton(tx, ty), morton(tx + 1, ty), morton(tx, ty + 1), morton(tx + 1, ty + 1)];
  const ws = ks.map(k => ctx.tiles.get(k) ?? 0n);
  const pop = ws.map(w => w.toString(2).replaceAll('0', '').length);
  const total = pop.reduce((a, b) => a + b, 0);
  if (total >= 6 && total <= 20) out.push({ tx, ty, pop });
  if (out.length > 5) break;
}
console.log(JSON.stringify(out));
console.log(ctx.tiles.size, ctx.epoch);
await closeHash();
