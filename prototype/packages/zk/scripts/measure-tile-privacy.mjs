// Measure tile fetch privacy, bytes transferred, and latency over the real Riau tile set and corpus.
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadContext, PROTO_ROOT, ZK_DATA } from '../src/context.js';
import { closeHash } from '../src/hash.js';
import { ringToFixed, placeWindow } from '../src/witness.js';
import { TileServerSimulator, createTileSource, chunkKeyOf } from '../src/tile-source.js';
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

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeRng(seed) {
  if (seed === null || seed === undefined) return undefined;
  const next = mulberry32(seed);
  return (n) => Math.floor(next() * n);
}

function parseArgs(argv) {
  const opts = { jsonPath: null, seed: null, runs: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json' && i + 1 < argv.length) {
      opts.jsonPath = argv[++i];
    } else if (a === '--seed' && i + 1 < argv.length) {
      opts.seed = Number.parseInt(argv[++i], 10);
      if (!Number.isInteger(opts.seed)) throw new Error(`Invalid --seed: ${argv[i]}`);
    } else if (a === '--runs' && i + 1 < argv.length) {
      opts.runs = Number.parseInt(argv[++i], 10);
      if (!Number.isInteger(opts.runs) || opts.runs < 1) throw new Error(`Invalid --runs: ${argv[i]}`);
    } else {
      throw new Error(`Unknown or incomplete argument: ${a}`);
    }
  }
  return opts;
}

