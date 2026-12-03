# Data Sources Report

Branch `data-sources` in `/home/zidan/Documents/Github/thesis-paper-datasources` (from `origin/main` `6d276cc`, unpushed, `paper/main.tex` and `paper/refs-B.bib` untouched).

## What is done

1. Created [`prototype/DATA-SOURCES.md`](prototype/DATA-SOURCES.md) with a summary table and full sections for every external dataset, literature source, and synthetic fixture used or documented by the prototype: Hansen GFC-2024-v1.12 (noting the separate `hansen-2025` v1.13 branch), OpenStreetMap protected areas (ODbL 1.0, share-alike scope left as an open question for the owner), JRC GFC2020 v4 (`10.2905/JRC.3KATEH8`), Descals et al. 2024 (`10.5281/zenodo.13379129` and `10.5194/essd-16-5111-2024`), Natural Earth 1:10m Admin 0 v5.1.1 (public domain), Greenpeace Indonesia Oil Palm Concessions Map Nov 2020 (`UNVERIFIED`), Monzon et al. 2023 (`10.1016/j.agsy.2023.103689`) and Zhao et al. 2023 (`10.1016/j.agsy.2023.103714`) via Crossref metadata, and synthetic data (corpus, random plots, manifests).
2. Updated [`prototype/data/layers/provenance.json`](prototype/data/layers/provenance.json) with a top-level `note` pointing to `prototype/DATA-SOURCES.md` and added `license` fields where missing on non-Hansen entries, leaving `loss` and `forest_baseline_hansen_proxy_superseded` untouched for the `hansen-2025` branch. Parsed and validated with `python3`.
3. Extended [`prototype/NOTICE.md`](prototype/NOTICE.md) with a data files and licensing section (committed vs. uncommitted files).
4. Created [`prototype/data/layers/README.md`](prototype/data/layers/README.md) with the OpenStreetMap ODbL 1.0 attribution notice (`© OpenStreetMap contributors`) and layer summary.
5. Linked `DATA-SOURCES.md` from [`prototype/README.md`](prototype/README.md) and created root [`README.md`](README.md) with a Data Sources and Licensing section.
6. Skipped `CITATION.cff` at the repository root because verified author metadata (full author list, affiliations, ORCIDs) is not available from verified repository metadata (`git config` is not verified metadata).

## Measured vs assumed

- Measured / verified: All verbatim licence quotes and attribution texts for Hansen GFC-2024-v1.12 (since superseded by GFC-2025-v1.13, see prototype/HANSEN-2025-REPORT.md), OpenStreetMap, JRC GFC2020 v4, Descals et al. 2024, and Natural Earth 1:10m Admin 0 were fetched directly with `curl` on 2026-12-02, and Hansen, JRC, and OSM quotes were re-fetched and substring-verified at the end. Crossref metadata was fetched for Monzon et al. 2023 and Zhao et al. 2023. `provenance.json` and `concessions.provenance.json` parsed as valid JSON with `python3`.
- Left `UNVERIFIED`:
  - Greenpeace Indonesia Oil Palm Concessions Map (Nov 2020) `sourceUrl`, `doi`, `licence`, `requiredAttribution`, and `retrievalDate`: zip was owner-supplied, `.shp.xml` contains only a disclaimer and no licence, and web search found a Greenpeace report PDF referencing the map but no dataset landing page or licence terms.
  - JRC GFC2020 v4 Copernicus Regulation URL: the JRC page refers to "the Copernicus Regulation of the European Commission" as plain text without a hyperlink, so no unlinked URL was guessed.
  - Descals et al. 2024 exact mandatory attribution string: neither Zenodo nor ESSD specifies a mandatory attribution string beyond CC BY 4.0 credit, so the ESSD reference-list citation is recorded.
  - Monzon et al. 2023 and Zhao et al. 2023 yield curve numbers: Elsevier publisher HTML pages were unreadable, so only Crossref citation metadata was recorded and yield numbers remain `UNVERIFIED`.
  - Zhao et al. 2023 open-access licence status: Crossref lists Elsevier TDM and STM-ASF policy links rather than a CC licence URL.

## Commands to reproduce

```bash
cd /home/zidan/Documents/Github/thesis-paper-datasources
python3 -m json.tool prototype/data/layers/provenance.json > /dev/null
python3 -m json.tool prototype/data/layers/concessions.provenance.json > /dev/null
```

## Open problems

1. Owner decision needed on whether redistributing `prototype/data/layers/layer_protected.geojson` (derived from OSM) requires ODbL 1.0 share-alike terms on that layer.
2. Greenpeace concessions layer remains `UNVERIFIED` and gitignored until an authoritative source URL and licence are obtained.
3. `CITATION.cff` was skipped pending verified author metadata from the owner.
4. `DEFAULT_YIELD_PARAMS` in `prototype/packages/core/src/yieldCap.js` still uses invented placeholders until a readable, locally calibrated source is verified.
