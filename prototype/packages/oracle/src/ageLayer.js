import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, openSync, readFileSync, readSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  aggregateAgeSamples, checkCoordinates, DEFAULT_AGE_DATASET, effectiveParams, ellipsoidScale, polygonsOf,
} from '@geotrace/core';
import { openGeoTiff } from './geotiff.js';

/** Environment variable that points at the directory holding the 25 extracted Riau tiles. */
export const AGE_TILES_DIR_ENV = 'GEOTRACE_AGE_TILES_DIR';
/** Tile directory taken from the environment. It is null when unset: the age layer is then disabled and every plot is
 *  unrated (fail closed), with a warning at load. There is no hard coded path in the library. */
export const DEFAULT_AGE_TILES_DIR = process.env[AGE_TILES_DIR_ENV] ?? null;
/** Committed manifest with one sha256 per tile. Its own sha256 is pinned in DEFAULT_AGE_DATASET.tilesManifestSha256. */
export const DEFAULT_TILES_MANIFEST_PATH = fileURLToPath(new URL('../../../data/layers/descals-yop-riau-tiles.manifest.json', import.meta.url));

const TURF_R = 6371008.8;
const DEG2RAD = Math.PI / 180;

const sha256Hex = (buf) => createHash('sha256').update(buf).digest('hex');
function sha256File(path) {
  const h = createHash('sha256');
  const fd = openSync(path, 'r');
  try {
    const buf = Buffer.alloc(1 << 20);
    for (let n = readSync(fd, buf, 0, buf.length, null); n > 0; n = readSync(fd, buf, 0, buf.length, null)) h.update(buf.subarray(0, n));
  } finally { closeSync(fd); }
  return h.digest('hex');
}

/** Build a tile manifest (sha256, size, dimensions, georeferencing) for every .tif in `dir`. Used by tests and tools. */
export function buildTileManifest(dir, dataset = 'unnamed') {
  const files = readdirSync(dir).filter((f) => f.endsWith('.tif') || f.endsWith('.tiff')).sort();
  return {
    dataset,
    tiles: files.map((file) => {
      const path = join(dir, file);
      const t = openGeoTiff(path);
      const fd = openSync(path, 'r');
      let bytes;
      try { bytes = fstatSync(fd).size; } finally { closeSync(fd); }
      return { file, sha256: sha256File(path), bytes, width: t.width, height: t.height, originX: t.originX, originY: t.originY, scaleX: t.scaleX, scaleY: t.scaleY };
    }),
  };
}

function bboxOf(polys) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polys) {
    for (const [x, y] of poly[0] ?? []) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  }
  return [x0, y0, x1, y1];
}

const boxesOverlap = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];

/** Flatten polygons into typed arrays once per plot so the sampling loop allocates nothing. */
function flatten(polys) {
  return polys.map((poly) => poly.map((ring) => {
    const xs = new Float64Array(ring.length);
    const ys = new Float64Array(ring.length);
    for (let i = 0; i < ring.length; i++) { xs[i] = ring[i][0]; ys[i] = ring[i][1]; }
    return { xs, ys, n: ring.length };
  }));
}

function pointInRing(x, y, { xs, ys, n }) {
  let inside = false;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const yi = ys[i];
    const yj = ys[j];
    if ((yi > y) !== (yj > y) && x < ((xs[j] - xs[i]) * (y - yi)) / (yj - yi) + xs[i]) inside = !inside;
  }
  return inside;
}

function pointInPolys(x, y, polys) {
  for (let k = 0; k < polys.length; k++) {
    const poly = polys[k];
    if (!poly.length || !pointInRing(x, y, poly[0])) continue;
    let inHole = false;
    for (let h = 1; h < poly.length; h++) {
      if (pointInRing(x, y, poly[h])) { inHole = true; break; }
    }
    if (!inHole) return true;
  }
  return false;
}

/** WGS84 geodesic area (ha) of one rectangular pixel of size (scaleX, scaleY) degrees at latitude latDeg. */
function pixelAreaHa(latDeg, scaleX, scaleY) {
  const latRad = latDeg * DEG2RAD;
  const dx = scaleX * DEG2RAD * TURF_R * Math.cos(latRad);
  const dy = scaleY * DEG2RAD * TURF_R;
  return (dx * dy * ellipsoidScale(latDeg)) / 10000;
}

const fail = (why, extra = {}) => ({ ok: false, why, ageClass: null, ...extra });

