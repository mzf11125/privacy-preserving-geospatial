import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import * as G from '../src/grid.js';
import { poseidon2, closeHash, hex } from '../src/hash.js';
import { rasterisePolygon } from '../src/rasterise.js';
import { SparseTree, rootFromPath, leafHash } from '../src/tree.js';
import { buildWitness, toProverToml, WitnessError, ringToFixed, commitment, placeWindow, countCells } from '../src/witness.js';
import { insideFixed, rasterVerdict } from '../src/reference.js';
import { loadContext, PROTO_ROOT } from '../src/context.js';

afterAll(closeHash);

describe('grid', () => {
  it('morton round trips and interleaves', () => {
    expect(G.morton(1, 0)).toBe(1);
    expect(G.morton(0, 1)).toBe(2);
    expect(G.morton(3, 3)).toBe(15);
    for (const [x, y] of [[0, 0], [1950, 1899], [4095, 4095], [123, 3210]]) expect(G.unmorton(G.morton(x, y))).toEqual({ tx: x, ty: y });
    expect(() => G.morton(4096, 0)).toThrow(RangeError);
  });
  it('fixed point and cell centres are integers inside their cell', () => {
    expect(G.toFp(100)).toBe(G.ORIGIN_LON_FP);
    const cx = G.cellOfFpX(G.toFp(101.5));
    expect(G.cellOfFpX(G.centreFpX(cx))).toBe(cx);
    expect(Number.isInteger(G.centreFpX(cx))).toBe(true);
  });
});

describe('rasterise', () => {
  it('marks exactly the cells whose centre is inside a square', () => {
    const tiles = new Map();
    const x0 = 100.001, y0 = -1.199; // 4x4 cells region
    rasterisePolygon([[[x0, y0], [x0 + 0.001, y0], [x0 + 0.001, y0 + 0.001], [x0, y0 + 0.001], [x0, y0]]], tiles);
    let n = 0;
    for (const w of tiles.values()) for (let b = 0n; b < 64n; b++) if ((w >> b) & 1n) n++;
    expect(n).toBe(16);
  });
});

describe('insideFixed', () => {
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  it('inside, outside and boundary counts as inside', () => {
    expect(insideFixed(50, 50, sq)).toBe(true);
    expect(insideFixed(150, 50, sq)).toBe(false);
    expect(insideFixed(100, 50, sq)).toBe(true);
    expect(insideFixed(0, 0, sq)).toBe(true);
    expect(insideFixed(101, 50, sq)).toBe(false);
  });
});

describe('hash vectors', () => {
  it('reproduces own vectors and the shared zk/vectors.json when present', async () => {
    const own = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'packages/zk/vectors.zk-tiles.json'), 'utf8'));
    expect(own.vectors.length).toBeGreaterThanOrEqual(10);
    for (const v of own.vectors) expect((await poseidon2(v.inputs.map(BigInt))).toString()).toBe(v.hash);
    const shared = path.join(PROTO_ROOT, 'zk/vectors.json');
    if (!existsSync(shared)) return;
    const j = JSON.parse(readFileSync(shared, 'utf8'));
    const list = j.vectors ?? j;
    for (const v of list) {
      const ins = (v.inputs ?? v.input).map((x) => BigInt(x));
      expect(hex(await poseidon2(ins))).toBe(hex(BigInt(v.hash ?? v.output)));
    }
  });
});

describe('tree', () => {
  it('sparse tree paths verify against the root, for full and empty leaves', async () => {
    const tiles = new Map([[5, 3n], [6, 0xffn], [1000, 1n << 63n]]);
    const tree = await SparseTree.build(tiles);
    for (const [k, w] of tiles) expect(await rootFromPath(await leafHash(k, w), k, tree.path(k))).toBe(tree.root);
    expect(await rootFromPath(tree.empty[0], 77, tree.path(77))).toBe(tree.root);
  }, 60000);
});

