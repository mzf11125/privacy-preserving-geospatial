# REPORT: Paper B Figures (FIGS Agent)

Location: `/home/zidan/Documents/Github/thesis-paper/paper/figures`

## 1. What Is Done
- Designed and generated three IEEE print-safe, black and white / grayscale publication figures for Paper B (*A Privacy-Preserving Geospatial Compliance Architecture for EUDR-Compliant Palm Oil Supply Chains on Ethereum*):
  1. `fig-arch` (System Architecture): Three distinct layers (Layer 1 Untrusted Agent, Layer 2 GIS Verification with EIP-712 Attestation, Layer 3 Policy Wallet to Escrow) with explicit cryptographic and execution trust boundaries.
  2. `fig-attest` (Attestation & Verification Responsibilities): Complete `EUDRComplianceVerdict` EIP-712 struct layout and mapping of responsibilities between the off-chain GIS oracle (spatial checks, binding, ECDSA signing) and on-chain policy wallet (7 ordered deterministic policy checks).
  3. `fig-scenarios` (Evaluation Scenarios A, B, C): End-to-end verification and security containment flow across legal trade (Scenario A, settled), deforestation detection (Scenario B, blocked via `OracleRefusal`), and prompt-injected agent attack (Scenario C, dual-layer containment via deterministic GIS and payee whitelisting).
- Output Formats:
  - Vector PDF (compiled via `cairosvg` for direct LaTeX `\includegraphics` inclusion).
  - Editable SVG (standard vector XML source).
  - Editable Excalidraw JSON (`.excalidraw` for canvas editing).
- Created `paper/figures/README.md` documenting file paths, target paper sections, and complete caption prose.
- Zero edits made to `.tex` files.
- Adhered strictly to prose style rules: no em dashes, no dash punctuation, no semicolons.

## 2. What Is Measured vs Assumed
- **Measured**:
  - Figure dimensions: 504 pt width (7.0 inches, standard IEEE double column).
  - Typography: Text elements range from 7.0 pt to 9.0 pt, strictly satisfying the IEEE $\ge 7$ pt legibility threshold.
  - File generation: PDF byte sizes verified (`fig-arch.pdf` 45.1 KB, `fig-attest.pdf` 31.7 KB, `fig-scenarios.pdf` 25.2 KB).
  - Gas numbers cited in `fig-arch`: Local Anvil measurements from `prototype/REPORT.md` (~82k to 110k gas for settlement path).
- **Assumed**:
  - `/home/zidan/Downloads/Proposal Figures Excalidraw.zip` was not present on the filesystem, so clean publication-grade styling was implemented from first principles following IEEE standards.
  - TEE / DON latency overhead in production will be higher than local prototype measurements.

## 3. Commands to Reproduce
```bash
# Render SVGs to vector PDFs
/usr/bin/python3 -c '
import os, cairosvg
d = "/home/zidan/Documents/Github/thesis-paper/paper/figures"
for name in ["fig-arch", "fig-attest", "fig-scenarios"]:
    cairosvg.svg2pdf(url=f"{d}/{name}.svg", write_to=f"{d}/{name}.pdf")
'
```

## 4. Open Problems
- `thesis-paper` sits on unborn branch `lit/w0-references` without initial commit. The figures exist in `paper/figures/` in the working tree and are ready to be committed when the owner establishes the branch structure.
