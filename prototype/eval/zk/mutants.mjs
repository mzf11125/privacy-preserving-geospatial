// ZK-EVAL part 1b: mutation test of the circuit. One constraint removed or weakened per scratch copy.
// For each mutant: (1) the repo's own `nargo test` (42 tests), (2) every cheating prover of cheats.mjs.
// "caught by tests" = at least one of the 42 tests fails. "exploit" = a cheat the real circuit rejects is accepted by the mutant.
import { cpSync, rmSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import { loadContext, HERE, toml, closeHash } from './lib.mjs';
import { buildCheats } from './cheats.mjs';
const ex = promisify(execFile);
const SRC = path.join(HERE, 'work/ckt');
const M = [
  ['M01 drop the loss assertion', 'main.nr', '            assert(!(inside[j][i] & bits[t][b]));\n', ''],
  ['M02 drop count == n_cells', 'main.nr', '    assert_eq(count as Field, n_cells);\n', ''],
  ['M03 drop n_cells >= 1', 'main.nr', '    assert((n_cells as u32) >= 1);\n', ''],
  ['M04 drop non zero area', 'main.nr', '    assert(area2 != 0);\n', ''],
  ['M05 drop commitment check', 'main.nr', '    assert_eq(commitment(vx, vy, n, salt), c);\n', ''],
  ['M06 drop Merkle membership of the 4 tiles', 'main.nr', '        merkle::assert_member(r, key, words[t], paths[t]);\n', ''],
  ['M07 drop vertex < window bound', 'main.nr', '            assert(ax[k] < WINDOW_FP);\n            assert(ay[k] < WINDOW_FP);\n', ''],
  ['M08 drop vertex bit size (wrap check)', 'main.nr', '            rx.assert_max_bit_size::<12>();\n            ry.assert_max_bit_size::<12>();\n', ''],
  ['M09 drop zero padding check', 'main.nr', '            assert_eq(vx[k], 0);\n            assert_eq(vy[k], 0);\n', ''],
  ['M10 drop n >= 3', 'main.nr', '    assert(n_u >= 3);\n', ''],
  ['M11 drop n <= 8', 'main.nr', '    assert(n_u <= MAX_V);\n', ''],
  ['M12 drop n 4 bit range', 'main.nr', '    n.assert_max_bit_size::<4>();\n', ''],
  ['M13 drop epoch 32 bit range', 'main.nr', '    epoch.assert_max_bit_size::<32>();\n', ''],
  ['M14 drop tx0, ty0 < 4095', 'main.nr', '    assert((tx0 as u32) < 4095);\n    assert((ty0 as u32) < 4095);\n', ''],
  ['M15 drop n_cells 9 bit range', 'main.nr', '    n_cells.assert_max_bit_size::<9>();\n', ''],
  ['M16 boundary no longer inside (on_edge false)', 'geometry.nr', 'let on_edge = active & zero & y_in & (xlo <= px) & (px <= xhi);', 'let on_edge = false;'],
  ['M17 crossing test ignores the straddle condition', 'geometry.nr', 'let straddle = a_above != b_above;', 'let straddle = true;'],
  ['M18 crossing side test fixed to pos', 'geometry.nr', '(if b_above { pos } else { neg })', 'pos'],
  ['M19 Merkle root comparison removed', 'merkle.nr', '    assert_eq(h, root);', ''],
  ['M20 leaf does not bind the key', 'merkle.nr', 'poseidon::hash([key, word])', 'poseidon::hash([0, word])'],
  ['M21 Morton key swaps x and y', 'merkle.nr', 'key += (xb[i] as Field) * pw;\n        pw *= 2;\n        key += (yb[i] as Field) * pw;', 'key += (yb[i] as Field) * pw;\n        pw *= 2;\n        key += (xb[i] as Field) * pw;'],
  ['M22 Merkle path direction ignored', 'merkle.nr', 'let l = if idx[i] { sib } else { h };\n        let rr = if idx[i] { h } else { sib };', 'let l = h;\n        let rr = sib;'],
];
const only = process.env.ONLY ? new Set(process.env.ONLY.split(',')) : null;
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
  const comp = await run('nargo', ['compile'], dir);
  if (!comp.ok) return { id, name, result: 'DOES-NOT-COMPILE', err: comp.out.replace(/\x1b\[[0-9;]*m/g, '').slice(0, 300) };
  const tests = await run('nargo', ['test'], dir);
  const txt = tests.out.replace(/\x1b\[[0-9;]*m/g, '');
  const failed = [...txt.matchAll(/Testing (\S+) \.\.\. FAIL/g)].map(m => m[1].replace('tests::', ''));
  const passed = (txt.match(/(\d+) tests? passed/) || [])[1];
  const exploits = [], baseline = [];
  for (const c of cheats) {
    const pn = `Prover_${c.id}`; writeFileSync(path.join(dir, pn + '.toml'), toml(c.w));
    const r = await run('nargo', ['execute', '--prover-name', pn, `w_${c.id}`], dir);
    rmSync(path.join(dir, pn + '.toml'), { force: true });
    if (r.ok && !c.expect.startsWith('accept') && c.expect !== 'info') exploits.push(c.id);
  }
  return { id, name, result: 'APPLIED', testsFailed: failed.length, failedTests: failed, testsPassedLine: passed, caughtByTests: failed.length > 0, exploitsAccepted: exploits };
}
const list = M.filter(m => !only || only.has(m[0].split(' ')[0]));
let idx = 0;
async function worker() { while (idx < list.length) { const m = list[idx++]; const r = await one(m); out.push(r); console.error(r.id, r.result, r.caughtByTests === undefined ? '' : `tests failed ${r.testsFailed}`, (r.exploitsAccepted || []).join(',')); } }
await Promise.all([worker(), worker(), worker()]);
out.sort((a, b) => a.id.localeCompare(b.id));
writeFileSync(path.join(HERE, 'out/mutants.json'), JSON.stringify(out, null, 2));
await closeHash();
