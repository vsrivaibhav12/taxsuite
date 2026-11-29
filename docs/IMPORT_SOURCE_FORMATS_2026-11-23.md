# Import source formats — verification record (IMP-001)

Date: 23 November 2026. Scope: taxpayer prefill, Annual Information Statement (AIS) and Form 26AS
imports. This record states what was verified against official sources, what could not be, and what the
adapters therefore read. It follows R2: where the exact source cannot be found, no parser pretends to
read it.

## What the official sources confirm

| Source | Confirmed by the department | Official record layout found? | Reference |
| --- | --- | --- | --- |
| AIS | Can be downloaded as PDF, JSON and CSV after login (e-File → Income Tax Return → View AIS) | **No.** No published specification of the JSON or CSV structure was found | <https://www.incometax.gov.in/iec/foportal/ais-faq> and <https://www.incometax.gov.in/iec/foportal/help/all-topics/e-filing-services/ais-annual-information-statement> |
| Form 26AS (Annual Tax Statement) | View online (HTML), download PDF, Excel or Text; TRACES text file for statements above 1,000 entries. **No JSON export is listed.** From Tax Year 2026-27 the statement is the Annual Tax Statement (Form 168) | **No.** No published layout for the Excel or text file was found | <https://www.incometaxindia.gov.in/tax-services/process-annual-tax-statement-traces-form-26as-form-168> |
| Taxpayer prefill | Pre-filled data is downloaded from the e-filing portal as JSON (XML before AY 2021-22) for the offline utility | **No.** The prefill JSON structure is not published as a specification in the sources found | <https://www.incometax.gov.in/iec/foportal/help/offline-utility> |

Unconfirmed items are not assumed: a JSON export of Form 26AS, the delimiter and column layout of the TRACES
text file, the AIS JSON/CSV field names, and the prefill JSON field names. The Form 26AS text layout noted
in some third-party guides is not treated as a source.

## What the adapters read instead

Each contract adapter reads a documented **TaxSuite import contract**, versioned in the file itself. A file that
declares another contract or version, or that does not match its contract, is rejected with a visible reason
and produces no facts. The contract is labelled `TAXSUITE_CONTRACT_NOT_OFFICIAL_LAYOUT` in the import's
source fact and in each adapter's limitations.

**Update 29 November 2026:** the production registry also contains candidate raw layouts for AIS JSON,
TRACES 26AS text and prefill JSON. They are explicitly `CANDIDATE_NOT_OFFICIAL_LAYOUT`, remain
owner-unverified, fail closed on unknown shapes and emit proposals only. The new user-assisted portal
connector registers encrypted originals before creating linked plaintext derivatives. Live selectors and
real-file mappings still require owner verification; the candidate registry is not a claim of official
compatibility. Adding or changing a mapping remains a new parser version, never a silent change to v1.

| Adapter | Extractor code | Contract | Document type · MIME |
| --- | --- | --- | --- |
| Taxpayer prefill | `prefill.json` 1.0.0 | `taxsuite.prefill.v1` (JSON) | `TAXPAYER_PREFILL` · `application/json` |
| AIS | `ais.json` 1.0.0 | `taxsuite.ais.v1` (JSON) | `AIS` · `application/json` |
| Form 26AS | `form26as.csv` 1.0.0 | `taxsuite.form26as.v1` (CSV table) | `FORM_26AS` · `text/csv` |

AIS is read from JSON only (CSV and PDF are not read); Form 26AS is read from a CSV table only (HTML, PDF,
Excel and text are not read; JSON is rejected because it is not an official format).

### `taxsuite.ais.v1`

`{ contract, source: { origin, retrievedOn, assessmentYear?, taxpayerPan? }, records: [...] }`. The optional `taxpayerPan` (and `assessmentYear`) is used only to reject a file that belongs to another client or year; it is never stored in a fact. Record types and fields:

- `TDS`: `deductor { name, tan }`, `section`, `amountPaid`, `taxDeducted`
- `SALARY`: `employer { name, tan }`, `reportedAmount`, optional `taxDeducted`
- `SAVINGS_INTEREST`, `FD_INTEREST`, `DIVIDEND`: `payer { name, tan? }`, `reportedAmount`
- Any record: optional `recordId`, `processedAmount`, `derivedAmount`, `transactionDate`,
  `feedbackStatus` (`NONE`, `DISPUTED`, `CORRECTED`)

Reported, processed and derived amounts stay separate fields; none replaces another.

### `taxsuite.form26as.v1`

Comment lines `#contract=taxsuite.form26as.v1` and `#retrievedOn=YYYY-MM-DD` (optional `#origin=`,
`#assessmentYear=`, `#taxpayerPan=`), a header row, then one TDS credit per row with the columns `section, deductorName,
deductorTan, amountPaid, taxDeducted, taxDeposited, transactionDate, bookingStatus`.

### `taxsuite.prefill.v1`

`{ contract, source, profile: { name, residentialStatus?, citizenship?, identityCategory?, assessmentYear? } }`.
Only these identity-level fields are proposed.

## What is preserved

- **Original file and hash:** every import is an ordinary source document, stored unmodified with its SHA-256
  (upload hash re-verified at registration) and malware-scan status.
- **Format and version:** each import produces an `IMPORT.SOURCE` fact recording the contract, format version,
  spec status, origin, retrieval date, assessment year, file SHA-256, record count and the pointers of any
  fields outside the contract. Unknown fields are listed by pointer only; their values are never copied into a
  fact, and the original file keeps them.
- **Import-run history:** each extraction is an append-only extraction run recording the extractor and
  parser version, status and warnings.
- **Record provenance:** every record becomes one proposed fact whose locator is its position in the file
  (`/records/3`, or CSV `row`), with the source record id where the file gives one.
- **No personal identifiers:** a PAN-shaped value anywhere in a contract field rejects the import; PAN, date of
  birth, address and bank details are not part of any contract.

Every imported value is a proposal until a reviewer confirms it. Nothing imported overwrites an entered value.

## Sample data

Fixtures are synthetic (`packages/document-ingestion/src/imports/fixtures.ts`): invented names and TANs, not a
portal download. No real taxpayer file was used or is stored in the repository.

## Open items for the CA reviewer

1. Obtain a client-authorised AIS JSON and CSV, a Form 26AS Excel/text file and a prefill JSON for a synthetic
   or consenting test taxpayer, and review a mapping to the contracts above.
2. Confirm how reported, processed and derived AIS amounts should be compared for each information category.
3. Confirm treatment of the Annual Tax Statement (Form 168) for Tax Year 2026-27 onwards.
