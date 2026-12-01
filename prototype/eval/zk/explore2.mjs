import { loadContext, morton, closeHash } from './lib.mjs';
const ctx = await loadContext();
function grid(tx0, ty0) {
  const rows = [];
  for (let j = 15; j >= 0; j--) { let s = ''; for (let i = 0; i < 16; i++) { const k = morton(tx0 + (i >> 3), ty0 + (j >> 3)); const w = ctx.tiles.get(k) ?? 0n; s += (w >> BigInt((j & 7) * 8 + (i & 7))) & 1n ? '#' : '.'; } rows.push(s); }
  return rows.join('\n');
}
for (const [x, y] of [[228, 24], [230, 21], [229,20]]) console.log(x, y, '\n' + grid(x, y));
await closeHash();
