use crate::{commitment, verify};
use crate::poseidon;
use crate::merkle::{morton_key, leaf_hash};
use crate::geometry::{CELL, ORIGIN_LON_FP, ORIGIN_LAT_FP};


struct Case {
    c: Field, r: Field, epoch: Field, n_cells: Field,
    vx: [Field; 8], vy: [Field; 8], n: Field, salt: Field,
    tx0: Field, ty0: Field, words: [Field; 4], paths: [[Field; 24]; 4],
}

fn run(k: Case) {
    verify(k.c, k.r, k.epoch, k.n_cells, k.vx, k.vy, k.n, k.salt, k.tx0, k.ty0, k.words, k.paths);
}

fn empty_hashes() -> [Field; 25] {
    let mut e: [Field; 25] = [0; 25];
    e[0] = poseidon::hash([0]);
    for i in 0..24 {
        e[i + 1] = poseidon::hash([e[i], e[i]]);
    }
    e
}

/// Sparse tree holding only the four window tiles: returns (root, paths).
fn build_tree(keys: [Field; 4], words: [Field; 4]) -> (Field, [[Field; 24]; 4]) {
    let e = empty_hashes();
    let mut idx: [Field; 4] = keys;
    let mut val: [Field; 4] = [0; 4];
    let mut paths: [[Field; 24]; 4] = [[0; 24]; 4];
    for t in 0..4 {
        val[t] = leaf_hash(keys[t], words[t]);
    }
    let live: [bool; 4] = [true; 4];
    for lvl in 0..24 {
        // siblings
        for t in 0..4 {
            let bit = idx[t].to_le_bits::<24>()[0];
            let sib_idx = if bit { idx[t] - 1 } else { idx[t] + 1 };
            let mut sib = e[lvl];
            for u in 0..4 {
                if live[u] & (idx[u] == sib_idx) {
                    sib = val[u];
                }
            }
            paths[t][lvl] = sib;
        }
        // parents (computed from the pre-update values)
        let mut nval: [Field; 4] = [0; 4];
        let mut nidx: [Field; 4] = [0; 4];
        for t in 0..4 {
            let bit = idx[t].to_le_bits::<24>()[0];
            let sib = paths[t][lvl];
            nval[t] = if bit { poseidon::hash([sib, val[t]]) } else { poseidon::hash([val[t], sib]) };
            let low = if bit { 1 } else { 0 };
            nidx[t] = (idx[t] - low) / 2;
        }
        for t in 0..4 {
            idx[t] = nidx[t];
            val[t] = nval[t];
        }
    }
    (val[0], paths)
}

fn make(txl: Field, tyl: Field, vx_rel: [Field; 8], vy_rel: [Field; 8], n: Field, words: [Field; 4], n_cells: Field) -> Case {
    let wx0 = ORIGIN_LON_FP + txl * 8 * CELL;
    let wy0 = ORIGIN_LAT_FP + tyl * 8 * CELL;
    let mut vx: [Field; 8] = [0; 8];
    let mut vy: [Field; 8] = [0; 8];
    for k in 0..8 {
        if (k as Field) as u32 < n as u32 {
            vx[k] = wx0 + vx_rel[k];
            vy[k] = wy0 + vy_rel[k];
        }
    }
    let salt = 123456789;
    let c = commitment(vx, vy, n, salt);
    let keys = [
        morton_key(txl, tyl), morton_key(txl + 1, tyl),
        morton_key(txl, tyl + 1), morton_key(txl + 1, tyl + 1),
    ];
    let (r, paths) = build_tree(keys, words);
    Case { c, r, epoch: 2024, n_cells, vx, vy, n, salt, tx0: txl, ty0: tyl, words, paths }
}

// square [500,1500]^2 relative to the window: cell centres 625..1375 (cells 2..5) are inside
fn square() -> ([Field; 8], [Field; 8]) {
    ([500, 1500, 1500, 500, 0, 0, 0, 0], [500, 500, 1500, 1500, 0, 0, 0, 0])
}

