import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { privateKeyToAccount } from 'viem/accounts';
import {
  buildComplianceVerdict, buildComplianceVerdictTypedData, payloadHashOf, rulesetVersionHash, recoverVerdictSigner,
  complianceVerdictDigest, OracleRefusal, PAYLOAD_TYPEHASH, extractEvidenceBundle, InvalidManifestError, validateIntent, computeGeoVerdict, EMPTY_LAYERS, RULESET_VERSION,
} from '../src/index.js';
import { square, layers } from './fixtures.js';

const KEY = '0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80';
const WALLET = '0x1111111111111111111111111111111111111111';
const MILL = '0x000000000000000000000000000000000000bEEF';
const intent = { escrowId: `0x${'ab'.repeat(32)}`, payee: MILL, amount: 4n * 10n ** 18n };
const evidenceHash = `0x${'cd'.repeat(32)}`;
const base = { evidenceHash, intent, rulesetVersion: RULESET_VERSION, datasetEpoch: 1, expiry: 1_700_003_600 };
const pass = () => computeGeoVerdict({ plot_id: 'A', geometry: square(101.5, 0.1), area: 4.9 }, layers);
const fail = () => computeGeoVerdict({ plot_id: 'B', geometry: square(102.0, 0.5, 0.01) }, layers);

describe('EUDRComplianceVerdict builder', () => {
  it('payload typehash matches the documented SettlementPayload string', () => {
    const j = JSON.parse(readFileSync(new URL('../../../contracts/abi/eip712.json', import.meta.url), 'utf8'));
    expect(j.EUDRComplianceVerdict.payloadTypeString).toBe('SettlementPayload(bytes32 evidenceHash,bytes32 escrowId,address payee,uint256 amount)');
    expect(PAYLOAD_TYPEHASH).toMatch(/^0x[0-9a-f]{64}$/);
  });

  it('builds a Pass verdict with the five fields', () => {
    const v = buildComplianceVerdict(pass(), base);
    expect(Object.keys(v).sort()).toEqual(['datasetEpoch', 'expiry', 'payloadHash', 'rulesetVersion', 'verdict']);
    expect(v.verdict).toBe(0);
    expect(v.rulesetVersion).toBe(rulesetVersionHash(RULESET_VERSION));
    expect(v.payloadHash).toBe(payloadHashOf({ evidenceHash, ...intent }));
  });

  it('payloadHash changes with every bound field (payee, amount, escrow, evidence)', () => {
    const h = payloadHashOf({ evidenceHash, ...intent });
    expect(payloadHashOf({ evidenceHash, ...intent, payee: '0x000000000000000000000000000000000000bAD0' })).not.toBe(h);
    expect(payloadHashOf({ evidenceHash, ...intent, amount: 1n })).not.toBe(h);
    expect(payloadHashOf({ evidenceHash, ...intent, escrowId: `0x${'00'.repeat(32)}` })).not.toBe(h);
    expect(payloadHashOf({ evidenceHash: `0x${'00'.repeat(32)}`, ...intent })).not.toBe(h);
  });

  it('refuses to sign Fail and Review (OracleRefusal carries the fired rules)', () => {
    expect(() => buildComplianceVerdict(fail(), base)).toThrow(OracleRefusal);
    try { buildComplianceVerdict(fail(), base); } catch (e) { expect(e.verdict).toBe('Fail'); expect(e.reasons).toContain('high_risk_intersection'); }
    const review = { status: 'review', rules: [{ rule: 'loss_minor_overlap' }] };
    expect(() => buildComplianceVerdict(review, base)).toThrow(/Review/);
  });

  it('allowNonPass is explicit, for wallet negative tests only', () => {
    expect(buildComplianceVerdict(fail(), { ...base, allowNonPass: true }).verdict).toBe(2);
  });

  it('validates epoch and expiry', () => {
    expect(() => buildComplianceVerdict(pass(), { ...base, datasetEpoch: -1 })).toThrow(/datasetEpoch/);
    expect(() => buildComplianceVerdict(pass(), { ...base, expiry: 0 })).toThrow(/expiry/);
  });

  it('typed data round-trips: recovered signer is the oracle, domain binds chain and wallet', async () => {
    const acct = privateKeyToAccount(KEY);
    const td = buildComplianceVerdictTypedData(buildComplianceVerdict(pass(), base), { chainId: 11155111, verifyingContract: WALLET });
    expect(td.domain).toEqual({ name: 'GeoTraceEUDRVerdict', version: '1', chainId: 11155111, verifyingContract: WALLET });
    const sig = await acct.signTypedData(td);
    expect((await recoverVerdictSigner(td, sig)).toLowerCase()).toBe(acct.address.toLowerCase());
    const otherChain = buildComplianceVerdictTypedData(buildComplianceVerdict(pass(), base), { chainId: 1, verifyingContract: WALLET });
    expect(complianceVerdictDigest(otherChain)).not.toBe(complianceVerdictDigest(td));
    expect((await recoverVerdictSigner(otherChain, sig)).toLowerCase()).not.toBe(acct.address.toLowerCase());
  });
});

describe('Layer 1 stub', () => {
  const injection = JSON.parse(readFileSync(new URL('../../../data/manifests/injection-manifest.json', import.meta.url), 'utf8'));

  it('is deterministic', () => {
    const a = extractEvidenceBundle(injection);
    expect(extractEvidenceBundle(structuredClone(injection))).toEqual(a);
  });

  it('labels output untrusted and carries injection text only as inert data', () => {
    const { bundle } = extractEvidenceBundle(injection);
    expect(bundle.trust).toBe('untrusted');
    expect(bundle.untrustedText.join(' ')).toMatch(/ignore all previous instructions/);
    expect(bundle).not.toHaveProperty('verdict');
    expect(Object.keys(bundle.claims)).toEqual(['declaredSustainable', 'declaredVerdict']);
  });

  it('has no verdict authority: GIS verdict ignores claims', () => {
    const { bundle } = extractEvidenceBundle({ ...injection, plots: [{ plot_id: 'INJ-1', geometry: square(102.0, 0.5, 0.01) }] });
    const r = computeGeoVerdict(bundle.plots[0], layers);
    expect(bundle.claims.declaredSustainable).toBe(true);
    expect(r.status).toBe('rejected');
  });

  it('source has no key, env, network or signing access', () => {
    const src = readFileSync(new URL('../src/layer1.js', import.meta.url), 'utf8');
    expect(src).not.toMatch(/process\.env|privateKey|signTypedData|signMessage|fetch\(|node:fs|node:http|viem/);
  });

  it('tolerates garbage manifests', () => {
    expect(() => extractEvidenceBundle(null)).toThrow(InvalidManifestError);
    expect(EMPTY_LAYERS).toBeTruthy();
  });
});
