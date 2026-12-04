# Data Sources, Licences, and Attribution

This document records every external dataset, literature source, and synthetic fixture used or documented by the Paper B prototype. All licences, DOIs, author lists, versions, and attribution texts below come directly from pages fetched with `curl` or from Crossref API metadata, or are explicitly marked `UNVERIFIED`.

## Summary

| Dataset / Source | Role in prototype | Version / Year | DOI | Licence status | Redistributed in repo |
| --- | --- | --- | --- | --- | --- |
| Hansen / UMD / Google / USGS / NASA Global Forest Change | Tree-cover loss 2021 to 2025 (`layer_loss.geojson`) and superseded 2020 baseline proxy | GFC-2025-v1.13 (2026) | `10.1126/science.1244693` (associated paper) | CC BY 4.0 (verified verbatim) | Yes (derived Riau vector layer) |
| OpenStreetMap protected areas | Protected area overlap screen, WDPA proxy (`layer_protected.geojson`) | Live OSM extract (2026-11-10) | None | ODbL 1.0 (verified verbatim, derived layer released under ODbL 1.0, see the decision below) | Yes (derived Riau vector layer) |
| JRC GFC2020 v4 | 2020 forest baseline (`layer_forest_baseline.geojson`) | v4 (2026) | `10.2905/JRC.3KATEH8` | Free of charge, without restriction of use (verified verbatim, Copernicus Regulation URL not linked on page) | Yes (derived 83 m vector subset) |
| Descals et al. 2024 Global Oil Palm Planting Year | Oil palm planting year raster for age class check (`raster_planting_year`) | v1.2 (2024) | `10.5281/zenodo.13379129` (dataset), `10.5194/essd-16-5111-2024` (paper) | CC BY 4.0 (verified verbatim) | No (manifest and audit histogram only) |
| Natural Earth 1:10m Admin 0 Countries | Supported region filter for Indonesia (`layer_supported_region_idn.geojson`) | v5.1.1 (2022) | None | Public domain (verified verbatim) | Yes (IDN subset GeoJSON) |
| Greenpeace Indonesia Oil Palm Concessions Map | Indicative concession proxy for legality limb (`layer_concessions_riau.geojson`, gitignored) | Nov 2020 | `UNVERIFIED` | `UNVERIFIED` (disclaimer only, no licence found) | No (gitignored, provenance metadata only) |
| Monzon et al. 2023 | Yield gap literature reference for production cap | 2023 | `10.1016/j.agsy.2023.103689` | Crossref lists Elsevier TDM and `http://creativecommons.org/licenses/by-nc-nd/4.0/` | No (read only: full text read 2026-12-04, Fig. 4 as a plot, approximate values, no data copied) |
| Zhao et al. 2023 | Replanting and yield literature reference for production cap | 2023 | `10.1016/j.agsy.2023.103714` | Crossref lists Elsevier TDM / STM-ASF policy links | No (citation only, accepted manuscript read for the age shape, tonnes by age `UNVERIFIED`) |
| Synthetic data (corpus, random plots, manifests) | Deterministic engine, evaluation, and prompt-injection fixtures | 2026 | None | Constructed by project authors (MIT in prototype) | Yes (`data/corpus/`, `data/manifests/`, `results/eval/`) |

---

## 1. Hansen Global Forest Change (GFC-2025-v1.13)

- **What it is:** Global Landsat-derived tree-cover canopy density (year 2000) and annual gross tree-cover loss (2001 to 2025) at 1 arc-second resolution. The earlier release GFC-2024-v1.12 is superseded by this version (kept as `loss_gfc2024_v112_superseded` in `prototype/data/layers/provenance.json`).
- **Publisher:** Global Land Analysis and Discovery (GLAD) laboratory, Department of Geographical Sciences, University of Maryland, in partnership with Google, USGS, NASA, and Global Forest Watch (GFW).
- **Authors:** M. C. Hansen, P. V. Potapov, R. Moore, M. Hancher, S. A. Turubanova, A. Tyukavina, D. Thau, S. V. Stehman, S. J. Goetz, T. R. Loveland, A. Kommareddy, A. Egorov, L. Chini, C. O. Justice, and J. R. G. Townshend.
- **Year:** 2013 (journal article), 2026 (v1.13 data release, tile files last modified March 2026).
- **Version:** `GFC-2025-v1.13`.
- **DOI:** `10.1126/science.1244693` (associated Science journal article). No separate dataset DOI is listed on the download page. The DOI resolves on Crossref (`https://api.crossref.org/works/10.1126/science.1244693`, seen 2026-12-02) as Science 342(6160) 850-853. Only that was checked.
- **Landing URLs fetched:**
  - Publisher dataset index: `https://glad.umd.edu/dataset` (links to `https://glad.earthengine.app/view/global-forest-change`)
  - Data download page: `https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html`
