// SIMULATION under ASSUMED true-yield distributions. Not calibration, not observed rates.
// Usage: node yield-sens.mjs <copyDir>/prototype [N] [seed] [--incl-immature]
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const base = resolve(process.argv[2]);
const N = Number(process.argv[3] ?? 20000);
const SEED = Number(process.argv[4] ?? 20261204);
const INCL_IMM = process.argv.includes('--incl-immature');
const core = await import(pathToFileURL(`${base}/packages/core/src/index.js`).href);
console.error('core resolves to', import.meta.resolve ? '(see copy path)' : '', `${base}/packages/core/src/index.js`);
const { computeYieldCap, polygonAreaHa, normalizeGeometry } = core;

// ---- plots: real Descals-derived age classes (results/yield-corpus.json) + geodesic areas (corpus.geojson)
const feats = JSON.parse(readFileSync(`${base}/data/corpus/corpus.geojson`, 'utf8')).features;
const rows = JSON.parse(readFileSync(`${base}/results/yield-corpus.json`, 'utf8')).rows;
const plots = [];
feats.forEach((f, i) => {
  const id = f.properties.id ?? f.id;
  if (rows[i].id !== id) throw new Error('corpus order mismatch');
  if (!rows[i].derivedAgeClass) return; // unrated in the repo (no palm pixels etc): no cap, verdict is Review, excluded
  plots.push({ id, geometry: f.geometry, ageClass: rows[i].derivedAgeClass, areaHa: polygonAreaHa(normalizeGeometry(f.geometry)) });
});

// ---- caps from the REAL code, per k
const KS = [1, 1.1, 1.25];
const capByK = {};
for (const k of KS) {
  // one call per plot (as eval/yield-corpus.mjs does): the corpus plots overlap each other, a joint call would refuse them
  const per = plots.map((p) => { const r1 = computeYieldCap([{ plot_id: p.id, geometry: p.geometry, ageClass: p.ageClass }], { allowSelfDeclaredAge: true, extractionFactor: k }); if (r1.unrated.length) throw new Error('unrated ' + JSON.stringify(r1.unrated)); return r1.capKg; });
  const res = { capKg: per.reduce((a, b) => a + b, 0), perPlot: per.map((c) => ({ capKg: c })), unrated: [] };
  capByK[k] = { total: res.capKg, per };
  const Y = { immature: 0, young: 28, prime: 35, old: 27 };
  const chk = plots.reduce((s, p) => s + p.areaHa * Y[p.ageClass] * 1000 * k, 0);
  if (Math.abs(chk - res.capKg) > 1e-6 * Math.max(1, chk)) throw new Error('cap formula mismatch');
}

// ---- seeded RNG
function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const rng = mulberry32(SEED);
const normal = () => { let u = 0; while (u === 0) u = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng()); };
const lognormal1 = (cv) => { const s2 = Math.log(1 + cv * cv); return Math.exp(-s2 / 2 + Math.sqrt(s2) * normal()); }; // mean 1

// ---- age pmf inside each class, from the Riau Descals histogram (age = 2021 - year, 1989 bucket treated as age 32)
const perYear = JSON.parse(readFileSync(`${base}/results/age-histogram.json`, 'utf8')).perYear;
const range = { immature: [0, 2], young: [3, 7], prime: [8, 18], old: [19, 32] };
const agePmf = {};
for (const [c, [lo, hi]] of Object.entries(range)) {
  const w = []; for (let a = lo; a <= hi; a++) w.push([a, perYear[String(2021 - a)] ?? 0]);
  const t = w.reduce((s, x) => s + x[1], 0);
  agePmf[c] = w.map(([a, n]) => [a, n / t]);
}
const drawAge = (c) => { let u = rng(); for (const [a, p] of agePmf[c]) { u -= p; if (u <= 0) return a; } return agePmf[c].at(-1)[0]; };

// ---- ASSUMED relative age shape (Zhao 2023 qualitative: bearing 3, peak 8-9, held to 18, decline from 19). Numbers are ASSUMED.
const shape = (a) => a < 3 ? 0 : a < 8 ? 0.4 + 0.6 * (a - 3) / 5 : a <= 18 ? 1 : Math.max(0.5, 1 - 0.03 * (a - 18));
// ---- ASSUMED S3 age profile (Monzon 2023 Fig. 4 approx ten-best-per-age, UNVERIFIED, read by the task author, not by this script)
const s3Range = (a) => a < 3 ? [0, 0] : a === 3 ? [14, 14] : a === 4 ? [24, 24] : a === 5 ? [31, 31] : a <= 12 ? [36, 43] : a <= 18 ? [36 - (a - 12) * 0.5 * 1, 43 - (a - 12) * 1.6] : [28, 33];
// 13-18: ASSUMED linear interpolation between the age 12 range [36,43] and the age 19 range [28,33]; implemented as lo/hi lerp
const s3Draw = (a) => { let lo, hi; if (a >= 13 && a <= 18) { const t = (a - 12) / 7; lo = 36 + (28 - 36) * t; hi = 43 + (33 - 43) * t; } else [lo, hi] = s3Range(a); return lo + (hi - lo) * rng(); };

