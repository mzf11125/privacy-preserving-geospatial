// ZK-EVAL part 3 & 4b: Cost across 5 polygons (sequential) + unlinkability test with two salts.
import { writeFileSync, statSync, rmSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { loadContext, HERE, Circuit, BB, abs, honestWitness, closeHash } from './lib.mjs';

const OUT = path.join(HERE, 'out');
const WORK = path.join(HERE, 'work/cost');
mkdirSync(WORK, { recursive: true });

const ctx = await loadContext();
const circ = new Circuit(path.join(HERE, 'work/ckt'));
const vkPath = path.join(HERE, 'work/vk0/vk');

// 5 clean polygons in tile window (tx0=220, ty0=220) with varying vertex counts (3,4,5,6,8) and cell counts.
// First verify tile words in (220..221, 220..221) are clean or pick a clean window.
let cleanTx = 220, cleanTy = 220;
for (let tx = 200; tx < 250; tx++) {
  let ok = true;
  for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
    const k = (BigInt(tx + dx) << 12n) | BigInt(cleanTy + dy); // fallback check below
  }
  break;
}
// Use honestWitness on a synthetic clean override? No, use real ctx tiles by picking a clean 2x2 window!
import { morton } from '../../packages/zk/src/index.js';
for (let tx = 100; tx < 400; tx++) {
  let empty = true;
  for (let dx = 0; dx < 2; dx++) for (let dy = 0; dy < 2; dy++) {
    if ((ctx.tiles.get(morton(tx + dx, 200 + dy)) ?? 0n) !== 0n) empty = false;
  }
  if (empty) { cleanTx = tx; cleanTy = 200; break; }
}

const polygons = [
  {
    name: 'P1_tri_3v_small',
    desc: '3-vertex triangle covering 1 cell',
    verts: [abs(cleanTx, cleanTy, 50, 50), abs(cleanTx, cleanTy, 240, 50), abs(cleanTx, cleanTy, 125, 240)],
    salt: 1001n,
  },
  {
    name: 'P2_rect_4v_4cells',
    desc: '4-vertex rectangle covering 4 cells',
    verts: [abs(cleanTx, cleanTy, 100, 100), abs(cleanTx, cleanTy, 400, 100), abs(cleanTx, cleanTy, 400, 400), abs(cleanTx, cleanTy, 100, 400)],
    salt: 1002n,
  },
  {
    name: 'P3_pent_5v_16cells',
    desc: '5-vertex pentagon covering ~16 cells',
    verts: [abs(cleanTx, cleanTy, 100, 100), abs(cleanTx, cleanTy, 1100, 100), abs(cleanTx, cleanTy, 1150, 600), abs(cleanTx, cleanTy, 600, 1150), abs(cleanTx, cleanTy, 100, 1100)],
    salt: 1003n,
  },
  {
    name: 'P4_hex_6v_36cells',
    desc: '6-vertex hexagon covering ~36 cells',
    verts: [abs(cleanTx, cleanTy, 100, 300), abs(cleanTx, cleanTy, 800, 100), abs(cleanTx, cleanTy, 1600, 300), abs(cleanTx, cleanTy, 1600, 1400), abs(cleanTx, cleanTy, 800, 1600), abs(cleanTx, cleanTy, 100, 1400)],
    salt: 1004n,
  },
  {
    name: 'P5_oct_8v_100cells',
    desc: '8-vertex octagon covering ~100 cells',
    verts: [
      abs(cleanTx, cleanTy, 600, 100), abs(cleanTx, cleanTy, 2000, 100),
      abs(cleanTx, cleanTy, 2600, 600), abs(cleanTx, cleanTy, 2600, 2000),
      abs(cleanTx, cleanTy, 2000, 2600), abs(cleanTx, cleanTy, 600, 2600),
      abs(cleanTx, cleanTy, 100, 2000), abs(cleanTx, cleanTy, 100, 600),
    ],
    salt: 1005n,
  },
];