- **Licence (verbatim from `https://storage.googleapis.com/earthenginepartners-hansen/GFC-2025-v1.13/download.html`):**
  > "This work is licensed under a Creative Commons Attribution 4.0 International License. You are free to copy and redistribute the material in any medium or format, and to transform and build upon the material for any purpose, even commercially. You must give appropriate credit, provide a link to the license, and indicate if changes were made."
- **Required attribution text (verbatim from the same page):**
  - Display credit:
    > "Source: Hansen/UMD/Google/USGS/NASA"
  - Citation credit:
    > "Hansen, M. C., P. V. Potapov, R. Moore, M. Hancher, S. A. Turubanova, A. Tyukavina, D. Thau, S. V. Stehman, S. J. Goetz, T. R. Loveland, A. Kommareddy, A. Egorov, L. Chini, C. O. Justice, and J. R. G. Townshend. 2013. High-Resolution Global Maps of 21st-Century Forest Cover Change. Science 342 (15 November): 850-53. Data available on-line from: https://glad.earthengine.app/view/global-forest-change."
- **Retrieval date:** 2026-11-10 (tile subset), 2026-12-02 (v1.13 licence and attribution page re-fetched and verified).
- **SHA-256:**
  - Derived file `prototype/data/layers/layer_loss.geojson`: `900c5f2f5d15df7de76b00a40e7b1486e31b5204a43782799545455386be098d`
  - Raw source tiles (`10N_100E`, `00N_100E`): read via HTTP range requests, raw tiles not stored in `_raw-data`.
- **Redistributed in repo:** Yes. `prototype/data/layers/layer_loss.geojson` (20.9 MB, 17,283 features, 368,225 ha). An earlier Hansen-derived 2020 forest baseline proxy (`forest_baseline_hansen_proxy_superseded` in `provenance.json`) is no longer in the repository and has been replaced by JRC GFC2020 v4.
- **Prototype usage and limits:** Windowed read over the Riau bounding box (`100.0,-1.2,103.9,2.6`) for `lossyear` in 2021 to 2025 (values 21 to 25) and `treecover2000 >= 30%`, sieved (`< 1.0 ha` raw, `< 5.0 ha` polygonised, the 5 ha filter is applied before simplification so a few simplified polygons are smaller, the minimum is 4.61 ha), simplified (Douglas-Peucker `0.00018 deg`), and snapped to a `1e-5 deg` grid. Limits: ~30 m native resolution, under-reports small-scale clearing under 5 ha, ends in 2025 in v1.13, and detects any stand-replacement tree-cover loss (including oil palm or acacia plantation rotation), not solely natural forest deforestation.

---

## 2. OpenStreetMap Protected Areas

- **What it is:** Volunteer-mapped protected area, national park, and nature reserve polygons queried from OpenStreetMap via the Overpass API as a substitute for the World Database on Protected Areas (WDPA).
- **Publisher:** OpenStreetMap Foundation (OSMF).
- **Authors:** OpenStreetMap contributors.
- **Year:** 2026 (live extract at retrieval date).
- **Version:** OSM live data at 2026-11-10.
- **DOI:** None.
- **Landing URLs fetched:**
  - `https://www.openstreetmap.org/copyright`
  - `https://osmfoundation.org/wiki/Licence/Attribution_Guidelines`
- **Licence (verbatim from `https://www.openstreetmap.org/copyright`):**
  > "OpenStreetMap is open data, licensed under the Open Data Commons Open Database License (ODbL) by the OpenStreetMap Foundation (OSMF). In summary: You are free to copy, distribute, transmit and adapt our data, as long as you credit OpenStreetMap and its contributors. If you alter or build upon our data, you may distribute the result only under the same license."
