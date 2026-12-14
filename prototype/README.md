# Paper B prototype: oracle-attested EUDR verdict enforced by a policy wallet

Self-contained research prototype (Foundry + Node). Not production code. See `REPORT.md` for what is
measured, what is assumed, and open problems. See `NOTICE.md` for what was copied from GeoTrace.

## Layout
- `contracts/src/EUDRVerdictVerifier.sol` EIP-712 `EUDRComplianceVerdict` verifier
- `contracts/src/PolicyWallet.sol` ERC-4337 style account ("policy wallet") + `Escrow.sol`
- `contracts/src/mocks/MockEntryPoint.sol` demo stand-in for the EntryPoint
- `packages/core` GeoTrace core + `verdict.js` (builder) + `layer1.js` (untrusted extractor stub)
- `packages/oracle` attestor (signer), oracle (GIS + sign), layer loader, HTTP wrapper
- `data/layers` reference layers, `data/corpus` labelled plots, `data/manifests` injection fixture. See [`DATA-SOURCES.md`](DATA-SOURCES.md), [`NOTICE.md`](NOTICE.md), and [`data/layers/README.md`](data/layers/README.md) for dataset licences, attribution, and limits.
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
Review suite (adversarial tests, mutants, real EntryPoint v0.7.0, independent shapely check) is in `eval/`,
see `eval/REPORT.md` for the original review and `FIXES.md` for what was changed in response.
```
(cd eval && forge test)                              # 52 reviewer tests
(cd eval && python3 run_mutants.py)                  # mutation check (copies contracts, runs both suites)
(cd eval/aa && forge test -vv)                       # real EntryPoint gas and AA22 expiry (needs eval/vendor/aa clone)
node eval/adversarial.mjs && node eval/measure-feasibility.mjs   # need anvil
```
Sepolia: export the variables in `.env.example` in your shell, then run the same scripts. They deploy a
fresh MockEntryPoint, PolicyWallet and Escrow, so the deployer needs Sepolia ETH. An end to end run was
attempted with owner supplied testnet keys. The supplied RPC URL is a placeholder host that does not
resolve, so no Sepolia transaction could be sent and no Sepolia result numbers exist. See
`SEPOLIA-REPORT.md` for the local pass counts, the Anvil ZK deployment and the block reason.
