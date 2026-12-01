// Measure tile fetch privacy, bytes transferred, and latency over the real Riau tile set and corpus.
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { loadContext, PROTO_ROOT, ZK_DATA } from '../src/context.js';
import { closeHash } from '../src/hash.js';
import { ringToFixed, placeWindow } from '../src/witness.js';
import { TileServerSimulator, createTileSource } from '../src/tile-source.js';
import * as G from '../src/grid.js';

function stats(arr) {
  const s = [...arr].sort((a, b) => a - b);
  const sum = s.reduce((a, b) => a + b, 0);
  const pct = (p) => s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))];
  return {
    min: s[0],
    median: pct(0.5),
    p95: pct(0.95),
    max: s[s.length - 1],
    mean: sum / s.length,
  };
}

async function main() {
  const tLoad0 = performance.now();
  const ctx = await loadContext();
  const loadMs = performance.now() - tLoad0;
  const tilesBinBytes = statSync(path.join(ZK_DATA, 'tiles.bin')).size;

  const server = new TileServerSimulator({ tiles: ctx.tiles, tree: ctx.tree });
  const activeChunks64 = server.activeChunkKeys(6);

  const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
  const windows = [];
  for (const f of corpus.features) {
    try {
      const win = placeWindow(ringToFixed(f.geometry.coordinates[0]));
      windows.push({ id: f.id, tx0: win.tx0, ty0: win.ty0 });
    } catch {
      // Skip plots refused by witness builder (outside-grid or window-too-large)
    }
  }

  console.log(`Riau tiles: ${ctx.tiles.size}, tiles.bin: ${tilesBinBytes} bytes, loadContext: ${loadMs.toFixed(1)} ms`);
  console.log(`64x64 active chunks: ${activeChunks64.length} (out of ${4096} total 64x64 chunks in 4096x4096 space)`);
  console.log(`Valid corpus windows: ${windows.length}`);

  const configs = [
    { label: 'direct', mode: 'direct' },
    { label: 'chunk-64', mode: 'chunk', chunkBits: 6 },
    { label: 'decoy-64-k8', mode: 'decoy', chunkBits: 6, batchSize: 8 },
    { label: 'decoy-64-k16', mode: 'decoy', chunkBits: 6, batchSize: 16 },
    { label: 'mirror', mode: 'mirror' },
  ];

  // Warm up WASM/empty hashes once per source before timing.
  for (const cfg of configs) {
    const src = createTileSource({ ...cfg, server, tiles: ctx.tiles, tree: ctx.tree });
    await src.fetchWindow(windows[0].tx0, windows[0].ty0);

    const bytes = [];
    const reqBytes = [];
    const respBytes = [];
    const latencies = [];
    const chunks = [];

    server.clearLog();
    for (const w of windows) {
      const res = await src.fetchWindow(w.tx0, w.ty0);
      bytes.push(res.meta.bytesTransferred);
      reqBytes.push(res.meta.requestBytes);
      respBytes.push(res.meta.responseBytes);
      latencies.push(res.meta.durationMs);
      chunks.push(res.meta.chunksFetched);
    }

    const b = stats(bytes);
    const l = stats(latencies);
    const c = stats(chunks);
    console.log(`\n[${cfg.label}]`);
    console.log(`  chunksFetched: min=${c.min} median=${c.median} max=${c.max}`);
    console.log(`  bytesTransferred: min=${b.min} median=${b.median} p95=${b.p95} max=${b.max} mean=${b.mean.toFixed(1)}`);
    console.log(`  requestBytes: ${stats(reqBytes).median} (median), responseBytes: ${stats(respBytes).median} (median)`);
    console.log(`  latencyMs: min=${l.min.toFixed(3)} median=${l.median.toFixed(3)} p95=${l.p95.toFixed(3)} max=${l.max.toFixed(3)} mean=${l.mean.toFixed(3)}`);
  }

  // Also verify chunk-size comparison (32x32 vs 64x64 vs 128x128) in chunk mode
  console.log('\nChunk size comparison (single-chunk vs multi-chunk):');
  for (const chunkBits of [5, 6, 7]) {
    const side = 1 << chunkBits;
    const src = createTileSource({ mode: 'chunk', chunkBits, server });
    await src.fetchWindow(windows[0].tx0, windows[0].ty0);
    const bytes = [];
    const latencies = [];
    for (const w of windows) {
      const res = await src.fetchWindow(w.tx0, w.ty0);
      bytes.push(res.meta.bytesTransferred);
      latencies.push(res.meta.durationMs);
    }
    const b = stats(bytes);
    const l = stats(latencies);
    console.log(`  ${side}x${side} (${side * side} tiles/chunk, active=${server.activeChunkKeys(chunkBits).length}): medianBytes=${b.median}, p95Bytes=${b.p95}, medianMs=${l.median.toFixed(3)}, p95Ms=${l.p95.toFixed(3)}`);
  }

  await closeHash();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