// ---- scale S1/S2 so the area weighted mean true yield = target
const areaOf = (p) => p.areaHa;
function meanShapeOfClass(c) { return agePmf[c].reduce((s, [a, p]) => s + p * shape(a), 0); }
function scaleFor(target) {
  const set = plots.filter((p) => INCL_IMM || p.ageClass !== 'immature');
  const A = set.reduce((s, p) => s + areaOf(p), 0);
  const m = set.reduce((s, p) => s + areaOf(p) * meanShapeOfClass(p.ageClass), 0) / A;
  return target / m;
}
const scen = {
  S1: { label: 'smallholder-like, mean 15.3, CV 0.3', draw: (p, sc) => sc * shape(drawAge(p.ageClass)) * lognormal1(0.3), scale: scaleFor(15.3) },
  S2: { label: 'large-company-like, mean 19.7, CV 0.25', draw: (p, sc) => sc * shape(drawAge(p.ageClass)) * lognormal1(0.25), scale: scaleFor(19.7) },
  S3: { label: 'top-company blocks, Monzon 2023 Fig. 4 approx (UNVERIFIED)', draw: (p) => s3Draw(drawAge(p.ageClass)), scale: 1 },
  S4: { label: 'honest claimers at exactly the cap', draw: null, scale: 1 },
};
const INFL = [0.10, 0.25, 0.50, 1.00];
const classes = ['young', 'prime', 'old'];
const bearing = plots.map((p, i) => ({ ...p, i })).filter((p) => p.ageClass !== 'immature');
const out = { meta: { N, seed: SEED, inclImmatureInScale: INCL_IMM, plotsRated: plots.length, plotsBearingClass: bearing.length, areaHaBearing: bearing.reduce((s, p) => s + p.areaHa, 0), scaleS1: scen.S1.scale, scaleS2: scen.S2.scale }, cells: [] };

for (const [sid, S] of Object.entries(scen)) {
  // simulate true production kg per plot, N replicates (shared across k and inflation levels)
  const truth = []; // truth[r][i]
  for (let r = 0; r < N; r++) {
    const t = new Array(plots.length).fill(0);
    for (const p of bearing) { if (S.draw) t[p.i] = p.areaHa * 1000 * S.draw(p, S.scale); }
    if (!S.draw) for (const p of bearing) t[p.i] = capByK[1].per[p.i]; // S4: exactly the k=1 cap
    truth.push(t);
  }
  const meanYield = truth.reduce((s, t) => s + bearing.reduce((u, p) => u + t[p.i], 0), 0) / N / out.meta.areaHaBearing / 1000;
  for (const k of KS) {
    const cap = capByK[k];
    const mk = (agg) => ({ honestAbove: 0, missed: Object.fromEntries(INFL.map((x) => [x, 0])), n: 0 });
    const portfolio = mk(); const perPlot = mk(); const byClass = Object.fromEntries(classes.map((c) => [c, mk()]));
    const ratios = [];
    for (let r = 0; r < N; r++) {
      const t = truth[r];
      // portfolio claim: all bearing plots in one manifest, cap = sum of caps (immature plots add 0 to both)
      const T = bearing.reduce((s, p) => s + t[p.i], 0);
      const C = cap.total;
      portfolio.n++; if (T > C) portfolio.honestAbove++;
      for (const x of INFL) if (T * (1 + x) <= C) portfolio.missed[x]++;
      ratios.push(T / C);
      // per plot claims
      for (const p of bearing) {
        const c = cap.per[p.i], tt = t[p.i];
        for (const m of [perPlot, byClass[p.ageClass]]) {
          m.n++; if (tt > c) m.honestAbove++;
          for (const x of INFL) if (tt * (1 + x) <= c) m.missed[x]++;
        }
      }
    }
    ratios.sort((a, b) => a - b);
    const q = (f) => ratios[Math.min(N - 1, Math.floor(f * N))];
    const pct = (m) => ({ falseReview: m.honestAbove / m.n, missed: Object.fromEntries(INFL.map((x) => [x, m.missed[x] / m.n])), n: m.n });
    out.cells.push({ scenario: sid, label: S.label, k, meanTrueYieldBearing: meanYield, portfolio: pct(portfolio), perPlot: pct(perPlot), byClass: Object.fromEntries(classes.map((c) => [c, pct(byClass[c])])), ratioTrueOverCap: { mean: ratios.reduce((a, b) => a + b, 0) / N, p05: q(0.05), p50: q(0.5), p95: q(0.95) } });
  }
}
console.log(JSON.stringify(out, null, 1));
