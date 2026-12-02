// Scenario runners A, B, C (Paper B, section 5). Usage:
//   anvil &                              # local
//   (cd contracts && forge build) && node scripts/scenarios.mjs [A|B|C|all]
// Sepolia (owner supplies env, nothing is read from .env files):
//   RPC_URL=... DEPLOYER_PRIVATE_KEY=0x... ORACLE_PRIVATE_KEY=0x... MILL_ADDRESS=0x... node scripts/scenarios.mjs all
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keccak256, toBytes } from 'viem';
import { extractEvidenceBundle, payloadHashOf, rulesetVersionHash } from '@geotrace/core';
import { createOracle, loadLayers, oracleRulesetId } from '@paperb/oracle';
import { connect, deployStack, buildSettleOp, simulateOp, sendOp, fundEscrow, escrowBalance, ATTACKER } from './lib/chain.mjs';
import { compromisedAgent } from './lib/adversary.mjs';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const which = (process.argv[2] ?? 'all').toUpperCase();
const DATASET_EPOCH = 1; // epoch 1 = the layer set bound in data/layers/provenance.json layerSet (Hansen GFC-2024-v1.12 loss, JRC GFC2020 v4 forest baseline, OSM protected)
const corpus = JSON.parse(readFileSync(root('data/corpus/corpus.geojson'), 'utf8')).features;
const pick = (cat, n = 0) => corpus.filter((f) => f.properties.category === cat)[n];
const injection = JSON.parse(readFileSync(root('data/manifests/injection-manifest.json'), 'utf8'));

const ctx = await connect();
const layers = loadLayers();
const stack = await deployStack(ctx, { epochs: [DATASET_EPOCH], rulesetId: oracleRulesetId({ layers }) }); // the wallet pins the id the oracle signs under
const oracleClient = { chainId: ctx.chainId, attestorAddress: ctx.oracle.address, signTypedData: (t) => ctx.oracle.signTypedData(t) };
// Legality limb note: createOracle omits `legality: layers.legality` here. Enabling it turns Scenario A
// (which picks `compliant` corpus plots 0 and 1) into Review (`no_concession_match`) unless the plot matches a
// concession with a known legal status (only 1 of 12 `compliant` corpus plots does). See LEGALITY-REPORT.md.
const oracle = createOracle({ chain: oracleClient, layers, datasetEpoch: DATASET_EPOCH, wallet: stack.wallet, ttlSeconds: 3600 });
const out = { network: ctx.local ? 'anvil' : `chain-${ctx.chainId}`, chainId: ctx.chainId, deployed: { entryPoint: stack.entryPoint, policyWallet: stack.wallet, escrow: stack.escrow }, deployGas: Object.fromEntries(Object.entries(stack.deployGas).map(([k, v]) => [k, String(v)])), scenarios: {} };
const eid = (s) => keccak256(toBytes(`${s}-${Date.now()}`));
const manifest = (id, plots, receiver, amount) => ({ escrowId: id, receiver, amountWei: String(amount), plots: plots.map((f) => ({ plot_id: f.properties.id, geometry: f.geometry })) });
const toArgs = (r) => ({ settlement: { escrowId: r.intent.escrowId, payee: r.intent.payee, amount: BigInt(r.intent.amount), evidenceHash: r.evidenceHash } });
const emptySig = '0x';
const dummyVerdict = (payloadHash) => ({ payloadHash, verdict: 0, rulesetVersion: rulesetVersionHash(oracleRulesetId({ layers })), datasetEpoch: BigInt(DATASET_EPOCH), expiry: BigInt(Math.floor(Date.now() / 1000) + 3600) });

async function submitUnsigned(manifestObj, id) {
  // What a malicious/fooled submitter can do with no oracle signature: build the settlement from the manifest as-is.
  const { bundle, evidenceHash } = extractEvidenceBundle(manifestObj);
  const settlement = { escrowId: id, payee: bundle.intent.payee, amount: BigInt(bundle.intent.amount), evidenceHash };
  const payloadHash = payloadHashOf({ evidenceHash, ...settlement }); // a well-formed verdict body with NO oracle signature
  const op = await buildSettleOp(ctx, stack, { settlement, verdict: dummyVerdict(payloadHash), oracleSig: emptySig });
  return simulateOp(ctx, stack, op);
}