- **Required attribution text (verbatim from `https://www.openstreetmap.org/copyright` and `https://osmfoundation.org/wiki/Licence/Attribution_Guidelines`):**
  > "Where you use OpenStreetMap data, you are required to do the following two things: Provide credit to OpenStreetMap by displaying our attribution notice. Make clear that the data is available under the Open Database License."
  > "The historical forms of attribution “© OpenStreetMap contributors” or “© OpenStreetMap” are acceptable."
  > "You must include attribution to OpenStreetMap and either the text of the ODbL or a link to it as part of the database, derivative database, or database as part of a collective database. You must include the notices in a location (such as a relevant directory) where users would be likely to look for it, such as a readme file, or within the data or metadata."
- **Retrieval date:** 2026-11-10 (data extract), 2026-12-02 (licence and attribution guidelines verified).
- **SHA-256:**
  - Derived file `prototype/data/layers/layer_protected.geojson`: `c7d1441212a6278544cf4fda430dc8ff6f223adb184d6521ea4d97f5f98e0bda`
- **Redistributed in repo:** Yes. `prototype/data/layers/layer_protected.geojson` (0.35 MB, 89 features).
- **Decision (4 Dec 2026, delegated to the maintainers by the owner, not legal advice):** `layer_protected.geojson` is treated as an ODbL 1.0 Derived Database. It is made available under the Open Database License 1.0 with the attribution notice in `prototype/data/layers/README.md` and `prototype/NOTICE.md`, so anyone who receives it may use and share it under those terms, and any further adapted version of that layer must also be shared under ODbL. The repository code stays MIT and is not a derivative of the database. Figures, tables and verdicts built from the layer are Produced Works and only need the attribution. Any future OSM derived layer follows the same rule. Revisit this if a lawyer advises otherwise.
- **Prototype usage and limits:** Queried via Overpass API (`boundary=protected_area | boundary=national_park | leisure=nature_reserve`) inside the Riau bounding box, assembled from relations, simplified (`0.0003 deg`), snapped to `1e-5 deg`, and filtered to `>= 1 ha`. Limits: indicative proxy only (not official WDPA or Indonesian KLHK gazetted boundaries), incomplete OSM relations are skipped, overlapping features are not deduplicated, and the rectangular bounding box captures foreign areas in Malaysia and Singapore (filtered separately by `supported_region`).

---

## 3. JRC Global Forest Cover 2020 (GFC2020 v4)

- **What it is:** Global 10 m forest cover baseline map for the year 2020 aligned with FAO-FRA and EUDR forest definitions (excluding agricultural and plantation land uses such as oil palm).
- **Publisher:** European Commission, Joint Research Centre (JRC).
- **Authors:** Clement Bourgoin, Frederic Achard, Rene Beuchle, Silvia Carboni, Joao Carreiras, Daniele Marinelli, Xavier Rotllan-Puig, Dario Simonetti, and Rene Colditz.
- **Year:** 2026.
- **Version:** `v4`.
- **DOI:** `10.2905/JRC.3KATEH8` (PID: `http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580`).
- **Landing URL fetched:** `https://forobs.jrc.ec.europa.eu/GFC`
- **Licence (verbatim from `https://forobs.jrc.ec.europa.eu/GFC`):**
  > "All data here are produced under studies funded by the Directorate-General for Environment of the European Commission through the Dev-ForObs project. All data are provided free-of-charge, without restriction of use. For the full license information see the Copernicus Regulation of the European Commission. Publications, models and data products that make use of this dataset must include proper acknowledgement, including citing dataset as in the following citation:"
  Note: The phrase "Copernicus Regulation of the European Commission" on `https://forobs.jrc.ec.europa.eu/GFC` is plain text without a hyperlink, so the full regulation text URL is not linked on the fetched page.
- **Required attribution text (verbatim from `https://forobs.jrc.ec.europa.eu/GFC`):**
  > "Bourgoin, Clement; Achard, Frederic; Beuchle, Rene; Carboni, Silvia; Carreiras, Joao; Marinelli, Daniele; Rotllan-Puig, Xavier; Simonetti, Dario; Colditz, Rene (2026): Global map of forest cover 2020 - version 4. European Commission, Joint Research Centre [Dataset] doi: 10.2905/JRC.3KATEH8 PID: http://data.europa.eu/89h/cf7c49ea-8f00-4c5a-bd40-6f25dc341580"
