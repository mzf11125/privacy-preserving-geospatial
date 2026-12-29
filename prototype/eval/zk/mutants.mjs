// ZK-EVAL part 1b: mutation test of the circuit. One constraint removed or weakened per scratch copy.
// For each mutant: (1) the repo's own `nargo test` (81 tests, only for mutants that survive the cheats), (2) every cheating prover of cheats.mjs.
// "caught by tests" = at least one of the 42 tests fails. "exploit" = a cheat the real circuit rejects is accepted by the mutant.
import { cpSync, rmSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { loadContext, HERE, toml, closeHash } from './lib.mjs';
import { buildCheats } from './cheats.mjs';
const ex = promisify(execFile);
const SRC = path.join(HERE, 'work/ckt');
const M = [
  ['M01 drop the loss assertion', 'main.nr', '            assert(!(inside[j][i] & bits[t][b]));\n', ''],
  ['M02 drop the area class check', 'main.nr', '    assert_class(area_class, count);\n', ''],
  ['M03 drop class lower bound (count >= lo)', 'main.nr', '    assert(count >= lo);\n', ''],
  ['M04 drop non zero area', 'main.nr', '    assert(area2 != 0);\n', ''],
  ['M05 drop commitment check', 'main.nr', '    assert_eq(commitment(vx, vy, n, salt), c);\n', ''],
  ['M06 drop Merkle membership of the 16 tiles', 'main.nr', '        merkle::assert_member(r, key, words[t], paths[t]);\n', ''],
  ['M07 drop vertex < window bound', 'main.nr', '            assert(ax[k] < WINDOW_FP);\n            assert(ay[k] < WINDOW_FP);\n', ''],
  ['M08 drop vertex bit size (wrap check)', 'main.nr', '            rx.assert_max_bit_size::<13>();\n            ry.assert_max_bit_size::<13>();\n', ''],
  ['M09 drop zero padding check', 'main.nr', '            assert_eq(vx[k], 0);\n            assert_eq(vy[k], 0);\n', ''],
  ['M10 drop n >= 3', 'main.nr', '    assert(n_u >= 3);\n', ''],
  ['M11 drop n <= 16', 'main.nr', '    assert(n_u <= MAX_V);\n', ''],
  ['M12 drop n 5 bit range', 'main.nr', '    n.assert_max_bit_size::<5>();\n', ''],
  ['M13 drop epoch 32 bit range', 'main.nr', '    epoch.assert_max_bit_size::<32>();\n', ''],
  ['M14 drop tx0, ty0 < 4093', 'main.nr', '    assert((tx0 as u32) < 4093);\n    assert((ty0 as u32) < 4093);\n', ''],
  ['M15 drop area class 2 bit range', 'main.nr', '    area_class.assert_max_bit_size::<2>();\n', ''],
  ['M16 boundary no longer inside (on_edge false)', 'geometry.nr', 'let on_edge = active & zero & y_in & (xlo <= px) & (px <= xhi);', 'let on_edge = false;'],
  ['M17 crossing test ignores the straddle condition', 'geometry.nr', 'let straddle = a_above != b_above;', 'let straddle = true;'],
  ['M18 crossing side test fixed to pos', 'geometry.nr', '(if b_above { pos } else { neg })', 'pos'],
  ['M19 Merkle root comparison removed', 'merkle.nr', '    assert_eq(h, root);', ''],
  ['M20 leaf does not bind the key', 'merkle.nr', 'poseidon::hash([key, word])', 'poseidon::hash([0, word])'],
  ['M21 Morton key swaps x and y', 'merkle.nr', 'key += (xb[i] as Field) * pw;\n        pw *= 2;\n        key += (yb[i] as Field) * pw;', 'key += (yb[i] as Field) * pw;\n        pw *= 2;\n        key += (xb[i] as Field) * pw;'],
  ['M23 drop class upper bound (count < hi)', 'main.nr', '    assert(count < hi);\n', ''],
  ['M24 class upper bound fixed to 1025', 'main.nr', '            hi = CLASS_BOUNDS[i + 1];', '            hi = 1025;'],
  ['M25 window tile index uses 2 tiles per row', 'main.nr', 'let t = (j / 8) * 4 + (i / 8);', 'let t = (j / 8) * 2 + (i / 8);'],
  ['M26 Morton key tile row uses t / 3', 'main.nr', 'ty0 + (t / 4) as Field', 'ty0 + (t / 3) as Field'],
  ['M27 vertex cap raised to 17', 'main.nr', 'global MAX_V: u32 = 16;', 'global MAX_V: u32 = 17;'],
  ['M28 drop polygon simplicity check', 'main.nr', '    geometry::assert_simple(ax, ay, n_u);\n', ''],
  ['M29 drop binding 253 bit range', 'main.nr', '    binding.assert_max_bit_size::<253>();\n', ''],
  ['M30 drop window origin 12 bit range', 'main.nr', '    tx0.assert_max_bit_size::<12>();\n    ty0.assert_max_bit_size::<12>();\n', ''],
  ['M22 Merkle path direction ignored', 'merkle.nr', 'let l = if idx[i] { sib } else { h };\n        let rr = if idx[i] { h } else { sib };', 'let l = h;\n        let rr = sib;'],
];
// Choose mutants by id: --only=M04,M10 or --only M04,M10 (ONLY env var also works).
// Results always go to out/mutants-v3.json by default, never overwriting the earlier result files.
const argv = process.argv.slice(2);
const argVal = (flag) => {
  const i = argv.findIndex(a => a === flag || a.startsWith(flag + '='));
  if (i < 0) return null;
  return argv[i].includes('=') ? argv[i].slice(argv[i].indexOf('=') + 1) : argv[i + 1];
};
const onlyArg = argVal('--only') || process.env.ONLY;
const only = onlyArg ? new Set(onlyArg.split(',').map(s => s.trim()).filter(Boolean)) : null;
const outArg = argVal('--out') || 'out/mutants-v3.json';
if (/(^|\/)mutants(-v1)?\.json$/.test(outArg)) throw new Error('refusing to overwrite earlier result file: ' + outArg);
const OUT_FILE = path.isAbsolute(outArg) ? outArg : path.join(HERE, outArg);
const ctx = await loadContext();
const cheats = await buildCheats(ctx);
const out = [];
async function run(cmd, args, cwd) { try { const r = await ex(cmd, args, { cwd, maxBuffer: 1 << 28 }); return { ok: true, out: r.stdout + r.stderr }; } catch (e) { return { ok: false, out: (e.stdout || '') + (e.stderr || '') }; } }
async function one([name, file, oldS, newS]) {
  const id = name.split(' ')[0];
  const dir = path.join(HERE, 'work/mut', id);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(path.dirname(dir), { recursive: true });
  cpSync(SRC, dir, { recursive: true, filter: (p) => !/target|Prover_/.test(p) });
  const f = path.join(dir, 'src', file); const t = readFileSync(f, 'utf8');
  if (!t.includes(oldS)) return { id, name, result: 'MUTATION-NOT-APPLIED' };
  writeFileSync(f, t.replace(oldS, newS));
  const comp = await run('nice', ['-n', '10', 'nargo', 'compile'], dir);
  if (!comp.ok) return { id, name, result: 'DOES-NOT-COMPILE', err: comp.out.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 300) };
  const exploits = [], wrongRejects = [];
  for (const c of cheats) {
    const pn = `Prover_${c.id}`; writeFileSync(path.join(dir, pn + '.toml'), toml(c.w));
    const r = await run('nice', ['-n', '10', 'nargo', 'execute', '--prover-name', pn, `w_${c.id}`], dir);
    rmSync(path.join(dir, pn + '.toml'), { force: true }); rmSync(path.join(dir, 'target', `w_${c.id}.gz`), { force: true });
    if (r.ok && !c.expect.startsWith('accept') && c.expect !== 'info') exploits.push(c.id);
    if (!r.ok && c.expect === 'accept') wrongRejects.push(c.id);
  }
  // unit tests only for mutants the cheat suite did not kill (cost: a full nargo test is about 5 minutes)
  let failed = [], passed = null, testsRun = false;
  if ((exploits.length === 0 && wrongRejects.length === 0) || process.env.ALL_TESTS) {
    testsRun = true;
    const tests = await run('nice', ['-n', '10', 'nargo', 'test', '--test-threads', '2'], dir);
    const txt = tests.out.replace(/\x1b\[[0-9;]*m/g, '');
    failed = [...txt.matchAll(/Testing (\S+) \.\.\. FAIL/g)].map(m => m[1].replace('tests::', ''));
    passed = (txt.match(/(\d+) tests? passed/) || [])[1];
  }
  rmSync(path.join(dir, 'target'), { recursive: true, force: true });
  return { id, name, result: 'APPLIED', killedByCheats: exploits.length > 0 || wrongRejects.length > 0, wrongRejects, testsRun, testsFailed: failed.length, failedTests: failed, testsPassedLine: passed, caughtByTests: testsRun ? failed.length > 0 : null, exploitsAccepted: exploits, survived: failed.length === 0 && exploits.length === 0 && wrongRejects.length === 0 };
}
const list = M.filter(m => !only || only.has(m[0].split(' ')[0]));
let idx = 0;
async function worker() { while (idx < list.length) { const m = list[idx++]; const r = await one(m); out.push(r); console.error(r.id, r.result, r.caughtByTests === undefined ? '' : `tests failed ${r.testsFailed}`, (r.exploitsAccepted || []).join(','), r.survived ? 'SURVIVED' : ''); } }
await worker();
const prev = existsSync(OUT_FILE) ? JSON.parse(readFileSync(OUT_FILE, 'utf8')).filter(p => !out.some(o => o.id === p.id)) : [];
const merged = [...prev, ...out.map(o => ({ ...o, v3: true }))].sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(OUT_FILE, JSON.stringify(merged, null, 2));
await closeHash();
