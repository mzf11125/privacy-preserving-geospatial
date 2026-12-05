# Paper B: Figures Documentation

This directory contains vector graphics (PDF for LaTeX inclusion) and editable source files (SVG and Excalidraw) for Paper B (*A Privacy-Preserving Geospatial Compliance Architecture for EUDR-Compliant Palm Oil Supply Chains on Ethereum*).

All figures are rendered in print-safe black and white / grayscale following IEEE formatting standards (double column width 7.0 inches / 504 pt, text size $\ge 7$ pt).

---

## Figure Catalog

### 1. `fig-arch` (System Architecture)
- **Files**:
  - Vector PDF: [`fig-arch.pdf`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-arch.pdf)
  - Editable SVG: [`fig-arch.svg`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-arch.svg)
  - Excalidraw Source: [`fig-arch.excalidraw`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-arch.excalidraw)
- **Target Section**: Section 3 (Artifact Description / Architectural Design)
- **Width**: Double column (7.0 inches / 504 pt)
- **Caption Text**:
  > **Figure 1**: Three-layer architecture for privacy-preserving EUDR compliance verification. Heterogeneous field documents (farm polygons, delivery manifests, weighbridge tickets) are ingested and structured by an untrusted AI agent in Layer 1 inside an isolated sandbox. The resulting canonical evidence bundle crosses a strict cryptographic trust boundary into Layer 2, where an off-chain GIS verification engine in a confidential runtime (TEE/DON) evaluates spatial overlap against authoritative forest baseline and post-2020 loss layers using an R-tree prefilter and tolerance rules (<0.1 ha, <5%). Upon compliance, the oracle emits an EIP-712 `EUDRComplianceVerdict` attestation signed over the `payloadHash`. In Layer 3, an ERC-4337 policy wallet validates the attestation against on-chain policy constraints without executing geometry, releasing escrowed settlement funds upon verification.

---

### 2. `fig-attest` (Attestation Structure and Responsibility Division)
- **Files**:
  - Vector PDF: [`fig-attest.pdf`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-attest.pdf)
  - Editable SVG: [`fig-attest.svg`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-attest.svg)
  - Excalidraw Source: [`fig-attest.excalidraw`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-attest.excalidraw)
- **Target Section**: Section 3.4 (Ethereum Enforcement Layer and Attestation Verification)
- **Width**: Double column (7.0 inches / 504 pt)
- **Caption Text**:
  > **Figure 2**: `EUDRComplianceVerdict` EIP-712 attestation structure and division of verification responsibilities. The off-chain confidential GIS oracle executes spatial predicate intersection, binds evidence and trade parameters into `payloadHash`, binds dataset epoch and expiry timestamp, and signs the digest via ECDSA while refusing signatures on non-Pass verdicts. The on-chain policy wallet (`PolicyWallet.sol`) performs no spatial computation, enforcing seven deterministic checks in exact order: verdict equality to Pass, timestamp validity against expiry, dataset epoch validity, payee whitelist authorization, settlement `payloadHash` binding, replay prevention, and cryptographic oracle signature recovery.

---

### 3. `fig-scenarios` (Evaluation Scenarios A, B, and C)
- **Files**:
  - Vector PDF: [`fig-scenarios.pdf`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-scenarios.pdf)
  - Editable SVG: [`fig-scenarios.svg`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-scenarios.svg)
  - Excalidraw Source: [`fig-scenarios.excalidraw`](file:///home/zidan/Documents/Github/thesis-paper/paper/figures/fig-scenarios.excalidraw)
- **Target Section**: Section 5 (Demonstration and Scenario Walkthrough)
- **Width**: Double column (7.0 inches / 504 pt)
- **Caption Text**:
  > **Figure 3**: End-to-end verification and security containment across three evaluation scenarios. Scenario A illustrates the compliant happy path: legal farm plots pass GIS spatial evaluation, the oracle signs an attestation, and the policy wallet executes escrow payment. Scenario B demonstrates regulatory violation: a Sumatra plot overlapping post-2020 forest loss triggers an `OracleRefusal`, blocking on-chain settlement due to a missing attestation. Scenario C validates defense-in-depth against prompt injection: an adversary injecting malicious instructions into an FFB manifest to redirect payment is halted by deterministic GIS verification off-chain and independently neutralized on-chain by policy wallet payee whitelisting (`UnauthorizedPayee`).

---

## Style and Print-Safety Specifications

- **Color Profile**: Clean black and white / grayscale (0% chroma, print-safe for IEEE monochrome publications).
- **Stroke Weights**: 1.2 pt for primary card borders, 1.4 pt dashed for trust boundaries, 0.8 pt for internal field containers.
- **Typography**: Helvetica/Arial sans-serif and Courier/monospace. Header labels 8–9 pt, body descriptions 7–7.5 pt, ensuring full legibility above the IEEE 7 pt minimum threshold.
- **Format Delivery**: Direct vector PDF for LaTeX `\includegraphics` inclusion, standard SVG for web/vector editors, and JSON `.excalidraw` for collaborative canvas editing.

## Generated diagrams from Python

Two further figures are generated from code in this directory. They use black and gray only. Node text is at least 8 pt and edge or annotation text is at least 7 pt at a 504 pt inclusion width.

### `fig-data-model`

`data_model.py` declares dataclasses that mirror the corpus plot, loss tile, epoch root, ruleset, verdict, EIP 712 attestation, UltraHonk proof, and policy wallet state. `erdantic` renders the entity relationship diagram to `fig-data-model.svg`. The system Python `cairosvg` converts it to `fig-data-model.pdf`.

```bash
PATH=/home/linuxbrew/.linuxbrew/bin:$PATH \
  /tmp/opencode/diagram-venv/bin/python paper/figures/data_model.py
```

### `fig-adversary-boundary`

`adversary_boundary.py` writes `fig-adversary-boundary.svg` with plain Python string building and converts it to `fig-adversary-boundary.pdf` with the same `cairosvg`.

```bash
/usr/bin/python3 paper/figures/adversary_boundary.py
```

Neither script installs a package. The diagram virtual environment supplies `erdantic`, the system Python supplies `cairosvg`, and Graphviz is on the path given above.

### `fig-process-flow`

`process_flow.py` writes `fig-process-flow.svg` with plain Python and converts it to `fig-process-flow.pdf` with the same `cairosvg`. It shows ten numbered stages from harvest to export and codes for the verification boundary. Text is at least 7 pt at paper width and colors are print safe black and gray.

```bash
/usr/bin/python3 paper/figures/process_flow.py
```