- **Retrieval date:** 2026-12-02.
- **SHA-256:**
  - Derived file `prototype/data/layers/layer_forest_baseline.geojson`: `7d398d3841817a5c671938c016855d4d3edfe99973b779cc2e50693bdaa704ab`
  - Raw source tiles (`_raw-data/downloads/jrc-gfc2020-v4/SHA256SUMS`):
    - `JRC_GFC2020_V4_N10_E100.tif`: `eb98fcb99099340b1b23de29d364778238dba2b6c3d414afb9575ba9dfb489b0`
    - `JRC_GFC2020_V4_N0_E100.tif`: `e35552e19642a055aea504ebc5d456ad4b47e2c13386d6d571b2dc278d6dd779`
- **Redistributed in repo:** Yes (derived 83 m vector subset `prototype/data/layers/layer_forest_baseline.geojson`, 4.34 MB, 2,646 features). Raw GeoTIFF tiles are not committed.
- **Prototype usage and limits:** Two 10 m tiles cropped to the Riau bounding box, aggregated in 9 x 9 blocks (~83 m) with `>= 0.5` forest fraction, sieved to ~15 ha minimum area, simplified (`0.0008 deg`), and snapped to `1e-5 deg`. Limits: aggregation and 15 ha sieving remove small forest patches (97.97% point agreement with raw 10 m pixels in `prototype/JRC-REPORT.md`), static 2020 snapshot, and the JRC v4 technical report was listed on the page as expected by December 2026.

---

## 4. Descals et al. 2024 Global Oil Palm Extent and Planting Year

- **What it is:** Global 30 m Landsat-derived oil palm extent and planting year raster covering 1990 to 2021.
- **Publisher:** Zenodo (dataset) and Copernicus Publications / Earth System Science Data (companion data description paper).
- **Authors:**
  - Zenodo dataset record (`10.5281/zenodo.13379129`): Adrià Descals (only creator listed on the Zenodo record).
  - ESSD paper (`10.5194/essd-16-5111-2024`): Adrià Descals, David L. A. Gaveau, Serge Wich, Zoltan Szantoi, and Erik Meijaard.
- **Year:** 2024 (dataset published 2024-08-27, paper published 2024-11-06).
- **Version:** `v1.2`.
- **DOI:** `10.5281/zenodo.13379129` (versioned dataset), `10.5281/zenodo.11034130` (concept), `10.5194/essd-16-5111-2024` (ESSD paper).
- **Landing URLs fetched:**
  - `https://zenodo.org/records/13379129` (and `https://zenodo.org/api/records/13379129`)
  - `https://essd.copernicus.org/articles/16/5111/2024/`
- **Licence (verbatim from `https://zenodo.org/records/13379129` and `https://essd.copernicus.org/articles/16/5111/2024/`):**
  - Zenodo record rights block:
    > "Creative Commons Attribution 4.0 International"
  - Zenodo API license ID: `cc-by-4.0`.
  - ESSD paper page:
    > "© Author(s) 2024. This work is distributed under the Creative Commons Attribution 4.0 License."
- **Required attribution text:** Neither fetched page specifies a mandatory verbatim attribution string beyond CC BY 4.0 credit. The dataset citation from the ESSD paper reference list is:
  `Descals, A.: Global oil palm extent and planting year from 1990 to 2021 (Version 1.2), Zenodo [data set], https://doi.org/10.5281/zenodo.13379129, 2024.`
- **Retrieval date:** 2026-12-02.
- **SHA-256:**
  - Downloaded archive `GlobalOilPalm_OP-YoP.zip`: `82a0d87d5469478e6705d6eb1ba66fb5008eeb38a459ffabf89c3689dcb56f28` (MD5 `7c7404d8ffd8d290c36c191c118b5ad1` matches Zenodo API record).
  - Manifest `prototype/data/layers/descals-yop-riau-tiles.manifest.json`: `3b1c1c336dea95dfa71dd306f3e24ec30b66f30d350281e91879e36723d19873` (lists individual SHA-256 hashes for all 25 Riau tiles).
