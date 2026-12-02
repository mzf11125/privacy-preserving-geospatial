# @paperb/oracle

Layer 2 oracle: deterministic GIS predicate plus the EIP-712 signer, and a minimal HTTP wrapper for local measurement use. The wrapper has no authentication and must not be exposed beyond localhost.

## POST /attest

Body: one manifest as JSON, at most 1,000,000 bytes.

| Status | Body | Meaning |
|---|---|---|
| 200 | `{ signed: true, verdict, signature, evidenceHash }` | Pass, signed |
| 200 | `{ signed: false, refusal: { verdict, reasons }, evidenceHash }` | A compliance outcome (Review, Fail) or a refused hostile input (verdict `Refused`, for example reason `manifest_too_large`). Never signed |
| 400 | `{ error: 'invalid_json' }` | Body is not JSON |
| 404, 405 | `{ error }` | Unknown path or wrong method |
| 413 | `{ error: 'payload_too_large' }` | Body over the limit |
| 422 | `{ error: 'invalid_manifest', issues }` | Plain validation failure (malformed receiver, amount, plots not an array) |
| 503 | `{ error: 'signer_unavailable' }` | The signer or KMS failed. Retryable. Not a compliance outcome. Nothing signed |
| 500 | `{ error: 'oracle_internal_error' }` or `{ error: 'internal_error' }` | Unexpected internal fault. Nothing signed |

Message and stack of a 5xx fault go to the private log sink only (see `setInternalErrorLogger` and `getInternalErrorCounts` in `@geotrace/core`), never into the response.

## One hostile plot refuses the whole manifest

A plot nested deeper than 16 levels, a string over 100,000 characters or more than 500,000 nodes anywhere in the manifest is refused as `manifest_too_large` before any plot is evaluated. The whole manifest is refused with a `200` and `signed:false`, not just the offending plot. In a batch of 500 plots one such plot blocks the other 499. If batches are shared across submitters, split them by submitter before they reach the oracle.

## A declared area that is not a number

`declaredAreaHa` present but not a finite number gives Review with reason `declared_area_invalid`.

## Ruleset id

The id the verdict is signed under is composed in a fixed order from every bound input, see `prototype/INTEGRATION-REAL-DATA.md`: YIELD (yield table, sampling caps, claim year, Descals age dataset), then FOREST (JRC forest baseline layer), then LEGAL (concession layer and supported region, only when the legality limb is on). Use `oracleRulesetId({ layers, yieldParams, legality })` to pin a policy wallet to the id an oracle will sign under.
