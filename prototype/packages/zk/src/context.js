// Load the published tiles, rebuild the tree and check the root against the manifest.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SparseTree } from './tree.js';
import { hex } from './hash.js';

export const PROTO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
export const ZK_DATA = path.join(PROTO_ROOT, 'data/zk');

export function readTiles(file = path.join(ZK_DATA, 'tiles.bin')) {
  const buf = readFileSync(file);
  const tiles = new Map();
  for (let o = 0; o < buf.length; o += 12) tiles.set(buf.readUInt32LE(o), buf.readBigUInt64LE(o + 4));
  return tiles;
}

export async function loadContext({ onProgress } = {}) {
  const manifest = JSON.parse(readFileSync(path.join(ZK_DATA, 'manifest.json'), 'utf8'));
  const tiles = readTiles();
  const tree = await SparseTree.build(tiles, { onProgress });
  if (hex(tree.root) !== manifest.root) throw new Error(`rebuilt root ${hex(tree.root)} != manifest ${manifest.root}`);
  return { manifest, tiles, tree, epoch: manifest.epoch };
}
