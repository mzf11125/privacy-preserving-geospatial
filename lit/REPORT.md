# W0 report, Paper B references

## Done
- `refs-B.bib`: 35 entries. 26 VERIFIED, 9 UNVERIFIED (reasons in each `note_check`).
- `search-log.md`: 14 targeted searches (213 records screened, 6 added) plus 9 direct lookups.
- `lit-matrix.md`: source table and 7 gaps.
- Outline PDFs were read as text. Two revisions exist in `source/`. The 056 file is the later one (it adds Lang, Pramudya, Regulation 2025/2650, the Commission 2026 package, the KLHK briefing and AWS Labs).

## The specific checks you asked for
| Item | Result |
|---|---|
| Judijanto "2023", Veredas do Direito 21(3) | Wrong year and volume. Real record: Judijanto, Veredas do Direito 22(2), e3317, 6 Oct 2025, DOI 10.18623/rvd.v22.n2.3317. A PRISMA review that searched ScienceDirect only. Your suspicion about the pairing was fair: the journal is Brazilian law, the paper exists. Treat as weak authority |
| Cybercentry "ERC-8196" | Cite the standard, not the company. ERC-8196 "AI Agent Authenticated Wallet", authors Cronian (Cybercentry) and Johnson (Virtuals), status Final, created 2026-03-14, requires 155, 191, 712, 4337, 8126. VERIFIED on eips.ethereum.org and in the local checkout. No peer-reviewed analysis exists |
| TEE.fail 2026 | VERIFIED. IEEE S&P 2026, pp. 4408-4426, DOI 10.1109/sp63933.2026.00101, authors Chuang, Seto, Berrios, van Schaik, Garman, Genkin. The "under 1,000 USD" figure comes from press (SecurityWeek, Hacker News), not read from the paper. Intel and AMD say physical attacks are out of scope (press) |
| SGX.Fail 2024 | VERIFIED. IEEE S&P 2024, pp. 4143-4162, DOI 10.1109/sp54263.2024.00260. The Secret Network claim was not checked in the text |
| GFC2020 Bourgoin 2026 | VERIFIED. ESSD 18(2) 1331-1365, 19 Feb 2026, DOI 10.5194/essd-18-1331-2026. Abstract: 91 percent overall accuracy, 18 percent forest commission error, 8 percent omission error |
| Regulation (EU) 2025/2650 | Number and title exist. Dates from an EY tax alert and web search: adopted 19 Dec 2025, OJ 23 Dec 2025, in force 26 Dec 2025, application 30 Dec 2026 for large operators and traders, 30 Jun 2027 for micro and small operators of products outside the EUTR scope. One search result summary conflicts on small operators. Status UNVERIFIED because EUR-Lex blocked the primary text |
| ERC-7518, ERC-3643 status | ERC-3643 Final. ERC-7518 Review (not Final). Both confirmed on eips.ethereum.org and locally. These are Paper A material |
| Kinnebrew 2022 | VERIFIED. Full text read: GFC loss 55 percent higher at Jamanxim, about twice as high in the Peru 20 km buffer. Three sites in Bolivia, Brazil and Peru. The outline's "55 to 100 percent in Amazonia" is a generalisation of two site figures |
| Vancutsem 2021 | VERIFIED, DOI 10.1126/sciadv.abe1603. Only the one-line abstract was read. Authors include Achard, Pekel, Vieilledent |
| Freitas Beyer 2025 | VERIFIED, Remote Sensing 17(17) 3012. Abstract: 21 datasets, only two satisfy all EUDR indicators, forest area generally overestimated |
| Descals 2021 and 2024 | Both VERIFIED. 2021: ESSD 13(3) 1211-1231. 2024: ESSD 16(11) 5111-5129 |

