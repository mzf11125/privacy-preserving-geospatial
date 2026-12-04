# Legality limb report

Branch real-legality. Everything here is plumbing on an incomplete, indicative proxy. No accuracy claim is made and none can be, because there is no ground truth for legality in this repository.

**Regenerated 3 Dec 2026 on the current engine.** Baseline JRC GFC2020 v4 forest layer, loss layer Hansen GFC-2025-v1.13 (2021 to 2025), Natural Earth 1:10m Indonesia as supported region, legality enabled, concession layer re-derived from the owner shapefile (derived sha256 23c96480ed6307437b4baaa62b53ffbc32a67fe9dadb1c69a4d78a595764d792, 795 features, untracked, license UNVERIFIED). The `rulesetId` inside `results/legality/legality-corpus.json` carries YIELD, FOREST, LOSS and LEGAL segments. Command, run in `prototype/`: `nice -n 10 node eval/legality-corpus.mjs` and `nice -n 10 node eval/legality-overlays.mjs` (the overlays file came out byte identical). The tables in this section below use these numbers. Older sections that quote 839 / 655 / 6 describe the superseded proxy baseline.

## 1. Audit of what was enforced before this change

Read from prototype/packages/core/src/rules.js, reasons.js, verify.js and prototype/packages/oracle/src/oracle.js, layers.js.

| Item | Before |
| --- | --- |
| Protected layer | layer_protected.geojson, 89 OSM features, merged with the forest baseline into one rule |
| Rule | protected_area_intersection, first hit of forest baseline or protected area |
| Severity | review (reasons.js). It never produced a Fail |
| Threshold | none, any intersection above MIN_OVERLAP_HA of 0.0001 ha fires, partial or full |
| Corpus category protected_or_baseline | 6 plots, all expected Review with rule protected_area_intersection (data/corpus/corpus.geojson) |
| Concession or permit check | none. oracle.js said legality was not implemented, which was accurate |

Conclusion: the paper sentence that legality is not implemented does not understate the code in any meaningful way. What existed was a protected area overlap routed to Review, which is a spatial hazard screen and not a legality limb. There was no concession or permit logic and no way for a protected overlap to Fail.

## 2. Real concession data

Source: Greenpeace_Indonesia_Oil_Palm_Concessions_Map_Nov_2020.zip, sha256 1bdd42104ce6463034a3e645d443529b6942c38800d41cf9b74ebb36de61a92d, verified against the SHA256 file. Extracted to _raw-data/downloads/greenpeace-concessions-2020/. Read only with pyshp 3.1.11 in .venv-legality, run with python3 -I, nothing from the archive was executed.

Metadata (.shp.xml) facts. Title PO_Indonesia_November_2020_Version_Typo_check, credit Greenpeace Indonesia, 12,259 features, WGS 84, polygon, date of content "Various source dates 2007-2020, latest review of data November 2020".

Caution, verbatim: "Dataset is compiled from the best available publicly available datasets and therefore does not represent complete information on oil palm concessions in Indonesia".

Licence or use terms: UNVERIFIED. The metadata has no licence element and no use constraints. The only rights related text is a disclaimer, quoted in full below. Because the licence is unverified, no derived data is committed. The Riau layer file is gitignored. Only metadata is committed (prototype/data/layers/concessions.provenance.json).

Disclaimer, verbatim: "Please read this disclaimer carefully. If you are unwilling to accept the terms and conditions in this disclaimer, do not use the site. By using the site, you are indicating that you agree to follow and be bound by the following terms and conditions.The content on the site is intended to provide information to the public. Any opinions expressed through content based on the data on the site are the opinions of the particular author and may not reflect the opinions of Greenpeace Indonesia. Although Greenpeace Indonesia tries to ensure the accuracy of the content, maps/data are often changing, and we cannot guarantee that all of the content is complete, accurate, or current. You should not act or refrain from acting on the basis of any content included on the site without checking on the source of data for verification and further publication. To the full extent permissible by law, Greenpeace disclaims any and all responsibility for any damages or losses (including, without limitation, personal injury, financial loss, damages for loss in business projects, loss of profits or other consequential losses) arising in contract, tort or otherwise from the use of or inability to use the sites or any material appearing on the sites, or from any action or decision taken as a result of using the sites or any such material or any other act or omission in connection with the sites"

The purpose text in the metadata is cut off in the file itself after "permit documents". The task description named BPN, Geo RSPO, Jikalahari and MoEF as sources. That is confirmed by the SOURCES attribute values in the Riau subset (see below), not by a sentence in the abstract.

