// Exact integer crossing number point in polygon over a 32x32 cell window.
// Coordinates are relative to the window origin, so all values are below WINDOW_FP = 8000.
pub global CELL: Field = 250;
pub global ORIGIN_LON_FP: Field = 2247483648; // 100_000_000 + 2^31
pub global ORIGIN_LAT_FP: Field = 2146283648; // -1_200_000 + 2^31
pub global WINDOW_CELLS: u32 = 32;
pub global WINDOW_FP: u32 = 8000;
global OFF: Field = 268435456; // 2^28 > |cross| (< 1.3e8), shifts cross to a positive u32

/// inside[j][i] = true if the centre of window cell (i, j) is inside the polygon (boundary inside).
pub fn inside_map(ax: [u32; 16], ay: [u32; 16], n: u32) -> [[bool; 32]; 32] {
    let mut parity: [[bool; 32]; 32] = [[false; 32]; 32];
    let mut on_edge_map: [[bool; 32]; 32] = [[false; 32]; 32];
    // edge k runs from vertex k to vertex k+1, the last active edge closes to vertex 0
    for k in 0..16 {
        let active = k < n;
        let nxt = if k + 1 == n { 0 } else { (k + 1) % 16 };
        let x0 = ax[k] as Field;
        let y0 = ay[k] as Field;
        let x1 = ax[nxt] as Field;
        let y1 = ay[nxt] as Field;
        let dx = x1 - x0;
        let dy = y1 - y0;
        // cross(p) = dx*(py - y0) - dy*(px - x0) = dx*py - dy*px + kc
        let kc = dy * x0 - dx * y0;
        let (xlo, xhi) = if ax[k] < ax[nxt] { (ax[k], ax[nxt]) } else { (ax[nxt], ax[k]) };
        let (ylo, yhi) = if ay[k] < ay[nxt] { (ay[k], ay[nxt]) } else { (ay[nxt], ay[k]) };
        for j in 0..32 {
            let py: u32 = j * 250 + 125;
            let a_above = ay[k] > py;
            let b_above = ay[nxt] > py;
            let straddle = a_above != b_above;
            let y_in = (ylo <= py) & (py <= yhi);
            for i in 0..32 {
                let px: u32 = i * 250 + 125;
                let cross = dx * (py as Field) - dy * (px as Field) + kc;
                let s = (cross + OFF) as u32;
                let off = OFF as u32;
                let pos = s > off;
                let zero = s == off;
                let neg = s < off;
                let crosses = active & straddle & (if b_above { pos } else { neg });
                let on_edge = active & zero & y_in & (xlo <= px) & (px <= xhi);
                parity[j][i] = parity[j][i] != crosses;
                on_edge_map[j][i] = on_edge_map[j][i] | on_edge;
            }
        }
    }
    let mut inside: [[bool; 32]; 32] = [[false; 32]; 32];
    for j in 0..32 {
        for i in 0..32 {
            inside[j][i] = parity[j][i] | on_edge_map[j][i];
        }
    }
    inside
}

fn orient(px: i64, py: i64, qx: i64, qy: i64, rx: i64, ry: i64) -> i64 {
    (qx - px) * (ry - py) - (qy - py) * (rx - px)
}

fn on_seg(px: i64, py: i64, qx: i64, qy: i64, rx: i64, ry: i64) -> bool {
    let xlo = if px < qx { px } else { qx };
    let xhi = if px > qx { px } else { qx };
    let ylo = if py < qy { py } else { qy };
    let yhi = if py > qy { py } else { qy };
    (xlo <= rx) & (rx <= xhi) & (ylo <= ry) & (ry <= yhi)
}

fn segments_intersect(ax: i64, ay: i64, bx: i64, by: i64, cx: i64, cy: i64, dx: i64, dy: i64) -> bool {
    let o1 = orient(ax, ay, bx, by, cx, cy);
    let o2 = orient(ax, ay, bx, by, dx, dy);
    let o3 = orient(cx, cy, dx, dy, ax, ay);
    let o4 = orient(cx, cy, dx, dy, bx, by);
    let straddle = ((o1 > 0) & (o2 < 0) | (o1 < 0) & (o2 > 0)) & ((o3 > 0) & (o4 < 0) | (o3 < 0) & (o4 > 0));
    let touch = ((o1 == 0) & on_seg(ax, ay, bx, by, cx, cy))
        | ((o2 == 0) & on_seg(ax, ay, bx, by, dx, dy))
        | ((o3 == 0) & on_seg(cx, cy, dx, dy, ax, ay))
        | ((o4 == 0) & on_seg(cx, cy, dx, dy, bx, by));
    straddle | touch
}

/// Assert the n-vertex polygon is simple: no non-adjacent edges intersect or touch,
/// and no adjacent edges overlap back on themselves.
pub fn assert_simple(ax: [u32; 16], ay: [u32; 16], n: u32) {
    for i in 0..16 {
        let i_u = i as u32;
        let active_i = i_u < n;
        let i_nxt = if i_u + 1 == n { 0 } else { (i + 1) % 16 };
        let x0 = ax[i] as i64;
        let y0 = ay[i] as i64;
        let x1 = ax[i_nxt] as i64;
        let y1 = ay[i_nxt] as i64;
        for j in 0..16 {
            let j_u = j as u32;
            if j > i {
                let active = active_i & (j_u < n);
                let j_nxt = if j_u + 1 == n { 0 } else { (j + 1) % 16 };
                let x2 = ax[j] as i64;
                let y2 = ay[j] as i64;
                let x3 = ax[j_nxt] as i64;
                let y3 = ay[j_nxt] as i64;
                let adj_next = j_u == i_u + 1;
                let adj_wrap = (i_u == 0) & (j_u + 1 == n);
                let zero_i = (x0 == x1) & (y0 == y1);
                let zero_j = (x2 == x3) & (y2 == y3);
                // If an intervening edge collapsed to a repeated vertex, the two flanking edges share that vertex
                let rep_prev = (j_u == i_u + 2) & (ax[i_nxt] == ax[j]) & (ay[i_nxt] == ay[j]) & (x1 == x2) & (y1 == y2);
                let rep_wrap = (i_u == 1) & (j_u + 1 == n) & (ax[0] == ax[1]) & (ay[0] == ay[1]);
                if active & !zero_i & !zero_j {
                    if adj_next | rep_prev {
                        // shared vertex is (x1, y1) == (x2, y2): check (x0-x1, y0-y1) and (x3-x1, y3-y1)
                        let col = orient(x0, y0, x1, y1, x3, y3) == 0;
                        let dot = (x0 - x1) * (x3 - x1) + (y0 - y1) * (y3 - y1);
                        assert(!(col & (dot > 0)));
                    } else if adj_wrap | rep_wrap {
                        // shared vertex is (x0, y0) == (x3, y3): check (x1-x0, y1-y0) and (x2-x0, y2-y0)
                        let col = orient(x1, y1, x0, y0, x2, y2) == 0;
                        let dot = (x1 - x0) * (x2 - x0) + (y1 - y0) * (y2 - y0);
                        assert(!(col & (dot > 0)));
                    } else {
                        assert(!segments_intersect(x0, y0, x1, y1, x2, y2, x3, y3));
                    }
                }
            }
        }
    }
}
