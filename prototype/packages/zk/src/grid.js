// Grid, fixed point and tile conventions (see prototype/zk/SPEC.md).
//
// Fixed point: fp(deg) = round(deg * 1e6) + FP_OFFSET, FP_OFFSET = 2^31, so every
// Indonesian coordinate (lon 94..142, lat -12..7) is a positive integer below 2^32.
// Grid: Hansen 1/4000 degree cells (about 27.8 m at the equator, called "30 m"):
// CELL_FP = 250 fixed units. The grid origin is the SW corner of the Riau bbox
// (lon 100.0, lat -1.2). Cell (cx, cy) spans [ORIGIN + cx*250, ORIGIN + (cx+1)*250).
// Cell centre = ORIGIN + cx*250 + 125 (integer, so the circuit uses exact arithmetic).
// Tile = 8x8 cells, tile (tx, ty) = (cx >> 3, cy >> 3). Word bit (ty_local*8 + tx_local) = loss.
// Morton key interleaves tx (even bits) and ty (odd bits), 12 bits each, key < 2^24.

export const FP_SCALE = 1_000_000;
export const FP_OFFSET = 2 ** 31;
export const CELL_FP = 250;
export const HALF_CELL_FP = 125;
export const ORIGIN_LON_FP = 100_000_000 + FP_OFFSET;
export const ORIGIN_LAT_FP = -1_200_000 + FP_OFFSET;
export const TILE_CELLS = 8;
export const TREE_DEPTH = 24;
export const KEY_BITS = 24;
export const MAX_VERTICES = 16;
export const WINDOW_TILES = 4; // 4x4 tiles = 32x32 cells (v2; v1 was 2x2 and 8 vertices)
export const WINDOW_CELLS = WINDOW_TILES * TILE_CELLS;
export const WINDOW_FP = WINDOW_CELLS * CELL_FP; // 8000
export const N_WINDOW_TILES = WINDOW_TILES * WINDOW_TILES;

export const toFp = (deg) => Math.round(deg * FP_SCALE) + FP_OFFSET;
export const fromFp = (fp) => (fp - FP_OFFSET) / FP_SCALE;

export const cellOfFpX = (fx) => Math.floor((fx - ORIGIN_LON_FP) / CELL_FP);
export const cellOfFpY = (fy) => Math.floor((fy - ORIGIN_LAT_FP) / CELL_FP);
export const centreFpX = (cx) => ORIGIN_LON_FP + cx * CELL_FP + HALF_CELL_FP;
export const centreFpY = (cy) => ORIGIN_LAT_FP + cy * CELL_FP + HALF_CELL_FP;

function spread12(v) {
  let r = 0;
  for (let i = 0; i < 12; i++) r |= ((v >> i) & 1) << (2 * i);
  return r;
}

/** Morton (z-order) key of tile (tx, ty); tx, ty in [0, 4096). */
export function morton(tx, ty) {
  if (!Number.isInteger(tx) || !Number.isInteger(ty) || tx < 0 || ty < 0 || tx >= 4096 || ty >= 4096) {
    throw new RangeError(`tile (${tx}, ${ty}) outside the 4096x4096 key space`);
  }
  return spread12(tx) | (spread12(ty) << 1);
}

export function unmorton(key) {
  let tx = 0, ty = 0;
  for (let i = 0; i < 12; i++) {
    tx |= ((key >> (2 * i)) & 1) << i;
    ty |= ((key >> (2 * i + 1)) & 1) << i;
  }
  return { tx, ty };
}

export const bitIndex = (cx, cy) => (cy & 7) * 8 + (cx & 7);

// Public coarse area classes (v2). The exact covered cell count is private; the circuit proves it lies in the
// half open interval [AREA_CLASS_BOUNDS[k], AREA_CLASS_BOUNDS[k+1]) of the public class k in 0..3 (2 bits leaked).
// Must equal CLASS_BOUNDS in zk/spatial_noloss/src/main.nr.
export const AREA_CLASS_BOUNDS = [1, 80, 176, 312, 1025];
export const AREA_CLASS_NONE = 7; // an out of range class the circuit always rejects, used for counts no class contains
/** Area class (0..3) of an exact covered cell count, or null if no class contains it (count 0 or above 1024). */
export function areaClassOf(count) {
  for (let k = 0; k < 4; k++) if (count >= AREA_CLASS_BOUNDS[k] && count < AREA_CLASS_BOUNDS[k + 1]) return k;
  return null;
}
