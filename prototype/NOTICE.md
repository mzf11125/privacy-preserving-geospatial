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
| `contracts/lib/forge-std`, `contracts/lib/openzeppelin-contracts` | `contracts/lib/` | OpenZeppelin audits/certora/test/docs folders removed to save space. `package.json` and `package-lock.json` removed too (unused): it is never installed or run (Foundry uses only `contracts/` through `remappings.txt`, no CI) and they carried the Dependabot alerts |
| `packages/core/src/*` (geometry, rules, verify, hash, eip712, abi, ...) | `packages/core/src/` | `api-types` dropped. `index.js` also exports `LOSS_THRESHOLDS`, `verdict.js`, `layer1.js` |
| `packages/core/test/*` (existing suites) | `packages/core/test/` | none |
| `data/layers/*` | `data/layers/` | none (Hansen GFC 2025 v1.13 loss, OSM protected areas, forest baseline PROXY; see `provenance.json`) |
| `packages/oracle/src/attestor.js` | pattern of `packages/api-services/src/services/attestor.js` | rewritten for `EUDRComplianceVerdict`, same `chain` interface |

New in this repo (not from GeoTrace): `contracts/src/{EUDRVerdictVerifier,PolicyWallet,Escrow}.sol`,
`contracts/src/mocks/MockEntryPoint.sol`, `contracts/test/{PolicyWallet.t.sol,bench/NaivePolygonGas.t.sol}`,
`packages/core/src/{verdict,layer1}.js`, `packages/oracle/*`, `scripts/*`, `data/corpus/*`, `data/manifests/*`, `results/*`.

## Data files and licensing

See [`DATA-SOURCES.md`](DATA-SOURCES.md) and [`data/layers/README.md`](data/layers/README.md) for full provenance, verbatim licence quotes, and attribution requirements.

### Committed data files

- `data/layers/layer_loss.geojson` (derived Riau tree-cover loss 2021 to 2025 from Hansen / UMD / Google / USGS / NASA GFC-2025-v1.13): Creative Commons Attribution 4.0 International (CC BY 4.0). Display credit: "Source: Hansen/UMD/Google/USGS/NASA". Citation credit: Hansen et al. (2013), `doi:10.1126/science.1244693`, as worded by the publisher on https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html. Changes made: the tiles were windowed to Riau, filtered, polygonised, simplified and snapped to a 1e-5 degree grid. The earlier GFC-2024-v1.12 layer is superseded.
- `data/layers/layer_protected.geojson` (derived Riau protected areas extract from OpenStreetMap): Open Data Commons Open Database License (ODbL) 1.0 by the OpenStreetMap Foundation. Credit: "© OpenStreetMap contributors", available under the Open Database License (`https://www.openstreetmap.org/copyright`). The derived layer is treated as an ODbL 1.0 Derived Database and is made available under ODbL 1.0 (decision of 4 Dec 2026, see `DATA-SOURCES.md`). The code in this repository stays MIT.
- `data/layers/layer_forest_baseline.geojson` (derived 83 m Riau forest mask from JRC GFC2020 v4, `doi:10.2905/JRC.3KATEH8`): provided by European Commission Joint Research Centre free of charge, without restriction of use, with required citation to Bourgoin et al. (2026).
- `data/layers/layer_supported_region_idn.geojson` (Indonesia subset from Natural Earth 1:10m Admin 0 Countries v5.1.1): public domain (`https://www.naturalearthdata.com/about/terms-of-use/`).
- `data/corpus/*`, `data/manifests/*`, `results/eval/*`: synthetic fixtures and evaluation outputs constructed by the project authors under the repository MIT licence (`LICENSE`).

### Not committed in the repository

- `data/layers/layer_concessions_riau.geojson` (derived from `Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020.zip`): gitignored and not redistributed because the source metadata states no licence (`UNVERIFIED`). Only `data/layers/concessions.provenance.json` is committed.
- Descals et al. (2024) planting year GeoTIFF tiles (`doi:10.5281/zenodo.13379129`, CC BY 4.0): not committed due to archive size (146.5 MB zip). Only `data/layers/descals-yop-riau-tiles.manifest.json` and `results/age-histogram.json` are committed.
- Raw JRC GFC2020 v4 GeoTIFF tiles: not committed due to size (~437 MB across two tiles). Only the derived 4.34 MB vector layer is committed.
