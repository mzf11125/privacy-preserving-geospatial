import plotRegistryJson from './contracts/PlotRegistry.json' with { type: 'json' };
import attestationLedgerJson from './contracts/AttestationLedger.json' with { type: 'json' };
import eip712Json from './contracts/eip712.json' with { type: 'json' };

// ABIs and the verdict enum are copied verbatim from contracts/abi/*.json
// (src/contracts/*.json). test/contract-sync.test.js fails if the copies drift.
// Refresh with: cp contracts/abi/*.json packages/core/src/contracts/

/** Verdict enum on the wire (uint8): 0 = Pass, 1 = Review, 2 = Fail. */
export const VERDICT_CODE = eip712Json.verdict;
export const VERDICT_NAME = Object.keys(VERDICT_CODE).sort((a, b) => VERDICT_CODE[a] - VERDICT_CODE[b]);

export const plotRegistryAbi = plotRegistryJson.abi;
export const attestationLedgerAbi = attestationLedgerJson.abi;