Fields (dbf): PROVINCE, LEGAL_STAT, HGU, AREA_HGU, SOURCES, PELEPASAN, AREA_LEPAS, IJIN_LOKAS, AREA_ILOK, AREA_IUP, HECTARES, PERIMETER, AREA, PO_COM (company), IUP, commodity, PO_GROUP (group), DISTRICT, LIC_PROCES. There is no date field. Dates appear only inside SOURCES text.

National counts (scripts/legality/profile_concessions.py): 12,259 features, 0 null geometries. LEGAL_STAT: no data 5,929, HGU 4,435, IUP 1,323, Location Permit 571, Individual Ownership Right 1.

Riau subset (PROVINCE equals Riau, results/legality/riau-profile.json, scripts/legality/profile-riau.mjs):

| Measure | Value |
| --- | --- |
| Features | 795 (776 Polygon, 19 MultiPolygon, 43 with holes) |
| Geodesic area, sum of features, engine polygonAreaHa | 2,112,666 ha |
| HECTARES field sum | 2,110,545 ha |
| LEGAL_STAT no data | 592 features, 1,252,462 ha |
| LEGAL_STAT HGU | 183 features, 794,988 ha |
| LEGAL_STAT Location Permit | 20 features, 65,215 ha |
| PO_GROUP empty or no data | 338 of 795 |
| IUP empty | 794 of 795 |
| LIC_PROCES empty | 795 of 795 |

The sum of feature areas is not a de duplicated area, features may overlap. Kepulauan Riau (12 features) and concessions of neighbouring provinces that fall inside the Riau bounding box used by the other layers are NOT in the layer. A plot there gets no_concession_match, which is Review, so this fails closed. Top SOURCES values in Riau: Riau Province 2013 (114), Jikalahari AND updated by Greenpeace 2007 (113), Geo RSPO online map 2018 (106), BPN online map 2019 (85), Geo RSPO online map 2019 (79), MoEF online map 2013 (51).

Important consequence: 74 percent of Riau features (592 of 795) have no recorded legal status. A plot inside such a feature can never pass this limb.

Derived file: prototype/data/layers/layer_concessions_riau.geojson, 6,997,948 bytes, sha256 23c96480ed6307437b4baaa62b53ffbc32a67fe9dadb1c69a4d78a595764d792. No simplification, snapping or geometry edit was applied.

## 3. The legality rule

Code: prototype/packages/core/src/legality.js. Wiring: prototype/packages/oracle/src/oracle.js and layers.js. Layer is an INDICATIVE PROXY with no legal authority, and every reason string says so in English and Indonesian (core/src/reasons.js).

Coverage is the geodesic share of the plot inside the union of features. "Fully inside" means coverage of at least 0.999 (FULL_COVERAGE). `evaluateLegality` also accepts an optional `supportedRegion` polygon input (default `null`, meaning no polygon boundary check). When `supportedRegion` is provided, it runs before `protectedAreas` and `concessions`, so plots outside `supportedRegion` return `Review` (`outside_supported_region`) and plots whose protected area overlap is foreign are never a `Fail` for an Indonesian EUDR claim. Order of precedence:

| Condition | Outcome | Reason |
| --- | --- | --- |
| Unusable geometry, non finite or zero area, any overlay operation failing | Review | legality_unrated |
| Concession layer missing | Review | legality_layer_unavailable |
| Optional supportedRegion provided and plot coverage below 0.999 | Review | outside_supported_region |
| Plot fully inside protected area(s) | Fail | unauthorized_land_use |
| Plot fully inside concessions that all carry a known LEGAL_STAT and a non empty PROVINCE | Pass of this limb | concession_proxy_match |
| Plot fully inside concessions but some status unknown | Review | concession_status_unknown |
| Partial overlap with concessions | Review | concession_partial_overlap |
| No concession touches the plot | Review | no_concession_match |

Known statuses are HGU, IUP, Location Permit and Individual Ownership Right. "no data" is not known. Location Permit is an early permit and not a cultivation right, it counts because the source labels it a legal status, which the owner may want to tighten.

Verdict combination. In oracle.evaluate the legality outcome is folded into the status next to the spatial and production limbs, so a Pass is signed only if all three hold. A Fail from legality gives rejected and a Review gives at least review. The EIP-712 type, typehash and the contracts are unchanged, a test pins the field list.

