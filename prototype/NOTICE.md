# NOTICE: provenance of copied files

Paper B prototype code is self-contained here. Files below were COPIED from the GeoTrace repository
(`/home/zidan/Documents/Github/sawitai_geotrace`, branch `main`, commit 88b63c0, MIT licence, see LICENSE).
That repository was not modified.

| Here | Copied from | Changes |
|---|---|---|
| `contracts/src/PlotRegistry.sol`, `AttestationLedger.sol` | `contracts/src/` | none |
| `contracts/test/PlotRegistry.t.sol`, `AttestationLedger.t.sol`, `Vectors.t.sol` | `contracts/test/` | none |
| `contracts/script/Deploy.s.sol`, `foundry.toml`, `remappings.txt` | `contracts/` | none |
| `contracts/abi/*.json` | `contracts/abi/` | `eip712.json` gained an `EUDRComplianceVerdict` section (also copied to `packages/core/src/contracts/`) |
| `contracts/lib/forge-std`, `contracts/lib/openzeppelin-contracts` | `contracts/lib/` | OpenZeppelin audits/certora/test/docs folders removed to save space |
| `packages/core/src/*` (geometry, rules, verify, hash, eip712, abi, ...) | `packages/core/src/` | `api-types` dropped. `index.js` also exports `LOSS_THRESHOLDS`, `verdict.js`, `layer1.js` |
| `packages/core/test/*` (existing suites) | `packages/core/test/` | none |
| `data/layers/*` | `data/layers/` | none (Hansen GFC 2024 loss, OSM protected areas, forest baseline PROXY; see `provenance.json`) |
| `packages/oracle/src/attestor.js` | pattern of `packages/api-services/src/services/attestor.js` | rewritten for `EUDRComplianceVerdict`, same `chain` interface |

New in this repo (not from GeoTrace): `contracts/src/{EUDRVerdictVerifier,PolicyWallet,Escrow}.sol`,
`contracts/src/mocks/MockEntryPoint.sol`, `contracts/test/{PolicyWallet.t.sol,bench/NaivePolygonGas.t.sol}`,
`packages/core/src/{verdict,layer1}.js`, `packages/oracle/*`, `scripts/*`, `data/corpus/*`, `data/manifests/*`, `results/*`.
