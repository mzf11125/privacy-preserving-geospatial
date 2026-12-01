// Witness builder: polygon (GeoJSON ring, lon/lat) -> Noir Prover.toml inputs.
import { randomBytes } from 'node:crypto';
import { poseidon2, hex, FR_MODULUS } from './hash.js';
import * as G from './grid.js';
import { morton } from './grid.js';
import { insideFixed } from './reference.js';

export class WitnessError extends Error {
  constructor(code, message) { super(message); this.name = 'WitnessError'; this.code = code; }
}

/** Distinct vertices of a GeoJSON ring (drops the closing duplicate) as fixed-point pairs. */
export function ringToFixed(ring) {
  const pts = ring.map(([lon, lat]) => [G.toFp(lon), G.toFp(lat)]);
  if (pts.length > 1) {
    const [a, b] = [pts[0], pts[pts.length - 1]];
    if (a[0] === b[0] && a[1] === b[1]) pts.pop();
  }
  return pts;
}

export function randomSalt() {
  return BigInt('0x' + randomBytes(31).toString('hex')) % FR_MODULUS;
}

/** C = Poseidon2([x0,y0,...,x7,y7 (zero padded), n, salt]) */
export async function commitment(verts, salt) {
  const inputs = [];
  for (let i = 0; i < G.MAX_VERTICES; i++) inputs.push(BigInt(verts[i]?.[0] ?? 0), BigInt(verts[i]?.[1] ?? 0));
  inputs.push(BigInt(verts.length), salt);
  return poseidon2(inputs);
}

/** Window placement for fixed-point vertices, or throws WitnessError. */
export function placeWindow(verts) {
  const cxs = verts.map(([x]) => G.cellOfFpX(x)), cys = verts.map(([, y]) => G.cellOfFpY(y));
  const cxMin = Math.min(...cxs), cxMax = Math.max(...cxs), cyMin = Math.min(...cys), cyMax = Math.max(...cys);
  if (cxMin < 0 || cyMin < 0) throw new WitnessError('outside-grid', 'plot lies south or west of the grid origin (lon 100.0, lat -1.2)');
  const tx0 = cxMin >> 3, ty0 = cyMin >> 3;
  if ((cxMax >> 3) - tx0 > G.WINDOW_TILES - 1 || (cyMax >> 3) - ty0 > G.WINDOW_TILES - 1) {
    throw new WitnessError(
      'window-too-large',
      `plot spans cells x ${cxMin}..${cxMax} (${cxMax - cxMin + 1}) and y ${cyMin}..${cyMax} (${cyMax - cyMin + 1}); it must fit one 4x4 tile window (32x32 cells, aligned to the 8-cell tile grid)`,
    );
  }
  return { tx0, ty0, cxMin, cxMax, cyMin, cyMax };
}

/** Twice the signed shoelace area in fixed-point units (the circuit requires it to be non zero). */
export function signedArea2(verts) {
  let a = 0n;
  for (let i = 0; i < verts.length; i++) {
    const [x1, y1] = verts[i], [x2, y2] = verts[(i + 1) % verts.length];
    a += BigInt(x1) * BigInt(y2) - BigInt(x2) * BigInt(y1);
  }
  return a;
}

/** Number of window cell centres inside the polygon (boundary inclusive). Private in v2, only its area class is public. */
export function countCells(verts, win) {
  let n = 0;
  for (let cy = win.ty0 * 8; cy < win.ty0 * 8 + G.WINDOW_CELLS; cy++) {
    for (let cx = win.tx0 * 8; cx < win.tx0 * 8 + G.WINDOW_CELLS; cx++) if (insideFixed(G.centreFpX(cx), G.centreFpY(cy), verts)) n++;
  }
  return n;
}

/**
 * Build the witness.
 * @param ring GeoJSON ring (lon/lat)
 * @param {{tree?: SparseTree, tiles?: Map<number,bigint>, tileSource?: {fetchWindow: Function}, epoch: number, salt?: bigint}} ctx
 */
