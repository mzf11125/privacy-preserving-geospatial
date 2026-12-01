# Workstream W4 (Paper B, Part 1) Progress Report: Figure Integration

## Summary and Page Count
The three figures authored by `agy-figs` in `paper/figures/` have been integrated into `paper/main.tex` and compiled to `main.pdf`.
* Final Page Count: 7 pages (previously 6 pages prior to figure inclusion).
* Target Format: IEEEtran conference style (`\documentclass[conference]{IEEEtran}`).
* Compilation Toolchain: `pdflatex` and `bibtex`. Built cleanly with zero warnings, zero undefined citations, and zero undefined references.
* Citation Discipline: Only references marked `status = {VERIFIED}` in `lit/refs-B.bib` are cited (21 unique verified entries, zero unverified entries cited).
* Results Policy: Zero results sections filled. Sections V, VI, and VII remain strictly stub sections with explicit `[TODO-RESULTS]` markers.

## Figure Integration Details
1. Figure 1 (`fig-arch.pdf`):
   * Location: Section III (System Architecture). Replaced the temporary ASCII box figure.
   * Caption: Three-layer architecture for privacy-preserving EUDR compliance verification. Heterogeneous field documents (farm polygons, delivery manifests, weighbridge tickets) are ingested and structured by an untrusted AI agent in Layer 1 inside an isolated sandbox. The resulting canonical evidence bundle crosses a strict cryptographic trust boundary into Layer 2, where an off-chain GIS verification engine in a confidential runtime (TEE/DON) evaluates spatial overlap against authoritative forest baseline and post-2020 loss layers using an R-tree prefilter and tolerance rules (<0.1 ha, <5%). Upon compliance, the oracle emits an EIP-712 `EUDRComplianceVerdict` attestation signed over the `payloadHash`. In Layer 3, an ERC-4337 policy wallet validates the attestation against on-chain policy constraints without executing geometry, releasing escrowed settlement funds upon verification.
   * Placement: Placed at column width (`\columnwidth`).
2. Figure 2 (`fig-attest.pdf`):
   * Location: Section III-D (Ethereum Policy Enforcement Layer).
   * Caption: `EUDRComplianceVerdict` EIP-712 attestation structure and division of verification responsibilities. The off-chain confidential GIS oracle executes spatial predicate intersection, binds evidence and trade parameters into `payloadHash`, binds dataset epoch and expiry timestamp, and signs the digest via ECDSA while refusing signatures on non-Pass verdicts. The on-chain policy wallet (`PolicyWallet.sol`) performs no spatial computation, enforcing seven deterministic checks in exact order: verdict equality to Pass, timestamp validity against expiry, dataset epoch validity, payee whitelist authorization, settlement `payloadHash` binding, replay prevention, and cryptographic oracle signature recovery.
   * Placement: Placed at column width (`\columnwidth`).
3. Figure 3 (`fig-scenarios.pdf`):
   * Location: Section IV-B (Operational Scenarios).
   * Caption: End-to-end verification and security containment across three evaluation scenarios. Scenario A illustrates the compliant happy path: legal farm plots pass GIS spatial evaluation, the oracle signs an attestation, and the policy wallet executes escrow payment. Scenario B demonstrates regulatory violation: a Sumatra plot overlapping post-2020 forest loss triggers an `OracleRefusal`, blocking on-chain settlement due to a missing attestation. Scenario C validates defense in depth against prompt injection: an adversary injecting malicious instructions into an FFB manifest to redirect payment is halted by deterministic GIS verification off-chain and independently neutralized on-chain by policy wallet payee whitelisting (`UnauthorizedPayee`).
   * Placement: Placed at column width (`\columnwidth`).

## Evaluation of Figure Legibility at Column Width
An empirical analysis of vector typography was performed across all three figures:
* Original SVG Canvas: 504 pt wide (7.0 inches, designed for full-width double-column IEEE placement).
* Original Font Sizes: 6.2 pt to 9.0 pt across headings and body descriptions, conforming to the IEEE 7 pt minimum readability threshold when rendered at 504 pt width.
* Scaling to Column Width: In IEEEtran conference formatting, a single column is 252 pt (3.5 inches). Scaling the 504 pt figures down to 252 pt applies a 0.50 scale factor.
* Effective Font Sizes at Column Width:
  * `fig-arch.pdf`: 3.25 pt to 4.25 pt (scaled down from 6.5–8.5 pt).
  * `fig-attest.pdf`: 3.10 pt to 4.50 pt (scaled down from 6.2–9.0 pt).
  * `fig-scenarios.pdf`: 3.25 pt to 4.50 pt (scaled down from 6.5–9.0 pt).
* Legibility Verdict:
  * In digital vector PDF viewers with interactive zoom, the text remains sharp because glyphs are rendered as vector paths.
  * In print or at 100% standard document view, text sized at 3.10 pt to 4.50 pt is substantially below the IEEE 7 pt threshold. The lowercase characters have an x-height of approximately 0.45 mm (~5 pixels at 300 DPI print resolution), making fine details and code labels (such as `StaleAttestation` or `payloadHashOf`) difficult to read without magnification.
  * Recommendation for Final Submission: The three figures are horizontally organized into three distinct cards. They are ideally formatted as double-column floats (`\begin{figure*}`) spanning the full text width (7.0 inches), where all fonts stay at their designed 7–9 pt size. Alternatively, if kept at single-column width, the cards should be re-architected vertically with larger base typography.

## Page Budget and Layout Impact
* Prior to Figure Inclusion: 6 pages exact (with temporary ASCII box for Fig 1 and no Fig 2/3).
* Following Figure Inclusion: 7 pages total.
* Cause of Page Expansion: Incorporating two additional full-column figures (`fig-attest.pdf` and `fig-scenarios.pdf`) adds approximately 335 pt of vertical space (over 1.3 columns). This naturally pushes the benchmark discussions, stubs, and reference list onto Page 7.
* Status of Results Sections: Untouched. Sections V, VI, and VII remain stubs with explicit `[TODO-RESULTS]` placeholders pointing to `prototype/eval/REPORT.md` and `prototype/results/*`.

## Commands to Reproduce
```bash
cd /home/zidan/Documents/Github/thesis-paper/paper
pdflatex -interaction=nonstopmode main.tex
bibtex main
pdflatex -interaction=nonstopmode main.tex
pdflatex -interaction=nonstopmode main.tex
pdfinfo main.pdf
```
