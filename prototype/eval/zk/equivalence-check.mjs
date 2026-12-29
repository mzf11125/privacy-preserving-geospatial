// Exhaustive small-range proof checks for the equivalent survivors (M10, M11, M14, M27, M30).
// Mirrors the exact integer constraints of circuit/src/main.nr and circuit/src/merkle.nr.
// No prover needed: node equivalence-check.mjs
const P = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const F = (x) => (typeof x === 'bigint' ? x % P : BigInt(x));
const checks = {};

// M10: for n in {0,1,2} the shoelace sum telescopes to 0 for every possible vertex tuple.
// Brute force over ax,ay in 0..7 (all 4161 tuples with n=0,1,2).
{
  let checked = 0, nonzero = 0;
  for (let n = 0; n <= 2; n++) {
    for (let mask = 0n; mask < 8n ** BigInt(2 * n); mask++) {
      let v = mask; const ax = [], ay = [];
      for (let k = 0; k < n; k++) { ax.push(Number(v % 8n)); v /= 8n; ay.push(Number(v % 8n)); v /= 8n; }
      let area2 = 0;
      for (let k = 0; k < n; k++) { const nxt = (k + 1) % n; area2 += ax[k] * ay[nxt] - ax[nxt] * ay[k]; }
      checked++; if (area2 !== 0) nonzero++;
    }
  }
  checks.M10 = { checked, nonzeroArea2: nonzero, conclusion: 'main.nr:117 rejects every n<3 input' };
}

// M11 and M27: n.assert_max_bit_size::<5>() (main.nr:76) gives n<32; for n in 17..31,
// main.nr:114 computes nxt = k+1 = 16 at k=15, so ay[16] on [u32;16] is out of bounds.
{
  const vals = [...Array(65).keys(), 2 ** 32 + 17, 2 ** 32 + 4, 2 ** 5, P - 1n];
  const divergences = [];
  for (const raw of vals) {
    const n = Number(F(raw));
    const fiveBit = n < 32;
    const ge3 = n >= 3;
    const le16 = n <= 16;
    let maxNxt = 0;
    for (let k = 0; k < 16; k++) maxNxt = Math.max(maxNxt, k + 1 === n ? 0 : k + 1);
    const oob = maxNxt >= 16;
    const real = fiveBit && ge3 && le16 && !oob;
    const mut = fiveBit && ge3 && !oob;
    if (real !== mut) divergences.push({ n: String(raw), real, mut });
  }
  checks.M11_M27 = { checked: vals.length, divergences, conclusion: 'main.nr:114 array bound rejects n in 17..31; main.nr:76 rejects n>=32' };
}

// M14 and M30: merkle::morton_key (merkle.nr:5) calls to_le_bits::<12>() on tx0+i and ty0+j
// for all (i,j) in 0..3 (main.nr:124), which enforces tx0<4096, ty0<4096 and tx0+3<4096, ty0+3<4096.
// M14 keeps 12-bit checks and drops <4093; M30 drops 12-bit checks and keeps (tx0 as u32)<4093.
{
  const vals = [...Array(8193).keys(), 2 ** 12, 2 ** 32 + 230, P - 1n, P + 230n];
  const divergences = [];
  for (const raw of vals) {
    const x = F(raw);
    const bit12 = x < 4096n;
    const lt4093 = (x % (1n << 32n)) < 4093n;
    const le12toBits = x < 4096n && x + 3n < 4096n;
    const real = bit12 && lt4093 && le12toBits;
    const m14 = bit12 && le12toBits;
    const m30 = lt4093 && le12toBits;
    if (m14 !== real || m30 !== real) divergences.push({ x: String(raw), real, m14, m30 });
  }
  checks.M14_M30 = { checked: vals.length, divergences, conclusion: 'merkle.nr:5 forces tx0,ty0 <= 4092 for both mutants' };
}

console.log(JSON.stringify(checks, null, 2));
