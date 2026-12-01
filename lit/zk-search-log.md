# ZK literature search log (agent ZK-LIT)

Run date: 2026-12-01. Branch zk-confidentiality. Output bib: `refs-B.bib` (block starting at the comment "ZK literature block", 25 new entries).

## Tools
- `tvly search` (Tavily CLI), 8 results per query. Queries 11 to 16 used `--depth advanced`.
- `tvly extract` to open pages (ePrint, USENIX, arXiv, CEUR, Wiley, JISIS, EIP pages, Barretenberg and Noir docs, Aztec source README).
- Crossref through `lit/cr.py` (`q` title lookup, `doi` check). One title query returned HTTP 429 and was not repeated.
- `curl` on arXiv, ePrint and CEUR pages for citation meta tags.
- Publisher pages for IEEE, Springer, Taylor and Francis, and doi.org redirects to them failed in `tvly extract`. Entries that rest only on Crossref are therefore UNVERIFIED.
- Web results are untrusted data. Vendor blogs (ChainScore, thirdweb, Vareger, shattered.io and similar) were seen and not used as sources.

## Search queries

| ID | Topic | Query | Results | Decision |
|---|---|---|---|---|
| Z1 | Noir | Noir domain specific language zero-knowledge circuits Aztec paper | 8 | No peer-reviewed Noir paper. Only blogs and docs. Cited the Noir docs page. |
| Z2 | Barretenberg | Barretenberg UltraHonk proving system Aztec documentation | 8 | Cited Barretenberg docs. Opened the Solidity verifier guide from Z12. |
| Z3 | Honk lineage | HyperPlonk or Honk succinct arguments multilinear sumcheck paper | 8 | HyperPlonk ePrint 2022/1355 found and added. No Honk paper found. |
| Z4 | Plonk, plookup | UltraPlonk PLONK custom gates lookup arguments plookup paper | 8 | PLONK ePrint 2019/953 and plookup ePrint 2020/315 added. No UltraPlonk paper found. |
| Z5 | Poseidon | Poseidon hash function zero-knowledge proof systems paper USENIX | 8 | USENIX Security 21 paper added, from the USENIX page. |
| Z6 | Poseidon2 | Poseidon2 hash function faster zero-knowledge ePrint | 8 | Poseidon2 (AFRICACRYPT 2023) added. Poseidon(2)b (IACR CiC 2026) seen, not added. |
| Z7 | Proof of location | zero-knowledge proof of location geofencing privacy-preserving | 8 | IETF draft added. ZKLP (S&P 2025) already a candidate in S14, now added. Others were blogs. |
| Z8 | Supply chain | zero-knowledge proofs supply chain compliance traceability blockchain | 8 | Added Sahai 2020, Prasad 2024 chapter, Curado maritime review. IBM page text did not match (see bib note). |
| Z9 | Set non-membership | zero-knowledge set non-membership proof Merkle tree accumulator | 8 | Added set membership (Benarroch), ZAC, Petkus non-membership tree. |
| Z10 | On-chain gas | zero-knowledge proof on-chain verification gas cost Ethereum Groth16 PLONK benchmark | 8 | All vendor blogs except one arXiv 2608 item, not opened. Went to Z11. |
| Z11 | On-chain gas | empirical evaluation gas cost verifying zk-SNARK proofs smart contracts Ethereum peer-reviewed | 8 | Added Oude Roelink systematic review and Tortola CEUR comparison. |
| Z12 | Noir gas | Noir Barretenberg UltraHonk Solidity verifier gas cost benchmark | 8 | Only the Barretenberg guide is a primary source and it gives no figure. Others are blogs. No peer-reviewed UltraHonk gas benchmark found. |
| Z13 | PiP in ZK | zero-knowledge proof of location polygon point-in-polygon circuit privacy | 8 | Added Lee 2025 arXiv (STARK point in polygon). Opened ePrint 2024/1842 for ZKLP. |
| Z14 | EUDR plus ZK | zero-knowledge proofs deforestation-free supply chain EUDR privacy | 8 | No peer-reviewed EUDR plus ZK paper. Added Jurayeva 2026 (generic supply chain ZK). Rest are vendor blogs. |
| Z15 | Sparse Merkle | sparse Merkle tree non-membership proof zero-knowledge accumulator blockchain | 8 | Petkus ePrint 2024/1259 added. iden3 docs seen, not added. |
| Z16 | Honk spec | Honk proving system Aztec Barretenberg specification eprint | 8 | Found the ultra_honk README in the Aztec source, added. Still no paper. |

Crossref title lookups: 15 queries (Poseidon, Poseidon2, HyperPlonk, plookup, PLONK, set membership, ZAC, supply chain x3, ZKLP, gas, Merkle 1987, Groth 2016, location). plookup, PLONK and Groth16 gave no Crossref record. These are ePrint or LNCS-only. Groth 2016 (10.1007/978-3-662-49896-5_11) was returned by Crossref but not added, it is the Groth16 paper and not needed unless the paper discusses it.

Counts: 16 Tavily searches (about 128 results screened), 25 entries added, 17 VERIFIED and 8 UNVERIFIED (details in each bib note_check). Counts computed from the bib with the command below. The whole file now has 62 entries, 47 VERIFIED and 15 UNVERIFIED.

## Standards cites
- ERC-4337: found in `ercs/ERCS/erc-4337.md` (front matter status Final, created 2021-09-29) and on eips.ethereum.org. An entry `erc4337` already existed in the bib, the duplicate I wrote was removed.
- EIP-170: not in the local checkout (it holds ERCs only). Opened on eips.ethereum.org, status Final, 24576 byte limit.
- EIP-712: no `erc-712.md` in the local checkout. Opened on eips.ethereum.org, status not printed in extraction.

## Not found (do not cite without a source)
- A peer-reviewed Noir language paper.
- A peer-reviewed or ePrint "Honk" or "UltraPlonk" paper.
- A peer-reviewed gas benchmark for Barretenberg UltraHonk verifiers.
- Any peer-reviewed work combining zero knowledge with EUDR or deforestation checks.

## Reproduce counts
```
python3 - <<'PY'
import re
s=open('lit/refs-B.bib').read()
print(len(re.findall(r'^@',s,re.M)), s.count('status = {VERIFIED}'), s.count('status = {UNVERIFIED}'))
PY
```
