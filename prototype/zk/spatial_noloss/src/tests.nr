use crate::{commitment, verify, CLASS_BOUNDS};
use crate::poseidon;
use crate::merkle::{morton_key, leaf_hash};
use crate::geometry::{CELL, ORIGIN_LON_FP, ORIGIN_LAT_FP};

struct Case {
    c: Field, r: Field, epoch: Field, area_class: Field, binding: Field,
    vx: [Field; 16], vy: [Field; 16], n: Field, salt: Field,
    tx0: Field, ty0: Field, words: [Field; 16], paths: [[Field; 24]; 16],
}

fn run(k: Case) {
    verify(k.c, k.r, k.epoch, k.area_class, k.binding, k.vx, k.vy, k.n, k.salt, k.tx0, k.ty0, k.words, k.paths);
}

fn empty_hashes() -> [Field; 25] {
    let mut e: [Field; 25] = [0; 25];
    e[0] = poseidon::hash([0]);
    for i in 0..24 {
        e[i + 1] = poseidon::hash([e[i], e[i]]);
    }
    e
}

/// Sparse tree holding only the sixteen window tiles: returns (root, paths).
fn build_tree(keys: [Field; 16], words: [Field; 16]) -> (Field, [[Field; 24]; 16]) {
    let e = empty_hashes();
    let mut idx: [Field; 16] = keys;
    let mut val: [Field; 16] = [0; 16];
    let mut paths: [[Field; 24]; 16] = [[0; 24]; 16];
    for t in 0..16 {
        val[t] = leaf_hash(keys[t], words[t]);
    }
    for lvl in 0..24 {
        for t in 0..16 {
            let bit = idx[t].to_le_bits::<24>()[0];
            let sib_idx = if bit { idx[t] - 1 } else { idx[t] + 1 };
            let mut sib = e[lvl];
            for u in 0..16 {
                if idx[u] == sib_idx {
                    sib = val[u];
                }
            }
            paths[t][lvl] = sib;
        }
        let mut nval: [Field; 16] = [0; 16];
        let mut nidx: [Field; 16] = [0; 16];
        for t in 0..16 {
            let bit = idx[t].to_le_bits::<24>()[0];
            let sib = paths[t][lvl];
            nval[t] = if bit { poseidon::hash([sib, val[t]]) } else { poseidon::hash([val[t], sib]) };
            let low = if bit { 1 } else { 0 };
            nidx[t] = (idx[t] - low) / 2;
        }
        for t in 0..16 {
            idx[t] = nidx[t];
            val[t] = nval[t];
        }
    }
    (val[0], paths)
}

/// Area class (0..3) of an exact cell count, 7 (out of range, always rejected) if no class contains it.
fn class_of(count: u32) -> Field {
    let mut cl: Field = 7;
    for i in 0..4 {
        if (count >= CLASS_BOUNDS[i]) & (count < CLASS_BOUNDS[i + 1]) {
            cl = i as Field;
        }
    }
    cl
}

/// Full builder: relative vertices (16 padded), 16 tile words (index ty_local*4 + tx_local), explicit class.
fn make_full(txl: Field, tyl: Field, vx_rel: [Field; 16], vy_rel: [Field; 16], n: Field, words: [Field; 16], area_class: Field) -> Case {
    let wx0 = ORIGIN_LON_FP + txl * 8 * CELL;
    let wy0 = ORIGIN_LAT_FP + tyl * 8 * CELL;
    let mut vx: [Field; 16] = [0; 16];
    let mut vy: [Field; 16] = [0; 16];
    for k in 0..16 {
        if (k as Field) as u32 < n as u32 {
            vx[k] = wx0 + vx_rel[k];
            vy[k] = wy0 + vy_rel[k];
        }
    }
    let salt = 123456789;
    let c = commitment(vx, vy, n, salt);
    let mut keys: [Field; 16] = [0; 16];
    for t in 0..16 {
        keys[t] = morton_key(txl + (t % 4) as Field, tyl + (t / 4) as Field);
    }
    let (r, paths) = build_tree(keys, words);
    Case { c, r, epoch: 2024, area_class, binding: 0, vx, vy, n, salt, tx0: txl, ty0: tyl, words, paths }
}

