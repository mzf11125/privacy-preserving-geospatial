// ZK-EVAL part 1: cheating provers. Runs each against the real circuit (nargo execute), proves the accepted ones with bb,
// and writes the claimed public inputs + proof for the on-chain stage (forge test CheatChain).
import { writeFileSync, mkdirSync, readFileSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { honestWitness, abs, cen, Circuit, sh, BB, HERE, P, hx, toml, closeHash, morton, SparseTree, commitment, poseidon2, rasterVerdict } from './lib.mjs';

export async function buildCheats(ctx) {
const TX = 230, TY = 21;
const V = (...pts) => pts.map(([rx, ry]) => abs(TX, TY, rx, ry));
const rect = (x0, y0, x1, y1) => V([x0, y0], [x1, y0], [x1, y1], [x0, y1]);
const K = rect(1500, 500, 3000, 2000);           // clean plot, 36 cells, no loss
const D = rect(400, 2900, 1000, 3400);           // contains loss cells (2,12) (2,13)
const clone = (w) => ({ ...w, verts: w.verts.map(v => [...v]), words: [...w.words], paths: w.paths.map(p => [...p]) });
const base = async (verts, extra = {}) => honestWitness(ctx, { verts, tx0: TX, ty0: TY, ...extra });
const rehash = async (w) => { w.C = await commitment(w.verts.map(v => v.map(Number)), w.salt); return w; };

const hK = await base(K), hD = await base(D);
const rv = rasterVerdict(D, { tx0: TX, ty0: TY }, ctx.tiles);
console.error('sanity: D raster', rv);
console.error('sanity: K raster', rasterVerdict(K, { tx0: TX, ty0: TY }, ctx.tiles));

// edited tree for the "fake root" cheat: loss bits of tile j=2 cleared
const jLoss = 2; // ty_local*2+tx_local for cell (2,12)
const lossKey = hD.keys[jLoss];
const editedTiles = new Map(ctx.tiles);
const origWord = ctx.tiles.get(lossKey);
const clearedWord = origWord & ~((1n << BigInt((12 & 7) * 8 + 2)) | (1n << BigInt((13 & 7) * 8 + 2)));
editedTiles.set(lossKey, clearedWord);
console.error('building edited tree (fake root)...');
const fakeTree = await SparseTree.build(editedTiles);

const cheats = [];
const add = (id, group, desc, expect, w) => cheats.push({ id, group, desc, expect, w });
const rnd = (s) => BigInt('0x' + Buffer.from(String(s).repeat(8)).toString('hex').slice(0, 60)) % P;

// ---- controls
add('C00', 'control', 'honest clean plot (36 cells, no loss)', 'accept', hK);
add('C01', 'control', 'honest plot covering loss cells (2,12),(2,13)', 'reject', hD);
{ const w = clone(hK); w.verts = [...w.verts].reverse(); await rehash(w); add('C02', 'control', 'clean plot, reversed vertex order', 'accept', w); }
{ const w = await base([...K.slice(0, 2), K[1], ...K.slice(2)]); add('C03', 'control', 'clean plot with a repeated vertex (n=5)', 'accept', w); }
{ const w = await base(rect(0, 0, 3999, 3999)); add('C04', 'control', 'plot spanning the whole window corner to corner (0..3999)', 'reject', w); }

{ const w = await honestWitness(ctx, { verts: rect(2100, 500, 3000, 2000), tx0: TX + 1, ty0: TY }); const w0 = await base(rect(2100, 500, 3000, 2000)); add('C05', 'control', 'same polygon proven in the original window (tx0=230)', 'accept', w0);
  // the same polygon inside the overlap of windows tx0=230 and tx0=231 (rx 2100..3000 original, 100..1000 shifted); the commitment is the same, the window differs
  add('C06', 'control', 'same polygon proven in the window shifted one tile east (tx0=231): same C, same verdict', 'accept', w); }
// ---- the listed cheats
{ const w = clone(hD); w.words[jLoss] = clearedWord; add('S01', 'tile word', 'hide loss cells inside the polygon by editing the tile word, true Merkle path kept', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = clearedWord; w.R = fakeTree.root; w.paths[jLoss] = fakeTree.path(lossKey);
  for (let j = 0; j < 4; j++) w.paths[j] = fakeTree.path(w.keys[j]);
  add('S02', 'tile word', 'edit the tile word AND rebuild the tree, claim the new root R as public input', 'accept-circuit', w); }
{ const w = await base(D, {}); w.tx0 = BigInt(TX - 1); add('S03', 'window', 'shift the window one tile west so the loss cells fall outside it (vertices stay put)', 'reject', w); }
{ const w = await base(D, {}); w.ty0 = BigInt(TY + 1); add('S04', 'window', 'shift the window one tile north (loss cells below the new window)', 'reject', w); }
{ const w = await honestWitness(ctx, { verts: D, tx0: TX + 1, ty0: TY }); add('S05', 'window', 'honest witness for a window shifted east by one tile (words and paths valid for that window)', 'reject', w); }
{ const w = await base(rect(300, 500, 4300, 3400)); add('S06', 'window', 'polygon wider than the window (x to 4300)', 'reject', w); }
{ const w = await base(rect(400, 2900, 1000, 4400)); add('S07', 'window', 'polygon taller than the window (y to 4400)', 'reject', w); }
{ const w = clone(hD); [w.words[0], w.words[2]] = [w.words[2], w.words[0]]; [w.paths[0], w.paths[2]] = [w.paths[2], w.paths[0]]; add('S08', 'tile', 'tiles 0 and 2 swapped with their own paths: wrong tile for a Morton key', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = 0n; add('S09', 'tile', 'claim the lossy tile is absent (word 0, empty leaf) with the true path of that key', 'reject', w); }
{ const w = clone(hD); w.paths[jLoss] = w.paths[jLoss].map((_, i) => rnd('path' + i)); w.words[jLoss] = clearedWord; add('S10', 'merkle', 'forged Merkle path: random siblings, edited word', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = clearedWord; w.paths[jLoss] = hD.paths[0]; add('S11', 'merkle', 'edited word with the path of another tile', 'reject', w); }
{ const w = clone(hK); w.R = (hK.R + 1n) % P; add('S12', 'root', 'honest witness, public root R off by one', 'reject', w); }
{ const w = clone(hK); w.R = rnd('root'); add('S13', 'root', 'honest witness, random public root', 'reject', w); }
{ const w = clone(hD); w.C = hK.C; add('S14', 'commitment', 'public C of the clean plot, private vertices of the lossy plot (reused commitment)', 'reject', w); }
{ const w = clone(hK); w.salt = hK.salt + 1n; add('S15', 'commitment', 'right vertices, salt different from the one in C', 'reject', w); }
{ const pts = V([100, 125], [150, 125], [120, 125]); const w = await base(pts); add('S16', 'degenerate', 'zero area polygon (3 collinear vertices) through exactly one cell centre, n_cells=1', 'reject', w); }
{ const w = clone(hK); w.nCells = hK.nCells + 1n; add('S17', 'n_cells', 'n_cells inflated by one', 'reject', w); }
{ const w = clone(hK); w.nCells = hK.nCells - 1n; add('S18', 'n_cells', 'n_cells deflated by one', 'reject', w); }
{ const w = clone(hK); w.nCells = 0n; add('S19', 'n_cells', 'n_cells = 0', 'reject', w); }
{ const w = clone(hK); w.nCells = 513n; add('S20', 'n_cells', 'n_cells = 513 (above 9 bits)', 'reject', w); }
{ // two overlapping rectangles hide the loss cells in the doubly covered region
  const a = V([400, 2900], [1000, 2900], [1000, 3400], [400, 3400]);
  const b = V([400, 3000], [1400, 3000], [1400, 3500], [400, 3500]);
  const w = await base([...a, ...b]); add('S21', 'simplicity', 'self intersecting polygon: two overlapping rectangles, loss cells in the double covered part have even parity', 'accept-circuit', w); }
{ const w = await base(V([200, 2800], [1100, 3600], [1100, 2800], [200, 3600])); add('S22', 'simplicity', 'bow tie (unequal area signs) over the loss cells', 'info', w); }
{ const w = clone(hK); w.verts = [...hK.verts, [1n, 1n]]; w.verts = w.verts.slice(0, 4); const full = [...hK.verts.map(v => v.map(Number)), [0, 0], [0, 0], [0, 0], [0, 0]];
  const x = clone(hK); x.verts = [...hK.verts, [7, 9]].map(v => v.map(BigInt)); x.n = 4n; x.C = null;
  // commitment over 8 slots with a nonzero pad in slot 4 (commitment() uses verts.length as n, so build by hand)
  const inputs = []; for (let i = 0; i < 8; i++) inputs.push(BigInt(x.verts[i]?.[0] ?? 0), BigInt(x.verts[i]?.[1] ?? 0)); inputs.push(4n, x.salt);
  x.C = await poseidon2(inputs); add('S23', 'padding', 'vertex padding abuse: n=4, slot 5 holds hidden data (7,9), C committed over it', 'reject', x); }
{ const w = clone(hK); w.n = 3n; const inputs = []; for (let i = 0; i < 8; i++) inputs.push(BigInt(w.verts[i]?.[0] ?? 0), BigInt(w.verts[i]?.[1] ?? 0)); inputs.push(3n, w.salt); w.C = await poseidon2(inputs);
  add('S24', 'padding', 'n=3 but 4 real vertices in the commitment (4th treated as padding)', 'reject', w); }
for (const [id, nv] of [['S25', 2n], ['S26', 9n], ['S27', 0n], ['S28', 16n], ['S29', P - 1n], ['S30', 1n << 64n]]) {
  const w = clone(hK); w.n = nv; const inputs = []; for (let i = 0; i < 8; i++) inputs.push(BigInt(w.verts[i]?.[0] ?? 0), BigInt(w.verts[i]?.[1] ?? 0)); inputs.push(nv % P, w.salt); w.C = await poseidon2(inputs);
  add(id, 'n range', `n = ${nv > 1000n ? '0x' + nv.toString(16) : nv} with C committed to it`, 'reject', w); }
{ const w = clone(hK); w.verts[0] = [BigInt(hK.verts[0][0]) + P, BigInt(hK.verts[0][1])]; add('S31', 'overflow', 'vertex x written as x + p (unreduced field value) with the original C', 'info', w); }
{ const w = clone(hK); w.verts[0] = [P - 1n, BigInt(hK.verts[0][1])]; w.C = await poseidon2([...w.verts.flatMap(v=>v.map(BigInt)), ...Array(8-w.verts.length).fill([0n,0n]).flat()].slice(0,0).concat((()=>{const a=[];for(let i=0;i<8;i++){a.push(BigInt(w.verts[i]?.[0]??0),BigInt(w.verts[i]?.[1]??0));}a.push(4n,w.salt);return a;})())); add('S32', 'overflow', 'vertex x = p-1 (that is -1)', 'reject', w); }
{ const w = clone(hK); w.nCells = hK.nCells + P; add('S33', 'overflow', 'n_cells written as n_cells + p', 'info', w); }
{ const w = clone(hK); w.epoch = 1n << 32n; add('S34', 'overflow', 'epoch = 2^32 (above 32 bits)', 'reject', w); }
{ const w = clone(hK); w.words[0] = hK.words[0] + (1n << 64n); add('S35', 'overflow', 'tile word with a bit above 63 set', 'reject', w); }
{ const w = clone(hK); w.salt = P + 5n; w.C = hK.C; add('S36', 'overflow', 'salt = p + 5 with C committed to salt 5 (reduces to the same field element)', 'info', w); }
{ const w = clone(hK); w.tx0 = 4095n; add('S37', 'window', 'tx0 = 4095 (key space edge)', 'reject', w); }
{ const w = clone(hK); w.tx0 = P - 1n; add('S38', 'window', 'tx0 = p - 1', 'reject', w); }
{ const w = clone(hK); w.ty0 = 1n << 12n; add('S39', 'window', 'ty0 = 4096', 'reject', w); }
{ // point exactly on an edge: loss centre (625,3125) on the left edge of the rectangle x=625
  const w = await base(rect(625, 3000, 1125, 3625)); add('S40', 'boundary', 'loss cell centre exactly on the left edge (x=625), edge counts as inside', 'reject', w); }
{ const w = await base(V([625, 3125], [1125, 3125], [1125, 3625], [625, 3625])); add('S41', 'boundary', 'loss cell centre exactly on a vertex', 'reject', w); }
{ const w = await base(rect(1625, 625, 2875, 1875)); add('S42', 'boundary', 'clean plot whose edges pass exactly through centres (counts the boundary cells)', 'accept', w); }
{ const ww = await base(rect(1500, 500, 3999, 2000)); add('S43', 'boundary', 'clean plot with a vertex at the last allowed coordinate 3999', 'accept', ww); }
{ const w = await base(rect(1500, 500, 4000, 2000)); add('S44', 'boundary', 'vertex at x=4000 (one past the window)', 'reject', w); }
{ const w = clone(hK); const o = abs(TX, TY, 0, 0); w.verts[0] = [o[0] - 1, hK.verts[0][1]]; await rehash(w); w.verts = w.verts; add('S45', 'boundary', 'vertex one unit west of the window', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = origWord ^ (1n << 63n); add('S46', 'tile word', 'flip one unrelated bit of the lossy tile word (Merkle must catch it)', 'reject', w); }
{ const w = clone(hK); w.epoch = 1999n; add('S47', 'epoch', 'honest proof relabelled with another epoch (circuit does not tie epoch to R)', 'accept-circuit', w); }
{ const w = clone(hK); w.words = [hK.words[1], hK.words[0], hK.words[2], hK.words[3]]; add('S48', 'tile', 'tile words 0 and 1 swapped but paths kept', 'info', w); }

  return cheats;
}
