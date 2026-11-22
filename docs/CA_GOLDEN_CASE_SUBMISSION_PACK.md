# CA golden-case submission pack — first batch of five

Status: **ready for CA owner action.** This pack asks the CA product owner and CA
reviewer to supply five anonymised historical ITR-1 cases with CA-approved expected
results. It defines what to submit, how to anonymise it, how it enters the repository
and how it is accepted. It contains no fabricated case data and no expected values:
those must come from the firm and be signed by the CA reviewer.

Tickets: QA-001A (selection and permission), QA-001B (anonymisation and fixtures),
QA-001C (CA-verified expected results). See `docs/backlog.csv`.

Related rules: R8 (traceability), R9 (golden tests), R12 (extraction is not truth),
R13 (maker-checker), AGENTS.md golden-fixture contract.

## 0. Wave 2 first slot (21 November 2026)

`GOLD-AY2026-ITR-1-001` is now reserved in the repository as a `DRAFT` manifest
with no evidence and no expected values:
`packages/qa-fixtures/cases/GOLD-AY2026-ITR-1-001/`. Its slot-level checklist is
`INTAKE.md` in the same directory. That case is the acceptance fixture for the
current milestone (salary + bank interest + TDS + regime comparison, ITR-1), so
it should be the first pack requested from the CA owner. Everything in sections
1–8 below applies unchanged; no expected value may come from our engine or from
an AI calculation.

## 1. What the firm provides

For each case, the CA owner supplies one folder containing:

1. **Permission record.** A reference to the firm's internal record confirming the
   firm is authorised to use the return and its supporting documents for product
   testing. The record itself stays in the firm's document system; only its
   restricted reference is written into the fixture manifest.
2. **Anonymised source documents** (see section 3): Form 16, AIS/TIS, Form 26AS,
   bank/interest certificates, loan or rent statements, investment proofs, and the
   prior-year return when a loss or relief depends on it.
3. **CA-approved expected result**, prepared on the official ITR utility for the
   pinned assessment year, with a worksheet showing head-wise totals, deductions,
   regime comparison, tax, rebate, cess, credits and net payable/refund
   (section 4).
4. **Attestation** of the fields in section 5.

The mapping from the original client record to the anonymised fixture stays outside
the repository and is identified only by a restricted reference.

## 2. First batch: five coverage slots

Selection is driven by coverage, not by convenience. The five slots below exercise
the first ITR-1 slice; the CA owner may substitute a slot only if the replacement
covers the same computation path.

| Slot | Fixture ID | Coverage intent | Minimum evidence |
| --- | --- | --- | --- |
| 1 | `GOLD-AY2026-ITR-1-001` | Resident individual, one salaried employer, bank interest, TDS credit | Form 16, AIS/TIS, 26AS, interest certificate |
| 2 | `GOLD-AY2026-ITR-1-002` | Salary with exempt allowances and perquisites requiring rule-based exemption computation | Form 16 with allowance breakup, rent/lease evidence where claimed |
| 3 | `GOLD-AY2026-ITR-1-003` | House property (self-occupied or let-out) combined with salary | Loan interest certificate or rent receipts, Form 16, AIS |
| 4 | `GOLD-AY2026-ITR-1-004` | Multiple income heads plus Chapter VI-A deductions and AIS reconciliation | Form 16, AIS/TIS, 26AS, investment proofs |
| 5 | `GOLD-AY2026-ITR-1-005` | Regime comparison and a rebate/threshold boundary case | Complete source set; CA notes which boundary is being tested |

Boundary cases in slot 5 must state the exact figure under test in the CA worksheet.
The repository must not contain a guessed boundary value.

## 3. Anonymisation rules

Remove or tokenise, consistently within a case:

- names of the assessee, employer, bank, landlord and dependants;
- PAN, Aadhaar, passport and driving-licence numbers;
- addresses, phone numbers, email addresses and bank account numbers;
- dates of birth (replace with an age band where age affects eligibility);
- employer TAN, receipt numbers and acknowledgement numbers that can re-identify;
- document barcodes, QR contents and portal credentials.

Never change amounts, dates, deduction claims or tax-credit figures that affect the
computation. Tokens must be stable across the documents of one case so the reviewer
can follow the trail (for example `EMPLOYER-A`, `BANK-A`, `ASSESSEE-A`).