Ruleset id. legalityRulesetId(base, descriptor) returns base plus +LEGAL: plus keccak of the canonical config (rule version, coverage threshold, known status list, layer id, version, sha256, feature count, and optional supportedRegion descriptor), the same pattern as yieldRulesetId. For the real concession layer plus the Natural Earth Indonesia boundary the id is EUDR-ID-HONESTY-1.0.0+YIELD:0xf0f54a4a...2ee5+LEGAL:0x40bc2b7ebe3e6c5a4be069dfe20d318a7fc3fa76461807e77387233f923eb8d2 (results/legality/legality-corpus.json).

Opt in. createOracle takes a legality descriptor (loadLayers().legality). Without it the oracle makes no legality claim and its id has no +LEGAL suffix, so a wallet pinning the +LEGAL id rejects it. I made it opt in so test results do not depend on whether the unlicensed layer file happens to be on disk. The existing server and scripts were not rewired to pass it. In particular, enabling legality in prototype/scripts/scenarios.mjs would turn Scenario A (a compliant plot that settles using compliant corpus plots 0 and 1) into Review (no_concession_match) unless its plot matches a concession with a known legal status, because 11 of 12 compliant corpus plots do not match a concession. That is tested in packages/oracle/test/legality.test.js and noted next to scripts/scenarios.mjs.

Not changed: computeGeoVerdict and verifyPlot (the app path) still use the old spatial rule only, so corpus expectations and engine-check.json are untouched.

## 3a. Data attribution and supported region boundary

OpenStreetMap protected areas layer (`prototype/data/layers/layer_protected.geojson`, committed in repo, `redistributedInRepo: true`, `retrievedAt: 2026-11-10`, entry `datasets.protected` in `prototype/data/layers/provenance.json`). Fetched `https://www.openstreetmap.org/copyright`, verbatim licence summary: "OpenStreetMap is open data, licensed under the Open Data Commons Open Database License (ODbL) by the OpenStreetMap Foundation (OSMF). In summary: You are free to copy, distribute, transmit and adapt our data, as long as you credit OpenStreetMap and its contributors. If you alter or build upon our data, you may distribute the result only under the same license." Verbatim credit requirement from the same page: "Where you use OpenStreetMap data, you are required to do the following two things: Provide credit to OpenStreetMap by displaying our attribution notice. Make clear that the data is available under the Open Database License." Attribution wording from `https://osmfoundation.org/wiki/Licence/Attribution_Guidelines`: "The historical forms of attribution “© OpenStreetMap contributors” or “© OpenStreetMap” are acceptable." Decision of 4 Dec 2026 (delegated to the maintainers by the owner, not legal advice): because the licence summary above says that anyone who builds upon the data may distribute the result only under the same license, `layer_protected.geojson` is treated as an ODbL 1.0 Derived Database and is made available under ODbL 1.0 with the attribution notice. See `DATA-SOURCES.md`.

Supported region boundary (`prototype/data/layers/layer_supported_region_idn.geojson`, 764 KB, sha256 `1249c0834fa75889218d22de3cf06a5c9fe315be94ba0eae60da7902b6e420d5`, `redistributedInRepo: true`, `retrievedAt: 2026-12-02`, entry `datasets.supported_region` in `prototype/data/layers/provenance.json`). Extracted from Natural Earth 1:10m Admin 0 Countries v5.1.1 (`ADM0_A3=IDN`) using `prototype/scripts/legality/extract_supported_region.py`. Fetched `https://www.naturalearthdata.com/about/terms-of-use/`, verbatim licence text: "All versions of Natural Earth raster + vector map data found on this website are in the public domain. You may use the maps in any manner, including modifying the content and design, electronic dissemination, and offset printing." Optional attribution from the same page: "Made with Natural Earth." Caveat: 1:10m boundaries are coarse near coasts and small islands, so coastal Indonesian plots can fall outside or straddle the polygon and route to `Review` (`outside_supported_region`). For example, `rand-431` on Pulau Berkey (`Cagar Alam Pulau Berkey`) falls outside the 1:10m polygon and routes to `outside_supported_region` instead of `unauthorized_land_use`.

## 4. Evaluation, plumbing only

Command: `nice -n 10 node eval/legality-corpus.mjs` and `nice -n 10 node eval/legality-overlays.mjs`. Raw outputs: `results/legality/legality-corpus.json` and `results/legality/legality-overlays.json`.

