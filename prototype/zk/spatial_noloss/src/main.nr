// Spatial no-loss proof (see prototype/zk/SPEC.md).
// Statement: the polygon committed in C (at most 8 fixed point vertices) lies in a 16x16 cell
// window of 4 tiles whose words are members of the tile tree with public root R, and no window
// cell whose centre is inside the polygon has its loss bit set.
//
// Conventions (must match packages/zk/src/grid.js):
//   fixed point = round(deg * 1e6) + 2^31; grid origin lon 100.0, lat -1.2; cell = 250 fixed units;
//   cell centre = origin + cell*250 + 125; tile = 8x8 cells; word bit (cy%8)*8 + (cx%8) = loss;
//   window tile j = ty_local*2 + tx_local; Morton key = interleave(tx even bits, ty odd bits), 24 bits;
//   leaf = Poseidon2([key, word]); node = Poseidon2([left, right]); bit i of key (LSB first) = 1
//   means the running node is the right child at level i.
// Point in polygon: exact integer crossing number (no division). A cell centre exactly on an
// edge or vertex counts as INSIDE (conservative: such a cell must also be loss free).
mod poseidon;
mod merkle;
mod geometry;

use geometry::{CELL, WINDOW_CELLS, ORIGIN_LON_FP, ORIGIN_LAT_FP, WINDOW_FP};

global MAX_V: u32 = 8;

pub fn commitment(vx: [Field; 8], vy: [Field; 8], n: Field, salt: Field) -> Field {
    let mut inp: [Field; 18] = [0; 18];
    for k in 0..8 {
        inp[2 * k] = vx[k];
        inp[2 * k + 1] = vy[k];
    }
    inp[16] = n;
    inp[17] = salt;
    poseidon::hash(inp)
}

pub fn verify(
    c: Field,
    r: Field,
    epoch: Field,
    n_cells: Field,
    binding: Field,
    vx: [Field; 8],
    vy: [Field; 8],
    n: Field,
    salt: Field,
    tx0: Field,
    ty0: Field,
    words: [Field; 4],
    paths: [[Field; 24]; 4],
) {
    epoch.assert_max_bit_size::<32>();
    binding.assert_max_bit_size::<253>();
    // soundness: a polygon covering no cell centre proves nothing. The prover must state how many
    // window cell centres are inside (>= 1) and the circuit counts them.
    n_cells.assert_max_bit_size::<9>();
    assert((n_cells as u32) >= 1);
    // commitment binds the vertices (zero padded), the count and the salt
    assert_eq(commitment(vx, vy, n, salt), c);
    n.assert_max_bit_size::<4>();
    let n_u = n as u32;
    assert(n_u >= 3);
    assert(n_u <= MAX_V);

    // window origin: tx0, ty0 < 4095 so tx0+1, ty0+1 fit the 12 bit key space
    tx0.assert_max_bit_size::<12>();
    ty0.assert_max_bit_size::<12>();
    assert((tx0 as u32) < 4095);
    assert((ty0 as u32) < 4095);
    let wx0 = ORIGIN_LON_FP + tx0 * 8 * CELL;
    let wy0 = ORIGIN_LAT_FP + ty0 * 8 * CELL;

    // vertices relative to the window origin; all must lie inside the window; padding must be zero
    let mut ax: [u32; 8] = [0; 8];
    let mut ay: [u32; 8] = [0; 8];
    for k in 0..8 {
        if (k as u32) < n_u {
            let rx = vx[k] - wx0;
            let ry = vy[k] - wy0;
            rx.assert_max_bit_size::<12>();
            ry.assert_max_bit_size::<12>();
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
    // a plot. Twice the signed area (shoelace) must be non zero; |area2| < 2^26 so no wrap in Field.
    let mut area2: Field = 0;
    for k in 0..8 {
        if (k as u32) < n_u {
            let nxt = if (k as u32) + 1 == n_u { 0 } else { k + 1 };
            area2 += (ax[k] as Field) * (ay[nxt] as Field) - (ax[nxt] as Field) * (ay[k] as Field);
        }
    }
    assert(area2 != 0);
    geometry::assert_simple(ax, ay, n_u);

    // tile words: 64 bits each, membership under R
    let mut bits: [[bool; 64]; 4] = [[false; 64]; 4];
    for t in 0..4 {
        bits[t] = words[t].to_le_bits::<64>();
        let key = merkle::morton_key(tx0 + (t % 2) as Field, ty0 + (t / 2) as Field);
        merkle::assert_member(r, key, words[t], paths[t]);
    }

    // inside test for every window cell, then loss must be 0 wherever inside
    let inside = geometry::inside_map(ax, ay, n_u);
    let mut count: u32 = 0;
    for j in 0..WINDOW_CELLS {
        for i in 0..WINDOW_CELLS {
            let t = (j / 8) * 2 + (i / 8);
            let b = (j % 8) * 8 + (i % 8);
            assert(!(inside[j][i] & bits[t][b]));
            if inside[j][i] {
                count += 1;
            }
        }
    }
    assert_eq(count as Field, n_cells);
}

fn main(
    c: pub Field,
    r: pub Field,
    epoch: pub Field,
    n_cells: pub Field,
    binding: pub Field,
    vertices_x: [Field; 8],
    vertices_y: [Field; 8],
    n: Field,
    salt: Field,
    tx0: Field,
    ty0: Field,
    words: [Field; 4],
    paths: [[Field; 24]; 4],
) {
    verify(c, r, epoch, n_cells, binding, vertices_x, vertices_y, n, salt, tx0, ty0, words, paths);
}

mod tests;