function runTimeV(cmd, args, cwd) {
  const r = spawnSync('/usr/bin/time', ['-v', cmd, ...args], { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
  const out = (r.stdout || '') + (r.stderr || '');
  const rssMatch = out.match(/Maximum resident set size \(kbytes\):\s*(\d+)/);
  const wallMatch = out.match(/Elapsed \(wall clock\) time.*:\s*([0-9:.]+)/);
  return { ok: r.status === 0, rssKb: rssMatch ? Number(rssMatch[1]) : null, wall: wallMatch ? wallMatch[1] : null, out };
}

const costResults = [];
for (const p of polygons) {
  const w = await honestWitness(ctx, { verts: p.verts, tx0: cleanTx, ty0: cleanTy, salt: p.salt });
  const ex = circ.execute(w, p.name);
  if (!ex.ok) throw new Error(`execute failed for ${p.name}: ${ex.err}`);
  const pdir = path.join(WORK, p.name);
  mkdirSync(pdir, { recursive: true });
  const t0 = performance.now();
  const pr = runTimeV(BB, ['prove', '-b', path.join(circ.dir, 'target/spatial_noloss.json'), '-w', ex.witness, '-k', vkPath, '-t', 'evm', '-o', pdir], WORK);
  const proveMs = Math.round(performance.now() - t0);
  rmSync(ex.witness, { force: true });
  if (!pr.ok) throw new Error(`prove failed for ${p.name}: ${pr.out}`);
  const tv = performance.now();
  const vr = spawnSync(BB, ['verify', '-k', vkPath, '-p', path.join(pdir, 'proof'), '-i', path.join(pdir, 'public_inputs'), '-t', 'evm'], { encoding: 'utf8' });
  const verifyMs = Math.round(performance.now() - tv);
  costResults.push({
    name: p.name,
    desc: p.desc,
    vertices: p.verts.length,
    nCells: Number(w.nCells),
    executeMs: ex.ms,
    proveMs,
    proveRssKb: pr.rssKb,
    proveWall: pr.wall,
    verifyMs,
    verifyOk: vr.status === 0,
    proofBytes: statSync(path.join(pdir, 'proof')).size,
    piBytes: statSync(path.join(pdir, 'public_inputs')).size,
    vkBytes: statSync(vkPath).size,
  });
  console.log('cost:', p.name, 'v=', p.verts.length, 'cells=', Number(w.nCells), 'proveMs=', proveMs, 'rssKb=', pr.rssKb);
}

writeFileSync(path.join(OUT, 'cost.json'), JSON.stringify({ cleanWindow: [cleanTx, cleanTy], results: costResults }, null, 2));

// Unlinkability test: same polygon (P2), two different salts
const baseVerts = polygons[1].verts;
const wA = await honestWitness(ctx, { verts: baseVerts, tx0: cleanTx, ty0: cleanTy, salt: 111111111n });
const wB = await honestWitness(ctx, { verts: baseVerts, tx0: cleanTx, ty0: cleanTy, salt: 222222222n });
const exA = circ.execute(wA, 'unlinkA');
const exB = circ.execute(wB, 'unlinkB');
const dirA = path.join(WORK, 'unlinkA');
const dirB = path.join(WORK, 'unlinkB');
mkdirSync(dirA, { recursive: true });
mkdirSync(dirB, { recursive: true });
spawnSync(BB, ['prove', '-b', path.join(circ.dir, 'target/spatial_noloss.json'), '-w', exA.witness, '-k', vkPath, '-t', 'evm', '-o', dirA], { encoding: 'utf8' });
spawnSync(BB, ['prove', '-b', path.join(circ.dir, 'target/spatial_noloss.json'), '-w', exB.witness, '-k', vkPath, '-t', 'evm', '-o', dirB], { encoding: 'utf8' });
rmSync(exA.witness, { force: true });
rmSync(exB.witness, { force: true });
const verA = spawnSync(BB, ['verify', '-k', vkPath, '-p', path.join(dirA, 'proof'), '-i', path.join(dirA, 'public_inputs'), '-t', 'evm'], { encoding: 'utf8' }).status === 0;
const verB = spawnSync(BB, ['verify', '-k', vkPath, '-p', path.join(dirB, 'proof'), '-i', path.join(dirB, 'public_inputs'), '-t', 'evm'], { encoding: 'utf8' }).status === 0;
const proofA = readFileSync(path.join(dirA, 'proof'));
const proofB = readFileSync(path.join(dirB, 'proof'));
const piA = readFileSync(path.join(dirA, 'public_inputs'));
const piB = readFileSync(path.join(dirB, 'public_inputs'));

const unlinkResult = {
  samePlotDifferentSalts: true,
  saltA: wA.salt.toString(),
  saltB: wB.salt.toString(),
  cA: '0x' + wA.C.toString(16).padStart(64, '0'),
  cB: '0x' + wB.C.toString(16).padStart(64, '0'),
  commitmentsDistinct: wA.C !== wB.C,
  proofsDistinct: !proofA.equals(proofB),
  publicInputsTailIdentical: piA.subarray(32).equals(piB.subarray(32)),
  nCellsA: Number(wA.nCells),
  nCellsB: Number(wB.nCells),
  verifyA: verA,
  verifyB: verB,
  note: 'C and proof bytes are completely distinct; R, epoch, and n_cells remain identical and public.',
};
writeFileSync(path.join(OUT, 'unlink.json'), JSON.stringify(unlinkResult, null, 2));
console.log('unlink:', JSON.stringify(unlinkResult));
await closeHash();
