# Legality limb report

Branch real-legality. Everything here is plumbing on an incomplete, indicative proxy. No accuracy claim is made and none can be, because there is no ground truth for legality in this repository.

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

Coverage is the geodesic share of the plot inside the union of features. "Fully inside" means coverage of at least 0.999 (FULL_COVERAGE). Order of precedence:

| Condition | Outcome | Reason |
| --- | --- | --- |
| Unusable geometry, non finite or zero area, any overlay operation failing | Review | legality_unrated |
| Concession layer missing | Review | legality_layer_unavailable |
| Plot fully inside protected area(s) | Fail | unauthorized_land_use |
| Plot fully inside concessions that all carry a known LEGAL_STAT and a non empty PROVINCE | Pass of this limb | concession_proxy_match |
| Plot fully inside concessions but some status unknown | Review | concession_status_unknown |
| Partial overlap with concessions | Review | concession_partial_overlap |
| No concession touches the plot | Review | no_concession_match |

Known statuses are HGU, IUP, Location Permit and Individual Ownership Right. "no data" is not known. Location Permit is an early permit and not a cultivation right, it counts because the source labels it a legal status, which the owner may want to tighten.

Verdict combination. In oracle.evaluate the legality outcome is folded into the status next to the spatial and production limbs, so a Pass is signed only if all three hold. A Fail from legality gives rejected and a Review gives at least review. The EIP-712 type, typehash and the contracts are unchanged, a test pins the field list.

Ruleset id. legalityRulesetId(base, descriptor) returns base plus +LEGAL: plus keccak of the canonical config (rule version, coverage threshold, known status list, layer id, version, sha256, feature count), the same pattern as yieldRulesetId. For the real layer the id is EUDR-ID-HONESTY-1.0.0+YIELD:0xf0f54a4a...2ee5+LEGAL:0x2cc6939a301d0803e233ab0ca9d32c63b54c1d15ae4ca9ad1115b175d6db0e77 (results/legality/legality-corpus.json).

Opt in. createOracle takes a legality descriptor (loadLayers().legality). Without it the oracle makes no legality claim and its id has no +LEGAL suffix, so a wallet pinning the +LEGAL id rejects it. I made it opt in so test results do not depend on whether the unlicensed layer file happens to be on disk. The existing server and scripts were not rewired to pass it. That is open work.

Not changed: computeGeoVerdict and verifyPlot (the app path) still use the old spatial rule only, so corpus expectations and engine-check.json are untouched.

## 4. Evaluation, plumbing only

Command: nice -n 10 node eval/legality-corpus.mjs (7 min wall, peak RSS 490 MB). Raw output: results/legality/legality-corpus.json. Prefiltered layers and full layers gave the same legality rule for all 1,567 plots (0 mismatches).

| Legality rule | 67 plot corpus | 1,500 random plots |
| --- | --- | --- |
| concession_proxy_match (Pass of limb) | 8 | 122 |
| no_concession_match | 44 | 1,064 |
| concession_partial_overlap | 2 | 137 |
| concession_status_unknown | 3 | 105 |
| legality_unrated | 7 | 0 |
| unauthorized_land_use (Fail) | 3 | 72 |

Combined status, spatial only then with legality.

| | Rejected | Review | Compliant |
| --- | --- | --- | --- |
| Corpus spatial only | 28 | 14 | 25 |
| Corpus with legality | 31 | 34 | 2 |
| Random spatial only | 813 | 616 | 71 |
| Random with legality | 847 | 647 | 6 |

Legality moved 23 corpus plots and 65 random plots from compliant to review, and 3 corpus plots and 34 random plots from review to rejected. The random set is biased toward loss and protected features, so these are not prevalence figures.

What the numbers do and do not say. The labelled corpus was built from loss, baseline and protected layers and was never matched to concessions, so most compliant labelled plots land outside the compilation. A plot with no concession match is Review by design. The 6 compliant plots left in the random set are those that passed all three conjuncts, not a measure of legality.

