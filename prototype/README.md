# Paper B prototype: oracle-attested EUDR verdict enforced by a policy wallet

Self-contained research prototype (Foundry + Node). Not production code. See `REPORT.md` for what is
measured, what is assumed, and open problems. See `NOTICE.md` for what was copied from GeoTrace.

## Layout
- `contracts/src/EUDRVerdictVerifier.sol` EIP-712 `EUDRComplianceVerdict` verifier
- `contracts/src/PolicyWallet.sol` ERC-4337 style account ("policy wallet") + `Escrow.sol`
- `contracts/src/mocks/MockEntryPoint.sol` demo stand-in for the EntryPoint
- `packages/core` GeoTrace core + `verdict.js` (builder) + `layer1.js` (untrusted extractor stub)
- `packages/oracle` attestor (signer), oracle (GIS + sign), layer loader, HTTP wrapper
- `data/layers` reference layers, `data/corpus` labelled plots, `data/manifests` injection fixture
- `scripts/` corpus builder, scenarios A/B/C, measurements. `results/` last measured outputs.

## Reproduce
Requires Node >= 20.10 and Foundry (forge, anvil).
```
npm install
(cd contracts && forge build)
npm test                              # JS (vitest) + forge test
node scripts/build-corpus.mjs         # deterministic, ~5 s, rewrites data/corpus/
anvil &                               # local chain, chain id 31337
node scripts/scenarios.mjs all        # scenarios A, B, C -> results/scenarios-anvil.json
node scripts/measure-gas.mjs          # gas per settlement -> results/gas-anvil.json
node scripts/measure-latency.mjs 15   # latency / GIS scaling -> results/latency.json
node scripts/estimate-onchain-gas.mjs # ESTIMATE of on-chain polygon gas -> results/onchain-gas-estimate.json
```
Sepolia: export the variables in `.env.example` in your shell, then run the same scripts. They deploy a
fresh MockEntryPoint, PolicyWallet and Escrow, so the deployer needs Sepolia ETH. Not run in this session
(no owner-supplied env).
