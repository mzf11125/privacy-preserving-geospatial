// Gas per settlement, measured on a local chain (anvil) or any RPC supplied via env (see scenarios.mjs).
// Run: node scripts/measure-gas.mjs        Output: results/gas-<network>.json
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keccak256, toBytes } from 'viem';
import { createOracle, loadLayers, oracleRulesetId } from '@paperb/oracle';
import { connect, deployStack, buildSettleOp, sendOp, fundEscrow } from './lib/chain.mjs';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
// compliant-000, -004, -008 are Review (protected_area_intersection) under JRC GFC2020 v4; exclude them so all runs settle.
const JRC_REVIEW = new Set(['compliant-000', 'compliant-004', 'compliant-008']);
const good = corpus.filter((f) => f.properties.category === 'compliant' && !JRC_REVIEW.has(f.properties.id));
const N = Number(process.argv[2] ?? 5);

const ctx = await connect();
const gasLayers = loadLayers();
const stack = await deployStack(ctx, { epochs: [1], rulesetId: oracleRulesetId({ layers: gasLayers }) });
const chain = { chainId: ctx.chainId, attestorAddress: ctx.oracle.address, signTypedData: (t) => ctx.oracle.signTypedData(t) };
const oracle = createOracle({ chain, layers: gasLayers, datasetEpoch: 1, wallet: stack.wallet });

const rows = [];
for (let i = 0; i < N; i++) {
  const id = keccak256(toBytes(`gas-${i}-${Date.now()}`));
  const m = { escrowId: id, receiver: ctx.mill, amountWei: String(ctx.escrowWei / 10n), plots: [{ plot_id: good[i % good.length].properties.id, geometry: good[i % good.length].geometry }] };
  await fundEscrow(ctx, stack, id, ctx.escrowWei);
  const r = await oracle.attest(m);
  const settlement = { escrowId: r.intent.escrowId, payee: r.intent.payee, amount: BigInt(r.intent.amount), evidenceHash: r.evidenceHash };
  const viaEntryPoint = await sendOp(ctx, stack, await buildSettleOp(ctx, stack, { settlement, verdict: r.verdict, oracleSig: r.signature }));
  // second attestation, settled by the owner directly (no userOp), for the path without the mock EntryPoint
  const id2 = keccak256(toBytes(`gas2-${i}-${Date.now()}`));
  await fundEscrow(ctx, stack, id2, ctx.escrowWei);
  const r2 = await oracle.attest({ ...m, escrowId: id2 });
  const hash = await ctx.wc.writeContract({ address: stack.wallet, abi: stack.pwAbi, functionName: 'settle', args: [{ escrowId: id2, payee: r2.intent.payee, amount: BigInt(r2.intent.amount), evidenceHash: r2.evidenceHash }, r2.verdict, r2.signature] });
  const rc = await ctx.pub.waitForTransactionReceipt({ hash });
  rows.push({ run: i, viaMockEntryPoint: Number(viaEntryPoint.gasUsed), direct: Number(rc.gasUsed) });
  console.log(rows.at(-1));
}
const verifyOnly = await ctx.pub.estimateContractGas({ address: stack.wallet, abi: stack.pwAbi, functionName: 'isValidVerdictSignature', args: [(await oracle.attest({ escrowId: `0x${'01'.repeat(32)}`, receiver: ctx.mill, amountWei: '1', plots: [{ plot_id: 'g', geometry: good[0].geometry }] })).verdict, '0x'], account: ctx.deployer }).catch(() => null);
const med = (k) => { const s = rows.map((r) => r[k]).sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
const out = {
  network: ctx.local ? 'anvil' : `chain-${ctx.chainId}`, runs: N, rows,
  medianGas: { viaMockEntryPoint: med('viaMockEntryPoint'), direct: med('direct') },
  deployGas: Object.fromEntries(Object.entries(stack.deployGas).map(([k, v]) => [k, Number(v)])),
  notes: [
    'gasUsed is from transaction receipts and includes the 21000 intrinsic cost. viaMockEntryPoint uses the MockEntryPoint of this repo, NOT the canonical ERC-4337 EntryPoint, so it omits bundler overhead and EntryPoint gas accounting.',
    'First settlement of a fresh wallet pays cold SSTOREs for consumed[] and escrow balance; later runs show the same because every run uses a new payloadHash and escrow id.',
    'Anvil gas equals EVM gas of the same bytecode; USD cost needs a gas price and ETH price, which are assumptions: see usdGrid.',
  ],
};
const gwei = [1, 10, 30]; const ethUsd = Number(process.env.ETH_USD_ASSUMPTION ?? 3000);
out.usdGrid = { assumption: `ETH = ${ethUsd} USD (ASSUMPTION, override with ETH_USD_ASSUMPTION); gas prices are ASSUMED round numbers, not market data`, rows: gwei.map((g) => ({ gwei: g, viaMockEntryPointUsd: +(out.medianGas.viaMockEntryPoint * g * 1e-9 * ethUsd).toFixed(4), directUsd: +(out.medianGas.direct * g * 1e-9 * ethUsd).toFixed(4) })) };
out.verifyOnlyEstimateGas = verifyOnly === null ? null : Number(verifyOnly);
mkdirSync(root('results'), { recursive: true });
writeFileSync(root(`results/gas-${out.network}.json`), JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ medianGas: out.medianGas, verifyOnlyEstimateGas: out.verifyOnlyEstimateGas, usdGrid: out.usdGrid.rows }, null, 1));
