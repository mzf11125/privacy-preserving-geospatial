import { readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { aggregateAgeSamples, DEFAULT_AGE_DATASET, ellipsoidScale, polygonsOf } from '@geotrace/core';
import { openGeoTiff } from './geotiff.js';

export const DEFAULT_AGE_TILES_DIR = '/home/zidan/Documents/Github/_raw-data/downloads/descals-yop/riau_tiles';

const TURF_R = 6371008.8;
const DEG2RAD = Math.PI / 180;

function bboxOf(geom) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const poly of polygonsOf(geom) ?? []) {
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

function pointInRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function pointInPolys(x, y, polys) {
  for (const poly of polys) {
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

/**
 * Load a directory of GeoTIFF planting-year tiles for windowed lookup (no full-tile reads).
 * Returns `{ tileCount, datasetMeta, ageFor(geometry, params) }`.
 */
export function loadAgeTiles(dir = DEFAULT_AGE_TILES_DIR, datasetMeta = DEFAULT_AGE_DATASET) {
  if (!existsSync(dir)) {
    return {
      tileCount: 0,
      datasetMeta,
      ageFor: () => ({ ok: false, why: 'outside_tiles', ageClass: null }),
    };
  }
  const files = readdirSync(dir).filter((f) => f.endsWith('.tif') || f.endsWith('.tiff')).sort();
  const tiles = files.map((f) => openGeoTiff(join(dir, f)));

  /**
   * Sample planting-year pixels inside `geometry` using 4x4 subpixel point-in-polygon weighted by WGS84
   * pixel area, then aggregate via `aggregateAgeSamples`. Fails closed (`ok: false`) if outside tiles,
   * no palm pixels, or mixed ages beyond tolerance.
   */
  function ageFor(geometry, params = {}) {
    const polys = polygonsOf(geometry);
    if (!polys || polys.length === 0 || !polys[0]?.[0]) {
      return { ok: false, why: 'no_geometry', ageClass: null };
    }
    const bb = bboxOf(geometry);
    const hits = tiles.filter((t) => boxesOverlap(bb, t.bbox));
    if (hits.length === 0) {
      return { ok: false, why: 'outside_tiles', ageClass: null };
    }

    const samples = [];
    const seenSubpixels = new Set();
    let coveredAreaHa = 0;
    const SUB = 4;
    const frac = 1 / (SUB * SUB);

    for (const tile of hits) {
      const winBox = [
        Math.max(bb[0], tile.bbox[0]),
        Math.max(bb[1], tile.bbox[1]),
        Math.min(bb[2], tile.bbox[2]),
        Math.min(bb[3], tile.bbox[3]),
      ];
      if (winBox[0] >= winBox[2] || winBox[1] >= winBox[3]) continue;
      const win = tile.readWindow(winBox);
      if (!win) continue;

      const { col0, row0, cols, rows, originX, originY, scaleX, scaleY, data } = win;
      for (let r = 0; r < rows; r++) {
        const yTop = originY - (row0 + r) * scaleY;
        const pArea = pixelAreaHa(yTop - scaleY * 0.5, scaleX, scaleY) * frac;
        for (let c = 0; c < cols; c++) {
          const xLeft = originX + (col0 + c) * scaleX;
          const rawVal = data[r * cols + c];
          const val = tile.nodata !== null && rawVal === tile.nodata ? 0 : rawVal;
          let insideCount = 0;
          for (let sy = 0; sy < SUB; sy++) {
            const py = yTop - ((sy + 0.5) / SUB) * scaleY;
            for (let sx = 0; sx < SUB; sx++) {
              const px = xLeft + ((sx + 0.5) / SUB) * scaleX;
              if (pointInPolys(px, py, polys)) {
                // Deduplicate subpixels if adjacent tiles overlap slightly
                const key = `${Math.round(px * 1e6)},${Math.round(py * 1e6)}`;
                if (!seenSubpixels.has(key)) {
                  seenSubpixels.add(key);
                  insideCount++;
                }
              }
            }
          }
          if (insideCount > 0) {
            const areaHa = pArea * insideCount;
            coveredAreaHa += areaHa;
            samples.push({ plantingYear: val, areaHa });
          }
        }
      }
    }

    if (coveredAreaHa <= 0) {
      return { ok: false, why: 'outside_tiles', ageClass: null };
    }
    return aggregateAgeSamples(samples, { ...params, ageDataset: datasetMeta });
  }

  return { tileCount: tiles.length, datasetMeta, ageFor };
}
