# Search log (PRISMA style), both papers

Run date: 2026-11-30. Window: publications from 2018-01-01. Agent LIT, workstream W0.

## Method

- Tools: OpenAlex `search` endpoint (no key used) and Crossref `query.bibliographic`, both by curl/urllib through `search.py`. Top 8 per source per query were retrieved and title-screened.
- "Hits" below are the OpenAlex `meta.count`. The Crossref total is not reported because `query.bibliographic` returns a fuzzy match count in the hundreds of thousands to millions, which carries no information. Crossref contributed its top 8 only.
- Identified = unique records among the 16 retrieved. Screened = same number, by title and venue. Included = added to a `refs-*.bib` file as a new source. "Candidate" = relevant but not included (35 entry cap, or metadata not verified). Records were not de-duplicated against earlier queries.
- The tavily skills were not used. Web search (WebSearch tool) was used for items Crossref could not resolve and for standard status checks (rows W1 to W9).
- Raw results: kept in the session scratchpad as `search-results.json` and not committed, because it is derived from public APIs and can be regenerated with `search.py` from the query list below.

## Targeted queries

| ID | Topic | Query | Tool | Hits (OpenAlex) | Identified / screened | Included | Decision notes |
|---|---|---|---|---|---|---|---|
| S1 | ERC-3643 | ERC-3643 T-REX security token compliance | OpenAlex, Crossref | 30 | 16 / 16 | 0 | Candidates, all 2025-2026 and uncited: TokenAudit (10.5753/webmedia_estendido.2026.33839), Blockchain Meets Securities (10.1145/3777461), compliance protocol for interoperability (arXiv 2603.29278). Metadata not verified, so not in bib. Peer-reviewed work on ERC-3643 itself is thin. |
| S2 | ERC-1400 | ERC-1400 security token standard partitions | OpenAlex, Crossref | 24 | 16 / 16 | 1 | Included: SoK of RWA Tokenization (10.1109/icbc67748.2026.11575472). Also found Loporchio ERC-1155 (see S12). No peer-reviewed ERC-1400 specification paper found. |
| S3 | ERC-7518 | ERC-7518 dynamic compliant interop security token | OpenAlex, Crossref | 0 | 8 / 8 | 0 | OpenAlex returns nothing. Crossref returns only unrelated ERC-721 items. Strong evidence that no peer-reviewed literature on ERC-7518 exists. Only the spec (status Review) can be cited. |
| S4 | security token | security token offering smart contract standard regulated tokenization | OpenAlex, Crossref | 8380 | 16 / 16 | 0 | Candidate: Security token offerings, Small Business Economics, 10.1007/s11187-021-00539-9 (161 citations), finance angle, not verified in depth. |
| S5 | palm oil tokenization | palm oil tokenization blockchain | OpenAlex, Crossref | 385 | 16 / 16 | 0 new | dos Santos 2021 and Tee 2025 already in the seed list. Excluded: Blockchain Tokens for Agri-Food Supply Chain (10.55708/js0202003, not peer-reviewed venue per earlier review), a 2026 palm oil systematic review (10.47363/jeesr/2026(8)286, venue unverified). No palm oil paper compares token standards: this supports Paper A gap G1. |
| S6 | palm oil tokens | palm oil blockchain traceability smart contract token | OpenAlex, Crossref | 163 | 16 / 16 | 0 new | Same seed papers recovered. Rest off topic. |
| S7 | EUDR geolocation | EUDR geolocation plot polygon traceability | OpenAlex, Crossref | 60 | 16 / 16 | 2 | Included: Palevi and Alamsyah 2026 (Paper A bib), Judijanto 2025 (Paper B bib). Pratamevia 2025 already seeded. Candidates: AgriTrust (10.3389/fsufs.2026.2003270), DROP platform (10.3390/icc2024-18173). |
| S8 | forest-loss accuracy | forest loss map accuracy global forest change validation | OpenAlex, Crossref | 188081 | 16 / 16 | 0 new | Query too broad. Candidates: Assessment of Global Forest Change datasets (10.3390/rs12111790), accuracy of local and global change data (10.3390/rs12152438). Kinnebrew, Vancutsem, Tyukavina came from the outline and were verified by direct lookup (W-series). |
| S9 | TEE attacks | TEE attestation attacks SGX TDX bus interposition | OpenAlex, Crossref | 26 | 16 / 16 | 1 | Included: TEE.Fail (10.1109/sp63933.2026.00101). Candidates: DDRop (10.1145/3830454.3846578), TEE Anchor (arXiv 2609.35919), Proof of Cloud (arXiv 2510.12469). |
| S10 | ERC-4337 gas | ERC-4337 account abstraction gas cost measurement | OpenAlex, Crossref | 64 | 14 / 14 | 1 | Included: Lin et al. ICNC 2024. Candidates: GasLiteAA (10.1109/icbc67748.2026.11575476), Wang, Account Abstraction Analysed (10.1109/blockchain60715.2023.00057, found by Crossref only). |
| S11 | prompt injection | prompt injection attacks LLM agents blockchain wallet | OpenAlex, Crossref | 162 | 16 / 16 | 0 | Candidates: Landscape of Prompt Injection Threats in LLM Agents (arXiv 2602.10453), Autonomous Agents on Blockchains (arXiv 2601.04583), SoK Security of Autonomous LLM Agents in Agentic Commerce (arXiv 2604.15367). All preprints. OWASP LLM Top 10 2025 used as the cited source instead. |
| S12 | ERC-1155 | ERC-1155 multi-token gas efficiency batch | OpenAlex, Crossref | 117 | 16 / 16 | 1 | Included: Loporchio et al. 2026 (10.1007/s41109-025-00767-y), a graph analysis of ERC-1155 use. No peer-reviewed gas comparison of ERC-1155 versus security-token standards found: supports Paper A gap G3. |
| S13 | EUDR costs | EUDR deforestation regulation compliance smallholders cost | OpenAlex, Crossref | 406 | 15 / 15 | 0 new | Judijanto recovered (see S7). Candidate: The EU Deforestation Regulation, 10.1111/1746-692x.12436 (64 citations). |
| S14 | ZK and privacy | zero-knowledge proof supply chain privacy compliance geolocation | OpenAlex, Crossref | 593 | 16 / 16 | 0 | Candidate, DOI verified in Crossref: Zero-Knowledge Location Privacy via Accurate Floating-Point SNARKs, IEEE S&P 2025 (10.1109/sp61157.2025.00057). Relevant to Paper B future work, left out for the 35 entry cap. |

