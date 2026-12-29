// Gas-cap rerun of the last 128 altered proofs (tail bytes 10176..10303 of the 10304 byte v2 fixture)
// plus 10 honest controls, against a local Anvil with a much higher gas cap than the original 5M.
// Usage: node gas-rerun.mjs --cap 30000000 [--out out/gas-rerun.json] [--rpc http://127.0.0.1:8545] [--verifier 0x...]
// Writes only a new result file; never overwrites out/proof-attacks.jsonl or any earlier result.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIX = path.join(HERE, '../../zk/fixtures');
const argv = process.argv.slice(2);
const val = (f, d) => { const i = argv.findIndex(a => a === f || a.startsWith(f + '=')); return i < 0 ? d : (argv[i].includes('=') ? argv[i].slice(argv[i].indexOf('=') + 1) : argv[i + 1]); };
const CAP = BigInt(val('--cap', '30000000'));
const RPC = val('--rpc', 'http://127.0.0.1:8545');
const VERIFIER = val('--verifier', '0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512');
const OUT = val('--out', 'out/gas-rerun.json');
const OUT_FILE = path.isAbsolute(OUT) ? OUT : path.join(HERE, OUT);
if (/proof-attacks|chain-results|soundness|mutants(-v1)?\.json/.test(OUT_FILE)) throw new Error('refusing to overwrite earlier result file');
if (existsSync(OUT_FILE)) throw new Error('result file already exists, use a new name: ' + OUT_FILE);

const ERRORS = {
  '0xeb73e0bd': 'ValueGeLimbMax()', '0x607be13e': 'ValueGeGroupOrder()', '0x20a33589': 'ValueGeFieldOrder()',
  '0xb2c952e2': 'InvertOfZero()', '0x24e8e742': 'NotPowerOfTwo()', '0x1f7ec5f0': 'ModExpFailed()',
  '0xed74ac0a': 'ProofLengthWrong()', '0xfa066593': 'PublicInputsLengthWrong()', '0x9fc3a218': 'SumcheckFailed()',
  '0xa5d82e8a': 'ShpleminiFailed()', '0x4ddaa5e5': 'PointAtInfinity()', '0xa2a2ac83': 'ConsistencyCheckFailed()',
  '0x835eb8f7': 'GeminiChallengeInSubgroup()',
};
const SELECTOR = '0xea50d0e4'; // verify(bytes,bytes32[])
const w32 = (n) => BigInt(n).toString(16).padStart(64, '0');
const enc = (proofHex, piHex) => {
  const p = proofHex.replace(/^0x/, ''), pi = piHex.replace(/^0x/, '');
  const pb = p.length / 2, words = pi.length / 64;
  const head = [w32(0x40), w32(0x40 + 32 + Math.ceil(pb / 32) * 32)];
  let body = w32(pb) + p.padEnd(Math.ceil(pb / 32) * 64, '0');
  body += w32(words);
  for (let i = 0; i < words; i++) body += pi.slice(i * 64, (i + 1) * 64).padStart(64, '0');
  return SELECTOR + head.join('') + body;
};

let rid = 1;
async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: rid++, method, params }),
  });
  const j = await r.json();
  if (j.error) { const e = new Error(j.error.message); e.code = j.error.code; e.data = j.error.data; throw e; }
  return j.result;
}

const proofHex = readFileSync(path.join(FIX, 'proof.hex'), 'utf8').trim();
const piHex = readFileSync(path.join(FIX, 'public_inputs.hex'), 'utf8').trim();
const proof = Buffer.from(proofHex.replace(/^0x/, ''), 'hex');
if (proof.length !== 10304) throw new Error('unexpected proof length ' + proof.length);