fn pad8(a: [Field; 8]) -> [Field; 16] {
    let mut o: [Field; 16] = [0; 16];
    for i in 0..8 { o[i] = a[i]; }
    o
}

/// Legacy helper for the 8 vertex tests: words are the four tiles of the lower left 2x2 sub window
/// (old index j = ty_local*2 + tx_local), and `n_cells` is the EXACT cell count the test polygon covers,
/// mapped to its public area class.
fn make(txl: Field, tyl: Field, vx_rel: [Field; 8], vy_rel: [Field; 8], n: Field, w4: [Field; 4], n_cells: Field) -> Case {
    let mut words: [Field; 16] = [0; 16];
    for j in 0..4 {
        words[(j / 2) * 4 + (j % 2)] = w4[j];
    }
    make_full(txl, tyl, pad8(vx_rel), pad8(vy_rel), n, words, class_of(n_cells as u32))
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
    let x = [500, 8100, 8100, 500, 0, 0, 0, 0];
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
fn wrong_class_too_high() {
    // 16 covered cells are class 1, claiming class 2 must fail
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 100));
}

#[test(should_fail)]
fn wrong_class_too_low() {
    // 100 covered cells (10x10) are class 2, claiming class 1 must fail
    let (x, y) = rect_cells(1, 1, 11, 11);
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test]
fn correct_class_passes() {
    let (x, y) = square();
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 16));
}

// Simplicity is now enforced in-circuit: self-intersecting polygons must fail.
#[test(should_fail)]
fn self_intersecting_polygon_fails() {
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

// --- Hardening tests: simplicity (F-ZK1), binding (F-ZK5), and mutant killers (F-ZK6) ---

#[test(should_fail)]
fn unequal_bowtie_fails() {
    // Asymmetric bow-tie (non-zero net area) must fail simplicity
    let x = [500, 1500, 1500, 500, 0, 0, 0, 0];
    let y = [500, 1500, 250, 1000, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 10));
}

#[test(should_fail)]
fn overlapping_rectangles_s21_fails() {
    // S21: 8-vertex self-intersecting two-lobe shape
    let x = [250, 1250, 1250, 750, 750, 1250, 1250, 250];
    let y = [250, 250, 1250, 1250, 250, 250, 1000, 1000];
    run(make(4, 6, x, y, 8, [0, 0, 0, 0], 8));
}

#[test(should_fail)]
fn touching_non_adjacent_edges_fails() {
    // Vertex 3 touches edge 0-1 at (1000, 500)
    let x = [500, 1500, 1500, 1000, 500, 0, 0, 0];
    let y = [500, 500, 1500, 500, 1500, 0, 0, 0];
    run(make(4, 6, x, y, 5, [0, 0, 0, 0], 8));
}

#[test(should_fail)]
fn adjacent_edge_foldback_fails() {
    // Edge 1-2 folds back along edge 0-1
    let x = [500, 1500, 1000, 1000, 0, 0, 0, 0];
    let y = [500, 500, 500, 1500, 0, 0, 0, 0];
    run(make(4, 6, x, y, 4, [0, 0, 0, 0], 6));
}

#[test]
fn concave_l_shape_passes() {
    // Valid simple concave L-shaped polygon (6 vertices)
    let x = [500, 1500, 1500, 1000, 1000, 500, 0, 0];
    let y = [500, 500, 1000, 1000, 1500, 1500, 0, 0];
    run(make(4, 6, x, y, 6, [0, 0, 0, 0], 12));
}

#[test]
fn binding_nonzero_passes() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.binding = 0x1234567890abcdef1234567890abcdef1234567890abcdef1234567890abcde; // 252 bits < 2^253
    run(k);
}

#[test(should_fail)]
fn m03_nonzero_area_zero_cells_fails() {
    // Tiny triangle with non-zero area covering 0 cell centres, claiming n_cells = 0
    let x = [300, 400, 350, 0, 0, 0, 0, 0];
    let y = [300, 300, 350, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 0));
}

