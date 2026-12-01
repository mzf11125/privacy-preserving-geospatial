import { encodeAbiParameters, hashTypedData, keccak256, recoverTypedDataAddress, toBytes } from 'viem';
import eip712Json from './contracts/eip712.json' with { type: 'json' };
import { keccakText } from './hash.js';
import { VERDICT_CODE } from './abi.js';

/**
 * EUDRComplianceVerdict (Paper B, section 3.2.4): the structure the oracle signs and the policy wallet
 * consumes. Single source of truth: contracts/abi/eip712.json (copied into src/contracts/).
 */
const def = eip712Json.EUDRComplianceVerdict;
export const EUDR_VERDICT_DEFINITION = { domain: { name: def.domain.name, version: def.domain.version }, primaryType: def.primaryType, types: def.types };
export const PAYLOAD_TYPEHASH = keccak256(toBytes(def.payloadTypeString));

/** Map the deterministic GIS status to the on-chain verdict code. */
export const STATUS_TO_VERDICT = Object.freeze({ compliant: 'Pass', review: 'Review', rejected: 'Fail' });

export class OracleRefusal extends Error {
  constructor(verdict, reasons = []) {
    super(`Oracle refuses to sign a ${verdict} verdict.`);
    this.name = 'OracleRefusal';
    this.verdict = verdict;
    this.reasons = reasons;
  }
}

/** keccak256 of the ruleset id string (bytes32 on chain). */
export const rulesetVersionHash = (rulesetVersion) => keccakText(rulesetVersion);

/** payloadHash binding evidence bundle + transaction intent. Mirrors EUDRVerdictVerifier.payloadHashOf. */
export function payloadHashOf({ evidenceHash, escrowId, payee, amount }) {
  return keccak256(encodeAbiParameters(
    [{ type: 'bytes32' }, { type: 'bytes32' }, { type: 'bytes32' }, { type: 'address' }, { type: 'uint256' }],
    [PAYLOAD_TYPEHASH, evidenceHash, escrowId, payee.toLowerCase(), BigInt(amount)],
  ));
}

/**
 * Build the verdict struct from a core GIS result ({ status, rules }).
 * The oracle only signs Pass: anything else throws OracleRefusal (the caller decides what to log).
 * `allowNonPass` exists for tests that need a signed Review/Fail to prove the wallet rejects it anyway.
 */
export function buildComplianceVerdict(geoResult, { evidenceHash, intent, rulesetVersion, datasetEpoch, expiry, allowNonPass = false }) {
  const verdict = STATUS_TO_VERDICT[geoResult.status];
  if (!verdict) throw new Error(`Unknown GIS status: ${geoResult.status}`);
  if (verdict !== 'Pass' && !allowNonPass) throw new OracleRefusal(verdict, geoResult.rules?.map((r) => r.rule) ?? []);
  if (!Number.isInteger(datasetEpoch) || datasetEpoch < 0) throw new Error('datasetEpoch must be a non-negative integer.');
  if (!Number.isInteger(expiry) || expiry <= 0) throw new Error('expiry must be a unix-seconds integer.');
  return {
    payloadHash: payloadHashOf({ evidenceHash, ...intent }),
    verdict: VERDICT_CODE[verdict],
    rulesetVersion: rulesetVersionHash(rulesetVersion),
    datasetEpoch,
    expiry,
  };
}

/** viem typed data for a verdict struct. `verifyingContract` is the PolicyWallet address. */
export function buildComplianceVerdictTypedData(verdict, { chainId, verifyingContract }) {
  return {
    domain: { ...EUDR_VERDICT_DEFINITION.domain, chainId, verifyingContract },
    types: EUDR_VERDICT_DEFINITION.types,
    primaryType: EUDR_VERDICT_DEFINITION.primaryType,
    message: {
      payloadHash: verdict.payloadHash,
      verdict: Number(verdict.verdict),
      rulesetVersion: verdict.rulesetVersion,
      datasetEpoch: BigInt(verdict.datasetEpoch),
      expiry: BigInt(verdict.expiry),
    },
  };
}

export const complianceVerdictDigest = (typedData) => hashTypedData(typedData);
export const recoverVerdictSigner = (typedData, signature) => recoverTypedDataAddress({ ...typedData, signature });
