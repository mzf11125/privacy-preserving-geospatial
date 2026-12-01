# Literature matrix, Paper B (verification layer)

Keys refer to `refs-B.bib`. Section numbers (1.1, 3.2.2 and so on) are those of the thesis outline revisions in `source/`. Status is VERIFIED or UNVERIFIED as in the bib. Where the outline citation differs from the real record, the key points to the real record.

## Source table

| Key | Status | What it shows | Supports |
|---|---|---|---|
| he2022 | UNVERIFIED (outline author wrong) | Systematic review of blockchain in forestry | 1.2 background |
| udokwu2026 | UNVERIFIED (outline author and venue wrong) | ZK extensions for digital product passports in sustainability claims | 8 future work (ZK verdict) |
| romandini2025 | UNVERIFIED (outline cites a record that does not exist) | SoK on security and privacy of AI agents for blockchain | 1.2, RQ4 |
| touloupou2026 | VERIFIED (year and volume corrected) | Decentralised AI agents plus blockchain: architectures and governance | 1.2 |
| descals2021 | VERIFIED | 10 m map of oil palm plantations (smallholder and industrial) | 1.1, 3.2.2, 4 |
| descals2024 | VERIFIED | Oil palm planting year 1990 to 2021 | 3.2.2: separating pre- and post-cutoff planting |
| gaveau2022 | VERIFIED | Indonesian deforestation slowing with oil palm expansion | 1.1 |
| hansen2013 | VERIFIED | Global Forest Change tree cover loss, 30 m | 1.2, 3.2.2, 4. The dataset the prototype uses |
| kinnebrew2022 | VERIFIED (figure read in full text) | GFC loss was 55 percent higher than author maps at Jamanxim and about twice as high in a Peru buffer, at three Amazon sites | RQ1, 6.6: false positives. Outline says 55 to 100 percent, which matches only these two site figures |
| vancutsem2021 | VERIFIED (accuracy not read) | 1990 to 2019 forest change in the humid tropics, Landsat | RQ1, 6.6 counterweight |
| tyukavina2025 | VERIFIED | Sampling methods for area and map accuracy | RQ1 corpus construction |
| lang2021hcs | VERIFIED (arXiv) | 10 m canopy height and indicative HCS map, 86 percent overall accuracy | 3.2.2 |
| reg20231115, reg20251093, reg20232650 | UNVERIFIED (EUR-Lex text blocked) | Primary law, country benchmarking, 2025 amendment | 1.1, 3.2.1 |
| berger2025 | VERIFIED | Earth observation as enabler for EUDR | 1.2 |
| bourgoin2026 | VERIFIED | GFC2020 10 m forest map for 2020: 91 percent overall accuracy, 18 percent commission error, 8 percent omission error (abstract) | 3.2.2, 4 |
| freitasbeyer2025 | VERIFIED (abstract read) | 21 global forest maps assessed, two meet all EUDR indicators, forest area generally overestimated | 3.2.2, 3.2.4, 6.6 |
| penaalegria2024 | VERIFIED | Peru changed land-use law in response to EUDR | 3.2.1 legality |
| vannoordwijk2025 | VERIFIED | EUDR collateral damage to agroforesters | RQ1 false-positive social cost |
| judijanto2025 | UNVERIFIED (outline year and volume wrong) | PRISMA review of EUDR burdens on oil palm smallholders | 1.1 costs. Single-database review, treat as weak |
| birkholz2023 | VERIFIED | RFC 9334 RATS architecture, attester, verifier, relying party | 3.2.4 vocabulary |
| menetrey2022attest | VERIFIED (arXiv) | Comparison of attestation across SGX, TrustZone, SEV, RISC-V | 3.2.3 |
| munoz2023 | VERIFIED | Survey of TEE insecurity | 3.2.5, 6.6 |
| vanschaik2024 | VERIFIED | SGX.Fail systematisation. Secret Network claim not checked in text | 3.2.5 |
| chuang2026 | VERIFIED (cost from press only) | DDR5 interposer attack on SGX, TDX and SEV-SNP, attestation forgery. Intel and AMD say physical attacks are out of scope (press) | 3.2.5, RQ3, 6.6 |
| erc4337 | VERIFIED | Account abstraction, Final | 2, 3.3, 4 |
| erc8196 | VERIFIED | AI agent wallet with policy-bound execution, Final, created 2026-03-14 | 2, 3.3, 4, RQ4. Cite the EIP, not "Cybercentry" |
| lin2024 | VERIFIED | Measurement study of ERC-4337 contracts | RQ2 gas baseline |
| owasp2025llm | VERIFIED | LLM06:2025 Excessive Agency | 1.2, RQ4 |
| chainlinkfunctions | UNVERIFIED (page not read) | Vendor documentation for oracle compute | 3.2.3, 4 |
| gregor2013, peffers2007, tremblay2010, venable2016 | VERIFIED except tremblay (title and venue differ) | Design science method, positioning, focus groups, evaluation | 1.4, 6, 6.5 |

Not in the bib, with reason: Zabel 2025 (verified DOI 10.1007/s13280-024-02127-z, optional in outline, cut for the 35 cap), WireTap (10.1145/3719027.3765204) and TDXdown (10.1145/3658644.3690230) (both verified, optional, cut for the cap), Pramudya 2023 two papers (10.2478/9788367405713-009, 10.1016/j.procs.2022.12.145, both resolve, cut for the cap), Baskerville 2022 (citation too vague to resolve), Li 2023 (not found, see report), AWS Labs repository (URL resolves, grey literature, cut), Direktorat KLHK 2024 briefing and the Commission 4 May 2026 package (no URL given, not checked).

## Gap table (what no source covers)

| Gap | Evidence | Note |
|---|---|---|
| B1 No work combines privacy-preserving EUDR plot verification with an attested verdict and a policy wallet | S7, S9, S11, S14 | Core novelty. Closest items: Palevi 2026 and Pratamevia 2025 (traceability only), ZK location privacy (SP 2025, not EUDR) |
| B2 No measured false-positive rate of GFC-style loss detection against EUDR's 31 December 2020 cutoff for Indonesian palm plots | Kinnebrew is Amazon, Freitas Beyer is dataset-level, Bourgoin is global | Thesis must measure on its own corpus (RQ1) |
| B3 No source on attestation forgery in the context of a regulatory verdict oracle | TEE.Fail and SGX.Fail cover attacks, not this use | Supports the oracle trust limitation (3.2.5) |
| B4 No peer-reviewed study of ERC-8196 | It is Final since 2026 and has no academic analysis | Only the spec can be cited |
| B5 No gas data for ERC-4337 plus a policy check per verdict | Lin 2024 measures general ERC-4337 contracts | RQ2 needs own measurement |
| B6 No evaluation of prompt injection against policy-constrained agent wallets | S11 returned only preprints on agents in general | Only OWASP and preprints are available |
| B7 Indonesian competent-authority guidance (SILK, Riau overlay) has no verifiable source here | Direktorat KLHK 2024 briefing has no URL, predates postponements | Needs a URL before citing |