// Exactly the 128 tail-byte flips from test_byteFlips (pos 10176..10303, XOR 0x01).
const cases = [];
for (let pos = proof.length - 128; pos < proof.length; pos++) {
  const bad = Buffer.from(proof); bad[pos] ^= 1;
  cases.push({ id: `F${String(pos - (proof.length - 128)).padStart(3, '0')}`, kind: 'flip', pos, proof: '0x' + bad.toString('hex'), pi: '0x' + piHex.replace(/^0x/, '') });
}
// 10 honest controls: distinct prover salts when provided, else 10 repetitions of the committed honest fixture.
const extra = process.env.HONEST_CASES ? JSON.parse(readFileSync(process.env.HONEST_CASES, 'utf8')) : null;
for (let k = 0; k < 10; k++) {
  const h = extra?.[k] ?? { proof: '0x' + proofHex.replace(/^0x/, ''), pi: '0x' + piHex.replace(/^0x/, '') };
  cases.push({ id: `H${String(k).padStart(2, '0')}`, kind: 'honest-control', pos: null, proof: h.proof, pi: h.pi });
}

const results = [];
for (const c of cases) {
  const data = enc(c.proof, c.pi);
  const tx = { to: VERIFIER, data, gas: '0x' + CAP.toString(16) };
  let verified = false, result = '', err = '', raw = '';
  try {
    const out = await rpc('eth_call', [tx, 'latest']);
    verified = BigInt(out) === 1n;
    result = verified ? 'verify=true' : 'verify=false';
  } catch (e) {
    raw = typeof e.data === 'string' ? e.data : '';
    result = ERRORS[raw.slice(0, 10)] || (raw ? 'custom-revert ' + raw.slice(0, 10) : (e.message || 'rpc-error'));
    err = e.message || '';
  }
  let gasUsed = null, traceErr = '', failSubcalls = [], topError = '';
  try {
    const tr = await rpc('debug_traceCall', [tx, 'latest', { tracer: 'callTracer' }]);
    gasUsed = tr.gasUsed ? Number(BigInt(tr.gasUsed)) : null;
    topError = tr.error || tr.revertReason || '';
    const walk = (node, depth) => {
      if (node.error || node.revertReason) failSubcalls.push({ depth, to: node.to, type: node.type, gasUsed: node.gasUsed ? Number(BigInt(node.gasUsed)) : null, error: node.error || '', revertReason: node.revertReason || '' });
      for (const ch of node.calls || []) walk(ch, depth + 1);
    };
    walk(tr, 0);
  } catch (e) { traceErr = e.message || ''; }
  results.push({ id: c.id, kind: c.kind, pos: c.pos, cap: Number(CAP), verified, result, gasUsed, error: err || topError || '', rawRevert: raw, failingSubcalls: failSubcalls, traceErr });
  if (c.kind === 'honest-control' || Number(c.id.slice(1)) % 32 === 0 || Number(c.id.slice(1)) === 127) {
    console.error(c.id, c.kind, c.pos ?? '', result, 'gas', gasUsed, 'fails', failSubcalls.length);
  }
}
const summary = {
  cap: Number(CAP), verifier: VERIFIER, rpc: RPC,
  flips: results.filter(r => r.kind === 'flip').length,
  flipsVerified: results.filter(r => r.kind === 'flip' && r.verified).length,
  honestControls: results.filter(r => r.kind === 'honest-control').length,
  honestVerified: results.filter(r => r.kind === 'honest-control' && r.verified).length,
  resultsByError: Object.fromEntries(Object.entries(results.reduce((a, r) => { a[r.result] = (a[r.result] || 0) + 1; return a; }, {})).sort((a, b) => b[1] - a[1])),
  gasMinMaxFlips: (() => { const g = results.filter(r => r.kind === 'flip' && r.gasUsed != null).map(r => r.gasUsed); return [Math.min(...g), Math.max(...g)]; })(),
  gasHonest: results.filter(r => r.kind === 'honest-control' && r.gasUsed != null).map(r => r.gasUsed),
};
writeFileSync(OUT_FILE, JSON.stringify({ summary, results }, null, 2));
console.error('SUMMARY', JSON.stringify(summary));
