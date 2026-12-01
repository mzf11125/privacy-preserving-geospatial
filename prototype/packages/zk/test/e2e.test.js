// End to end against the Noir circuit (skipped when the circuit project, nargo or bb is absent).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, existsSync, mkdtempSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { buildWitness, toProverToml } from '../src/witness.js';
import { prove, verify, circuitAvailable } from '../src/prove.js';
import { loadContext, PROTO_ROOT } from '../src/context.js';
import { closeHash } from '../src/hash.js';

const tools = circuitAvailable() && spawnSync('nargo', ['--version']).status === 0 && existsSync(`${process.env.HOME}/.bb/bb`);
const corpus = JSON.parse(readFileSync(path.join(PROTO_ROOT, 'data/corpus/corpus.geojson'), 'utf8'));
const ring = (id) => corpus.features.find((f) => f.id === id).geometry.coordinates[0];
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'zk-e2e-'));
let ctx;
beforeAll(async () => { if (tools) ctx = await loadContext(); }, 60000);
afterAll(closeHash);

describe.skipIf(!tools)('circuit end to end', () => {
  it('proves and verifies a compliant plot; area_class is the 4th public input', async () => {
    const w = await buildWitness(ring('compliant-000'), ctx);
    const res = prove({ proverToml: toProverToml(w), workDir: tmp() });
    expect(res.ok).toBe(true);
    expect(verify({ proofDir: res.proofDir }).ok).toBe(true);
    const pub = readFileSync(path.join(res.proofDir, 'public_inputs'));
    expect(pub.length).toBe(5 * 32);
    expect(BigInt('0x' + pub.subarray(96, 128).toString('hex'))).toBe(w.public.areaClass);
    expect(BigInt('0x' + pub.subarray(128, 160).toString('hex'))).toBe(w.public.binding);
  }, 120000);

  it('verification fails when a public input (area_class) is altered', async () => {
    const w = await buildWitness(ring('compliant-000'), ctx);
    const res = prove({ proverToml: toProverToml(w), workDir: tmp() });
    expect(res.ok).toBe(true);
    const bad = tmp();
    const { cpSync, writeFileSync } = await import('node:fs');
    cpSync(res.proofDir, bad, { recursive: true });
    const pub = readFileSync(path.join(bad, 'public_inputs'));
    pub[127] ^= 1;
    writeFileSync(path.join(bad, 'public_inputs'), pub);
    expect(verify({ proofDir: bad }).ok).toBe(false);
  }, 120000);

  it('the prover cannot execute with a wrong area_class', async () => {
    const w = await buildWitness(ring('compliant-000'), ctx);
    w.public.areaClass = w.public.areaClass === 4n ? 3n : w.public.areaClass + 1n;
    expect(prove({ proverToml: toProverToml(w), workDir: tmp() })).toMatchObject({ ok: false, stage: 'execute' });
  }, 120000);

  it('the prover cannot execute for a plot with loss inside', async () => {
    const w = await buildWitness(ring('non_compliant-012'), ctx);
    expect(prove({ proverToml: toProverToml(w), workDir: tmp() })).toMatchObject({ ok: false, stage: 'execute' });
  }, 120000);
});
