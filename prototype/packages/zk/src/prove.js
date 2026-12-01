// Wrappers around nargo (execute) and bb (prove, verify) for the circuit project.
import { spawnSync } from 'node:child_process';
import { writeFileSync, rmSync, mkdirSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_CIRCUIT_DIR = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../../../zk/spatial_noloss');
const BB = process.env.BB_BIN || `${process.env.HOME}/.bb/bb`;
const NARGO = process.env.NARGO_BIN || 'nargo';

function run(cmd, args, cwd) {
  const t = performance.now();
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
  const ms = Math.round(performance.now() - t);
  if (r.error) throw new Error(`${cmd} failed to start: ${r.error.message}`);
  return { ok: r.status === 0, ms, stdout: r.stdout, stderr: r.stderr, status: r.status };
}

export function circuitAvailable(dir = DEFAULT_CIRCUIT_DIR) {
  return existsSync(path.join(dir, 'Nargo.toml'));
}

/** nargo compile + execute with the given Prover.toml text, then bb write_vk + prove. Returns timings and file paths. */
export function prove({ proverToml, circuitDir = DEFAULT_CIRCUIT_DIR, workDir, verifierTarget = 'evm' }) {
  if (!circuitAvailable(circuitDir)) throw new Error(`circuit project not found at ${circuitDir}`);
  mkdirSync(workDir, { recursive: true });
  // nargo reads <proverName>.toml from the package root; use a unique name and remove it afterwards.
  const proverName = `Prover_zk_tiles_${process.pid}`;
  const proverPath = path.join(circuitDir, `${proverName}.toml`);
  writeFileSync(proverPath, proverToml);
  writeFileSync(path.join(workDir, 'Prover.toml'), proverToml);
  const name = readFileSync(path.join(circuitDir, 'Nargo.toml'), 'utf8').match(/name\s*=\s*"([^"]+)"/)[1];
  const target = path.join(circuitDir, 'target');
  const out = { timings: {} };
  const witnessName = `w_${process.pid}`;

  let r;
  try { r = run(NARGO, ['execute', '--prover-name', proverName, witnessName], circuitDir); } finally { rmSync(proverPath, { force: true }); }
  out.timings.nargoExecuteMs = r.ms;
  if (!r.ok) return { ok: false, stage: 'execute', stderr: r.stderr, ...out };

  const bytecode = path.join(target, `${name}.json`);
  const witness = path.join(target, `${witnessName}.gz`);
  const proofDir = path.join(workDir, 'proof');
  mkdirSync(proofDir, { recursive: true });
  r = run(BB, ['write_vk', '--scheme', 'ultra_honk', '-t', verifierTarget, '-b', bytecode, '-o', proofDir], circuitDir);
  out.timings.writeVkMs = r.ms;
  if (!r.ok) return { ok: false, stage: 'write_vk', stderr: r.stderr, ...out };
  r = run(BB, ['prove', '--scheme', 'ultra_honk', '-t', verifierTarget, '-b', bytecode, '-w', witness, '-k', path.join(proofDir, 'vk'), '-o', proofDir], circuitDir);
  out.timings.proveMs = r.ms;
  if (!r.ok) return { ok: false, stage: 'prove', stderr: r.stderr, ...out };
  return { ok: true, proofDir, files: readdirSync(proofDir), ...out };
}

/** bb verify on a proof directory produced by prove(). */
export function verify({ proofDir, verifierTarget = 'evm' }) {
  const r = run(BB, ['verify', '--scheme', 'ultra_honk', '-t', verifierTarget,
    '-k', path.join(proofDir, 'vk'), '-p', path.join(proofDir, 'proof'), '-i', path.join(proofDir, 'public_inputs')], proofDir);
  return { ok: r.ok, ms: r.ms, stderr: r.stderr, stdout: r.stdout };
}