The intake tool rejects PAN-shaped values in any copied text or JSON file and
allowlists file types. PDFs and spreadsheets are not text-scanned, so the CA owner
must confirm visually that scanned images and spreadsheet cells are clean.

Do not submit: portal passwords, OTPs, DSC files, Aadhaar XML, e-filing login
details, raw client correspondence, or any document the firm is not authorised to
reuse.

## 4. Expected-result format

The expected result must be reproducible later against a pinned release:

- assessment year and framework (`ACT_1961`, period `AY2026-27`) stated on the sheet;
- utility and schema/validation version used by the CA recorded, with the installer
  or PDF hash when available;
- head-wise computation with the intermediate figures the engine must reproduce;
- regime comparison showing both regimes and the selected regime;
- tax, surcharge where applicable, rebate, cess, credits and net payable/refund;
- one line per legal rule relied on, with the provision reference the CA used;
- the exported ITR JSON, if the CA's utility can export it for that year.

Expected values are signed by the CA reviewer. QA never derives, estimates or
back-fills an expected value from an engine run; that would make the test circular.

## 5. Attestation (copy into the submission note)

```text
Fixture ID:                GOLD-AY2026-ITR-1-00X
Permission reference:      <restricted firm record reference>
Mapping reference:         <restricted original-to-fixture mapping reference>
Anonymisation completed:   yes / no
Raw PAN present:           no
Source references synthetic: yes
CA reviewer:               <name>
Review date (UTC):         <ISO-8601>
Expected result attached:  yes / no
Pinned schema/validation:  <versions recorded on the worksheet>
Declaration: I confirm the firm is authorised to use these records for product
testing, direct identifiers have been removed, and the expected result was
prepared and checked by me under the law and forms in force for the period.
```

## 6. Intake workflow

1. Put each case in a quarantine folder **outside** the git repository, for example
   `D:\TaxSuite-Quarantine\GOLD-AY2026-ITR-1-001\`.
2. Run the importer from the repository root:

   ```bash
   pnpm import:case -- --id GOLD-AY2026-ITR-1-001 \
     --from "D:\TaxSuite-Quarantine\GOLD-AY2026-ITR-1-001" \
     --period-code AY2026-27 --class INDIVIDUAL_RESIDENT \
     --permission-ref "<restricted-ref>" --mapping-ref "<restricted-ref>" \
     --confirmed-by "<CA reviewer>" --confirmed-at "<ISO-8601 UTC>"
   ```

   The importer copies allowlisted files, hashes them, scans text and JSON for
   PAN-shaped values, and writes `packages/qa-fixtures/cases/<id>/manifest.yml` with
   status `DRAFT`.
3. QA completes `input.json` (normalised case inputs) and the `releases` block, then
   records the CA-approved expected computation and ITR JSON with their hashes.
4. CA reviewer fills the `review` block and signs the attestation. Status moves
   `DRAFT` → `ANONYMISED` → `CA_VERIFIED`; the owner sets `APPROVED` for regression
   use.
5. `pnpm validate:fixtures` must pass before the case is used by any test.

## 7. Acceptance and rejection

Accept only when: permission and mapping references exist; anonymisation is complete;
no raw PAN or direct identifier remains; source files and expected outputs have
hashes; the expected result is CA-signed; the manifest validates; and the case does
not contain portal credentials.

Reject or return when: an expected value is missing or unsigned; the case was
produced by running our engine; amounts were altered during anonymisation; the
schema/validation version is unrecorded; or the source set cannot reproduce the
expected figure.

## 8. Expansion to twenty-five

After the first five validate end to end, the owner selects the remaining twenty
cases against the coverage mix in `knowledge-base/11_AI_Operating_Instructions/GOLDEN_CASES_AND_QA.md`,
weighted to the supported return types and the most common income combinations. Each
batch follows the same intake, anonymisation and sign-off steps. ITR-2/3/4 cases are
accepted into the repository only after the first ITR-1 slice passes its acceptance
tests; they are not used to justify starting broad ITR-2/3/4 implementation.

## 9. Open questions for the CA owner

1. Which utility release will the firm use to prepare the expected results, and can
   its version and hash be recorded?
2. Does the firm's permission record cover derived anonymised fixtures and hashes?
3. Who signs expected results when the preparing CA is also the reviewer
   (maker-checker independence)?
4. Are scanned PDFs and spreadsheets available, or can machine-readable exports be
   supplied? Text scanning is stronger for machine-readable files.
