# Real-world import validation framework

Status: framework built and tested on synthetic data (23 November 2026). **No official compatibility is claimed.** No genuine AIS, Form 26AS or prefill download has been tested, because none has been supplied and authorised.

**Update 29 November 2026:** candidate raw adapters now also run in production as owner-unverified
layouts, consistent with the build-then-owner-verify direction. Their output remains proposal-only and
unknown layouts fail closed. The table below describes the validation-readiness state at 23 November;
it is not a statement that candidate code no longer exists. The new portal acquisition workflow is
covered by synthetic artifact tests and a PostgreSQL/API integration fixture, but has not yet been
exercised against the authenticated live portal.

## 1. Two separate tracks

| Track | Reads | Code | Status |
| --- | --- | --- | --- |
| TaxSuite contract adapters | Layouts this project defined (`taxsuite.ais.v1` JSON, `taxsuite.form26as.v1` CSV, `taxsuite.prefill.v1` JSON) | `packages/document-ingestion/src/imports/{ais-json,form26as-csv,prefill-json}.ts` | Built, tested, synthetic only |
| Official-source adapters | Layouts the Income Tax Department publishes or that a CA-reviewed mapping from a real download defines | none; register in `official-sources.ts` | **Every entry `UNVERIFIED_NO_ADAPTER`** |

A real portal download is never passed to a contract adapter, and a contract file is never described as official. The validation report always carries `officialCompatibility: NOT_CLAIMED`.

## 2. Sources and formats to validate

| Source | Formats | Official adapter | Contract adapter |
| --- | --- | --- | --- |
| Taxpayer prefill | JSON | none | `prefill.json` 1.0.0 |
| AIS | JSON, CSV, PDF | none | `ais.json` 1.0.0 (JSON only) |
| Form 16 | PDF | none | none |
| Historical return | ITR JSON, PDF | none | none |
| Form 26AS | text, Excel, PDF, HTML (CSV is not a confirmed official download; no JSON) | none | `form26as.csv` 1.0.0 (CSV only) |

PDF extraction, when built, is proposal-only with page and snippet evidence (R12).

## 3. Running the validator

Real client files live in `import-samples/`, which is git-ignored together with `import-validation-reports/`. They are never committed, uploaded or sent anywhere (tool scope, R15 baseline).

```powershell
pnpm build
pnpm validate:import-samples -- --dir import-samples --out import-validation-reports
```

`import-samples/samples.manifest.json`:

```json
{
  "schema": "taxsuite.import-samples.v1",
  "samples": [
    {
      "id": "AIS-JSON-001",
      "file": "ais-2026-27.json",
      "sourceType": "AIS",
      "format": "JSON",
      "origin": "OFFICIAL_PORTAL_DOWNLOAD",
      "retrievedOn": "2026-11-24",
      "assessmentYear": "2026-27",
      "portalFormatRevision": "as shown on the download",
      "utilityVersion": "tool or utility version shown on the file",
      "sha256": "optional expected hash",
      "authorisation": { "authorisedBy": "CA reviewer", "authorisedOn": "2026-11-20", "reference": "firm record id" }
    }
  ]
}
```

`sourceType` is `AIS`, `FORM_26AS`, `TAXPAYER_PREFILL`, `FORM_16` or `HISTORICAL_RETURN`. `origin` is `OFFICIAL_PORTAL_DOWNLOAD`, `TAXSUITE_CONTRACT` or `SYNTHETIC`. A non-synthetic file without `authorisation` is `BLOCKED`.

## 4. What a report contains and never contains

Per file: SHA-256, size, declared and detected format, outcome, blockers, adapter used, record counts by type, unread-field count, rejection reason, a count of PAN-shaped values, and structure. Structure is JSON field paths (array indices collapsed) or a CSV/text header line shown only when it contains no digits. **No value from the file is ever reported.** The exit code is non-zero for `BLOCKED` or a contract rejection.

Outcomes: `ACCEPTED_BY_CONTRACT_ADAPTER`, `REJECTED_BY_CONTRACT_ADAPTER`, `OFFICIAL_SOURCE_NO_ADAPTER` (the expected result for every real download today), `BLOCKED` (missing authorisation, hash mismatch, wrong format, empty file, bad date).

## 5. Procedure to make an official adapter