/** Verify the tile directory against the manifest. Returns { errors: string[] } (empty when everything matches). */
function verifyTiles(dir, manifestPath, datasetMeta) {
  const errors = [];
  if (!dir) return { errors: ['tiles_dir_not_configured'] };
  if (!existsSync(dir)) return { errors: ['tiles_dir_missing'] };
  let manifest;
  try {
    const raw = readFileSync(manifestPath);
    if (datasetMeta?.tilesManifestSha256 && sha256Hex(raw) !== datasetMeta.tilesManifestSha256) return { errors: ['manifest_hash_mismatch'] };
    manifest = JSON.parse(raw.toString('utf8'));
  } catch {
    return { errors: ['manifest_unreadable'] };
  }
  if (!Array.isArray(manifest?.tiles) || manifest.tiles.length === 0) return { errors: ['manifest_empty'] };
  const onDisk = new Set(readdirSync(dir).filter((f) => f.endsWith('.tif') || f.endsWith('.tiff')));
  for (const t of manifest.tiles) {
    if (!onDisk.has(t.file)) { errors.push(`missing_tile:${t.file}`); continue; }
    onDisk.delete(t.file);
    try {
      if (sha256File(join(dir, t.file)) !== t.sha256) errors.push(`hash_mismatch:${t.file}`);
    } catch { errors.push(`unreadable_tile:${t.file}`); }
  }
  for (const f of onDisk) errors.push(`unlisted_tile:${f}`);
  return { errors, manifest };
}

/**
 * Load a directory of GeoTIFF planting-year tiles for windowed lookup (no full-tile reads).
 * Returns `{ tileCount, datasetMeta, integrity, ageFor(geometry, params) }`.
 *
 * Integrity: every tile must be listed in the manifest with a matching sha256, no unlisted tile may be present, the
 * manifest's own sha256 must equal `datasetMeta.tilesManifestSha256` (when set), and all tiles must share one pixel grid.
 * Any failure makes the layer FAIL CLOSED: tileCount 0 and every plot unrated with `tiles_integrity_failed`.
 * Hashes are checked once at load, a file swapped afterwards is not noticed until the next load.
 * The directory comes from the argument, else the GEOTRACE_AGE_TILES_DIR environment variable.
 */
