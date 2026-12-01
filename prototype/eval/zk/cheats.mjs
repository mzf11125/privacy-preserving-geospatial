// ZK-EVAL part 1: cheating provers. Runs each against the real circuit (nargo execute), proves the accepted ones with bb,
// and writes the claimed public inputs + proof for the on-chain stage (forge test CheatChain).
import { writeFileSync, mkdirSync, readFileSync, copyFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { honestWitness, abs, cen, Circuit, sh, BB, HERE, P, hx, toml, closeHash, morton, SparseTree, commitment, poseidon2, rasterVerdict, rawCommitment, unmorton, areaClassOf } from './lib.mjs';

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
const jLoss = 4; // ty_local*4+tx_local for cell (2,12): tile (0,1)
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
{ const w = await base(rect(0, 0, 7999, 7999)); add('C04', 'control', 'plot spanning the whole window corner to corner (0..7999)', 'reject', w); }

{ const w = await honestWitness(ctx, { verts: rect(2100, 500, 3000, 2000), tx0: TX + 1, ty0: TY }); const w0 = await base(rect(2100, 500, 3000, 2000)); add('C05', 'control', 'same polygon proven in the original window (tx0=230)', 'accept', w0);
  // the same polygon inside the overlap of windows tx0=230 and tx0=231 (rx 2100..3000 original, 100..1000 shifted); the commitment is the same, the window differs
  add('C06', 'control', 'same polygon proven in the window shifted one tile east (tx0=231): same C, same verdict', 'accept', w); }
// ---- the listed cheats
{ const w = clone(hD); w.words[jLoss] = clearedWord; add('S01', 'tile word', 'hide loss cells inside the polygon by editing the tile word, true Merkle path kept', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = clearedWord; w.R = fakeTree.root; w.paths[jLoss] = fakeTree.path(lossKey);
  for (let j = 0; j < 16; j++) w.paths[j] = fakeTree.path(w.keys[j]);
  add('S02', 'tile word', 'edit the tile word AND rebuild the tree, claim the new root R as public input', 'accept-circuit', w); }
{ const w = await base(D, {}); w.tx0 = BigInt(TX - 1); add('S03', 'window', 'shift the window one tile west so the loss cells fall outside it (vertices stay put)', 'reject', w); }
{ const w = await base(D, {}); w.ty0 = BigInt(TY + 1); add('S04', 'window', 'shift the window one tile north (loss cells below the new window)', 'reject', w); }
{ const w = await honestWitness(ctx, { verts: D, tx0: TX + 1, ty0: TY }); add('S05', 'window', 'honest witness for a window shifted east by one tile (words and paths valid for that window)', 'reject', w); }
{ const w = await base(rect(300, 500, 8300, 3400)); add('S06', 'window', 'polygon wider than the window (x to 8300)', 'reject', w); }
{ const w = await base(rect(400, 2900, 1000, 8400)); add('S07', 'window', 'polygon taller than the window (y to 8400)', 'reject', w); }
{ const w = clone(hD); [w.words[0], w.words[4]] = [w.words[4], w.words[0]]; [w.paths[0], w.paths[4]] = [w.paths[4], w.paths[0]]; add('S08', 'tile', 'tiles 0 and 4 swapped with their own paths: wrong tile for a Morton key', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = 0n; add('S09', 'tile', 'claim the lossy tile is absent (word 0, empty leaf) with the true path of that key', 'reject', w); }
{ const w = clone(hD); w.paths[jLoss] = w.paths[jLoss].map((_, i) => rnd('path' + i)); w.words[jLoss] = clearedWord; add('S10', 'merkle', 'forged Merkle path: random siblings, edited word', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = clearedWord; w.paths[jLoss] = hD.paths[0]; add('S11', 'merkle', 'edited word with the path of another tile', 'reject', w); }
{ const w = clone(hK); w.R = (hK.R + 1n) % P; add('S12', 'root', 'honest witness, public root R off by one', 'reject', w); }
{ const w = clone(hK); w.R = rnd('root'); add('S13', 'root', 'honest witness, random public root', 'reject', w); }
{ const w = clone(hD); w.C = hK.C; add('S14', 'commitment', 'public C of the clean plot, private vertices of the lossy plot (reused commitment)', 'reject', w); }
{ const w = clone(hK); w.salt = hK.salt + 1n; add('S15', 'commitment', 'right vertices, salt different from the one in C', 'reject', w); }
{ const pts = V([100, 125], [150, 125], [120, 125]); const w = await base(pts); add('S16', 'degenerate', 'zero area polygon (3 collinear vertices) through exactly one cell centre, n_cells=1', 'reject', w); }
{ const w = clone(hK); w.areaClass = 1n; add('S17', 'area class', 'class 1 claimed for a 36 cell plot (true class 0, count below the class 1 lower bound)', 'reject', w); }
{ const w = clone(hK); w.areaClass = 3n; add('S18', 'area class', 'class 3 claimed for a 36 cell plot', 'reject', w); }
{ const w = clone(hK); w.areaClass = 4n; add('S19', 'area class', 'class 4 (above the range 0..3, low 2 bits equal the true class 0)', 'reject', w); }
{ const w = clone(hK); w.areaClass = 5n; add('S20', 'area class', 'class 5 (above the range 0..3)', 'reject', w); }
{ const w = clone(hK); w.areaClass = 8n; add('S20b', 'area class', 'class 8 (above 3 bits, low 2 bits equal the true class 0)', 'reject', w); }
{ const w80 = await base(rect(1500, 500, 3500, 3000)); w80.areaClass = 0n; add('S20c', 'area class', 'plot with exactly 80 cells claims class 0 (the upper bound is exclusive)', 'reject', w80); }
{ const w80 = await base(rect(1500, 500, 3500, 3000)); add('S20d', 'area class', 'plot with exactly 80 cells claims its true class 1', 'accept', w80); }
{ // two overlapping rectangles hide the loss cells in the doubly covered region
  const a = V([400, 2900], [1000, 2900], [1000, 3400], [400, 3400]);
  const b = V([400, 3000], [1400, 3000], [1400, 3500], [400, 3500]);
  const w = await base([...a, ...b]); add('S21', 'simplicity', 'self intersecting polygon: two overlapping rectangles, loss cells in the double covered part have even parity', 'reject', w); }
{ const w = await base(V([200, 2800], [1100, 3600], [1100, 2800], [200, 3600])); add('S22', 'simplicity', 'bow tie (unequal area signs) over the loss cells', 'info', w); }
{ const w = clone(hK); w.verts = [...hK.verts, [1n, 1n]]; w.verts = w.verts.slice(0, 4); const full = [...hK.verts.map(v => v.map(Number)), [0, 0], [0, 0], [0, 0], [0, 0]];
  const x = clone(hK); x.verts = [...hK.verts, [7, 9]].map(v => v.map(BigInt)); x.n = 4n; x.C = null;
  // commitment over 8 slots with a nonzero pad in slot 4 (commitment() uses verts.length as n, so build by hand)
  const inputs = []; for (let i = 0; i < 16; i++) inputs.push(BigInt(x.verts[i]?.[0] ?? 0), BigInt(x.verts[i]?.[1] ?? 0)); inputs.push(4n, x.salt);
  x.C = await poseidon2(inputs); add('S23', 'padding', 'vertex padding abuse: n=4, slot 5 holds hidden data (7,9) (of 16 slots), C committed over it', 'reject', x); }
{ const w = clone(hK); w.n = 3n; w.C = await rawCommitment(w.verts, 3n, w.salt);
  add('S24', 'padding', 'n=3 but 4 real vertices in the commitment (4th treated as padding)', 'reject', w); }
for (const [id, nv] of [['S25', 2n], ['S26', 17n], ['S27', 0n], ['S28', 32n], ['S29', P - 1n], ['S30', 1n << 64n]]) {
  const w = clone(hK); w.n = nv; w.C = await rawCommitment(w.verts, nv, w.salt);
  add(id, 'n range', `n = ${id === 'S26' ? '17 (beyond the 16 vertex cap)' : nv > 1000n ? '0x' + nv.toString(16) : nv} with C committed to it`, 'reject', w); }
{ const w = clone(hK); w.verts[0] = [BigInt(hK.verts[0][0]) + P, BigInt(hK.verts[0][1])]; add('S31', 'overflow', 'vertex x written as x + p (unreduced field value) with the original C', 'info', w); }
{ const w = clone(hK); w.verts[0] = [P - 1n, BigInt(hK.verts[0][1])]; w.C = await rawCommitment(w.verts, 4n, w.salt); add('S32', 'overflow', 'vertex x = p-1 (that is -1)', 'reject', w); }
{ const w = clone(hK); w.areaClass = P; add('S33', 'overflow', 'area_class written as p (0 mod p, the true class)', 'info', w); }
{ const w = clone(hK); w.epoch = 1n << 32n; add('S34', 'overflow', 'epoch = 2^32 (above 32 bits)', 'reject', w); }
{ const w = clone(hK); w.words[0] = hK.words[0] + (1n << 64n); add('S35', 'overflow', 'tile word with a bit above 63 set', 'reject', w); }
{ const w = clone(hK); w.salt = P + 5n; w.C = hK.C; add('S36', 'overflow', 'salt = p + 5 with C committed to salt 5 (reduces to the same field element)', 'info', w); }
{ const w = clone(hK); w.tx0 = 4093n; add('S37', 'window', 'tx0 = 4093 (tx0 + 3 would leave the 12 bit key space)', 'reject', w); }
{ const w = clone(hK); w.tx0 = P - 1n; add('S38', 'window', 'tx0 = p - 1', 'reject', w); }
{ const w = clone(hK); w.ty0 = 1n << 12n; add('S39', 'window', 'ty0 = 4096', 'reject', w); }
{ // point exactly on an edge: loss centre (625,3125) on the left edge of the rectangle x=625
  const w = await base(rect(625, 3000, 1125, 3625)); add('S40', 'boundary', 'loss cell centre exactly on the left edge (x=625), edge counts as inside', 'reject', w); }
{ const w = await base(V([625, 3125], [1125, 3125], [1125, 3625], [625, 3625])); add('S41', 'boundary', 'loss cell centre exactly on a vertex', 'reject', w); }
{ const w = await base(rect(1625, 625, 2875, 1875)); add('S42', 'boundary', 'clean plot whose edges pass exactly through centres (counts the boundary cells)', 'accept', w); }
{ const ww = await base(rect(1500, 500, 7999, 2000)); add('S43', 'boundary', 'clean plot with a vertex at the last allowed coordinate 7999', 'accept', ww); }
{ const w = await base(rect(1500, 500, 8000, 2000)); add('S44', 'boundary', 'vertex at x=8000 (one past the window)', 'reject', w); }
{ const w = clone(hK); const o = abs(TX, TY, 0, 0); w.verts[0] = [o[0] - 1, hK.verts[0][1]]; await rehash(w); w.verts = w.verts; add('S45', 'boundary', 'vertex one unit west of the window', 'reject', w); }
{ const w = clone(hD); w.words[jLoss] = origWord ^ (1n << 63n); add('S46', 'tile word', 'flip one unrelated bit of the lossy tile word (Merkle must catch it)', 'reject', w); }
{ const w = clone(hK); w.epoch = 1999n; add('S47', 'epoch', 'honest proof relabelled with another epoch (circuit does not tie epoch to R)', 'accept-circuit', w); }
{ const w = clone(hK); w.words = [hK.words[1], hK.words[0], ...hK.words.slice(2)]; add('S48', 'tile', 'tile words 0 and 1 swapped but paths kept', 'info', w); }

// ---- v2 far tile cheats: a window whose top right tile (index 15) holds a real loss cell
{
  let key15 = null, bit = -1;
  for (const [k, wd] of ctx.tiles) { if (wd !== 0xffffffffffffffffn && wd !== 0n) { const { tx, ty } = unmorton(k); if (tx >= 3 && ty >= 3) { const bb = [...Array(64).keys()].find(b => ((wd >> BigInt(b)) & 1n) && (b & 7) >= 1 && (b & 7) <= 5 && (b >> 3) >= 1 && (b >> 3) <= 5); if (bb !== undefined) { key15 = k; bit = bb; break; } } } }
  if (key15 !== null) {
    const { tx, ty } = unmorton(key15); const TX2 = tx - 3, TY2 = ty - 3;
    const lx = 24 + (bit & 7), ly = 24 + (bit >> 3); // window cell of the loss bit
    const V2 = (...pts) => pts.map(([rx, ry]) => abs(TX2, TY2, rx, ry));
    const around = V2([lx * 250 - 250, ly * 250 - 250], [lx * 250 + 500, ly * 250 - 250], [lx * 250 + 500, ly * 250 + 500], [lx * 250 - 250, ly * 250 + 500]);
    const clean = V2([250, 250], [1250, 250], [1250, 1250], [250, 1250]);
    const b2 = (verts, extra = {}) => honestWitness(ctx, { verts, tx0: TX2, ty0: TY2, ...extra });
    const hF = await b2(around);
    const rvF = rasterVerdict(around, { tx0: TX2, ty0: TY2 }, ctx.tiles); console.error('sanity: far tile plot', rvF);
    add('S49', 'far tile', 'honest plot over a real loss cell in window tile 15 (top right of the 4x4 window)', 'reject', hF);
    { const w = clone(hF); w.words[15] = 0n; add('S50', 'far tile', 'far tile 15 claimed absent (word 0) with its true path', 'reject', w); }
    { const w = clone(hF); w.words[15] = hF.words[15] & ~(1n << BigInt(bit)); add('S51', 'far tile', 'far tile 15 loss bit cleared, true path kept', 'reject', w); }
    { const w = clone(hF); w.paths[15] = hF.paths[14]; w.words[15] = hF.words[15] & ~(1n << BigInt(bit)); add('S52', 'far tile', 'far tile 15 loss bit cleared, path of tile 14', 'reject', w); }
    { const w = clone(hF); w.tx0 = BigInt(TX2 + 1); add('S53', 'far tile', 'window shifted one tile east so the far lossy tile leaves the window', 'reject', w); }
    add('S54', 'far tile', 'clean plot in the bottom left of the same window (control)', 'accept', await b2(clean));
  }
}
// ---- v2 vertex cap: 16 vertices accepted, 17 refused
{ const ring = (m) => Array.from({ length: m }, (_, k) => [4000 + Math.round(1500 * Math.cos(2 * Math.PI * k / m)), 4000 + Math.round(1500 * Math.sin(2 * Math.PI * k / m))]);
  const w16 = await base(V(...ring(16))); add('S55', 'vertex cap', '16 vertex convex polygon (the cap) in the middle of the window', 'accept', w16);
  const w17 = clone(w16); w17.verts = [...w16.verts, ...V([4001, 4001])]; w17.n = 17n; w17.C = await rawCommitment(w17.verts.slice(0, 16), 17n, w17.salt);
  add('S56', 'vertex cap', '17th vertex cannot be given a slot, n = 17 with C over the 16 slots', 'reject', w17); }

  return cheats;
}