export async function buildWitness(ring, ctx) {
  const verts = ringToFixed(ring);
  if (verts.length < 3) throw new WitnessError('too-few-vertices', `need at least 3 distinct vertices, got ${verts.length}`);
  if (verts.length > G.MAX_VERTICES) throw new WitnessError('too-many-vertices', `at most ${G.MAX_VERTICES} vertices supported, got ${verts.length}`);
  const win = placeWindow(verts);
  if (signedArea2(verts) === 0n) throw new WitnessError('zero-area', 'net signed area is zero (collinear or self-cancelling, e.g. a symmetric bow-tie); the circuit rejects it');
  const nCells = countCells(verts, win);
  if (nCells < 1) throw new WitnessError('no-cell-centre', 'the plot covers no 30 m cell centre, so the circuit (n_cells >= 1) cannot attest anything for it');
  const salt = ctx.salt ?? randomSalt();
  const C = await commitment(verts, salt);

  let keys, words, paths, root;
  if (ctx.tileSource) {
    ({ keys, words, paths, root } = await ctx.tileSource.fetchWindow(win.tx0, win.ty0));
  } else {
    words = []; paths = []; keys = [];
    for (let j = 0; j < G.N_WINDOW_TILES; j++) {
      const tx = win.tx0 + (j % G.WINDOW_TILES), ty = win.ty0 + Math.floor(j / G.WINDOW_TILES); // j = ty_local*4 + tx_local
      const key = morton(tx, ty);
      keys.push(key);
      words.push(ctx.tiles.get(key) ?? 0n);
      paths.push(ctx.tree.path(key));
    }
    root = ctx.tree.root;
  }
  return {
    public: { C, R: root, epoch: BigInt(ctx.epoch), areaClass: BigInt(G.areaClassOf(nCells) ?? G.AREA_CLASS_NONE), binding: BigInt(ctx.binding ?? 0n) },
    private: { nCells, vertices: verts, n: verts.length, salt, tx0: win.tx0, ty0: win.ty0, words, paths, keys },
    window: win,
  };
}

const f = (n) => `"${hex(n)}"`;

/**
 * Prover.toml text. Field names are the SPEC names; adapt `layout` if the circuit differs.
 * vertices_x / vertices_y: [Field; 16], words: [Field; 16], paths: [[Field; 24]; 16].
 */
export function toProverToml(w, layout = {}) {
  const L = { x: 'vertices_x', y: 'vertices_y', n: 'n', salt: 'salt', tx0: 'tx0', ty0: 'ty0', words: 'words', paths: 'paths', C: 'c', R: 'r', epoch: 'epoch', areaClass: 'area_class', binding: 'binding', ...layout };
  const p = w.private;
  const xs = Array.from({ length: G.MAX_VERTICES }, (_, i) => p.vertices[i]?.[0] ?? 0);
  const ys = Array.from({ length: G.MAX_VERTICES }, (_, i) => p.vertices[i]?.[1] ?? 0);
  const arr = (a) => `[${a.map(f).join(', ')}]`;
  const lines = [
    `${L.C} = ${f(w.public.C)}`,
    `${L.R} = ${f(w.public.R)}`,
    `${L.epoch} = ${f(w.public.epoch)}`,
    `${L.areaClass} = ${f(w.public.areaClass)}`,
    `${L.binding} = ${f(w.public.binding ?? 0n)}`,
    `${L.x} = ${arr(xs)}`,
    `${L.y} = ${arr(ys)}`,
    `${L.n} = ${f(p.n)}`,
    `${L.salt} = ${f(p.salt)}`,
    `${L.tx0} = ${f(p.tx0)}`,
    `${L.ty0} = ${f(p.ty0)}`,
    `${L.words} = ${arr(p.words)}`,
    `${L.paths} = [${p.paths.map(arr).join(',\n  ')}]`,
  ];
  return lines.join('\n') + '\n';
}
