// Spatial no-loss proof (see prototype/zk/SPEC.md).
// Statement (v2 profile): the polygon committed in C (at most 16 fixed point vertices) lies in a 32x32 cell
// window of 4x4 = 16 tiles whose words are members of the tile tree with public root R, and no window
// cell whose centre is inside the polygon has its loss bit set.
//
// Conventions (must match packages/zk/src/grid.js):
//   fixed point = round(deg * 1e6) + 2^31; grid origin lon 100.0, lat -1.2; cell = 250 fixed units;
//   cell centre = origin + cell*250 + 125; tile = 8x8 cells; word bit (cy%8)*8 + (cx%8) = loss;
//   window tile j = ty_local*4 + tx_local; Morton key = interleave(tx even bits, ty odd bits), 24 bits;
//   leaf = Poseidon2([key, word]); node = Poseidon2([left, right]); bit i of key (LSB first) = 1
//   means the running node is the right child at level i.
// Point in polygon: exact integer crossing number (no division). A cell centre exactly on an
// edge or vertex counts as INSIDE (conservative: such a cell must also be loss free).
mod poseidon;
mod merkle;
mod geometry;

use geometry::{CELL, WINDOW_CELLS, ORIGIN_LON_FP, ORIGIN_LAT_FP, WINDOW_FP};

global MAX_V: u32 = 16;

// Public coarse area classes (v2). The exact number of covered cell centres is private. The circuit proves
// CLASS_LO[class-1] <= count < CLASS_HI[class-1] and publishes only `area_class` in 1..4 (2 bits).
// Bounds are the quartiles (rounded to multiples of 8) of the covered cell counts of the 559 of 1,500 random plots
// that fit the window, see eval/zk/out/v2-cell-distribution.json.
pub global CLASS_BOUNDS: [u32; 5] = [1, 80, 176, 312, 1025];

pub fn commitment(vx: [Field; 16], vy: [Field; 16], n: Field, salt: Field) -> Field {
    let mut inp: [Field; 34] = [0; 34];
    for k in 0..16 {
        inp[2 * k] = vx[k];
        inp[2 * k + 1] = vy[k];
    }
    inp[32] = n;
    inp[33] = salt;
    poseidon::hash(inp)
}

/// Assert `count` lies in the half open interval of `area_class` (1..4).
pub fn assert_class(area_class: Field, count: u32) {
    area_class.assert_max_bit_size::<3>();
    let c = area_class as u32;
    assert(c >= 1);
    assert(c <= 4);
    let mut lo: u32 = 0;
    let mut hi: u32 = 0;
    for i in 0..4 {
        if (i + 1) as u32 == c {
            lo = CLASS_BOUNDS[i];
            hi = CLASS_BOUNDS[i + 1];
        }
    }
    assert(count >= lo);
    assert(count < hi);
}

pub fn verify(
    c: Field,
    r: Field,
    epoch: Field,
    area_class: Field,
    binding: Field,
    vx: [Field; 16],
    vy: [Field; 16],
    n: Field,
    salt: Field,
    tx0: Field,
    ty0: Field,
    words: [Field; 16],
    paths: [[Field; 24]; 16],
) {
    epoch.assert_max_bit_size::<32>();
    binding.assert_max_bit_size::<253>();
    // soundness: a polygon covering no cell centre proves nothing. The circuit counts the window cell centres
    // inside the polygon and requires the count to lie in the public area class (class lower bound >= 1).
    // commitment binds the vertices (zero padded), the count and the salt
    assert_eq(commitment(vx, vy, n, salt), c);
    n.assert_max_bit_size::<5>();
    let n_u = n as u32;
    assert(n_u >= 3);
    assert(n_u <= MAX_V);

    // window origin: tx0, ty0 < 4093 so tx0+3, ty0+3 fit the 12 bit key space
    tx0.assert_max_bit_size::<12>();
    ty0.assert_max_bit_size::<12>();
    assert((tx0 as u32) < 4093);
    assert((ty0 as u32) < 4093);
    let wx0 = ORIGIN_LON_FP + tx0 * 8 * CELL;
    let wy0 = ORIGIN_LAT_FP + ty0 * 8 * CELL;

    // vertices relative to the window origin; all must lie inside the window; padding must be zero
    let mut ax: [u32; 16] = [0; 16];
    let mut ay: [u32; 16] = [0; 16];
    for k in 0..16 {
        if (k as u32) < n_u {
            let rx = vx[k] - wx0;
            let ry = vy[k] - wy0;
            rx.assert_max_bit_size::<13>();
            ry.assert_max_bit_size::<13>();
            ax[k] = rx as u32;
            ay[k] = ry as u32;
            assert(ax[k] < WINDOW_FP);
            assert(ay[k] < WINDOW_FP);
        } else {
            assert_eq(vx[k], 0);
            assert_eq(vy[k], 0);
        }
    }

    // soundness: a zero area polygon (all vertices collinear, or net signed area cancelling) is not
    // a plot. Twice the signed area (shoelace) must be non zero; |area2| < 2^27 so no wrap in Field.
    let mut area2: Field = 0;
    for k in 0..16 {
        if (k as u32) < n_u {
            let nxt = if (k as u32) + 1 == n_u { 0 } else { k + 1 };
            area2 += (ax[k] as Field) * (ay[nxt] as Field) - (ax[nxt] as Field) * (ay[k] as Field);
        }
    }
    assert(area2 != 0);
    geometry::assert_simple(ax, ay, n_u);

    // tile words: 64 bits each, membership under R
    let mut bits: [[bool; 64]; 16] = [[false; 64]; 16];
    for t in 0..16 {
        bits[t] = words[t].to_le_bits::<64>();
        let key = merkle::morton_key(tx0 + (t % 4) as Field, ty0 + (t / 4) as Field);
        merkle::assert_member(r, key, words[t], paths[t]);
    }

    // inside test for every window cell, then loss must be 0 wherever inside
    let inside = geometry::inside_map(ax, ay, n_u);
    let mut count: u32 = 0;
    for j in 0..WINDOW_CELLS {
        for i in 0..WINDOW_CELLS {
            let t = (j / 8) * 4 + (i / 8);
            let b = (j % 8) * 8 + (i % 8);
            assert(!(inside[j][i] & bits[t][b]));
            if inside[j][i] {
                count += 1;
            }
        }
    }
    assert_class(area_class, count);
}

fn main(
    c: pub Field,
    r: pub Field,
    epoch: pub Field,
    area_class: pub Field,
    binding: pub Field,
    vertices_x: [Field; 16],
    vertices_y: [Field; 16],
    n: Field,
    salt: Field,
    tx0: Field,
    ty0: Field,
    words: [Field; 16],
    paths: [[Field; 24]; 16],
) {
    verify(c, r, epoch, area_class, binding, vertices_x, vertices_y, n, salt, tx0, ty0, words, paths);
}

mod tests;
