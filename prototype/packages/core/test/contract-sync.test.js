import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { keccak256, toBytes, recoverTypedDataAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildPlotAttestationTypedData, buildDossierAttestationTypedData, typedDataDigest, EIP712_DEFINITION,
} from '../src/eip712.js';
import { plotRegistryAbi, attestationLedgerAbi, VERDICT_CODE } from '../src/abi.js';

const read = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));

describe('core copies match contracts/abi (drift guard)', () => {
  for (const f of ['eip712', 'PlotRegistry', 'AttestationLedger']) {
    it(`${f}.json is identical to contracts/abi/${f}.json`, () => {
      expect(read(`../src/contracts/${f}.json`)).toEqual(read(`../../../contracts/abi/${f}.json`));
    });
  }

  it('exposes the new registerPlot / anchor signatures and attestor surface', () => {
    const fn = (abi, name) => abi.find(x => x.type === 'function' && x.name === name);
    expect(fn(plotRegistryAbi, 'registerPlot').inputs.map(i => i.type)).toEqual(['tuple', 'bytes']);
    for (const n of ['plotDigest', 'setAttestor', 'attestor', 'nonceUsed', 'digestUsed', 'getPlot']) expect(fn(plotRegistryAbi, n), n).toBeTruthy();
    expect(plotRegistryAbi.find(x => x.type === 'constructor').inputs[0].name).toBe('attestor_');
    expect(fn(attestationLedgerAbi, 'anchor').inputs.map(i => i.name)).toEqual(['dossierHash', 'shipmentIdHash', 'verdict', 'deadline', 'approval', 'signature']);
    expect(fn(attestationLedgerAbi, 'dossierDigest')).toBeTruthy();
    expect(VERDICT_CODE).toEqual({ Pass: 0, Review: 1, Fail: 2 });
  });

  it('DossierApproval type copy is present and matches the shared shape', () => {
    expect(EIP712_DEFINITION.dossierApproval.primaryType).toBe('DossierApproval');
    expect(EIP712_DEFINITION.dossierApproval.types.DossierApproval.map((t) => t.type))
      .toEqual(['bytes32', 'address', 'uint256']);
    expect(EIP712_DEFINITION.dossierApproval.domain.name).toBe('GeoTraceAttestationLedger');
  });

  it('domain names match the contracts', () => {
    expect(EIP712_DEFINITION.plotRegistry.domain.name).toBe('GeoTracePlotRegistry');
    expect(EIP712_DEFINITION.attestationLedger.domain.name).toBe('GeoTraceAttestationLedger');
  });
});

// Hard-coded vectors from contracts/test/Vectors.t.sol (viem signTypedData with
// the public anvil key #0). If the contract's typehash/domain changes, that file
// and these constants change together; otherwise this test fails.
describe('Foundry vectors (contracts/test/Vectors.t.sol)', () => {
  const account = privateKeyToAccount('0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80');
  const chainId = 11155111;
  const b32 = (s) => keccak256(toBytes(s));

  it('plot digest and signature match', async () => {
    const input = {
      plotId: '0x551b14fdc96814de8435aee78aefaf8be2c597a3367c20ef311ffe199e3370a8',
      geoHash: '0x5baf6d0d25648f8f082c7665f92659e68e2ca90f2aeebc9b605d67380e28355b',
      areaHa100: 1234,
      location: 'Riau, Indonesia',
      verdict: 1,
      riskScore: 42,
      evidenceHash: '0x55731115920ccbd5103cb76c5a6c0ba6e7dd6da6eb8d641a0f69e397a1921553',
      overrideReasonHash: '0xcc07e0940ad02bed0c21cb3d990b2a8642b7d5239721198e2140a10ea4c32a5c',
      registrant: '0x0000000000000000000000000000000000000000',
      nonce: '7',
      deadline: 4102444800,
    };
    expect(input.plotId).toBe(b32('vector-plot'));
    expect(input.geoHash).toBe(b32('vector-geo'));
    const typed = buildPlotAttestationTypedData(input, { chainId, verifyingContract: '0x1111111111111111111111111111111111111111' });
    expect(typedDataDigest(typed)).toBe('0x502e3202edd5349be09db428f0e8eebcd7c090d4a3ea6a0e4a0d9a1888e07043');
    const signature = await account.signTypedData(typed);
    expect(signature).toBe('0xf792fd6804a424a08c551a0bb411e9a64282558da619143815af177bf3b009f02817f41e79f9bb98fd568aea8ef0d0ffea3d4509a9834a6f03d62067cecaa7b11c');
    expect(await recoverTypedDataAddress({ ...typed, signature })).toBe(account.address);
  });

  it('dossier digest and signature match the shared interface', async () => {
    const input = {
      dossierHash: b32('vector-dossier'),
      shipmentIdHash: b32('vector-shipment-hash'),
      verdict: 'Pass',
      deadline: 4102444800,
    };
    expect(input.dossierHash).toBe('0xd464fd3151153ca831ffc6c7d2304a8a248477455fbf46635275c26bdf6b7d73');
    const typed = buildDossierAttestationTypedData(input, { chainId, verifyingContract: '0x2222222222222222222222222222222222222222' });
    expect(typed.primaryType).toBe('DossierAttestation');
    expect(typed.message.verdict).toBe(0);
    expect(typed.message.plotCount).toBeUndefined();
    expect(typedDataDigest(typed)).toMatch(/^0x[0-9a-f]{64}$/);
    const signature = await account.signTypedData(typed);
    expect(await recoverTypedDataAddress({ ...typed, signature })).toBe(account.address);
  });
});
