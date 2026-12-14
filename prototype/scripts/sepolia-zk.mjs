// Sepolia ZK deployment with explicit gas limits.
// Forge script eth_estimateGas understates large creations on the public RPC, so deploy here
// with fixed limits and the same wiring as contracts/script/DeployZk.s.sol.
// Usage (with .env sourced): node scripts/sepolia-zk.mjs deploy
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { keccak256, toBytes, encodeAbiParameters, parseAbiParameters } from 'viem';
import { connect } from './lib/chain.mjs';

const root = (p) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const artifact = (file, name) => JSON.parse(readFileSync(root(`contracts/out/${file}/${name}.json`), 'utf8'));
const bx = (s) => (s.startsWith('0x') ? s : `0x${s}`);
// Settlement tuple used for the one full ZK settlement. The proof must be generated with pi[4] equal to
// this binding, computed on the deployed wallet address, never copied from zk/fixtures/public_inputs.hex.
const PAYEE = '0x000000000000000000000000000000000000beef';
const AMOUNT = 500_000_000_000_000n;
const ESCROW_ID = keccak256(toBytes('escrow-1'));
const ctx = await connect();
if (ctx.local) throw new Error('sepolia-zk.mjs is for Sepolia only');

const step = process.argv[2] ?? 'deploy';
const outFile = root('results/zk-sepolia.json');
let out = {};
try { out = JSON.parse(readFileSync(outFile, 'utf8')); } catch {}

if (step === 'deploy') {
  const lib = '0xb5e484aaa518d61e3e441aeb8701ca67386ef151'; // ZKTranscriptLib deployed via CREATE2 proxy earlier in this run
  const piHex = '0x' + readFileSync(root('zk/fixtures/public_inputs.hex'), 'utf8').trim();
  const pi = [];
  for (let i = 0; i < 5; i++) pi.push(`0x${piHex.slice(2 + i * 64, 2 + (i + 1) * 64)}`);
  // pi[4] is overwritten below with the binding of the real settlement on the deployed wallet.

  const vArt = artifact('HonkVerifier.sol', 'HonkVerifier');
  const placeholder = vArt.bytecode.object.match(/__\$[0-9a-fA-F]+\$__/)[0];
  const vBytecode = bx(vArt.bytecode.object.replace(placeholder, lib.slice(2)));
  const deploy = async (name, abi, bytecode, args, gas) => {
    const hash = await ctx.wc.deployContract({ abi, bytecode, args, gas });
    const r = await ctx.pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`${name} deploy failed: ${hash}`);
    const row = { address: r.contractAddress, hash, gasUsed: r.gasUsed.toString() };
    console.log(name, JSON.stringify(row));
    return row;
  };

  const v = out.honkVerifier ?? await deploy('HonkVerifier', vArt.abi, vBytecode, [], 40_000_000n);
  out.honkVerifier = v; writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
  const epArt = artifact('MockEntryPoint.sol', 'MockEntryPoint');
  const ep = out.mockEntryPoint ?? await deploy('MockEntryPoint', epArt.abi, bx(epArt.bytecode.object), [], 40_000_000n);
  out.mockEntryPoint = ep; writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
  const wArt = artifact('PolicyWallet.sol', 'PolicyWallet');
  const params = {
    rulesetVersion: keccak256(toBytes('EUDR-ID-HONESTY-1.0.0')),
    maxValidity: 86400n, rotationDelay: 172800n, refundDelay: 2592000n,
  };
  const w = out.policyWallet ?? await deploy('PolicyWallet', wArt.abi, bx(wArt.bytecode.object),
    [ep.address, ctx.deployer.address, '0x000000000000000000000000000000000000ac1e', ['0x000000000000000000000000000000000000beef'], [BigInt(pi[2])], params], 40_000_000n);
  out.policyWallet = w; writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');

  const pw = ctx.wc;
  const write = async (label, address, abi, functionName, args, value, gas) => {
    const hash = await pw.writeContract({ address, abi, functionName, args, value, gas });
    const r = await ctx.pub.waitForTransactionReceipt({ hash });
    if (r.status !== 'success') throw new Error(`${label} failed: ${hash}`);
    const row = { hash, gasUsed: r.gasUsed.toString() };
    console.log(label, JSON.stringify(row));
    return row;
  };
  const read = (address, abi, functionName, args) => ctx.pub.readContract({ address, abi, functionName, args });
  const currentV = await read(w.address, wArt.abi, 'zkVerifier');
  const setVerifier = currentV.toLowerCase() === v.address.toLowerCase() ? { alreadySet: true }
    : await write('setZkVerifier', w.address, wArt.abi, 'setZkVerifier', [v.address], undefined, 500_000n);
  const currentRoot = await read(w.address, wArt.abi, 'epochRoot', [BigInt(pi[2])]);
  const setRoot = currentRoot.toLowerCase() === pi[1].toLowerCase() ? { alreadySet: true }
    : await write('setEpochRoot', w.address, wArt.abi, 'setEpochRoot', [BigInt(pi[2]), pi[1]], undefined, 500_000n);
  const currentClass = await read(w.address, wArt.abi, 'registeredClass', [pi[0]]);
  const register = currentClass > 0n ? { alreadySet: true }
    : await write('registerPlot', w.address, wArt.abi, 'registerPlot', [pi[0], Number(BigInt(pi[3]))], undefined, 500_000n);
  const escrowAddr = await read(w.address, wArt.abi, 'escrow');
  const eArt = artifact('Escrow.sol', 'Escrow');
  const escrowId = ESCROW_ID;
  const funded = await read(escrowAddr, eArt.abi, 'balanceOf', [escrowId]);
  const fund = funded > 0n ? { alreadySet: true }
    : await write('fund', escrowAddr, eArt.abi, 'fund', [escrowId], 10n ** 15n, 500_000n);

  const rawBinding = keccak256(encodeAbiParameters(
    [{ type: 'address' }, { type: 'address' }, { type: 'uint256' }, { type: 'bytes32' }],
    [w.address, PAYEE, AMOUNT, escrowId],
  ));
  const binding = `0x${(BigInt(rawBinding) & ((1n << 253n) - 1n)).toString(16).padStart(64, '0')}`;
  pi[4] = binding;
  const codeV = await ctx.pub.getCode({ address: v.address });
  const codeW = await ctx.pub.getCode({ address: w.address });
  out = {
    network: 'sepolia', chainId: ctx.chainId, library: lib,
    honkVerifier: v, mockEntryPoint: ep, policyWallet: w, escrow: escrowAddr,
    calls: { setVerifier, setRoot, register, fund },
    runtimeBytes: { honkVerifier: (codeV.length - 2) / 2, policyWallet: (codeW.length - 2) / 2 },
    settlement: { payee: PAYEE, amountWei: AMOUNT.toString(), escrowId, binding },
    pi,
  };
  writeFileSync(outFile, JSON.stringify(out, null, 2) + '\n');
  console.log('wrote', outFile);
}
