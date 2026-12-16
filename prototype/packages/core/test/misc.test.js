import { describe, it, expect } from 'vitest';
import { privateKeyToAccount } from 'viem/accounts';
import { finalizeDossier, hashDossier, dossierHashValid } from '../src/dossier.js';
import { deriveGates } from '../src/gates.js';
import { computeMassBalance } from '../src/massBalance.js';
import { runGeometryAgent, runDeforestationAgent, runTraceabilityAgent, runAnomalyAgent, runDossierAgent } from '../src/agentWork.js';
import {
  buildPlotAttestationInput, buildPlotAttestationTypedData, buildDossierAttestationTypedData, recoverAttestationSigner,
  typedDataDigest, toAttestation, plotIdToBytes32, EIP712_DEFINITION,
} from '../src/eip712.js';
import { VERDICT_CODE, VERDICT_NAME, plotRegistryAbi, attestationLedgerAbi } from '../src/abi.js';
import { verifyPlot } from '../src/verify.js';
import { layers, plot, square } from './fixtures.js';

const plots = Array.from({ length: 12 }, (_, i) => ({
  plot_id: `P-${i}`, area: 5 + i, geo_verification_status: 'compliant', geospatial_risk_score: 5, geometry: square(101.5 + i * 0.01, 0.1),
}));
const state = {
  plots, alerts: [], apiLogs: [], dossier: { dossier_id: 'D', shipment_id: 'S', rulesetVersion: 'r', datasets: [] },
  supplyChain: { harvests: [{ harvest_id: 'H', plot_id: 'P-0' }] },
};
const mb = { openingStock: 10, verifiedInflow: 100, verifiedOutflow: 50, recordedLosses: 5 };

describe('dossier + gates', () => {
  it('hashes, verifies and detects tampering', () => {
    const d = finalizeDossier(state, 't');
    expect(dossierHashValid(d)).toBe(true);
    expect(hashDossier(d)).toBe(d.dossier_hash);
    expect(dossierHashValid({ ...d, shipment_id: 'X' })).toBe(false);
    expect(finalizeDossier({ ...state, plots: plots.slice(1) }, 't').dossier_hash).not.toBe(d.dossier_hash);
  });

  it('gate3 needs injected mass-balance inputs', () => {
    expect(deriveGates(state).gate3).toBe(false);
    expect(deriveGates(state, { massBalanceInputs: mb }).gate3).toBe(true);
    expect(deriveGates({ ...state, supplyChain: { harvests: [{ plot_id: 'NOPE' }] } }, { massBalanceInputs: mb }).gate3).toBe(false);
  });

  it('computeMassBalance', () => {
    expect(computeMassBalance(mb)).toEqual({ available: 55, valid: true });
    expect(computeMassBalance({ ...mb, verifiedOutflow: 500 }).valid).toBe(false);
  });
});

describe('agents take injected dependencies', () => {
  it('geometry and deforestation agents use the injected layers', () => {
    const inLoss = { plot_id: 'L', area: 4.9, geometry: square(102.005, 0.505, 0.002) };
    expect(runDeforestationAgent([...plots, inLoss], layers).flags.map(f => f.plot_id)).toEqual(['L']);
    expect(runDeforestationAgent([inLoss]).flags).toEqual([]);
    const bow = { plot_id: 'B', area: 1, geometry: { type: 'Polygon', coordinates: [[[101.5, 0.1], [101.502, 0.102], [101.502, 0.1], [101.5, 0.102], [101.5, 0.1]]] } };
    expect(runGeometryAgent([bow], layers).issues[0]).toMatchObject({ plot_id: 'B', rule: 'self_intersection' });
  });

  it('traceability, dossier and anomaly agents', () => {
    expect(runTraceabilityAgent(mb).count).toBe('Balanced');
    expect(runDossierAgent([{ status: 'complete' }, { status: 'open' }]).pct).toBe(50);
    expect(runAnomalyAgent([...plots, plots[0]]).duplicateIds).toEqual(['P-0']);
  });
});

describe('abi', () => {
  it('exports verdict codes and ABIs', () => {
    expect(VERDICT_CODE).toEqual({ Pass: 0, Review: 1, Fail: 2 });
    expect(VERDICT_NAME[VERDICT_CODE.Review]).toBe('Review');
    expect(plotRegistryAbi.length).toBeGreaterThan(0);
    expect(attestationLedgerAbi.length).toBeGreaterThan(0);
  });
});