describe('witness on the published tree', () => {
  let ctx, corpus;
  beforeAll(async () => {
    ctx = await loadContext();
    corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
  }, 120000);

  it('root matches the manifest (loadContext checks) and has epoch', () => {
    expect(hex(ctx.tree.root)).toBe(ctx.manifest.root);
    expect(ctx.epoch).toBe(2025);
  });

  it('builds a witness whose four paths all verify against R', async () => {
    const f = corpus.features.find((x) => x.id === 'non_compliant-012') ?? corpus.features.find((x) => x.properties.category === 'non_compliant');
    const w = await buildWitness(f.geometry.coordinates[0], { ...ctx, salt: 42n });
    expect(w.private.paths).toHaveLength(16);
    for (let j = 0; j < 16; j++) {
      const k = w.private.keys[j];
      expect(await rootFromPath(await leafHash(k, w.private.words[j]), k, w.private.paths[j])).toBe(ctx.tree.root);
    }
    expect(w.public.C).toBe(await commitment(ringToFixed(f.geometry.coordinates[0]), 42n));
    const toml = toProverToml(w);
    expect(toml).toContain('paths = [');
    // public order c, r, epoch, area_class, binding. The exact count is private, only its class is public.
    expect(toml.split('\n').slice(0, 5).map((l) => l.split(' ')[0])).toEqual(['c', 'r', 'epoch', 'area_class', 'binding']);
    expect(toml).not.toMatch(/n_cells/);
    const verts = ringToFixed(f.geometry.coordinates[0]);
    expect(w.private.nCells).toBe(rasterVerdict(verts, w.window, ctx.tiles).coveredCells);
    expect(w.private.nCells).toBe(countCells(verts, w.window));
    expect(w.private.nCells >= 1).toBe(true);
    expect(w.public.areaClass).toBe(BigInt(G.areaClassOf(w.private.nCells)));
    expect(w.public.areaClass >= 0n && w.public.areaClass <= 3n).toBe(true);
    expect(toml.match(/0x[0-9a-f]{64}/g)).toBeTruthy();
  }, 60000);

  it('refuses a plot larger than the 32x32 window with a clear error', async () => {
    const big = [[101.0, 0.0], [101.01, 0.0], [101.01, 0.01], [101.0, 0.01], [101.0, 0.0]];
    await expect(buildWitness(big, ctx)).rejects.toThrow(/4x4 tile window/);
    await expect(buildWitness(big, ctx)).rejects.toBeInstanceOf(WitnessError);
  });

  it('area class bounds are the circuit constants and partition 1..1024', () => {
    expect(G.AREA_CLASS_BOUNDS).toEqual([1, 80, 176, 312, 1025]);
    expect([0, 1, 79, 80, 175, 176, 311, 312, 1024, 1025].map(G.areaClassOf)).toEqual([null, 0, 0, 1, 1, 2, 2, 3, 3, null]);
  });

  it('two plots with different exact counts in the same class have identical public inputs apart from C', async () => {
    const mk = (cells) => { const d = cells * 0.00025; return [[101.0, 0.5], [101.0 + d, 0.5], [101.0 + d, 0.5 + 0.0025], [101.0, 0.5 + 0.0025], [101.0, 0.5]]; };
    const a = await buildWitness(mk(4), { ...ctx, salt: 7n });
    const b = await buildWitness(mk(7), { ...ctx, salt: 7n });
    expect(a.private.nCells).not.toBe(b.private.nCells);
    expect(a.public.areaClass).toBe(b.public.areaClass);
    expect(a.window.tx0).toBe(b.window.tx0);
    const strip = (t) => t.split('\n').filter((l) => /^(r|epoch|area_class|binding) =/.test(l)).join('\n');
    expect(strip(toProverToml(a))).toBe(strip(toProverToml(b)));
    expect(a.public.C).not.toBe(b.public.C);
    expect(a.public).not.toHaveProperty('nCells');
  }, 60000);

  it('refuses a plot that covers no cell centre', async () => {
    const tiny = [[101.0, 0.5], [101.00001, 0.5], [101.00001, 0.50001], [101.0, 0.5]];
    await expect(buildWitness(tiny, ctx)).rejects.toMatchObject({ code: 'no-cell-centre' });
  });

  it('refuses a symmetric bow-tie (zero net signed area)', async () => {
    const bow = [[101.5, 0.5], [101.5015, 0.5015], [101.5015, 0.5], [101.5, 0.5015], [101.5, 0.5]];
    await expect(buildWitness(bow, ctx)).rejects.toMatchObject({ code: 'zero-area' });
  });

  it('refuses more than 16 vertices and plots west of the grid', async () => {
    const poly = Array.from({ length: 17 }, (_, i) => [101 + 0.0004 * Math.cos((i / 17) * 6.283), 0.5 + 0.0004 * Math.sin((i / 17) * 6.283)]);
    await expect(buildWitness([...poly, poly[0]], ctx)).rejects.toMatchObject({ code: 'too-many-vertices' });
    await expect(buildWitness([[99, 0], [99.0005, 0], [99.0005, 0.0005], [99, 0]], ctx)).rejects.toMatchObject({ code: 'outside-grid' });
  });

  it('raster verdict flags loss for a plot inside a loss tile', () => {
    const [key] = [...ctx.tiles.entries()].find(([, w]) => w === 0xffffffffffffffffn) ?? [];
    if (key === undefined) return;
    const { tx, ty } = G.unmorton(key);
    const cx = tx * 8 + 2, cy = ty * 8 + 2;
    const verts = [[G.centreFpX(cx), G.centreFpY(cy)], [G.centreFpX(cx + 2), G.centreFpY(cy)], [G.centreFpX(cx + 2), G.centreFpY(cy + 2)], [G.centreFpX(cx), G.centreFpY(cy + 2)]];
    const win = placeWindow(verts);
    const r = rasterVerdict(verts, win, ctx.tiles);
    expect(r.verdict).toBe('loss');
    expect(r.coveredCells).toBe(9); // boundary inclusive
  });
});