1. Obtain a client-authorised download; record its SHA-256, retrieval date and the portal format revision shown on it.
2. Run the validator; the report gives the field inventory with no values.
3. Write the mapping table below for that format and have the CA review it.
4. Build the adapter beside, not inside, the contract adapters, with synthetic fixtures that copy only the structure; then change the register entry to `VERIFIED` with the adapter name.
5. Re-run on every new portal format revision. An unknown revision must fail loudly, never be guessed.

## 6. Field mapping record (to complete per real format)

| Field | Where documented |
| --- | --- |
| Source path or column and meaning | mapping table per format |
| Target fact code and type | mapping table |
| Unsupported fields (kept in the file, not read) | pointers recorded in the source fact (`unknownFieldCount`, first 50 pointers) |
| Missing values | adapter must reject required-but-absent fields; optional ones are omitted, never zero-filled |
| Format revisions | `portalFormatRevision` in the manifest and in the source fact's origin metadata |
| Validation failures | `rejectionReason` in the report; the import run keeps the failure visible |

Current contract mappings (synthetic, for reference):

- **AIS JSON** record types `TDS`, `SALARY`, `SAVINGS_INTEREST`, `FD_INTEREST`, `DIVIDEND` become `AIS.<TYPE>_ENTRY.<hash>` facts. Reported, processed and derived amounts stay separate fields. `recordId` (source transaction reference) is kept when supplied. Unknown fields are listed, not read.
- **Form 26AS CSV** columns `section, deductorName, deductorTan, amountPaid, taxDeducted, taxDeposited, transactionDate, bookingStatus` become `FORM26AS.TDS_ENTRY.<hash>` facts. No source transaction reference column exists in the contract; a real statement carries one (for example a booking or challan reference), which an official mapping must capture.
- **Prefill JSON** profile fields `name, residentialStatus, citizenship, identityCategory, assessmentYear` become `PREFILL.*` facts. PAN, date of birth, addresses and bank details are outside the contract.

## 7. PAN and identity handling review

Findings:

1. **No plaintext identifier is persisted from an import.** Every adapter rejects a PAN-shaped value (`PAN_SHAPE`) in any text field, so a raw file that carries the taxpayer PAN fails loudly rather than leaking into a fact. The validator counts PAN-shaped values without echoing them.
2. **The original file is retained** in object storage with its hash. A real download contains the PAN in clear, so the stored original is a sensitive document: it inherits the existing document access control, firm-scoped RLS and audit. Storage encryption at rest is a deployment control that the embedded harness does not exercise.
3. **Client association uses the existing protected identity mechanism.** `checkImportIdentity` (`packages/application/src/import-identity.ts`) compares an identifier read from a file with the client's stored keyed fingerprint (the same HMAC that makes `clients.pan_fingerprint` unique per firm) and returns only `MATCH`, `MISMATCH`, `NOT_PROVIDED`, `CLIENT_HAS_NO_PAN` or `MALFORMED`. The identifier and the fingerprint are never returned or stored by the check itself. The rejection message built by `assessImportIdentity` does show the file's PAN masked to its last four characters (for example `XXXXXX876B`) and that masked text is stored in the failed run's and job's error message, by design, so a preparer can tell which file was wrong; the full PAN is never stored, logged or audited.
4. **Wired for the structured contracts (advisory association guard).** A TaxSuite contract file may declare `source.taxpayerPan` (AIS, prefill) or `#taxpayerPan=` (Form 26AS) and its assessment year. The adapter hands these to the extraction service as a transient `declaredIdentity`; they are never copied into a fact, warning or log. `ExtractionService` compares them with the case (`assessImportIdentity`): a PAN that does not match the case's client, or an assessment year that differs from the case's, **rejects the import** (job failure code `IMPORT_IDENTITY_MISMATCH`, no facts kept) with a message that shows the file's PAN masked to its last four characters only. A client with no PAN on record is not a block: the file imports with a pending `IDENTITY.MISMATCH_FLAG` proposal. If field-protection keys are not configured where the extraction runs, a structured file that declares a PAN is rejected as unverifiable (fail closed). For OCR/PDF text (the Form 16 extractor) a different assessment year only raises that flagged, low-confidence, pending proposal for the preparer (R12); the Form 16 extractor does not read a PAN, because no CA-reviewed layout for it exists. A raw portal file still declares no identity until an official adapter exists; the declared fields above exist only in the TaxSuite contracts. The rejection is advisory protection against uploading the wrong file; it is not tax logic and changes no client data.
5. **Residual risk:** the stored original and any PDF text layer contain the PAN. Do not log file contents; the validator and API already avoid it.