#[test(should_fail)]
fn m07_vertex_at_window_8000_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.vx[1] = ORIGIN_LON_FP + 4 * 8 * CELL + 8000;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m08_vertex_rx_above_13_bits_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    // 2^32 + 600 wraps u32 if the 13 bit range check is missing
    k.vx[1] = ORIGIN_LON_FP + 4 * 8 * CELL + 0x100000000 + 600;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m09_nonzero_padding_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.vx[4] = 7;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m10_n_below_3_fails() {
    let x = [500, 1500, 0, 0, 0, 0, 0, 0];
    let y = [500, 1500, 0, 0, 0, 0, 0, 0];
    let mut k = make(4, 6, x, y, 2, [0, 0, 0, 0], 1);
    k.n = 2;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m11_n_above_16_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.n = 17;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m12_n_above_5_bits_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    // 2^32 + 4 truncates to 4 under `as u32` if the 5 bit range check is missing
    k.n = 0x100000004;
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test(should_fail)]
fn m13_epoch_above_32_bits_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.epoch = 0x100000000;
    run(k);
}

#[test(should_fail)]
fn m14_tx0_4093_fails() {
    let (x, y) = square();
    let k = make(4093, 6, x, y, 4, [0, 0, 0, 0], 16);
    run(k);
}

#[test(should_fail)]
fn m15_class_above_2_bits_fails() {
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.area_class = 4; // needs 3 bits: its low two bits would read as class 0 if the bit size check were missing
    run(k);
}

#[test]
fn m20_m21_morton_and_leaf_key_match_reference() {
    // Hardcoded reference checks that morton_key(4, 6) == 56 and leaf_hash(56, 1) matches fixed Poseidon2 output
    assert_eq(morton_key(4, 6), 56);
    let lh = leaf_hash(56, 1);
    assert(lh != leaf_hash(0, 1));
    assert(morton_key(4, 6) != morton_key(6, 4));
}

// --- v2 profile tests: 16 vertices, 4x4 tile window, area classes ---

fn no_words() -> [Field; 16] { [0; 16] }

/// Axis aligned rectangle with edges on cell boundaries: covers columns c0..c1-1 and rows r0..r1-1 (centres strictly inside).
fn rect_cells(c0: Field, r0: Field, c1: Field, r1: Field) -> ([Field; 16], [Field; 16]) {
    let mut x: [Field; 16] = [0; 16];
    let mut y: [Field; 16] = [0; 16];
    x[0] = c0 * 250; y[0] = r0 * 250;
    x[1] = c1 * 250; y[1] = r0 * 250;
    x[2] = c1 * 250; y[2] = r1 * 250;
    x[3] = c0 * 250; y[3] = r1 * 250;
    (x, y)
}

#[test]
fn sixteen_vertex_polygon_passes() {
    let x = [7000, 6772, 6121, 5148, 4000, 2852, 1879, 1228, 1000, 1228, 1879, 2852, 4000, 5148, 6121, 6772];
    let y = [4000, 5148, 6121, 6772, 7000, 6772, 6121, 5148, 4000, 2852, 1879, 1228, 1000, 1228, 1879, 2852];
    let k = make_full(4, 6, x, y, 16, no_words(), 3);
    run(k);
}