export function loadAgeTiles(dir = DEFAULT_AGE_TILES_DIR, datasetMeta = DEFAULT_AGE_DATASET, { manifestPath = DEFAULT_TILES_MANIFEST_PATH, log = console.warn } = {}) {
  const { errors, manifest } = verifyTiles(dir, manifestPath, datasetMeta);
  let tiles = [];
  if (!errors.length) {
    try {
      tiles = manifest.tiles.map((t) => ({ ...openGeoTiff(join(dir, t.file)), manifestEntry: t }));
      const ref = tiles[0];
      for (const t of tiles) {
        const m = t.manifestEntry;
        if (t.width !== m.width || t.height !== m.height) errors.push(`dimension_mismatch:${m.file}`);
        if (Math.abs(t.scaleX - ref.scaleX) > 1e-12 || Math.abs(t.scaleY - ref.scaleY) > 1e-12) errors.push(`grid_scale_mismatch:${m.file}`);
        const dx = (t.originX - ref.originX) / ref.scaleX;
        const dy = (t.originY - ref.originY) / ref.scaleY;
        if (Math.abs(dx - Math.round(dx)) > 1e-3 || Math.abs(dy - Math.round(dy)) > 1e-3) errors.push(`grid_offset_mismatch:${m.file}`);
      }
    } catch {
      errors.push('tile_open_failed');
    }
  }
  if (errors.length) {
    log?.(`[ageLayer] tile integrity check FAILED, every plot will be unrated: ${errors.slice(0, 5).join(', ')}${errors.length > 5 ? ` (+${errors.length - 5} more)` : ''}`);
    return {
      tileCount: 0,
      datasetMeta,
      integrity: { ok: false, errors },
      ageFor: () => fail('tiles_integrity_failed'),
    };
  }

  const ref = tiles[0];
  const half = 0.5;

  function lookup(geometry, params) {
    const p = effectiveParams(params);
    const sampling = p.ageSampling;
    const SUB = sampling.subpixels;
    const frac = 1 / (SUB * SUB);

    // 1. validate every coordinate before any raster work
    const badCoords = checkCoordinates(geometry, { maxVertices: sampling.maxVertices });
    if (badCoords) return fail('invalid_geometry', { detail: badCoords });
    const polys = polygonsOf(geometry);
    if (!polys || polys.length === 0 || !polys[0]?.[0]) return fail('no_geometry');
    const bb = bboxOf(polys);
    const hits = tiles.filter((t) => boxesOverlap(bb, t.bbox));
    if (hits.length === 0) return fail('outside_tiles');

    // 2. caps, checked before any pixel is read. Above a cap the plot is refused at once (`too_large`).
    const c0 = Math.floor((bb[0] - ref.originX) / ref.scaleX);
    const c1 = Math.floor((bb[2] - ref.originX) / ref.scaleX);
    const r0 = Math.floor((ref.originY - bb[3]) / ref.scaleY);
    const r1 = Math.floor((ref.originY - bb[1]) / ref.scaleY);
    const nCols = c1 - c0 + 1;
    const nRows = r1 - r0 + 1;
    const pixels = nCols * nRows;
    let vertices = 0;
    for (const poly of polys) for (const ring of poly) vertices += ring.length;
    if (!(pixels <= sampling.maxWindowPixels)) return fail('too_large', { detail: 'window_pixels', pixels });
    if (!(pixels * SUB * SUB * vertices <= sampling.maxWork)) return fail('too_large', { detail: 'work', pixels, vertices });

    // 3. one pass over the plot bounding box on the shared grid. Each pixel belongs to exactly one tile (the
    //    tiles overlap by one row or column, the first match wins), so no per-subpixel dedupe set is needed.
    const flat = flatten(polys);
    const samples = [];
    let totalAreaHa = 0;
    let coveredAreaHa = 0;
    for (let r = r0; r <= r1; r++) {
      const yTop = ref.originY - r * ref.scaleY;
      const yc = yTop - ref.scaleY * half;
      const pArea = pixelAreaHa(yc, ref.scaleX, ref.scaleY) * frac;
      for (let c = c0; c <= c1; c++) {
        const xLeft = ref.originX + c * ref.scaleX;
        let insideCount = 0;
        for (let sy = 0; sy < SUB; sy++) {
          const py = yTop - ((sy + half) / SUB) * ref.scaleY;
          for (let sx = 0; sx < SUB; sx++) {
            if (pointInPolys(xLeft + ((sx + half) / SUB) * ref.scaleX, py, flat)) insideCount++;
          }
        }
        if (insideCount === 0) continue;
        const areaHa = pArea * insideCount;
        totalAreaHa += areaHa;
        const xc = xLeft + ref.scaleX * half;
        const tile = hits.find((t) => xc >= t.bbox[0] && xc < t.bbox[2] && yc > t.bbox[1] && yc <= t.bbox[3]);
        if (!tile) continue;
        const raw = tile.readPixel(Math.floor((xc - tile.originX) / tile.scaleX), Math.floor((tile.originY - yc) / tile.scaleY));
        if (raw === null) continue;
        coveredAreaHa += areaHa;
        samples.push({ plantingYear: tile.nodata !== null && raw === tile.nodata ? 0 : raw, areaHa });
      }
    }

    if (totalAreaHa <= 0) return fail('plot_too_small');
    if (coveredAreaHa <= 0) return fail('outside_tiles');
    const coverageShare = coveredAreaHa / totalAreaHa;
    // Partial coverage: a plot that sticks out of the tiles would be rated from its covered part while the cap
    // multiplies the FULL polygon area, so it is refused below `minCoverageShare` (default 0.99).
    if (coverageShare < sampling.minCoverageShare) return fail('partial_coverage', { coverageShare });
    return { ...aggregateAgeSamples(samples, { ...p, ageDataset: datasetMeta }), coverageShare };
  }

  /**
   * Sample planting-year pixels inside `geometry` (4x4 subpixel point-in-polygon, weighted by WGS84 pixel area) and
   * aggregate via `aggregateAgeSamples`. FAIL CLOSED and never throws: hostile or oversize geometry, any internal
   * error, a plot outside or only partly inside the tiles, no palm, mostly non palm, or mixed ages all return
   * `{ ok: false, why }`.
   * The meaning of the raster values 1989 (read as 1989) and 2022 is INFERRED, neither Zenodo nor the ESSD paper
   * documents the pixel encoding. See AGE-REPORT.md.
   */
  function ageFor(geometry, params = {}) {
    try {
      return lookup(geometry, params);
    } catch {
      return fail('age_lookup_error');
    }
  }

  return { tileCount: tiles.length, datasetMeta, integrity: { ok: true, errors: [] }, ageFor };
}
