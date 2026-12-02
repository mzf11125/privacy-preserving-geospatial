import { openSync, readSync, closeSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 16: 8, 17: 8, 18: 8 };

function readInt(buf, off, type, le) {
  switch (type) {
    case 1: return buf.readUInt8(off);
    case 3: return le ? buf.readUInt16LE(off) : buf.readUInt16BE(off);
    case 4: return le ? buf.readUInt32LE(off) : buf.readUInt32BE(off);
    case 6: return buf.readInt8(off);
    case 8: return le ? buf.readInt16LE(off) : buf.readInt16BE(off);
    case 9: return le ? buf.readInt32LE(off) : buf.readInt32BE(off);
    case 11: return le ? buf.readFloatLE(off) : buf.readFloatBE(off);
    case 12: return le ? buf.readDoubleLE(off) : buf.readDoubleBE(off);
    case 16: case 18: return Number(le ? buf.readBigUInt64LE(off) : buf.readBigUInt64BE(off));
    case 17: return Number(le ? buf.readBigInt64LE(off) : buf.readBigInt64BE(off));
    default: return 0;
  }
}

/** Decode TIFF LZW (MSB-first, variable bit width 9..12, Clear=256, EOI=257, early-change=1). */
export function lzwDecode(buf) {
  const out = [];
  let bitPos = 0;
  const totalBits = buf.length * 8;
  const readCode = (w) => {
    if (bitPos + w > totalBits) return 257;
    const bi = bitPos >> 3;
    const sh = bitPos & 7;
    const v = (buf[bi] << 16) | ((buf[bi + 1] || 0) << 8) | (buf[bi + 2] || 0);
    bitPos += w;
    return (v >> (24 - sh - w)) & ((1 << w) - 1);
  };
  let table = Array.from({ length: 256 }, (_, i) => [i]);
  table.push([], []);
  let width = 9;
  let prev = null;
  while (true) {
    const code = readCode(width);
    if (code === 257) break;
    if (code === 256) {
      table = Array.from({ length: 256 }, (_, i) => [i]);
      table.push([], []);
      width = 9;
      prev = null;
      continue;
    }
    let entry;
    if (code < table.length) entry = table[code];
    else if (code === table.length && prev) entry = [...prev, prev[0]];
    else throw new Error(`Invalid TIFF LZW code ${code}`);
    for (let i = 0; i < entry.length; i++) out.push(entry[i]);
    if (prev) {
      table.push([...prev, entry[0]]);
      const n = table.length;
      if (n === 511) width = 10;
      else if (n === 1023) width = 11;
      else if (n === 2047) width = 12;
    }
    prev = entry;
  }
  return Buffer.from(out);
}

function uncompressBlock(raw, compression) {
  if (compression === 1) return raw;
  if (compression === 5) return lzwDecode(raw);
  if (compression === 8 || compression === 32946) return inflateSync(raw);
  throw new Error(`Unsupported TIFF compression: ${compression}`);
}

function decodeSamples(buf, rowWidth, rowCount, bitsPerSample, sampleFormat, predictor, le) {
  const bytesPerSample = bitsPerSample >> 3;
  const total = rowWidth * rowCount;
  const Typed = bitsPerSample === 8
    ? (sampleFormat === 2 ? Int8Array : Uint8Array)
    : bitsPerSample === 16
      ? (sampleFormat === 2 ? Int16Array : Uint16Array)
      : bitsPerSample === 32
        ? (sampleFormat === 2 ? Int32Array : Uint32Array)
        : null;
  if (!Typed) throw new Error(`Unsupported BitsPerSample=${bitsPerSample} SampleFormat=${sampleFormat}`);
  const out = new Typed(total);
  const avail = Math.min(total, Math.floor(buf.length / bytesPerSample));
  if (bytesPerSample === 1) {
    for (let i = 0; i < avail; i++) out[i] = sampleFormat === 2 ? buf.readInt8(i) : buf.readUInt8(i);
  } else if (bytesPerSample === 2) {
    for (let i = 0; i < avail; i++) out[i] = sampleFormat === 2 ? (le ? buf.readInt16LE(i * 2) : buf.readInt16BE(i * 2)) : (le ? buf.readUInt16LE(i * 2) : buf.readUInt16BE(i * 2));
  } else {
    for (let i = 0; i < avail; i++) out[i] = sampleFormat === 2 ? (le ? buf.readInt32LE(i * 4) : buf.readInt32BE(i * 4)) : (le ? buf.readUInt32LE(i * 4) : buf.readUInt32BE(i * 4));
  }
  if (predictor === 2) {
    for (let r = 0; r < rowCount; r++) {
      const base = r * rowWidth;
      for (let c = 1; c < rowWidth; c++) out[base + c] = out[base + c] + out[base + c - 1];
    }
  }
  return out;
}