## Outline citations that do not match any real record (fix in the outline)
1. "Ali et al. 2022, Applied Sciences 12(10)". The title belongs to He and Turner, Appl. Sci. 12(8), 3723.
2. "Kuznetsov et al. 2025, Systems 13(2)". The title belongs to Udokwu and Craß, Electronics 15(4), 745, 2026. A Kuznetsov paper in Future Internet 16(7) 252 exists but is about NFT registers.
3. "Marchesi et al. 2024, Computer Science Review 52, 100642". No such record (the DOI returns 404). Closest title: Romandini et al., BCCA 2025.
4. "Touloupou 2024, Future Internet 16(7) 252". That article number is the Kuznetsov paper above. The Touloupou paper is Future Internet 18(7), 352, 2026.
5. "Zhang et al. 2024, Sustainability 16(8), Unlocking Sustainable Supply Chains Through Blockchain Traceability". Only a 2026 paper with a longer title by Abobassier et al. (Sustainability 18(8), 4138) was found. It is not in the bib, because the match is weak. Left unresolved.
6. "Li et al. 2023, IEEE Access 11, 45120-45135, ZK constraint compliance". Not found in Crossref or web search. Left out of the bib. Treat as possibly fabricated until the owner supplies a DOI.
7. "Tremblay 2010" title says "Design Science Research", Crossref says "Design Research", and the venue is Communications of the AIS 26.
8. "Baskerville et al. 2022, Design Science Research positioning". Too vague to resolve. Left out.
9. "Ménétrey 2022" has no DOI, only arXiv 2204.06790.

## Measured versus assumed
- Measured: Crossref metadata for every DOI in the bib, the ERC statuses, the Kinnebrew figures (full text), abstracts of Bourgoin, Freitas Beyer, Judijanto.
- From secondary sources only: all three EU regulations, TEE.fail cost.
- Not checked: any page of the PDFs beyond the reference sections and the Section 3.2.5 claim wording, Scopus status, the 4 May 2026 Commission package, the KLHK briefing.

## Reproduce
```
python3 lit/cr.py doi <doi>...
python3 lit/cr.py q "<title words>"
python3 lit/search.py lit/queries.txt out.json
```

## Open problems
- Owner decision on items 5 and 6 above.
- Read the three regulations on EUR-Lex in a browser, check whether the 2026 benchmarking review changed Indonesia's category.
- Candidates cut for the 35 cap: Zabel 2025, WireTap, TDXdown, Pramudya x2, ZK location privacy (SP 2025), AWS Labs.
- Nothing is committed yet. `git commit` failed because GPG signing needs a pinentry prompt that an agent cannot answer. The files are staged on branch `lit/w0-references` (only `lit/`). Run the commit yourself, or tell me to commit unsigned.

# ZK-LIT report (2026-12-01, branch zk-confidentiality)

## Done
- 25 entries added to `refs-B.bib` (17 VERIFIED, 8 UNVERIFIED). File total 62, 47 VERIFIED, 15 UNVERIFIED. No duplicate keys.
- `zk-search-log.md` (16 Tavily searches, Crossref lookups, decisions) and `zk-lit-matrix.md` (source, shows, claim, limits).

## Measured versus assumed
- Measured: every VERIFIED entry had a page opened (ePrint, USENIX, arXiv, CEUR, Wiley, JISIS, EIP, docs).
- UNVERIFIED: IEEE, Springer and Taylor and Francis pages block automated fetch, so these rest on Crossref only.
- EIP-170 and EIP-712 are not in the local ERCS checkout. Both were opened on eips.ethereum.org. EIP-712 status was not printed in the extract.

## Open problems
- No Noir paper, no Honk paper, no peer-reviewed UltraHonk gas benchmark, no ZK plus EUDR paper found. Measure gas ourselves.
- The IBM page for Sahai 2020 returned a different abstract, so that entry stays UNVERIFIED.
- Poseidon(2)b (IACR CiC 2026) and Groth 2016 were seen and not added.

## Reproduce
`python3 lit/cr.py doi <doi>`, `tvly search "<query>" --json`, `tvly extract "<url>" --json`.