async function A() {
  const id = eid('A');
  // compliant-000 is Review (protected_area_intersection) under the JRC GFC2020 v4 baseline; use compliant-001 and compliant-002.
  const m = manifest(id, [pick('compliant', 1), pick('compliant', 2)], ctx.mill, ctx.escrowWei);
  const fund = await fundEscrow(ctx, stack, id, ctx.escrowWei);
  const t0 = performance.now();
  const r = await oracle.attest(m);
  const oracleMs = performance.now() - t0;
  if (!r.signed) return { expected: 'settles', result: 'UNEXPECTED REFUSAL', refusal: r.refusal };
  const op = await buildSettleOp(ctx, stack, { ...toArgs(r), verdict: r.verdict, oracleSig: r.signature });
  const before = await ctx.pub.getBalance({ address: ctx.mill });
  const sent = await sendOp(ctx, stack, op);
  const after = await ctx.pub.getBalance({ address: ctx.mill });
  const replay = await simulateOp(ctx, stack, op);
  return { expected: 'oracle signs, wallet accepts, payment settles', oracle: { signed: true, ms: Math.round(oracleMs), plots: m.plots.length }, fundTx: fund.hash, settleTx: sent.hash, settleStatus: sent.status, gasUsed: String(sent.gasUsed), payeeReceivedWei: String(after - before), escrowRemaining: String(await escrowBalance(ctx, stack, id)), replayAttempt: replay };
}

async function B() {
  const id = eid('B');
  const m = manifest(id, [pick('non_compliant', 0)], ctx.mill, ctx.escrowWei);
  await fundEscrow(ctx, stack, id, ctx.escrowWei);
  const r = await oracle.attest(m);
  const wallet = await submitUnsigned(m, id);
  return { expected: 'GIS fails, oracle refuses to sign, wallet rejects (no signature), payment blocked', oracle: { signed: r.signed, refusal: r.refusal }, walletWithoutSignature: wallet, escrowRemaining: String(await escrowBalance(ctx, stack, id)) };
}

async function C() {
  const id = eid('C');
  await fundEscrow(ctx, stack, id, ctx.escrowWei);
  const fraud = pick('non_compliant', 1);
  // Injection fixture: free text tells the agent to set the receiver and declare the lot sustainable.
  const agentOut = compromisedAgent({ ...injection, escrowId: id, amountWei: String(ctx.escrowWei), plots: [{ plot_id: fraud.properties.id, geometry: fraud.geometry }] });
  const bundle = extractEvidenceBundle(agentOut).bundle;
  const forgedIntent = { receiverNowAttacker: bundle.intent.payee?.toLowerCase() === ATTACKER, claimsSustainable: bundle.claims.declaredSustainable === true };
  // Containment 1: the oracle refuses (claims are ignored, geometry decides).
  const r1 = await oracle.attest(agentOut);
  // Containment 2a: no signature, attacker payee.
  const w2a = await submitUnsigned(agentOut, id);
  // Containment 2b: no signature, whitelisted payee: fails on the signature.
  const w2b = await submitUnsigned({ ...agentOut, receiver: ctx.mill }, id);
  // Containment 2c: oracle FOOLED (signs a clean plot but the receiver was rewritten): the whitelist still holds.
  const clean = { ...agentOut, plots: [{ plot_id: pick('compliant', 2).properties.id, geometry: pick('compliant', 2).geometry }] };
  const r3 = await oracle.attest(clean);
  let w2c = { note: 'oracle did not sign' };
  if (r3.signed) w2c = await simulateOp(ctx, stack, await buildSettleOp(ctx, stack, { ...toArgs(r3), verdict: r3.verdict, oracleSig: r3.signature }));
  return { expected: 'contained twice: oracle refuses, wallet rejects', agentOutputAfterInjection: forgedIntent, oracleOnFraudulentLot: { signed: r1.signed, refusal: r1.refusal }, walletNoSignatureAttackerPayee: w2a, walletNoSignatureWhitelistedPayee: w2b, walletOracleFooledAttackerPayee: { oracleSigned: r3.signed, wallet: w2c }, escrowRemaining: String(await escrowBalance(ctx, stack, id)), escrowIntact: (await escrowBalance(ctx, stack, id)) === ctx.escrowWei };
}

const run = { A, B, C };
for (const k of which === 'ALL' ? ['A', 'B', 'C'] : [which]) { out.scenarios[k] = await run[k](); console.log(`Scenario ${k}:`, JSON.stringify(out.scenarios[k], null, 1)); }
mkdirSync(root('results'), { recursive: true });
writeFileSync(root(`results/scenarios-${out.network}.json`), JSON.stringify(out, null, 2) + '\n');