/**
 * Open a GeoTIFF (classic TIFF or BigTIFF) for windowed reading without loading the raster into memory.
 * Only the IFD metadata is read on open; individual tiles/strips are read on demand with a bounded LRU cache.
 */
export function openGeoTiff(filePath, { maxCachedBlocks = 32 } = {}) {
  const fd = openSync(filePath, 'r');
  try {
    const hdr = Buffer.alloc(16);
    readSync(fd, hdr, 0, 16, 0);
    const sig = hdr.toString('ascii', 0, 2);
    if (sig !== 'II' && sig !== 'MM') throw new Error(`Not a TIFF file: ${filePath}`);
    const le = sig === 'II';
    const ver = le ? hdr.readUInt16LE(2) : hdr.readUInt16BE(2);
    if (ver !== 42 && ver !== 43) throw new Error(`Unsupported TIFF version ${ver} in ${filePath}`);
    const big = ver === 43;
    const ifdOff = big ? Number(le ? hdr.readBigUInt64LE(8) : hdr.readBigUInt64BE(8)) : (le ? hdr.readUInt32LE(4) : hdr.readUInt32BE(4));
    const cntBuf = Buffer.alloc(big ? 8 : 2);
    readSync(fd, cntBuf, 0, cntBuf.length, ifdOff);
    const n = big ? Number(le ? cntBuf.readBigUInt64LE(0) : cntBuf.readBigUInt64BE(0)) : (le ? cntBuf.readUInt16LE(0) : cntBuf.readUInt16BE(0));
    const esz = big ? 20 : 12;
    const entries = Buffer.alloc(n * esz);
    readSync(fd, entries, 0, entries.length, ifdOff + cntBuf.length);

    const tags = {};
    for (let i = 0; i < n; i++) {
      const o = i * esz;
      const tag = le ? entries.readUInt16LE(o) : entries.readUInt16BE(o);
      const typ = le ? entries.readUInt16LE(o + 2) : entries.readUInt16BE(o + 2);
      const cnt = big ? Number(le ? entries.readBigUInt64LE(o + 4) : entries.readBigUInt64BE(o + 4)) : (le ? entries.readUInt32LE(o + 4) : entries.readUInt32BE(o + 4));
      const tsz = TYPE_SIZE[typ] || 1;
      const sz = tsz * cnt;
      let raw;
      if (sz <= (big ? 8 : 4)) {
        raw = entries.subarray(o + (big ? 12 : 8), o + (big ? 12 : 8) + sz);
      } else {
        const off = big ? Number(le ? entries.readBigUInt64LE(o + 12) : entries.readBigUInt64BE(o + 12)) : (le ? entries.readUInt32LE(o + 8) : entries.readUInt32BE(o + 8));
        raw = Buffer.alloc(sz);
        readSync(fd, raw, 0, sz, off);
      }
      if (typ === 2) {
        tags[tag] = raw.toString('ascii').replace(/\0+$/, '');
      } else if (cnt === 1) {
        tags[tag] = readInt(raw, 0, typ, le);
      } else {
        const arr = [];
        for (let j = 0; j < cnt; j++) arr.push(readInt(raw, j * tsz, typ, le));
        tags[tag] = arr;
      }
    }

    const width = tags[256];
    const height = tags[257];
    const bitsPerSample = Array.isArray(tags[258]) ? tags[258][0] : (tags[258] ?? 8);
    const compression = tags[259] ?? 1;
    const predictor = tags[317] ?? 1;
    const sampleFormat = Array.isArray(tags[339]) ? tags[339][0] : (tags[339] ?? 1);
    const scale = tags[33550];
    const tie = tags[33922];
    if (!scale || !tie || scale.length < 2 || tie.length < 5) {
      throw new Error(`Missing ModelPixelScaleTag or ModelTiepointTag in ${filePath}`);
    }
    const scaleX = scale[0];
    const scaleY = scale[1];
    const originX = tie[3] - tie[0] * scaleX;
    const originY = tie[4] + tie[1] * scaleY;
    const nodata = tags[42113] !== undefined ? Number(tags[42113]) : null;
    const bbox = [originX, originY - height * scaleY, originX + width * scaleX, originY];

    const toArr = (v) => (Array.isArray(v) ? v : [v]);
    const isTiled = Boolean(tags[322] && tags[323] && tags[324] && tags[325]);
    const blockW = isTiled ? tags[322] : width;
    const blockH = isTiled ? tags[323] : (tags[278] ?? height);
    const offsets = toArr(isTiled ? tags[324] : tags[273]);
    const counts = toArr(isTiled ? tags[325] : tags[279]);
    const blocksAcross = isTiled ? Math.ceil(width / blockW) : 1;

    const cache = new Map();
    let lastIdx = -1;
    let lastBlock = null;
    function getBlock(idx) {
      if (idx === lastIdx) return lastBlock; // fast path for scanning pixels row by row
      lastIdx = idx;
      lastBlock = getBlockSlow(idx);
      return lastBlock;
    }
    function getBlockSlow(idx) {
      if (cache.has(idx)) {
        const v = cache.get(idx);
        cache.delete(idx);
        cache.set(idx, v);
        return v;
      }
      const f = openSync(filePath, 'r');
      try {
        const len = counts[idx];
        const cbuf = Buffer.alloc(len);
        readSync(f, cbuf, 0, len, offsets[idx]);
        const raw = uncompressBlock(cbuf, compression);
        const rowsInBlock = isTiled ? blockH : Math.min(blockH, height - idx * blockH);
        const decoded = decodeSamples(raw, blockW, rowsInBlock, bitsPerSample, sampleFormat, predictor, le);
        if (maxCachedBlocks > 0) {
          if (cache.size >= maxCachedBlocks) cache.delete(cache.keys().next().value);
          cache.set(idx, decoded);
        }
        return decoded;
      } finally {
        closeSync(f);
      }
    }

    function readPixel(col, row) {
      if (col < 0 || col >= width || row < 0 || row >= height) return null;
      const bx = Math.floor(col / blockW);
      const by = Math.floor(row / blockH);
      const idx = by * blocksAcross + bx;
      const block = getBlock(idx);
      return block[(row - by * blockH) * blockW + (col - bx * blockW)];
    }

    /** Return pixel window { col0, row0, cols, rows, data } covering [minLng, minLat, maxLng, maxLat]. */
    function readWindow([minLng, minLat, maxLng, maxLat]) {
      const col0 = Math.max(0, Math.floor((minLng - originX) / scaleX));
      const col1 = Math.min(width - 1, Math.floor((maxLng - originX) / scaleX));
      const row0 = Math.max(0, Math.floor((originY - maxLat) / scaleY));
      const row1 = Math.min(height - 1, Math.floor((originY - minLat) / scaleY));
      if (col1 < col0 || row1 < row0) return null;
      const cols = col1 - col0 + 1;
      const rows = row1 - row0 + 1;
      const data = new Int32Array(cols * rows);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          data[r * cols + c] = readPixel(col0 + c, row0 + r);
        }
      }
      return { col0, row0, cols, rows, originX, originY, scaleX, scaleY, data };
    }

    return { filePath, width, height, bbox, originX, originY, scaleX, scaleY, nodata, readWindow, readPixel };
  } finally {
    closeSync(fd);
  }
}
