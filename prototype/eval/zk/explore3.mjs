import { loadContext, morton, closeHash } from './lib.mjs';
const ctx = await loadContext();
const tx0 = +process.argv[2] || 230, ty0 = +process.argv[3] || 21;
const rows = [];
for (let j = 31; j >= 0; j--) { let s = String(j).padStart(2) + ' '; for (let i = 0; i < 32; i++) { const w = ctx.tiles.get(morton(tx0 + (i >> 3), ty0 + (j >> 3))) ?? 0n; s += (w >> BigInt((j & 7) * 8 + (i & 7))) & 1n ? '#' : '.'; } rows.push(s); }
console.log(rows.join('\n'));
await closeHash();
