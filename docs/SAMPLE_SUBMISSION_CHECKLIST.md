# Sample submission checklist (for the CA reviewer)

Purpose: collect genuine, client-authorised source files so the import adapters can be validated against real layouts. Until a file passes this checklist and its mapping is CA-reviewed, official compatibility is **not claimed** and every official format stays `UNVERIFIED_NO_ADAPTER`.

## Before you send anything

1. Written client authorisation exists for this use (who, when, firm reference). No authorisation, no file.
2. Prefer a consenting test taxpayer or an anonymised copy. Files stay on this machine, in the git-ignored `import-samples/` folder; never upload, email or commit them.
3. Do not edit, re-save or print-to-PDF a file. Submit exactly what the portal produced.

## Files to collect (one per available format, per assessment or tax year)

| # | Source | Formats to submit | Notes |
| --- | --- | --- | --- |
| 1 | Taxpayer prefill | JSON | From the e-filing portal for the offline utility |
| 2 | AIS | JSON, CSV, PDF | Download all three for the same year |
| 3 | Form 26AS (Form 168 from TY 2026-27) | Text, Excel, PDF (and HTML if available) | Note which formats the portal actually offered |
| 4 | Form 16 | PDF (Part A and Part B) | Employer-issued |
| 5 | Completed historical return | ITR JSON and acknowledgement PDF for a prior year | Same taxpayer and, where possible, the same year as items 1 to 4, so the pipeline can be compared end to end |

## Per file, record in `import-samples/samples.manifest.json`

| Manifest field | What to enter |
| --- | --- |
| `id`, `file` | Your reference and the file name |
| `sourceType` | `TAXPAYER_PREFILL`, `AIS`, `FORM_26AS`, `FORM_16` or `HISTORICAL_RETURN` |
| `format` | `JSON`, `CSV`, `PDF`, `XLSX`, `TEXT` or `HTML` |
| `origin` | `OFFICIAL_PORTAL_DOWNLOAD` (use `SYNTHETIC` only for invented data) |
| `assessmentYear` | Assessment year (for example `2025-26`) or tax year (for example `2026-27`) the file covers |
| `retrievedOn` | Download date, `YYYY-MM-DD` |
| `portalFormatRevision` | Format or version label printed on the file or portal page, if any |
| `utilityVersion` | Utility, tool or schema version shown (offline utility, TRACES, ITR utility), if any |
| `sha256` | Optional expected hash; the validator always computes it |
| `authorisation` | `authorisedBy`, `authorisedOn`, `reference` |

The validation report echoes only this metadata, the hash, size, field structure and counts. It never contains a taxpayer value.

## Run and review

```powershell
pnpm build
pnpm validate:import-samples -- --dir import-samples --out import-validation-reports
```

Expected result for every real download today: `OFFICIAL_SOURCE_NO_ADAPTER`. `BLOCKED` means a missing authorisation, hash mismatch, wrong format or empty file.

## What the CA does next

1. Review the field inventory in the report for each format.
2. Confirm which fields map to which fact, which are unsupported, and what a missing value means.
3. Approve a mapping per format and revision; only then is an official adapter built, beside the contract adapters, with synthetic fixtures that copy structure only.
4. The register entry changes to `VERIFIED` only after genuine authorised samples pass.

PAN and assessment-year matching is wired for the TaxSuite contracts only (`source.taxpayerPan` / `#taxpayerPan=`, see `IMPORT_VALIDATION_FRAMEWORK.md` §7); a raw portal file is not matched until the official field mapping is approved.
