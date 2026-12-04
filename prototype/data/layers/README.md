# Reference Layers

This directory contains the spatial reference layers and provenance metadata used by the Paper B prototype. Full dataset documentation, verbatim licence quotes, SHA-256 hashes, and limits are in [`../../DATA-SOURCES.md`](../../DATA-SOURCES.md).

## OpenStreetMap Attribution Notice

`layer_protected.geojson` contains data derived from OpenStreetMap.

- Attribution: **© OpenStreetMap contributors** (`https://www.openstreetmap.org/copyright`)
- Licence: Available under the **Open Data Commons Open Database License (ODbL) 1.0** (`https://www.openstreetmap.org/copyright`)
- This layer is a Derived Database made available under ODbL 1.0: you may use and share it under those terms, and an adapted version must also be shared under ODbL. The code in this repository is MIT and is not covered by this.

## Committed Layers

| File | Source | Licence |
| --- | --- | --- |
| `layer_loss.geojson` | Hansen / UMD / Google / USGS / NASA GFC-2025-v1.13 (loss 2021 to 2025, changes made: windowed, filtered, polygonised, simplified) | CC BY 4.0 |
| `layer_protected.geojson` | OpenStreetMap (Overpass extract, WDPA substitute) | ODbL 1.0 |
| `layer_forest_baseline.geojson` | JRC GFC2020 v4 (`10.2905/JRC.3KATEH8`) | Free of charge, without restriction of use (citation required) |
| `layer_supported_region_idn.geojson` | Natural Earth 1:10m Admin 0 Countries v5.1.1 | Public domain |
| `descals-yop-riau-tiles.manifest.json` | Descals et al. 2024 (`10.5281/zenodo.13379129`) tile manifest | CC BY 4.0 (tiles not committed) |
| `concessions.provenance.json` | Greenpeace Indonesia Oil Palm Concessions Map Nov 2020 | `UNVERIFIED` (derived layer gitignored, not committed) |