- **Redistributed in repo:** No. Only the tile manifest (`prototype/data/layers/descals-yop-riau-tiles.manifest.json`) and pixel histogram (`prototype/results/age-histogram.json`) are committed.
- **Prototype usage and limits:** Evaluates planting year and derived age class for Riau plots via `prototype/eval/age-eval.mjs` when `GEOTRACE_AGE_TILES_DIR` is provided. Limits: 30 m Landsat product ending in 2021 (post-2021 planting or replanting is invisible), planting year reflects lowest NDWI land-preparation date rather than field planting date, smallholder RMSE is 4.89 years versus 2.02 years for industrial plantations (Descals et al. 2024), and pixel values `0`, `1989`, and `2022` are not documented by the publisher and are inferred from the empirical value set.

---

## 5. Natural Earth 1:10m Admin 0 Countries

- **What it is:** Public domain 1:10m global country boundary vector dataset, filtered to Indonesia (`ADM0_A3=IDN`) as a supported-region mask.
- **Publisher:** Natural Earth.
- **Authors:** Tom Patterson and Nathaniel Vaughn Kelso, and contributors.
- **Year:** 2022 (`v5.1.1`).
- **Version:** `5.1.1`.
- **DOI:** None.
- **Landing URLs fetched:**
  - `https://www.naturalearthdata.com/downloads/10m-cultural-vectors/`
  - `https://www.naturalearthdata.com/about/terms-of-use/`
- **Licence (verbatim from `https://www.naturalearthdata.com/about/terms-of-use/`):**
  > "All versions of Natural Earth raster + vector map data found on this website are in the public domain. You may use the maps in any manner, including modifying the content and design, electronic dissemination, and offset printing."
- **Required attribution text (verbatim from `https://www.naturalearthdata.com/about/terms-of-use/`):**
  > "Crediting the authors is unnecessary. However, if you wish to cite the map data, simply use one of the following. Short text: Made with Natural Earth. Long text: Made with Natural Earth. Free vector and raster map data @ naturalearthdata.com."
- **Retrieval date:** 2026-12-02.
- **SHA-256:**
  - Source zip `ne_10m_admin_0_countries.zip`: `ce1ac7036499a0edd641fbc093cd209a98f96a49d2eca8480aaacad35138a7f6`
  - Derived file `prototype/data/layers/layer_supported_region_idn.geojson`: `1249c0834fa75889218d22de3cf06a5c9fe315be94ba0eae60da7902b6e420d5`
- **Redistributed in repo:** Yes. `prototype/data/layers/layer_supported_region_idn.geojson` (0.75 MB, 1 feature).
- **Prototype usage and limits:** Used solely as a fail-closed supported-region filter (`supportedRegion`) in the legality limb so foreign protected-area overlays in Malaysia or Singapore route to `Review` (`outside_supported_region`) rather than Indonesian `unauthorized_land_use` Fails. Limits: 1:10m scale coastline is coarse, so coastal Indonesian plots (for example on small islands) can fall outside the polygon and route to `Review`.

---

## 6. Greenpeace Indonesia Oil Palm Concessions Map (Nov 2020)

- **What it is:** Compiled shapefile of Indonesian oil palm concessions (`PO_Indonesia_November_2020_Version_Typo_check`, 12,259 features nationally, 795 features in Riau) used as an indicative legality proxy.
- **Publisher:** Greenpeace Indonesia (per `.shp.xml` metadata).
- **Authors:** `UNVERIFIED` (compiled from public sources including BPN, Geo RSPO, Jikalahari, and MoEF per `SOURCES` attribute and `.shp.xml`).
- **Year:** 2020 (source dates 2007 to 2020, latest review November 2020).
- **Version:** November 2020.
- **DOI:** `UNVERIFIED` (none stated in metadata).
- **Landing URL fetched:** `UNVERIFIED`. The zip archive was supplied directly by the owner. A web search found a Greenpeace Southeast Asia report PDF (`https://www.greenpeace.org/static/planet4-southeastasia-stateless/2021/10/85efa777-illegal_palm_oil_in_forest_estate.pdf`) referencing the November 2020 concessions map, but no standalone dataset landing page or download page with dataset terms was found. A later search (4 Dec 2026) pointed to Greenpeace's Kepo Hutan portal (`kepohutan.greenpeace.org`, pages `about` and `downloads`), whose search summary says its concession maps are unofficial copies and that the license is given on each layer page. That summary was not fetched here and the host did not resolve from this machine on 4 Dec 2026, so nothing was read and no license is claimed. **Decision (4 Dec 2026, delegated to the maintainers by the owner):** treat the map as all rights reserved. The derived layer stays gitignored and is never committed or shipped, the license stays `UNVERIFIED`, and the legality limb works only when an operator supplies the file. Revisit when the Kepo Hutan layer page for the November 2020 map can be read and states a license.
- **Licence:** `UNVERIFIED`. The `.shp.xml` metadata contains no licence element or use constraints, only a website disclaimer quoted in `prototype/LEGALITY-REPORT.md`.
- **Required attribution text:** `UNVERIFIED`.
- **Retrieval date:** `UNVERIFIED` (archive supplied by the owner, extracted 2026-12-02).
- **SHA-256:**
  - Source zip `Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020.zip`: `1bdd42104ce6463034a3e645d443529b6942c38800d41cf9b74ebb36de61a92d`
  - Gitignored derived file `layer_concessions_riau.geojson`: `23c96480ed6307437b4baaa62b53ffbc32a67fe9dadb1c69a4d78a595764d792`