Overlays behind the Fail (results/legality/legality-overlays.json). Corpus: Hutan Rizab Bukit Hantu, Bukit Timah Nature Reserve, Restorasi Ekosistem Riau (RER Konsesi PT. Sinar Mutiara Nusantara), one each. Random: 72 across 26 named overlays, largest Taman Nasional Tesso Nilo 16, Suaka Margasatwa Bukit Rimbang Bukit Baling 7, Suaka Margasatwa Giam Siak Kecil 7, Taman Negara Endau-Rompin 5. Two honest caveats. First, the layer bounding box also catches Malaysia and Singapore, and the engine's Indonesia box does not exclude them. By the overlay names, 12 of the 72 random fails (5 + 2 + 2 + 1 + 1 + 1 by overlay name) and 2 of the 3 corpus fails look like Malaysian or Singapore areas (Endau-Rompin, Labis, Gunung Arong, Endau-Kota Tinggi, Central Catchment, Bukit Timah, Bukit Hantu). That is inferred from names and is UNVERIFIED by coordinates. A Fail called unauthorized land use under Indonesian law is meaningless there. Second, one overlay is a restoration ecosystem concession tagged protected_area in OSM, so a protected tag does not always mean no permitted use. Both support treating this Fail as a screening signal that needs human confirmation, which the Fail wording says. Passes by status: HGU 7 and Location Permit 1 in the corpus, HGU 121 and Location Permit 1 in the random set.

## 5. User supplied pages, fetched with the web fetch agent

Pantau Gambut, "Waspada Kerentanan Kebakaran Hutan dan Lahan Tahun 2022" (fetched, HTTP 200, 13,654 characters, 29 Aug 2022, study category). It is an analysis article on peatland fire vulnerability from 2015 to 2019 fire history, split by land cover, province and inside or outside concessions. The only download is a 525 KB PDF report. No shapefile, GeoJSON, raster, CSV, geodatabase or map service is linked and no licence or citation text is on the page. The footer has a Copyright Pantau Gambut 2026 line and a terms link that was not fetched. Navigation links to Peta Gambut and PCBH exist and were not followed, so nothing is claimed about them. Verdict: no real downloadable dataset on this page. Not built on.

Global Nature Watch Indonesia dashboard (fetched, HTTP 200, 54 characters). The fetch returned only the title "Indonesia Deforestation Rates & Statistics | GNW". The page is rendered by JavaScript, so no datasets, download links, API, or licence text were received. Verdict: unknown, nothing verified, not built on. A browser session or the site's documentation would be needed. That was not done.

## 6. Tests

New: packages/core/test/legality.test.js (28 tests) and packages/oracle/test/legality.test.js (14 tests). They use tiny hand written polygons, which is fine for tests and says nothing about real land. They cover one test per outcome, protected precedence, union of adjacent concessions, holes, status unknown, non finite coordinates, null and non polygon geometry, unclosed rings, bow ties, empty and missing concession layer, blank or missing province, lookalike status strings, broken features in the layer, zero area plots, reason strings carrying the proxy notice, seeded property tests (300 random plots each for inside concession, inside protected, outside both, feature order invariance, status downgrade monotonicity, garbage input never passes), ruleset id binding to sha256, version, id and feature count, the oracle verdict combination, opt in behaviour, and the unchanged EIP-712 type.

Counts, run in a clean git clone with the layer file absent (results written by vitest run): core 178 passed (150 before), oracle 46 passed (32 before). The same counts held in the worktree with the real layer present. forge was not run because contracts were not touched.

## 7. Real, proxy, not done

Real: the Greenpeace shapefile and its checksum, the 795 Riau features, the counts and areas above, the OSM protected layer, the rule code and tests, the ruleset binding.

Proxy: the concession layer is an incomplete compilation with no legal authority and 74 percent unknown status in Riau. The OSM protected layer is volunteer mapped. A match is never a permit check.

Not done: licence of the shapefile is UNVERIFIED so nothing derived is committed. No ground truth for legality, so no accuracy, precision or recall. Malaysia and Singapore overlays are not excluded. Neighbouring province concessions inside the Riau bounding box are not loaded. The server and scripts do not yet pass the legality descriptor. verifyPlot is unchanged. The ZK path and contracts are unchanged, so the circuit still proves the spatial limb only. Paper text was not edited.

## 8. Reproduce

1. python3 -m venv .venv-legality and .venv-legality/bin/pip install pyshp
2. nice -n 10 .venv-legality/bin/python -I prototype/scripts/legality/extract_riau.py <extracted dir> prototype/data/layers/layer_concessions_riau.geojson
3. cd prototype and nice -n 10 node scripts/legality/profile-riau.mjs
4. nice -n 10 node eval/legality-corpus.mjs and nice -n 10 node eval/legality-overlays.mjs
5. cd packages/core and npx vitest run, then cd packages/oracle and npx vitest run