function anonymityFor(cfg, activeCount, totalTiles) {
  if (cfg.mode === 'direct') {
    return {
      chunkAnonymitySet: `1 window (0 chunks hidden)`,
      tileAnonymitySet: `${G.N_WINDOW_TILES} tiles (exact ${G.WINDOW_TILES}x${G.WINDOW_TILES} window)`,
      chunkAnonymityCount: 1,
      tileAnonymityCount: G.N_WINDOW_TILES,
    };
  }
  if (cfg.mode === 'chunk') {
    const tilesPerChunk = 1 << (2 * cfg.chunkBits);
    return {
      chunkAnonymitySet: `1 chunk (or 2 to 4 on edges)`,
      tileAnonymitySet: `${tilesPerChunk.toLocaleString('en-US')} tiles / chunk`,
      chunkAnonymityCount: 1,
      tileAnonymityCount: tilesPerChunk,
    };
  }
  if (cfg.mode === 'decoy') {
    const tilesPerChunk = 1 << (2 * cfg.chunkBits);
    return {
      chunkAnonymitySet: `${cfg.batchSize} of ${activeCount} active chunks`,
      tileAnonymitySet: `${(cfg.batchSize * tilesPerChunk).toLocaleString('en-US')} tiles`,
      chunkAnonymityCount: cfg.batchSize,
      tileAnonymityCount: cfg.batchSize * tilesPerChunk,
    };
  }
  return {
    chunkAnonymitySet: `Full dataset (0 requests)`,
    tileAnonymitySet: `${totalTiles.toLocaleString('en-US')} non-empty (2^${G.TREE_DEPTH} space)`,
    chunkAnonymityCount: activeCount,
    tileAnonymityCount: totalTiles,
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const command = `nice -n 10 node ${path.relative(process.cwd(), process.argv[1])} ${process.argv.slice(2).join(' ')}`.trim();

  const tLoad0 = performance.now();
  const ctx = await loadContext();
  const loadMs = performance.now() - tLoad0;
  const tilesBinBytes = statSync(path.join(ZK_DATA, 'tiles.bin')).size;

  const server = new TileServerSimulator({ tiles: ctx.tiles, tree: ctx.tree });
  const activeChunks64 = server.activeChunkKeys(6);
  const activeChunk64Set = new Set(activeChunks64);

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

  let nonEmptyChunk64Windows = 0;
  let crossingBoundary64Windows = 0;
  for (const w of windows) {
    const chunkSet = new Set();
    for (let dy = 0; dy < G.WINDOW_TILES; dy++) {
      for (let dx = 0; dx < G.WINDOW_TILES; dx++) {
        chunkSet.add(chunkKeyOf(G.morton(w.tx0 + dx, w.ty0 + dy), 6));
      }
    }
    if (chunkSet.size > 1) crossingBoundary64Windows++;
    for (const ck of chunkSet) {
      if (activeChunk64Set.has(ck)) {
        nonEmptyChunk64Windows++;
        break;
      }
    }
  }

  console.log(`Window: ${G.WINDOW_TILES}x${G.WINDOW_TILES} tiles (${G.WINDOW_CELLS}x${G.WINDOW_CELLS} cells, ${G.N_WINDOW_TILES} tiles/window)`);
  console.log(`Riau tiles: ${ctx.tiles.size}, tiles.bin: ${tilesBinBytes} bytes, loadContext: ${loadMs.toFixed(1)} ms`);
  console.log(`64x64 active chunks: ${activeChunks64.length} (out of ${4096} total 64x64 chunks in 4096x4096 space)`);
  console.log(`Valid corpus windows: ${windows.length} (${nonEmptyChunk64Windows} in non-empty 64x64 chunks, ${crossingBoundary64Windows} crossing a 64x64 chunk boundary)`);
  if (opts.seed !== null) {
    console.log(`PRNG: mulberry32 baseSeed=${opts.seed}, runs=${opts.runs}`);
  } else {
    console.log(`PRNG: crypto.randomInt (unseeded), runs=${opts.runs}`);
  }

  const configs = [
    { label: 'direct', mode: 'direct' },
    { label: 'chunk-64', mode: 'chunk', chunkBits: 6 },
    { label: 'decoy-64-k8', mode: 'decoy', chunkBits: 6, batchSize: 8 },
    { label: 'decoy-64-k16', mode: 'decoy', chunkBits: 6, batchSize: 16 },
    { label: 'mirror', mode: 'mirror' },
  ];

  const modesOut = {};

  // Warm up WASM/empty hashes once per source before timing.
  for (const cfg of configs) {
    const warmSrc = createTileSource({
      ...cfg,
      server,
      tiles: ctx.tiles,
      tree: ctx.tree,
      rng: makeRng(opts.seed),
    });
    await warmSrc.fetchWindow(windows[0].tx0, windows[0].ty0);

    const runResults = [];
    const allBytes = [];
    const allLatencies = [];

    for (let r = 0; r < opts.runs; r++) {
      const runSeed = opts.seed !== null ? opts.seed + r : null;
      const src = createTileSource({
        ...cfg,
        server,
        tiles: ctx.tiles,
        tree: ctx.tree,
        rng: makeRng(runSeed),
      });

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
        allBytes.push(res.meta.bytesTransferred);
        allLatencies.push(res.meta.durationMs);
      }

      runResults.push({
        runIndex: r,
        seed: runSeed,
        chunksFetched: stats(chunks),
        bytesTransferred: stats(bytes),
        requestBytes: stats(reqBytes),
        responseBytes: stats(respBytes),
        latencyMs: stats(latencies),
      });
    }

    const medianBytesAcrossRuns = stats(runResults.map((x) => x.bytesTransferred.median));
    const p95BytesAcrossRuns = stats(runResults.map((x) => x.bytesTransferred.p95));
    const meanBytesAcrossRuns = stats(runResults.map((x) => x.bytesTransferred.mean));
    const medianLatencyAcrossRuns = stats(runResults.map((x) => x.latencyMs.median));
    const p95LatencyAcrossRuns = stats(runResults.map((x) => x.latencyMs.p95));

    const anonymity = anonymityFor(cfg, activeChunks64.length, ctx.tiles.size);

    modesOut[cfg.label] = {
      ...cfg,
      ...anonymity,
      runs: runResults,
      aggregate: {
        runMedianBytes: {
          min: medianBytesAcrossRuns.min,
          median: medianBytesAcrossRuns.median,
          max: medianBytesAcrossRuns.max,
        },
        runP95Bytes: {
          min: p95BytesAcrossRuns.min,
          median: p95BytesAcrossRuns.median,
          max: p95BytesAcrossRuns.max,
        },
        runMeanBytes: {
          min: meanBytesAcrossRuns.min,
          median: meanBytesAcrossRuns.median,
          max: meanBytesAcrossRuns.max,
        },
        runMedianLatencyMs: {
          min: medianLatencyAcrossRuns.min,
          median: medianLatencyAcrossRuns.median,
          max: medianLatencyAcrossRuns.max,
        },
        runP95LatencyMs: {
          min: p95LatencyAcrossRuns.min,
          median: p95LatencyAcrossRuns.median,
          max: p95LatencyAcrossRuns.max,
        },
        pooledBytes: stats(allBytes),
        pooledLatencyMs: stats(allLatencies),
      },
    };

    const r0 = runResults[0];
    console.log(`\n[${cfg.label}]`);
    console.log(`  chunksFetched: min=${r0.chunksFetched.min} median=${r0.chunksFetched.median} max=${r0.chunksFetched.max}`);
    if (opts.runs > 1) {
      console.log(`  bytesTransferred (${opts.runs} runs median): min=${medianBytesAcrossRuns.min} median=${medianBytesAcrossRuns.median} max=${medianBytesAcrossRuns.max}`);
      console.log(`  bytesTransferred (${opts.runs} runs p95): min=${p95BytesAcrossRuns.min} median=${p95BytesAcrossRuns.median} max=${p95BytesAcrossRuns.max}`);
      console.log(`  latencyMs (${opts.runs} runs median): min=${medianLatencyAcrossRuns.min.toFixed(3)} median=${medianLatencyAcrossRuns.median.toFixed(3)} max=${medianLatencyAcrossRuns.max.toFixed(3)}`);
    } else {
      console.log(`  bytesTransferred: min=${r0.bytesTransferred.min} median=${r0.bytesTransferred.median} p95=${r0.bytesTransferred.p95} max=${r0.bytesTransferred.max} mean=${r0.bytesTransferred.mean.toFixed(1)}`);
      console.log(`  requestBytes: ${r0.requestBytes.median} (median), responseBytes: ${r0.responseBytes.median} (median)`);
      console.log(`  latencyMs: min=${r0.latencyMs.min.toFixed(3)} median=${r0.latencyMs.median.toFixed(3)} p95=${r0.latencyMs.p95.toFixed(3)} max=${r0.latencyMs.max.toFixed(3)} mean=${r0.latencyMs.mean.toFixed(3)}`);
    }
  }

  // Also verify chunk-size comparison (32x32 vs 64x64 vs 128x128) in chunk mode
  console.log('\nChunk size comparison (single-chunk vs multi-chunk):');
  const chunkSizeComparison = [];
  for (const chunkBits of [5, 6, 7]) {
    const side = 1 << chunkBits;
    const src = createTileSource({ mode: 'chunk', chunkBits, server });
    await src.fetchWindow(windows[0].tx0, windows[0].ty0);
    const bytes = [];
    const latencies = [];
    let crossingWindows = 0;
    for (const w of windows) {
      const res = await src.fetchWindow(w.tx0, w.ty0);
      bytes.push(res.meta.bytesTransferred);
      latencies.push(res.meta.durationMs);
      if (res.meta.chunksFetched > 1) crossingWindows++;
    }
    const b = stats(bytes);
    const l = stats(latencies);
    const activeChunks = server.activeChunkKeys(chunkBits).length;
    chunkSizeComparison.push({
      chunkBits,
      side,
      tilesPerChunk: side * side,
      activeChunks,
      crossingWindows,
      bytesTransferred: b,
      latencyMs: l,
    });
    console.log(`  ${side}x${side} (${side * side} tiles/chunk, active=${activeChunks}, crossing=${crossingWindows}): medianBytes=${b.median}, p95Bytes=${b.p95}, medianMs=${l.median.toFixed(3)}, p95Ms=${l.p95.toFixed(3)}`);
  }

  if (opts.jsonPath) {
    const out = {
      generatedAt: new Date().toISOString(),
      command,
      seed: opts.seed,
      prng: opts.seed !== null ? 'mulberry32' : 'crypto.randomInt',
      runs: opts.runs,
      window: {
        windowTiles: G.WINDOW_TILES,
        windowCells: G.WINDOW_CELLS,
        nWindowTiles: G.N_WINDOW_TILES,
        tileCells: G.TILE_CELLS,
      },
      dataset: {
        riauTiles: ctx.tiles.size,
        tilesBinBytes,
        loadContextMs: loadMs,
        activeChunks64: activeChunks64.length,
        totalChunks64: 4096,
        validCorpusWindows: windows.length,
        nonEmptyChunk64Windows,
        crossingBoundary64Windows,
      },
      modes: modesOut,
      chunkSizeComparison,
    };
    const absOut = path.resolve(process.cwd(), opts.jsonPath);
    mkdirSync(path.dirname(absOut), { recursive: true });
    writeFileSync(absOut, `${JSON.stringify(out, null, 2)}\n`, 'utf8');
    console.log(`\nWrote JSON results to ${absOut}`);
  }

  await closeHash();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
