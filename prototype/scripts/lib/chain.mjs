// Shared chain helpers for the scenario and measurement scripts. Reads ONLY process.env (never .env files).
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createPublicClient, createWalletClient, http, defineChain, getAddress, encodeFunctionData, decodeErrorResult } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { rulesetVersionHash, yieldRulesetId } from '@geotrace/core';

const OUT = fileURLToPath(new URL('../../contracts/out/', import.meta.url));
export const artifact = (file, name) => { const j = JSON.parse(readFileSync(`${OUT}${file}/${name}.json`, 'utf8')); return { abi: j.abi, bytecode: j.bytecode.object }; };

// Public anvil dev keys (documented in the Anvil README). Only ever used when the RPC reports chain 31337.
const ANVIL = [
  '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80',
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d',
  '0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a',
];
export const ATTACKER = '0x000000000000000000000000000000000000bad0';

/**
 * Env: RPC_URL (default http://127.0.0.1:8545).
 * On chain 31337 every key/address defaults to a public anvil account.
 * On any other chain (Sepolia) the owner must supply: DEPLOYER_PRIVATE_KEY, ORACLE_PRIVATE_KEY, MILL_ADDRESS.
 * ESCROW_WEI per scenario (default 1e15 on public nets, 1e18 on anvil).
 */
export async function connect(env = process.env) {
  const rpc = env.RPC_URL || 'http://127.0.0.1:8545';
  const probe = createPublicClient({ transport: http(rpc) });
  const chainId = await probe.getChainId().catch(() => { throw new Error(`No RPC at ${rpc}. Start anvil (anvil) or set RPC_URL.`); });
  const local = chainId === 31337;
  const need = (k, dflt) => { const v = env[k] ?? (local ? dflt : undefined); if (!v) throw new Error(`Chain ${chainId}: set ${k} in the environment.`); return v; };
  const chain = defineChain({ id: chainId, name: local ? 'anvil' : `chain-${chainId}`, nativeCurrency: { name: 'Ether', symbol: 'ETH', decimals: 18 }, rpcUrls: { default: { http: [rpc] } } });
  const deployer = privateKeyToAccount(need('DEPLOYER_PRIVATE_KEY', ANVIL[0]));
  const oracle = privateKeyToAccount(need('ORACLE_PRIVATE_KEY', ANVIL[1]));
  const mill = getAddress(need('MILL_ADDRESS', privateKeyToAccount(ANVIL[2]).address));
  const pub = createPublicClient({ chain, transport: http(rpc) });
  const wc = createWalletClient({ chain, account: deployer, transport: http(rpc) });
  const escrowWei = BigInt(env.ESCROW_WEI ?? (local ? 10n ** 18n : 10n ** 15n));
  return { pub, wc, chainId, local, deployer, oracle, mill, escrowWei, rpc };
}

export async function deploy(ctx, art, args = []) {
  const hash = await ctx.wc.deployContract({ abi: art.abi, bytecode: art.bytecode, args });
  const r = await ctx.pub.waitForTransactionReceipt({ hash });
  if (r.status !== 'success') throw new Error('deploy failed');
  return { address: r.contractAddress, hash, gasUsed: r.gasUsed };
}

// Policy parameters (F3): pinned ruleset, 1 day max validity, 2 day key-rotation timelock, 30 day refund delay.
export const WALLET_PARAMS = { rulesetVersion: rulesetVersionHash(yieldRulesetId()), maxValidity: 86_400n, rotationDelay: 172_800n, refundDelay: 2_592_000n };

/** `rulesetId`: the id string the oracle signs under (oracleRulesetId from @paperb/oracle). Default is the bare yield id. */
export async function deployStack(ctx, { epochs = [1], rulesetId } = {}) {
  const epA = artifact('MockEntryPoint.sol', 'MockEntryPoint');
  const pwA = artifact('PolicyWallet.sol', 'PolicyWallet');
  const ep = await deploy(ctx, epA);
  const wallet = await deploy(ctx, pwA, [ep.address, ctx.deployer.address, ctx.oracle.address, [ctx.mill], epochs.map(BigInt), rulesetId ? { ...WALLET_PARAMS, rulesetVersion: rulesetVersionHash(rulesetId) } : WALLET_PARAMS]);
  const escrow = await ctx.pub.readContract({ address: wallet.address, abi: pwA.abi, functionName: 'escrow' });
  const abi = [...pwA.abi, ...epA.abi, ...artifact('Escrow.sol', 'Escrow').abi.filter((x) => x.type === 'error')];
  return { epAbi: epA.abi, pwAbi: pwA.abi, abi, entryPoint: ep.address, wallet: wallet.address, escrow, escrowAbi: artifact('Escrow.sol', 'Escrow').abi, deployGas: { entryPoint: ep.gasUsed, policyWallet: wallet.gasUsed } };
}

const zeroOp = (sender, callData) => ({ sender, nonce: 0n, initCode: '0x', callData, accountGasLimits: `0x${'00'.repeat(32)}`, preVerificationGas: 0n, gasFees: `0x${'00'.repeat(32)}`, paymasterAndData: '0x', signature: '0x' });

/** Build a signed userOp for PolicyWallet.settle. `nonce` makes otherwise identical ops distinct. */
export async function buildSettleOp(ctx, stack, { settlement, verdict, oracleSig }) {
  const callData = encodeFunctionData({ abi: stack.pwAbi, functionName: 'settle', args: [settlement, verdict, oracleSig] });
  const op = zeroOp(stack.wallet, callData);
  const h = await ctx.pub.readContract({ address: stack.entryPoint, abi: stack.epAbi, functionName: 'getUserOpHash', args: [op] });
  op.signature = await ctx.deployer.signMessage({ message: { raw: h } });
  return op;
}

/** Simulate handleOp: returns { ok } or { ok:false, error:'UnauthorizedPayee', args }. No transaction is sent. */
export async function simulateOp(ctx, stack, op) {
  try {
    await ctx.pub.simulateContract({ address: stack.entryPoint, abi: stack.abi, functionName: 'handleOp', args: [op], account: ctx.deployer });
    return { ok: true };
  } catch (e) {
    return { ok: false, ...revertInfo(e, stack.abi) };
  }
}

export function revertInfo(e, abi) {
  const data = e.walk?.((x) => typeof x?.data === 'string' && x.data.startsWith('0x'))?.data;
  if (data) { try { const d = decodeErrorResult({ abi, data }); return { error: d.errorName, args: (d.args ?? []).map(String) }; } catch { /* fall through */ } }
  const named = e.walk?.((x) => x?.data?.errorName)?.data;
  if (named) return { error: named.errorName, args: (named.args ?? []).map(String) };
  return { error: 'UnknownRevert', message: String(e.shortMessage ?? e.message).slice(0, 200) };
}

export async function sendOp(ctx, stack, op) {
  const hash = await ctx.wc.writeContract({ address: stack.entryPoint, abi: stack.abi, functionName: 'handleOp', args: [op] });
  const r = await ctx.pub.waitForTransactionReceipt({ hash });
  return { hash, status: r.status, gasUsed: r.gasUsed };
}

export async function fundEscrow(ctx, stack, escrowId, value) {
  const hash = await ctx.wc.writeContract({ address: stack.escrow, abi: stack.escrowAbi, functionName: 'fund', args: [escrowId], value });
  const r = await ctx.pub.waitForTransactionReceipt({ hash });
  return { hash, gasUsed: r.gasUsed };
}
export const escrowBalance = (ctx, stack, escrowId) => ctx.pub.readContract({ address: stack.escrow, abi: stack.escrowAbi, functionName: 'balanceOf', args: [escrowId] });
