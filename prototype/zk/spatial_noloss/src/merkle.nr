use crate::poseidon;

/// Morton key of tile (tx, ty), both < 4096: tx on even bits, ty on odd bits.
pub fn morton_key(tx: Field, ty: Field) -> Field {
    let xb = tx.to_le_bits::<12>();
    let yb = ty.to_le_bits::<12>();
    let mut key: Field = 0;
    let mut pw: Field = 1;
    for i in 0..12 {
        key += (xb[i] as Field) * pw;
        pw *= 2;
        key += (yb[i] as Field) * pw;
        pw *= 2;
    }
    key
}

/// Assert leaf Poseidon2([key, word]) is at index `key` of a depth 24 tree with root `root`.
pub fn assert_member(root: Field, key: Field, word: Field, path: [Field; 24]) {
    let idx = key.to_le_bits::<24>();
    let mut h = poseidon::hash([key, word]);
    for i in 0..24 {
        let sib = path[i];
        let l = if idx[i] { sib } else { h };
        let rr = if idx[i] { h } else { sib };
        h = poseidon::hash([l, rr]);
    }
    assert_eq(h, root);
}