- **Redistributed in repo:** No. Because the licence is `UNVERIFIED`, `layer_concessions_riau.geojson` is gitignored and only `prototype/data/layers/concessions.provenance.json` is committed.
- **Prototype usage and limits:** Optional opt-in legality limb (`prototype/packages/core/src/legality.js`) checking whether plots fall inside concessions with a known `LEGAL_STAT`. Limits: indicative proxy with no legal authority, explicitly incomplete per `.shp.xml`, 74% of Riau features (592 of 795) have `no data` for `LEGAL_STAT`, and `Location Permit` (Ijin Lokasi) is an early permit rather than a cultivation right.

---

## 7. Yield Curve Literature References (Monzon et al. 2023 and Zhao et al. 2023)

### 7a. Monzon et al. 2023

- **What it is:** Journal article on smallholder oil palm yield gaps, referenced as background for the prototype's mass-balance production cap limb.
- **Publisher:** Elsevier BV (`Agricultural Systems`, volume 210, article `103689`).
- **Authors (from Crossref):** Juan Pablo Monzon, Ya Li Lim, Fatima A. Tenorio, Rana Farrasati, Iput Pradiko, Hendra Sugianto, Christopher R. Donough, Juan I. Rattalino Edreira, Suroso Rahutomo, Fahmuddin Agus, Maja A. Slingerland, Mink Zijlstra, Shofia Saleh, Fakhrizal Nashr, Denni Nurdwiansyah, Nadib Ulfaria, Nurul L. Winarni, Nurbaya Zulhakim, and Patricio Grassini.
- **Title:** Agronomy explains large yield gaps in smallholder oil palm fields.
- **Year:** 2023 (August 2023).
- **Version:** Version of record.
- **DOI:** `10.1016/j.agsy.2023.103689`.
- **Landing URL fetched:** `https://api.crossref.org/works/10.1016/j.agsy.2023.103689` (Crossref metadata API, Elsevier publisher HTML pages were unreadable).
- **Licence:** Crossref metadata lists `http://creativecommons.org/licenses/by-nc-nd/4.0/` (version of record, start 2023-05-24) and Elsevier TDM licences (`https://www.elsevier.com/tdm/userlicense/1.0/`, `https://www.elsevier.com/legal/tdmrep-license`).
- **Required attribution text:** Standard academic citation.
- **Read status (2026-12-04):** Full text read from the open access copy `https://edepot.wur.nl/636416` (13 pages, sha256 `98884c2dbd75b57e79774f951dc807d7a97bc627593ca9b91f04776eaffa1fac`). It is a READ source only: no data file was copied and nothing from it is redistributed. Licence quote, verbatim from page 1 of that PDF: "This is an open access article under the CC BY-NC-ND license (http://creativecommons.org/licenses/by-nc-nd/4.0/)." Fig. 4 (large company blocks, 207 blocks, 1908 block-years, Sumatra and Kalimantan, 2010 to 2020) is read only as a plot, so values taken from it are APPROXIMATE (about +/- 2 t): best blocks about 40 to 46 t FFB/ha/yr at ages 7 to 10, ten best per age about 36 to 43 at ages 6 to 12 and about 28 to 33 beyond age 19. They show that the Permentan class maxima (28, 35, 27) are not a ceiling against observation. Sec. 2.3 treats smallholder yields above 35 t/ha as unrealistic. Open item: calibration needs the underlying data (Agus et al. 2023, cited inside Monzon and not fetched, or company records). The 30.6 t FFB/ha attainable yield is cited in Zhao et al. 2023 to Monzon et al. 2021, not to this paper.
- **Retrieval date:** 2026-12-02 (Crossref metadata), 2026-12-04 (full text).
- **SHA-256:** `98884c2dbd75b57e79774f951dc807d7a97bc627593ca9b91f04776eaffa1fac` for the PDF (not committed). No data file.
- **Redistributed in repo:** No.