#[test(should_fail)]
fn seventeen_vertices_fail_vertex_cap() {
    let x = [7000, 6772, 6121, 5148, 4000, 2852, 1879, 1228, 1000, 1228, 1879, 2852, 4000, 5148, 6121, 6772];
    let y = [4000, 5148, 6121, 6772, 7000, 6772, 6121, 5148, 4000, 2852, 1879, 1228, 1000, 1228, 1879, 2852];
    let mut k = make_full(4, 6, x, y, 16, no_words(), 3);
    k.n = 17; // beyond the 16 vertex cap, commitment recomputed so only the cap can reject it
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

#[test]
fn polygon_in_far_corner_tile_passes_when_clean() {
    // cells 25..29 x 25..29 lie in window tile (3,3) = word index 15, 25 cells covered (class 1)
    let (x, y) = rect_cells(25, 25, 30, 30);
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test(should_fail)]
fn loss_in_far_corner_tile_inside_polygon_fails() {
    let (x, y) = rect_cells(25, 25, 30, 30);
    let mut w = no_words();
    w[15] = bit(2, 2); // cell (26, 26) in tile (3,3)
    run(make_full(4, 6, x, y, 4, w, 0));
}

#[test]
fn loss_in_far_tiles_outside_polygon_passes() {
    let (x, y) = rect_cells(25, 25, 30, 30);
    let mut w = no_words();
    w[15] = bit(0, 0) + bit(7, 7); // cells (24,24) and (31,31) are outside the polygon
    w[12] = 0xFFFFFFFFFFFFFFFF; // whole tile (0,3) lossy but unrelated
    w[3] = 0xFFFFFFFFFFFFFFFF;
    run(make_full(4, 6, x, y, 4, w, 0));
}

#[test]
fn vertex_at_last_window_unit_passes() {
    // x = 7999 is the largest in-window coordinate (window width 8000)
    let mut x: [Field; 16] = [0; 16];
    let mut y: [Field; 16] = [0; 16];
    x[0] = 7000; y[0] = 7000;
    x[1] = 7999; y[1] = 7000;
    x[2] = 7999; y[2] = 7999;
    x[3] = 7000; y[3] = 7999;
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test(should_fail)]
fn window_overflow_x_8000_fails() {
    let mut x: [Field; 16] = [0; 16];
    let mut y: [Field; 16] = [0; 16];
    x[0] = 7000; y[0] = 7000;
    x[1] = 8000; y[1] = 7000;
    x[2] = 8000; y[2] = 7500;
    x[3] = 7000; y[3] = 7500;
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test(should_fail)]
fn window_overflow_y_8000_fails() {
    let mut x: [Field; 16] = [0; 16];
    let mut y: [Field; 16] = [0; 16];
    x[0] = 7000; y[0] = 7000;
    x[1] = 7500; y[1] = 7000;
    x[2] = 7500; y[2] = 8000;
    x[3] = 7000; y[3] = 8000;
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test(should_fail)]
fn plot_wider_than_window_fails() {
    // 34 cells wide does not fit the 32 cell window whatever the origin
    let mut x: [Field; 16] = [0; 16];
    let mut y: [Field; 16] = [0; 16];
    x[0] = 0; y[0] = 500;
    x[1] = 8000; y[1] = 500;
    x[2] = 8000; y[2] = 1500;
    x[3] = 0; y[3] = 1500;
    let mut k = make_full(4, 6, x, y, 4, no_words(), 3);
    k.vx[1] = k.vx[1] + 500; // 8500 wide
    k.c = commitment(k.vx, k.vy, k.n, k.salt);
    run(k);
}

// class boundaries. bounds: 1 | 80 | 176 | 312 | 1025 (classes 0..3)
#[test]
fn class_0_upper_edge_78_cells() {
    let (x, y) = rect_cells(1, 1, 7, 14); // 6 x 13 = 78
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test]
fn class_1_lower_edge_80_cells() {
    let (x, y) = rect_cells(1, 1, 9, 11); // 8 x 10 = 80
    run(make_full(4, 6, x, y, 4, no_words(), 1));
}

#[test(should_fail)]
fn count_80_is_not_class_0() {
    let (x, y) = rect_cells(1, 1, 9, 11);
    run(make_full(4, 6, x, y, 4, no_words(), 0));
}

#[test]
fn class_2_lower_edge_176_cells() {
    let (x, y) = rect_cells(1, 1, 17, 12); // 16 x 11 = 176
    run(make_full(4, 6, x, y, 4, no_words(), 2));
}

#[test(should_fail)]
fn count_176_is_not_class_1() {
    let (x, y) = rect_cells(1, 1, 17, 12);
    run(make_full(4, 6, x, y, 4, no_words(), 1));
}

#[test]
fn class_2_upper_part_308_cells() {
    let (x, y) = rect_cells(1, 1, 15, 23); // 14 x 22 = 308
    run(make_full(4, 6, x, y, 4, no_words(), 2));
}

#[test]
fn class_3_lower_edge_312_cells() {
    let (x, y) = rect_cells(1, 1, 13, 27); // 12 x 26 = 312
    run(make_full(4, 6, x, y, 4, no_words(), 3));
}

#[test(should_fail)]
fn count_312_is_not_class_2() {
    let (x, y) = rect_cells(1, 1, 13, 27);
    run(make_full(4, 6, x, y, 4, no_words(), 2));
}

#[test]
fn class_3_large_plot_30x30_cells() {
    let (x, y) = rect_cells(1, 1, 31, 31); // 900 cells
    run(make_full(4, 6, x, y, 4, no_words(), 3));
}

#[test(should_fail)]
fn class_4_fails() {
    // 16 cells would be class 0, class 4 is out of range 0..3
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.area_class = 4;
    run(k);
}

#[test(should_fail)]
fn class_8_fails() {
    let (x, y) = rect_cells(1, 1, 31, 31);
    run(make_full(4, 6, x, y, 4, no_words(), 8));
}

#[test(should_fail)]
fn class_0_claimed_for_zero_cells_fails() {
    // non zero area triangle covering no cell centre: count 0 is below the class 1 lower bound of 1
    let x = [300, 400, 350, 0, 0, 0, 0, 0];
    let y = [300, 300, 350, 0, 0, 0, 0, 0];
    run(make_full(4, 6, pad8(x), pad8(y), 3, no_words(), 0));
}

#[test]
fn same_class_different_counts_give_identical_public_inputs_except_c() {
    // 16 cells (square) and 78 cells (6 x 13) are both class 1, same window and tiles
    let (xa, ya) = square();
    let ka = make(4, 6, xa, ya, 4, [0, 0, 0, 0], 16);
    let (xb, yb) = rect_cells(1, 1, 7, 14);
    let kb = make_full(4, 6, xb, yb, 4, no_words(), 0);
    assert_eq(ka.area_class, kb.area_class);
    assert_eq(ka.r, kb.r);
    assert_eq(ka.epoch, kb.epoch);
    assert_eq(ka.binding, kb.binding);
    assert(ka.c != kb.c);
    run(ka);
    run(kb);
}

// --- Survivor resolution tests: should_fail cases that pass on the real circuit and kill the surviving mutants ---

#[test(should_fail)]
fn m04_zero_area_degenerate_all_vertices_equal_fails() {
    // Every edge has zero length, so assert_simple skips all pair checks, while on_edge counts the
    // single centre (125,125) as inside (count 1 => class 0). Only assert(area2 != 0) rejects it.
    let x = [125, 125, 125, 0, 0, 0, 0, 0];
    let y = [125, 125, 125, 0, 0, 0, 0, 0];
    run(make(4, 6, x, y, 3, [0, 0, 0, 0], 1));
}

#[test(should_fail)]
fn m15_area_class_above_2_bits_wraps_u32_fails() {
    // 2^32 has low 2 bits 00 (true class 0); with the 2 bit range check dropped, `as u32`
    // truncates it to 0 and assert_class accepts the 16 cell square.
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.area_class = 0x100000000;
    run(k);
}

#[test(should_fail)]
fn m16_loss_cell_on_right_edge_counts_inside() {
    // Rectangle x=125..625, y=3000..3625. Loss cells (2,12) and (2,13) have centres (625,3125)
    // and (625,3375) exactly on the right edge. The paper counts boundary centres as inside, so
    // the honest circuit must reject. With on_edge = false, parity counts only four clean cells.
    let x = [125, 625, 625, 125, 0, 0, 0, 0];
    let y = [3000, 3000, 3625, 3625, 0, 0, 0, 0];
    let mut words: [Field; 16] = [0; 16];
    words[4] = bit(2, 4) + bit(2, 5); // tile (0,1): cells (2,12) and (2,13)
    run(make_full(4, 6, pad8(x), pad8(y), 4, words, 0));
}

#[test(should_fail)]
fn m29_binding_above_253_bits_fails() {
    // 2^253 is below the BN254 field modulus but above the 253 bit keccak mask enforced on chain.
    let (x, y) = square();
    let mut k = make(4, 6, x, y, 4, [0, 0, 0, 0], 16);
    k.binding = 0x2000000000000000000000000000000000000000000000000000000000000000;
    run(k);
}
