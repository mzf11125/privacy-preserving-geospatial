// EVAL-B feasibility: independent re-measurement on Anvil (receipts), bytecode sizes, real v0.7 EntryPoint.
// Needs: anvil running, `forge build` in contracts/ and in eval/aa/. Output: results/eval/feasibility.json
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { encodeFunctionData, keccak256, toBytes, encodePacked, pad, toHex } from 'viem';
import { extractEvidenceBundle, rulesetVersionHash } from '@geotrace/core';
import { connect, artifact, WALLET_PARAMS, deploy, buildSettleOp, sendOp, fundEscrow } from '../scripts/lib/chain.mjs';
import { createOracle, loadLayers, oracleRulesetId } from '@paperb/oracle';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const ctx = await connect();
if (!ctx.local) throw new Error('local anvil only');
const art = (file, name, dir = 'contracts/out') => { const j = JSON.parse(readFileSync(root(`${dir}/${file}/${name}.json`), 'utf8')); return { abi: j.abi, bytecode: j.bytecode.object, deployed: j.deployedBytecode.object }; };
const size = (hex) => (hex.length - 2) / 2;
const sizes = {};
for (const [n, f] of [['PolicyWallet', 'PolicyWallet.sol'], ['Escrow', 'Escrow.sol'], ['MockEntryPoint', 'MockEntryPoint.sol'], ['PlotRegistry', 'PlotRegistry.sol'], ['AttestationLedger', 'AttestationLedger.sol']]) {
  const a = art(f, n); sizes[n] = { runtimeBytes: size(a.deployed), initcodeBytes: size(a.bytecode), eip170Limit: 24576, headroomBytes: 24576 - size(a.deployed) };
}
const realEPart = art('EntryPoint.sol', 'EntryPoint', 'eval/aa/out');
sizes.EntryPointV070_vendored = { runtimeBytes: size(realEPart.deployed), initcodeBytes: size(realEPart.bytecode), eip170Limit: 24576, headroomBytes: 24576 - size(realEPart.deployed), note: 'compiled here with via_ir, runs=1e6 like upstream config; deployed address on mainnet is 0x0000000071727De22E5E9d8BAf0edAc6f37da032 (UNVERIFIED here)' };

const pwA = art('PolicyWallet.sol', 'PolicyWallet'), mockA = art('MockEntryPoint.sol', 'MockEntryPoint'), escA = art('Escrow.sol', 'Escrow');
const abi = [...pwA.abi, ...escA.abi.filter((x) => x.type === 'error')];
const layers = loadLayers();
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const clean = corpus.find((f) => f.properties.id === 'compliant-001');
const oracleClient = { chainId: ctx.chainId, attestorAddress: ctx.oracle.address, signTypedData: (t) => ctx.oracle.signTypedData(t) };

const dep = {};
const balBefore = await ctx.pub.getBalance({ address: ctx.mill });
const realEP = await deploy(ctx, { abi: realEPart.abi, bytecode: realEPart.bytecode }); dep.realEntryPoint = realEP.gasUsed;
const mockEP = await deploy(ctx, mockA); dep.mockEntryPoint = mockEP.gasUsed;
const params = { ...WALLET_PARAMS, rulesetVersion: rulesetVersionHash(oracleRulesetId({ layers })) };
const mkWallet = async (epAddr) => {
  const w = await deploy(ctx, pwA, [epAddr, ctx.deployer.address, ctx.oracle.address, [ctx.mill], [1n], params]);
  const escrow = await ctx.pub.readContract({ address: w.address, abi: pwA.abi, functionName: 'escrow' });
  return { ...w, escrow };
};
const wReal = await mkWallet(realEP.address); dep.policyWalletPlusEscrow = wReal.gasUsed;
const wMock = await mkWallet(mockEP.address);
const wDirect = await mkWallet(mockEP.address);

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };
const oracleFor = (w) => createOracle({ chain: oracleClient, layers, datasetEpoch: 1, wallet: w.address, ttlSeconds: 3600 });
const oracles = new Map([[wReal, oracleFor(wReal)], [wMock, oracleFor(wMock)], [wDirect, oracleFor(wDirect)]]);
let ctr = 0;
async function prepare(w) {
  const escrowId = keccak256(toBytes(`feas-${ctr++}-${Date.now()}`));
  await ctx.wc.writeContract({ address: w.escrow, abi: escA.abi, functionName: 'fund', args: [escrowId], value: 10n ** 18n }).then((h) => ctx.pub.waitForTransactionReceipt({ hash: h }));
  const m = { escrowId, receiver: ctx.mill, amountWei: String(10n ** 17n), plots: [{ plot_id: 'c', geometry: clean.geometry }] };
  const r = await oracles.get(w).attest(m);
  if (!r.signed) throw new Error('unexpected refusal');
  return { settlement: { escrowId, payee: r.intent.payee.toLowerCase(), amount: BigInt(r.intent.amount), evidenceHash: r.evidenceHash }, verdict: r.verdict, sig: r.signature };
}
const N = 7;
const runs = { direct: [], mockEntryPoint: [], realEntryPoint_depositPrefund: [], realEntryPoint_walletPrefund: [] };

