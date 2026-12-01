// Exact integer crossing number point in polygon over a 16x16 cell window.
// Coordinates are relative to the window origin, so all values are below WINDOW_FP = 4000.
pub global CELL: Field = 250;
pub global ORIGIN_LON_FP: Field = 2247483648; // 100_000_000 + 2^31
pub global ORIGIN_LAT_FP: Field = 2146283648; // -1_200_000 + 2^31
pub global WINDOW_CELLS: u32 = 16;
pub global WINDOW_FP: u32 = 4000;
global OFF: Field = 67108864; // 2^26 > |cross| (< 3.3e7), shifts cross to a positive u32

/// inside[j][i] = true if the centre of window cell (i, j) is inside the polygon (boundary inside).
pub fn inside_map(ax: [u32; 8], ay: [u32; 8], n: u32) -> [[bool; 16]; 16] {
    let mut parity: [[bool; 16]; 16] = [[false; 16]; 16];
    let mut on_edge_map: [[bool; 16]; 16] = [[false; 16]; 16];
    // edge k runs from vertex k to vertex k+1, the last active edge closes to vertex 0
    for k in 0..8 {
        let active = k < n;
        let nxt = if k + 1 == n { 0 } else { (k + 1) % 8 };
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
        for j in 0..16 {
            let py: u32 = j * 250 + 125;
            let a_above = ay[k] > py;
            let b_above = ay[nxt] > py;
            let straddle = a_above != b_above;
            let y_in = (ylo <= py) & (py <= yhi);
            for i in 0..16 {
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
    let mut inside: [[bool; 16]; 16] = [[false; 16]; 16];
    for j in 0..16 {
        for i in 0..16 {
            inside[j][i] = parity[j][i] | on_edge_map[j][i];
        }
    }
    inside
}