### 4a. Headline legality counts with and without verified foreign overlay cases

Under the rectangular bounding box without `supportedRegion`, 2 of 3 corpus Fails (`protected_or_baseline-061` in Johor, Malaysia and `protected_or_baseline-062` in Singapore) and 12 of 72 random Fails (`rand-276, 367, 427, 511, 743, 830, 956, 964, 1004, 1008, 1330, 1437` in Johor, Malaysia and Singapore) are coordinate verified foreign. Corpus plots that fall in foreign territory are a corpus construction problem from sampling the rectangular Riau bounding box, and the corpus file was not silently edited.

| Legality rule | Corpus 67 (raw bbox) | Corpus 65 (excl. 2 verified foreign Fails) | Corpus 67 (with supportedRegion) | Random 1500 (raw bbox) | Random 1488 (excl. 12 verified foreign Fails) | Random 1500 (with supportedRegion) |
| --- | --- | --- | --- | --- | --- | --- |
| concession_proxy_match (Pass of limb) | 8 | 8 | 8 | 122 | 122 | 122 |
| no_concession_match | 44 | 44 | 27 | 1,064 | 1,064 | 789 |
| concession_partial_overlap | 2 | 2 | 2 | 137 | 137 | 137 |
| concession_status_unknown | 3 | 3 | 3 | 105 | 105 | 105 |
| outside_supported_region | 0 | 0 | 19 | 0 | 0 | 288 |
| legality_unrated | 7 | 7 | 7 | 0 | 0 | 0 |
| unauthorized_land_use (Fail) | 3 | 1 | 1 | 72 | 60 | 59 |

Combined status (spatial only vs with legality), from `results/legality/legality-corpus.json`:

| Mode | Rejected | Review | Compliant |
| --- | --- | --- | --- |
| Corpus 67 spatial only | 28 | 18 | 21 |
| Corpus 67 with legality (raw bbox) | 31 | 34 | 2 |
| Corpus 65 with legality (excl. 2 verified foreign Fails) | 29 | 34 | 2 |
| Corpus 67 with legality (with supportedRegion) | 29 | 36 | 2 |
| Random 1500 spatial only | 840 | 390 | 270 |
| Random 1500 with legality (raw bbox) | 874 | 611 | 15 |
| Random 1488 with legality (excl. 12 verified foreign Fails) | 862 | 611 | 15 |
| Random 1500 with legality (with supportedRegion) | 866 | 619 | 15 |

With `supportedRegion` enabled, plots outside `layer_supported_region_idn.geojson` route to `Review` (`outside_supported_region`) before `protectedAreas` is checked, so plots whose protected area overlap is foreign are never a `Fail` for an Indonesian EUDR claim. Legality moved 19 corpus plots and 255 random plots from compliant to review, and 1 corpus plot and 26 random plots from review to rejected (with `supportedRegion` enabled). The random set is biased toward loss and protected features, so these are not prevalence figures.

What the numbers do and do not say. The labelled corpus was built from loss, baseline and protected layers and was never matched to concessions, so most compliant labelled plots land outside the compilation. A plot with no concession match is Review by design. The 15 compliant plots left in the random set are those that passed all three conjuncts, not a measure of legality.

Overlays behind the Fail (`results/legality/legality-overlays.json`). Under the raw bbox, corpus has 3 Fails (`Hutan Rizab Bukit Hantu` 1, `Bukit Timah Nature Reserve` 1, `Restorasi Ekosistem Riau (RER Konsesi PT. Sinar Mutiara Nusantara)` 1) and random has 72 Fails across 26 named overlays (largest `Taman Nasional Tesso Nilo` 16, `Suaka Margasatwa Bukit Rimbang Bukit Baling` 7, `Suaka Margasatwa Giam Siak Kecil` 7, `Taman Negara Endau-Rompin` 5). With `supportedRegion` enabled, corpus has 1 Fail (`Restorasi Ekosistem Riau (RER Konsesi PT. Sinar Mutiara Nusantara)`) and random has 59 Fails across 19 Indonesian overlays (the 12 Malaysia/Singapore Fails and `rand-431` on `Cagar Alam Pulau Berkey` route to `outside_supported_region`). Two honest caveats remain. First, `supportedRegion` uses Natural Earth 1:10m, which is coarse near coasts and small islands (excluding `rand-431` on Pulau Berkey). Second, one Indonesian overlay is a restoration ecosystem concession tagged `protected_area` in OSM, so a protected tag does not always mean no permitted use. Both support treating this Fail as a screening signal that needs human confirmation, which the Fail wording says. Passes by status: HGU 7 and Location Permit 1 in the corpus, HGU 121 and Location Permit 1 in the random set.