fn bit(cx: u32, cy: u32) -> Field {
    // word of tile 0 with only cell (cx, cy) (cx, cy < 8) lost
    let mut w: Field = 1;
    for _ in 0..(cy * 8 + cx) { w *= 2; }
    w
}

#[test]
fn compliant_plot_no_loss() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 16));
}

#[test]
fn compliant_plot_odd_window_origin() {
    let (x, y) = square();
    run(make(5, 7, x, y, 4, [0, 0, 0, 0], 16));
}

#[test(should_fail)]
fn loss_cell_inside_polygon() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [bit(3, 3), 0, 0, 0], 16));
}

#[test(should_fail)]
fn loss_cell_in_other_tile_inside_polygon() {
    // polygon covering cells 6..9 crosses the tile boundary; loss in tile 1 (x cells 8..15), local (0,3)
    let x = [1500, 2500, 2500, 1500, 0, 0, 0, 0];
    let y = [500, 500, 1500, 1500, 0, 0, 0, 0];
    let mut w1: Field = 1;
    for _ in 0..24 { w1 *= 2; } // bit 24 = local (0, 3) => cell (8, 3)
    run(make(4, 6, x, y, 4, [0, w1, 0, 0], 16));
}

#[test(should_fail)]
fn loss_cell_on_a_vertex() {
    // triangle with a vertex exactly at the centre of cell (2,2): centre = 2*250+125 = 625
    let x = [625, 1625, 625, 0, 0, 0, 0, 0];
    let y = [625, 625, 1625, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [bit(2, 2), 0, 0, 0], 15));
}

#[test(should_fail)]
fn loss_cell_on_an_edge() {
    // edge from (625,625) to (1625,625) passes through the centre of cell (3,2) (centre 875,625)
    let x = [625, 1625, 625, 0, 0, 0, 0, 0];
    let y = [625, 625, 1625, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [bit(3, 2), 0, 0, 0], 15));
}

#[test]
fn loss_in_window_but_outside_polygon() {
    let (x, y) = square();
    // cells (0,0), (7,7) and (6,3) are outside the square
    let w0: Field = bit(0, 0) + bit(7, 7) + bit(6, 3);
    run(make(4, 6, x, y, 4, [w0, 0xFFFFFFFFFFFFFFFF, 0xFFFFFFFFFFFFFFFF, 0xFFFFFFFFFFFFFFFF], 16));
}

#[test(should_fail)]
fn polygon_bbox_outside_window_x() {
    let x = [500, 4100, 4100, 500, 0, 0, 0, 0];
    let y = [500, 500, 1500, 1500, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 16));
}

#[test(should_fail)]
fn polygon_bbox_outside_window_y_negative() {
    let wx0 = ORIGIN_LON_FP + 4 * 8 * CELL;
    let wy0 = ORIGIN_LAT_FP + 6 * 8 * CELL;
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    // move vertex 0 one fixed unit below the window and recommit
    k.vy[0] = wy0 - 1;
    k.vx[0] = wx0 + 500;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test]
fn collinear_extra_vertex_on_edge() {
    // square with an extra midpoint on the bottom edge (n = 5)
    let x = [500, 1000, 1500, 1500, 500, 0, 0, 0];
    let y = [500, 500, 500, 1500, 1500, 0, 0, 0];
    run(make(4, 6, x, y, 5, [bit(0, 0), 0, 0, 0], 16));
}

#[test(should_fail)]
fn collinear_extra_vertex_loss_inside() {
    let x = [500, 1000, 1500, 1500, 500, 0, 0, 0];
    let y = [500, 500, 500, 1500, 1500, 0, 0, 0];
    run(make(4, 6, x, y, 5, [bit(3, 3), 0, 0, 0], 16));
}

#[test(should_fail)]
fn degenerate_all_collinear_loss_off_the_line() {
    // zero area polygon along y = 625, from x = 625 to x = 1625 (cells 2..6 on the row 2)
    let x = [625, 1125, 1625, 0, 0, 0, 0, 0];
    let y = [625, 625, 625, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [bit(2, 3) + bit(7, 2), 0, 0, 0], 5));
}