PRISMA totals for S1 to S14: 213 records identified (sum of the column), 213 screened by title, 6 included as new bib entries (SoK RWA, Palevi, Judijanto, TEE.Fail, Lin, Loporchio). The 29 other entries in each bib come from seed lists. Candidates flagged: 18.

## Direct lookups (verification, not discovery)

| ID | Date | Tool | What was checked | Result |
|---|---|---|---|---|
| D1 | 2026-11-30 | Crossref DOI | 34 DOIs from `references-verification.md` | 33 resolved at first try. Descals 2021 failed once with a DNS error, then resolved on retry. Titles, authors, venues match the log. |
| D2 | 2026-11-30 | Crossref title search | About 35 Paper B outline citations | See `REPORT.md` for the 9 mismatches and unresolved items |
| W1 | 2026-11-30 | WebSearch | Regulation (EU) 2025/2650 dates | Secondary sources only. EUR-Lex returns a bot challenge. |
| W2 | 2026-11-30 | WebSearch, eips.ethereum.org, local ercs | ERC-8196, ERC-3643, ERC-7518, ERC-4337, ERC-1155 status | 3643, 4337, 1155, 8196 Final. 7518 Review. |
| W3 | 2026-11-30 | WebSearch, Crossref | "Marchesi 2024 Computer Science Review 100642" | No such record. |
| W4 | 2026-11-30 | WebSearch | TEE.fail cost and mechanism | Press coverage only. |
| W5 | 2026-11-30 | WebSearch | Ménétrey SysTEX 2022 | arXiv 2204.06790 |
| W6 | 2026-11-30 | WebSearch | Lang 2021 | arXiv 2107.07431 |
| W7 | 2026-11-30 | WebSearch | Li 2023 IEEE Access ZK paper | Not found |
| W8 | 2026-11-30 | WebSearch | Implementing Regulation 2025/1093 | Dates and Indonesia classification from secondary sources. |
| W9 | 2026-11-30 | curl, GitHub API | ERC-1400 | EIPs issue 1411 exists, closed. No EIP file. |