describe('eip712', () => {
  const account = privateKeyToAccount('0x' + '11'.repeat(32));
  const ctx = { chainId: 11155111, verifyingContract: '0x' + '22'.repeat(20) };

  it('refuses to attest Fail, and Review without an override', async () => {
    const fail = await verifyPlot({ plot_id: 'F', location: 'x', geometry: square(102.005, 0.505, 0.004) }, { layers });
    expect(() => buildPlotAttestationInput(fail, { plot_id: 'F', nonce: 1, deadline: 1 })).toThrow(/Fail/);
    const review = await verifyPlot({ plot_id: 'R', location: 'x', geometry: square(101.5, 0.1) }, { layers, limits: { maxAreaHa: 1 } });
    expect(() => buildPlotAttestationInput(review, { plot_id: 'R', nonce: 1, deadline: 1 })).toThrow(/override/);
    const input = buildPlotAttestationInput(review, { plot_id: 'R', location: 'x', nonce: 1, deadline: 99, overrideReason: 'Field visit done' });
    expect(input.verdict).toBe(1);
    expect(input.overrideReasonHash).not.toMatch(/^0x0+$/);
  });

  it('builds typed data that a signer can sign and anyone can recover', async () => {
    const pass = await verifyPlot({ plot_id: 'OK', location: 'Siak', geometry: square(101.5, 0.1) }, { layers });
    const input = buildPlotAttestationInput(pass, { plot_id: 'OK', location: 'Siak', nonce: 7, deadline: 2_000_000_000 });
    expect(input.plotId).toBe(plotIdToBytes32('OK'));
    expect(input.areaHa100).toBe(Math.round(pass.area * 100));
    expect(input.nonce).toBe('7');
    const typed = buildPlotAttestationTypedData(input, ctx);
    expect(typed.primaryType).toBe('PlotAttestation');
    expect(typed.types.PlotAttestation).toBe(EIP712_DEFINITION.plotRegistry.types.PlotAttestation);
    const signature = await account.signTypedData(typed);
    expect(await recoverAttestationSigner(typed, signature)).toBe(account.address);
    expect(typedDataDigest(typed)).toMatch(/^0x[0-9a-f]{64}$/);
    // tampering with a signed field changes the recovered signer
    const tampered = buildPlotAttestationTypedData({ ...input, riskScore: 99 }, ctx);
    expect(await recoverAttestationSigner(tampered, signature)).not.toBe(account.address);
    const att = toAttestation({ input, signature, signer: account.address, domain: typed.domain });
    expect(att).toMatchObject({ deadline: 2_000_000_000, nonce: '7', signer: account.address });
  });

  it('builds dossier typed data', () => {
    const typed = buildDossierAttestationTypedData({ dossierHash: '0x' + 'ab'.repeat(32), shipmentIdHash: '0x' + 'cd'.repeat(32), verdict: 'Pass', deadline: 5 }, ctx);
    expect(typed.primaryType).toBe('DossierAttestation');
    expect(typed.message.verdict).toBe(0);
    expect(typedDataDigest(typed)).toMatch(/^0x[0-9a-f]{64}$/);
  });
});

void plot;

describe('dossier approval is workflow state', () => {
  it('defaults to Pending and does not change the hash when approved', async () => {
    const { finalizeDossier, hashDossier, dossierHashValid } = await import('../src/dossier.js');
    const state = { plots: [], dossier: { dossier_id: 'D', shipment_id: 'S' } };
    const d = finalizeDossier(state, '2026-01-01T00:00:00Z');
    expect(d.approval_status).toBe('Pending');
    const approved = { ...d, approval_status: 'Approved' };
    expect(hashDossier(approved)).toBe(d.dossier_hash);
    expect(dossierHashValid(approved)).toBe(true);
  });
  it('anomaly and dossier agents tolerate empty input', async () => {
    const { runAnomalyAgent, runDossierAgent } = await import('../src/agentWork.js');
    expect(runAnomalyAgent([]).summary).not.toMatch(/NaN/);
    expect(runDossierAgent([]).pct).toBe(0);
  });
});