#[test(should_fail)]
fn degenerate_all_collinear_loss_on_the_line() {
    let x = [625, 1125, 1625, 0, 0, 0, 0, 0];
    let y = [625, 625, 625, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [bit(4, 2), 0, 0, 0], 5));
}

#[test]
fn degenerate_repeated_vertex() {
    let x = [500, 500, 1500, 1500, 500, 0, 0, 0];
    let y = [500, 500, 500, 1500, 1500, 0, 0, 0];
    run(make(4, 6, x, y, 5, [bit(0, 0), 0, 0, 0], 16));
}

#[test(should_fail)]
fn wrong_merkle_path() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.paths[2][5] += 1;
    run(k);
}

#[test(should_fail)]
fn wrong_tile_word_not_in_tree() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [bit(0, 0), 0, 0, 0], 16);
    k.words[0] = 0; // claim no loss while the tree holds a loss word
    run(k);
}

#[test(should_fail)]
fn wrong_commitment() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.c += 1;
    run(k);
}

#[test(should_fail)]
fn wrong_root() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.r += 1;
    run(k);
}

#[test(should_fail)]
fn wrong_salt() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.salt += 1;
    run(k);
}

#[test(should_fail)]
fn window_origin_shifted_wrong_tiles() {
    // paths/words are for window (4,6) but the claim moves the window origin
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.tx0 = 6;
    run(k);
}

#[test(should_fail)]
fn zero_area_polygon_covering_no_centre_fails_any_n_cells() {
    // collinear segment on y = 300 (between cell rows), no centre inside: count is 0
    let x = [300, 400, 350, 0, 0, 0, 0, 0];
    let y = [300, 300, 300, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 1));
}

#[test(should_fail)]
fn zero_area_polygon_n_cells_zero_fails() {
    let x = [300, 400, 350, 0, 0, 0, 0, 0];
    let y = [300, 300, 300, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 0));
}

#[test(should_fail)]
fn tiny_polygon_covering_no_centre_fails() {
    let x = [300, 400, 350, 0, 0, 0, 0, 0];
    let y = [300, 300, 350, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 1));
}

#[test(should_fail)]
fn wrong_n_cells_too_high() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 17));
}

#[test(should_fail)]
fn wrong_n_cells_too_low() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 15));
}

#[test]
fn correct_n_cells_passes() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 16));
}

// Documents the simplicity limit: the circuit does NOT reject a self intersecting polygon.
// The polygon below (500,500),(1500,1500),(1500,500),(500,1000) crosses itself near (833,833) and
// has non zero net area, so the zero area check does not catch it. Crossing parity marks 9 centres
// inside (independent Python reference of the same rule); cell (3,2) is outside.
// (A perfectly symmetric bowtie has net area 0 and IS rejected, but only by accident of symmetry.)
#[test]
fn self_intersecting_polygon_passes_the_circuit() {
    let x = [500, 1500, 1500, 500, 0, 0, 0, 0];
    let y = [500, 1500, 500, 1000, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [bit(3, 2), 0, 0, 0], 9));
}

#[test(should_fail)]
fn symmetric_bowtie_fails() {
    let x = [500, 1500, 1500, 500, 0, 0, 0, 0];
    let y = [500, 1500, 500, 1500, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 12));
}

#[test(should_fail)]
fn self_intersecting_polygon_loss_in_a_lobe_still_fails() {
    let x = [500, 1500, 1500, 500, 0, 0, 0, 0];
    let y = [500, 1500, 500, 1000, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [bit(2, 2), 0, 0, 0], 9));
}

#[test(should_fail)]
fn zero_area_polygon_through_centres_fails() {
    // collinear along y = 625 through cell centres, n_cells matches the count, still rejected
    let x = [625, 1125, 1625, 0, 0, 0, 0, 0];
    let y = [625, 625, 625, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 5));
}
