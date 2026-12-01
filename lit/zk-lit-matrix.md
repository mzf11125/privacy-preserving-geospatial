# ZK literature matrix (agent ZK-LIT)

Keys refer to `refs-B.bib`. "Claim" refers to statements in `prototype/zk/SPEC.md` and in Paper B. Status is the bib status.

| Key | Status | What it shows | Claim supported | Limitations |
|---|---|---|---|---|
| noir2026docs | VERIFIED | Noir is an open-source DSL for privacy-preserving programs using ZK proofs | The circuit is written in Noir | Vendor docs, no authors, no peer review. No Noir paper exists in what I found |
| aztec2026bb | VERIFIED | Barretenberg lists UltraPlonk as legacy and UltraHonk as the newer system | Proof system is UltraHonk through bb | Efficiency claims are the vendor's own, no numbers given |
| aztec2026uhonk | VERIFIED | Honk is a sumcheck-based SNARK over Ultra and Mega arithmetizations, using KZG (Gemini, Shplonk) | What UltraHonk is. Trusted setup comes from KZG SRS | Source README on a moving branch, not a paper |
| aztec2026bbsolidity | VERIFIED | A Noir proof can be verified in a Solidity contract, needing the ecAdd, ecMul and ecPairing precompiles. Gas arises only when the result changes state | On-chain HonkVerifier in the policy wallet | No gas figure in the page. Measure gas ourselves |
| chen2023hyperplonk | VERIFIED | Plonk with multilinear polynomials and sumcheck, linear-time prover, high-degree custom gates | Background for the sumcheck basis of Honk | Honk is related to but not identical to HyperPlonk, do not say Barretenberg implements HyperPlonk |
| gabizon2019plonk | VERIFIED | Universal updatable-SRS SNARK PLONK | Lineage of Ultra arithmetization | ePrint preprint |
| gabizon2020plookup | VERIFIED | Lookup argument protocol used by Plonkish systems | Lookups and range checks inside the circuit | ePrint preprint. Whether our circuit uses lookups was not checked |
| grassi2021poseidon | VERIFIED | Poseidon, a hash designed for low constraint count in ZK systems | Why Poseidon is the circuit hash | Poseidon, not Poseidon2. The bn254 parameters used in noir are not checked here |
| grassi2023poseidon2 | VERIFIED | Poseidon2, a faster version, same security approach | Spec says Poseidon2 for the Merkle tree and commitment | Paper reports speedups for its own settings, not for the Noir library |
| merkle1988signature | UNVERIFIED | Origin of hash trees (per common citation) | Merkle tree of loss tiles | Page blocked, the Merkle tree attribution is not read in the text |
| petkus2024nonmembership | VERIFIED | Non-membership trees with fewer levels for ZK, preprint | Sparse tree with empty leaf default, shallower trees | Preprint. Our tree is a plain depth-24 sparse tree, not this construction |
| benarroch2023setmembership | UNVERIFIED | ZK set membership proofs, succinct and modular | Background for proving a cell is in or not in the loss set | Crossref only. The scheme is not what we use |
| dang2022zac | UNVERIFIED | Dynamic universal accumulator with ZK, which supports non-membership | Alternative to Merkle for non-membership | Crossref only, text not read |
| ernstberger2025zklp | VERIFIED | ZKLP, prove presence in a region without revealing location, floating point SNARKs | Closest prior work for ZK region proof | It proves where a point is, we prove no loss in a private polygon. Our circuit uses integer arithmetic. Not EUDR |
| lee2025spatial | VERIFIED | Private point-in-polygon with grid lookup tables, STARKs. Distance-aware encoding gains up to 60 points of accuracy on coarse grids for about 1.4x verification cost | Grid rasterisation is a known way to do PiP in ZK | arXiv preprint, STARKs, not Noir |
| wu2020zkpol | UNVERIFIED | Blockchain-based ZK proof of location in IoT (title only) | Shows ZK proof of location predates 2025 | Abstract not read |
| krishnan2026vgap | UNVERIFIED | IETF draft on geofencing for datacentre workloads | Weak. Only shows geofence proofs are being standardised in RATS | Expired 1 Nov 2026, full author list not read, not land plots |
| sahai2020zksc | UNVERIFIED | ZK plus blockchain for supply chain privacy and traceability (per title) | Gap claim: prior ZK supply chain work targets confidentiality of links, not land compliance | IBM page text did not match. Do not describe contents beyond the title |
| prasad2024zkscm | UNVERIFIED | Book chapter on ZK in blockchain supply chain management | Same gap claim | Text not read |
| curado2025maritime | UNVERIFIED | Review of ZK in maritime supply chain | Same gap claim | Text not read, maritime domain |
| jurayeva2026zksc | VERIFIED | ZK protocols for economic security in decentralised supply chains | Same gap claim | Weak journal, generic, no location or EUDR content |
| oude2024review | VERIFIED | Systematic review of 41 works on zk-SNARK, STARK and bulletproof for privacy-preserving authentication | Choice of SNARK family tradeoffs | Authentication focus. No gas benchmark |
| tortola2024zksnarklibs | VERIFIED | ZoKrates versus Circom, measured verifier contract gas and storage, Circom cheaper in all three scenarios | On-chain verification cost is a real design factor | Groth16-era libraries, not UltraHonk. No numbers extracted |
| eip170 | VERIFIED | Contract code size limit 24576 bytes | The Honk verifier contract must fit under the limit or be split | Whether our generated verifier fits is a measurement, not in the spec |
| erc4337 (existing) | VERIFIED | Account abstraction via alt mempool, Final | Policy wallet is a 4337 account | Existing bib entry, see earlier lit-matrix |
| erc712 | VERIFIED | Typed structured data signing | Signed verdict and intents use typed data | Status line not extracted, believed Final |

## Gaps found
1. No peer-reviewed Noir or Honk paper, so the proof system rests on vendor docs and source.
2. No peer-reviewed UltraHonk verifier gas benchmark. Gas must be measured in our own evaluation.
3. No work found that uses ZK for EUDR, deforestation or land-parcel compliance. ZK supply chain papers found are generic or about confidentiality of trade links.
4. Closest technical neighbours are ZKLP (Ernstberger 2025) and Lee 2025 (grid PiP). Neither proves absence of a hazard over a private polygon against a committed dataset root.