### 7b. Zhao et al. 2023

- **What it is:** Journal article on replanting and yield increase strategies for Indonesian oil palm, referenced as background for the prototype's mass-balance production cap limb.
- **Publisher:** Elsevier BV (`Agricultural Systems`, volume 210, article `103714`).
- **Authors (from Crossref):** Jing Zhao, Andrew J. Elmore, Janice Ser Huay Lee, Izaya Numata, Xin Zhang, and Mark A. Cochrane.
- **Title:** Replanting and yield increase strategies for alleviating the potential decline in palm oil production in Indonesia.
- **Year:** 2023 (August 2023).
- **Version:** Version of record.
- **DOI:** `10.1016/j.agsy.2023.103714`.
- **Landing URL fetched:** `https://api.crossref.org/works/10.1016/j.agsy.2023.103714` (Crossref metadata API, Elsevier publisher HTML pages were unreadable).
- **Licence:** Crossref metadata lists Elsevier TDM licences (`https://www.elsevier.com/tdm/userlicense/1.0/`, `https://www.elsevier.com/legal/tdmrep-license`) and STM-ASF policy links (`https://doi.org/10.15223/policy-017` and related policies). Full open-access licence status is `UNVERIFIED` from Crossref alone.
- **Required attribution text:** Standard academic citation.
- **Read status (2026-12-03):** The accepted manuscript at `https://par.nsf.gov/servlets/purl/10488429` (NSF Public Access Repository, labelled Accepted Manuscript) was read by the owner side for the age shape (bearing from about 3 years, peak around 8 to 9, maintained to 18, decline from 19) and for the 2020 national means (15.3 and 19.7 t FFB/ha) and the attainable 30.6 t FFB/ha. The publisher version was not read. The PDF is not committed and its licence is `UNVERIFIED` (the PDF states none).
- **Retrieval date:** 2026-12-02 (Crossref metadata), 2026-12-03 (accepted manuscript).
- **SHA-256:** Not applicable (no data file).
- **Redistributed in repo:** No.

### Prototype usage and limits for both papers

Use in the prototype (updated 4 Dec 2026, owner decision, second update). `DEFAULT_YIELD_PARAMS` in `prototype/packages/core/src/yieldCap.js` is a typical-high screen from an official potential table, not a yield estimate and not a ceiling against observation (observed large company blocks exceed it, so it can send a true high yielder to Review, and it cannot detect inflation below it). The per class values come from section 7c below (Permentan 131/2013 Tabel 3): `immature: 0`, `young: 28.0`, `prime: 35.0`, `old: 27.0` t FFB/ha/year, `k: 1`, `periodYears: 1`. The earlier flat 30.6 (Zhao et al. 2023 quoting Monzon et al. 2021) is superseded as the cap and is context only, as are the 2020 national means 15.3 and 19.7. The age class boundaries (2, 7, 18) are consistent with the Zhao age shape. Monzon et al. 2023 was read in full on 2026-12-04 but Fig. 4 only as a plot, so its values are approximate and used for wording only (section 7a). The earlier invented values (10, 25, 15) were removed.

### 7c. Permentan 131/2013, Tabel 3 (potential FFB by age)