## 5. User supplied pages, fetched with the web fetch agent

Pantau Gambut, "Waspada Kerentanan Kebakaran Hutan dan Lahan Tahun 2022" (fetched, HTTP 200, 13,654 characters, 29 Aug 2022, study category). It is an analysis article on peatland fire vulnerability from 2015 to 2019 fire history, split by land cover, province and inside or outside concessions. The only download is a 525 KB PDF report. No shapefile, GeoJSON, raster, CSV, geodatabase or map service is linked and no licence or citation text is on the page. The footer has a Copyright Pantau Gambut 2026 line and a terms link that was not fetched. Navigation links to Peta Gambut and PCBH exist and were not followed, so nothing is claimed about them. Verdict: no real downloadable dataset on this page. Not built on.

Global Nature Watch Indonesia dashboard (fetched, HTTP 200, 54 characters). The fetch returned only the title "Indonesia Deforestation Rates & Statistics | GNW". The page is rendered by JavaScript, so no datasets, download links, API, or licence text were received. Verdict: unknown, nothing verified, not built on. A browser session or the site's documentation would be needed. That was not done.

## 6. Tests

New: packages/core/test/legality.test.js (33 tests) and packages/oracle/test/legality.test.js (16 tests). They use tiny hand written polygons, which is fine for tests and says nothing about real land. They cover one test per outcome, protected precedence, union of adjacent concessions, holes, status unknown, non finite coordinates, null and non polygon geometry, unclosed rings, bow ties, empty and missing concession layer, blank or missing province, lookalike status strings, broken features in the layer, zero area plots, reason strings carrying the proxy notice, seeded property tests (300 random plots each for inside concession, inside protected, outside both, feature order invariance, status downgrade monotonicity, garbage input never passes), ruleset id binding to sha256, version, id and feature count, optional supportedRegion filtering (including foreign protected-area overlays returning Review outside_supported_region instead of Fail), Scenario A behaviour with and without legality, the oracle verdict combination, opt in behaviour, and the unchanged EIP-712 type.

Counts, run in a clean copy with the unlicensed concession layer absent and workspace links inside the copy: core 183 passed (150 before), oracle 48 passed (32 before). The same counts held in the worktree with the real layer present. forge was not run because contracts were not touched.

## 7. Real, proxy, not done

Real: the Greenpeace shapefile and its checksum, the 795 Riau features, the counts and areas above, the OSM protected layer, the Natural Earth 1:10m Indonesia boundary, the rule code and tests, the ruleset binding.

Proxy: the concession layer is an incomplete compilation with no legal authority and 74 percent unknown status in Riau. The OSM protected layer is volunteer mapped. The Natural Earth 1:10m boundary is coarse near coasts and small islands. A match is never a permit check.

Not done: licence of the concession shapefile is UNVERIFIED so nothing derived from it is committed. No ground truth for legality, so no accuracy, precision or recall. Corpus plots in foreign territory are a corpus construction issue and were not silently edited. Neighbouring province concessions inside the Riau bounding box are not loaded. The server and scripts do not yet pass the legality descriptor. verifyPlot is unchanged. The ZK path and contracts are unchanged, so the circuit still proves the spatial limb only. Paper text was not edited.

## 8. Reproduce

1. python3 -m venv .venv-legality and .venv-legality/bin/pip install pyshp
2. nice -n 10 .venv-legality/bin/python -I prototype/scripts/legality/extract_riau.py <extracted dir> prototype/data/layers/layer_concessions_riau.geojson
3. cd prototype and nice -n 10 node scripts/legality/profile-riau.mjs
4. nice -n 10 node eval/legality-corpus.mjs and nice -n 10 node eval/legality-overlays.mjs
5. cd packages/core and npx vitest run, then cd packages/oracle and npx vitest run

## Note on a company style name in an overlay label
The overlay name `Restorasi Ekosistem Riau (RER Konsesi PT. Sinar Mutiara Nusantara)` appears in `results/legality/legality-overlays.json` and above. It is the `name` of a feature in the already committed OSM protected area layer `layer_protected.geojson`. It does not come from the Greenpeace concession data, so this branch adds no new exposure. It is only noted here. The owner may redact it in the result files if preferred.
