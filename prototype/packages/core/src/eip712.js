import { hashTypedData, keccak256, recoverTypedDataAddress, toBytes } from 'viem';
import { keccakText, ZERO_HASH } from './hash.js';
import { VERDICT_CODE } from './abi.js';
import eip712Json from './contracts/eip712.json' with { type: 'json' };

export const ZERO_ADDRESS = '0x0000000000000000000000000000000000000000';

/**
 * SINGLE SOURCE OF TRUTH: contracts/abi/eip712.json (copied to
 * src/contracts/eip712.json; test/contract-sync.test.js guards the copy).
 * Domain `name`/`version` are fixed by the contracts; chainId and
 * verifyingContract are supplied at build time.
 */
const { PlotRegistry, AttestationLedger } = eip712Json;
export const EIP712_DEFINITION = {
  plotRegistry: { domain: { name: PlotRegistry.domain.name, version: PlotRegistry.domain.version }, primaryType: PlotRegistry.primaryType, types: PlotRegistry.types },
  attestationLedger: { domain: { name: AttestationLedger.domain.name, version: AttestationLedger.domain.version }, primaryType: AttestationLedger.primaryType, types: AttestationLedger.types },
};

/** On-chain plotId: keccak256 of the human plot_id string. */
export const plotIdToBytes32 = (plotId) => keccakText(plotId);
export const locationHash = (location) => keccak256(toBytes(location));

/**
 * Turn a verification result into the `PlotInput` of registerPlot (raw
 * `location`; it is hashed inside the typed data). Fail is never attestable.
 * Review needs an override reason. JSON-safe: nonce is a decimal string.
 * `registrant`: intended submitter, or the zero address for any relayer.
 */
export function buildPlotAttestationInput(result, { plot_id, location, registrant = ZERO_ADDRESS, nonce, deadline, overrideReason } = {}) {
  if (result.verdict === 'Fail') throw new Error('A Fail verdict cannot be attested.');
  if (result.verdict === 'Review' && !overrideReason) throw new Error('A Review verdict requires a reviewer override reason.');
  if (!result.geoHash) throw new Error('Verification result has no geoHash.');
  return {
    plotId: plotIdToBytes32(plot_id),
    geoHash: result.geoHash,
    areaHa100: Math.round(result.area * 100),
    location: location ?? '',
    verdict: VERDICT_CODE[result.verdict],
    riskScore: result.riskScore,
    evidenceHash: result.evidenceHash,
    overrideReasonHash: overrideReason ? keccakText(overrideReason) : ZERO_HASH,
    registrant,
    nonce: String(nonce),
    deadline: Number(deadline),
  };
}

/** viem typed data for a PlotInput: { domain, types, primaryType, message }. */
export function buildPlotAttestationTypedData(input, { chainId, verifyingContract }) {
  const def = EIP712_DEFINITION.plotRegistry;
  return {
    domain: { ...def.domain, chainId, verifyingContract },
    types: def.types,
    primaryType: def.primaryType,
    message: {
      plotId: input.plotId,
      geoHash: input.geoHash,
      areaHa100: Number(input.areaHa100),
      locationHash: locationHash(input.location),
      verdict: Number(input.verdict),
      riskScore: Number(input.riskScore),
      evidenceHash: input.evidenceHash,
      overrideReasonHash: input.overrideReasonHash,
      registrant: input.registrant ?? ZERO_ADDRESS,
      nonce: BigInt(input.nonce),
      deadline: BigInt(input.deadline),
    },
  };
}

/** Typed data for AttestationLedger.anchor: input { dossierHash, shipmentId, verdict, plotCount, deadline }. */
export function buildDossierAttestationTypedData(input, { chainId, verifyingContract }) {
  const def = EIP712_DEFINITION.attestationLedger;
  return {
    domain: { ...def.domain, chainId, verifyingContract },
    types: def.types,
    primaryType: def.primaryType,
    message: {
      dossierHash: input.dossierHash,
      shipmentIdHash: keccak256(toBytes(input.shipmentId)),
      verdictHash: keccak256(toBytes(input.verdict)),
      plotCount: BigInt(input.plotCount),
      deadline: BigInt(input.deadline),
    },
  };
}

/** Assemble the API `Attestation` object from a signed plot attestation. */
export function toAttestation({ input, signature, signer, domain }) {
  return { input, signature, deadline: input.deadline, nonce: input.nonce, signer, domain };
}

export const typedDataDigest = (typedData) => hashTypedData(typedData);

/** Recover the signer of a typed-data signature (pure, no network). */
export const recoverAttestationSigner = (typedData, signature) => recoverTypedDataAddress({ ...typedData, signature });