- **What it is:** Annex of the Indonesian Ministry of Agriculture regulation, Tabel 3 "Potensi Produksi Kelapa Sawit Umur 3-25 Tahun Pada Setiap Kelas Kesesuaian Lahan" (potential production by age 3 to 25 and land suitability class S1, S2, S3), unit "TBS = Tandan Buah Segar (ton/ha/th)", credited inside the document "Sumber : PPKS (2009)" (Pusat Penelitian Kelapa Sawit). The text says "Tingkat produksi kelapa sawit yang dapat dicapai untuk setiap kelas kesesuaian lahan S1, S2, dan S3 secara potensial dapat dilihat pada Tabel 3." These are potentials (best case, good practice), mineral soil, national, no region, smallholder and estate not separated.
- **Publisher:** Kementerian Pertanian Republik Indonesia (Menteri Pertanian).
- **Title and number:** Lampiran Peraturan Menteri Pertanian Nomor 131/Permentan/OT.140/12/2013 tanggal 31 Desember 2013, "Pedoman Budidaya Kelapa Sawit (Elais guineensis) yang Baik".
- **Landing URL fetched:** `https://peraturan.bpk.go.id/Download/152995/Lamp.%20Permentan%20Nomor%20131%20Tahun%202013.pdf`, 1,476,064 bytes (equals Content-Length), 60 pages.
- **SHA-256:** `6a0860a20e90b1a0172a763f8b0ac8517b120e6c8fd74c4562a5bf1168a05a73` (recomputed 2026-12-04).
- **Retrieval date:** 2026-12-04.
- **Licence or reuse:** `UNVERIFIED`. The PDF states no reuse terms. Required attribution: `UNVERIFIED`, so cite the regulation and the PPKS (2009) credit.
- **Redistributed in repo:** No. Neither the PDF nor the whole table is committed, only four derived class ceilings.
- **Processing:** `pdftotext -layout permentan131.pdf out.txt`, then Tabel 3 was read and the S1 maximum taken over the ages in each class. Printed means 27.1, 25.0, 23.0 match the recomputed means of the 23 rows.
- **Numbers used:** young 3 to 7 is 28.0 (age 7, S1), prime 8 to 18 is 35.0 (ages 10 to 12, S1), old 19 and over is 27.0 (age 19, S1, the table ends at age 25 and ages beyond are assumed not to exceed the age 19 value), immature 0 to 2 is 0 (the table starts at age 3). Provenance entry: `data/layers/provenance.json`, `datasets.yield_potential_table`.

---

## 8. Synthetic Data (Corpus, Random Plots, and Manifests)

- **What it is:** Deterministic synthetic plot geometries, engine consistency checks, random Riau bounding-box plots, and adversarial prompt-injection manifest fixtures constructed by the project authors.
- **Publisher / Authors:** Paper B prototype authors (derived from GeoTrace prototype).
- **Year:** 2026.
- **Version:** Seed `20261130` (corpus), plus `eval/` random plot runs.
- **DOI:** None.
- **Landing URL fetched:** Not applicable (locally generated).
- **Licence:** MIT (repository prototype licence in `prototype/LICENSE`).
- **Required attribution text:** None beyond repository `LICENSE` and `NOTICE.md`.
- **Retrieval date:** Generated locally in repository.
- **SHA-256:**
  - `prototype/data/corpus/corpus.geojson`: `1ec480d3944d0cd019290d7640d68cce5da354603f11120bd58f0e8f844e731b`
  - `prototype/data/corpus/corpus-jrc-rebuilt.geojson`: `b3b185e2292580e0c5835602eceb2dc47085b834e7099cfc52d54c392179d984`
  - `prototype/data/corpus/engine-check.json`: `e71c858ead7039d8408cf258802e5845da3c3ec32f71176aac1639ae7e982f9a`
  - `prototype/data/corpus/engine-check-jrc-rebuilt.json`: `f0be65a31c565c42a184919cd2fb6d2cccee4855bd81b537e4312438e6066ac3`
  - `prototype/data/manifests/injection-manifest.json`: `9ec7dbd1cad173c547802dc95c253f27fe9e281e86e3b827b6448a6e6d1c0675`
- **Redistributed in repo:** Yes. Committed under `prototype/data/corpus/`, `prototype/data/manifests/`, and `prototype/results/eval/`.
- **Prototype usage and limits:** Used for deterministic implementation consistency checks (`build-corpus.mjs`, `rq1_independent.py`, `legality-corpus.mjs`, `yield-corpus.mjs`) and adversarial prompt-injection tests (`injection-manifest.json`). Labels are assigned by construction against the prototype's own reference layers and thresholds, so they measure implementation consistency and never constitute field ground truth.
