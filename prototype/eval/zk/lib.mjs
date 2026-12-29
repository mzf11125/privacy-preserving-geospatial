// Shared helpers for the ZK-EVAL harness. Reads the real tiles and the real circuit, writes only under eval/zk.
import { spawnSync } from 'node:child_process';
import { writeFileSync, mkdirSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
export * from '../../packages/zk/src/index.js';
import * as Z from '../../packages/zk/src/index.js';
export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const BB = process.env.BB_BIN || `${process.env.HOME}/.bb/bb`;
export const P = Z.FR_MODULUS;
export const hx = Z.hex;
const G = Z;

export function sh(cmd, args, cwd, extra = {}) {
  const t = performance.now();
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 256 << 20, ...extra });
  return { ok: r.status === 0, status: r.status, ms: Math.round(performance.now() - t), out: (r.stdout || '') + (r.stderr || '') };
}

/** Cell-grid window helpers. Window origin tile (tx0,ty0): window fp origin wx0, wy0. */
export const winOrigin = (tx0, ty0) => ({ x: G.ORIGIN_LON_FP + tx0 * 8 * 250, y: G.ORIGIN_LAT_FP + ty0 * 8 * 250 });
/** Window-relative coordinate (0..7999) -> absolute fixed point vertex. */
export const abs = (tx0, ty0, rx, ry) => { const o = winOrigin(tx0, ty0); return [o.x + rx, o.y + ry]; };
/** Window-relative coordinate of the centre of window cell (i,j). */
export const cen = (i, j) => [i * 250 + 125, j * 250 + 125];

/** A fully specified witness (all values BigInt or number), computed honestly from tiles unless overridden. */
export async function honestWitness(ctx, { verts, tx0, ty0, salt = 123456789n, epoch = ctx.epoch, tilesOverride = null }) {
  const keys = [], words = [], paths = [];
  for (let j = 0; j < 16; j++) {
    const key = G.morton(tx0 + (j & 3), ty0 + (j >> 2)); // j = ty_local*4 + tx_local
    keys.push(key);
    words.push(tilesOverride?.get(key) ?? ctx.tiles.get(key) ?? 0n);
    paths.push(ctx.tree.path(key));
  }
  const C = await Z.commitment(verts, salt);
  const win = { tx0, ty0 };
  const nCells = countCellsFor(verts, win);
  return { C, R: ctx.tree.root, epoch: BigInt(epoch), nCells, areaClass: BigInt(Z.areaClassOf(nCells) ?? Z.AREA_CLASS_NONE), binding: 0n, verts: verts.map(v => [...v]), n: BigInt(verts.length), salt, tx0: BigInt(tx0), ty0: BigInt(ty0), words, paths, keys };
}
export function countCellsFor(verts, win) { return Z.countCells(verts, win); }

/** Prover.toml text from a raw witness (no validation, values may be out of range). */
export function toml(w) {
  const f = (n) => `"${typeof n === 'bigint' && (n < 0n || n >= (1n << 256n)) ? '0x' + BigInt.asUintN(256, n).toString(16) : hx(BigInt(n))}"`;
  const arr = (a) => `[${a.map(f).join(', ')}]`;
  const xs = Array.from({ length: 16 }, (_, i) => w.verts[i]?.[0] ?? 0n);
  const ys = Array.from({ length: 16 }, (_, i) => w.verts[i]?.[1] ?? 0n);
  return [
    `c = ${f(w.C)}`, `r = ${f(w.R)}`, `epoch = ${f(w.epoch)}`, `area_class = ${f(w.areaClass)}`, `binding = ${f(w.binding ?? 0n)}`,
    `vertices_x = ${arr(xs)}`, `vertices_y = ${arr(ys)}`, `n = ${f(w.n)}`, `salt = ${f(w.salt)}`,
    `tx0 = ${f(w.tx0)}`, `ty0 = ${f(w.ty0)}`, `words = ${arr(w.words)}`,
    `paths = [${w.paths.map(arr).join(',\n  ')}]`,
  ].join('\n') + '\n';
}

export class Circuit {
  constructor(dir) { this.dir = dir; this.tag = 0; }
  /** nargo execute on a witness. Returns {ok, ms, err}. keepWitness: gz name kept in target. */
  execute(w, name) {
    const prover = `Prover_${process.pid}_${name || this.tag++}`;
    const pp = path.join(this.dir, `${prover}.toml`);
    writeFileSync(pp, toml(w));
    const wn = `w_${process.pid}_${name || this.tag}`;
    const r = sh('nargo', ['execute', '--prover-name', prover, wn], this.dir);
    rmSync(pp, { force: true });
    const err = r.ok ? '' : firstError(r.out);
    return { ok: r.ok, ms: r.ms, err, witness: r.ok ? path.join(this.dir, 'target', `${wn}.gz`) : null, raw: r.out };
  }
}
export function firstError(out) {
  const lines = out.split('\n').map(s => s.replace(/\x1b\[[0-9;]*m/g, '').trim()).filter(Boolean);
  const i = lines.findIndex(l => /^error:/i.test(l));
  let msg = i >= 0 ? lines[i].replace(/^error:\s*/i, '') : lines.slice(-3).join(' | ');
  // where: the first "┌─ src/...:line" after the error (skip compiler warnings above it)
  const loc = i >= 0 ? lines.slice(i).find(l => /┌─/.test(l)) : lines.find(l => /┌─/.test(l));
  return (msg + (loc ? ' @ ' + loc.replace(/.*┌─\s*/, '') : '')).slice(0, 220);
}

/** Commitment over the 16 vertex slots with explicit n (lets cheats commit to padding or out of range n). */
export async function rawCommitment(verts, n, salt) {
  const inputs = [];
  for (let i = 0; i < 16; i++) inputs.push(BigInt(verts[i]?.[0] ?? 0), BigInt(verts[i]?.[1] ?? 0));
  inputs.push(BigInt(n) % P, salt);
  return Z.poseidon2(inputs);
}