// direct owner call
for (let i = 0; i < N; i++) {
  const p = await prepare(wDirect);
  const h = await ctx.wc.writeContract({ address: wDirect.address, abi, functionName: 'settle', args: [p.settlement, p.verdict, p.sig] });
  runs.direct.push(Number((await ctx.pub.waitForTransactionReceipt({ hash: h })).gasUsed));
}
// repo's MockEntryPoint path
const mockStack = { pwAbi: pwA.abi, epAbi: mockA.abi, abi: [...abi, ...mockA.abi], entryPoint: mockEP.address, wallet: wMock.address };
for (let i = 0; i < N; i++) {
  const p = await prepare(wMock);
  const op = await buildSettleOp(ctx, mockStack, { settlement: p.settlement, verdict: p.verdict, oracleSig: p.sig });
  runs.mockEntryPoint.push(Number((await sendOp(ctx, mockStack, op)).gasUsed));
}
// REAL EntryPoint v0.7
const epAbi = realEPart.abi;
async function realOp(w, p) {
  const callData = encodeFunctionData({ abi: pwA.abi, functionName: 'settle', args: [p.settlement, p.verdict, p.sig] });
  const nonce = await ctx.pub.readContract({ address: realEP.address, abi: epAbi, functionName: 'getNonce', args: [w.address, 0n] });
  const op = { sender: w.address, nonce, initCode: '0x', callData, accountGasLimits: encodePacked(['uint128', 'uint128'], [400000n, 400000n]), preVerificationGas: 60000n, gasFees: encodePacked(['uint128', 'uint128'], [10n ** 9n, 10n ** 9n]), paymasterAndData: '0x', signature: '0x' };
  const h = await ctx.pub.readContract({ address: realEP.address, abi: epAbi, functionName: 'getUserOpHash', args: [op] });
  op.signature = await ctx.deployer.signMessage({ message: { raw: h } });
  return op;
}
const send = async (op) => { const h = await ctx.wc.writeContract({ address: realEP.address, abi: epAbi, functionName: 'handleOps', args: [[op], ctx.deployer.address] }); const r = await ctx.pub.waitForTransactionReceipt({ hash: h }); return { gas: Number(r.gasUsed), status: r.status }; };
// deposit prefund
await ctx.wc.writeContract({ address: realEP.address, abi: epAbi, functionName: 'depositTo', args: [wReal.address], value: 10n ** 18n }).then((h) => ctx.pub.waitForTransactionReceipt({ hash: h }));
for (let i = 0; i < N; i++) { const op = await realOp(wReal, await prepare(wReal)); const r = await send(op); if (r.status !== 'success') throw new Error('real EP op failed'); runs.realEntryPoint_depositPrefund.push(r.gas); }
// wallet prefund: drain deposit first by using a fresh wallet with ETH balance and no deposit
const wReal2 = await mkWallet(realEP.address); oracles.set(wReal2, oracleFor(wReal2));
await ctx.wc.sendTransaction({ to: wReal2.address, value: 10n ** 18n }).then((h) => ctx.pub.waitForTransactionReceipt({ hash: h }));
for (let i = 0; i < N; i++) { const op = await realOp(wReal2, await prepare(wReal2)); const r = await send(op); if (r.status !== 'success') throw new Error('real EP op (wallet prefund) failed'); runs.realEntryPoint_walletPrefund.push(r.gas); }
// verify that the settlement actually paid (success status alone does not prove the inner call succeeded)
const paid = (await ctx.pub.getBalance({ address: ctx.mill })) - balBefore;
const expectedPaid = 10n ** 17n * BigInt(N * 4);
if (paid !== expectedPaid) throw new Error(`payments moved ${paid} wei, expected ${expectedPaid}: an inner call failed silently`);

const summary = Object.fromEntries(Object.entries(runs).map(([k, v]) => [k, { median: med(v), min: Math.min(...v), max: Math.max(...v), runs: v }]));
const out = { chain: 'anvil 31337 (local, not a public network)', runsEach: N, receiptsGasUsed: summary, deploymentGas: Object.fromEntries(Object.entries(dep).map(([k, v]) => [k, Number(v)])), bytecodeSizes: sizes, millReceivedWei: String(paid), allPaymentsVerified: true,
  deltas: { realMinusMock_deposit: summary.realEntryPoint_depositPrefund.median - summary.mockEntryPoint.median, realMinusDirect_deposit: summary.realEntryPoint_depositPrefund.median - summary.direct.median, realMinusDirect_walletPrefund: summary.realEntryPoint_walletPrefund.median - summary.direct.median },
  caveat: 'Anvil, single machine. handleOps sent by the deployer (also beneficiary). No bundler/RPC overhead, no paymaster, no initCode, single op per bundle. Batching N ops amortises ~21k intrinsic + EntryPoint fixed costs.' };
mkdirSync(root('results/eval'), { recursive: true });
writeFileSync(root('results/eval/feasibility.json'), JSON.stringify(out, null, 1) + '\n');
console.log(JSON.stringify({ medians: Object.fromEntries(Object.entries(summary).map(([k, v]) => [k, v.median])), deltas: out.deltas, deploy: out.deploymentGas, sizes: Object.fromEntries(Object.entries(sizes).map(([k, v]) => [k, v.runtimeBytes])) }, null, 1));
